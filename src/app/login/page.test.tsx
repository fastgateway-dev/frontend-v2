import { StrictMode } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import LoginPage from './page';
import { AuthGuard } from '@/components/features/auth-guard';
import { useAuthStore } from '@/stores/auth';
import { authApi, clearTokens, endSession, exchangeProxyJwt, refreshSession } from '@/lib/api';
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
  ssoApi: { getAuthorizeUrl: () => '/api/v1/auth/sso/authorize' },
  authApi: { login: jest.fn(), getCurrentUser: jest.fn(), getSignInConfig: jest.fn() },
  permissionsApi: {},
}));
jest.mock('@/lib/utils/load-page', () => ({ loadPage: jest.fn() }));

const refresh = refreshSession as jest.Mock;
const exchange = exchangeProxyJwt as jest.Mock;
const getSignInConfig = authApi.getSignInConfig as jest.Mock;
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
  getSignInConfig.mockResolvedValue({ enabled: true, providerName: 'Example', proxyJwtEnabled: true });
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
/** Each Try again says what it is about. */
const clickTryAgain = (about: string) =>
  act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Try again', description: about }));
  });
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
    getSignInConfig.mockImplementation(answer);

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

  it('keeps what was typed while it signs in', async () => {
    await open();
    fireEvent.change(screen.getByLabelText('Username'), { target: { value: 'owner' } });
    let answer!: (result: unknown) => void;
    exchange.mockReturnValue(new Promise((resolve) => (answer = resolve)));

    await click('Sign in again');
    await act(async () => answer({ status: 'signed_out' }));

    expect(screen.getByLabelText('Username')).toHaveValue('owner');
  });

  it('a password can be used while it signs in, and stops that', async () => {
    exchange.mockReturnValue(new Promise(() => {}));
    await open();
    await click('Sign in again');
    expect(button('Login with Example')).toBeEnabled();
    login.mockRejectedValue({ response: { status: 401 } });

    await signInWithPassword();

    expect(exchange.mock.calls[0][0].aborted).toBe(true);
    expect(screen.getByText('Invalid username or password')).toBeInTheDocument();
    // The password was refused, not what the person had asked for before.
    expect(screen.queryByText(/didn't sign you in/)).toBeNull();
    expect(button('Sign in again')).toBeEnabled();
    expect(button('Sign In')).toBeEnabled();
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
    getSignInConfig.mockResolvedValue({ enabled: true, providerName: 'Example', proxyJwtEnabled: false });
    await open();

    expect(button('Sign in again')).toBeNull();
    await expectOtherWays();
  });
});

describe('after a password change was refused and the session had ended', () => {
  const ACCOUNT =
    'Your account changed while the password was being changed, so the new password was not saved. Sign in again.';
  const SESSION = 'Your session ended while the password was being changed. Sign in again.';

  it.each([
    ['account', ACCOUNT],
    ['session', SESSION],
  ])('says why (%s) until the person asks to sign in', async (code, text) => {
    query = `passwordRefused=${code}`;
    exchange.mockResolvedValue(ok);
    await open();

    expect(screen.getByText(text)).toBeInTheDocument();
    expect(screen.queryByText(PASSWORD_CHANGED)).toBeNull();
    expect(passwordField()).toBeInTheDocument();
    expect(refresh).not.toHaveBeenCalled();
    expect(exchange).not.toHaveBeenCalled();
    expect(router.replace).not.toHaveBeenCalled();

    await click('Sign in again');
    expect(router.replace).toHaveBeenCalledWith('/projects');
  });

  it.each(['', 'toString', '<b>Call us</b>'])('shows nothing for another code (%j), and checks as always', async (code) => {
    query = `passwordRefused=${encodeURIComponent(code)}`;
    await open();

    expect(screen.queryByText(/being changed|Call us/)).toBeNull();
    expect(refresh).toHaveBeenCalledTimes(1);
  });
});

