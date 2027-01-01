import { create } from 'zustand';
import type { SSOPublicConfig, User } from '@/types';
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
import {
  clearSignedOut,
  isSignedOut,
  markSignedOut,
  markSignOutFailed,
  signOutState,
} from '@/lib/utils/signed-out-flag';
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
   * Signs out and leaves for the login page with a full page load. The
   * signed-out flag says whether the server could end the session.
   */
  logout: () => Promise<void>;
  /** Repeats a sign-out that failed, from the login page. Never rejects. */
  retrySignOut: () => Promise<void>;
  /**
   * Finds out who is signed in, and signs in with the access proxy's JWT when
   * nobody is. Calls at the same time share one run. Never rejects.
   */
  checkAuth: () => Promise<void>;
  /**
   * The same check when the person asks to be signed in: it runs in spite of an
   * earlier sign-out. Only when it succeeds does it clear the signed-out flag.
   */
  signInAgain: () => Promise<void>;
  /** The public sign-in config, or null while it could not be read. */
  signInConfig: SSOPublicConfig | null;
  /**
   * Reads that config afresh and tells whether that worked. A failure keeps the
   * one there is. Never rejects.
   */
  loadSignInConfig: () => Promise<boolean>;
}

const SIGNED_OUT: SignInState = {
  user: null,
  isLoading: false,
  isAuthenticated: false,
  unavailable: false,
  signInError: null,
};
const UNAVAILABLE: SignInState = { ...SIGNED_OUT, unavailable: true };

const fetchSignInConfig = async (): Promise<SSOPublicConfig | null> => {
  try {
    const config = await ssoApi.getPublicConfig();
    // Anything else is not from the backend: an access proxy may have answered.
    return config && typeof config === 'object' ? config : null;
  } catch {
    return null;
  }
};

/**
 * Undoes an automatic sign-in that finished after a sign-out in another tab.
 * The flag says "failed" while the new session may be valid.
 */
const endUnwantedSession = async (): Promise<void> => {
  const before = signOutState();
  markSignOutFailed();
  const result = await endSession();
  // Another tab may have changed the flag meanwhile; then that stands.
  if (result !== 'failed' && before === 'done' && isSignedOut()) {
    markSignedOut();
  }
};

const isUnauthorized = (error: unknown) =>
  (error as { response?: { status?: number } } | null)?.response?.status === 401;

/**
 * Ends the session and sets the signed-out flag. The flag says "failed" until
 * the server has confirmed the sign-out, also when the tab is closed before.
 */
const signOut = async (isRetry: boolean): Promise<void> => {
  const before = signOutState();
  // A retry that finds "done" comes after another tab has finished the sign-out.
  if (!isRetry || before !== 'done') markSignOutFailed();
  const result = await endSession();
  // After a failure, having no session here doesn't show that the sessions in
  // other browsers ended.
  const hasFailedBefore = isRetry || before === 'failed';
  if (result === 'ended' || (result === 'no_session' && !hasFailedBefore)) {
    markSignedOut();
  }
};

type ReadSignInConfig = () => Promise<SSOPublicConfig | null>;

/**
 * Makes sure there is an access token. Returns null when there is one, or else
 * the state to show. `isAsked`: the person asked to be signed in, so an earlier
 * sign-out doesn't count.
 */
const findSession = async (isAsked: boolean, readConfig: ReadSignInConfig): Promise<SignInState | null> => {
  const mustStaySignedOut = () => !isAsked && isSignedOut();

  // The access token is only in memory, so after a page load there is none:
  // the refresh cookie, if still valid, gets a new one. An existing session of
  // any kind wins over the access proxy's identity.
  if (getAccessToken()) return null;
  // Every sign-in clears the flag. A session that is still there next to it is
  // one that a sign-out could not end, so don't take it up again.
  if (mustStaySignedOut()) return SIGNED_OUT;
  const session = await refreshSession();
  if (session.status === 'ok') return null;
  if (session.status !== 'signed_out') return UNAVAILABLE;

  // The flag is read again after each wait: another tab may have signed out.
  const config = await readConfig();
  if (!config?.proxyJwtEnabled || mustStaySignedOut()) return SIGNED_OUT;

  const exchange = await exchangeProxyJwt();
  switch (exchange.status) {
    case 'ok':
      if (mustStaySignedOut()) {
        await endUnwantedSession();
        return SIGNED_OUT;
      }
      return null;
    case 'denied':
      return { ...SIGNED_OUT, signInError: exchange.reason };
    case 'unavailable':
      return { ...SIGNED_OUT, signInError: CANT_CHECK_SIGN_IN };
    default:
      return SIGNED_OUT;
  }
};

/** Returns null when a sign-out overtook the check: then there is nothing to change. */
const findSignInState = async (isAsked: boolean, readConfig: ReadSignInConfig): Promise<SignInState | null> => {
  let refused = false;
  for (;;) {
    const failure = await findSession(isAsked, readConfig);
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
  let running: { isAsked: boolean; done: Promise<void> } | null = null;
  let readingConfig: Promise<SSOPublicConfig | null> | null = null;

  const readConfig: ReadSignInConfig = () => {
    readingConfig ??= fetchSignInConfig()
      .then((config) => {
        if (config) set({ signInConfig: config });
        return config;
      })
      .finally(() => {
        readingConfig = null;
      });
    return readingConfig;
  };

  const check = async (isAsked: boolean) => {
    const state = await findSignInState(isAsked, readConfig);
    if (!state) return;
    if (state.isAuthenticated && isAsked) {
      clearSignedOut();
    }
    if (state.user && state.user.id !== get().user?.id) {
      usePermissionsStore.getState().clearCache();
    }
    set(state);
  };

  const startCheck = (isAsked: boolean): Promise<void> => {
    const done = check(isAsked).finally(() => {
      running = null;
    });
    running = { isAsked, done };
    return done;
  };

  return {
    ...SIGNED_OUT,
    isLoading: true,

    login: async (username, password) => {
      await authApi.login({ username, password });
      clearSignedOut();
    },

    logout: async () => {
      await signOut(false);
      usePermissionsStore.getState().clearCache();
      // Loading, not signed out: the guard must not navigate by itself while
      // the browser is leaving.
      set({ ...SIGNED_OUT, isLoading: true });
      loadPage('/login');
    },

    retrySignOut: async () => {
      await signOut(true);
      set(SIGNED_OUT);
    },

    checkAuth: () => running?.done ?? startCheck(false),

    signInAgain: async () => {
      // A check that nobody asked for stops at the signed-out flag.
      while (running && !running.isAsked) await running.done;
      await (running?.done ?? startCheck(true));
    },

    signInConfig: null,

    loadSignInConfig: async () => (await readConfig()) !== null,
  };
});
