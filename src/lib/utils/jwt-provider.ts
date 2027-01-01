import type { JwtProvider, JwtTestResult } from '@/types';

/** The server accepts no more. */
export const MAX_JWT_PROVIDERS = 10;

export const PROVIDER_LABELS: Record<keyof JwtProvider, string> = {
  label: 'Label',
  header: 'Header',
  issuer: 'Issuer',
  audience: 'Audience',
  jwksUrl: 'JWKS URL',
  emailClaim: 'Email claim',
};

export const PROVIDER_FIELDS = Object.keys(PROVIDER_LABELS) as (keyof JwtProvider)[];

const MAX_LENGTHS: Record<keyof JwtProvider, number> = {
  label: 64,
  header: 255,
  issuer: 500,
  audience: 500,
  jwksUrl: 500,
  emailClaim: 255,
};

/** The label, or the one the server gives a provider without one. */
export const providerName = (provider: JwtProvider, index: number): string =>
  provider.label.trim() || `JWT ${index + 1}`;

export const sameProvider = (a: JwtProvider, b: JwtProvider): boolean =>
  PROVIDER_FIELDS.every((field) => a[field] === b[field]);

/**
 * Whether both look for the same token and check it in the same way. They must
 * have the same issuer. The server ignores the case of a header name, and reads
 * an empty email claim as "email".
 */
export const sameToken = (a: JwtProvider, b: JwtProvider): boolean =>
  a.header.toLowerCase() === b.header.toLowerCase() &&
  a.audience === b.audience &&
  a.jwksUrl === b.jwksUrl &&
  (a.emailClaim || 'email') === (b.emailClaim || 'email');

function headerProblem(header: string): string | undefined {
  if (!/^[\w!#$%&'*+\-.^`|~]+$/.test(header)) return 'This is not a valid header name.';
  if (/^(authorization|cookie)$/i.test(header)) {
    return "The header can't be Authorization or Cookie. FastGateway uses those itself.";
  }
  return undefined;
}

function jwksUrlProblem(raw: string): string | undefined {
  let url: URL | undefined;
  try {
    url = new URL(raw);
  } catch {
    // Not a URL.
  }
  // URL also reads "https:example.com", which the server refuses.
  if (!url || !/^https:\/\//i.test(raw)) return 'Enter a full address that starts with https://';
  if (url.username || url.password) return 'The address must not have a user name or password.';
  if (raw.includes('#')) return 'The address must not have a # part.';
  return undefined;
}

/**
 * The problems that can be seen before the server is asked. Values are
 * compared without the space around them, as the server does.
 */
export function validateJwtProvider(
  p: JwtProvider,
  others: JwtProvider[]
): Partial<Record<keyof JwtProvider, string>> {
  const problems: Partial<Record<keyof JwtProvider, string>> = {};
  for (const field of PROVIDER_FIELDS) {
    const value = p[field].trim();
    if (!value) {
      if (field !== 'label' && field !== 'emailClaim') problems[field] = `${PROVIDER_LABELS[field]} is required.`;
    } else if (Array.from(value).length > MAX_LENGTHS[field]) {
      problems[field] = `${PROVIDER_LABELS[field]} can have at most ${MAX_LENGTHS[field]} characters.`;
    }
  }
  problems.header ??= headerProblem(p.header.trim());
  problems.jwksUrl ??= jwksUrlProblem(p.jwksUrl.trim());
  const sameIssuer = others.find((other) => other.issuer.trim() === p.issuer.trim());
  if (sameIssuer) {
    problems.issuer ??= `${sameIssuer.label.trim() || 'Another provider'} already has this issuer.`;
  }
  for (const field of PROVIDER_FIELDS) {
    if (!problems[field]) delete problems[field];
  }
  return problems;
}

const KEY_ERRORS: Record<string, string> = {
  unreachable:
    "FastGateway can't connect to the JWKS URL. Check the address, DNS, the firewall and the certificate. The server log says why.",
  bad_status: 'The JWKS URL did not answer with status 200. Check its path.',
  bad_format: 'The answer from the JWKS URL is not a key list. Check that it is the JWKS address, not a login page.',
  no_keys: "The JWKS URL has no public signing key. Check that it holds the proxy's JWT keys.",
};

const checkText = (r: JwtTestResult, p: JwtProvider): string => {
  switch (r.check) {
    case 'ok':
      return 'The token passes. This test does not check who may sign in, or whether you have an account.';
    case 'no_header':
      return `This request had no ${p.header} header. Did you open this page through the proxy? If you did, check the header name.`;
    case 'repeated_header':
      return `The ${p.header} header came twice, or its value has a comma. Only one thing may add it.`;
    case 'malformed':
      return `The ${p.header} header is not a signed JWT, or is signed in a way that is not accepted.`;
    case 'issuer':
      return `The token is from another issuer. Expected: ${p.issuer}. Received: ${r.issuer || 'none'}`;
    case 'audience':
      return `The token is for another app. Expected: ${p.audience}. Received: ${r.audience?.join(', ') || 'none'}`;
    case 'expired':
      return 'The token has expired. Sign in to the proxy again. If that does not help, check the server clocks.';
    case 'invalid':
      return 'The token is not valid yet, or one of its claims has the wrong type. Check the server clocks.';
    case 'keys_unavailable':
      return 'The token was not checked, because the keys could not be fetched.';
    case 'signature':
      return 'No key at the JWKS URL matches the token. Check that the JWKS URL belongs to the same proxy.';
    case 'email_claim':
      return `The claim "${p.emailClaim.trim() || 'email'}" is missing, or is not a plain email address.`;
    default:
      return `The token did not pass the check "${r.check}".`;
  }
};

/** Words for a test result. The server never returns the token itself. */
export function describeJwtTest(r: JwtTestResult, p: JwtProvider): { ok: boolean; lines: string[] } {
  const lines = [
    r.keysError
      ? (KEY_ERRORS[r.keysError] ?? `The keys could not be fetched (${r.keysError}).`)
      : `Found ${r.keys} usable ${r.keys === 1 ? 'key' : 'keys'} at the JWKS URL.`,
    checkText(r, p),
  ];
  if (r.issuer && r.check !== 'issuer') lines.push(`Issuer in the token: ${r.issuer}`);
  if (r.audience?.length && r.check !== 'audience') lines.push(`Audience in the token: ${r.audience.join(', ')}`);
  return { ok: r.check === 'ok' && !r.keysError, lines };
}

/**
 * Rewords a refusal such as `providers[1].issuer is already used by
 * providers[0]`, with the numbers counted from 1, the providers' names and the
 * names of the fields on the page.
 */
export function explainProviderError(message: string, providers: readonly JwtProvider[]): string {
  const numbered = (index: string) => {
    const i = Number(index);
    return `provider ${i + 1}${providers[i] ? ` (${providerName(providers[i], i)})` : ''}`;
  };
  const [, index, field, problem] = /^(?:providers\[(\d+)\]\.)?(\w+) ([^]+)$/.exec(message) ?? [];
  const label = { ...PROVIDER_LABELS, providers: 'Providers' }[field ?? ''];
  if (!label) return message;
  const text = `${label} ${problem.replace(/providers\[(\d+)\]/g, (_, i) => numbered(i))}`;
  return index === undefined ? text : `P${numbered(index).slice(1)}: ${text}`;
}
