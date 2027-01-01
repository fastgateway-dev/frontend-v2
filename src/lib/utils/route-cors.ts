import type { CORSConfig } from '@/types';

// CORS payload for the route create and edit pages.

export interface CORSFormState {
  enabled: boolean;
  allowOrigins: string[];
  allowOriginRegexes: string[];
  allowMethods: string[];
  allowHeaders: string[];
  exposeHeaders: string[];
  maxAge: string;
  allowCredentials: boolean;
}

export function buildCORS(f: CORSFormState): CORSConfig | undefined {
  if (!f.enabled) return undefined;
  const cors: CORSConfig = {};
  if (f.allowOrigins.length > 0) cors.allowOrigins = f.allowOrigins;
  if (f.allowMethods.length > 0) cors.allowMethods = f.allowMethods;
  if (f.allowHeaders.length > 0) cors.allowHeaders = f.allowHeaders;
  if (f.exposeHeaders.length > 0) cors.exposeHeaders = f.exposeHeaders;
  if (f.maxAge) cors.maxAge = parseInt(f.maxAge, 10);
  if (f.allowCredentials) cors.allowCredentials = true;
  if (f.allowOriginRegexes.length > 0) cors.allowOriginRegexes = f.allowOriginRegexes;
  return Object.keys(cors).length > 0 ? cors : undefined;
}

/** One entry per line. Commas belong to the entry, as in the regex `a{1,3}`. */
export function parseLines(text: string): string[] {
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '');
}

// `\C` after an even number of backslashes, so that `\\C` (a literal backslash, then C) passes.
const RE2_ANY_BYTE = /(^|[^\\])(\\\\)*\\C/;

/**
 * Catches obvious mistakes only; the server validates the RE2 syntax. Entries are not compiled
 * with RegExp because RE2 syntax such as `(?i)` is invalid in JavaScript.
 */
export function validateOriginRegexes(list: string[]): string | null {
  for (const regex of list) {
    if (regex.length < 1 || regex.length > 1024) return 'Each regex must be 1 to 1024 characters';
    if (RE2_ANY_BYTE.test(regex)) return '\\C is not supported in origin regexes';
    if (regex === '*') return 'Use an exact origin or "*" in Allowed Origins instead of a bare "*" regex';
  }
  return null;
}
