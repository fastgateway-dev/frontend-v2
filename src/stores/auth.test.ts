import axios from 'axios';
import { useAuthStore } from './auth';
import { usePermissionsStore } from './permissions';
import {
  authApi,
  clearTokens,
  endSession,
  exchangeProxyJwt,
  getAccessToken,
  refreshSession,
  setAccessToken,
  ssoApi,
} from '@/lib/api';
import { loadPage } from '@/lib/utils/load-page';

// The token handling is the real one; only what goes over the network is not.
jest.mock('@/lib/api', () => {
  const client = jest.requireActual('@/lib/api/client');
  return {
    ...client,
    refreshSession: jest.fn(),
    exchangeProxyJwt: jest.fn(),
    ssoApi: { getPublicConfig: jest.fn() },
    endSession: jest.fn(),
    authApi: { login: jest.fn(), getCurrentUser: jest.fn() },
    permissionsApi: {},
  };
});
jest.mock('@/lib/utils/load-page', () => ({ loadPage: jest.fn() }));

const api = authApi as jest.Mocked<typeof authApi>;
const refresh = refreshSession as jest.Mock;
const exchange = exchangeProxyJwt as jest.Mock;
const end = endSession as jest.Mock;
const getPublicConfig = ssoApi.getPublicConfig as jest.Mock;
const store = () => useAuthStore.getState();

const tokenOf = (userId: string) =>
  ['header', Buffer.from(JSON.stringify({ userId })).toString('base64url'), 'signature'].join('.');
const ana = { id: 'ana', username: 'ana', email: 'ana@example.com' } as never;
const ben = { id: 'ben', username: 'ben', email: 'ben@example.com' } as never;

// The real endSession always drops the token.
const ends = (result: string) => async () => {
  clearTokens();
  return result;
};

// What the backend does with a session that is fine: a token for `userId`.
const gives = (userId: string) => async () => {
  const accessToken = tokenOf(userId);
  setAccessToken(accessToken);
  return { status: 'ok', accessToken };
};

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}
const settle = () => new Promise((resolve) => setTimeout(resolve));

const initial = useAuthStore.getInitialState();
beforeEach(() => {
  jest.resetAllMocks();
  clearTokens();
  window.localStorage.clear();
  useAuthStore.setState(initial, true);
  usePermissionsStore.setState({ permissionsCache: { p1: { isOwner: true } as never } });
  api.getCurrentUser.mockResolvedValue(ana);
  end.mockImplementation(ends('ended'));
  getPublicConfig.mockResolvedValue({ enabled: false, proxyJwtEnabled: true });
});

const FLAG = 'fg_signed_out';
const flag = () => window.localStorage.getItem(FLAG);
const setFlag = () => window.localStorage.setItem(FLAG, '1');

