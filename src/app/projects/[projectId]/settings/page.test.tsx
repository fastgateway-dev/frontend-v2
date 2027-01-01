import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import ProjectSettingsPage from './page';
import type { Project, ProjectPermissions } from '@/types';

jest.mock('next/navigation', () => ({ useParams: () => ({ projectId: 'p1' }) }));
jest.mock('@/lib/api', () => ({
  projectsApi: { get: jest.fn(), update: jest.fn(), listApprovalPolicies: jest.fn() },
}));
jest.mock('@/lib/api/metrics', () => ({ metricsApi: { testConnection: jest.fn() } }));
jest.mock('@/stores/permissions', () => ({ useProjectPermissions: jest.fn() }));
jest.mock('@/lib/api/logs', () => ({ logsApi: { testConnection: jest.fn() } }));
import { projectsApi } from '@/lib/api';
import { metricsApi } from '@/lib/api/metrics';
import { useProjectPermissions } from '@/stores/permissions';

const basePerms: ProjectPermissions = {
  canManageDomainTemplates: false, canManageDomains: false, canManageTeams: false,
  canCreateRoutes: true, canApproveRoutes: false, canViewAudit: false,
  permissions: [], isOwner: false, isProjectAdmin: false,
};

const project = {
  id: 'p1',
  name: 'p',
  approvalEnabled: true,
  selfApprovalAllowed: false,
  metricsEndpointUrl: 'https://prom.example',
  metricsAuthType: 'bearer',
} as Project;

const asUser = (over: Partial<ProjectPermissions>) => {
  (useProjectPermissions as jest.Mock).mockReturnValue({
    permissions: { ...basePerms, ...over },
    isLoading: false,
    hasPermissions: true,
  });
};

// Render and wait for the project and the policy list to load.
const renderLoaded = async () => {
  render(<ProjectSettingsPage />);
  await screen.findByText(/no custom policies/i);
  return screen.findByDisplayValue('https://prom.example');
};

beforeEach(() => {
  jest.clearAllMocks();
  (projectsApi.get as jest.Mock).mockResolvedValue(project);
  (projectsApi.listApprovalPolicies as jest.Mock).mockResolvedValue([]);
  (projectsApi.update as jest.Mock).mockImplementation(async (_id, data) => ({ ...project, ...data }));
});

test('a team member who is not a project admin sees a notice and no settings controls', async () => {
  asUser({});
  render(<ProjectSettingsPage />);

  expect(await screen.findByText(/only the owner or a project admin/i)).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /save/i })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /test connection/i })).not.toBeInTheDocument();
  // Admin-only endpoints are never called, so no 403 is triggered.
  expect(projectsApi.listApprovalPolicies).not.toHaveBeenCalled();
  expect(projectsApi.get).not.toHaveBeenCalled();
});

test('changing the metrics URL asks for the token again and does not save without it', async () => {
  asUser({ isProjectAdmin: true });
  const url = await renderLoaded();
  await userEvent.clear(url);
  await userEvent.type(url, 'https://prom2.example');

  expect(screen.getByPlaceholderText(/enter the token for the new endpoint/i)).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: /save observability settings/i }));

  expect(await screen.findByText(/re-enter the bearer token/i)).toBeInTheDocument();
  expect(projectsApi.update).not.toHaveBeenCalled();
});

test('changing the metrics URL with a new token saves both', async () => {
  asUser({ isOwner: true });
  const url = await renderLoaded();
  await userEvent.clear(url);
  await userEvent.type(url, 'https://prom2.example');
  await userEvent.type(screen.getByPlaceholderText(/enter the token for the new endpoint/i), 'new-token');
  await userEvent.click(screen.getByRole('button', { name: /save observability settings/i }));

  await waitFor(() => expect(projectsApi.update).toHaveBeenCalledWith('p1', expect.objectContaining({
    metricsEndpointUrl: 'https://prom2.example',
    metricsToken: 'new-token',
  })));
  // The saved URL becomes the new baseline: the token field is optional again.
  expect(await screen.findByPlaceholderText(/leave blank to keep existing token/i)).toBeInTheDocument();
});

