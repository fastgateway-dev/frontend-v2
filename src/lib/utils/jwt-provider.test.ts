import type { JwtProvider } from '@/types';
import { describeJwtTest, explainProviderError, providerName, validateJwtProvider } from './jwt-provider';

const provider: JwtProvider = {
  label: 'Teleport',
  header: 'Teleport-Jwt-Assertion',
  issuer: 'teleport.example.com',
  audience: 'http://fastgateway.internal.example.com',
  jwksUrl: 'https://teleport.example.com/.well-known/jwks.json',
  emailClaim: 'username',
};

describe('validateJwtProvider', () => {
  const problems = (change: Partial<JwtProvider>, others: JwtProvider[] = []) =>
    validateJwtProvider({ ...provider, ...change }, others);

  test('accepts a complete provider, and one without the optional fields', () => {
    expect(problems({})).toEqual({});
    expect(problems({ label: '', emailClaim: ' ' })).toEqual({});
  });

  test.each(['header', 'issuer', 'audience', 'jwksUrl'] as const)('needs %s', (field) => {
    expect(problems({ [field]: '  ' })).toEqual({ [field]: expect.stringContaining('required') });
  });

  test.each(['cookie', 'Cookie', 'COOKIE', 'authorization', ' Authorization '])('refuses the header %p', (header) => {
    expect(problems({ header })).toEqual({ header: expect.stringContaining('Authorization or Cookie') });
  });

  test.each(['X JWT', 'X-JWT:', 'X-JWT(1)', 'X-Jẃt'])('refuses %p, which is no header name', (header) => {
    expect(problems({ header })).toEqual({ header: expect.stringContaining('header name') });
  });

  test('refuses an issuer that another provider has, compared exactly', () => {
    expect(problems({ issuer: ' teleport.example.com ' }, [provider])).toEqual({
      issuer: 'Teleport already has this issuer.',
    });
    expect(problems({ issuer: 'Teleport.example.com' }, [provider])).toEqual({});
  });

  test.each(['http://teleport.example.com/jwks', 'teleport.example.com/jwks', 'https://', 'https:teleport.example.com'])(
    'refuses the JWKS URL %p',
    (jwksUrl) => {
      expect(problems({ jwksUrl })).toEqual({ jwksUrl: expect.stringContaining('https://') });
    }
  );

  test('refuses a JWKS URL with a user name, a password or a fragment', () => {
    expect(problems({ jwksUrl: 'https://ana:pw@teleport.example.com/jwks' })).toEqual({
      jwksUrl: expect.stringContaining('user name or password'),
    });
    expect(problems({ jwksUrl: 'https://teleport.example.com/jwks#' })).toEqual({
      jwksUrl: expect.stringContaining('#'),
    });
  });

  test.each([
    ['label', 64],
    ['issuer', 500],
    ['audience', 500],
    ['header', 255],
    ['emailClaim', 255],
  ] as const)('limits %s to %d characters', (field, most) => {
    expect(problems({ [field]: 'a'.repeat(most) })).toEqual({});
    expect(problems({ [field]: 'a'.repeat(most + 1) })).toEqual({ [field]: expect.stringContaining(String(most)) });
  });

  test('counts characters as the server does, not UTF-16 units', () => {
    expect(problems({ label: '😀'.repeat(64) })).toEqual({});
  });
});

