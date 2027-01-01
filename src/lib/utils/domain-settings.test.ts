import {
  ALLOWED_ECDH_CURVES,
  buildHeadersSettings,
  buildTLSSettings,
  effectiveMtlsOptional,
  http3MTLSConflict,
  mtlsOptionalLocked,
  parseCurveList,
  unknownCurveHint,
} from './domain-settings';

describe('buildHeadersSettings', () => {
  it('sends nothing when Retry-After is left on', () => {
    expect(buildHeadersSettings(false)).toBeUndefined();
  });

  it('sends the disable flag', () => {
    expect(buildHeadersSettings(true)).toEqual({ disableRetryAfterHeader: true });
  });
});

describe('mtlsOptionalLocked', () => {
  it('is unlocked without matchers', () => {
    expect(mtlsOptionalLocked([], [])).toBe(false);
  });

  it('is locked by a SAN matcher', () => {
    expect(mtlsOptionalLocked([{ type: 'DNS', value: 'a' }], [])).toBe(true);
  });

  it('is locked by a hash matcher', () => {
    expect(mtlsOptionalLocked([], ['ab'])).toBe(true);
  });
});

describe('effectiveMtlsOptional', () => {
  it('keeps the chosen Optional mode without matchers', () => {
    expect(effectiveMtlsOptional(true, [], [])).toBe(true);
  });

  it('forces Required when a matcher is set', () => {
    expect(effectiveMtlsOptional(true, [], ['ab'])).toBe(false);
  });

  it('keeps the chosen Required mode', () => {
    expect(effectiveMtlsOptional(false, [], [])).toBe(false);
  });
});

describe('ALLOWED_ECDH_CURVES', () => {
  it('lists the accepted names in order', () => {
    expect(ALLOWED_ECDH_CURVES).toEqual(['X25519MLKEM768', 'X25519', 'P-256', 'P-384', 'P-521']);
  });
});

describe('parseCurveList', () => {
  it('splits on commas and keeps the order', () => {
    expect(parseCurveList('X25519MLKEM768, X25519, P-256')).toEqual([
      'X25519MLKEM768',
      'X25519',
      'P-256',
    ]);
  });

  it('trims entries and drops empty ones', () => {
    expect(parseCurveList(' X25519 , , P-256 ')).toEqual(['X25519', 'P-256']);
  });

  it('keeps duplicates for the backend to reject', () => {
    expect(parseCurveList('X25519,X25519')).toEqual(['X25519', 'X25519']);
  });

  it('returns nothing for empty text', () => {
    expect(parseCurveList('')).toEqual([]);
  });
});

describe('unknownCurveHint', () => {
  it('names the first unknown entry, case-sensitively', () => {
    expect(unknownCurveHint(['X25519', 'x25519', 'foo'])).toBe(
      'Unknown curve "x25519". Use one of X25519MLKEM768, X25519, P-256, P-384, P-521.'
    );
  });

  it('is null when every entry is known', () => {
    expect(unknownCurveHint(['P-384'])).toBeNull();
  });
});

describe('buildTLSSettings', () => {
  const empty = { minVersion: '', maxVersion: '', ciphersText: '', curvesText: '' };

  it('sends nothing when every part is empty', () => {
    expect(buildTLSSettings(empty)).toBeUndefined();
    expect(buildTLSSettings({ ...empty, storedSignatureAlgorithms: [] })).toBeUndefined();
  });

  it('sends curves on their own', () => {
    expect(buildTLSSettings({ ...empty, curvesText: 'X25519MLKEM768, X25519, P-256' })).toStrictEqual({
      ecdhCurves: ['X25519MLKEM768', 'X25519', 'P-256'],
    });
  });

  it('keeps stored signature algorithms on their own', () => {
    expect(
      buildTLSSettings({ ...empty, storedSignatureAlgorithms: ['ecdsa_secp256r1_sha256'] })
    ).toStrictEqual({ signatureAlgorithms: ['ecdsa_secp256r1_sha256'] });
  });

  it('sends every part in order', () => {
    const tls = buildTLSSettings({
      minVersion: 'TLS1.2',
      maxVersion: 'TLS1.3',
      ciphersText: 'A, B',
      curvesText: 'X25519',
      storedSignatureAlgorithms: ['ecdsa_secp256r1_sha256'],
    });
    expect(Object.keys(tls!)).toEqual([
      'minVersion',
      'maxVersion',
      'ciphers',
      'ecdhCurves',
      'signatureAlgorithms',
    ]);
    expect(tls!.ciphers).toEqual(['A', 'B']);
  });

  it('omits ciphers when the text is empty', () => {
    expect(buildTLSSettings({ ...empty, minVersion: 'TLS1.2' })).toStrictEqual({
      minVersion: 'TLS1.2',
    });
  });
});

describe('http3MTLSConflict', () => {
  it.each([
    [true, true, true],
    [true, false, false],
    [false, true, false],
    [false, false, false],
  ])('http3 %s, mtls %s -> %s', (http3, mtls, expected) => {
    expect(http3MTLSConflict(http3, mtls)).toBe(expected);
  });
});