test('an unchanged metrics URL saves without re-entering the token', async () => {
  asUser({ isProjectAdmin: true });
  await renderLoaded();
  await userEvent.click(screen.getByRole('button', { name: /save observability settings/i }));

  await waitFor(() => expect(projectsApi.update).toHaveBeenCalled());
  expect((projectsApi.update as jest.Mock).mock.calls[0][1]).not.toHaveProperty('metricsToken');
});

test('a failed metrics test shows the server error, not the axios status text', async () => {
  asUser({ isProjectAdmin: true });
  (metricsApi.testConnection as jest.Mock).mockRejectedValue(
    Object.assign(new Error('Request failed with status code 403'), {
      response: { status: 403, data: { error: 'Project admin access required' } },
    }),
  );
  await renderLoaded();
  await userEvent.click(screen.getByRole('button', { name: /test connection/i }));

  expect(await screen.findByText(/project admin access required/i)).toBeInTheDocument();
});

const save = () => userEvent.click(screen.getByRole('button', { name: /save observability settings/i }));
const savedFilters = () => (projectsApi.update as jest.Mock).mock.calls[0][1].metricsLabelFilters;

test('the label filter is loaded, extended and saved', async () => {
  asUser({ isProjectAdmin: true });
  (projectsApi.get as jest.Mock).mockResolvedValue({ ...project, metricsLabelFilters: { cluster: 'prod' } });
  await renderLoaded();
  expect(screen.getByLabelText('Label 1 name')).toHaveValue('cluster');
  expect(screen.getByLabelText('Label 1 value')).toHaveValue('prod');

  await userEvent.click(screen.getByRole('button', { name: /add label/i }));
  await userEvent.type(screen.getByLabelText('Label 2 name'), ' region ');
  await userEvent.type(screen.getByLabelText('Label 2 value'), 'eu');
  await userEvent.click(screen.getByRole('button', { name: /add label/i })); // left blank
  await save();

  await waitFor(() => expect(projectsApi.update).toHaveBeenCalled());
  expect(savedFilters()).toEqual({ cluster: 'prod', region: 'eu' });
  await waitFor(() => expect(screen.queryByLabelText('Label 3 name')).not.toBeInTheDocument());
});

test('removing the last label clears the filter', async () => {
  asUser({ isProjectAdmin: true });
  (projectsApi.get as jest.Mock).mockResolvedValue({ ...project, metricsLabelFilters: { cluster: 'prod' } });
  await renderLoaded();
  await userEvent.click(screen.getByRole('button', { name: 'Remove label 1' }));
  await save();
  await waitFor(() => expect(projectsApi.update).toHaveBeenCalled());
  expect(savedFilters()).toEqual({});
});

test('a label without a value is named and nothing is saved', async () => {
  asUser({ isProjectAdmin: true });
  await renderLoaded();
  await userEvent.click(screen.getByRole('button', { name: /add label/i }));
  await userEvent.type(screen.getByLabelText('Label 1 name'), 'cluster');
  await save();
  expect(await screen.findByText('Enter a value for the label "cluster".')).toBeInTheDocument();
  expect(projectsApi.update).not.toHaveBeenCalled();
});

test('a connection that works with a filter that matches nothing shows the warning', async () => {
  asUser({ isProjectAdmin: true });
  (metricsApi.testConnection as jest.Mock).mockResolvedValue({ ok: true, warning: 'No Envoy metrics match the label filter.' });
  await renderLoaded();
  await userEvent.click(screen.getByRole('button', { name: /test connection/i }));
  expect(await screen.findByRole('status')).toHaveTextContent('Connected. No Envoy metrics match the label filter.');
});
