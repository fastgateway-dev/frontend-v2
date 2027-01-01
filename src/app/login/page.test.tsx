import { act, fireEvent, render, screen } from '@testing-library/react';
import LoginPage from './page';
import { loadPage } from '@/lib/utils/load-page';

let query = '';
jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: jest.fn() }),
  useSearchParams: () => new URLSearchParams(query),
}));
jest.mock('@/lib/api/sso', () => ({
  ssoApi: { getPublicConfig: () => Promise.resolve({ enabled: false }) },
}));
jest.mock('@/stores/auth', () => ({ useAuthStore: () => ({ login: () => Promise.resolve() }) }));
jest.mock('@/lib/utils/load-page', () => ({ loadPage: jest.fn() }));

const notice = 'Your password was changed. Sign in again with the new password.';

it('says why after a password change ended the session', async () => {
  query = 'passwordChanged=1';
  await act(async () => {
    render(<LoginPage />);
  });

  expect(screen.getByText(notice)).toBeInTheDocument();
  expect(screen.getByLabelText('Password')).toBeInTheDocument();
});

it('shows no such notice otherwise', async () => {
  query = '';
  await act(async () => {
    render(<LoginPage />);
  });

  expect(screen.queryByText(notice)).toBeNull();
});

it('ends a password sign-in in a full page load', async () => {
  await act(async () => {
    render(<LoginPage />);
  });
  fireEvent.change(screen.getByLabelText('Username'), { target: { value: 'ana' } });
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'example-password' } });
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Sign In' }));
  });

  expect(loadPage).toHaveBeenCalledWith('/projects');
});
