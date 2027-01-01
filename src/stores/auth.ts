import { create } from 'zustand';
import type { SSOPublicConfig, User } from '@/types';
import {
  authApi,
  clearTokens,
  endSession,
  exchangeProxyJwt,
  getAccessToken,
  refreshSession,
  SESSION_LIMIT_MS,
  watchSession,
  type SessionResult,
} from '@/lib/api';
import { loadPage } from '@/lib/utils/load-page';
import { withTimeLimit } from '@/lib/utils/time-limit';
import {
  clearSignedOut,
  doubtSignOut,
  isSignedOut,
  markSignedOut,
  markSignOutFailed,
  signOutState,
} from '@/lib/utils/signed-out-flag';
import { usePermissionsStore } from './permissions';

export const CANT_CHECK_SIGN_IN = "Can't check your sign-in";

/** How long the sign-in check waits for the config. Short, as it can do without. */
const CONFIG_LIMIT_MS = 5_000;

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
  /**
   * Nobody is signed in, and the access proxy's identity was not tried: the
   * config could not be read, or a password sign-in stopped the check.
   */
  skippedProxyJwt: boolean;
}

interface AuthState extends SignInState {
  /**
   * Starts the session. The caller then leaves with a full page load. A check
   * that is still running is stopped first.
   */
  login: (username: string, password: string) => Promise<void>;
  /**
   * Stops the check that is running, if any, before another way to sign in
   * takes its place. Never rejects.
   */
  stopCheck: () => Promise<void>;
  /**
   * Signs out and leaves for the login page with a full page load. The
   * signed-out flag says whether the server could end the session.
   */
  logout: () => Promise<void>;
  /** Repeats a sign-out that failed, from the login page. Never rejects. */
  retrySignOut: () => Promise<void>;
  /**
   * Finds out who is signed in, and signs in with the access proxy's JWT when
   * nobody is. Calls at the same time share one run. Never rejects, and gives
   * up on a request that gets no answer.
   */
  checkAuth: () => Promise<void>;
  /**
   * The same check when the person asks to be signed in: it runs in spite of an
   * earlier sign-out. Only when it succeeds does it clear the signed-out flag.
   * From when it may have started a session until then, the flag says "failed".
   */
  signInAgain: () => Promise<void>;
  /** The public sign-in config, or null while it could not be read. */
  signInConfig: SSOPublicConfig | null;
  /**
   * Reads that config afresh and tells whether that worked. A failure, or no
   * answer in a few seconds, keeps the one there is. Never rejects.
   */
  loadSignInConfig: () => Promise<boolean>;
}

const SIGNED_OUT: SignInState = {
  user: null,
  isLoading: false,
  isAuthenticated: false,
  unavailable: false,
  signInError: null,
  skippedProxyJwt: false,
};
const UNAVAILABLE: SignInState = { ...SIGNED_OUT, unavailable: true };

