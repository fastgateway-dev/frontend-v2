import { act, render, screen } from '@testing-library/react';
import SSOCallbackPage from './page';
import { refreshSession } from '@/lib/api/client';

const router = { push: jest.fn() };
const params = new URLSearchParams();
jest.mock('next/navigation', () => ({ useRouter: () => router, useSearchParams: () => params }));
jest.mock('@/lib/api/client', () => ({ refreshSession: jest.fn() }));

const open = async (session: unknown) => {
  window.localStorage.setItem('fg_signed_out', '1');
  (refreshSession as jest.Mock).mockResolvedValue(session);
  await act(async () => {
    render(<SSOCallbackPage />);
  });
  return window.localStorage.getItem('fg_signed_out');
};
beforeEach(() => router.push.mockClear());

it('an OIDC sign-in clears the signed-out flag', async () => {
  await expect(open({ status: 'ok', accessToken: 'token' })).resolves.toBeNull();

  expect(router.push).toHaveBeenCalledWith('/projects');
});

it('one that did not complete keeps it', async () => {
  await expect(open({ status: 'signed_out' })).resolves.toBe('1');

  expect(screen.getByText('Sign-in did not complete. Please try again.')).toBeInTheDocument();
  expect(router.push).not.toHaveBeenCalled();
});
