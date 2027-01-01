import apiClient, { setAccessToken, getAccessToken, clearTokens, watchSession } from './client';
import type { LoginPathConfig, SignInCheckConfig } from './client';
import { passwordRefusedPath } from '@/lib/utils/login-path';
import type {
  LoginRequest,
  LoginResponse,
  SSOPublicConfig,
  User,
  ApiToken,
  ApiTokenCapabilities,
  ChangePasswordRequest,
} from '@/types';

// The backend's text when someone else changed the account meanwhile.
const ACCOUNT_CHANGED_ERROR = 'your account changed while the password was being changed; sign in again';

const passwordChangeConfig: LoginPathConfig = {
  _loginPath: (refusal) => {
    const text = (refusal.response?.data as { error?: unknown } | null | undefined)?.error;
    return passwordRefusedPath(text === ACCOUNT_CHANGED_ERROR ? 'account' : 'session');
  },
};

export const authApi = {
  login: async (data: LoginRequest): Promise<LoginResponse> => {
    const response = await apiClient.post<LoginResponse>('/auth/login', data);
    if (typeof response.data?.accessToken !== 'string') {
      // Not from the backend: an access proxy may have answered instead.
      throw new Error('The sign-in answer holds no access token');
    }
    // The refresh token arrives as an HttpOnly cookie, not in this body.
    setAccessToken(response.data.accessToken);
    return response.data;
  },

  /** For the sign-in check. Aborting `signal` also ends the wait for a refresh after a 401. */
  getCurrentUser: async (signal?: AbortSignal): Promise<User> => {
    const config: SignInCheckConfig = { signal, _limitsRefresh: true };
    const response = await apiClient.get<User>('/auth/me', config);
    return response.data;
  },

  /** The ways to sign in, readable without a session. */
  getSignInConfig: async (signal?: AbortSignal): Promise<SSOPublicConfig> => {
    const response = await apiClient.get<SSOPublicConfig>('/auth/sso/config', { signal });
    return response.data;
  },

  listApiTokens: async (): Promise<ApiToken[]> => {
    const response = await apiClient.get<ApiToken[]>('/auth/tokens');
    return response.data;
  },

  createApiToken: async (name: string, expiresAt?: string): Promise<{ token: string } & ApiToken> => {
    const response = await apiClient.post('/auth/tokens', {
      name,
      expiresAt: expiresAt ? `${expiresAt}T00:00:00Z` : undefined,
    });
    return response.data;
  },

  revokeApiToken: async (tokenId: string): Promise<void> => {
    await apiClient.delete(`/auth/tokens/${tokenId}`);
  },

  getApiTokenCapabilities: async (): Promise<ApiTokenCapabilities> => {
    const response = await apiClient.get<ApiTokenCapabilities>('/auth/tokens/capabilities');
    return response.data;
  },

  // Ends every other session of the user. This one continues with the new
  // access token in the response (and a rotated refresh cookie), unless the
  // request had no valid refresh cookie: then the answer is 204, this session
  // has ended too, and the person must sign in again. An answer that comes after
  // another sign-in or sign-out leaves the token alone. When a 401 has ended the
  // session, the login page says why.
  changePassword: async (data: ChangePasswordRequest): Promise<{ signedOut: boolean }> => {
    const isCurrent = watchSession();
    const response = await apiClient.put<{ accessToken: string }>('/auth/password', data, passwordChangeConfig);
    if (!isCurrent()) {
      return { signedOut: getAccessToken() === null };
    }
    if (response.status === 204) {
      clearTokens();
      return { signedOut: true };
    }
    setAccessToken(response.data.accessToken);
    return { signedOut: false };
  },
};
