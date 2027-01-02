import { act, render, screen, waitFor, fireEvent, within } from '@testing-library/react';
import DomainSettingsPage from './page';

const mockPush = jest.fn();

jest.mock('next/navigation', () => ({
  useParams: () => ({ projectId: 'p1', domainId: 'd1' }),
  useRouter: () => ({ push: mockPush }),
}));
jest.mock('@/lib/api', () => ({
  certificatesApi: { get: jest.fn() },
  projectsApi: { getCapabilities: jest.fn().mockResolvedValue({}) },
  domainTemplatesApi: { get: jest.fn() },
  domainsApi: {
    get: jest.fn().mockResolvedValue({ id: 'd1', hostname: 'app.example.com' }),
    getSettings: jest.fn().mockResolvedValue(null),
    getYamls: jest.fn(),
    update: jest.fn(),
    updateSettings: jest.fn(),
    previewSettings: jest.fn().mockResolvedValue({}),
    listTLSSecrets: jest.fn(),
  },
}));
jest.mock('@/lib/api/ai', () => ({ aiApi: { getStatus: jest.fn().mockResolvedValue({ enabled: false }) } }));
jest.mock('@/lib/api/dns-records', () => ({ dnsRecordsApi: { get: jest.fn().mockResolvedValue(null) } }));
jest.mock('@/lib/api/dns-zones', () => ({ dnsZonesApi: { list: jest.fn().mockResolvedValue([]) } }));
jest.mock('@/lib/api/dns-credentials', () => ({ dnsCredentialsApi: { list: jest.fn().mockResolvedValue([]) } }));
import { certificatesApi, domainsApi, projectsApi } from '@/lib/api';
import {
  HTTP3_MLDSA_REFUSAL,
  MLDSA_SWITCH_CUSTOM_SIGALGS,
  MLDSA_SWITCH_HELP,
  MLDSA_SWITCH_LABEL,
  MLDSA_SWITCH_TLS12_NOTE,
} from '@/lib/utils/key-spec';
import { EG110_NOTE_NEEDS } from '@/lib/utils/eg110-gates';

const NOTICE_HEADING = 'Settings saved. Check these warnings:';
const DOMAIN_PATH = '/projects/p1/domains/d1';

const updateSettings = domainsApi.updateSettings as jest.Mock;
const updateDomain = domainsApi.update as jest.Mock;
const getYamls = domainsApi.getYamls as jest.Mock;
const getSettings = domainsApi.getSettings as jest.Mock;
const getCapabilities = projectsApi.getCapabilities as jest.Mock;
const getDomain = domainsApi.get as jest.Mock;
const listTLSSecrets = domainsApi.listTLSSecrets as jest.Mock;
const getCertificate = certificatesApi.get as jest.Mock;
const scrollIntoView = jest.fn();

beforeAll(() => {
  // jsdom does not implement scrollIntoView.
  Element.prototype.scrollIntoView = scrollIntoView;
});

afterAll(() => {
  delete (Element.prototype as Partial<Element>).scrollIntoView;
});

beforeEach(() => {
  mockPush.mockClear();
  scrollIntoView.mockClear();
  updateSettings.mockReset();
  updateDomain.mockReset();
  getSettings.mockReset().mockResolvedValue(null);
  getCapabilities.mockReset().mockResolvedValue({});
  getDomain.mockReset().mockResolvedValue({ id: 'd1', hostname: 'app.example.com' });
  listTLSSecrets.mockReset().mockResolvedValue({ secrets: [], availableNamespaces: ['fastgateway-system'] });
  getCertificate.mockReset();
  getYamls.mockReset().mockResolvedValue({ clientTrafficPolicyYaml: 'ctp: before-save' });
});

async function renderPage() {
  render(<DomainSettingsPage />);
  return screen.findByRole('button', { name: 'Save Settings' });
}

// The button is disabled while a save is in flight. act lets the save's promises settle.
async function clickSave() {
  const button = screen.getByRole('button', { name: 'Save Settings' });
  await waitFor(() => expect(button).toBeEnabled());
  await act(async () => {
    fireEvent.click(button);
  });
}

