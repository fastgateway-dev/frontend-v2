import { act, render, screen } from '@testing-library/react';
import CertificateDetailPage from './page';
import { MLDSA_BROWSER_WARNING, MLDSA_EXPORT_NOTE } from '@/lib/utils/key-spec';
import { certificatesApi, permissionsApi } from '@/lib/api';
import type { ManagedCertificate } from '@/types';

jest.mock('next/navigation', () => ({
  useParams: () => ({ projectId: 'p1', certificateId: 'c1' }),
  useRouter: () => ({ push: jest.fn() }),
}));
jest.mock('@/lib/api', () => ({
  certificatesApi: { get: jest.fn(), getDistribution: jest.fn(), issuersForProject: jest.fn() },
  permissionsApi: { getProjectPermissions: jest.fn() },
}));

beforeEach(() => {
  (certificatesApi.getDistribution as jest.Mock).mockRejectedValue(new Error('404'));
  (certificatesApi.issuersForProject as jest.Mock).mockResolvedValue([]);
  (permissionsApi.getProjectPermissions as jest.Mock).mockResolvedValue({
    isOwner: true, isProjectAdmin: false, permissions: [],
  });
});

async function renderPage(over: Partial<ManagedCertificate>) {
  (certificatesApi.get as jest.Mock).mockResolvedValue({
    id: 'c1', projectId: 'p1', name: 'client-cert', issuerId: 'i1', usage: 'client',
    status: 'ready', createdAt: '2027-01-01T00:00:00Z', keyMode: 'managed', ...over,
  });
  await act(async () => {
    render(<CertificateDetailPage />);
  });
}

const keyLabel = () => screen.queryByText('Key', { selector: 'label' });

test('a managed ML-DSA certificate shows its key, the warning and the export note', async () => {
  await renderPage({ keyAlgorithm: 'MLDSA', keySize: 65 });

  expect(keyLabel()).toBeInTheDocument();
  expect(screen.getByText('ML-DSA-65')).toBeInTheDocument();
  expect(screen.getByText(MLDSA_BROWSER_WARNING)).toBeInTheDocument();
  expect(screen.getByText(MLDSA_EXPORT_NOTE)).toBeInTheDocument();
});

test('a CSR-mode Ed25519 certificate shows its key and no export note', async () => {
  await renderPage({ keyMode: 'csr', keyAlgorithm: 'Ed25519' });

  expect(screen.getByText('Ed25519')).toBeInTheDocument();
  expect(screen.queryByText(MLDSA_BROWSER_WARNING)).not.toBeInTheDocument();
  expect(screen.queryByText(MLDSA_EXPORT_NOTE)).not.toBeInTheDocument();
});

test('a CSR-mode ML-DSA certificate has no export note', async () => {
  await renderPage({ keyMode: 'csr', keyAlgorithm: 'MLDSA', keySize: 44 });

  expect(screen.getByText(MLDSA_BROWSER_WARNING)).toBeInTheDocument();
  expect(screen.queryByText(MLDSA_EXPORT_NOTE)).not.toBeInTheDocument();
});

test('a certificate with no key algorithm shows no Key row', async () => {
  await renderPage({});

  expect(keyLabel()).not.toBeInTheDocument();
  expect(screen.queryByText(MLDSA_EXPORT_NOTE)).not.toBeInTheDocument();
});
