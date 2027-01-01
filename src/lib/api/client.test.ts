import type { AxiosAdapter, InternalAxiosRequestConfig } from 'axios';
import { AxiosError } from 'axios';

// client.ts keeps module-level state (the in-memory token), so each test
// loads a fresh copy, with the axios that copy uses so the refresh call can
// be stubbed.
let postSpy: jest.SpyInstance;

// An access token as the backend issues it. Only the payload matters here;
// `n` tells two tokens of one person apart.
const tokenOf = (userId: string, n = 1) =>
  ['header', Buffer.from(JSON.stringify({ userId, username: 'Zoë', n })).toString('base64url'), 'signature'].join('.');
const A = tokenOf('a');
const A2 = tokenOf('a', 2);
const B = tokenOf('b');
const B2 = tokenOf('b', 2);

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
const anySignal = { signal: expect.any(AbortSignal) };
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

    client.setAccessToken(A);

    expect(client.getAccessToken()).toBe(A);
    expect(window.localStorage.length).toBe(0);
  });

  it('retries a 401 once with a refreshed token', async () => {
    const client = loadClient();
    const api = client.default;
    client.setAccessToken(A);
    postSpy.mockResolvedValue({ data: { accessToken: A2 } });

    const seen: (string | undefined)[] = [];
    const adapter: AxiosAdapter = (config) => {
      const auth = config.headers.Authorization as string | undefined;
      seen.push(auth);
      return auth === `Bearer ${A2}` ? respond(config, 200, { ok: true }) : respond(config, 401, {});
    };
    api.defaults.adapter = adapter;

    const res = await api.get('/projects');

    expect(res.data).toEqual({ ok: true });
    expect(seen).toEqual([`Bearer ${A}`, `Bearer ${A2}`]);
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
      .mockResolvedValueOnce({ data: { accessToken: A } })
      .mockResolvedValueOnce({ data: { accessToken: A2 } });
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce({ status: 401 } as Response)
      .mockResolvedValueOnce({ status: 200 } as Response);
    global.fetch = fetchMock;

    const res = await client.authorizedFetch('/api/v1/ai/status');

    expect(res.status).toBe(200);
    const auths = fetchMock.mock.calls.map(([, init]) => new Headers(init.headers).get('Authorization'));
    expect(auths).toEqual([`Bearer ${A}`, `Bearer ${A2}`]);
  });

  it('authorizedFetch returns the 401 response when the refresh is not ok', async () => {
    for (const failure of [httpError(401), httpError(503)]) {
      const client = loadClient();
      client.setAccessToken(A);
      postSpy.mockRejectedValue(failure);
      const refused = { status: 401 } as Response;
      const fetchMock = jest.fn().mockResolvedValue(refused);
      global.fetch = fetchMock;

      await expect(client.authorizedFetch('/api/v1/ai/status')).resolves.toBe(refused);

      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(postSpy.mock.calls).toEqual([['/api/v1/auth/refresh', undefined, anySignal]]);
    }
  });

  describe.each([
    ['refreshSession', '/api/v1/auth/refresh'],
    ['exchangeProxyJwt', '/api/v1/auth/proxy-jwt'],
  ] as const)('%s', (name, url) => {
    it('returns and keeps the access token on 200, and nothing else from the body', async () => {
      const client = loadClient();
      postSpy.mockResolvedValue({ data: { accessToken: A2, refreshToken: 'secret' } });

      await expect(client[name]()).resolves.toEqual({ status: 'ok', accessToken: A2 });

      // No body: the credential is the cookie or the proxy's header.
      expect(postSpy.mock.calls).toEqual([[url, undefined, anySignal]]);
      expect(client.getAccessToken()).toBe(A2);
    });

    it('is signed_out on 401 and drops the access token', async () => {
      const client = loadClient();
      client.setAccessToken(A);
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
      client.setAccessToken(A);
      postSpy.mockRejectedValue(failure);

      await expect(client[name]()).resolves.toMatchObject({ status: 'unavailable' });

      expect(client.getAccessToken()).toBeNull();
    });

    // A proxy can answer with its own login page and status 200.
    it.each([['<html></html>'], [{}], [null], [{ accessToken: 'unreadable' }]])('is unavailable on a 200 without a usable token (%j)', async (data) => {
      const client = loadClient();
      client.setAccessToken(A);
      postSpy.mockResolvedValue({ data });

      await expect(client[name]()).resolves.toEqual({ status: 'unavailable' });

      expect(client.getAccessToken()).toBeNull();
    });

    it('shares one request between concurrent callers', async () => {
      const client = loadClient();
      postSpy.mockResolvedValue({ data: { accessToken: A2 } });

      const results = await Promise.all([client[name](), client[name]()]);

      expect(results).toEqual([
        { status: 'ok', accessToken: A2 },
        { status: 'ok', accessToken: A2 },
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
      postSpy.mockRejectedValueOnce(httpError(503)).mockResolvedValueOnce({ data: { accessToken: A2 } });

      await expect(client[name]()).resolves.toMatchObject({ status: 'unavailable' });
      await expect(client[name]()).resolves.toEqual({ status: 'ok', accessToken: A2 });
    });
  });

  it('refreshSession is unavailable on 403: only 401 ends the session', async () => {
    const client = loadClient();
    postSpy.mockRejectedValue(httpError(403, { error: 'blocked' }));

    await expect(client.refreshSession()).resolves.toEqual({ status: 'unavailable' });
  });

  // Without an answer there may be a session all the same. A 200 is no error
  // answer: it may have set the cookie.
  it.each([
    ['a 500', () => postSpy.mockRejectedValue(httpError(500)), true],
    ['a 502', () => postSpy.mockRejectedValue(httpError(502)), true],
    ['a 503', () => postSpy.mockRejectedValue(httpError(503)), true],
    ['no answer', () => postSpy.mockRejectedValue(networkError()), undefined],
    ['a 200 without a token', () => postSpy.mockResolvedValue({ data: '<html></html>' }), undefined],
    ['a 200 with an unreadable token', () => postSpy.mockResolvedValue({ data: { accessToken: 'x' } }), undefined],
  ] as [string, () => void, true | undefined][])(
    'exchangeProxyJwt says whether it is known to have made no session: %s',
    async (_label, arrange, madeNoSession) => {
      const client = loadClient();
      arrange();

      await expect(client.exchangeProxyJwt()).resolves.toEqual({ status: 'unavailable', madeNoSession });
    }
  );

  it('exchangeProxyJwt is denied on 403, with the reason from the body', async () => {
    const client = loadClient();
    client.setAccessToken(A);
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
      client.setAccessToken(A);
      postSpy.mockRejectedValue(failure);
      const adapter = jest.fn((config: InternalAxiosRequestConfig) => respond(config, 401, {}));
      client.default.defaults.adapter = adapter;

      await expect(client.default.get('/projects')).rejects.toMatchObject({ response: { status: 401 } });

      expect(adapter).toHaveBeenCalledTimes(1);
      // One refresh, and never the proxy's JWT.
      expect(postSpy.mock.calls).toEqual([['/api/v1/auth/refresh', undefined, anySignal]]);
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

  // The sign-in page reads it before anyone is signed in.
  it('neither refreshes nor leaves the page on a 401 for the public sign-in config', async () => {
    const client = loadClient();
    const location = stubLocation('/projects/p1/domains');
    client.default.defaults.adapter = (config) => respond(config, 401, {});

    await expect(client.default.get('/auth/sso/config')).rejects.toBeInstanceOf(AxiosError);

    expect(postSpy).not.toHaveBeenCalled();
    expect(location.href).toBe('/projects/p1/domains');
  });

  it('loads where the browser blocks storage', () => {
    jest.spyOn(window, 'localStorage', 'get').mockImplementation(() => {
      throw new DOMException('denied', 'SecurityError');
    });

    expect(() => loadClient()).not.toThrow();
  });

  describe('whose session a request uses', () => {
    type Client = ReturnType<typeof loadClient>;

    // Answers each refresh when the test says so.
    function deferRefreshes() {
      const pending: { resolve: (token: string) => void; reject: (error: AxiosError) => void }[] = [];
      postSpy.mockImplementation(
        () =>
          new Promise((resolve, reject) => {
            pending.push({ resolve: (accessToken) => resolve({ data: { accessToken } }), reject });
          })
      );
      return pending;
    }

    // Records the Authorization of every send. Only tokens in `valid` pass.
    function serveAxios(client: Client, valid: string[]) {
      const sends: (string | undefined)[] = [];
      client.default.defaults.adapter = (config) => {
        const auth = config.headers.Authorization as string | undefined;
        sends.push(auth);
        return respond(config, valid.some((token) => auth === `Bearer ${token}`) ? 200 : 401, {});
      };
      return sends;
    }

    function serveFetch(valid: string[]) {
      const sends: (string | null)[] = [];
      global.fetch = jest.fn(async (_input, init) => {
        const auth = new Headers(init?.headers).get('Authorization');
        sends.push(auth);
        return { status: valid.some((token) => auth === `Bearer ${token}`) ? 200 : 401 } as Response;
      });
      return sends;
    }

    const settle = () => new Promise((resolve) => setTimeout(resolve));
    const is401 = { response: { status: 401 } };

    describe('when another tab signed in as someone else', () => {
      it('does not repeat an axios request, and loads the app afresh', async () => {
        const client = loadClient();
        const location = stubLocation('/projects/p1');
        client.setAccessToken(A);
        const sends = serveAxios(client, [B]);
        postSpy.mockResolvedValue({ data: { accessToken: B } });

        await expect(client.default.put('/routes/1', { by: 'a' })).rejects.toMatchObject(is401);

        expect(sends).toEqual([`Bearer ${A}`]);
        expect(location.href).toBe('/');
        expect(client.getAccessToken()).toBeNull();
      });

      it('does not repeat an authorizedFetch, and loads the app afresh', async () => {
        const client = loadClient();
        const location = stubLocation('/projects/p1');
        client.setAccessToken(A);
        const sends = serveFetch([B]);
        postSpy.mockResolvedValue({ data: { accessToken: B } });

        await expect(client.authorizedFetch('/x', { method: 'POST' })).resolves.toMatchObject({ status: 401 });

        expect(sends).toEqual([`Bearer ${A}`]);
        expect(location.href).toBe('/');
      });

      it('remembers the person through an unavailable refresh', async () => {
        const client = loadClient();
        const location = stubLocation('/projects/p1');
        client.setAccessToken(A);
        postSpy.mockRejectedValueOnce(httpError(503)).mockResolvedValue({ data: { accessToken: B } });
        await client.refreshSession();
        expect(location.href).toBe('/projects/p1');

        const axiosSends = serveAxios(client, [B]);
        await expect(client.default.put('/routes/1', {})).rejects.toMatchObject(is401);
        expect(axiosSends).toEqual([undefined]);
        expect(location.href).toBe('/');

        const fetchSends = serveFetch([B]);
        await expect(client.authorizedFetch('/x', { method: 'POST' })).rejects.toThrow('different person');
        expect(fetchSends).toEqual([]);
      });

      it('treats an unreadable token as someone else', async () => {
        for (const unreadable of ['x', 'a.b.c', `h.${Buffer.from('{"userId":7}').toString('base64url')}.s`]) {
          const client = loadClient();
          const location = stubLocation('/projects');
          client.setAccessToken(A);
          const sends = serveAxios(client, [unreadable]);
          postSpy.mockResolvedValue({ data: { accessToken: unreadable } });

          await expect(client.default.put('/routes/1', {})).rejects.toMatchObject(is401);

          expect(sends).toEqual([`Bearer ${A}`]);
          expect(location.href).toBe('/');
          restoreLocation();
        }
      });

      it('does not load again after the fresh load, whatever token it gets', async () => {
        for (const token of [B, 'unreadable']) {
          const client = loadClient();
          const location = stubLocation('/projects');
          postSpy.mockResolvedValue({ data: { accessToken: token } });

          await client.refreshSession();

          expect(location.href).toBe('/projects');
          restoreLocation();
        }
      });

      it.each(['/login', '/login/callback'])('takes the new session on %s without loading again', async (path) => {
        const client = loadClient();
        const location = stubLocation(path);
        client.setAccessToken(A);
        const sends = serveAxios(client, [B]);
        postSpy.mockResolvedValue({ data: { accessToken: B } });

        // A request made for the first person is still not repeated.
        await expect(client.default.put('/routes/1', {})).rejects.toMatchObject(is401);
        expect(sends).toEqual([`Bearer ${A}`]);

        await client.default.get('/auth/me');
        expect(sends).toEqual([`Bearer ${A}`, `Bearer ${B}`]);
        expect(location.href).toBe(path);
      });
    });

    describe('when someone else signed in on this tab', () => {
      it('a late 401 is neither repeated nor refreshed', async () => {
        const client = loadClient();
        const location = stubLocation('/projects');
        client.setAccessToken(A);
        const sends: unknown[] = [];
        let refuse = () => {};
        client.default.defaults.adapter = (config) => {
          sends.push(config.headers.Authorization);
          return new Promise((_, reject) => {
            refuse = () => respond(config, 401, {}).catch(reject);
          });
        };
        const save = client.default.put('/routes/1', {});

        client.clearTokens();
        client.setAccessToken(B);
        refuse();

        await expect(save).rejects.toMatchObject(is401);
        expect(sends).toEqual([`Bearer ${A}`]);
        expect(postSpy).not.toHaveBeenCalled();
        expect(client.getAccessToken()).toBe(B);
        expect(location.href).toBe('/projects');
      });

      it('a late 401 does not join the refresh of the new person', async () => {
        const client = loadClient();
        stubLocation('/projects');
        client.setAccessToken(A);
        const sends = serveAxios(client, []);
        const refreshes = deferRefreshes();
        let refuse = () => {};
        const answer = client.default.defaults.adapter as AxiosAdapter;
        client.default.defaults.adapter = (config) =>
          new Promise((resolve, reject) => {
            refuse = () => answer(config).then(resolve, reject);
          });
        const save = client.default.put('/routes/1', {});

        client.clearTokens();
        client.setAccessToken(B);
        const refresh = client.refreshSession();
        refuse();
        await expect(save).rejects.toMatchObject(is401);
        refreshes[0].resolve(B2);

        await expect(refresh).resolves.toEqual({ status: 'ok', accessToken: B2 });
        expect(refreshes).toHaveLength(1);
        expect(sends).toEqual([`Bearer ${A}`]);
      });

      it('an authorizedFetch that gets a late 401 is neither repeated nor refreshed', async () => {
        const client = loadClient();
        client.setAccessToken(A);
        const sends: unknown[] = [];
        let refuse = () => {};
        global.fetch = jest.fn((_input, init) => {
          sends.push(new Headers(init?.headers).get('Authorization'));
          return new Promise<Response>((resolve) => {
            refuse = () => resolve({ status: 401 } as Response);
          });
        });
        const call = client.authorizedFetch('/x', { method: 'POST' });

        client.clearTokens();
        client.setAccessToken(B);
        refuse();

        await expect(call).resolves.toMatchObject({ status: 401 });
        expect(sends).toEqual([`Bearer ${A}`]);
        expect(postSpy).not.toHaveBeenCalled();
      });

      it('an authorizedFetch waiting for its first token is not sent as the new person', async () => {
        const client = loadClient();
        client.setAccessToken(A);
        postSpy.mockRejectedValueOnce(httpError(503));
        await client.refreshSession();
        const sends = serveFetch([B]);
        const refreshes = deferRefreshes();
        const call = client.authorizedFetch('/x', { method: 'POST' });

        client.setAccessToken(B);
        refreshes[0].resolve(A2);

        await expect(call).rejects.toThrow('different person');
        expect(sends).toEqual([]);
      });
    });

    it('binds a request when it is made, not when the token is attached', async () => {
      const client = loadClient();
      client.setAccessToken(A);
      const sends = serveAxios(client, [A]);

      const save = client.default.put('/routes/1', {});
      client.setAccessToken(B);
      await save;

      expect(sends).toEqual([`Bearer ${A}`]);
    });

    it('sends nothing under a held token that names nobody', async () => {
      const client = loadClient();
      client.setAccessToken('unreadable');
      const axiosSends = serveAxios(client, ['unreadable']);
      const fetchSends = serveFetch(['unreadable']);

      await expect(client.default.get('/projects')).rejects.toThrow('different person');
      await expect(client.authorizedFetch('/x')).rejects.toThrow('different person');

      expect(axiosSends).toEqual([]);
      expect(fetchSends).toEqual([]);
    });

    it('sends a login without the token held, so it always gets through', async () => {
      const client = loadClient();
      client.setAccessToken('unreadable');
      const sends = serveAxios(client, []);

      await expect(client.default.post('/auth/login', {})).rejects.toMatchObject(is401);

      expect(sends).toEqual([undefined]);
    });

    it('repeats requests made before the first token of the page', async () => {
      const client = loadClient();
      const sends = serveAxios(client, [A]);
      postSpy.mockResolvedValue({ data: { accessToken: A } });

      await Promise.all([client.default.get('/projects'), client.default.get('/teams')]);

      expect(sends).toEqual([undefined, undefined, `Bearer ${A}`, `Bearer ${A}`]);
      expect(postSpy).toHaveBeenCalledTimes(1);
    });

    it('sends as the new person after a sign-out and a login', async () => {
      const client = loadClient();
      const location = stubLocation('/projects');
      client.setAccessToken(A);
      client.clearTokens();
      client.setAccessToken(B);
      const sends = serveAxios(client, [B2]);
      postSpy.mockResolvedValue({ data: { accessToken: B2 } });

      await client.default.get('/projects');

      expect(sends).toEqual([`Bearer ${B}`, `Bearer ${B2}`]);
      expect(location.href).toBe('/projects');
    });

    it('after a sign-out, a 401 neither refreshes nor leaves the page', async () => {
      const client = loadClient();
      const location = stubLocation('/profile');
      client.setAccessToken(A);
      client.clearTokens();
      const sends = serveAxios(client, [B]);
      const fetchSends = serveFetch([B]);

      await expect(client.default.get('/notifications')).rejects.toMatchObject(is401);
      await expect(client.authorizedFetch('/x')).resolves.toMatchObject({ status: 401 });

      expect(sends).toEqual([undefined]);
      expect(fetchSends).toEqual([null]);
      expect(postSpy).not.toHaveBeenCalled();
      expect(location.href).toBe('/profile');
    });

    describe('authorizedFetch without a token', () => {
      it.each([401, 503])('sends once and refreshes once when the refresh gives %i', async (status) => {
        const client = loadClient();
        const location = stubLocation('/projects');
        const sends = serveFetch([B]);
        postSpy.mockRejectedValueOnce(httpError(status)).mockResolvedValue({ data: { accessToken: B } });

        await expect(client.authorizedFetch('/x', { method: 'POST' })).resolves.toMatchObject({ status: 401 });

        expect(sends).toEqual([null]);
        expect(postSpy).toHaveBeenCalledTimes(1);
        expect(location.href).toBe('/projects');
      });
    });

    // The exchange signs someone in, so an older refresh must not undo it.
    it.each([
      ['is refused', httpError(401)],
      ['is unavailable', httpError(503)],
    ])('keeps the token of an exchange when an older refresh %s', async (_label, failure) => {
      const client = loadClient();
      const location = stubLocation('/projects');
      client.setAccessToken(A);
      const sends = serveAxios(client, []);
      let failRefresh!: (error: AxiosError) => void;
      postSpy.mockImplementation((url: string) =>
        url.endsWith('/proxy-jwt')
          ? Promise.resolve({ data: { accessToken: A2 } })
          : new Promise((_resolve, reject) => {
              failRefresh = reject;
            })
      );
      const request = expect(client.default.get('/projects')).rejects.toMatchObject(is401);
      await settle();

      await expect(client.exchangeProxyJwt()).resolves.toEqual({ status: 'ok', accessToken: A2 });
      failRefresh(failure);
      await request;

      expect(client.getAccessToken()).toBe(A2);
      expect(location.href).toBe('/projects');
      expect(sends).toEqual([`Bearer ${A}`]);
    });

    describe('endSession', () => {
      type Answer = number | 'offline' | string;

      // Answers each request in turn: a status, no answer, or a refreshed token.
      // Records what was sent, with the token of each sign-out.
      function script(answers: Answer[]) {
        const sent: string[] = [];
        postSpy.mockImplementation(async (url: string, _body?: unknown, config?: { headers?: Record<string, string> }) => {
          const auth = config?.headers?.Authorization;
          sent.push(url.replace('/api/v1/auth/', '') + (auth ? ` ${auth}` : ''));
          const answer = answers.shift();
          if (answer === undefined) throw new Error('unexpected request');
          if (answer === 'offline') throw networkError();
          if (typeof answer === 'string') return { status: 200, data: { accessToken: answer } };
          if (answer >= 400) throw httpError(answer);
          return { status: answer, data: '' };
        });
        return sent;
      }

      it.each([
        ['the server ends it', [204], 'ended', [`logout Bearer ${A}`]],
        ['the server fails', [500], 'failed', [`logout Bearer ${A}`]],
        ['the gateway fails', [502], 'failed', [`logout Bearer ${A}`]],
        ['there is no answer', ['offline'], 'failed', [`logout Bearer ${A}`]],
        // An access proxy's own page, for example.
        ['something else answers', [200], 'failed', [`logout Bearer ${A}`]],
        ['the token expired', [401, A2, 204], 'ended', [`logout Bearer ${A}`, 'refresh', `logout Bearer ${A2}`]],
        ['the token expired and the repeat fails', [401, A2, 503], 'failed', [`logout Bearer ${A}`, 'refresh', `logout Bearer ${A2}`]],
        ['the token is refused twice', [401, A2, 401], 'failed', [`logout Bearer ${A}`, 'refresh', `logout Bearer ${A2}`]],
        ['the session is over already', [401, 401], 'no_session', [`logout Bearer ${A}`, 'refresh']],
        ['the account is disabled', [403, 401], 'no_session', [`logout Bearer ${A}`, 'refresh']],
        ['the session cannot be checked', [401, 503], 'failed', [`logout Bearer ${A}`, 'refresh']],
      ] as [string, Answer[], string, string[]][])('when %s', async (_label, answers, result, requests) => {
        const client = loadClient();
        const location = stubLocation('/projects');
        client.setAccessToken(A);
        const sent = script(answers);

        await expect(client.endSession()).resolves.toBe(result);

        expect(sent).toEqual(requests);
        // Whatever happened, this page is signed in no longer, and the caller
        // decides where it goes.
        expect(client.getAccessToken()).toBeNull();
        expect(location.href).toBe('/projects');
      });

      it.each([
        [[A, 204], 'ended', ['refresh', `logout Bearer ${A}`]],
        [[A, 500], 'failed', ['refresh', `logout Bearer ${A}`]],
        [[401], 'no_session', ['refresh']],
        [['offline'], 'failed', ['refresh']],
      ] as [Answer[], string, string[]][])('gets a token first after a reload (%j: %s)', async (answers, result, requests) => {
        const client = loadClient();
        const sent = script(answers);

        await expect(client.endSession()).resolves.toBe(result);

        expect(sent).toEqual(requests);
        expect(client.getAccessToken()).toBeNull();
      });

      it('shares one run between calls at the same time', async () => {
        const client = loadClient();
        client.setAccessToken(A);
        const sent = script([500]);

        await expect(Promise.all([client.endSession(), client.endSession()])).resolves.toEqual(['failed', 'failed']);

        expect(sent).toEqual([`logout Bearer ${A}`]);
      });

      describe('while the sign-out is pending', () => {
        // A sign-out without an answer yet, and a background request whose
        // refresh is refused meanwhile.
        async function signingOut() {
          const client = loadClient();
          const location = stubLocation('/projects');
          client.setAccessToken(A);
          serveAxios(client, []);
          let answer!: (result: { status: number } | Error) => void;
          postSpy.mockImplementation((url: string) =>
            url.endsWith('/logout')
              ? new Promise((resolve, reject) => {
                  answer = (result) => (result instanceof Error ? reject(result) : resolve(result));
                })
              : Promise.reject(httpError(401))
          );
          const ended = client.endSession();
          await expect(client.default.get('/notifications')).rejects.toMatchObject(is401);
          return { client, location, ended, answer: (result: { status: number } | Error) => answer(result) };
        }

        it.each([
          ['works', { status: 204 }, 'ended'],
          ['fails', networkError(), 'failed'],
        ])('a refused refresh leaves the navigation to it when it %s', async (_label, result, outcome) => {
          const { client, location, ended, answer } = await signingOut();
          expect(location.href).toBe('/projects');

          answer(result);
          await expect(ended).resolves.toBe(outcome);
          expect(location.href).toBe('/projects');

          // Afterwards, a session that ends leaves the page again.
          client.setAccessToken(A);
          await expect(client.default.get('/notifications')).rejects.toMatchObject(is401);
          expect(location.href).toBe('/login');
        });
      });

      it.each([
        ['the sign-out', A, (url: string) => url.endsWith('/logout')],
        ['its refresh', null, (url: string) => url.endsWith('/refresh')],
      ])('fails when %s never answers, and sends nothing later', async (_label, token, hangs) => {
        jest.useFakeTimers();
        try {
          const client = loadClient();
          stubLocation('/projects');
          if (token) client.setAccessToken(token);
          let answer!: (response: unknown) => void;
          postSpy.mockImplementation((url: string) =>
            hangs(url) ? new Promise((resolve) => (answer = resolve)) : Promise.reject(new Error('unexpected request'))
          );
          const ended = client.endSession();

          await jest.advanceTimersByTimeAsync(15_000);
          await expect(ended).resolves.toBe('failed');
          expect(client.getAccessToken()).toBeNull();
          // So that its late cookie can't replace the one of a later sign-in.
          expect(postSpy.mock.calls[0][2].signal.aborted).toBe(true);

          // Someone signs in before the old answer arrives.
          client.setAccessToken(B);
          answer({ status: 200, data: { accessToken: A2 } });
          await jest.advanceTimersByTimeAsync(0);
          expect(postSpy).toHaveBeenCalledTimes(1);
          expect(client.getAccessToken()).toBe(B);
        } finally {
          jest.useRealTimers();
        }
      });

      it("does not end another person's session from this person's page", async () => {
        const client = loadClient();
        stubLocation('/projects');
        client.setAccessToken(A);
        const sent = script([401, B]);

        await expect(client.endSession()).resolves.toBe('failed');

        expect(sent).toEqual([`logout Bearer ${A}`, 'refresh']);
      });
    });

    describe('callers that stop waiting', () => {
      const names = ['refreshSession', 'exchangeProxyJwt'] as const;
      const signalOf = (n: number): AbortSignal => postSpy.mock.calls[n][2].signal;

      it.each(names)('%s: the last one aborts the request, whose answer counts for nothing', async (name) => {
        const client = loadClient();
        const answers = deferRefreshes();
        const [one, two] = [new AbortController(), new AbortController()];
        const asked = [client[name](one.signal), client[name](two.signal)];
        expect(postSpy).toHaveBeenCalledTimes(1);

        one.abort();
        await expect(asked[0]).resolves.toEqual({ status: 'unavailable' });
        expect(signalOf(0).aborted).toBe(false);
        two.abort();
        await expect(asked[1]).resolves.toEqual({ status: 'unavailable' });
        expect(signalOf(0).aborted).toBe(true);

        answers[0].resolve(A);
        await settle();
        expect(client.getAccessToken()).toBeNull();

        const again = client[name](new AbortController().signal);
        answers[1].resolve(A2);
        await expect(again).resolves.toEqual({ status: 'ok', accessToken: A2 });
      });

      it('a caller that has stopped already sends nothing', async () => {
        const client = loadClient();
        await expect(client.refreshSession(AbortSignal.abort())).resolves.toEqual({ status: 'unavailable' });
        expect(postSpy).not.toHaveBeenCalled();
      });

      it('leave the request to a caller that waits on, and the next one starts anew', async () => {
        const client = loadClient();
        stubLocation('/projects');
        client.setAccessToken(A);
        const sends = serveAxios(client, [A2]);
        const answers = deferRefreshes();
        const save = client.default.put('/routes/1', {});
        await settle();
        const limit = new AbortController();
        const check = client.refreshSession(limit.signal);
        expect(postSpy).toHaveBeenCalledTimes(1);

        limit.abort();
        await expect(check).resolves.toEqual({ status: 'unavailable' });
        expect(signalOf(0).aborted).toBe(false);
        client.refreshSession(new AbortController().signal);
        expect(postSpy).toHaveBeenCalledTimes(2);

        answers[0].resolve(A2);
        await expect(save).resolves.toMatchObject({ status: 200 });
        expect(sends).toEqual([`Bearer ${A}`, `Bearer ${A2}`]);
      });

      it('a late failure of that request does not undo a newer one', async () => {
        const client = loadClient();
        const location = stubLocation('/projects');
        client.setAccessToken(A);
        serveAxios(client, [A2]);
        const answers = deferRefreshes();
        const save = client.default.put('/routes/1', {});
        await settle();
        const limit = new AbortController();
        client.refreshSession(limit.signal);
        limit.abort();
        const again = client.refreshSession(new AbortController().signal);
        answers[1].resolve(A2);
        await again;

        answers[0].reject(httpError(401));

        await expect(save).resolves.toMatchObject({ status: 200 });
        expect(client.getAccessToken()).toBe(A2);
        expect(location.href).toBe('/projects');
      });

      it('a request of the sign-in check takes its limit along to the refresh', async () => {
        const client = loadClient();
        client.setAccessToken(A);
        serveAxios(client, []);
        deferRefreshes();
        const limit = new AbortController();
        const me = client.default.get('/auth/me', { signal: limit.signal, _limitsRefresh: true } as never);
        const failed = expect(me).rejects.toMatchObject(is401);
        await settle();

        limit.abort();

        await failed;
        expect(signalOf(0).aborted).toBe(true);
      });

      it('no other request has a limit: its refresh may take minutes, also when the request is aborted', async () => {
        jest.useFakeTimers();
        try {
          const client = loadClient();
          client.setAccessToken(A);
          const sends = serveAxios(client, [A2]);
          const answers = deferRefreshes();
          const stopped = new AbortController();
          const metrics = client.default.get('/metrics', { signal: stopped.signal }).catch(() => 'stopped');
          await jest.advanceTimersByTimeAsync(0);
          stopped.abort();
          expect(signalOf(0).aborted).toBe(false);
          const list = client.default.get('/routes');
          await jest.advanceTimersByTimeAsync(180_000);
          expect(signalOf(0).aborted).toBe(false);

          answers[0].resolve(A2);

          await expect(list).resolves.toMatchObject({ status: 200 });
          await metrics;
          expect(postSpy).toHaveBeenCalledTimes(1);
          expect(sends).toContain(`Bearer ${A2}`);
        } finally {
          jest.useRealTimers();
        }
      });
    });

    describe('watchSession', () => {
      const exchange = async (client: Client, token: string, name: 'refreshSession' | 'exchangeProxyJwt') => {
        postSpy.mockResolvedValue({ data: { accessToken: token } });
        await client[name]();
      };

      it.each([
        ['a sign-in', (client: Client) => client.setAccessToken(B)],
        ['a sign-out', (client: Client) => client.clearTokens()],
        ["an exchange of the proxy's JWT", (client: Client) => exchange(client, A2, 'exchangeProxyJwt')],
        ['a refresh that gives someone else, on the login page', (client: Client) => {
          stubLocation('/login');
          return exchange(client, B, 'refreshSession');
        }],
      ] as [string, (client: Client) => void | Promise<void>][])('sees %s', async (_label, change) => {
        const client = loadClient();
        client.setAccessToken(A);
        const isCurrent = client.watchSession();
        expect(isCurrent()).toBe(true);

        await change(client);

        expect(isCurrent()).toBe(false);
        expect(client.watchSession()()).toBe(true);
      });

      it('sees no change in a refresh for the same person', async () => {
        const client = loadClient();
        client.setAccessToken(A);
        const isCurrent = client.watchSession();

        await exchange(client, A2, 'refreshSession');

        expect(isCurrent()).toBe(true);
      });
    });

    describe('a refresh that finishes after the session changed', () => {
      // Each starts a save by A whose 401 is waiting for a refresh.
      async function savingAsA() {
        const client = loadClient();
        const location = stubLocation('/projects');
        client.setAccessToken(A);
        const sends = serveAxios(client, []);
        const refreshes = deferRefreshes();
        const save = client.default.put('/routes/1', {});
        const saved = expect(save).rejects.toMatchObject(is401);
        await settle();
        expect(refreshes).toHaveLength(1);
        return { client, location, sends, refreshes, saved };
      }

      it.each([
        ['succeeds', (r: { resolve: (t: string) => void }) => r.resolve(A2)],
        ['is refused', (r: { reject: (e: AxiosError) => void }) => r.reject(httpError(401))],
        ['is unavailable', (r: { reject: (e: AxiosError) => void }) => r.reject(httpError(503))],
      ] as [string, (r: ReturnType<typeof deferRefreshes>[number]) => void][])(
        'leaves the new session alone when it %s',
        async (_label, finish) => {
          const { client, location, sends, refreshes, saved } = await savingAsA();

          client.clearTokens();
          client.setAccessToken(B);
          finish(refreshes[0]);
          await saved;

          expect(client.getAccessToken()).toBe(B);
          expect(location.href).toBe('/projects');
          expect(sends).toEqual([`Bearer ${A}`]);
        }
      );

      it('puts no token back after a sign-out, and does not leave the page', async () => {
        for (const finish of ['resolve', 'reject'] as const) {
          const { client, location, sends, refreshes, saved } = await savingAsA();
          const asked = client.refreshSession();

          // As after a 204 password change, which then opens its own page.
          client.clearTokens();
          location.href = '/login?passwordChanged=1';
          if (finish === 'resolve') refreshes[0].resolve(A2);
          else refreshes[0].reject(httpError(401));
          await saved;

          await expect(asked).resolves.toEqual({ status: 'signed_out' });
          expect(client.getAccessToken()).toBeNull();
          expect(location.href).toBe('/login?passwordChanged=1');
          expect(sends).toEqual([`Bearer ${A}`]);
          restoreLocation();
        }
      });

      it('tells whoever asked about the session there is now', async () => {
        const client = loadClient();
        const refreshes = deferRefreshes();
        const asked = client.refreshSession();
        client.setAccessToken(B);
        refreshes[0].reject(httpError(401));

        await expect(asked).resolves.toEqual({ status: 'ok', accessToken: B });
      });

      it('is not shared with the new session, and does not end its sharing', async () => {
        const client = loadClient();
        client.setAccessToken(A);
        const refreshes = deferRefreshes();
        const old = client.refreshSession();
        client.setAccessToken(B);

        const first = client.refreshSession();
        refreshes[0].resolve(A2);
        await old;
        const second = client.refreshSession();
        refreshes[1].resolve(B2);

        await expect(Promise.all([first, second])).resolves.toEqual([
          { status: 'ok', accessToken: B2 },
          { status: 'ok', accessToken: B2 },
        ]);
        expect(refreshes).toHaveLength(2);
      });
    });
  });
});
