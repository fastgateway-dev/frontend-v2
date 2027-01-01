import { render, screen } from '@testing-library/react';
import { usersApi } from '@/lib/api/users';
import UsersPage from './page';

jest.mock('@/lib/api/users', () => ({ usersApi: { list: jest.fn() } }));

test('names how each account signs in', async () => {
  const user = (username: string, authProvider: string) => ({
    id: username,
    username,
    email: `${username}@example.com`,
    role: 'user',
    isActive: true,
    authProvider,
    createdAt: '2027-01-01T00:00:00Z',
  });
  (usersApi.list as jest.Mock).mockResolvedValue({ data: [user('ana', 'jwt'), user('bo', 'oidc'), user('cy', 'local')] });
  render(<UsersPage />);
  expect(await screen.findByRole('row', { name: /ana.*Proxy/ })).toBeInTheDocument();
  expect(screen.getByRole('row', { name: /bo.*SSO/ })).toBeInTheDocument();
  expect(screen.getByRole('row', { name: /cy.*Local/ })).toBeInTheDocument();
});
