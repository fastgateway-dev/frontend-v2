import axios, { AxiosInstance, AxiosError, AxiosRequestConfig, InternalAxiosRequestConfig } from 'axios';
import { loadPage } from '@/lib/utils/load-page';
import { withTimeLimit } from '@/lib/utils/time-limit';

// Requests go to the same origin; the Next.js route at app/api/v1/[...path]
// forwards them to the backend.
const apiClient: AxiosInstance = axios.create({
  baseURL: '/api/v1',
  headers: {
    'Content-Type': 'application/json',
  },
});

// Token handling
//
// The access token lives only in memory: it is short-lived and gone on reload.
// The refresh token is an HttpOnly cookie (fg_refresh, path /api/v1/auth) that
// page scripts can't read, so an injected script can't copy it out. A page
// load, or a 401, gets a fresh access token from POST /auth/refresh, which
// sends that cookie.

let accessToken: string | null = null;

// Whose session this is
//
// The refresh cookie belongs to the browser, so another tab can sign in as
// someone else and this tab's next refresh then gets that person's token. A
// page shows one person's data, so it must never act for another.

/**
 * The user ID the page acts for. Kept when a refresh drops only the token.
 * `undefined` until the page first gets a token; `null` after a sign-out, or
 * when the token doesn't say whose it is.
 */
let person: string | null | undefined;

/** Raised by every sign-in and sign-out, so a slow answer can see that it is late. */
let generation = 0;

/** The session a request was made under. */
type Owner = { person?: string | null; generation: number };

const currentOwner = (): Owner => ({ person, generation });

/** Whether the page still acts for the person a request was made for. */
const isStillFor = (owner: Owner): boolean =>
  owner.person === undefined
    ? // Made before the page had anyone: it may use the first token the page
      // gets, but not one from a later sign-in.
      owner.generation === generation
    : owner.person !== null && owner.person === person;

const userIdOf = (token: string): string | null => {
  try {
    const payload = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    // atob gives one character per byte, which garbles a non-ASCII username
    // but not the ID.
    const { userId } = JSON.parse(atob(payload));
    return typeof userId === 'string' && userId ? userId : null;
  } catch {
    return null;
  }
};

const isLoginPage = () => typeof window !== 'undefined' && window.location.pathname.startsWith('/login');

/** The sign-out that is waiting for the server, if any. */
let endingSession: Promise<SignOutResult> | null = null;

/**
 * Leaves for `path` with a full page load. The login and callback pages stay:
 * they show nobody's data and handle a missing session themselves. During a
 * sign-out, whoever asked for it navigates once its result is known.
 */
const leaveFor = (path: string) => {
  if (typeof window !== 'undefined' && !isLoginPage() && !endingSession) {
    loadPage(path);
  }
};

// Releases before the cookie kept both tokens in localStorage. Remove them so
// a copy doesn't linger on disk; the backend no longer accepts them anyway.
if (typeof window !== 'undefined') {
  try {
    window.localStorage.removeItem('accessToken');
    window.localStorage.removeItem('refreshToken');
  } catch {
    // The browser blocks storage, so there is nothing to remove.
  }
}

/** Starts a session: a sign-in, or a new token from a password change. */
export const setAccessToken = (token: string) => {
  accessToken = token;
  person = userIdOf(token);
  generation += 1;
};

export const getAccessToken = (): string | null => accessToken;

/** Ends the session. */
export const clearTokens = () => {
  accessToken = null;
  person = null;
  generation += 1;
};

/**
 * Remembers the session there is now. The function it returns tells whether
 * the page still has that session: no sign-in or sign-out since. A refresh for
 * the same person is no change.
 */
export const watchSession = (): (() => boolean) => {
  const started = generation;
  return () => generation === started;
};

/**
 * The outcome of asking the backend for a session. `unavailable` means it
 * could not be checked right now: the session may still be valid, so it must
 * not be treated as signed out. With `madeNoSession`, a sign-in got an error
 * for an answer, so it is known to have left no session in this browser.
 */
