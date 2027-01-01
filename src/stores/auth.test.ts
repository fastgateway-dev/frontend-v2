import { useAuthStore } from './auth';
import { authApi, getAccessToken, refreshSession } from '@/lib/api';

jest.mock('@/lib/api', () => ({
  authApi: { getCurrentUser: jest.fn() },
  getAccessToken: jest.fn(),
  clearTokens: jest.fn(),
  refreshSession: jest.fn(),
}));

const user = { id: 'u1', username: 'ana', email: 'ana@example.com' };

beforeEach(() => {
  jest.resetAllMocks();
  useAuthStore.setState({ user: null, isLoading: true, isAuthenticated: false });
  (authApi.getCurrentUser as jest.Mock).mockResolvedValue(user);
});

it('checkAuth signs in with a refreshed session', async () => {
  (refreshSession as jest.Mock).mockResolvedValue({ status: 'ok', accessToken: 'fresh' });

  await useAuthStore.getState().checkAuth();

  expect(useAuthStore.getState()).toMatchObject({ user, isLoading: false, isAuthenticated: true });
});

it('checkAuth does not refresh when it holds an access token', async () => {
  (getAccessToken as jest.Mock).mockReturnValue('held');

  await useAuthStore.getState().checkAuth();

  expect(refreshSession).not.toHaveBeenCalled();
  expect(useAuthStore.getState().isAuthenticated).toBe(true);
});

it.each(['signed_out', 'unavailable'])('checkAuth is unauthenticated when the session is %s', async (status) => {
  (refreshSession as jest.Mock).mockResolvedValue({ status });

  await useAuthStore.getState().checkAuth();

  expect(authApi.getCurrentUser).not.toHaveBeenCalled();
  expect(useAuthStore.getState()).toMatchObject({ user: null, isLoading: false, isAuthenticated: false });
});
