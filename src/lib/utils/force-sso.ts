import { signInApi, ssoApi } from '@/lib/api';
import type { SignInPolicy } from '@/types';

/** The stored settings that decide what Force SSO does. Undefined: not known. */
export interface SignInState {
  policy?: SignInPolicy;
  oidcEnabled?: boolean;
  jwtEnabled?: boolean;
}

/**
 * Reads what is stored now. Another owner may have changed it since the page
 * was loaded, and the three sections are saved separately.
 */
export async function readSignInState(): Promise<SignInState> {
  const [policy, oidc, jwt] = await Promise.all([
    signInApi.getPolicy().catch(() => undefined),
    ssoApi.getConfig().catch(() => undefined),
    signInApi.getJwt().catch(() => undefined),
  ]);
  return { policy, oidcEnabled: oidc?.enabled, jwtEnabled: jwt?.enabled };
}

/** Whether Force SSO has an effect. Undefined: that depends on something unknown. */
function isActive({ policy, oidcEnabled, jwtEnabled }: SignInState): boolean | undefined {
  if (policy?.forceSSO === false || (oidcEnabled === false && jwtEnabled === false)) return false;
  return policy && (oidcEnabled || jwtEnabled) ? true : undefined;
}

/** For comparing domains and emails: the server ignores the case of ASCII letters only. */
export const lowerAscii = (text: string) => text.replace(/[A-Z]/g, (c) => c.toLowerCase());

const domainSet = (policy?: SignInPolicy) =>
  Array.from(new Set(policy?.allowedDomains.map(lowerAscii)))
    .sort()
    .join('\n');

/**
 * Whether a save ends the sessions of the people Force SSO covers. The server
 * does that when Force SSO starts to have an effect, or when the allowed
 * domains change while it has one.
 */
export function forceSsoImpact(before: SignInState, change: Partial<SignInState>): 'none' | 'ends' | 'may_end' {
  const after = { ...before, ...change };
  const was = isActive(before);
  const is = isActive(after);
  const sameDomains = domainSet(before.policy) === domainSet(after.policy);
  const changesNothing =
    sameDomains &&
    before.policy?.forceSSO === after.policy?.forceSSO &&
    before.oidcEnabled === after.oidcEnabled &&
    before.jwtEnabled === after.jwtEnabled;
  if (is === false || changesNothing || (was === true && sameDomains)) return 'none';
  return is === true && was !== undefined ? 'ends' : 'may_end';
}

/** The question to ask before such a save. `domains` are the allowed ones after it. */
export function forceSsoQuestion(impact: 'ends' | 'may_end', domains: readonly string[] | undefined): string {
  const people = !domains
    ? 'Everyone whom Force SSO covers'
    : domains.length === 0
      ? 'Everyone except owners'
      : `Everyone with an email at ${domains.join(' or ')}`;
  const effect = `${people} will be signed out now and can no longer sign in with a password. Owners are not affected.`;
  return impact === 'ends'
    ? `This save changes whom Force SSO applies to. ${effect}\n\nSave anyway?`
    : `Some settings could not be read, so this save may make Force SSO apply. In that case: ${effect}\n\nSave anyway?`;
}

/** Asks for confirmation when saving `change` signs people out. False: don't save. */
export async function confirmForceSso(change: Partial<SignInState>): Promise<boolean> {
  const before = await readSignInState();
  const impact = forceSsoImpact(before, change);
  const policy = change.policy ?? before.policy;
  return impact === 'none' || window.confirm(forceSsoQuestion(impact, policy?.allowedDomains));
}