const fetchSignInConfig = async (signal: AbortSignal): Promise<SSOPublicConfig | null> => {
  try {
    const config = await authApi.getSignInConfig(signal);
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
  const restore = doubtSignOut();
  if ((await endSession()) === 'failed') {
    // Another tab may have written meanwhile that its own sign-out is done.
    doubtSignOut();
  } else {
    restore();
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
  const isDoneElsewhere = isRetry && before === 'done';
  if (!isDoneElsewhere) markSignOutFailed();
  const result = await endSession();
  // After a failure, having no session here doesn't show that the sessions in
  // other browsers ended.
  const hasFailedBefore = isRetry || before === 'failed';
  if (result === 'ended' || (result === 'no_session' && !hasFailedBefore)) {
    markSignedOut();
  } else if (result === 'failed' && !isDoneElsewhere) {
    // Another tab may have put back "done" meanwhile.
    doubtSignOut();
  }
};

interface Check {
  /** The person asked to be signed in, so an earlier sign-out doesn't count. */
  isAsked: boolean;
  /** Aborted to make the check end at once. Every wait in it must follow this. */
  stop: AbortSignal;
  readConfig: () => Promise<SSOPublicConfig | null>;
}

const askForSession = (request: (signal: AbortSignal) => Promise<SessionResult>, stop: AbortSignal) =>
  withTimeLimit<SessionResult>(SESSION_LIMIT_MS, request, { status: 'unavailable' }, stop);

/**
 * Makes sure there is an access token. Returns null when there is one, or else
 * the state to show.
 */
const findSession = async ({ isAsked, stop, readConfig }: Check): Promise<SignInState | null> => {
  const mustStaySignedOut = () => !isAsked && isSignedOut();

  // The access token is only in memory, so after a page load there is none:
  // the refresh cookie, if still valid, gets a new one. An existing session of
  // any kind wins over the access proxy's identity.
  if (getAccessToken()) return null;
  // Every sign-in clears the flag. A session that is still there next to it is
  // one that a sign-out could not end, so don't take it up again.
  if (mustStaySignedOut()) return SIGNED_OUT;
  const session = await askForSession(refreshSession, stop);
  if (session.status === 'ok') {
    if (isAsked) doubtSignOut();
    return null;
  }
  if (session.status !== 'signed_out') return UNAVAILABLE;

  // The flag is read again after each wait: another tab may have signed out.
  const config = await withTimeLimit(CONFIG_LIMIT_MS, readConfig, null, stop);
  if (!config) return { ...SIGNED_OUT, skippedProxyJwt: true };
  if (!config.proxyJwtEnabled || mustStaySignedOut()) return SIGNED_OUT;

  const restoreSignOut = doubtSignOut();
  const exchange = await askForSession(exchangeProxyJwt, stop);
  switch (exchange.status) {
    case 'ok':
      if (mustStaySignedOut()) {
        await endUnwantedSession();
        return SIGNED_OUT;
      }
      return null;
    case 'denied':
      restoreSignOut();
      return { ...SIGNED_OUT, signInError: exchange.reason };
    case 'unavailable':
      if (exchange.madeNoSession) {
        restoreSignOut();
      } else {
        // There may be a session all the same, if only the answer got lost.
        doubtSignOut();
      }
      return { ...SIGNED_OUT, signInError: CANT_CHECK_SIGN_IN };
    default:
      restoreSignOut();
      return SIGNED_OUT;
  }
};

/** Returns null when a sign-out overtook the check: then there is nothing to change. */
const findSignInState = async (check: Check): Promise<SignInState | null> => {
  let refused = false;
  for (;;) {
    const failure = await findSession(check);
    if (failure) return failure;

    const isCurrent = watchSession();
    try {
      const user = await withTimeLimit<User | null>(SESSION_LIMIT_MS, authApi.getCurrentUser, null, check.stop);
      if (isCurrent()) {
        // Anything else is no answer, or not the backend's: an access proxy may
        // have answered with its own login page.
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
  let running: { isAsked: boolean; stop: () => void; done: Promise<void> } | null = null;
  let readingConfig: Promise<SSOPublicConfig | null> | null = null;

  // Callers at the same time share one read, unless `isFresh`: the read there is
  // may be stuck although the server has recovered.
  const readConfig = (isFresh = false): Promise<SSOPublicConfig | null> => {
    if (readingConfig && !isFresh) return readingConfig;
    const reading = withTimeLimit(CONFIG_LIMIT_MS, fetchSignInConfig, null).then((config) => {
      if (config) set({ signInConfig: config });
      if (readingConfig === reading) readingConfig = null;
      return config;
    });
    readingConfig = reading;
    return reading;
  };

  const check = async (isAsked: boolean, stop: AbortSignal) => {
    const found = await findSignInState({ isAsked, stop, readConfig: () => readConfig(isAsked) });
    const state = stop.aborted ? { ...SIGNED_OUT, skippedProxyJwt: true } : found;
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
    const controller = new AbortController();
    const done = check(isAsked, controller.signal).finally(() => {
      running = null;
    });
    running = { isAsked, stop: () => controller.abort(), done };
    return done;
  };

  return {
    ...SIGNED_OUT,
    isLoading: true,

    stopCheck: async () => {
      // A late answer to the check could put the access proxy's identity in
      // place of the sign-in that follows.
      while (running) {
        running.stop();
        await running.done;
      }
    },

    login: async (username, password) => {
      await get().stopCheck();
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