describe('describeJwtTest', () => {
  const describe_ = (result: Partial<Parameters<typeof describeJwtTest>[0]>) =>
    describeJwtTest({ keys: 2, check: 'ok', ...result }, provider);

  test('a token that passes', () => {
    expect(describe_({ issuer: 'teleport.example.com', audience: ['a', 'b'] })).toEqual({
      ok: true,
      lines: [
        'Found 2 usable keys at the JWKS URL.',
        'The token passes. This test does not check who may sign in, or whether you have an account.',
        'Issuer in the token: teleport.example.com',
        'Audience in the token: a, b',
      ],
    });
    expect(describe_({ keys: 1 }).lines[0]).toBe('Found 1 usable key at the JWKS URL.');
  });

  test('no header asks whether the page was opened through the proxy', () => {
    const { ok, lines } = describe_({ check: 'no_header' });
    expect(ok).toBe(false);
    expect(lines[1]).toBe(
      'This request had no Teleport-Jwt-Assertion header. Did you open this page through the proxy? If you did, check the header name.'
    );
  });

  test('issuer and audience show the expected and the received value', () => {
    expect(describe_({ check: 'issuer', issuer: 'other.example.com', audience: ['x'] }).lines).toEqual([
      'Found 2 usable keys at the JWKS URL.',
      'The token is from another issuer. Expected: teleport.example.com. Received: other.example.com',
      'Audience in the token: x',
    ]);
    expect(describe_({ check: 'issuer' }).lines[1]).toContain('Received: none');
    expect(describe_({ check: 'audience', issuer: 'teleport.example.com', audience: ['x', 'y'] }).lines).toEqual([
      'Found 2 usable keys at the JWKS URL.',
      'The token is for another app. Expected: http://fastgateway.internal.example.com. Received: x, y',
      'Issuer in the token: teleport.example.com',
    ]);
    expect(describe_({ check: 'audience' }).lines[1]).toContain('Received: none');
  });

  test.each([
    ['repeated_header', 'twice'],
    ['malformed', 'not a signed JWT'],
    ['expired', 'expired'],
    ['invalid', 'not valid yet'],
    ['keys_unavailable', 'keys could not be fetched'],
    ['signature', 'No key'],
    ['email_claim', '"username"'],
  ])('%s has its own line', (check, words) => {
    const { ok, lines } = describe_({ check });
    expect(ok).toBe(false);
    expect(lines[1]).toContain(words);
  });

  test('names the default email claim when the field is empty', () => {
    const { lines } = describeJwtTest({ keys: 1, check: 'email_claim' }, { ...provider, emailClaim: '' });
    expect(lines[1]).toContain('"email"');
  });

  test.each([
    ['unreachable', 'connect'],
    ['bad_status', '200'],
    ['bad_format', 'not a key list'],
    ['no_keys', 'no public signing key'],
  ])('the key error %s has its own line', (keysError, words) => {
    const { ok, lines } = describe_({ keys: 0, keysError, check: 'no_header' });
    expect(ok).toBe(false);
    expect(lines[0]).toContain(words);
    expect(lines.join()).not.toContain('usable key');
  });

  test('does not pass while the keys could not be fetched', () => {
    expect(describe_({ keys: 0, keysError: 'unreachable', check: 'ok' }).ok).toBe(false);
  });

  test('names a check or key error that this page does not know', () => {
    const { ok, lines } = describe_({ keys: 0, keysError: 'new_error', check: 'new_check' });
    expect(ok).toBe(false);
    expect(lines[0]).toContain('new_error');
    expect(lines[1]).toContain('new_check');
  });
});

describe('explainProviderError', () => {
  const providers = [provider, { ...provider, label: '' }];

  test('names the provider and the field, counted from 1', () => {
    expect(explainProviderError('providers[0].jwksUrl must be an https URL with a host', providers)).toBe(
      'Provider 1 (Teleport): JWKS URL must be an https URL with a host'
    );
    expect(explainProviderError('providers[1].issuer is already used by providers[0]', providers)).toBe(
      'Provider 2 (JWT 2): Issuer is already used by provider 1 (Teleport)'
    );
  });

  test('names the field of a tested provider', () => {
    expect(explainProviderError('emailClaim can have at most 255 characters', [])).toBe(
      'Email claim can have at most 255 characters'
    );
  });

  test('keeps any other text', () => {
    expect(explainProviderError("can't save the sign-in settings right now, try again", providers)).toBe(
      "can't save the sign-in settings right now, try again"
    );
  });
});

test('providerName is the label, or the default the server gives', () => {
  expect(providerName(provider, 0)).toBe('Teleport');
  expect(providerName({ ...provider, label: ' ' }, 2)).toBe('JWT 3');
});
