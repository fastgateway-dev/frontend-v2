import { act, fireEvent, render, screen } from '@testing-library/react';
import CreateCertificateIssuerPage from './page';
import {
  MLDSA_BROWSER_WARNING,
  MLDSA_CERT_MANAGER_HELP,
  MLDSA_ISSUER_WARNING,
} from '@/lib/utils/key-spec';
import { certificateIssuersApi } from '@/lib/api/certificate-issuers';

jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: jest.fn() }),
}));
jest.mock('@/lib/api/certificate-issuers', () => ({
  certificateIssuersApi: { create: jest.fn() },
}));
jest.mock('@/lib/api/dns-credentials', () => ({
  dnsCredentialsApi: { list: jest.fn().mockResolvedValue([]) },
}));

const create = certificateIssuersApi.create as jest.Mock;

beforeEach(() => {
  create.mockReset().mockResolvedValue({ id: 'i1' });
});

async function renderPage() {
  await act(async () => {
    render(<CreateCertificateIssuerPage />);
  });
}

const select = (label: string) => screen.getByLabelText(label) as HTMLSelectElement;
const choose = (label: string, value: string) =>
  fireEvent.change(select(label), { target: { value } });
const optionLabels = (label: string) => Array.from(select(label).options, (o) => o.text);

async function submit() {
  fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'ca' } });
  fireEvent.change(screen.getByLabelText('Common Name'), { target: { value: 'internal-ca' } });
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: /create issuer/i }));
  });
}

test('RSA and ECDSA offer the full size lists with their CA defaults', async () => {
  await renderPage();

  expect(optionLabels('Key Size')).toEqual(['2048', '3072', '4096']);
  expect(select('Key Size').value).toBe('4096');
  expect(screen.queryByText(MLDSA_BROWSER_WARNING)).not.toBeInTheDocument();

  choose('Key Algorithm', 'ECDSA');
  expect(optionLabels('Key Size')).toEqual(['P-256', 'P-384', 'P-521']);
  expect(select('Key Size').value).toBe('256');

  choose('Key Algorithm', 'RSA');
  expect(select('Key Size').value).toBe('4096');
});

test('choosing ML-DSA shows parameter sets and warnings, and submits them', async () => {
  await renderPage();

  choose('Key Algorithm', 'MLDSA');

  expect(optionLabels('Parameter set')).toEqual(['ML-DSA-44', 'ML-DSA-65', 'ML-DSA-87']);
  expect(select('Parameter set').value).toBe('65');
  expect(screen.getByText(MLDSA_BROWSER_WARNING)).toBeInTheDocument();
  expect(screen.getByText(MLDSA_CERT_MANAGER_HELP)).toBeInTheDocument();
  expect(screen.getByText(MLDSA_ISSUER_WARNING)).toBeInTheDocument();

  await submit();

  expect(create).toHaveBeenCalledWith(
    expect.objectContaining({ type: 'self_signed_ca', keyAlgorithm: 'MLDSA', keySize: 65 })
  );
});

test('an RSA size picked earlier is not carried over to ML-DSA', async () => {
  await renderPage();

  choose('Key Algorithm', 'RSA');
  choose('Key Size', '4096');
  choose('Key Algorithm', 'MLDSA');
  await submit();

  expect(create).toHaveBeenCalledWith(
    expect.objectContaining({ keyAlgorithm: 'MLDSA', keySize: 65 })
  );
});
