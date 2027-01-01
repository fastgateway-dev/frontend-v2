import {
  ALLOWED_ECDH_CURVES,
  buildHeadersSettings,
  buildTLSSettings,
  effectiveMtlsOptional,
  http3MTLSConflict,
  mldsaSwitchControl,
  mldsaSwitchPayload,
  mldsaTLS12NoteShown,
  mtlsOptionalLocked,
  parseCurveList,
  servedManagedCertificateId,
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

describe('mldsaSwitchControl', () => {
  const open = { available: true, note: null };
  const closed = { available: false, note: 'Needs Envoy Gateway 1.10 or later.' };

  it('is editable on an open gate without a custom list', () => {
    expect(mldsaSwitchControl(open, false, undefined)).toBe('editable');
    expect(mldsaSwitchControl(open, false, [])).toBe('editable');
  });

  it('defers to a custom signature algorithm list unless already stored', () => {
    const custom = ['ecdsa_secp256r1_sha256'];
    expect(mldsaSwitchControl(open, false, custom)).toBe('custom-sigalgs');
    expect(mldsaSwitchControl(open, true, custom)).toBe('editable');
  });

  it('lets a stored value be cleared on a closed gate, and nothing else', () => {
    expect(mldsaSwitchControl(closed, true, undefined)).toBe('clear-only');
    expect(mldsaSwitchControl(closed, false, undefined)).toBe('disabled');
  });
});

describe('mldsaSwitchPayload', () => {
  it('is never true while mTLS is off', () => {
    expect(mldsaSwitchPayload(false, true)).toBe(false);
    expect(mldsaSwitchPayload(true, true)).toBe(true);
    expect(mldsaSwitchPayload(true, false)).toBe(false);
  });
});

describe('mldsaTLS12NoteShown', () => {
  it('shows only when the switch is on and the maximum is TLS 1.2', () => {
    expect(mldsaTLS12NoteShown(true, 'TLS1.2')).toBe(true);
    expect(mldsaTLS12NoteShown(true, 'TLS1.3')).toBe(false);
    expect(mldsaTLS12NoteShown(false, 'TLS1.2')).toBe(false);
  });
});

describe('servedManagedCertificateId', () => {
  const fk = '11111111-2222-3333-4444-555555555555';
  const id = '0f8c1d2e-3a4b-4c5d-8e9f-0a1b2c3d4e5f';

  it.each([
    ['the managed certificate FK', fk, `cert-${id}`, fk],
    ['the UUID of a cert-<uuid> secret', undefined, `cert-${id}`, id],
    ['an uppercase UUID', undefined, `cert-${id.toUpperCase()}`, id.toUpperCase()],
    ['nothing for a partial UUID', undefined, 'cert-abc', null],
    ['nothing for another secret', undefined, 'my-tls', null],
    ['nothing for a longer name', undefined, `cert-${id}-old`, null],
    ['nothing for a prefixed name', undefined, `my-cert-${id}`, null],
    ['nothing when both are empty', '', '', null],
  ])('returns %s', (_name, managedId, secretName, expected) => {
    expect(servedManagedCertificateId(managedId, secretName)).toBe(expected);
  });
});
