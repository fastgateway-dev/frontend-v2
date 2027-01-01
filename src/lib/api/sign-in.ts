import apiClient from './client';
import { expectShape } from './expect-shape';
import type { JwtProvider, JwtSettings, JwtTestResult, SignInPolicy, SignInPolicyView } from '@/types';

const toPolicy = (data: unknown) =>
  expectShape<SignInPolicyView>(
    data,
    (p) =>
      Array.isArray(p.allowedDomains) &&
      Array.isArray(p.allowedEmails) &&
      typeof p.autoRegister === 'boolean' &&
      typeof p.forceSSO === 'boolean' &&
      typeof p.hasPasswordOwner === 'boolean'
  );

const toJwt = (data: unknown) =>
  expectShape<JwtSettings>(data, (s) => typeof s.enabled === 'boolean' && Array.isArray(s.providers));

/** The sign-in policy and the JWT providers. Owners only. OIDC is in ssoApi. */
export const signInApi = {
  getPolicy: async (): Promise<SignInPolicyView> => {
    const response = await apiClient.get('/settings/sign-in/policy');
    return toPolicy(response.data);
  },

  updatePolicy: async (policy: SignInPolicy): Promise<SignInPolicyView> => {
    const response = await apiClient.put('/settings/sign-in/policy', policy);
    return toPolicy(response.data);
  },

  getJwt: async (): Promise<JwtSettings> => {
    const response = await apiClient.get('/settings/sign-in/jwt');
    return toJwt(response.data);
  },

  /** Replaces the whole provider list. */
  updateJwt: async (settings: JwtSettings): Promise<JwtSettings> => {
    const response = await apiClient.put('/settings/sign-in/jwt', settings);
    return toJwt(response.data);
  },

  /** Checks the JWT on this very request against a provider, saved or not. Saves nothing. */
  testJwt: async (provider: JwtProvider): Promise<JwtTestResult> => {
    const response = await apiClient.post('/settings/sign-in/jwt/test', provider);
    return expectShape<JwtTestResult>(
      response.data,
      (r) => typeof r.keys === 'number' && typeof r.check === 'string'
    );
  },
};
