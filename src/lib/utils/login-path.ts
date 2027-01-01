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
 * Why a password change ended in a sign-out instead: the account was changed
 * meanwhile, or the session was over for another reason.
 */
export type PasswordRefusal = 'account' | 'session';

/** The login page's address that says so. It takes a fixed code, so nobody can put a text of their own on the page. */
export const passwordRefusedPath = (reason: PasswordRefusal): string => `/login?passwordRefused=${reason}`;

/** Where to go after a sign-in, from the login page's `next` parameter. */
export const pathAfterSignIn = (next: string | null | undefined): string => appPath(next) ?? START;
