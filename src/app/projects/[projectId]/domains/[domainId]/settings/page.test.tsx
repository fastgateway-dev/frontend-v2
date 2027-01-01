import { act, render, screen, waitFor, fireEvent } from '@testing-library/react';
import DomainSettingsPage from './page';

const mockPush = jest.fn();

jest.mock('next/navigation', () => ({
  useParams: () => ({ projectId: 'p1', domainId: 'd1' }),
  useRouter: () => ({ push: mockPush }),
}));
jest.mock('@/lib/api', () => ({
  projectsApi: { getCapabilities: jest.fn().mockResolvedValue({}) },
  domainTemplatesApi: { get: jest.fn() },
  domainsApi: {
    get: jest.fn().mockResolvedValue({ id: 'd1', hostname: 'app.example.com' }),
    getSettings: jest.fn().mockResolvedValue(null),
    getYamls: jest.fn(),
    updateSettings: jest.fn(),
    previewSettings: jest.fn().mockResolvedValue({}),
    listTLSSecrets: jest.fn(),
  },
}));
jest.mock('@/lib/api/ai', () => ({ aiApi: { getStatus: jest.fn().mockResolvedValue({ enabled: false }) } }));
jest.mock('@/lib/api/dns-records', () => ({ dnsRecordsApi: { get: jest.fn().mockResolvedValue(null) } }));
jest.mock('@/lib/api/dns-zones', () => ({ dnsZonesApi: { list: jest.fn().mockResolvedValue([]) } }));
jest.mock('@/lib/api/dns-credentials', () => ({ dnsCredentialsApi: { list: jest.fn().mockResolvedValue([]) } }));
import { domainsApi } from '@/lib/api';

const NOTICE_HEADING = 'Settings saved. Check these warnings:';
const DOMAIN_PATH = '/projects/p1/domains/d1';

const updateSettings = domainsApi.updateSettings as jest.Mock;
const getYamls = domainsApi.getYamls as jest.Mock;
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
