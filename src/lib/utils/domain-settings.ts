import type { DomainHeadersConfig } from '@/types';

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
