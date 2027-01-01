import type { DomainHeadersConfig, TLSSettingsConfig } from '@/types';

/** Retry-After is sent by default, so there is nothing to save unless it is turned off. */
export function buildHeadersSettings(disableRetryAfter: boolean): DomainHeadersConfig | undefined {
  return disableRetryAfter ? { disableRetryAfterHeader: true } : undefined;
}

/** Envoy Gateway requires a client certificate whenever SAN or hash matchers are set. */
export function mtlsOptionalLocked(sanWhitelist: unknown[], hashWhitelist: unknown[]): boolean {
  return sanWhitelist.length > 0 || hashWhitelist.length > 0;
}

/** The stored choice is left alone, so removing the matchers brings it back. */
export function effectiveMtlsOptional(
  optional: boolean,
  sanWhitelist: unknown[],
  hashWhitelist: unknown[]
): boolean {
  return optional && !mtlsOptionalLocked(sanWhitelist, hashWhitelist);
}

/** Curve names the backend accepts, case-sensitive. */
export const ALLOWED_ECDH_CURVES: readonly string[] = [
  'X25519MLKEM768',
  'X25519',
  'P-256',
  'P-384',
  'P-521',
];

function parseCommaList(text: string): string[] {
  return text
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean);
}

/** Duplicates are kept so that the backend can reject them. */
export function parseCurveList(text: string): string[] {
  return parseCommaList(text);
}

export function unknownCurveHint(curves: string[]): string | null {
  const unknown = curves.find((curve) => !ALLOWED_ECDH_CURVES.includes(curve));
  if (unknown === undefined) return null;
  return `Unknown curve "${unknown}". Use one of ${ALLOWED_ECDH_CURVES.join(', ')}.`;
}

/** Signature algorithms have no form field, so the stored ones are sent back unchanged. */
export function buildTLSSettings(input: {
  minVersion: string;
  maxVersion: string;
  ciphersText: string;
  curvesText: string;
  storedSignatureAlgorithms?: string[];
}): TLSSettingsConfig | undefined {
  const ciphers = parseCommaList(input.ciphersText);
  const curves = parseCurveList(input.curvesText);

  const tls: TLSSettingsConfig = {};
  if (input.minVersion) tls.minVersion = input.minVersion;
  if (input.maxVersion) tls.maxVersion = input.maxVersion;
  if (ciphers.length > 0) tls.ciphers = ciphers;
  if (curves.length > 0) tls.ecdhCurves = curves;
  if (input.storedSignatureAlgorithms?.length) {
    tls.signatureAlgorithms = input.storedSignatureAlgorithms;
  }
  return Object.keys(tls).length > 0 ? tls : undefined;
}

/** Envoy Gateway leaves HTTP/3 off while mutual TLS is on. */
export function http3MTLSConflict(http3Enabled: boolean, mtlsEnabled: boolean): boolean {
  return http3Enabled && mtlsEnabled;
}
