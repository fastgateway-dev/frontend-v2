import type { InternalAxiosRequestConfig } from 'axios';
import axios, { AxiosError } from 'axios';
import { loadPage } from '@/lib/utils/load-page';
import { authApi } from './auth';
import apiClient, { clearTokens, endSession, getAccessToken, setAccessToken } from './client';

jest.mock('@/lib/utils/load-page', () => ({ loadPage: jest.fn() }));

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

it.each([[{}], ['<html></html>'], ['']])('login rejects when the answer holds no token (%j)', async (data) => {
  clearTokens();
  answer(200, data);

  await expect(authApi.login({ username: 'ana', password: 'example-password' })).rejects.toBeInstanceOf(Error);

  expect(getAccessToken()).toBeNull();
});

// What the sign-in check sends must end when the check gives up.
it.each(['getCurrentUser', 'getSignInConfig'] as const)('%s can be aborted', async (name) => {
  apiClient.defaults.adapter = (config) =>
    new Promise((_resolve, reject) =>
      (config.signal as AbortSignal).addEventListener('abort', () => reject(new AxiosError('canceled')))
    );
  const limit = new AbortController();
  const answered = expect(authApi[name](limit.signal)).rejects.toBeInstanceOf(Error);
  await new Promise((resolve) => setTimeout(resolve));

  limit.abort();

  await answered;
});

it('getSignInConfig gives what the backend answers', async () => {
  const config = { enabled: true, providerName: 'Example', proxyJwtEnabled: true };
  answer(200, config);

  await expect(authApi.getSignInConfig()).resolves.toEqual(config);
});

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

  describe('refused with a 401 after which there is no session', () => {
    const ACCOUNT_CHANGED = 'your account changed while the password was being changed; sign in again';
    const refused = { response: { status: 401 } };
    let post: jest.SpyInstance;
    beforeEach(() => {
      (loadPage as jest.Mock).mockClear();
      post = jest.spyOn(axios, 'post').mockRejectedValue(
        new AxiosError('fail', '401', undefined, null, { status: 401, data: {} } as never)
      );
    });
    afterEach(() => post.mockRestore());

    it.each([
      [ACCOUNT_CHANGED, 'account'],
      ['the proxy no longer confirms this sign-in', 'session'],
      ['Invalid token', 'session'],
      [undefined, 'session'],
    ])('leaves for the login page with a fixed code for the reason (%s: %s)', async (error, code) => {
      answer(401, { error });

      await expect(authApi.changePassword(input)).rejects.toMatchObject(refused);

      expect((loadPage as jest.Mock).mock.calls).toEqual([[`/login?passwordRefused=${code}`]]);
    });

    it('leaves the navigation to a sign-out that is running', async () => {
      post.mockImplementation((url: string) =>
        url.endsWith('/logout')
          ? new Promise((resolve) => setTimeout(() => resolve({ status: 204 }), 50))
          : Promise.reject(new AxiosError('fail', '401', undefined, null, { status: 401, data: {} } as never))
      );
      answer(401, { error: ACCOUNT_CHANGED });
      const ended = endSession();

      await expect(authApi.changePassword(input)).rejects.toMatchObject(refused);

      await expect(ended).resolves.toBe('ended');
      expect(loadPage).not.toHaveBeenCalled();
    });
  });

  describe('answered after the session changed', () => {
    const newer = tokenOf('b', 1);

    // Starts a password change whose answer comes when the test says so.
    async function changing() {
      let respond!: (status: number, data: unknown) => void;
      apiClient.defaults.adapter = (config: InternalAxiosRequestConfig) =>
        new Promise((resolve) => {
          respond = (status, data) => resolve({ data, status, statusText: '', headers: {}, config });
        });
      const changed = authApi.changePassword(input);
      await new Promise((resolve) => setTimeout(resolve));
      return { changed, respond };
    }

    it.each([
      [200, { accessToken: after }],
      [204, ''],
    ])('leaves a newer session alone on %i', async (status, data) => {
      const { changed, respond } = await changing();
      setAccessToken(newer);
      respond(status, data);

      await expect(changed).resolves.toEqual({ signedOut: false });
      expect(getAccessToken()).toBe(newer);
    });

    it.each([
      [200, { accessToken: after }],
      [204, ''],
    ])('puts no token back after a sign-out on %i', async (status, data) => {
      const { changed, respond } = await changing();
      clearTokens();
      respond(status, data);

      await expect(changed).resolves.toEqual({ signedOut: true });
      expect(getAccessToken()).toBeNull();
    });
  });
});
