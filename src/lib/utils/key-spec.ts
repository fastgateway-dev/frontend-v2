// Key algorithms and sizes for managed certificates and CA issuers, and the ML-DSA copy.

export type KeyAlgorithm = 'RSA' | 'ECDSA' | 'MLDSA';

export const MLDSA_OPTION_LABEL = 'ML-DSA (experimental)';
export const MLDSA_BROWSER_WARNING =
  "Experimental: browsers don't accept ML-DSA certificates yet. Use it only for clients that support ML-DSA, such as Go 1.27 or OpenSSL 3.5+.";
export const MLDSA_CERT_MANAGER_HELP =
  'Needs cert-manager 1.22 or later with the MLDSAPrivateKeys feature gate on.';
export const MLDSA_ISSUER_WARNING =
  'Only projects on Envoy Gateway 1.10 or later can use certificates from this CA.';
export const MLDSA_EXPORT_NOTE = 'ML-DSA keys are exported in the seed-only PKCS#8 form.';
/** Same text as the server's 400. */
export const MLDSA_ACME_HINT = 'ML-DSA certificates need a self-signed CA issuer';
/** Same text as the server's 400. */
export const HTTP3_MLDSA_REFUSAL =
  "HTTP/3 doesn't support ML-DSA server certificates: Envoy's QUIC listener accepts only RSA and ECDSA certificates.";
export const MLDSA_SWITCH_LABEL = 'Accept ML-DSA client certificates (experimental)';
export const MLDSA_SWITCH_HELP =
  "Lets clients authenticate with ML-DSA certificates, in addition to RSA and ECDSA. The CA that signs them must be one of this domain's client CAs. Needs Envoy Gateway 1.10 or later.";
export const MLDSA_SWITCH_CUSTOM_SIGALGS = 'This domain sets its own signature algorithms.';
export const MLDSA_SWITCH_TLS12_NOTE =
  'ML-DSA signatures need TLS 1.3, so this has no effect while the maximum TLS version is 1.2.';

const KEY_SIZES: Record<KeyAlgorithm, number[]> = {
  RSA: [2048, 3072, 4096],
  ECDSA: [256, 384, 521],
  MLDSA: [44, 65, 87],
};

function sizeLabel(alg: KeyAlgorithm, size: number): string {
  if (alg === 'ECDSA') return `P-${size}`;
  if (alg === 'MLDSA') return `ML-DSA-${size}`;
  return String(size);
}

export function keySizeOptions(alg: KeyAlgorithm): { value: string; label: string }[] {
  return KEY_SIZES[alg].map((size) => ({ value: String(size), label: sizeLabel(alg, size) }));
}

export function defaultKeySize(alg: KeyAlgorithm, isCA: boolean): number {
  if (alg === 'RSA') return isCA ? 4096 : 2048;
  return alg === 'ECDSA' ? 256 : 65;
}

export function isMLDSA(alg?: string): boolean {
  return alg === 'MLDSA';
}

export function keySizeFieldLabel(alg: KeyAlgorithm | ''): 'Parameter set' | 'Key Size' {
  return isMLDSA(alg) ? 'Parameter set' : 'Key Size';
}

/** The size to select after an algorithm change; '' when no algorithm is selected. */
export function keySpecOnAlgorithmChange(next: KeyAlgorithm | '', isCA: boolean): string {
  return next ? String(defaultKeySize(next, isCA)) : '';
}

/** Display text for a saved key spec, e.g. 'ECDSA P-256'. Null when there is no algorithm. */
export function keySpecLabel(alg?: string, size?: number): string | null {
  if (!alg) return null;
  if (isMLDSA(alg)) return size ? sizeLabel('MLDSA', size) : 'ML-DSA';
  if (!size) return alg;
  return alg === 'ECDSA' ? `ECDSA ${sizeLabel('ECDSA', size)}` : `${alg} ${size}`;
}
