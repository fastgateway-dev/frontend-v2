// The login page's address can carry the page someone asked for, so that they
// land there after signing in. Anyone can write such an address, so only a
// path inside this app is accepted.

const START = '/projects';

const isOrBelow = (pathname: string, parent: string) => pathname === parent || pathname.startsWith(`${parent}/`);

/** `path` when it is a page of this app other than the login pages, else null. */
const appPath = (path: string | null | undefined): string | null => {
  // One leading slash. Browsers read "\" as "/" and drop tabs and line breaks,
  // so "/\host" or "/<tab>/host" would lead to another site.
  if (!path || !/^\/(?!\/)[^\\\u0000-\u001f]*$/.test(path)) return null;
  // Resolved, because "/.//host" turns into "//host".
  const { pathname } = new URL(path, 'http://localhost');
  if (pathname.startsWith('//') || isOrBelow(pathname, '/login') || isOrBelow(pathname, '/api')) return null;
  return path;
};

/** The login page's address for someone who asked for `path`. */
export const loginPathFor = (path: string): string => {
  const next = appPath(path);
  return next && next !== '/' && next !== START ? `/login?next=${encodeURIComponent(next)}` : '/login';
};

/**
 * What the login page says about a sign-out, when that is more than "You're
 * signed out". `unconfirmed`: a failed sign-out was repeated, but this browser
 * had no session left to do it with.
 */
export type SignOutOutcome = 'ended' | 'failed' | 'unconfirmed';

export const loginPathAfterSignOut = (outcome: SignOutOutcome): string =>
  outcome === 'ended' ? '/login' : `/login?signOut=${outcome}`;

/** The outcome in the login page's `signOut` parameter. */
export const signOutOutcome = (value: string | null | undefined): SignOutOutcome =>
  value === 'failed' || value === 'unconfirmed' ? value : 'ended';

/** Where to go after a sign-in, from the login page's `next` parameter. */
export const pathAfterSignIn = (next: string | null | undefined): string => appPath(next) ?? START;