describe('checkAuth', () => {
  it('signs in with a refreshed session', async () => {
    refresh.mockImplementation(gives('ana'));

    await store().checkAuth();

    expect(store()).toMatchObject({ user: ana, isLoading: false, isAuthenticated: true });
  });

  it('does not refresh when it holds an access token', async () => {
    setAccessToken(tokenOf('ana'));

    await store().checkAuth();

    expect(refreshSession).not.toHaveBeenCalled();
    expect(store().isAuthenticated).toBe(true);
  });

  it("asks neither for the config nor for the proxy's identity when the refresh works", async () => {
    refresh.mockImplementation(gives('ana'));

    await store().checkAuth();

    expect(getPublicConfig).not.toHaveBeenCalled();
    expect(exchange).not.toHaveBeenCalled();
  });

  describe('without a session', () => {
    beforeEach(() => refresh.mockResolvedValue({ status: 'signed_out' }));

    const signedOut = {
      user: null,
      isLoading: false,
      isAuthenticated: false,
      unavailable: false,
      signInError: null,
    };

    it("exchanges the proxy's JWT and loads the user", async () => {
      exchange.mockImplementation(gives('ana'));

      await store().checkAuth();

      expect(exchange).toHaveBeenCalledTimes(1);
      expect(store()).toMatchObject({ ...signedOut, user: ana, isAuthenticated: true });
    });

    // A flag next to a live cookie means that a sign-out failed.
    it('asks for nothing at all with the signed-out flag', async () => {
      setFlag();

      await store().checkAuth();

      expect(refresh).not.toHaveBeenCalled();
      expect(getPublicConfig).not.toHaveBeenCalled();
      expect(exchange).not.toHaveBeenCalled();
      expect(store()).toMatchObject(signedOut);
      expect(flag()).toBe('1');
    });

    it('does not exchange when another tab signs out meanwhile', async () => {
      getPublicConfig.mockImplementation(async () => {
        setFlag();
        return { proxyJwtEnabled: true };
      });

      await store().checkAuth();

      expect(exchange).not.toHaveBeenCalled();
      expect(store()).toMatchObject(signedOut);
    });

    it.each([
      ['off', () => Promise.resolve({ enabled: true, proxyJwtEnabled: false })],
      ['missing, as in an older backend', () => Promise.resolve({ enabled: true })],
      ["an access proxy's HTML", () => Promise.resolve('<html></html>')],
      ['not readable', () => Promise.reject(new Error('offline'))],
    ])('does not exchange when the JWT setting is %s', async (_label, answer) => {
      getPublicConfig.mockImplementation(answer);

      await store().checkAuth();

      expect(exchange).not.toHaveBeenCalled();
      expect(store()).toMatchObject(signedOut);
    });

    it.each([
      ['no usable JWT', { status: 'signed_out' }, null],
      ['a refusal', { status: 'denied', reason: 'account is deactivated' }, 'account is deactivated'],
      ['an outage', { status: 'unavailable' }, "Can't check your sign-in"],
    ])('opens the login page after %s', async (_label, result, signInError) => {
      exchange.mockResolvedValue(result);

      await store().checkAuth();

      expect(api.getCurrentUser).not.toHaveBeenCalled();
      expect(store()).toMatchObject({ ...signedOut, signInError });
    });

    it('works where the browser blocks storage', async () => {
      const blocked = jest.spyOn(window, 'localStorage', 'get').mockImplementation(() => {
        throw new DOMException('denied', 'SecurityError');
      });
      exchange.mockImplementation(gives('ana'));

      await store().checkAuth();
      expect(store().isAuthenticated).toBe(true);
      await store().logout();
      expect(loadPage).toHaveBeenCalledWith('/login');
      blocked.mockRestore();
    });

    it('shares one run between concurrent calls, and starts anew afterwards', async () => {
      exchange.mockResolvedValue({ status: 'signed_out' });

      await Promise.all([store().checkAuth(), store().checkAuth()]);
      expect(refresh).toHaveBeenCalledTimes(1);
      expect(exchange).toHaveBeenCalledTimes(1);

      await store().checkAuth();
      expect(exchange).toHaveBeenCalledTimes(2);
    });
  });

  it('is unavailable, without an exchange, when the refresh is', async () => {
    refresh.mockResolvedValue({ status: 'unavailable' });

    await store().checkAuth();

    expect(getPublicConfig).not.toHaveBeenCalled();
    expect(exchange).not.toHaveBeenCalled();
    expect(api.getCurrentUser).not.toHaveBeenCalled();
    expect(store()).toMatchObject({ unavailable: true, isLoading: false, isAuthenticated: false });
  });

  it('is signed out when /auth/me keeps answering 401', async () => {
    refresh.mockImplementation(gives('ana'));
    api.getCurrentUser.mockRejectedValue({ response: { status: 401 } });

    await store().checkAuth();

    expect(api.getCurrentUser).toHaveBeenCalledTimes(2);
    expect(getAccessToken()).toBeNull();
    expect(exchange).not.toHaveBeenCalled();
    expect(store()).toMatchObject({ unavailable: false, isLoading: false, isAuthenticated: false });
  });

  // The client refreshes on a 401. When that refresh can't be checked it drops
  // the token and passes on the 401, as the real refresh does here.
  it('is unavailable when /auth/me gives 401 because the refresh failed', async () => {
    setAccessToken(tokenOf('ana'));
    jest.spyOn(axios, 'post').mockRejectedValue(new Error('offline'));
    refresh.mockImplementation(jest.requireActual('@/lib/api/client').refreshSession);
    api.getCurrentUser.mockImplementation(async () => {
      await refreshSession();
      throw { response: { status: 401 } };
    });

    await store().checkAuth();

    expect(store()).toMatchObject({ unavailable: true, isLoading: false, isAuthenticated: false });
  });

  it.each([
    ['a 503', () => Promise.reject({ response: { status: 503 } })],
    ['a network error', () => Promise.reject(new Error('offline'))],
    ["an access proxy's HTML", () => Promise.resolve('<html></html>' as never)],
  ])('is unavailable and keeps the token when /auth/me gives %s', async (_label, answer) => {
    const token = tokenOf('ana');
    setAccessToken(token);
    api.getCurrentUser.mockImplementationOnce(answer);

    await store().checkAuth();

    expect(store()).toMatchObject({ user: null, unavailable: true, isLoading: false, isAuthenticated: false });
    expect(getAccessToken()).toBe(token);

    await store().checkAuth();
    expect(store()).toMatchObject({ user: ana, unavailable: false, isAuthenticated: true });
  });

  it.each(['succeeds', 'fails'])('ignores an older /auth/me that %s after a sign-in', async (end) => {
    setAccessToken(tokenOf('ana'));
    const me = deferred<never>();
    api.getCurrentUser.mockReturnValueOnce(me.promise).mockResolvedValue(ben);
    const check = store().checkAuth();
    await settle();

    const newer = tokenOf('ben');
    setAccessToken(newer);
    if (end === 'succeeds') me.resolve(ana);
    else me.reject({ response: { status: 401 } });
    await check;

    expect(getAccessToken()).toBe(newer);
    expect(store()).toMatchObject({ user: ben, isAuthenticated: true });
  });

  it.each(['succeeds', 'fails'])('ignores an older /auth/me that %s after a sign-out', async (end) => {
    setAccessToken(tokenOf('ana'));
    const me = deferred<never>();
    api.getCurrentUser.mockReturnValueOnce(me.promise);
    const check = store().checkAuth();
    await settle();

    await store().logout();
    const signedOut = store();
    if (end === 'succeeds') me.resolve(ana);
    else me.reject({ response: { status: 401 } });
    await check;

    expect(store()).toBe(signedOut);
    expect(getAccessToken()).toBeNull();
  });

  it("drops the earlier person's permissions, and keeps those of the same person", async () => {
    setAccessToken(tokenOf('ana'));
    useAuthStore.setState({ user: ana });
    await store().checkAuth();
    expect(usePermissionsStore.getState().permissionsCache).toHaveProperty('p1');

    setAccessToken(tokenOf('ben'));
    api.getCurrentUser.mockResolvedValue(ben);
    await store().checkAuth();
    expect(usePermissionsStore.getState().permissionsCache).toEqual({});
  });
});

