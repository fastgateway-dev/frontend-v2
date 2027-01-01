import { loginPathFor, pathAfterSignIn } from './login-path';

const roundTrip = (path: string) =>
  pathAfterSignIn(new URL(loginPathFor(path), 'https://app.example.com').searchParams.get('next'));

it.each(['/projects/p1/domains', '/projects/p1/domains?tab=a%20b&mode=nl', '/users'])('carries %s along', (path) => {
  expect(loginPathFor(path)).toMatch(/^\/login\?next=%2F/);
  expect(roundTrip(path)).toBe(path);
});

it.each(['/', '/projects', '/login', '/login?next=%2Fusers', '//evil.example.com'])(
  'carries nothing along for %s',
  (path) => {
    expect(loginPathFor(path)).toBe('/login');
  }
);

it.each([
  null,
  undefined,
  '',
  'projects',
  'https://evil.example.com/',
  'javascript:alert(1)',
  '//evil.example.com',
  '/\\evil.example.com',
  '\\/evil.example.com',
  '/\t/evil.example.com',
  '/\n/evil.example.com',
  ' //evil.example.com',
  '/.//evil.example.com',
  '/a/..//evil.example.com',
  '/%2e//evil.example.com',
  '/projects\\x',
  '/login',
  '/login/callback',
  '/x/../login',
  '/api/v1/auth/sso/authorize',
])('goes to /projects instead of %j', (next) => {
  expect(pathAfterSignIn(next)).toBe('/projects');
});
