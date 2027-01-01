import { StrictMode } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { AuthGuard } from './auth-guard';
import HomePage from '@/app/page';
import { useAuthStore } from '@/stores/auth';
import { authApi, clearTokens, endSession, exchangeProxyJwt, refreshSession, ssoApi } from '@/lib/api';
import { loadPage } from '@/lib/utils/load-page';

const router = { push: jest.fn(), replace: jest.fn() };
jest.mock('next/navigation', () => ({ useRouter: () => router }));
jest.mock('@/lib/api', () => ({
  ...jest.requireActual('@/lib/api/client'),
  refreshSession: jest.fn(),
  exchangeProxyJwt: jest.fn(),
  ssoApi: { getPublicConfig: jest.fn() },
  endSession: jest.fn(),
  authApi: { getCurrentUser: jest.fn() },
  permissionsApi: {},
}));
jest.mock('@/lib/utils/load-page', () => ({ loadPage: jest.fn() }));

const refresh = refreshSession as jest.Mock;
const exchange = exchangeProxyJwt as jest.Mock;
const CANT_CHECK = "Can't check your sign-in";
const ok = { status: 'ok', accessToken: 'token' };

const initial = useAuthStore.getInitialState();
beforeEach(() => {
  jest.resetAllMocks();
  clearTokens();
  window.localStorage.clear();
  window.history.replaceState(null, '', '/projects/p1/domains?tab=all');
  useAuthStore.setState(initial, true);
  (ssoApi.getPublicConfig as jest.Mock).mockResolvedValue({ enabled: false, proxyJwtEnabled: true });
  (authApi.getCurrentUser as jest.Mock).mockResolvedValue({ id: 'ana', username: 'ana' });
});

const open = (ui = <AuthGuard>the page</AuthGuard>) =>
  act(async () => {
    render(<StrictMode>{ui}</StrictMode>);
  });
const click = (name: string) =>
  act(async () => {
    fireEvent.click(screen.getByRole('button', { name }));
  });

it('shows the page after one exchange, and never navigates', async () => {
  refresh.mockResolvedValue({ status: 'signed_out' });
  exchange.mockResolvedValue(ok);

  await open(
    <>
      <AuthGuard>one page</AuthGuard>
      <AuthGuard>another page</AuthGuard>
    </>
  );

  expect(screen.getByText(/one page/)).toBeInTheDocument();
  expect(exchange).toHaveBeenCalledTimes(1);
  expect(router.push).not.toHaveBeenCalled();
  expect(router.replace).not.toHaveBeenCalled();
});

it('sends a signed-out person to the login page, with the page they asked for', async () => {
  refresh.mockResolvedValue({ status: 'signed_out' });
  exchange.mockResolvedValue({ status: 'signed_out' });

  await open();

  expect(screen.queryByText('the page')).toBeNull();
  expect(router.replace).toHaveBeenCalledWith('/login?next=%2Fprojects%2Fp1%2Fdomains%3Ftab%3Dall');
});

it('does not navigate on an earlier result while it checks again', async () => {
  useAuthStore.setState({ isLoading: false });
  refresh.mockResolvedValue(ok);

  await open();

  expect(screen.getByText('the page')).toBeInTheDocument();
  expect(router.replace).not.toHaveBeenCalled();
});

it('hides the page and does not navigate by itself while a sign-out leaves it', async () => {
  refresh.mockResolvedValue(ok);
  (endSession as jest.Mock).mockResolvedValue('ended');
  await open();

  await act(() => useAuthStore.getState().logout());

  expect(screen.queryByText('the page')).toBeNull();
  expect(loadPage).toHaveBeenCalledWith('/login');
  expect(router.replace).not.toHaveBeenCalled();
});

describe.each([
  ['AuthGuard', <AuthGuard key="guard">the page</AuthGuard>],
  ['the start page', <HomePage key="home" />],
])('%s when the session cannot be checked', (_label, ui) => {
  beforeEach(() => refresh.mockResolvedValue({ status: 'unavailable' }));

  it('says so and stays', async () => {
    await open(ui);

    expect(screen.getByRole('heading', { name: CANT_CHECK })).toHaveFocus();
    expect(screen.getByRole('link', { name: 'Sign in another way' }).getAttribute('href')).toMatch(/^\/login(\?|$)/);
    expect(screen.queryByText('the page')).toBeNull();
    expect(exchange).not.toHaveBeenCalled();
    expect(router.push).not.toHaveBeenCalled();
    expect(router.replace).not.toHaveBeenCalled();
  });

  it('checks again only when asked', async () => {
    await open(ui);
    expect(refresh).toHaveBeenCalledTimes(1);

    await click('Try again');
    expect(refresh).toHaveBeenCalledTimes(2);
    expect(screen.getByRole('heading', { name: CANT_CHECK })).toHaveFocus();

    refresh.mockResolvedValue(ok);
    await click('Try again');
    expect(screen.queryByText(CANT_CHECK)).toBeNull();
    expect(router.replace).not.toHaveBeenCalledWith(expect.stringContaining('/login'));
  });
});

it.each([
  ['signed in', ok, '/projects'],
  ['signed out', { status: 'signed_out' }, '/login'],
])('the start page sends someone %s on', async (_label, session, path) => {
  window.history.replaceState(null, '', '/');
  refresh.mockResolvedValue(session);
  exchange.mockResolvedValue({ status: 'signed_out' });

  await open(<HomePage />);

  expect(router.replace).toHaveBeenCalledWith(path);
});
