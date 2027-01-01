import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { auditApi } from '@/lib/api';
import AuditLogPage from './page';

let projectId = 'p1';
jest.mock('next/navigation', () => ({ useParams: () => ({ projectId }) }));
jest.mock('@/lib/api', () => ({ auditApi: { list: jest.fn(), export: jest.fn(), cleanup: jest.fn() } }));

const list = auditApi.list as jest.Mock;
const entry = (id: string, details?: unknown) => ({
  id,
  username: 'ana',
  action: 'approve',
  resourceType: 'route',
  resourceName: id,
  details,
  ipAddress: '10.0.0.1',
  createdAt: '2027-01-01T00:00:00Z',
});
const answer = (...data: unknown[]) => ({ data, pagination: { page: 1, limit: 50, total: data.length, totalPages: 1 } });

beforeEach(() => {
  jest.resetAllMocks();
  projectId = 'p1';
  list.mockResolvedValue(answer(entry('a')));
});

test("lists, exports and cleans up the project's log", async () => {
  const user = userEvent.setup();
  const names: string[] = [];
  window.URL.createObjectURL = jest.fn(() => 'blob:csv');
  window.URL.revokeObjectURL = jest.fn();
  jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    names.push(this.download);
  });
  (auditApi.export as jest.Mock).mockResolvedValue(new Blob(['csv']));
  (auditApi.cleanup as jest.Mock).mockResolvedValue({ deleted: 2, message: 'Deleted 2' });

  render(<AuditLogPage />);
  expect(await screen.findByText('APPROVED')).toBeInTheDocument();
  expect(screen.getByRole('heading', { level: 1, name: 'Audit Log' })).toBeInTheDocument();
  expect(screen.getByText('Track all changes and actions')).toBeInTheDocument();
  expect(screen.getByText(`by ana · ${new Date('2027-01-01T00:00:00Z').toLocaleString()}`)).toBeInTheDocument();
  expect(screen.queryByText('Only entries of this project.')).not.toBeInTheDocument();
  expect(list.mock.calls).toEqual([['p1', 1, 50]]);

  await user.click(screen.getByRole('button', { name: 'Export CSV' }));
  await waitFor(() => expect(names).toHaveLength(1));
  expect(names[0]).toMatch(/^audit-log-p1-\d{4}-\d\d-\d\d\.csv$/);
  expect(auditApi.export).toHaveBeenCalledWith('p1');

  await user.click(screen.getByRole('button', { name: 'Cleanup' }));
  expect(screen.getByText('Only entries of this project.')).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Delete Old Logs' }));
  expect(await screen.findByText('Deleted 2')).toBeInTheDocument();
  expect(auditApi.cleanup).toHaveBeenCalledWith('p1', 90);
});

test('links an entry to its approval', async () => {
  list.mockResolvedValue(
    answer(
      entry('route', { approvalId: 'a1', domainName: 'example.com' }),
      entry('client', { approvalId: 'a2', approvalEntityType: 'client_attachment' }),
      entry('odd', { approvalId: { a: 1 } }),
      entry('none')
    )
  );
  render(<AuditLogPage />);
  expect(await screen.findByText('(example.com)')).toBeInTheDocument();
  expect(screen.getAllByRole('link', { name: 'View Approval' }).map((link) => link.getAttribute('href'))).toEqual([
    '/projects/p1/approvals/a1',
    '/projects/p1/client-approvals/a2',
  ]);
});

test("never shows one project's entries in another", async () => {
  const { rerender } = render(<AuditLogPage />);
  await screen.findByText(/"a"/);
  projectId = 'p2';
  list.mockRejectedValue(new Error('Network Error'));
  rerender(<AuditLogPage />);
  expect(await screen.findByRole('alert')).toBeInTheDocument();
  expect(list).toHaveBeenLastCalledWith('p2', 1, 50);
  expect(screen.queryByText(/"a"/)).not.toBeInTheDocument();
});