it.each([
  ['ended', '/login'],
  ['no_session', '/login'],
  ['failed', '/login?signOut=failed'],
])('logout leaves with a full page load when the result is %s', async (result, path) => {
  setAccessToken(tokenOf('ana'));
  useAuthStore.setState({ user: ana, isAuthenticated: true, isLoading: false });
  end.mockImplementation(ends(result));

  await store().logout();

  expect(getAccessToken()).toBeNull();
  expect(store()).toMatchObject({ user: null, isAuthenticated: false });
  expect(usePermissionsStore.getState().permissionsCache).toEqual({});
  expect((loadPage as jest.Mock).mock.calls).toEqual([[path]]);
  expect(flag()).toBe('1');
});

// A refused refresh after a failure says only that this browser has no session.
it.each([
  ['ended', 'ended'],
  ['no_session', 'unconfirmed'],
  ['failed', 'failed'],
])('retrySignOut stays on the page and turns %s into %s', async (result, outcome) => {
  end.mockImplementation(ends(result));

  await expect(store().retrySignOut()).resolves.toBe(outcome);

  expect(flag()).toBe('1');
  expect(loadPage).not.toHaveBeenCalled();
  expect(store()).toMatchObject({ user: null, isAuthenticated: false });
});

it('logout sets the flag before it asks the backend, so no tab signs in meanwhile', async () => {
  let during: string | null = null;
  end.mockImplementation(async () => {
    during = flag();
    return 'ended';
  });

  await store().logout();

  expect(during).toBe('1');
});

it('a password sign-in clears the flag, a refused one does not', async () => {
  setFlag();
  api.login.mockRejectedValueOnce({ response: { status: 401 } });
  await expect(store().login('ana', 'wrong')).rejects.toBeDefined();
  expect(flag()).toBe('1');

  api.login.mockResolvedValueOnce({} as never);
  await store().login('ana', 'example-password');
  expect(flag()).toBeNull();
});

it('signInAgain clears the flag and checks', async () => {
  setFlag();
  refresh.mockResolvedValue({ status: 'signed_out' });
  exchange.mockImplementation(gives('ana'));

  await store().signInAgain();

  expect(flag()).toBeNull();
  expect(store()).toMatchObject({ user: ana, isAuthenticated: true });
});

it('an exchange clears a flag that was set while it ran', async () => {
  refresh.mockResolvedValue({ status: 'signed_out' });
  exchange.mockImplementation(async () => {
    setFlag();
    return gives('ana')();
  });

  await store().checkAuth();

  expect(flag()).toBeNull();
});
