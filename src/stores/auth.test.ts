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
const setFlag = (value = '1') => window.localStorage.setItem(FLAG, value);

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
    it.each(['1', 'failed', 'unknown'])('asks for nothing at all with the signed-out flag (%s)', async (value) => {
      setFlag(value);

      await store().checkAuth();

      expect(refresh).not.toHaveBeenCalled();
      expect(getPublicConfig).not.toHaveBeenCalled();
      expect(exchange).not.toHaveBeenCalled();
      expect(store()).toMatchObject(signedOut);
      expect(flag()).toBe(value);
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
  ['ended', '1'],
  ['no_session', '1'],
  ['failed', 'failed'],
])('logout leaves with a full page load and remembers the result (%s)', async (result, value) => {
  setAccessToken(tokenOf('ana'));
  useAuthStore.setState({ user: ana, isAuthenticated: true, isLoading: false });
  end.mockImplementation(ends(result));

  await store().logout();

  expect(getAccessToken()).toBeNull();
  expect(store()).toMatchObject({ user: null, isAuthenticated: false });
  expect(usePermissionsStore.getState().permissionsCache).toEqual({});
  expect((loadPage as jest.Mock).mock.calls).toEqual([['/login']]);
  expect(flag()).toBe(value);
});

// This tab still held a session when the sign-out failed in another one.
it('logout does not end the warning of another tab without a confirmation', async () => {
  setFlag('failed');
  end.mockImplementation(ends('no_session'));
  await store().logout();
  expect(flag()).toBe('failed');

  end.mockImplementation(ends('ended'));
  await store().logout();
  expect(flag()).toBe('1');
});

// Another person signed out in another tab, and this tab still held a session.
it('logout that fails warns although an earlier sign-out had finished', async () => {
  setFlag('1');
  end.mockImplementation(ends('failed'));

  await store().logout();

  expect(flag()).toBe('failed');
});

it('logout counts as failed until the server has answered, also in other tabs', async () => {
  const during: (string | null)[] = [];
  end.mockImplementation(async () => {
    during.push(flag());
    return 'ended';
  });

  await store().logout();

  expect(during).toEqual(['failed']);
});

it.each([
  ['failed', 'ended', '1'],
  ['failed', 'failed', 'failed'],
  // Says only that this browser has no session, not that the others ended.
  ['failed', 'no_session', 'failed'],
  // Another tab has finished the sign-out meanwhile.
  ['1', 'no_session', '1'],
  ['1', 'failed', '1'],
  // Another tab has signed in meanwhile.
  [null, 'failed', 'failed'],
  // A sign-in from the warning was tried and did not work.
  [null, 'no_session', 'failed'],
])('retrySignOut with the flag at %s: %s leaves it at %s', async (before, result, value) => {
  if (before) setFlag(before);
  end.mockImplementation(ends(result));

  await store().retrySignOut();

  expect(flag()).toBe(value);
  expect(loadPage).not.toHaveBeenCalled();
  expect(store()).toMatchObject({ user: null, isAuthenticated: false });
});

it.each(['1', 'failed'])('a password sign-in clears the flag (%s), a refused one does not', async (value) => {
  setFlag(value);
  api.login.mockRejectedValueOnce({ response: { status: 401 } });
  await expect(store().login('ana', 'wrong')).rejects.toBeDefined();
  expect(flag()).toBe(value);

  api.login.mockResolvedValueOnce({} as never);
  await store().login('ana', 'example-password');
  expect(flag()).toBeNull();
});

