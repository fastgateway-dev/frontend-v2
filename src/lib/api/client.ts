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
let refreshInFlight: Promise<string | null> | null = null;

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

const REFRESH_URL = '/api/v1/auth/refresh';

/**
 * Exchanges the refresh cookie for a new access token. Concurrent callers
 * share one request. Resolves to null when there is no valid session; never
 * rejects.
 */
export const refreshAccessToken = (): Promise<string | null> => {
  if (!refreshInFlight) {
    refreshInFlight = axios
      .post<{ accessToken: string }>(REFRESH_URL)
      .then((response) => {
        accessToken = response.data.accessToken;
        return accessToken;
      })
      .catch(() => {
        accessToken = null;
        return null;
      })
      .finally(() => {
        refreshInFlight = null;
      });
  }
  return refreshInFlight;
};

/**
 * fetch with the access token, for streaming calls axios can't make. Gets a
 * token first if none is held, and retries once after a refresh on 401.
 */
export const authorizedFetch = async (input: string, init: RequestInit = {}): Promise<Response> => {
  if (!accessToken) {
    await refreshAccessToken();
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
  const fresh = await refreshAccessToken();
  return fresh ? send() : response;
};

// Endpoints whose 401 means "wrong credentials" or "no session", not "token
// expired": refreshing and retrying them would loop or hide the real error.
const NO_RETRY_PATHS = ['/auth/login', '/auth/refresh'];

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

      const fresh = await refreshAccessToken();
      if (fresh) {
        originalRequest.headers.Authorization = `Bearer ${fresh}`;
        return apiClient(originalRequest);
      }

      clearTokens();
      if (typeof window !== 'undefined' && !window.location.pathname.startsWith('/login')) {
        window.location.href = '/login';
      }
    }

    return Promise.reject(error);
  }
);

export default apiClient;