export type SessionResult =
  | { status: 'ok'; accessToken: string }
  | { status: 'signed_out' }
  | { status: 'denied'; reason: string }
  | { status: 'unavailable'; madeNoSession?: true };

const SESSION_UNAVAILABLE: SessionResult = { status: 'unavailable' };

/**
 * The token that came back is not for the person the page acts for. Callers
 * outside this file see `unavailable`; here it is told apart by identity.
 */
const OTHER_PERSON: SessionResult = { status: 'unavailable' };

/** What to tell a caller whose own answer came after a sign-in or sign-out. */
const currentSession = (): SessionResult => {
  if (accessToken) return { status: 'ok', accessToken };
  return person ? SESSION_UNAVAILABLE : { status: 'signed_out' };
};

/**
 * Makes `token`, which the backend just issued, the page's token. It starts a
 * new session when it comes from a sign-in or is for someone else.
 */
const acceptToken = (token: string, isSignIn: boolean): SessionResult => {
  const userId = userIdOf(token);
  const changed = Boolean(person) && userId !== person;
  // The login pages show nobody's data, so there a new person can take over.
  if (userId && (!changed || isLoginPage())) {
    accessToken = token;
    person = userId;
    if (isSignIn || changed) generation += 1;
    return { status: 'ok', accessToken: token };
  }
  accessToken = null;
  if (!changed) {
    return SESSION_UNAVAILABLE;
  }
  // The page still shows the other person's data. This can't loop: a fresh
  // load has no person yet, so it takes whoever the cookie belongs to.
  leaveFor('/');
  return OTHER_PERSON;
};

/**
 * Posts to an endpoint that answers with an access token, and keeps that
 * token. On any failure the current token is dropped. An answer that comes
 * after a sign-in or sign-out, or once `signal` is aborted, changes nothing.
 * Never rejects.
 */
const requestSession = async (
  url: string,
  isSignIn: boolean,
  onHttpError: (status: number, body: unknown) => SessionResult,
  signal: AbortSignal
): Promise<SessionResult> => {
  const started = generation;
  const tokenBefore = accessToken;
  let token: unknown;
  let failure: SessionResult = SESSION_UNAVAILABLE;
  try {
    const { data } = await axios.post<{ accessToken?: unknown } | null>(url, undefined, { signal });
    // A 200 without a token isn't from the backend: an access proxy may have
    // answered with its own login page.
    token = data?.accessToken;
  } catch (error) {
    if (axios.isAxiosError(error) && error.response) {
      failure = onHttpError(error.response.status, error.response.data);
    }
  }
  if (signal.aborted) {
    return SESSION_UNAVAILABLE;
  }
  // A newer request may have brought a token already, when a caller that gave
  // up on this one asked again.
  if (generation !== started || (accessToken && accessToken !== tokenBefore)) {
    return currentSession();
  }
  if (typeof token === 'string' && token) {
    return acceptToken(token, isSignIn);
  }
  accessToken = null;
  return failure;
};

/**
 * Makes concurrent callers of one session share one request. `request` must
 * never reject.
 *
 * A caller can stop waiting with `signal`, and then gets `unavailable`. Whoever
 * asks next starts a new request. The old one goes on for the callers that
 * still wait, and is aborted when there are none.
 */
const shareInFlight = (request: (signal: AbortSignal) => Promise<SessionResult>) => {
  type Run = { generation: number; result: Promise<SessionResult>; controller: AbortController; waiting: number };
  let inFlight: Run | null = null;

  const endSharing = (run: Run) => {
    if (inFlight === run) inFlight = null;
  };

  const start = (): Run => {
    const controller = new AbortController();
    const run: Run = { generation, result: request(controller.signal), controller, waiting: 0 };
    // Added before any caller's handler, so it runs first: everyone who asks
    // before the result is out shares it, and whoever asks after seeing it
    // starts a new request.
    run.result.then(() => endSharing(run));
    inFlight = run;
    return run;
  };

  return (signal?: AbortSignal): Promise<SessionResult> => {
    if (signal?.aborted) return Promise.resolve(SESSION_UNAVAILABLE);
    const run = inFlight?.generation === generation ? inFlight : start();
    run.waiting += 1;
    if (!signal) return run.result;

    return new Promise((resolve) => {
      const giveUp = () => {
        resolve(SESSION_UNAVAILABLE);
        endSharing(run);
        run.waiting -= 1;
        if (run.waiting === 0) run.controller.abort();
      };
      signal.addEventListener('abort', giveUp);
      run.result.then((result) => {
        signal.removeEventListener('abort', giveUp);
        resolve(result);
      });
    });
  };
};

