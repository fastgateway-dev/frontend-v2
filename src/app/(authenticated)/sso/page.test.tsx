import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { signInApi, ssoApi } from '@/lib/api';
import SignInPage from './page';

jest.mock('@/lib/api', () => ({
  ssoApi: { getConfig: jest.fn(), updateConfig: jest.fn() },
  signInApi: { getPolicy: jest.fn(), updatePolicy: jest.fn(), getJwt: jest.fn(), updateJwt: jest.fn(), testJwt: jest.fn() },
}));

const getPolicy = signInApi.getPolicy as jest.Mock;
const updatePolicy = signInApi.updatePolicy as jest.Mock;
const getJwt = signInApi.getJwt as jest.Mock;
const getConfig = ssoApi.getConfig as jest.Mock;

const policy = { allowedDomains: [], allowedEmails: [], autoRegister: true, forceSSO: false, hasPasswordOwner: true };
const oidc = {
  enabled: false,
  providerName: 'Example ID',
  issuerUrl: 'https://id.example.com',
  clientId: 'c',
  scopes: ['openid'],
};
const section = (name: string) => within(screen.getByRole('region', { name }));
const loaded = () => waitFor(() => expect(screen.getAllByRole('button', { name: 'Save' })).toHaveLength(3));

beforeEach(() => {
  jest.resetAllMocks();
  getPolicy.mockResolvedValue(policy);
  getJwt.mockResolvedValue({ enabled: false, providers: [] });
  getConfig.mockResolvedValue(oidc);
});

test('is called Sign-in and has three sections, each with its own Save', async () => {
  render(<SignInPage />);
  expect(screen.getByRole('heading', { level: 1, name: 'Sign-in' })).toBeInTheDocument();
  await loaded();
  for (const name of ['Who may sign in', 'OIDC', 'JWT from a proxy']) {
    expect(section(name).getByRole('heading', { level: 2, name })).toBeInTheDocument();
    expect(section(name).getByRole('button', { name: 'Save' })).toBeInTheDocument();
  }
});

test('an error in one section leaves the edits in another alone', async () => {
  const user = userEvent.setup();
  render(<SignInPage />);
  await loaded();
  await user.type(section('OIDC').getByLabelText('Provider name'), ' edited');
  updatePolicy.mockRejectedValue({ response: { status: 500, data: { error: 'not now' } } });
  await user.click(section('Who may sign in').getByRole('button', { name: 'Save' }));
  expect(await section('Who may sign in').findByRole('alert')).toHaveTextContent('not now');
  expect(section('OIDC').queryByRole('alert')).not.toBeInTheDocument();
  expect(section('OIDC').getByLabelText('Provider name')).toHaveValue('Example ID edited');
});

test('the end of a save takes no focus from another section', async () => {
  const user = userEvent.setup();
  let answer: (saved: unknown) => void = () => {};
  updatePolicy.mockReturnValue(new Promise((resolve) => (answer = resolve)));
  render(<SignInPage />);
  await loaded();
  await user.click(section('Who may sign in').getByRole('button', { name: 'Save' }));
  await user.click(section('OIDC').getByLabelText('Provider name'));
  answer(policy);
  await section('Who may sign in').findByText('Saved.');
  expect(section('OIDC').getByLabelText('Provider name')).toHaveFocus();
});

test('a section that could not be loaded has no form, and can be tried again', async () => {
  const user = userEvent.setup();
  getConfig.mockRejectedValueOnce({ response: { status: 500, data: { error: "can't read the sign-in settings" } } });
  render(<SignInPage />);
  const failed = await section('OIDC').findByRole('alert');
  expect(failed).toHaveTextContent("can't read the sign-in settings");
  expect(section('OIDC').queryByRole('button', { name: 'Save' })).not.toBeInTheDocument();
  expect(section('OIDC').queryByRole('textbox')).not.toBeInTheDocument();
  expect(await section('Who may sign in').findByRole('button', { name: 'Save' })).toBeInTheDocument();

  await user.click(section('OIDC').getByRole('button', { name: 'Try again' }));
  expect(await section('OIDC').findByLabelText('Provider name')).toHaveValue('Example ID');
  expect(screen.getByRole('region', { name: 'OIDC' })).toHaveFocus();
  expect(getPolicy).toHaveBeenCalledTimes(1);
});

test('the JWT warning follows a saved policy', async () => {
  const user = userEvent.setup();
  getJwt.mockResolvedValue({ enabled: true, providers: [] });
  updatePolicy.mockResolvedValue({ ...policy, allowedDomains: ['example.com'] });
  render(<SignInPage />);
  await loaded();
  expect(section('JWT from a proxy').getByText(/everyone the proxy lets through/)).toBeInTheDocument();
  await user.click(section('Who may sign in').getByRole('button', { name: 'Save' }));
  await waitFor(() =>
    expect(section('JWT from a proxy').queryByText(/everyone the proxy lets through/)).not.toBeInTheDocument()
  );
});
