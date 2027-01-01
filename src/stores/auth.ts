import { create } from 'zustand';
import type { User } from '@/types';
import {
  authApi,
  clearTokens,
  endSession,
  exchangeProxyJwt,
  getAccessToken,
  refreshSession,
  ssoApi,
  watchSession,
} from '@/lib/api';
import { loadPage } from '@/lib/utils/load-page';
import { loginPathAfterSignOut, type SignOutOutcome } from '@/lib/utils/login-path';
import { clearSignedOut, isSignedOut, markSignedOut } from '@/lib/utils/signed-out-flag';
import { usePermissionsStore } from './permissions';

export const CANT_CHECK_SIGN_IN = "Can't check your sign-in";

/** What a check of the sign-in found. */
interface SignInState {
  user: User | null;
  /** No check has finished yet. */
  isLoading: boolean;
  isAuthenticated: boolean;
  /** The session could not be checked. It may still be valid. */
  unavailable: boolean;
  /** Why the access proxy's identity did not sign the person in, as plain text. */
  signInError: string | null;
}

interface AuthState extends SignInState {
  /** Starts the session. The caller then leaves with a full page load. */
  login: (username: string, password: string) => Promise<void>;
  /**
   * Signs out and leaves for the login page with a full page load, which also
   * says whether the server could end the session.
   */
  logout: () => Promise<void>;
  /** Repeats a sign-out that failed, from the login page. Never rejects. */
  retrySignOut: () => Promise<SignOutOutcome>;
  /**
   * Finds out who is signed in, and signs in with the access proxy's JWT when
   * nobody is. Calls at the same time share one run. Never rejects.
   */
  checkAuth: () => Promise<void>;
  /** Allows the automatic sign-in again after a sign-out, and runs it. */
  signInAgain: () => Promise<void>;
}

const SIGNED_OUT: SignInState = {
  user: null,
  isLoading: false,
  isAuthenticated: false,
  unavailable: false,
  signInError: null,
};
const UNAVAILABLE: SignInState = { ...SIGNED_OUT, unavailable: true };

const isProxyJwtEnabled = async (): Promise<boolean> => {
  try {
    return (await ssoApi.getPublicConfig())?.proxyJwtEnabled === true;
  } catch {
    return false;
  }
};

/**
 * Makes sure there is an access token. Returns null when there is one, or else
 * the state to show.
 */
const findSession = async (): Promise<SignInState | null> => {
  // The access token is only in memory, so after a page load there is none:
  // the refresh cookie, if still valid, gets a new one. An existing session of
  // any kind wins over the access proxy's identity.
  if (getAccessToken()) return null;
  // Every sign-in clears the flag. A session that is still there next to it is
  // one that a sign-out could not end, so don't take it up again.
  if (isSignedOut()) return SIGNED_OUT;
  const session = await refreshSession();
  if (session.status === 'ok') return null;
  if (session.status !== 'signed_out') return UNAVAILABLE;

  // The flag is read again: another tab may have signed out meanwhile.
  if (!(await isProxyJwtEnabled()) || isSignedOut()) return SIGNED_OUT;

  const exchange = await exchangeProxyJwt();
  switch (exchange.status) {
    case 'ok':
      clearSignedOut();
      return null;
    case 'denied':
      return { ...SIGNED_OUT, signInError: exchange.reason };
    case 'unavailable':
      return { ...SIGNED_OUT, signInError: CANT_CHECK_SIGN_IN };
    default:
      return SIGNED_OUT;
  }
};

const isUnauthorized = (error: unknown) =>
  (error as { response?: { status?: number } } | null)?.response?.status === 401;

/** Returns null when a sign-out overtook the check: then there is nothing to change. */
const findSignInState = async (): Promise<SignInState | null> => {
  let refused = false;
  for (;;) {
    const failure = await findSession();
    if (failure) return failure;

    const isCurrent = watchSession();
    try {
      const user = await authApi.getCurrentUser();
      if (isCurrent()) {
        // Anything else is not from the backend: an access proxy may have
        // answered with its own login page.
        return user?.id ? { ...SIGNED_OUT, user, isAuthenticated: true } : UNAVAILABLE;
      }
    } catch (error) {
      if (isCurrent()) {
        if (!isUnauthorized(error)) return UNAVAILABLE;
        if (refused) {
          clearTokens();
          return SIGNED_OUT;
        }
        // The client has already tried a refresh, but the 401 doesn't say how
        // that ended. Go round once more to find out.
        refused = true;
        continue;
      }
    }
    // The answer was about an older session. Ask about the new one, unless
    // that was a sign-out.
    if (!getAccessToken()) return null;
  }
};

export const useAuthStore = create<AuthState>((set, get) => {
  let running: Promise<void> | null = null;

  const check = async () => {
    const state = await findSignInState();
    if (!state) return;
    if (state.user && state.user.id !== get().user?.id) {
      usePermissionsStore.getState().clearCache();
    }
    set(state);
  };

  return {
    ...SIGNED_OUT,
    isLoading: true,

    login: async (username, password) => {
      await authApi.login({ username, password });
      clearSignedOut();
    },

    logout: async () => {
      // First, so that no tab signs in again while the request runs.
      markSignedOut();
      const result = await endSession();
      usePermissionsStore.getState().clearCache();
      // Loading, not signed out: the guard must not navigate by itself while
      // the browser is leaving.
      set({ ...SIGNED_OUT, isLoading: true });
      loadPage(loginPathAfterSignOut(result === 'failed' ? 'failed' : 'ended'));
    },

    retrySignOut: async () => {
      markSignedOut();
      const result = await endSession();
      set(SIGNED_OUT);
      return result === 'no_session' ? 'unconfirmed' : result;
    },

    checkAuth: () => {
      running ??= check().finally(() => {
        running = null;
      });
      return running;
    },

    signInAgain: () => {
      clearSignedOut();
      return get().checkAuth();
    },
  };
});
