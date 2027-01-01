import apiClient from './client';
import { signInApi } from './sign-in';
import { ssoApi } from './sso';

jest.mock('./client');

const client = apiClient as jest.Mocked<typeof apiClient>;
const policy = { allowedDomains: [], allowedEmails: [], autoRegister: true, forceSSO: false, hasPasswordOwner: true };
const provider = { label: '', header: 'X-Jwt', issuer: 'i', audience: 'a', jwksUrl: 'https://example.com', emailClaim: '' };
const jwt = { enabled: true, providers: [provider] };
const oidc = { enabled: false, providerName: '', issuerUrl: '', clientId: '', scopes: ['openid'] };

test('each call has its own endpoint', async () => {
  client.get.mockResolvedValueOnce({ data: policy });
  expect(await signInApi.getPolicy()).toEqual(policy);
  expect(client.get).toHaveBeenLastCalledWith('/settings/sign-in/policy');

  client.get.mockResolvedValueOnce({ data: jwt });
  expect(await signInApi.getJwt()).toEqual(jwt);
  expect(client.get).toHaveBeenLastCalledWith('/settings/sign-in/jwt');

  client.put.mockResolvedValueOnce({ data: policy });
  await signInApi.updatePolicy(policy);
  expect(client.put).toHaveBeenLastCalledWith('/settings/sign-in/policy', policy);

  client.put.mockResolvedValueOnce({ data: jwt });
  await signInApi.updateJwt(jwt);
  expect(client.put).toHaveBeenLastCalledWith('/settings/sign-in/jwt', jwt);

  client.post.mockResolvedValueOnce({ data: { keys: 1, check: 'ok' } });
  expect(await signInApi.testJwt(provider)).toEqual({ keys: 1, check: 'ok' });
  expect(client.post).toHaveBeenLastCalledWith('/settings/sign-in/jwt/test', provider);

  client.get.mockResolvedValueOnce({ data: oidc });
  expect(await ssoApi.getConfig()).toEqual(oidc);
});

// An access proxy whose own login has expired answers 200 with its login page.
// Shown as settings, that would be an empty form.
test.each(['<html>Log in</html>', null, {}, { providers: null, allowedDomains: null }])(
  'refuses %p instead of settings',
  async (data) => {
    client.get.mockResolvedValue({ data });
    client.put.mockResolvedValue({ data });
    client.post.mockResolvedValue({ data });
    await expect(signInApi.getPolicy()).rejects.toThrow();
    await expect(signInApi.updatePolicy(policy)).rejects.toThrow();
    await expect(signInApi.getJwt()).rejects.toThrow();
    await expect(signInApi.updateJwt(jwt)).rejects.toThrow();
    await expect(signInApi.testJwt(provider)).rejects.toThrow();
    await expect(ssoApi.getConfig()).rejects.toThrow();
    await expect(ssoApi.updateConfig(oidc)).rejects.toThrow();
  }
);