describe('signInAgain', () => {
  beforeEach(() => refresh.mockResolvedValue({ status: 'signed_out' }));

  it.each(['1', 'failed'])('clears the flag (%s) only once the person is signed in', async (value) => {
    setFlag(value);
    const during: (string | null)[] = [];
    exchange.mockImplementation(async () => {
      during.push(flag());
      return gives('ana')();
    });
    api.getCurrentUser.mockImplementation(async () => {
      during.push(flag());
      return ana;
    });

    await store().signInAgain();

    // So closing or reloading the page in between keeps it.
    expect(during).toEqual([value, value]);
    expect(flag()).toBeNull();
    expect(store()).toMatchObject({ user: ana, isAuthenticated: true });
  });

  it('takes up a session that a failed sign-out left', async () => {
    setFlag('failed');
    refresh.mockImplementation(gives('ana'));

    await store().signInAgain();

    expect(exchange).not.toHaveBeenCalled();
    expect(flag()).toBeNull();
    expect(store().isAuthenticated).toBe(true);
  });

  it.each([
    ['the refresh is unavailable', () => refresh.mockResolvedValue({ status: 'unavailable' })],
    ['the config is unavailable', () => getPublicConfig.mockRejectedValue(new Error('offline'))],
    ['there is no usable JWT', () => exchange.mockResolvedValue({ status: 'signed_out' })],
    ['the person is refused', () => exchange.mockResolvedValue({ status: 'denied', reason: 'no' })],
    ['the exchange is unavailable', () => exchange.mockResolvedValue({ status: 'unavailable' })],
    ['the user cannot be loaded', () => {
      exchange.mockImplementation(gives('ana'));
      api.getCurrentUser.mockRejectedValue({ response: { status: 503 } });
    }],
    ['the new session is refused', () => {
      exchange.mockImplementation(gives('ana'));
      api.getCurrentUser.mockRejectedValue({ response: { status: 401 } });
    }],
  ])('keeps the flag when %s, and can be tried again', async (_label, arrange) => {
    for (const value of ['1', 'failed']) {
      setFlag(value);
      arrange();

      await store().signInAgain();

      expect(store().isAuthenticated).toBe(false);
      expect(flag()).toBe(value);
    }

    refresh.mockResolvedValue({ status: 'signed_out' });
    getPublicConfig.mockResolvedValue({ proxyJwtEnabled: true });
    exchange.mockImplementation(gives('ana'));
    api.getCurrentUser.mockResolvedValue(ana);
    await store().signInAgain();
    expect(store().isAuthenticated).toBe(true);
    expect(flag()).toBeNull();
  });

  it('does not settle for a check that runs already and respects the flag', async () => {
    const first = deferred<unknown>();
    refresh.mockReturnValueOnce(first.promise);
    exchange.mockImplementation(gives('ana'));
    const check = store().checkAuth();
    setFlag();

    const asked = store().signInAgain();
    first.resolve({ status: 'signed_out' });
    await Promise.all([check, asked]);

    expect(store().isAuthenticated).toBe(true);
    expect(exchange).toHaveBeenCalledTimes(1);
  });

  it('wins over a sign-out in another tab meanwhile', async () => {
    exchange.mockImplementation(async () => {
      setFlag();
      return gives('ana')();
    });

    await store().signInAgain();

    expect(end).not.toHaveBeenCalled();
    expect(flag()).toBeNull();
    expect(store().isAuthenticated).toBe(true);
  });
});

it.each(['1', 'failed'])('a check that nobody asked for leaves the flag of another tab (%s)', async (value) => {
  setAccessToken(tokenOf('ana'));
  setFlag(value);

  await store().checkAuth();

  expect(store().isAuthenticated).toBe(true);
  expect(flag()).toBe(value);
});

// The person signed out in another tab while this one signed in by itself.
it.each([
  ['1', 'ended', '1'],
  ['1', 'no_session', '1'],
  ['1', 'failed', 'failed'],
  ['failed', 'ended', 'failed'],
  ['failed', 'failed', 'failed'],
])('an automatic exchange under a new flag (%s) is undone: %s leaves %s', async (value, result, left) => {
  refresh.mockResolvedValue({ status: 'signed_out' });
  exchange.mockImplementation(async () => {
    setFlag(value);
    return gives('ana')();
  });
  const during: unknown[] = [];
  end.mockImplementation(async () => {
    during.push(getAccessToken(), flag());
    return ends(result)();
  });

  await store().checkAuth();

  // With the new session's token, and "failed" until the server has answered.
  expect(during).toEqual([tokenOf('ana'), 'failed']);
  expect(flag()).toBe(left);
  expect(getAccessToken()).toBeNull();
  expect(api.getCurrentUser).not.toHaveBeenCalled();
  expect(store()).toMatchObject({ user: null, isLoading: false, isAuthenticated: false });
});

it('undoing an automatic exchange leaves what other tabs did meanwhile', async () => {
  refresh.mockResolvedValue({ status: 'signed_out' });
  for (const [before, meanwhile] of [['1', null], ['failed', '1'], ['failed', null]] as const) {
    exchange.mockImplementation(async () => {
      setFlag(before);
      return gives('ana')();
    });
    end.mockImplementation(async () => {
      if (meanwhile) setFlag(meanwhile);
      else window.localStorage.removeItem(FLAG);
      return ends('ended')();
    });

    await store().checkAuth();

    expect(flag()).toBe(meanwhile);
    window.localStorage.clear();
  }
});

describe('the public sign-in config', () => {
  const config = { enabled: true, providerName: 'Example', proxyJwtEnabled: true };

  it('is kept when a check reads it', async () => {
    refresh.mockResolvedValue({ status: 'signed_out' });
    exchange.mockResolvedValue({ status: 'signed_out' });
    getPublicConfig.mockResolvedValue(config);

    await store().checkAuth();

    expect(store().signInConfig).toEqual(config);
  });

  it.each([
    ['no answer', () => Promise.reject(new Error('offline'))],
    ["an access proxy's HTML", () => Promise.resolve('<html></html>')],
  ])('stays as it was after %s', async (_label, answer) => {
    getPublicConfig.mockImplementationOnce(answer);
    await expect(store().loadSignInConfig()).resolves.toBe(false);
    expect(store().signInConfig).toBeNull();

    getPublicConfig.mockResolvedValueOnce(config);
    await expect(store().loadSignInConfig()).resolves.toBe(true);
    getPublicConfig.mockImplementationOnce(answer);
    await store().loadSignInConfig();
    expect(store().signInConfig).toEqual(config);
  });

  it('is asked for once by callers at the same time', async () => {
    await Promise.all([store().loadSignInConfig(), store().loadSignInConfig()]);

    expect(getPublicConfig).toHaveBeenCalledTimes(1);
  });
});
