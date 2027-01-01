import { act, fireEvent, render, screen } from '@testing-library/react';
import CreateCertificatePage from './page';
import {
  MLDSA_ACME_HINT,
  MLDSA_BROWSER_WARNING,
  MLDSA_CERT_MANAGER_HELP,
} from '@/lib/utils/key-spec';
import { EG110_NOTE_NEEDS, EG110_NOTE_UNKNOWN } from '@/lib/utils/eg110-gates';
import { certificatesApi, projectsApi } from '@/lib/api';

jest.mock('next/navigation', () => ({
  useParams: () => ({ projectId: 'p1' }),
  useRouter: () => ({ push: jest.fn() }),
}));
jest.mock('@/lib/api', () => ({
  projectsApi: { get: jest.fn(), getCapabilities: jest.fn() },
  certificatesApi: { issuersForProject: jest.fn(), create: jest.fn() },
}));

const getCapabilities = projectsApi.getCapabilities as jest.Mock;
const create = certificatesApi.create as jest.Mock;

const capabilities = (mldsaCertificatesAvailable: boolean) => ({
  envoyGatewayVersionKnown: true,
  mldsaCertificatesAvailable,
});

beforeEach(() => {
  (projectsApi.get as jest.Mock).mockResolvedValue({ id: 'p1', name: 'Project' });
  (certificatesApi.issuersForProject as jest.Mock).mockResolvedValue([
    { id: 'ca', name: 'Private CA', type: 'self_signed_ca' },
    { id: 'le', name: 'ACME', type: 'acme' },
  ]);
  create.mockReset().mockResolvedValue({ certificate: { id: 'c1' } });
  getCapabilities.mockReset().mockResolvedValue(capabilities(true));
  jest.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  jest.restoreAllMocks();
});

async function renderPage() {
  await act(async () => {
    render(<CreateCertificatePage />);
  });
  fireEvent.click(screen.getByRole('button', { name: 'Advanced' }));
}

const select = (label: string) => screen.getByLabelText(label) as HTMLSelectElement;
const choose = (label: string, value: string) =>
  fireEvent.change(select(label), { target: { value } });
const optionLabels = (label: string) => Array.from(select(label).options, (o) => o.text);
const mldsaOption = () =>
  screen.getByRole('option', { name: 'ML-DSA (experimental)' }) as HTMLOptionElement;

async function submit(issuerId = 'ca') {
  fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'cert' } });
  choose('Issuer', issuerId);
  const dns = screen.getByLabelText('DNS Names');
  fireEvent.change(dns, { target: { value: 'a.example' } });
  fireEvent.keyDown(dns, { key: 'Enter' });
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: /create certificate/i }));
  });
}

const sentInput = () => create.mock.calls[0][1];

test('ML-DSA is disabled with a note when the capability is off', async () => {
  getCapabilities.mockResolvedValue(capabilities(false));
  await renderPage();

  expect(mldsaOption().disabled).toBe(true);
  expect(screen.getByText(`ML-DSA: ${EG110_NOTE_NEEDS}`)).toBeInTheDocument();
});

test('ML-DSA is disabled when the capabilities fetch fails', async () => {
  getCapabilities.mockRejectedValue(new Error('down'));
  await renderPage();

  expect(mldsaOption().disabled).toBe(true);
  expect(screen.getByText(`ML-DSA: ${EG110_NOTE_UNKNOWN}`)).toBeInTheDocument();
});

test('choosing ML-DSA shows parameter sets and warnings, and submits them', async () => {
  await renderPage();

  expect(mldsaOption().disabled).toBe(false);
  expect(screen.queryByText(MLDSA_BROWSER_WARNING)).not.toBeInTheDocument();
  choose('Key Algorithm', 'MLDSA');

  expect(optionLabels('Parameter set')).toEqual(['ML-DSA-44', 'ML-DSA-65', 'ML-DSA-87']);
  expect(select('Parameter set').value).toBe('65');
  expect(screen.getByText(MLDSA_BROWSER_WARNING)).toBeInTheDocument();
  expect(screen.getByText(MLDSA_CERT_MANAGER_HELP)).toBeInTheDocument();

  await submit();

  expect(sentInput()).toMatchObject({ keyAlgorithm: 'MLDSA', keySize: 65 });
});

test('ML-DSA with an ACME issuer is refused before the request', async () => {
  await renderPage();
  choose('Key Algorithm', 'MLDSA');

  await submit('le');

  expect(screen.getByText(MLDSA_ACME_HINT)).toBeInTheDocument();
  expect(create).not.toHaveBeenCalled();

  choose('Issuer', 'ca');
  expect(screen.queryByText(MLDSA_ACME_HINT)).not.toBeInTheDocument();
});

test('the ACME hint is shown even if Advanced was collapsed', async () => {
  await renderPage();
  choose('Key Algorithm', 'MLDSA');
  fireEvent.click(screen.getByRole('button', { name: 'Advanced' }));

  await submit('le');

  expect(screen.getByText(MLDSA_ACME_HINT)).toBeInTheDocument();
});

test('Default (RSA) sends neither key field', async () => {
  await renderPage();
  expect(optionLabels('Key Size')).toEqual(['Default (2048)']);
  choose('Key Algorithm', 'RSA');
  choose('Key Algorithm', '');

  await submit();

  expect(sentInput()).not.toHaveProperty('keyAlgorithm');
  expect(sentInput()).not.toHaveProperty('keySize');
});

test('ECDSA preselects P-256 and sends it', async () => {
  await renderPage();
  choose('Key Algorithm', 'ECDSA');
  expect(select('Key Size').value).toBe('256');

  await submit();

  expect(sentInput()).toMatchObject({ keyAlgorithm: 'ECDSA', keySize: 256 });
});

test('an RSA size picked earlier is not carried over to ML-DSA', async () => {
  await renderPage();
  choose('Key Algorithm', 'RSA');
  choose('Key Size', '4096');
  choose('Key Algorithm', 'MLDSA');

  await submit();

  expect(sentInput()).toMatchObject({ keyAlgorithm: 'MLDSA', keySize: 65 });
});
