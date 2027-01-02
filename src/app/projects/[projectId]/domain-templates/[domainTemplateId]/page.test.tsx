import { render, screen } from '@testing-library/react';
import DomainTemplateDetailPage from './page';

jest.mock('next/navigation', () => ({
  useParams: () => ({ projectId: 'p1', domainTemplateId: 't1' }),
  useRouter: () => ({ push: jest.fn() }),
}));
jest.mock('@/lib/api', () => ({
  domainTemplatesApi: {
    get: jest.fn().mockResolvedValue({ id: 't1', name: 'public', status: 'active', exposureType: 'LoadBalancer', listeners: [] }),
    getManifests: jest.fn().mockResolvedValue(null),
    listDomains: jest.fn().mockResolvedValue({ data: [] }),
    listDynamicModules: jest.fn().mockResolvedValue([
      { url: 'https://example.com/m.so', sha256: 'a'.repeat(64), stopped: false, routes: [], domains: [] },
    ]),
  },
  permissionsApi: { getProjectPermissions: jest.fn() },
}));
import { permissionsApi } from '@/lib/api';

test.each([
  ['an owner', { isOwner: true }, true],
  ['a project admin', { isProjectAdmin: true }, true],
  ['anyone else who can edit templates', { canManageDomainTemplates: true }, false],
])('%s sees the modules; can stop them: %#', async (_who, permissions, canStop) => {
  (permissionsApi.getProjectPermissions as jest.Mock).mockResolvedValue(permissions);
  render(<DomainTemplateDetailPage />);
  expect(await screen.findByText('https://example.com/m.so')).toBeInTheDocument();
  expect(screen.queryAllByRole('button', { name: 'Stop module' })).toHaveLength(canStop ? 1 : 0);
});
