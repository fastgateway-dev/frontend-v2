import { StrictMode } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import LoginPage from './page';
import { useAuthStore } from '@/stores/auth';
import { authApi, clearTokens, exchangeProxyJwt, refreshSession, ssoApi } from '@/lib/api';
import { loadPage } from '@/lib/utils/load-page';

let query = '';
const router = { push: jest.fn(), replace: jest.fn() };
jest.mock('next/navigation', () => ({
  useRouter: () => router,
  useSearchParams: () => new URLSearchParams(query),
}));
jest.mock('@/lib/api', () => ({
  ...jest.requireActual('@/lib/api/client'),
  refreshSession: jest.fn(),
  exchangeProxyJwt: jest.fn(),
  ssoApi: { getPublicConfig: jest.fn(), getAuthorizeUrl: () => '#' },
  authApi: { login: jest.fn(), getCurrentUser: jest.fn() },
  permissionsApi: {},
}));
jest.mock('@/lib/utils/load-page', () => ({ loadPage: jest.fn() }));

const refresh = refreshSession as jest.Mock;
const exchange = exchangeProxyJwt as jest.Mock;
const getPublicConfig = ssoApi.getPublicConfig as jest.Mock;
const login = authApi.login as jest.Mock;

const CANT_CHECK = "Can't check your sign-in";
const SIGNED_OUT = "You're signed out";
const PASSWORD_CHANGED = 'Your password was changed. Sign in again with the new password.';
const ok = { status: 'ok', accessToken: 'token' };

const initial = useAuthStore.getInitialState();
beforeEach(() => {
  query = '';
  jest.resetAllMocks();
  clearTokens();
  window.localStorage.clear();
  useAuthStore.setState(initial, true);
  refresh.mockResolvedValue({ status: 'signed_out' });
  exchange.mockResolvedValue({ status: 'signed_out' });
  getPublicConfig.mockResolvedValue({ enabled: true, providerName: 'Example', proxyJwtEnabled: true });
  (authApi.getCurrentUser as jest.Mock).mockResolvedValue({ id: 'ana', username: 'ana' });
});

const open = () =>
  act(async () => {
    render(
      <StrictMode>
        <LoginPage />
      </StrictMode>
    );
  });
const click = (name: string) =>
  act(async () => {
    fireEvent.click(screen.getByRole('button', { name }));
  });
const button = (name: string) => screen.queryByRole('button', { name });
const passwordField = () => screen.queryByLabelText('Password');

async function signInWithPassword() {
  fireEvent.change(screen.getByLabelText('Username'), { target: { value: 'ana' } });
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'example-password' } });
  await click('Sign In');
}

/** What every state must offer: the password form and OIDC. */
async function expectOtherWays() {
  expect(button('Login with Example')).toBeEnabled();
  await signInWithPassword();
  expect(login).toHaveBeenCalledWith({ username: 'ana', password: 'example-password' });
  expect(loadPage).toHaveBeenCalledWith('/projects');
}

describe('without the signed-out flag', () => {
  it('shows a spinner while it checks, then the form', async () => {
    let answer!: (result: unknown) => void;
    refresh.mockReturnValue(new Promise((resolve) => (answer = resolve)));

    await open();
    expect(screen.getByRole('status', { name: 'Checking your sign-in' })).toBeInTheDocument();
    expect(passwordField()).toBeNull();

    await act(async () => answer({ status: 'signed_out' }));
    expect(passwordField()).toBeInTheDocument();
    expect(screen.queryByText(SIGNED_OUT)).toBeNull();
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(exchange).toHaveBeenCalledTimes(1);
    await expectOtherWays();
  });

  it.each([
    ['', '/projects'],
    ['next=%2Fprojects%2Fp1%2Fdomains', '/projects/p1/domains'],
    ['next=https%3A%2F%2Fevil.example.com', '/projects'],
    ['next=%2F%2Fevil.example.com', '/projects'],
  ])('signs in and opens the page asked for (%j)', async (search, path) => {
    query = search;
    exchange.mockResolvedValue(ok);

    await open();

    expect(router.replace).toHaveBeenCalledWith(path);
    expect(passwordField()).toBeNull();
  });

  it('does not repeat the check that sent the person here', async () => {
    useAuthStore.setState({ isLoading: false });

    await open();

    expect(refresh).not.toHaveBeenCalled();
    expect(passwordField()).toBeInTheDocument();
  });
});

