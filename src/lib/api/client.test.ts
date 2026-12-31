import type { AxiosAdapter, InternalAxiosRequestConfig } from 'axios';
import { AxiosError } from 'axios';

// client.ts keeps module-level state (the in-memory token), so each test
// loads a fresh copy, with the axios that copy uses so the refresh call can
// be stubbed.
let postSpy: jest.SpyInstance;

function loadClient() {
  let mod!: typeof import('./client');
  jest.isolateModules(() => {
    const isolatedAxios = require('axios').default;
    postSpy = jest.spyOn(isolatedAxios, 'post');
    mod = require('./client');
  });
  return mod;
}

function respond(config: InternalAxiosRequestConfig, status: number, data: unknown) {
  if (status >= 200 && status < 300) {
    return Promise.resolve({ data, status, statusText: '', headers: {}, config });
  }
  const response = { data, status, statusText: '', headers: {}, config };
  return Promise.reject(new AxiosError('fail', String(status), config, null, response as never));
}

describe('api client tokens', () => {
  afterEach(() => {
    jest.restoreAllMocks();
    window.localStorage.clear();
  });

  it('removes tokens older releases left in localStorage', () => {
    window.localStorage.setItem('accessToken', 'old-a');
    window.localStorage.setItem('refreshToken', 'old-r');

    loadClient();

    expect(window.localStorage.getItem('accessToken')).toBeNull();
    expect(window.localStorage.getItem('refreshToken')).toBeNull();
  });

  it('keeps the access token in memory only', () => {
    const client = loadClient();

    client.setAccessToken('abc');

    expect(client.getAccessToken()).toBe('abc');
    expect(window.localStorage.length).toBe(0);
  });

  it('refreshes with the cookie, sending no token in the body', async () => {
    const client = loadClient();
    postSpy.mockResolvedValue({ data: { accessToken: 'fresh' } });

    await expect(client.refreshAccessToken()).resolves.toBe('fresh');

    expect(postSpy).toHaveBeenCalledWith('/api/v1/auth/refresh');
    expect(client.getAccessToken()).toBe('fresh');
  });

  it('shares one refresh between concurrent callers', async () => {
    const client = loadClient();
    postSpy.mockResolvedValue({ data: { accessToken: 'fresh' } });

    const [a, b] = await Promise.all([client.refreshAccessToken(), client.refreshAccessToken()]);

    expect(a).toBe('fresh');
    expect(b).toBe('fresh');
    expect(postSpy).toHaveBeenCalledTimes(1);
  });

  it('resolves to null and drops the token when refresh fails', async () => {
    const client = loadClient();
    client.setAccessToken('stale');
    postSpy.mockRejectedValue(new Error('401'));

    await expect(client.refreshAccessToken()).resolves.toBeNull();

    expect(client.getAccessToken()).toBeNull();
  });

  it('retries a 401 once with a refreshed token', async () => {
    const client = loadClient();
    const api = client.default;
    client.setAccessToken('expired');
    postSpy.mockResolvedValue({ data: { accessToken: 'fresh' } });

    const seen: (string | undefined)[] = [];
    const adapter: AxiosAdapter = (config) => {
      const auth = config.headers.Authorization as string | undefined;
      seen.push(auth);
      return auth === 'Bearer fresh' ? respond(config, 200, { ok: true }) : respond(config, 401, {});
    };
    api.defaults.adapter = adapter;

    const res = await api.get('/projects');

    expect(res.data).toEqual({ ok: true });
    expect(seen).toEqual(['Bearer expired', 'Bearer fresh']);
  });

  it('does not refresh on a failed login', async () => {
    const client = loadClient();
    const api = client.default;
    api.defaults.adapter = (config) => respond(config, 401, { error: 'invalid credentials' });

    await expect(api.post('/auth/login', {})).rejects.toBeInstanceOf(AxiosError);

    expect(postSpy).not.toHaveBeenCalled();
  });

  it('authorizedFetch gets a token first and retries once on 401', async () => {
    const client = loadClient();
    postSpy
      .mockResolvedValueOnce({ data: { accessToken: 'first' } })
      .mockResolvedValueOnce({ data: { accessToken: 'second' } });
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce({ status: 401 } as Response)
      .mockResolvedValueOnce({ status: 200 } as Response);
    global.fetch = fetchMock;

    const res = await client.authorizedFetch('/api/v1/ai/status');

    expect(res.status).toBe(200);
    const auths = fetchMock.mock.calls.map(([, init]) => new Headers(init.headers).get('Authorization'));
    expect(auths).toEqual(['Bearer first', 'Bearer second']);
  });
});
