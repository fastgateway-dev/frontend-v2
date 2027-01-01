import {
  HTTP3_MLDSA_REFUSAL,
  MLDSA_ACME_HINT,
  MLDSA_BROWSER_WARNING,
  MLDSA_CERT_MANAGER_HELP,
  MLDSA_EXPORT_NOTE,
  MLDSA_ISSUER_WARNING,
  MLDSA_OPTION_LABEL,
  MLDSA_SWITCH_CUSTOM_SIGALGS,
  MLDSA_SWITCH_HELP,
  MLDSA_SWITCH_LABEL,
  MLDSA_SWITCH_TLS12_NOTE,
  defaultKeySize,
  isMLDSA,
  keySizeFieldLabel,
  keySizeOptions,
  keySpecLabel,
  keySpecOnAlgorithmChange,
} from './key-spec';

test.each([
  ['MLDSA', ['44', '65', '87'], ['ML-DSA-44', 'ML-DSA-65', 'ML-DSA-87']],
  ['RSA', ['2048', '3072', '4096'], ['2048', '3072', '4096']],
  ['ECDSA', ['256', '384', '521'], ['P-256', 'P-384', 'P-521']],
] as const)('keySizeOptions(%s)', (alg, values, labels) => {
  const options = keySizeOptions(alg);
  expect(options.map((o) => o.value)).toEqual(values);
  expect(options.map((o) => o.label)).toEqual(labels);
});

test.each([
  ['RSA', false, 2048],
  ['RSA', true, 4096],
  ['ECDSA', false, 256],
  ['ECDSA', true, 256],
  ['MLDSA', true, 65],
  ['MLDSA', false, 65],
] as const)('defaultKeySize(%s, isCA=%s) = %s', (alg, isCA, want) => {
  expect(defaultKeySize(alg, isCA)).toBe(want);
});

test('keySpecOnAlgorithmChange selects the default size as a string', () => {
  expect(keySpecOnAlgorithmChange('MLDSA', false)).toBe('65');
  expect(keySpecOnAlgorithmChange('RSA', true)).toBe('4096');
  expect(keySpecOnAlgorithmChange('', false)).toBe('');
});

test.each([
  ['MLDSA', 65, 'ML-DSA-65'],
  ['RSA', 3072, 'RSA 3072'],
  ['ECDSA', 521, 'ECDSA P-521'],
  ['Ed25519', undefined, 'Ed25519'],
  ['MLDSA', undefined, 'ML-DSA'],
  [undefined, undefined, null],
  ['', 0, null],
])('keySpecLabel(%s, %s) = %s', (alg, size, want) => {
  expect(keySpecLabel(alg, size)).toBe(want);
});

test('the size field is a parameter set only for ML-DSA', () => {
  expect(keySizeFieldLabel('MLDSA')).toBe('Parameter set');
  expect(keySizeFieldLabel('RSA')).toBe('Key Size');
  expect(keySizeFieldLabel('')).toBe('Key Size');
});

test('isMLDSA', () => {
  expect(isMLDSA('MLDSA')).toBe(true);
  expect(isMLDSA('RSA')).toBe(false);
  expect(isMLDSA()).toBe(false);
});

test('the copy is exact', () => {
  expect(MLDSA_OPTION_LABEL).toBe('ML-DSA (experimental)');
  expect(MLDSA_BROWSER_WARNING).toBe(
    "Experimental: browsers don't accept ML-DSA certificates yet. Use it only for clients that support ML-DSA, such as Go 1.27 or OpenSSL 3.5+."
  );
  expect(MLDSA_CERT_MANAGER_HELP).toBe(
    'Needs cert-manager 1.22 or later with the MLDSAPrivateKeys feature gate on.'
  );
  expect(MLDSA_ISSUER_WARNING).toBe(
    'Only projects on Envoy Gateway 1.10 or later can use certificates from this CA.'
  );
  expect(MLDSA_EXPORT_NOTE).toBe('ML-DSA keys are exported in the seed-only PKCS#8 form.');
  expect(MLDSA_ACME_HINT).toBe('ML-DSA certificates need a self-signed CA issuer');
  expect(HTTP3_MLDSA_REFUSAL).toBe(
    "HTTP/3 doesn't support ML-DSA server certificates: Envoy's QUIC listener accepts only RSA and ECDSA certificates."
  );
  expect(MLDSA_SWITCH_LABEL).toBe('Accept ML-DSA client certificates (experimental)');
  expect(MLDSA_SWITCH_HELP).toBe(
    "Lets clients authenticate with ML-DSA certificates, in addition to RSA and ECDSA. The CA that signs them must be one of this domain's client CAs. Needs Envoy Gateway 1.10 or later."
  );
  expect(MLDSA_SWITCH_CUSTOM_SIGALGS).toBe('This domain sets its own signature algorithms.');
  expect(MLDSA_SWITCH_TLS12_NOTE).toBe(
    'ML-DSA signatures need TLS 1.3, so this has no effect while the maximum TLS version is 1.2.'
  );
});