test('shows save warnings, stays on the page, and clears them on the next save', async () => {
  updateSettings.mockResolvedValueOnce({ warnings: ['w1', 'w2'] });
  await renderPage();

  await clickSave();

  expect(await screen.findByText(NOTICE_HEADING)).toBeInTheDocument();
  expect(screen.getByText('w1')).toBeInTheDocument();
  expect(screen.getByText('w2')).toBeInTheDocument();
  expect(mockPush).not.toHaveBeenCalled();

  updateSettings.mockRejectedValueOnce({ response: { data: { error: 'boom' } } });
  await clickSave();

  expect(await screen.findByText('boom')).toBeInTheDocument();
  expect(screen.queryByText(NOTICE_HEADING)).not.toBeInTheDocument();
  expect(mockPush).not.toHaveBeenCalled();
});

test.each([
  ['a null response', null],
  ['a response without warnings', {}],
])('returns to the domain page after a save with %s', async (_name, response) => {
  updateSettings.mockResolvedValueOnce(response);
  await renderPage();

  await clickSave();

  await waitFor(() => expect(mockPush).toHaveBeenCalledWith(DOMAIN_PATH));
  expect(screen.queryByText(NOTICE_HEADING)).not.toBeInTheDocument();
});

test('reloads the manifests after a warned save and drops the pending diff', async () => {
  (domainsApi.previewSettings as jest.Mock).mockResolvedValueOnce({
    proposedClientTrafficPolicyYaml: 'ctp: proposed',
  });
  updateSettings.mockResolvedValueOnce({ warnings: ['w1'] });
  await renderPage();

  fireEvent.click(screen.getByRole('tab', { name: 'Manifests' }));
  expect(await screen.findByText('ClientTrafficPolicy (Proposed Changes)')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('tab', { name: 'Settings' }));

  getYamls.mockResolvedValue({ clientTrafficPolicyYaml: 'ctp: after-save' });
  await clickSave();
  await screen.findByText(NOTICE_HEADING);
  await waitFor(() => expect(screen.getByRole('button', { name: 'Save Settings' })).toBeEnabled());

  (domainsApi.previewSettings as jest.Mock).mockReturnValueOnce(new Promise(() => {}));
  fireEvent.click(screen.getByRole('tab', { name: 'Manifests' }));

  expect(screen.getByText('ctp: after-save')).toBeInTheDocument();
  expect(screen.queryByText('ClientTrafficPolicy (Proposed Changes)')).not.toBeInTheDocument();
});

test('scrolls the save error into view', async () => {
  updateSettings.mockRejectedValueOnce({ response: { data: { error: 'boom' } } });
  await renderPage();

  await clickSave();

  const error = await screen.findByText('boom');
  await waitFor(() => expect(scrollIntoView).toHaveBeenCalled());
  expect(scrollIntoView.mock.contexts).toContain(error);
});