describe('with the signed-out flag', () => {
  beforeEach(() => window.localStorage.setItem('fg_signed_out', '1'));

  it('asks for no session and offers every way to sign in', async () => {
    await open();

    expect(screen.getByRole('heading', { name: SIGNED_OUT })).toBeInTheDocument();
    const signInAgain = button('Sign in again')!;
    expect(signInAgain.compareDocumentPosition(passwordField()!)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(refresh).not.toHaveBeenCalled();
    expect(exchange).not.toHaveBeenCalled();
    await expectOtherWays();
  });

  it.each([
    ['off', () => Promise.resolve({ enabled: true, providerName: 'Example', proxyJwtEnabled: false })],
    ['unknown', () => Promise.reject(new Error('offline'))],
  ])('has no Sign in again when JWT is %s', async (_label, answer) => {
    getPublicConfig.mockImplementation(answer);

    await open();

    expect(screen.getByText(SIGNED_OUT)).toBeInTheDocument();
    expect(button('Sign in again')).toBeNull();
    expect(passwordField()).toBeInTheDocument();
  });

  it('stays although this tab still holds a session that another tab ended', async () => {
    useAuthStore.setState({ isLoading: false, isAuthenticated: true });

    await open();

    expect(screen.getByText(SIGNED_OUT)).toBeInTheDocument();
    expect(router.replace).not.toHaveBeenCalled();
  });

  it('Sign in again signs in and opens the page asked for', async () => {
    query = 'next=%2Fprojects%2Fp1%2Fdomains';
    exchange.mockResolvedValue(ok);
    await open();

    await click('Sign in again');

    expect(window.localStorage.getItem('fg_signed_out')).toBeNull();
    expect(router.replace).toHaveBeenCalledWith('/projects/p1/domains');
  });

  it('says so when Sign in again does not work, and tries once per click', async () => {
    await open();

    await click('Sign in again');

    expect(screen.getByText(/didn't sign you in/)).toBeInTheDocument();
    expect(document.activeElement).toHaveTextContent(SIGNED_OUT);
    expect(document.activeElement).toHaveTextContent("didn't sign you in");
    expect(exchange).toHaveBeenCalledTimes(1);
    expect(button('Sign in again')).toBeEnabled();
    await expectOtherWays();
  });

  it('keeps what was typed, and blocks the password form, while it signs in', async () => {
    await open();
    fireEvent.change(screen.getByLabelText('Username'), { target: { value: 'owner' } });
    let answer!: (result: unknown) => void;
    exchange.mockReturnValue(new Promise((resolve) => (answer = resolve)));

    await click('Sign in again');
    expect(button('Sign In')).toBeDisabled();

    await act(async () => answer({ status: 'signed_out' }));
    expect(button('Sign In')).toBeEnabled();
    expect(screen.getByLabelText('Username')).toHaveValue('owner');
  });
});

describe('when the automatic sign-in failed', () => {
  it.each([
    ['refused', { signInError: '<b>account</b> is deactivated' }, '<b>account</b> is deactivated'],
    ['not checked', { signInError: CANT_CHECK }, CANT_CHECK],
    ['unavailable', { unavailable: true }, CANT_CHECK],
  ])('shows the message as text, Try again and the other ways (%s)', async (_label, state, message) => {
    useAuthStore.setState({ isLoading: false, ...state });

    await open();

    expect(screen.getByRole('alert')).toHaveTextContent(message);
    expect(refresh).not.toHaveBeenCalled();
    expect(button('Sign in again')).toBeNull();
    await expectOtherWays();
  });

  it('checks once on load, and again only when asked', async () => {
    exchange.mockResolvedValue({ status: 'unavailable' });
    await open();
    expect(screen.getByText(CANT_CHECK)).toBeInTheDocument();
    expect(exchange).toHaveBeenCalledTimes(1);

    exchange.mockResolvedValue({ status: 'denied', reason: 'account is deactivated' });
    await click('Try again');
    expect(screen.getByRole('heading', { name: 'account is deactivated' })).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveFocus();
    expect(exchange).toHaveBeenCalledTimes(2);

    exchange.mockResolvedValue(ok);
    await click('Try again');
    expect(router.replace).toHaveBeenCalledWith('/projects');
  });
});

describe('after a password change ended the session', () => {
  beforeEach(() => {
    query = 'passwordChanged=1';
  });

  it('says why and signs in only when asked', async () => {
    exchange.mockResolvedValue(ok);
    await open();

    expect(screen.getByText(PASSWORD_CHANGED)).toBeInTheDocument();
    expect(passwordField()).toBeInTheDocument();
    expect(refresh).not.toHaveBeenCalled();
    expect(exchange).not.toHaveBeenCalled();

    await click('Sign in again');
    expect(router.replace).toHaveBeenCalledWith('/projects');
  });

  it('offers the password form and OIDC, and no Sign in again when JWT is off', async () => {
    getPublicConfig.mockResolvedValue({ enabled: true, providerName: 'Example', proxyJwtEnabled: false });
    await open();

    expect(button('Sign in again')).toBeNull();
    await expectOtherWays();
  });
});

it('a Try again that finds nobody leaves the form, and says so', async () => {
  useAuthStore.setState({ isLoading: false, unavailable: true });
  await open();

  await click('Try again');

  expect(screen.queryByText(CANT_CHECK)).toBeNull();
  expect(document.activeElement).toHaveTextContent("didn't sign you in");
  expect(button('Sign in again')).toBeEnabled();
  expect(passwordField()).toBeInTheDocument();
});

it('shows no password-change notice otherwise', async () => {
  await open();

  expect(screen.queryByText(PASSWORD_CHANGED)).toBeNull();
});

it('a refused password shows an error and leaves the page usable', async () => {
  await open();
  login.mockRejectedValue({ response: { status: 401 } });

  await signInWithPassword();

  expect(screen.getByText('Invalid username or password')).toBeInTheDocument();
  expect(button('Sign In')).toBeEnabled();
  expect(loadPage).not.toHaveBeenCalled();
});
