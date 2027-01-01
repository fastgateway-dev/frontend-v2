import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import apiClient from '@/lib/api/client';
import SystemAuditLogPage from './page';

jest.mock('@/lib/api/client');

const client = apiClient as jest.Mocked<typeof apiClient>;
const signIn = {
  id: '1',
  username: 'ana',
  action: 'sign_in',
  resourceType: 'user',
  resourceName: 'ana',
  details: { method: 'jwt', provider: 'Teleport', approvalId: 'a1' },
  ipAddress: '10.0.0.1',
  createdAt: '2027-01-01T00:00:00Z',
};

beforeEach(() => {
  jest.resetAllMocks();
  client.get.mockImplementation(async (url: string) =>
    url.endsWith('/export')
      ? { data: new Blob(['csv'], { type: 'text/csv' }) }
      : { data: { data: [signIn], pagination: { page: 1, limit: 50, total: 1, totalPages: 1 } } }
  );
});

test('lists, exports and cleans up the entries without a project', async () => {
  const user = userEvent.setup();
  const names: string[] = [];
  window.URL.createObjectURL = jest.fn(() => 'blob:csv');
  window.URL.revokeObjectURL = jest.fn();
  jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    names.push(this.download);
  });
  client.delete.mockResolvedValue({ data: { deleted: 2, message: 'Deleted 2' } });

  render(<SystemAuditLogPage />);
  expect(screen.queryByRole('link')).not.toBeInTheDocument();
  expect(await screen.findByText('SIGN_IN')).toBeInTheDocument();
  expect(screen.getByRole('heading', { level: 1, name: 'System Audit Log' })).toBeInTheDocument();
  expect(screen.queryByRole('link')).not.toBeInTheDocument();
  expect(client.get.mock.calls[0][0]).toBe('/settings/audit');

  await user.click(screen.getByRole('button', { name: 'Export CSV' }));
  await waitFor(() => expect(names).toHaveLength(1));
  expect(names[0]).toMatch(/^system-audit-log-\d{4}-\d\d-\d\d\.csv$/);
  expect(client.get.mock.calls[1][0]).toBe('/settings/audit/export');

  await user.click(screen.getByRole('button', { name: 'Cleanup' }));
  expect(screen.getAllByText(/Only entries that belong to no project/)).toHaveLength(2);
  await user.click(screen.getByRole('button', { name: 'Delete Old Logs' }));
  expect(await screen.findByText('Deleted 2')).toBeInTheDocument();
  expect(client.delete.mock.calls).toEqual([['/settings/audit/cleanup', { data: { days: 90 } }]]);
  await waitFor(() => expect(client.get).toHaveBeenCalledTimes(3));
});

test("shows the server's refusal to a person who is not an owner", async () => {
  client.get.mockRejectedValue({ response: { status: 403, data: { error: 'Insufficient permissions' } } });
  render(<SystemAuditLogPage />);
  expect(await screen.findByRole('alert')).toHaveTextContent('Insufficient permissions');
});

const secondLine = async (entry: Record<string, unknown>) => {
  client.get.mockResolvedValue({
    data: { data: [{ ...signIn, ...entry }], pagination: { page: 1, limit: 50, total: 1, totalPages: 1 } },
  });
  render(<SystemAuditLogPage />);
  const line = (await screen.findByText(/^by ana/)).textContent ?? '';
  const end = ` · ${new Date(signIn.createdAt).toLocaleString()}`;
  expect(line.endsWith(end)).toBe(true);
  return line.slice(0, -end.length);
};

test.each([
  [{ method: 'jwt', provider: 'Teleport' }, 'JWT from a proxy (Teleport)'],
  [{ method: 'oidc', provider: 'Example ID' }, 'OIDC (Example ID)'],
  [{ method: 'password', provider: '' }, 'password'],
  [{ method: 'passkey' }, 'passkey'],
  [{ method: 'constructor' }, 'constructor'],
  [{ method: '<b>x</b>', provider: '<i>y</i>' }, '<b>x</b> (<i>y</i>)'],
  [{ provider: 'Teleport' }, 'Teleport'],
])('says how someone signed in: %p', async (details, text) => {
  expect(await secondLine({ details })).toBe(`by ana · ${text} · 10.0.0.1`);
});

test.each([[undefined], [null], ['method'], [7], [[1, { method: 'jwt' }]], [{ method: { a: 1 }, provider: ['x'] }], [{ method: ' ' }]])(
  'leaves out what the details do not say: %p',
  async (details) => {
    expect(await secondLine({ details })).toBe('by ana · 10.0.0.1');
  }
);

test.each([[undefined], [''], [7]])('leaves out an address that is not there: %p', async (ipAddress) => {
  expect(await secondLine({ ipAddress, details: { method: 'password' } })).toBe('by ana · password');
});

test.each([
  [{ days: 30, deleted: 51 }, ' · older than 30 days, 51 deleted'],
  [{ days: 1, deleted: 0 }, ' · older than 1 day, 0 deleted'],
  [{ days: '30', deleted: null }, ''],
])('says what a clean-up deleted: %p', async (details, text) => {
  const entry = { action: 'delete', resourceType: 'audit_log', resourceName: undefined, ipAddress: undefined, details };
  expect(await secondLine(entry)).toBe(`by ana${text}`);
});

test('takes only the entry of a clean-up for one', async () => {
  expect(await secondLine({ ipAddress: undefined, details: { days: 30, deleted: 51 } })).toBe('by ana');
});
