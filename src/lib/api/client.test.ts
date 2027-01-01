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

// What axios.post rejects with: an HTTP error, or no response at all.
function httpError(status: number, data: unknown = {}) {
  const config = { headers: {} } as InternalAxiosRequestConfig;
  const response = { data, status, statusText: '', headers: {}, config };
  return new AxiosError('fail', String(status), config, null, response as never);
}
const networkError = () => new AxiosError('Network Error', 'ERR_NETWORK');

// jsdom can't navigate, so a plain object records where the page was sent.
function stubLocation(pathname: string) {
  const original = Object.getOwnPropertyDescriptor(window, 'location')!;
  const location = { pathname, href: pathname };
  Object.defineProperty(window, 'location', { configurable: true, value: location });
  restoreLocation = () => Object.defineProperty(window, 'location', original);
  return location;
}
let restoreLocation = () => {};

describe('api client tokens', () => {
  afterEach(() => {
    restoreLocation();
    restoreLocation = () => {};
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

  it('authorizedFetch returns the 401 response when the refresh is not ok', async () => {
    for (const failure of [httpError(401), httpError(503)]) {
      const client = loadClient();
      client.setAccessToken('expired');
      postSpy.mockRejectedValue(failure);
      const refused = { status: 401 } as Response;
      const fetchMock = jest.fn().mockResolvedValue(refused);
      global.fetch = fetchMock;

      await expect(client.authorizedFetch('/api/v1/ai/status')).resolves.toBe(refused);

      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(postSpy.mock.calls).toEqual([['/api/v1/auth/refresh']]);
    }
  });

  describe.each([
    ['refreshSession', '/api/v1/auth/refresh'],
    ['exchangeProxyJwt', '/api/v1/auth/proxy-jwt'],
  ] as const)('%s', (name, url) => {
    it('returns and keeps the access token on 200, and nothing else from the body', async () => {
      const client = loadClient();
      postSpy.mockResolvedValue({ data: { accessToken: 'fresh', refreshToken: 'secret' } });

      await expect(client[name]()).resolves.toEqual({ status: 'ok', accessToken: 'fresh' });

      // No body: the credential is the cookie or the proxy's header.
      expect(postSpy.mock.calls).toEqual([[url]]);
      expect(client.getAccessToken()).toBe('fresh');
    });

    it('is signed_out on 401 and drops the access token', async () => {
      const client = loadClient();
      client.setAccessToken('stale');
      postSpy.mockRejectedValue(httpError(401));

      await expect(client[name]()).resolves.toEqual({ status: 'signed_out' });

      expect(client.getAccessToken()).toBeNull();
    });

    it.each([
      ['500', httpError(500)],
      ['502', httpError(502)],
      ['503', httpError(503)],
      ['a network error', networkError()],
    ])('is unavailable on %s, and drops the access token', async (_label, failure) => {
      const client = loadClient();
      client.setAccessToken('stale');
      postSpy.mockRejectedValue(failure);

      await expect(client[name]()).resolves.toEqual({ status: 'unavailable' });

      expect(client.getAccessToken()).toBeNull();
    });

    // A proxy can answer with its own login page and status 200.
    it.each([['<html></html>'], [{}], [null]])('is unavailable on a 200 without a token (%j)', async (data) => {
      const client = loadClient();
      client.setAccessToken('stale');
      postSpy.mockResolvedValue({ data });

      await expect(client[name]()).resolves.toEqual({ status: 'unavailable' });

      expect(client.getAccessToken()).toBeNull();
    });

    it('shares one request between concurrent callers', async () => {
      const client = loadClient();
      postSpy.mockResolvedValue({ data: { accessToken: 'fresh' } });

      const results = await Promise.all([client[name](), client[name]()]);

      expect(results).toEqual([
        { status: 'ok', accessToken: 'fresh' },
        { status: 'ok', accessToken: 'fresh' },
      ]);
      expect(postSpy).toHaveBeenCalledTimes(1);
    });

    it('shares it with callers that arrive while the response is being handled', async () => {
      const client = loadClient();
      postSpy.mockRejectedValue(httpError(503));

      // Ask again in every microtask until the first caller has its answer.
      let answered = false;
      const first = client[name]().then(() => {
        answered = true;
      });
      const late: Promise<unknown>[] = [];
      while (!answered) {
        late.push(client[name]());
        await Promise.resolve();
      }
      await Promise.all([first, ...late]);

      expect(late.length).toBeGreaterThan(1);
      expect(postSpy).toHaveBeenCalledTimes(1);
    });

    it('asks again after a failure', async () => {
      const client = loadClient();
      postSpy.mockRejectedValueOnce(httpError(503)).mockResolvedValueOnce({ data: { accessToken: 'fresh' } });

      await expect(client[name]()).resolves.toEqual({ status: 'unavailable' });
      await expect(client[name]()).resolves.toEqual({ status: 'ok', accessToken: 'fresh' });
    });
  });

  it('refreshSession is unavailable on 403: only 401 ends the session', async () => {
    const client = loadClient();
    postSpy.mockRejectedValue(httpError(403, { error: 'blocked' }));

    await expect(client.refreshSession()).resolves.toEqual({ status: 'unavailable' });
  });

  it('exchangeProxyJwt is denied on 403, with the reason from the body', async () => {
    const client = loadClient();
    client.setAccessToken('stale');
    postSpy.mockRejectedValue(httpError(403, { error: 'account is deactivated' }));

    await expect(client.exchangeProxyJwt()).resolves.toEqual({
      status: 'denied',
      reason: 'account is deactivated',
    });
    expect(client.getAccessToken()).toBeNull();
  });

  it.each([[{}], [{ error: '  ' }], [{ error: { code: 1 } }], ['<html></html>'], [null]])(
    'exchangeProxyJwt gives a fixed reason when the 403 body has none (%j)',
    async (data) => {
      const client = loadClient();
      postSpy.mockRejectedValue(httpError(403, data));

      await expect(client.exchangeProxyJwt()).resolves.toEqual({
        status: 'denied',
        reason: 'You are not allowed to sign in.',
      });
    }
  );

  describe('after a 401 that a refresh does not fix', () => {
    async function requestWith(failure: AxiosError) {
      window.localStorage.setItem('fg_signed_out', '1');
      const client = loadClient();
      const location = stubLocation('/projects');
      client.setAccessToken('expired');
      postSpy.mockRejectedValue(failure);
      const adapter = jest.fn((config: InternalAxiosRequestConfig) => respond(config, 401, {}));
      client.default.defaults.adapter = adapter;

      await expect(client.default.get('/projects')).rejects.toMatchObject({ response: { status: 401 } });

      expect(adapter).toHaveBeenCalledTimes(1);
      // One refresh, and never the proxy's JWT.
      expect(postSpy.mock.calls).toEqual([['/api/v1/auth/refresh']]);
      expect(client.getAccessToken()).toBeNull();
      expect(window.localStorage.getItem('fg_signed_out')).toBe('1');
      return location.href;
    }

    it('goes to /login when signed out', async () => {
      await expect(requestWith(httpError(401))).resolves.toBe('/login');
    });

    it('stays on the page when the session cannot be checked', async () => {
      await expect(requestWith(httpError(503))).resolves.toBe('/projects');
      restoreLocation();
      await expect(requestWith(networkError())).resolves.toBe('/projects');
    });
  });

  it('does not refresh on a 401 from /auth/proxy-jwt', async () => {
    const client = loadClient();
    client.default.defaults.adapter = (config) => respond(config, 401, {});

    await expect(client.default.post('/auth/proxy-jwt')).rejects.toBeInstanceOf(AxiosError);

    expect(postSpy).not.toHaveBeenCalled();
  });
});
