import type { InternalAxiosRequestConfig } from 'axios';
import { AxiosError } from 'axios';
import { authApi } from './auth';
import apiClient, { clearTokens, getAccessToken, setAccessToken } from './client';

const tokenOf = (userId: string, n: number) =>
  ['header', Buffer.from(JSON.stringify({ userId, n })).toString('base64url'), 'signature'].join('.');
const before = tokenOf('a', 1);
const after = tokenOf('a', 2);

const input = { currentPassword: 'Old-pass1', newPassword: 'New-pass1' };

function answer(status: number, data: unknown) {
  apiClient.defaults.adapter = (config: InternalAxiosRequestConfig) => {
    const response = { data, status, statusText: '', headers: {}, config };
    return status < 300
      ? Promise.resolve(response)
      : Promise.reject(new AxiosError('fail', String(status), config, null, response));
  };
}

describe('authApi.changePassword', () => {
  beforeEach(() => setAccessToken(before));
  afterEach(() => clearTokens());

  it('keeps the new access token on 200', async () => {
    answer(200, { accessToken: after });

    await expect(authApi.changePassword(input)).resolves.toEqual({ signedOut: false });

    expect(getAccessToken()).toBe(after);
  });

  it('drops the access token on 204 and says the session ended', async () => {
    answer(204, '');

    await expect(authApi.changePassword(input)).resolves.toEqual({ signedOut: true });

    expect(getAccessToken()).toBeNull();
  });

  it.each([500, 503])('rejects on %i and keeps the session', async (status) => {
    answer(status, { error: 'try again' });

    await expect(authApi.changePassword(input)).rejects.toMatchObject({
      response: { status, data: { error: 'try again' } },
    });

    expect(getAccessToken()).toBe(before);
  });
});
