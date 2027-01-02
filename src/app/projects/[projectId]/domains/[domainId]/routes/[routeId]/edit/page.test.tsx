import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import EditRoutePage from './page';

const mockPush = jest.fn();
jest.mock('next/navigation', () => ({
  useParams: () => ({ projectId: 'p1', domainId: 'd1', routeId: 'r1' }),
  useRouter: () => ({ push: mockPush }),
}));
jest.mock('@/lib/api', () => ({
  domainsApi: { get: jest.fn() },
  routesApi: { get: jest.fn(), update: jest.fn(), previewUpdate: jest.fn() },
  kubernetesApi: { listServices: jest.fn() },
  projectNamespacesApi: { list: jest.fn() },
  clientAttachmentsApi: { listRouteClients: jest.fn() },
  clientsApi: { list: jest.fn() },
  projectsApi: { getCapabilities: jest.fn() },
}));
jest.mock('@/lib/api/ai', () => ({ aiApi: { getStatus: jest.fn().mockResolvedValue({ enabled: false }) } }));
jest.mock('@/hooks/useMatcherConflictCheck', () => ({ useMatcherConflictCheck: () => ({ conflicts: [], isChecking: false }) }));
import { clientAttachmentsApi, domainsApi, kubernetesApi, projectNamespacesApi, projectsApi, routesApi } from '@/lib/api';

const lua = { type: 'Inline', inline: 'function envoy_on_request(h) end' };
const dynamicModule = { url: 'https://example.com/m.so', sha256: 'a'.repeat(64) };
const ROUTE = {
  id: 'r1', name: 'users', description: 'users', protocol: 'http', securityMode: 'general', status: 'active',
  config: {
    routeType: 'backend',
    matches: [{ path: { type: 'Prefix', value: '/users' } }],
    backends: [{ type: 'kubernetes', namespace: 'ns1', service: 'svc', port: 80, weight: 100 }],
  },
};
const update = routesApi.update as jest.Mock;
const previewUpdate = routesApi.previewUpdate as jest.Mock;

beforeEach(() => {
  jest.clearAllMocks();
  (domainsApi.get as jest.Mock).mockResolvedValue({ id: 'd1', hostname: 'app.example.com' });
  (kubernetesApi.listServices as jest.Mock).mockResolvedValue([{ name: 'svc', ports: [{ port: 80 }] }]);
  (projectNamespacesApi.list as jest.Mock).mockResolvedValue([{ namespace: 'ns1', referenceGrantCreated: true }]);
  (clientAttachmentsApi.listRouteClients as jest.Mock).mockResolvedValue([]);
  (projectsApi.getCapabilities as jest.Mock).mockResolvedValue({ dynamicModulesAvailable: true, envoyGatewayVersionKnown: true });
  update.mockResolvedValue({});
});

async function open(config: object, extra: object = {}) {
  (routesApi.get as jest.Mock).mockResolvedValue({ ...ROUTE, extensionPolicy: { config, ...extra } });
  render(<EditRoutePage />);
  return screen.findByRole('tab', { name: /^Extensions/ });
}
const save = () => fireEvent.click(screen.getByRole('button', { name: 'Submit Changes' }));

test('saving another change keeps every extension', async () => {
  await open({ lua, dynamicModule });
  fireEvent.change(screen.getByDisplayValue('users'), { target: { value: 'all users' } });
  save();
  await waitFor(() => expect(update).toHaveBeenCalled());
  expect(update.mock.calls[0][3].extensionPolicy).toEqual({ lua, dynamicModule });
});

test('a change of the module alone is saved', async () => {
  fireEvent.click(await open({ dynamicModule }));
  fireEvent.click(screen.getByText('Dynamic Module'));
  fireEvent.change(screen.getByLabelText(/^SHA-256/), { target: { value: 'b'.repeat(64) } });
  save();
  await waitFor(() => expect(update).toHaveBeenCalled());
  expect(update.mock.calls[0][3].extensionPolicy).toEqual({ dynamicModule: { ...dynamicModule, sha256: 'b'.repeat(64) } });
});

test('shows why the server refuses a module', async () => {
  update.mockRejectedValue({ response: { data: { error: 'The checksum is wrong.' } } });
  await open({ dynamicModule });
  fireEvent.change(screen.getByDisplayValue('users'), { target: { value: 'all users' } });
  save();
  expect(await screen.findByText(/The checksum is wrong\./)).toBeInTheDocument();
});

test('the preview shows what the file is', async () => {
  previewUpdate.mockResolvedValue({ currentYaml: 'a', proposedYaml: 'b', dynamicModuleCheck: { sizeBytes: 1048576, arch: 'amd64' } });
  await open({ dynamicModule });
  fireEvent.click(screen.getByRole('tab', { name: 'Preview' }));
  expect(await screen.findByText(/1\.0 MiB/)).toHaveTextContent('amd64');
  expect(previewUpdate.mock.calls[0][3].extensionPolicy).toEqual({ dynamicModule });
});

test('says that an admin stopped the module', async () => {
  fireEvent.click(await open({ dynamicModule }, { dynamicModuleStopped: true }));
  fireEvent.click(screen.getByText('Dynamic Module'));
  expect(screen.getByText('Stopped by an admin')).toBeInTheDocument();
});
