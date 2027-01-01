import { signInApi, ssoApi } from '@/lib/api';
import type { SignInPolicy } from '@/types';
import { forceSsoImpact, forceSsoQuestion, readSignInState, type SignInState } from './force-sso';

jest.mock('@/lib/api', () => ({
  ssoApi: { getConfig: jest.fn() },
  signInApi: { getPolicy: jest.fn(), getJwt: jest.fn() },
}));

const policy = (forceSSO: boolean, allowedDomains: string[] = []): SignInPolicy => ({
  allowedDomains,
  allowedEmails: [],
  autoRegister: true,
  forceSSO,
});
const state = (over: Partial<SignInState>): SignInState => ({
  policy: policy(true),
  oidcEnabled: false,
  jwtEnabled: false,
  ...over,
});

// The rule is mustEndForcedSessions in the backend: Force SSO becomes active,
// or its domains change while it is.
describe('forceSsoImpact', () => {
  test.each<[string, SignInState, Partial<SignInState>, string]>([
    ['Force SSO on, with OIDC on', state({ policy: policy(false), oidcEnabled: true }), { policy: policy(true) }, 'ends'],
    ['Force SSO on, with JWT on', state({ policy: policy(false), jwtEnabled: true }), { policy: policy(true) }, 'ends'],
    ['Force SSO on, with neither on', state({ policy: policy(false) }), { policy: policy(true) }, 'none'],
    ['Force SSO off', state({ oidcEnabled: true }), { policy: policy(false, ['example.com']) }, 'none'],
    ['OIDC on, with Force SSO on', state({}), { oidcEnabled: true }, 'ends'],
    ['JWT on, with Force SSO on', state({}), { jwtEnabled: true }, 'ends'],
    ['JWT on, when OIDC already made Force SSO active', state({ oidcEnabled: true }), { jwtEnabled: true }, 'none'],
    ['JWT on, with Force SSO off', state({ policy: policy(false) }), { jwtEnabled: true }, 'none'],
    ['another domain', state({ oidcEnabled: true }), { policy: policy(true, ['example.com']) }, 'ends'],
    ['another domain while Force SSO does nothing', state({}), { policy: policy(true, ['example.com']) }, 'none'],
    [
      'the same domains in another order and case',
      state({ oidcEnabled: true, policy: policy(true, ['example.com', 'example.org']) }),
      { policy: policy(true, ['Example.ORG', 'example.com', 'EXAMPLE.com']) },
      'none',
    ],
    ['only OIDC settings', state({ oidcEnabled: true }), { oidcEnabled: true }, 'none'],
    ['the policy is unknown', state({ policy: undefined }), { jwtEnabled: true }, 'may_end'],
    ['the other methods are unknown', { policy: policy(false) }, { policy: policy(true) }, 'may_end'],
    ['OIDC is unknown while JWT turns on', { policy: policy(true), jwtEnabled: false }, { jwtEnabled: true }, 'may_end'],
    ['OIDC stays on while the policy is unknown', { oidcEnabled: true, jwtEnabled: false }, { oidcEnabled: true }, 'none'],
    ['one method is known to be on', { policy: policy(false), jwtEnabled: true }, { policy: policy(true) }, 'ends'],
  ])('%s', (_, before, change, impact) => {
    expect(forceSsoImpact(before, change)).toBe(impact);
  });
});

test('the question names the people it covers', () => {
  expect(forceSsoQuestion('ends', ['example.com', 'example.org'])).toContain(
    'Everyone with an email at example.com or example.org will be signed out now'
  );
  expect(forceSsoQuestion('ends', [])).toContain('Everyone except owners will be signed out now');
  expect(forceSsoQuestion('ends', ['example.com'])).toContain('Owners are not affected');
  expect(forceSsoQuestion('may_end', [])).toContain('could not be read');
});

test('readSignInState leaves out what could not be read', async () => {
  (signInApi.getPolicy as jest.Mock).mockResolvedValue({ ...policy(true), hasPasswordOwner: true });
  (signInApi.getJwt as jest.Mock).mockRejectedValue(new Error('500'));
  (ssoApi.getConfig as jest.Mock).mockResolvedValue({ enabled: true });
  expect(await readSignInState()).toEqual({
    policy: expect.objectContaining({ forceSSO: true }),
    oidcEnabled: true,
    jwtEnabled: undefined,
  });
});
