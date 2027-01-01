import apiClient from './client';
import { expectShape } from './expect-shape';
import type { SSOConfig, SSOConfigInput } from '@/types';

const toConfig = (data: unknown) =>
  expectShape<SSOConfig>(
    data,
    (c) =>
      typeof c.enabled === 'boolean' &&
      typeof c.providerName === 'string' &&
      typeof c.issuerUrl === 'string' &&
      typeof c.clientId === 'string' &&
      Array.isArray(c.scopes)
  );

export const ssoApi = {
  // Admin - get the OIDC settings (owner only)
  getConfig: async (): Promise<SSOConfig> => {
    const response = await apiClient.get('/settings/sso');
    return toConfig(response.data);
  },

  // Admin - save the OIDC settings (owner only). The policy is in signInApi.
  updateConfig: async (input: SSOConfigInput): Promise<SSOConfig> => {
    const response = await apiClient.put('/settings/sso', input);
    return toConfig(response.data);
  },

  // Get authorize URL (for SSO login redirect)
  getAuthorizeUrl: (): string => {
    return '/api/v1/auth/sso/authorize';
  },
};
