import { act, render, screen } from '@testing-library/react';
import LoginPage from './page';

let query = '';
jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: jest.fn() }),
  useSearchParams: () => new URLSearchParams(query),
}));
jest.mock('@/lib/api/sso', () => ({
  ssoApi: { getPublicConfig: () => Promise.resolve({ enabled: false }) },
}));
jest.mock('@/stores/auth', () => ({ useAuthStore: () => ({ login: jest.fn() }) }));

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