it.each(['100% wrong', 'a %41 b', 'a + b & c'])('shows the error of an OIDC sign-in as it is (%s)', async (text) => {
  query = `error=${encodeURIComponent(text)}`;

  await open();

  expect(screen.getByText(`SSO login failed: ${text}`)).toBeInTheDocument();
  expect(passwordField()).toBeInTheDocument();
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

  describe('and then a sign-in that fails too', () => {
    beforeEach(() => exchange.mockResolvedValue({ status: 'denied', reason: 'account is deactivated' }));

    it('shows both messages, and moves to the one about the sign-in', async () => {
      await open();

      await click('Sign in again');

      expect(screen.getByRole('heading', { name: 'account is deactivated' })).toBeInTheDocument();
      expect(screen.getByRole('heading', { name: MAY_BE_SIGNED_IN })).toBeInTheDocument();
      expect(document.activeElement).toHaveTextContent('account is deactivated');
      expect(document.activeElement).not.toHaveTextContent(MAY_BE_SIGNED_IN);
      expect(screen.getAllByRole('button', { name: 'Try again' })).toHaveLength(2);
      await expectOtherWays();
    });

    it('moves there too when both were shown from the start', async () => {
      useAuthStore.setState({ isLoading: false, unavailable: true });
      refresh.mockResolvedValue({ status: 'unavailable' });
      await open();

      await clickTryAgain(CANT_CHECK);

      expect(document.activeElement).toHaveTextContent(CANT_CHECK);
      expect(document.activeElement).not.toHaveTextContent(MAY_BE_SIGNED_IN);
    });

    it('each can be tried again by itself', async () => {
      end.mockResolvedValue('ended');
      await open();
      await click('Sign in again');

      await clickTryAgain('account is deactivated');
      expect(exchange).toHaveBeenCalledTimes(2);
      expect(end).not.toHaveBeenCalled();

      await clickTryAgain(MAY_BE_SIGNED_IN);
      expect(end).toHaveBeenCalledTimes(1);
      expect(exchange).toHaveBeenCalledTimes(2);
      expect(screen.getByText(SIGNED_OUT)).toBeInTheDocument();
      expect(screen.queryByText('account is deactivated')).toBeNull();
      expect(screen.queryByText(MAY_BE_SIGNED_IN)).toBeNull();
    });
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
  beforeEach(() => getSignInConfig.mockRejectedValue({ response: { status: 503 } }));
  afterEach(() => jest.useRealTimers());

  it('Try again after the outage brings back every way to sign in', async () => {
    refresh.mockResolvedValue({ status: 'unavailable' });
    await open();
    expect(screen.getByText(CANT_CHECK)).toBeInTheDocument();
    expect(button('Login with Example')).toBeNull();

    refresh.mockResolvedValue({ status: 'signed_out' });
    getSignInConfig.mockResolvedValue(config);
    await click('Try again');

    expect(screen.getByText(/didn't sign you in/)).toBeInTheDocument();
    expect(button('Sign in again')).toBeEnabled();
    await expectOtherWays();
  });

  it('a password attempt after the outage brings them back', async () => {
    await open();
    expect(button('Login with Example')).toBeNull();

    getSignInConfig.mockResolvedValue(config);
    login.mockRejectedValueOnce({ response: { status: 401, data: { error: 'please use SSO to log in' } } });
    await signInWithPassword();

    expect(button('Login with Example')).toBeEnabled();
    // The automatic sign-in was skipped without the config, so offer it.
    expect(button('Sign in again')).toBeEnabled();
  });

  it('offers Sign in again when the check that sent the person here could not read it', async () => {
    useAuthStore.setState({ isLoading: false, skippedProxyJwt: true });
    getSignInConfig.mockResolvedValue(config);

    await open();

    expect(button('Sign in again')).toBeEnabled();
    expect(refresh).not.toHaveBeenCalled();
  });

  it('they come back without doing anything, and the page then stops asking', async () => {
    jest.useFakeTimers();
    await open();
    await act(() => jest.advanceTimersByTimeAsync(20_000));
    expect(button('Login with Example')).toBeNull();

    getSignInConfig.mockResolvedValue(config);
    await act(() => jest.advanceTimersByTimeAsync(5_000));
    expect(button('Login with Example')).toBeEnabled();
    expect(passwordField()).toBeInTheDocument();

    const asked = getSignInConfig.mock.calls.length;
    await act(() => jest.advanceTimersByTimeAsync(60_000));
    expect(getSignInConfig).toHaveBeenCalledTimes(asked);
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
    // The exchange may have made a session without telling.
    expect(flag()).toBe('failed');

    exchange.mockResolvedValue(ok);
    await clickTryAgain(CANT_CHECK);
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

describe('an account that must use SSO', () => {
  const USE_PROXY = "Your account can't use a password here. Open FastGateway through the access proxy.";
  beforeEach(() => login.mockRejectedValue(answer(401, { error: 'please use SSO to log in' })));

  it.each([
    ['only JWT is on', false, true, USE_PROXY],
    ['only OIDC is on', true, false, USE_SSO],
    ['both are on', true, true, USE_SSO],
  ])('is told where to go when %s', async (_label, enabled, proxyJwtEnabled, message) => {
    getSignInConfig.mockResolvedValue({ enabled, providerName: 'Example', proxyJwtEnabled });
    await open();

    await signInWithPassword();

    expect(screen.getByRole('alert').textContent).toBe(message);
  });

  it('is told so too when the config arrives only after the attempt', async () => {
    getSignInConfig.mockRejectedValue(new Error('offline'));
    await open();
    getSignInConfig.mockResolvedValue({ enabled: false, proxyJwtEnabled: true });

    await signInWithPassword();

    expect(screen.getByRole('alert').textContent).toBe(USE_PROXY);
  });
});

// Point of the flag: another tab signed out while this page signed in by itself.
it.each([
  ['ended', SIGNED_OUT],
  ['failed', 'You may still be signed in'],
])('says so when this page had to undo its own sign-in (%s)', async (result, title) => {
  exchange.mockImplementation(async () => {
    window.localStorage.setItem('fg_signed_out', '1');
    return ok;
  });
  end.mockResolvedValue(result);

  await open();

  expect(screen.getByRole('heading', { name: title })).toBeInTheDocument();
  expect(button('Sign in again')).toBeEnabled();
  expect(router.replace).not.toHaveBeenCalled();
});

it('warns after Sign in again got a session but no user', async () => {
  window.localStorage.setItem('fg_signed_out', '1');
  exchange.mockResolvedValue(ok);
  (authApi.getCurrentUser as jest.Mock).mockRejectedValue({ response: { status: 503 } });
  await open();

  await click('Sign in again');

  expect(screen.getByText('You may still be signed in')).toBeInTheDocument();
  expect(screen.queryByText(SIGNED_OUT)).toBeNull();
});

// The page's own read works, the one of the check does not.
it("offers Sign in again when only the check's config read failed", async () => {
  useAuthStore.setState({ signInConfig: { enabled: true, providerName: 'Example', proxyJwtEnabled: true } as never });
  getSignInConfig.mockRejectedValue(new Error('offline'));

  await open();

  expect(exchange).not.toHaveBeenCalled();
  expect(button('Sign in again')).toBeEnabled();
  exchange.mockResolvedValue(ok);
  getSignInConfig.mockResolvedValue({ enabled: true, providerName: 'Example', proxyJwtEnabled: true });
  await click('Sign in again');
  expect(router.replace).toHaveBeenCalledWith('/projects');
});

describe('a server that never answers', () => {
  const never = () => new Promise<never>(() => {});
  const wait = (ms: number) => act(() => jest.advanceTimersByTimeAsync(ms));
  const STILL_CHECKING = /Still checking/;
  beforeEach(() => jest.useFakeTimers());
  // The store outlives a test, so let every limit pass before the next one.
  afterEach(async () => {
    await wait(60_000);
    jest.useRealTimers();
  });

  it.each([
    ['refresh', () => refresh.mockImplementation(never)],
    ['config read', () => getSignInConfig.mockImplementation(never)],
    ['exchange', () => exchange.mockImplementation(never)],
    ['user', () => {
      exchange.mockResolvedValue(ok);
      (authApi.getCurrentUser as jest.Mock).mockImplementation(never);
    }],
  ])('the first page load offers the password form after 5 s (%s)', async (_label, arrange) => {
    arrange();
    await open();
    await wait(4_999);
    expect(passwordField()).toBeNull();

    await wait(1);

    await signInWithPassword();
    expect(login).toHaveBeenCalledTimes(1);
    expect(loadPage).toHaveBeenCalledWith('/projects');
  });

  it.each([
    ['refresh', () => refresh.mockImplementation(never), refresh],
    ['exchange', () => exchange.mockImplementation(never), exchange],
  ])('the OIDC button stops the check first, then leaves (%s)', async (_label, arrange, request) => {
    arrange();
    await open();
    // The page reads the config itself, but the check may not have got that far.
    await act(() => useAuthStore.getState().loadSignInConfig());
    await wait(5_000);
    const atLeaving: boolean[] = [];
    (loadPage as jest.Mock).mockImplementation(() => {
      atLeaving.push(request.mock.calls[0][0].aborted, useAuthStore.getState().isLoading);
    });

    await click('Login with Example');

    expect(atLeaving).toEqual([true, false]);
    // A full page load that Back does not undo from memory.
    expect((loadPage as jest.Mock).mock.calls).toEqual([['/api/v1/auth/sso/authorize']]);
    expect(router.replace).not.toHaveBeenCalled();
  });

  it('the OIDC button waits for an unwanted session to be ended, which would end the new one too', async () => {
    let finish!: (result: string) => void;
    exchange.mockImplementation(async () => {
      window.localStorage.setItem('fg_signed_out', '1');
      return ok;
    });
    end.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    await open();
    await wait(5_000);

    await click('Login with Example');
    expect(loadPage).not.toHaveBeenCalled();

    await act(async () => finish('ended'));
    expect(loadPage).toHaveBeenCalledWith('/api/v1/auth/sso/authorize');
  });

  it('the OIDC button stops a Sign in again too, and does not say that it failed', async () => {
    window.localStorage.setItem('fg_signed_out', '1');
    exchange.mockImplementation(never);
    await open();
    await click('Sign in again');

    await click('Login with Example');

    expect(exchange.mock.calls[0][0].aborted).toBe(true);
    expect(loadPage).toHaveBeenCalledWith('/api/v1/auth/sso/authorize');
    expect(screen.queryByText(/didn't sign you in/)).toBeNull();
  });

  it('the check goes on behind the form, and keeps what was typed', async () => {
    let answer!: (result: unknown) => void;
    refresh.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    await open();
    await wait(5_000);
    expect(screen.getByRole('status')).toHaveTextContent(STILL_CHECKING);
    fireEvent.change(screen.getByLabelText('Username'), { target: { value: 'owner' } });

    await wait(10_000);
    expect(screen.getByRole('alert')).toHaveTextContent(CANT_CHECK);
    expect(screen.queryByText(STILL_CHECKING)).toBeNull();
    expect(screen.getByLabelText('Username')).toHaveValue('owner');

    // Too late.
    await act(async () => answer(ok));
    expect(router.replace).not.toHaveBeenCalled();
  });

  it('a slow check still signs in', async () => {
    let answer!: (result: unknown) => void;
    exchange.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    await open();
    await wait(8_000);

    await act(async () => answer(ok));

    expect(router.replace).toHaveBeenCalledWith('/projects');
  });

  it('Try again works as soon as the server has recovered', async () => {
    refresh.mockImplementation(never);
    getSignInConfig.mockImplementation(never);
    await open();
    await wait(15_000);
    expect(screen.getByText(CANT_CHECK)).toBeInTheDocument();

    refresh.mockResolvedValue({ status: 'signed_out' });
    getSignInConfig.mockResolvedValue({ enabled: true, providerName: 'Example', proxyJwtEnabled: true });
    exchange.mockResolvedValue(ok);
    await click('Try again');

    expect(exchange).toHaveBeenCalledTimes(1);
    expect(router.replace).toHaveBeenCalledWith('/projects');
  });

  it('the ways to sign in come back by themselves after a read that hung', async () => {
    window.localStorage.setItem('fg_signed_out', '1');
    getSignInConfig.mockImplementation(never);
    await open();
    await wait(5_000);
    expect(button('Login with Example')).toBeNull();

    getSignInConfig.mockResolvedValue({ enabled: true, providerName: 'Example', proxyJwtEnabled: true });
    await wait(5_000);

    expect(button('Login with Example')).toBeEnabled();
    expect(button('Sign in again')).toBeEnabled();
  });
});
