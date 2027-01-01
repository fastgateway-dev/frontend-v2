import { act, render, screen } from '@testing-library/react';
import SSOCallbackPage from './page';
import { refreshSession } from '@/lib/api/client';

const router = { push: jest.fn() };
let params = new URLSearchParams();
jest.mock('next/navigation', () => ({ useRouter: () => router, useSearchParams: () => params }));
jest.mock('@/lib/api/client', () => ({
  ...jest.requireActual('@/lib/api/client'),
  refreshSession: jest.fn(),
}));

const open = async (session: unknown, flag = '1') => {
  window.localStorage.setItem('fg_signed_out', flag);
  (refreshSession as jest.Mock).mockResolvedValue(session);
  await act(async () => {
    render(<SSOCallbackPage />);
  });
  return window.localStorage.getItem('fg_signed_out');
};
beforeEach(() => {
  router.push.mockClear();
  params = new URLSearchParams();
});

it.each(['100% wrong', 'a %41 b'])('shows an error as it is (%s)', async (text) => {
  params = new URLSearchParams({ error: text });

  await open({ status: 'signed_out' });

  expect(screen.getByText(text)).toBeInTheDocument();
});

it.each(['1', 'failed'])('an OIDC sign-in clears the signed-out flag (%s)', async (flag) => {
  await expect(open({ status: 'ok', accessToken: 'token' }, flag)).resolves.toBeNull();

  expect(router.push).toHaveBeenCalledWith('/projects');
});

it('one that did not complete keeps it', async () => {
  await expect(open({ status: 'signed_out' })).resolves.toBe('1');

  expect(screen.getByText('Sign-in did not complete. Please try again.')).toBeInTheDocument();
  expect(router.push).not.toHaveBeenCalled();
});

// The OIDC sign-in has left a session, so "signed out" would not be true.
it('one that could not be checked says that a session may be valid', async () => {
  await expect(open({ status: 'unavailable' })).resolves.toBe('failed');

  expect(screen.getByText('Sign-in did not complete. Please try again.')).toBeInTheDocument();
});

it('gives up on a refresh that never answers', async () => {
  jest.useFakeTimers();
  try {
    await open(new Promise(() => {}));
    expect(window.localStorage.getItem('fg_signed_out')).toBe('failed');
    await act(() => jest.advanceTimersByTimeAsync(14_999));
    expect(screen.getByText('Completing sign in...')).toBeInTheDocument();

    await act(() => jest.advanceTimersByTimeAsync(1));

    expect(screen.getByText('Sign-in did not complete. Please try again.')).toBeInTheDocument();
    expect((refreshSession as jest.Mock).mock.lastCall[0].aborted).toBe(true);
    expect(router.push).not.toHaveBeenCalled();
  } finally {
    jest.useRealTimers();
  }
});
