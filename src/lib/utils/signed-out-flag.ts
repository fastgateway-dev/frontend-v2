// Remembers, for every tab of this browser, that the person signed out on
// purpose, so an access proxy's JWT doesn't sign them straight back in. Holds
// "1", or "failed" while the server has not confirmed the sign-out. Never a
// token. Where storage is missing (server rendering) or blocked, the flag
// reads as off and can't be set.

const KEY = 'fg_signed_out';

/** `none`: not signed out on purpose. `failed`: signed out here, but a session may still be valid. */
export type SignOutState = 'none' | 'done' | 'failed';

const withStorage = <T>(action: (storage: Storage) => T, fallback: T): T => {
  if (typeof window === 'undefined') return fallback;
  try {
    return action(window.localStorage);
  } catch {
    return fallback;
  }
};

export const signOutState = (): SignOutState => {
  const value = withStorage((storage) => storage.getItem(KEY), null);
  if (value === null) return 'none';
  return value === 'failed' ? 'failed' : 'done';
};

/** Whether the person signed out, also when the sign-out failed. */
export const isSignedOut = (): boolean => signOutState() !== 'none';

export const markSignedOut = (): void => withStorage((storage) => storage.setItem(KEY, '1'), undefined);

export const markSignOutFailed = (): void => withStorage((storage) => storage.setItem(KEY, 'failed'), undefined);

/**
 * For when there may be a session in spite of an earlier sign-out: the flag, if
 * set, then says "failed". The function it returns puts back what was there
 * before, for when it turns out that there is no session.
 */
export const doubtSignOut = (): (() => void) => {
  const before = signOutState();
  if (before !== 'none') markSignOutFailed();
  return () => {
    // Another tab may have signed in meanwhile; then that stands.
    if (before === 'done' && isSignedOut()) markSignedOut();
  };
};

export const clearSignedOut = (): void => withStorage((storage) => storage.removeItem(KEY), undefined);
