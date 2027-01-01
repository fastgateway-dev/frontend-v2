import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { auditApi } from '@/lib/api';
import AuditLogPage from './page';

jest.mock('next/navigation', () => ({ useParams: () => ({ projectId: 'p1' }) }));
jest.mock('@/lib/api', () => ({ auditApi: { list: jest.fn(), export: jest.fn(), cleanup: jest.fn() } }));

const cleanup = auditApi.cleanup as jest.Mock;

const typeDays = async (text: string) => {
  const user = userEvent.setup();
  render(<AuditLogPage />);
  await user.click(await screen.findByRole('button', { name: /Cleanup/ }));
  const field = screen.getByLabelText('Delete logs older than (days)');
  await user.clear(field);
  if (text) await user.type(field, text);
  return { user, field, submit: screen.getByRole('button', { name: 'Delete Old Logs' }) };
};

beforeEach(() => {
  jest.resetAllMocks();
  (auditApi.list as jest.Mock).mockResolvedValue({
    data: [],
    pagination: { page: 1, limit: 50, total: 0, totalPages: 1 },
  });
  cleanup.mockResolvedValue({ deleted: 2, message: 'Deleted 2' });
});

// Read as a number, "1.000" is 1, and that deletes all but the last day.
test.each(['1.000', '1,000', '90.000', '1e3', '1.5', '-5', '0', '1 000', '36501', ''])(
  'refuses %p as the days of a clean-up',
  async (text) => {
    const { user, field, submit } = await typeDays(text);
    expect(field).toHaveValue(text);
    expect(submit).toBeDisabled();
    expect(screen.getByText(/Use digits only, from 1 to 36500/)).toBeInTheDocument();
    await user.click(submit);
    expect(cleanup).not.toHaveBeenCalled();
  }
);

test('names the days and sends the same number', async () => {
  const { user, submit } = await typeDays('1000');
  expect(screen.getByText(/older than 1000 days/)).toBeInTheDocument();
  await user.click(submit);
  await waitFor(() => expect(cleanup.mock.calls).toEqual([['p1', 1000]]));
  expect(await screen.findByText('Deleted 2')).toBeInTheDocument();
});
