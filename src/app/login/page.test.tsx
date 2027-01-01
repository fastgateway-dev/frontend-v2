import { StrictMode } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import LoginPage from './page';
import { AuthGuard } from '@/components/features/auth-guard';
import { useAuthStore } from '@/stores/auth';
import { authApi, clearTokens, endSession, exchangeProxyJwt, refreshSession, ssoApi } from '@/lib/api';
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
  endSession: jest.fn(),
  ssoApi: { getPublicConfig: jest.fn(), getAuthorizeUrl: () => '#' },
  authApi: { login: jest.fn(), getCurrentUser: jest.fn() },
  permissionsApi: {},
}));
jest.mock('@/lib/utils/load-page', () => ({ loadPage: jest.fn() }));

const refresh = refreshSession as jest.Mock;
const exchange = exchangeProxyJwt as jest.Mock;
const getPublicConfig = ssoApi.getPublicConfig as jest.Mock;
const login = authApi.login as jest.Mock;
const end = endSession as jest.Mock;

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
    expect(button('Sign in again')).toBeNull();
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

describe('after a sign-out that failed', () => {
  const MAY_BE_SIGNED_IN = 'You may still be signed in';

  beforeEach(() => {
    window.localStorage.setItem('fg_signed_out', 'failed');
  });

  // A reload and a second tab start like this too: with the flag and no more.
  it.each(['', 'next=%2Fprojects%2Fp1%2Fdomains', 'passwordChanged=1'])('warns at any address (%j)', async (search) => {
    query = search;

    await open();

    expect(screen.getByRole('heading', { name: MAY_BE_SIGNED_IN })).toBeInTheDocument();
    expect(button('Try again')).toBeEnabled();
    expect(screen.queryByText(SIGNED_OUT)).toBeNull();
    expect(refresh).not.toHaveBeenCalled();
  });

  it('warns after someone opens a page of the app', async () => {
    refresh.mockResolvedValue(ok);
    const { unmount } = await act(async () => render(<AuthGuard>the page</AuthGuard>));
    expect(router.replace).toHaveBeenCalledWith(expect.stringMatching(/^\/login/));
    expect(screen.queryByText('the page')).toBeNull();
    unmount();

    await open();

    expect(screen.getByText(MAY_BE_SIGNED_IN)).toBeInTheDocument();
    expect(refresh).not.toHaveBeenCalled();
  });

  it('says so instead of claiming it worked, and offers every way to sign in', async () => {
    await open();

    expect(screen.getByRole('alert')).toHaveTextContent(MAY_BE_SIGNED_IN);
    expect(screen.getByRole('heading', { name: MAY_BE_SIGNED_IN })).toBeInTheDocument();
    expect(screen.queryByText(SIGNED_OUT)).toBeNull();
    expect(refresh).not.toHaveBeenCalled();
    expect(end).not.toHaveBeenCalled();
    expect(button('Sign in again')).toBeEnabled();
    await expectOtherWays();
    expect(window.localStorage.getItem('fg_signed_out')).toBeNull();
  });

  it('Try again shows the normal signed-out page once it works', async () => {
    end.mockResolvedValue('failed');
    await open();

    await click('Try again');
    expect(screen.getByRole('alert')).toHaveFocus();
    expect(screen.getByRole('alert')).toHaveTextContent(MAY_BE_SIGNED_IN);
    expect(screen.queryByText(/didn't sign you in/)).toBeNull();
    expect(end).toHaveBeenCalledTimes(1);

    end.mockResolvedValue('ended');
    await click('Try again');
    expect(screen.getByRole('heading', { name: SIGNED_OUT })).toBeInTheDocument();
    expect(document.activeElement).toHaveTextContent(SIGNED_OUT);
    expect(screen.queryByText(MAY_BE_SIGNED_IN)).toBeNull();
    expect(window.localStorage.getItem('fg_signed_out')).toBe('1');
    expect(router.replace).not.toHaveBeenCalled();
  });

  // As after a 500: this browser is signed out, the others may not be.
  it('claims no more than is known when the retry finds no session in this browser', async () => {
    end.mockResolvedValue('no_session');
    await open();

    await click('Try again');

    expect(screen.getByRole('alert')).toHaveFocus();
    expect(screen.getByRole('alert')).toHaveTextContent('in this browser or in others');
    expect(screen.getByRole('alert')).toHaveTextContent('sign in and sign out again');
    expect(screen.queryByText(SIGNED_OUT)).toBeNull();
    expect(window.localStorage.getItem('fg_signed_out')).toBe('failed');
  });

  it('shows the signed-out page when another tab finished the sign-out', async () => {
    await open();
    window.localStorage.setItem('fg_signed_out', '1');
    end.mockResolvedValue('no_session');

    await click('Try again');

    expect(screen.getByText(SIGNED_OUT)).toBeInTheDocument();
  });

  it('blocks the other ways while it signs out', async () => {
    end.mockReturnValue(new Promise(() => {}));
    await open();

    await click('Try again');

    expect(button('Sign In')).toBeDisabled();
    expect(button('Sign in again')).toBeDisabled();
    expect(button('Login with Example')).toBeDisabled();
  });

  it('does not open the app on a session this tab still held', async () => {
    useAuthStore.setState({ isLoading: false, isAuthenticated: true });
    end.mockReturnValue(new Promise(() => {}));
    await open();

    await click('Try again');

    expect(screen.getByText(MAY_BE_SIGNED_IN)).toBeInTheDocument();
    expect(router.replace).not.toHaveBeenCalled();
  });

  it('Sign in again continues the session that is still there', async () => {
    refresh.mockResolvedValue(ok);
    await open();

    await click('Sign in again');

    expect(window.localStorage.getItem('fg_signed_out')).toBeNull();
    expect(router.replace).toHaveBeenCalledWith('/projects');
  });
});

describe('when the sign-in config cannot be read at first', () => {
  const config = { enabled: true, providerName: 'Example', proxyJwtEnabled: true };
  beforeEach(() => getPublicConfig.mockRejectedValue({ response: { status: 503 } }));
  afterEach(() => jest.useRealTimers());

  it('Try again after the outage brings back every way to sign in', async () => {
    refresh.mockResolvedValue({ status: 'unavailable' });
    await open();
    expect(screen.getByText(CANT_CHECK)).toBeInTheDocument();
    expect(button('Login with Example')).toBeNull();

    refresh.mockResolvedValue({ status: 'signed_out' });
    getPublicConfig.mockResolvedValue(config);
    await click('Try again');

    expect(screen.getByText(/didn't sign you in/)).toBeInTheDocument();
    expect(button('Sign in again')).toBeEnabled();
    await expectOtherWays();
  });

  it('a password attempt after the outage brings them back', async () => {
    await open();
    expect(button('Login with Example')).toBeNull();

    getPublicConfig.mockResolvedValue(config);
    login.mockRejectedValueOnce({ response: { status: 401, data: { error: 'please use SSO to log in' } } });
    await signInWithPassword();

    expect(button('Login with Example')).toBeEnabled();
    // The automatic sign-in was skipped without the config, so offer it.
    expect(button('Sign in again')).toBeEnabled();
  });

  it('offers Sign in again when the check that sent the person here could not read it', async () => {
    useAuthStore.setState({ isLoading: false });
    getPublicConfig.mockResolvedValue(config);

    await open();

    expect(button('Sign in again')).toBeEnabled();
    expect(refresh).not.toHaveBeenCalled();
  });

  it('they come back without doing anything, and the page then stops asking', async () => {
    jest.useFakeTimers();
    await open();
    await act(() => jest.advanceTimersByTimeAsync(20_000));
    expect(button('Login with Example')).toBeNull();

    getPublicConfig.mockResolvedValue(config);
    await act(() => jest.advanceTimersByTimeAsync(5_000));
    expect(button('Login with Example')).toBeEnabled();
    expect(passwordField()).toBeInTheDocument();

    const asked = getPublicConfig.mock.calls.length;
    await act(() => jest.advanceTimersByTimeAsync(60_000));
    expect(getPublicConfig).toHaveBeenCalledTimes(asked);
    // Only the config is asked for again, never a session.
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(exchange).not.toHaveBeenCalled();
  });
});

describe.each(['1', 'failed'])('a sign-in that does not finish keeps the signed-out flag (%s)', (value) => {
  beforeEach(() => window.localStorage.setItem('fg_signed_out', value));
  const flag = () => window.localStorage.getItem('fg_signed_out');

  it('Sign in again, and then Try again signs in', async () => {
    exchange.mockResolvedValue({ status: 'unavailable' });
    await open();
    await click('Sign in again');
    expect(screen.getByText(CANT_CHECK)).toBeInTheDocument();
    expect(flag()).toBe(value);

    exchange.mockResolvedValue(ok);
    await click('Try again');
    expect(flag()).toBeNull();
    expect(router.replace).toHaveBeenCalledWith('/projects');
  });

  it('OIDC', async () => {
    await open();

    await click('Login with Example');

    expect(flag()).toBe(value);
  });
});

const INVALID = 'Invalid username or password';
const USE_SSO = "Your account can't use a password here. Use single sign-on.";
const NOT_NOW = "Can't sign you in right now. Try again.";
const answer = (status: number, data: unknown) => ({ response: { status, data } });

it.each([
  ['wrong credentials', answer(401, { error: 'invalid credentials' }), INVALID],
  ['a 401 without a text', answer(401, ''), INVALID],
  ['a 401 with another text', answer(401, { error: 'account is deactivated' }), INVALID],
  ['an account that must use SSO', answer(401, { error: 'please use SSO to log in' }), USE_SSO],
  ['that text on another status', answer(500, { error: 'please use SSO to log in' }), NOT_NOW],
  ['a 403', answer(403, { error: 'blocked' }), NOT_NOW],
  ['a 502', answer(502, { error: 'Backend unavailable' }), NOT_NOW],
  ['no answer', new Error('Network Error'), NOT_NOW],
])('a password sign-in that fails with %s says so and keeps what was typed', async (_label, failure, message) => {
  await open();
  login.mockRejectedValue(failure);

  await signInWithPassword();

  expect(screen.getByRole('alert').textContent).toBe(message);
  expect(screen.getByLabelText('Username')).toHaveValue('ana');
  expect(passwordField()).toHaveValue('example-password');
  expect(button('Sign In')).toBeEnabled();
  expect(loadPage).not.toHaveBeenCalled();
});
