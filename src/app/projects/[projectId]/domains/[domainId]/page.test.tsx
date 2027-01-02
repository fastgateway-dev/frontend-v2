import { fireEvent, render, screen } from '@testing-library/react';
import DomainDetailPage from './page';

jest.mock('next/navigation', () => ({
  useParams: () => ({ projectId: 'p1', domainId: 'd1' }),
  useRouter: () => ({ push: jest.fn() }),
}));
jest.mock('@/lib/api', () => ({
  domainsApi: {
    get: jest.fn().mockResolvedValue({ id: 'd1', hostname: 'app.example.com', status: 'active', createdAt: '2027-01-01T00:00:00Z' }),
    getSettings: jest.fn(),
    getYamls: jest.fn().mockResolvedValue({}),
    getEntrypoint: jest.fn().mockRejectedValue({}),
  },
  routesApi: { list: jest.fn().mockResolvedValue({ data: [] }) },
  permissionsApi: { getProjectPermissions: jest.fn().mockResolvedValue({ permissions: [] }) },
  projectsApi: { get: jest.fn().mockResolvedValue({ id: 'p1' }) },
}));
jest.mock('@/lib/api/ai', () => ({ aiApi: { getStatus: jest.fn().mockResolvedValue({ enabled: false }) } }));
jest.mock('@/lib/api/dns-records', () => ({ dnsRecordsApi: { get: jest.fn().mockResolvedValue(null) } }));
jest.mock('@/lib/api/dns-zones', () => ({ dnsZonesApi: { list: jest.fn().mockResolvedValue([]) } }));
jest.mock('@/lib/api/dns-credentials', () => ({ dnsCredentialsApi: { list: jest.fn().mockResolvedValue([]) } }));
jest.mock('@/components/logs/LogsTab', () => ({ LogsTab: () => null }));
jest.mock('@/components/metrics/MetricsTab', () => ({ MetricsTab: () => null }));
import { domainsApi } from '@/lib/api';

const extensionPolicy = { dynamicModule: { url: 'https://example.com/m.so', sha256: 'a'.repeat(64) } };
const open = async (settings: object) => {
  (domainsApi.getSettings as jest.Mock).mockResolvedValue({ extensionPolicy, ...settings });
  render(<DomainDetailPage />);
  fireEvent.click(await screen.findByRole('tab', { name: /Settings/ }));
  if (!screen.queryByText('Dynamic Module')) fireEvent.click(screen.getByText('Extensions'));
  fireEvent.click(screen.getByText('Dynamic Module'));
};

test('shows the module and links to the routes that skip it', async () => {
  await open({ dynamicModuleStopped: true, routesSkippingDynamicModule: [{ id: 'r1', name: 'users' }] });
  expect(screen.getByText('https://example.com/m.so')).toBeInTheDocument();
  expect(screen.getByText('Stopped by an admin')).toBeInTheDocument();
  expect(screen.getByText(/doesn't run on these routes/)).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'users' })).toHaveAttribute('href', '/projects/p1/domains/d1/routes/r1');
});

test('says nothing about skipping when every route runs it', async () => {
  await open({});
  expect(screen.getByText('https://example.com/m.so')).toBeInTheDocument();
  expect(screen.queryByText(/doesn't run on these routes/)).not.toBeInTheDocument();
});