test('keeps the TLS 1.0/1.1 warning with its profile, above the curves field', async () => {
  await renderPage();
  fireEvent.click(screen.getByRole('radio', { name: /^Compatible/ }));

  const warning = screen.getByText(/TLS 1\.0 and 1\.1 are deprecated/);
  const curves = screen.getByLabelText(/^ECDH curves/);
  expect(warning.compareDocumentPosition(curves) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

describe('ML-DSA client certificates switch', () => {
  const openGate = { mldsaCertificatesAvailable: true, envoyGatewayVersionKnown: true };
  const closedGate = { mldsaCertificatesAvailable: false, envoyGatewayVersionKnown: true };

  const enableMTLS = () => screen.getByRole('checkbox', { name: 'Enable mTLS' });
  const mldsaSwitch = () => screen.getByRole('checkbox', { name: MLDSA_SWITCH_LABEL });
  const sentInput = () => updateSettings.mock.calls[0][2];
  // Other gated fields show the same note, so look inside the switch's own block.
  const findGateNote = () => within(screen.getByTestId('mldsa-switch')).findByText(EG110_NOTE_NEEDS);

  async function renderWith(capabilities: object, settings: object | null = null) {
    getCapabilities.mockResolvedValue(capabilities);
    getSettings.mockResolvedValue(settings && { settings });
    updateSettings.mockResolvedValue({});
    await renderPage();
  }

  it('shows only while Enable mTLS is on', async () => {
    await renderWith(openGate);
    expect(screen.queryByText(MLDSA_SWITCH_LABEL)).not.toBeInTheDocument();

    fireEvent.click(enableMTLS());

    expect(mldsaSwitch()).not.toBeChecked();
    expect(screen.getByText(MLDSA_SWITCH_HELP)).toBeInTheDocument();
  });

  it('sends the flag once turned on', async () => {
    await renderWith(openGate);
    fireEvent.click(enableMTLS());
    await waitFor(() => expect(mldsaSwitch()).toBeEnabled());
    fireEvent.click(mldsaSwitch());

    await clickSave();

    expect(sentInput().mtls.acceptMLDSAClientCertificates).toBe(true);
  });

  it('omits the flag when the switch is off', async () => {
    await renderWith(openGate, { mtls: { enabled: true } });

    await clickSave();

    expect(sentInput().mtls.acceptMLDSAClientCertificates).toBeUndefined();
  });

  it('never sends true once mTLS is turned off', async () => {
    await renderWith(openGate, {
      mtls: {
        enabled: true,
        acceptMLDSAClientCertificates: true,
        // Matchers keep the mtls block in the payload while mTLS is off.
        sanWhitelist: [{ type: 'DNS', value: 'client.example.com' }],
      },
    });
    fireEvent.click(enableMTLS());

    await clickSave();

    expect(sentInput().mtls.enabled).toBe(false);
    expect(sentInput().mtls.acceptMLDSAClientCertificates).toBeUndefined();
  });

  it('is disabled with the gate note on a closed gate', async () => {
    await renderWith(closedGate, { mtls: { enabled: true } });

    expect(await findGateNote()).toBeInTheDocument();
    expect(mldsaSwitch()).toBeDisabled();
  });

  it('sends an untouched stored value back on a closed gate', async () => {
    await renderWith(closedGate, { mtls: { enabled: true, acceptMLDSAClientCertificates: true } });
    await findGateNote();
    expect(mldsaSwitch()).toBeChecked();

    await clickSave();

    expect(sentInput().mtls.acceptMLDSAClientCertificates).toBe(true);
  });

  it('lets a stored value be cleared, but not set again, on a closed gate', async () => {
    await renderWith(closedGate, { mtls: { enabled: true, acceptMLDSAClientCertificates: true } });
    await findGateNote();
    expect(mldsaSwitch()).toBeEnabled();

    fireEvent.click(mldsaSwitch());

    expect(mldsaSwitch()).not.toBeChecked();
    expect(mldsaSwitch()).toBeDisabled();
    await clickSave();
    expect(sentInput().mtls.acceptMLDSAClientCertificates).toBeUndefined();
  });

  it('is disabled by a custom signature algorithm list, which is still sent back', async () => {
    const signatureAlgorithms = ['ecdsa_secp256r1_sha256'];
    await renderWith(openGate, { mtls: { enabled: true }, tls: { signatureAlgorithms } });

    expect(screen.getByText(MLDSA_SWITCH_CUSTOM_SIGALGS)).toBeInTheDocument();
    expect(mldsaSwitch()).toBeDisabled();

    await clickSave();

    expect(sentInput().tls.signatureAlgorithms).toEqual(signatureAlgorithms);
  });

  it('forgets a stored value once a save has cleared it', async () => {
    await renderWith(closedGate, { mtls: { enabled: true, acceptMLDSAClientCertificates: true } });
    await findGateNote();
    updateSettings.mockResolvedValue({ warnings: ['w'] });
    fireEvent.click(enableMTLS());
    await clickSave();

    fireEvent.click(enableMTLS());

    expect(mldsaSwitch()).not.toBeChecked();
    expect(mldsaSwitch()).toBeDisabled();
    await clickSave();
    expect(updateSettings.mock.calls[1][2].mtls.enabled).toBe(true);
    expect(updateSettings.mock.calls[1][2].mtls.acceptMLDSAClientCertificates).toBeUndefined();
  });

  it('notes that it has no effect with Max TLS 1.2', async () => {
    await renderWith(openGate, {
      mtls: { enabled: true, acceptMLDSAClientCertificates: true },
      tls: { maxVersion: 'TLS1.2' },
    });

    expect(screen.getByText(MLDSA_SWITCH_TLS12_NOTE)).toBeInTheDocument();
  });
});

describe('HTTP/3 with an ML-DSA server certificate', () => {
  const certId = '0f8c1d2e-3a4b-4c5d-8e9f-0a1b2c3d4e5f';
  const http3Checkbox = () => screen.getByRole('checkbox', { name: 'Enable HTTP/3 (QUIC)' });
  const secretField = () => screen.getByLabelText('TLS Secret Name');

  // A macrotask, so that the effect starting the fetch has run before we look.
  const settleCertificateFetch = () => act(() => new Promise<void>((resolve) => setTimeout(resolve)));

  async function renderWith(domain: object, http3: boolean, keyAlgorithm = 'MLDSA') {
    getDomain.mockResolvedValue({ id: 'd1', hostname: 'app.example.com', ...domain });
    getSettings.mockResolvedValue({ settings: http3 ? { http3: { enabled: true } } : {} });
    getCertificate.mockResolvedValue({ id: certId, keyAlgorithm });
    await renderPage();
    await settleCertificateFetch();
  }

  it('warns under the HTTP/3 checkbox only while it is ticked', async () => {
    await renderWith({ managedCertificateId: certId }, true);

    expect(screen.getByText(HTTP3_MLDSA_REFUSAL)).toBeInTheDocument();
    expect(getCertificate).toHaveBeenCalledWith('p1', certId);

    fireEvent.click(http3Checkbox());
    expect(screen.queryByText(HTTP3_MLDSA_REFUSAL)).not.toBeInTheDocument();

    fireEvent.click(http3Checkbox());
    expect(screen.getByText(HTTP3_MLDSA_REFUSAL)).toBeInTheDocument();
    expect(getCertificate).toHaveBeenCalledTimes(1);
  });

  it('resolves the certificate from a cert-<uuid> TLS secret', async () => {
    await renderWith({ tlsSecretName: `cert-${certId}` }, true);

    expect(getCertificate).toHaveBeenCalledWith('p1', certId);
    // Under the TLS Secret field and under the checkbox.
    expect(screen.getAllByText(HTTP3_MLDSA_REFUSAL)).toHaveLength(2);
    expect(getCertificate).toHaveBeenCalledTimes(1);
  });

  it('warns under the TLS Secret field when an ML-DSA certificate is typed and HTTP/3 is stored on', async () => {
    await renderWith({ tlsSecretName: 'my-tls' }, true);
    expect(getCertificate).not.toHaveBeenCalled();
    // The stored value is what the server checks, not the unsaved checkbox.
    fireEvent.click(http3Checkbox());

    fireEvent.change(secretField(), { target: { value: `cert-${certId}` } });

    expect(await screen.findByText(HTTP3_MLDSA_REFUSAL)).toBeInTheDocument();
    expect(getCertificate).toHaveBeenCalledTimes(1);
  });

  it('does not warn under the TLS Secret field while HTTP/3 is stored off', async () => {
    await renderWith({ tlsSecretName: 'my-tls' }, false);

    await act(async () => {
      fireEvent.change(secretField(), { target: { value: `cert-${certId}` } });
    });

    expect(getCertificate).toHaveBeenCalledWith('p1', certId);
    expect(screen.queryByText(HTTP3_MLDSA_REFUSAL)).not.toBeInTheDocument();
  });

  it('follows the stored HTTP/3 value after a save that stays on the page', async () => {
    updateSettings.mockResolvedValue({ warnings: ['w1'] });
    await renderWith({ tlsSecretName: `cert-${certId}` }, true);
    fireEvent.click(http3Checkbox());

    await clickSave();

    expect(screen.queryByText(HTTP3_MLDSA_REFUSAL)).not.toBeInTheDocument();
  });

  it('warns once Update Certificate switches the domain to an ML-DSA certificate', async () => {
    await renderWith({ tlsSecretName: 'my-tls' }, false);
    fireEvent.click(http3Checkbox());
    expect(screen.queryByText(HTTP3_MLDSA_REFUSAL)).not.toBeInTheDocument();
    updateDomain.mockResolvedValue({
      id: 'd1',
      hostname: 'app.example.com',
      tlsSecretName: `cert-${certId}`,
      managedCertificateId: certId,
    });
    // The button needs a changed name; this one says nothing about the certificate.
    fireEvent.change(secretField(), { target: { value: 'picked-tls' } });
    expect(getCertificate).not.toHaveBeenCalled();

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Update Certificate' }));
    });

    expect(getCertificate).toHaveBeenCalledWith('p1', certId);
    // Only under the checkbox: HTTP/3 is still stored off.
    const warning = screen.getByText(HTTP3_MLDSA_REFUSAL);
    expect(
      http3Checkbox().compareDocumentPosition(warning) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
  });

  it('shows no warning and still saves when the certificate fetch fails', async () => {
    getDomain.mockResolvedValue({ id: 'd1', hostname: 'app.example.com', managedCertificateId: certId });
    getSettings.mockResolvedValue({ settings: { http3: { enabled: true } } });
    getCertificate.mockRejectedValue(new Error('forbidden'));
    updateSettings.mockResolvedValue({});
    await renderPage();
    await settleCertificateFetch();

    expect(getCertificate).toHaveBeenCalledWith('p1', certId);
    expect(screen.queryByText(HTTP3_MLDSA_REFUSAL)).not.toBeInTheDocument();
    await clickSave();
    expect(updateSettings.mock.calls[0][2].http3).toEqual({ enabled: true });
  });

  it('does not warn for an RSA certificate', async () => {
    await renderWith({ managedCertificateId: certId }, true, 'RSA');

    expect(getCertificate).toHaveBeenCalled();
    expect(screen.queryByText(HTTP3_MLDSA_REFUSAL)).not.toBeInTheDocument();
  });

  it('requests no certificate when none is served', async () => {
    await renderWith({}, true);

    expect(getCertificate).not.toHaveBeenCalled();
  });
});

describe('dynamic module', () => {
  const dynamicModule = { url: 'https://example.com/m.so', sha256: 'a'.repeat(64) };
  const open = async (settings: object) => {
    getCapabilities.mockResolvedValue({ dynamicModulesAvailable: true, envoyGatewayVersionKnown: true });
    getSettings.mockResolvedValue({ extensionPolicy: { dynamicModule }, ...settings });
    render(<DomainSettingsPage />);
    fireEvent.click(await screen.findByText('Dynamic Module'));
    await waitFor(() => expect(screen.getByLabelText(/^URL/)).toBeEnabled());
  };

  test('is kept on save and says that it goes live without approval', async () => {
    updateSettings.mockResolvedValue({});
    await open({});
    expect(screen.getByText(/live as soon as you save, without approval/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Save Settings' }));
    await waitFor(() => expect(updateSettings).toHaveBeenCalled());
    expect(updateSettings.mock.calls[0][2].extensionPolicy).toEqual({ dynamicModule });
  });

  test('the preview shows the check', async () => {
    (domainsApi.previewSettings as jest.Mock).mockResolvedValueOnce({ dynamicModuleCheck: { sizeBytes: 2097152, arch: 'arm64' } });
    await open({ dynamicModuleStopped: true });
    expect(screen.getByText('Stopped by an admin')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: /Manifests/ }));
    expect(await screen.findByText(/2\.0 MiB/)).toHaveTextContent('arm64');
  });

  test('the preview says why the server refuses the module', async () => {
    (domainsApi.previewSettings as jest.Mock).mockRejectedValueOnce({ response: { status: 400, data: { error: 'The checksum is wrong.' } } });
    await open({});
    fireEvent.click(screen.getByRole('tab', { name: /Manifests/ }));
    expect(await screen.findByText('The checksum is wrong.')).toBeInTheDocument();
  });
});
