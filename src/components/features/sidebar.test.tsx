import { render, screen } from '@testing-library/react';
import { useAuthStore } from '@/stores/auth';
import { Sidebar } from './sidebar';

jest.mock('next/navigation', () => ({ usePathname: () => '/audit' }));
jest.mock('@/components/features/notification-bell', () => ({ NotificationBell: () => null }));
jest.mock('@/stores/auth', () => ({ useAuthStore: jest.fn() }));

const showFor = (role: string) => {
  (useAuthStore as unknown as jest.Mock).mockReturnValue({ user: { username: 'ana', role }, logout: jest.fn() });
  render(<Sidebar />);
};

test('an owner finds the system audit log under IAM', () => {
  showFor('owner');
  const links = screen.getAllByRole('link');
  const entry = screen.getByRole('link', { name: 'System Audit Log' });
  expect(entry).toHaveAttribute('href', '/audit');
  expect(entry).toHaveClass('active');
  expect(links[links.indexOf(entry) - 1]).toHaveTextContent('Sign-in');
});

test('others do not', () => {
  showFor('user');
  expect(screen.getByRole('link', { name: 'Projects' })).toBeInTheDocument();
  expect(screen.queryByRole('link', { name: 'System Audit Log' })).not.toBeInTheDocument();
});