/** Exchanges the refresh cookie for a new access token. Never rejects. */
export const refreshSession = shareInFlight((signal) =>
  requestSession(
    '/api/v1/auth/refresh',
    false,
    (status) => (status === 401 ? { status: 'signed_out' } : SESSION_UNAVAILABLE),
    signal
  )
);

const errorText = (body: unknown): string | undefined => {
  const text = (body as { error?: unknown } | null | undefined)?.error;
  return typeof text === 'string' && text.trim() ? text : undefined;
};

/**
 * Exchanges the JWT that an access proxy adds to the request for a session.
 * Only for the check on page load: after a 401 in the middle of work, it could
 * repeat the failed request as a different person. Never rejects.
 */
export const exchangeProxyJwt = shareInFlight((signal) =>
  requestSession(
    '/api/v1/auth/proxy-jwt',
    true,
    (status, body) => {
      if (status === 401) return { status: 'signed_out' };
      if (status === 403) {
        return { status: 'denied', reason: errorText(body) ?? 'You are not allowed to sign in.' };
      }
      return { status: 'unavailable', madeNoSession: true };
    },
    signal
  )
);

/**
 * How a sign-out ended. `no_session`: the server refused this browser's
 * session, so there was none to end. That says nothing about other browsers.
 * `failed`: the session may still be valid.
 */
export type SignOutResult = 'ended' | 'no_session' | 'failed';

/** Asks the server to end every session of the person. Returns the status, or null without an answer. */
const postLogout = async (token: string, signal: AbortSignal): Promise<number | null> => {
  try {
    const { status } = await axios.post('/api/v1/auth/logout', undefined, {
      headers: { Authorization: `Bearer ${token}` },
      signal,
    });
    return status;
  } catch (error) {
    return axios.isAxiosError(error) ? (error.response?.status ?? null) : null;
  }
};

const requestSignOut = async (signal: AbortSignal): Promise<SignOutResult> => {
  if (accessToken) {
    const status = await postLogout(accessToken, signal);
    if (status === 204) return 'ended';
    // The token was refused, but the refresh cookie may still be good.
    if (status !== 401 && status !== 403) return 'failed';
  }
  const session = await refreshSession(signal);
  // Once given up, the session there is now may be a later sign-in.
  if (signal.aborted) return 'failed';
  if (session.status === 'signed_out') return 'no_session';
  return session.status === 'ok' && (await postLogout(session.accessToken, signal)) === 204 ? 'ended' : 'failed';
};

/**
 * How long a page waits for a session to be checked, started or ended before it
 * goes on without an answer. Longer than the backend needs to fetch an access
 * proxy's keys.
 */
export const SESSION_LIMIT_MS = 15_000;

/**
 * Ends the session on the server, and drops it here whatever the server says.
 * Signing out needs an access token, so this gets one when there is none or
 * when it has expired. Calls at the same time share one run. Never rejects.
 */
export const endSession = (): Promise<SignOutResult> => {
  endingSession ??= withTimeLimit<SignOutResult>(SESSION_LIMIT_MS, requestSignOut, 'failed').finally(() => {
    clearTokens();
    endingSession = null;
  });
  return endingSession;
};

const OTHER_PERSON_MESSAGE = 'Not sent: a different person is signed in now.';

/**
 * fetch with the access token, for streaming calls axios can't make. Gets a
 * token first if none is held. After a 401 it refreshes and sends once more,
 * unless that first refresh already failed. Rejects without sending when
 * someone else is signed in by then.
 */
