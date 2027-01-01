// Remembers, for every tab of this browser, that the person signed out on
// purpose, so an access proxy's JWT doesn't sign them straight back in. Holds
// only "1", never a token. Where storage is missing (server rendering) or
// blocked, the flag reads as off and can't be set.

const KEY = 'fg_signed_out';

const withStorage = <T>(action: (storage: Storage) => T, fallback: T): T => {
  if (typeof window === 'undefined') return fallback;
  try {
    return action(window.localStorage);
  } catch {
    return fallback;
  }
};

export const isSignedOut = (): boolean => withStorage((storage) => storage.getItem(KEY) === '1', false);

export const markSignedOut = (): void => withStorage((storage) => storage.setItem(KEY, '1'), undefined);

export const clearSignedOut = (): void => withStorage((storage) => storage.removeItem(KEY), undefined);
