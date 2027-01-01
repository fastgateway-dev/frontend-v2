import axios, { AxiosInstance, AxiosError, InternalAxiosRequestConfig } from 'axios';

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

// Releases before the cookie kept both tokens in localStorage. Remove them so
// a copy doesn't linger on disk; the backend no longer accepts them anyway.
if (typeof window !== 'undefined') {
  window.localStorage.removeItem('accessToken');
  window.localStorage.removeItem('refreshToken');
}

export const setAccessToken = (token: string) => {
  accessToken = token;
};

export const getAccessToken = (): string | null => accessToken;

export const clearTokens = () => {
  accessToken = null;
};

/**
 * The outcome of asking the backend for a session. `unavailable` means it
 * could not be checked right now: the session may still be valid, so it must
 * not be treated as signed out.
 */
export type SessionResult =
  | { status: 'ok'; accessToken: string }
  | { status: 'signed_out' }
  | { status: 'denied'; reason: string }
  | { status: 'unavailable' };

const SESSION_UNAVAILABLE: SessionResult = { status: 'unavailable' };

/**
 * Posts to an endpoint that answers with an access token, and keeps that
 * token. On any failure the current token is dropped. Never rejects.
 */
const requestSession = async (
  url: string,
  onHttpError: (status: number, body: unknown) => SessionResult
): Promise<SessionResult> => {
  let failure: SessionResult = SESSION_UNAVAILABLE;
  try {
    const { data } = await axios.post<{ accessToken?: unknown } | null>(url);
    const token = data?.accessToken;
    if (typeof token === 'string' && token) {
      accessToken = token;
      return { status: 'ok', accessToken: token };
    }
    // A 200 without a token isn't from the backend: an access proxy may have
    // answered with its own login page.
  } catch (error) {
    if (axios.isAxiosError(error) && error.response) {
      failure = onHttpError(error.response.status, error.response.data);
    }
  }
  accessToken = null;
  return failure;
};

/** Makes concurrent callers share one request. `request` must never reject. */
const shareInFlight = (request: () => Promise<SessionResult>) => {
  let inFlight: Promise<SessionResult> | null = null;
  return (): Promise<SessionResult> => {
    if (!inFlight) {
      inFlight = request();
      // Added before any caller's handler, so it runs first: everyone who asks
      // before the result is out shares it, and whoever asks after seeing it
      // starts a new request.
      inFlight.then(() => {
        inFlight = null;
      });
    }
    return inFlight;
  };
};

/** Exchanges the refresh cookie for a new access token. Never rejects. */
export const refreshSession = shareInFlight(() =>
  requestSession('/api/v1/auth/refresh', (status) =>
    status === 401 ? { status: 'signed_out' } : SESSION_UNAVAILABLE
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
export const exchangeProxyJwt = shareInFlight(() =>
  requestSession('/api/v1/auth/proxy-jwt', (status, body) => {
    if (status === 401) return { status: 'signed_out' };
    if (status === 403) {
      return { status: 'denied', reason: errorText(body) ?? 'You are not allowed to sign in.' };
    }
    return SESSION_UNAVAILABLE;
  })
);

/**
 * fetch with the access token, for streaming calls axios can't make. Gets a
 * token first if none is held, and retries once after a refresh on 401.
 */
export const authorizedFetch = async (input: string, init: RequestInit = {}): Promise<Response> => {
  if (!accessToken) {
    await refreshSession();
  }
  const send = () => {
    const headers = new Headers(init.headers);
    if (accessToken) {
      headers.set('Authorization', `Bearer ${accessToken}`);
    }
    return fetch(input, { ...init, headers });
  };

  const response = await send();
  if (response.status !== 401) {
    return response;
  }
  const session = await refreshSession();
  return session.status === 'ok' ? send() : response;
};

// Endpoints whose 401 means "wrong credentials" or "no session", not "token
// expired": refreshing and retrying them would loop or hide the real error.
const NO_RETRY_PATHS = ['/auth/login', '/auth/refresh', '/auth/proxy-jwt'];

apiClient.interceptors.request.use(
  (config: InternalAxiosRequestConfig) => {
    if (accessToken) {
      config.headers.Authorization = `Bearer ${accessToken}`;
    }
    return config;
  },
  (error) => Promise.reject(error)
);

apiClient.interceptors.response.use(
  (response) => response,
  async (error: AxiosError) => {
    const originalRequest = error.config as (InternalAxiosRequestConfig & { _retry?: boolean }) | undefined;
    const url = originalRequest?.url ?? '';

    if (
      error.response?.status === 401 &&
      originalRequest &&
      !originalRequest._retry &&
      !NO_RETRY_PATHS.some((path) => url.endsWith(path))
    ) {
      originalRequest._retry = true;

      const session = await refreshSession();
      if (session.status === 'ok') {
        originalRequest.headers.Authorization = `Bearer ${session.accessToken}`;
        return apiClient(originalRequest);
      }

      // When the session can't be checked it may still be valid, so the
      // request fails but the page stays.
      if (
        session.status === 'signed_out' &&
        typeof window !== 'undefined' &&
        !window.location.pathname.startsWith('/login')
      ) {
        window.location.href = '/login';
      }
    }

    return Promise.reject(error);
  }
);

export default apiClient;
