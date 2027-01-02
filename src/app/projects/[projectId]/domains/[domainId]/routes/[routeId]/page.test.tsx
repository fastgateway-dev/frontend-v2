import { fireEvent, render, screen } from '@testing-library/react';
import RouteDetailPage from './page';

jest.mock('next/navigation', () => ({
  useParams: () => ({ projectId: 'p1', domainId: 'd1', routeId: 'r1' }),
  useRouter: () => ({ push: jest.fn() }),
}));
jest.mock('@/lib/api', () => ({
  domainsApi: { get: jest.fn().mockResolvedValue({ id: 'd1', hostname: 'app.example.com' }) },
  routesApi: {
    get: jest.fn(),
    getYamls: jest.fn().mockResolvedValue({ httpRouteYaml: '' }),
    getEffectiveIPs: jest.fn().mockResolvedValue([]),
  },
  permissionsApi: { getProjectPermissions: jest.fn().mockResolvedValue({ permissions: [] }) },
  clientAttachmentsApi: { listRouteClients: jest.fn().mockResolvedValue([]) },
  routeVersionsApi: { list: jest.fn().mockResolvedValue({ data: [], total: 0 }) },
  projectsApi: { get: jest.fn().mockResolvedValue({ id: 'p1' }) },
}));
jest.mock('@/components/logs/LogsTab', () => ({ LogsTab: () => null }));
jest.mock('@/components/metrics/MetricsTab', () => ({ MetricsTab: () => null }));
import { routesApi } from '@/lib/api';

const open = async (extensionPolicy?: object) => {
  (routesApi.get as jest.Mock).mockResolvedValue({
    id: 'r1', name: 'users', protocol: 'http', securityMode: 'general', status: 'active', createdAt: '2027-01-01T00:00:00Z',
    config: { routeType: 'backend', matches: [{ path: { type: 'Prefix', value: '/users' } }], backends: [] },
    extensionPolicy,
  });
  render(<RouteDetailPage />);
  fireEvent.click(await screen.findByRole('tab', { name: /^Extensions/ }));
};

test('shows the dynamic module and that an admin stopped it', async () => {
  await open({ config: { dynamicModule: { url: 'https://example.com/m.so', sha256: 'a'.repeat(64) } }, dynamicModuleStopped: true });
  expect(screen.getByRole('tab', { name: /^Extensions/ })).toHaveTextContent('1');
  expect(screen.getByText('https://example.com/m.so')).toBeInTheDocument();
  expect(screen.getByText('Stopped by an admin')).toBeInTheDocument();
});

test('says when there is none', async () => {
  await open();
  expect(screen.getByText('No dynamic module configured')).toBeInTheDocument();
});
