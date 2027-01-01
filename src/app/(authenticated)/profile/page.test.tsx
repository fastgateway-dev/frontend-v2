import { act, fireEvent, render, screen } from '@testing-library/react';
import ProfilePage from './page';
import { authApi } from '@/lib/api/auth';

jest.mock('@/lib/api/auth', () => ({ authApi: { changePassword: jest.fn() } }));
jest.mock('@/lib/api', () => ({ globalTeamsApi: {}, projectsApi: {}, permissionsApi: {} }));
let mockUser: object | null = null;
jest.mock('@/stores/auth', () => ({ useAuthStore: () => ({ user: mockUser }) }));

const changePassword = authApi.changePassword as jest.Mock;
const originalLocation = Object.getOwnPropertyDescriptor(window, 'location')!;
let location: { href: string };

beforeEach(() => {
  changePassword.mockReset();
  mockUser = null;
  // jsdom can't navigate, so a plain object records where the page was sent.
  location = { href: '/profile' };
  Object.defineProperty(window, 'location', { configurable: true, value: location });
});
afterEach(() => Object.defineProperty(window, 'location', originalLocation));

const field = (name: string) => screen.getByPlaceholderText(name) as HTMLInputElement;

async function submitNewPassword() {
  render(<ProfilePage />);
  fireEvent.click(screen.getByRole('button', { name: 'Security' }));
  fireEvent.change(field('Enter your current password'), { target: { value: 'Old-pass1' } });
  fireEvent.change(field('Enter your new password'), { target: { value: 'New-pass1' } });
  fireEvent.change(field('Confirm your new password'), { target: { value: 'New-pass1' } });
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Change Password' }));
  });
}

it('stays on the page when this session continues', async () => {
  changePassword.mockResolvedValue({ signedOut: false });

  await submitNewPassword();

  expect(screen.getByText('Password changed successfully!')).toBeInTheDocument();
  expect(field('Enter your new password').value).toBe('');
  expect(location.href).toBe('/profile');
});

it('goes to the login page when every session ended', async () => {
  changePassword.mockResolvedValue({ signedOut: true });

  await submitNewPassword();

  expect(location.href).toBe('/login?passwordChanged=1');
  expect(screen.queryByText('Password changed successfully!')).toBeNull();
});

it.each([500, 503])('shows the error of a %i and keeps what was typed', async (status) => {
  changePassword.mockRejectedValue({ response: { status, data: { error: 'could not check the session' } } });

  await submitNewPassword();

  expect(screen.getByText('could not check the session')).toBeInTheDocument();
  expect(field('Enter your current password').value).toBe('Old-pass1');
  expect(field('Enter your new password').value).toBe('New-pass1');
  expect(field('Confirm your new password').value).toBe('New-pass1');
  expect(location.href).toBe('/profile');
});

it.each([
  ['jwt', 'Proxy'],
  ['oidc', 'SSO'],
  ['local', 'Password'],
])('shows how an account from %s signs in: %s', (authProvider, text) => {
  mockUser = { username: 'ana', email: 'ana@example.com', role: 'user', authProvider };
  render(<ProfilePage />);
  expect(screen.getByText(text)).toBeInTheDocument();
});
