import { create } from 'zustand';
import type { User } from '@/types';
import { authApi, getAccessToken, clearTokens, refreshSession, watchSession } from '@/lib/api';
import { loadPage } from '@/lib/utils/load-page';
import { usePermissionsStore } from './permissions';

interface AuthState {
  user: User | null;
  isLoading: boolean;
  isAuthenticated: boolean;
  /** Starts the session. The caller then leaves with a full page load. */
  login: (username: string, password: string) => Promise<void>;
  /** Ends the session and leaves for the login page with a full page load. */
  logout: () => Promise<void>;
  checkAuth: () => Promise<void>;
}

export const useAuthStore = create<AuthState>((set, get) => ({
  user: null,
  isLoading: true,
  isAuthenticated: false,

  login: async (username: string, password: string) => {
    await authApi.login({ username, password });
  },

  logout: async () => {
    try {
      await authApi.logout();
    } catch {
      // Ignore errors on logout
    }
    clearTokens();
    usePermissionsStore.getState().clearCache();
    // Loading, not signed out: the guard must not navigate by itself while the
    // browser is leaving.
    set({ user: null, isAuthenticated: false, isLoading: true });
    loadPage('/login');
  },

  checkAuth: async () => {
    for (;;) {
      // The access token is only in memory, so after a page load there is
      // none: the refresh cookie, if still valid, gets a new one.
      if (!getAccessToken() && (await refreshSession()).status !== 'ok') {
        set({ user: null, isLoading: false, isAuthenticated: false });
        return;
      }

      const isCurrent = watchSession();
      try {
        const user = await authApi.getCurrentUser();
        if (isCurrent()) {
          if (get().user?.id !== user.id) usePermissionsStore.getState().clearCache();
          set({ user, isAuthenticated: true, isLoading: false });
          return;
        }
      } catch {
        if (isCurrent()) {
          clearTokens();
          set({ user: null, isAuthenticated: false, isLoading: false });
          return;
        }
      }
      // The answer was about an older session. Ask about the new one, unless
      // that was a sign-out.
      if (!getAccessToken()) return;
    }
  },
}));