export const authorizedFetch = async (input: string, init: RequestInit = {}): Promise<Response> => {
  const owner = currentOwner();
  const send = () => {
    const headers = new Headers(init.headers);
    if (accessToken) {
      if (!isStillFor(owner)) throw new Error(OTHER_PERSON_MESSAGE);
      headers.set('Authorization', `Bearer ${accessToken}`);
    }
    return fetch(input, { ...init, headers });
  };

  let mayRefresh = true;
  // After a sign-out there is no session to ask for.
  if (!accessToken && owner.person !== null) {
    const session = await refreshSession();
    if (session === OTHER_PERSON) throw new Error(OTHER_PERSON_MESSAGE);
    mayRefresh = session.status === 'ok';
  }

  const response = await send();
  if (response.status !== 401 || !mayRefresh || !isStillFor(owner)) {
    return response;
  }
  const started = generation;
  const session = await refreshSession();
  return session.status === 'ok' && generation === started && isStillFor(owner) ? send() : response;
};

// Endpoints for people who aren't signed in yet, so they take no access token.
// Their 401 means "wrong credentials" or "no session", not "token expired":
// refreshing and retrying them would loop or hide the real error.
const NO_TOKEN_PATHS = ['/auth/login', '/auth/refresh', '/auth/proxy-jwt', '/auth/sso/config'];

/**
 * A request of the sign-in check. With `_limitsRefresh`, its signal also ends
 * the wait for the refresh after a 401. Other requests wait for that refresh as
 * long as it takes, because others may need the new token too.
 */
export type SignInCheckConfig = AxiosRequestConfig & { _limitsRefresh?: boolean };

/** A request that gives its own address of the login page, for when its 401 turns out to end the session. */
export type LoginPathConfig = AxiosRequestConfig & { _loginPath?: (refusal: AxiosError) => string };

type OwnedRequestConfig = InternalAxiosRequestConfig &
  Pick<SignInCheckConfig, '_limitsRefresh'> &
  Pick<LoginPathConfig, '_loginPath'> & { _owner?: Owner; _retry?: boolean };

// `synchronous` runs this inside the caller's own call, so the request is
// bound to the person, and given their token, before anything can change. It
// holds only while every request interceptor is synchronous. One that throws
// would not stop the send, so a refused request gets an adapter that rejects.
apiClient.interceptors.request.use(
  (config: OwnedRequestConfig) => {
    if (NO_TOKEN_PATHS.some((path) => config.url?.endsWith(path))) {
      return config;
    }
    // A repeated request keeps the owner it was made with.
    config._owner ??= currentOwner();
    if (accessToken) {
      if (!isStillFor(config._owner)) {
        config.adapter = () =>
          Promise.reject(new AxiosError(OTHER_PERSON_MESSAGE, AxiosError.ERR_CANCELED, config));
        return config;
      }
      config.headers.Authorization = `Bearer ${accessToken}`;
    }
    return config;
  },
  undefined,
  { synchronous: true }
);

apiClient.interceptors.response.use(
  (response) => response,
  async (error: AxiosError) => {
    const request = error.config as OwnedRequestConfig | undefined;
    const owner = request?._owner;

    // Nothing to refresh for when the request's person has signed out, or
    // someone else has signed in since.
    if (error.response?.status === 401 && request && owner && !request._retry && isStillFor(owner)) {
      request._retry = true;

      const started = generation;
      const limit = request._limitsRefresh ? (request.signal as AbortSignal | undefined) : undefined;
      const session = await refreshSession(limit);
      if (generation !== started || !isStillFor(owner)) {
        return Promise.reject(error);
      }
      if (session.status === 'ok') {
        return apiClient(request);
      }

      // When the session can't be checked it may still be valid, so the
      // request fails but the page stays.
      if (session.status === 'signed_out') {
        leaveFor(request._loginPath?.(error) ?? '/login');
      }
    }

    return Promise.reject(error);
  }
);

export default apiClient;
