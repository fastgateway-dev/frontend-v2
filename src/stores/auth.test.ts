import { useAuthStore } from './auth';
import { usePermissionsStore } from './permissions';
import { authApi, clearTokens, getAccessToken, refreshSession, setAccessToken } from '@/lib/api';
import { loadPage } from '@/lib/utils/load-page';

// The token handling is the real one; only what goes over the network is not.
jest.mock('@/lib/api', () => {
  const client = jest.requireActual('@/lib/api/client');
  return {
    ...client,
    refreshSession: jest.fn(),
    authApi: { login: jest.fn(), logout: jest.fn(), getCurrentUser: jest.fn() },
    permissionsApi: {},
  };
});
jest.mock('@/lib/utils/load-page', () => ({ loadPage: jest.fn() }));

const api = authApi as jest.Mocked<typeof authApi>;
const refresh = refreshSession as jest.Mock;
const store = () => useAuthStore.getState();

const tokenOf = (userId: string) =>
  ['header', Buffer.from(JSON.stringify({ userId })).toString('base64url'), 'signature'].join('.');
const ana = { id: 'ana', username: 'ana', email: 'ana@example.com' } as never;
const ben = { id: 'ben', username: 'ben', email: 'ben@example.com' } as never;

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
  useAuthStore.setState(initial, true);
  usePermissionsStore.setState({ permissionsCache: { p1: { isOwner: true } as never } });
  api.getCurrentUser.mockResolvedValue(ana);
});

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

  it.each(['signed_out', 'unavailable'])('is unauthenticated when the session is %s', async (status) => {
    refresh.mockResolvedValue({ status });

    await store().checkAuth();

    expect(api.getCurrentUser).not.toHaveBeenCalled();
    expect(store()).toMatchObject({ user: null, isLoading: false, isAuthenticated: false });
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

it.each(['works', 'fails'])('logout leaves with a full page load when the request %s', async (end) => {
  setAccessToken(tokenOf('ana'));
  useAuthStore.setState({ user: ana, isAuthenticated: true, isLoading: false });
  if (end === 'fails') api.logout.mockRejectedValue(new Error('offline'));

  await store().logout();

  expect(getAccessToken()).toBeNull();
  expect(store()).toMatchObject({ user: null, isAuthenticated: false });
  expect(usePermissionsStore.getState().permissionsCache).toEqual({});
  expect((loadPage as jest.Mock).mock.calls).toEqual([['/login']]);
});
