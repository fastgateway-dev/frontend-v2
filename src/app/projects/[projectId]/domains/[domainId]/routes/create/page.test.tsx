import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import CreateRoutePage from './page';

jest.mock('next/navigation', () => ({
  useParams: () => ({ projectId: 'p1', domainId: 'd1' }),
  useRouter: () => ({ push: jest.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));
jest.mock('@/lib/api', () => ({
  domainsApi: { get: jest.fn().mockResolvedValue({ id: 'd1', hostname: 'app.example.com' }) },
  routesApi: { create: jest.fn(), previewCreate: jest.fn() },
  kubernetesApi: { listServices: jest.fn().mockResolvedValue([{ name: 'svc', ports: [{ port: 80 }] }]) },
  projectNamespacesApi: { list: jest.fn().mockResolvedValue([{ namespace: 'ns1', referenceGrantCreated: true }]) },
  projectTeamsApi: { listMyTeams: jest.fn().mockResolvedValue([{ team: { id: 't1', name: 'dev' } }]) },
  clientAttachmentsApi: {},
  clientsApi: { list: jest.fn() },
  projectsApi: { getCapabilities: jest.fn().mockResolvedValue({ dynamicModulesAvailable: true, envoyGatewayVersionKnown: true }) },
}));
jest.mock('@/lib/api/ai', () => ({ aiApi: { getStatus: jest.fn().mockResolvedValue({ enabled: false }) } }));
jest.mock('@/hooks/useMatcherConflictCheck', () => ({ useMatcherConflictCheck: () => ({ conflicts: [], isChecking: false }) }));
import { routesApi } from '@/lib/api';

test('a module that is the only extension is sent, and the preview shows the check', async () => {
  const previewCreate = routesApi.previewCreate as jest.Mock;
  previewCreate.mockResolvedValue({ proposedYaml: 'kind: HTTPRoute', dynamicModuleCheck: { warning: "couldn't reach the URL" } });
  const { container } = render(<CreateRoutePage />);
  await screen.findByRole('tab', { name: /^Extensions/ });
  fireEvent.change(container.querySelector('input[name="name"]')!, { target: { value: 'users' } });
  fireEvent.click(await screen.findByRole('tab', { name: /^Extensions/ }));
  fireEvent.click(screen.getByText('Dynamic Module'));
  const box = screen.getByLabelText('Enable Dynamic Module');
  await waitFor(() => expect(box).toBeEnabled());
  fireEvent.click(box);
  fireEvent.change(screen.getByLabelText(/^URL/), { target: { value: 'https://example.com/m.so' } });
  fireEvent.change(screen.getByLabelText(/^SHA-256/), { target: { value: 'a'.repeat(64) } });
  fireEvent.click(screen.getByRole('tab', { name: 'Preview' }));
  expect(await screen.findByText(/couldn't reach the URL/)).toBeInTheDocument();
  expect(previewCreate.mock.calls[0][2].extensionPolicy).toEqual({ dynamicModule: { url: 'https://example.com/m.so', sha256: 'a'.repeat(64) } });
});
