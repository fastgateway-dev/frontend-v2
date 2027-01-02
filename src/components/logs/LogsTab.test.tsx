import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { LogsTab } from './LogsTab';
import type { LogEntry, LogsPage } from '@/lib/api/logs';

jest.mock('@/lib/api/logs', () => ({ logsApi: { get: jest.fn() } }));
import { logsApi } from '@/lib/api/logs';
const get = logsApi.get as jest.Mock;

const entry = (over: Partial<LogEntry> = {}): LogEntry => ({
  time: '2027-01-01T10:00:00.123Z', method: 'GET', path: '/a?t=***', status: 503, durationMs: 12, clientIp: '10.0.0.1',
  reason: 'No healthy backend', reasonCode: 'UH', routeId: 'r1', routeName: 'checkout', details: { 'x-request-id': 'id-1' }, ...over,
});
const page = (over: Partial<LogsPage> = {}): LogsPage => ({ configured: true, entries: [entry()], valuesHidden: true, ...over });
const lastQuery = () => get.mock.calls[get.mock.calls.length - 1][2];
const show = (over: Partial<Parameters<typeof LogsTab>[0]> = {}) =>
  render(<LogsTab kind="route" projectId="p1" domainId="d1" routeId="r1" isAdmin {...over} />);

beforeEach(() => {
  get.mockReset();
  get.mockResolvedValue(page());
});

test('shows the newest requests with their reason, and the full entry on a click', async () => {
  show();
  expect(await screen.findByText('No healthy backend')).toBeInTheDocument();
  expect(get).toHaveBeenCalledWith('p1', { kind: 'route', id: 'r1' }, { range: '15m', cursor: undefined }, expect.anything());
  expect(screen.queryByText('id-1')).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: /details of GET/i }));
  expect(screen.getByText('id-1')).toBeInTheDocument();
  expect(screen.queryByRole('columnheader', { name: 'Route' })).not.toBeInTheDocument();
});

test('the domain page names the route, or none', async () => {
  get.mockResolvedValue(page({ entries: [entry(), entry({ status: 404, routeId: undefined, routeName: undefined })] }));
  show({ kind: 'domain', routeId: undefined });
  expect(await screen.findByRole('link', { name: 'checkout' })).toHaveAttribute('href', '/projects/p1/domains/d1/routes/r1');
  expect(screen.getByText('None')).toBeInTheDocument();
  expect(get.mock.calls[0][1]).toEqual({ kind: 'domain', id: 'd1' });
});

test('filters are sent on Search, and a wrong one is explained', async () => {
  show();
  await screen.findByText('No healthy backend');
  await userEvent.type(screen.getByLabelText('Status'), 'abc');
  await userEvent.click(screen.getByRole('button', { name: 'Search' }));
  expect(screen.getByRole('alert')).toHaveTextContent(/status must be/i);
  expect(get).toHaveBeenCalledTimes(1);

  await userEvent.clear(screen.getByLabelText('Status'));
  await userEvent.type(screen.getByLabelText('Status'), '5XX');
  await userEvent.type(screen.getByLabelText('Path contains'), '/login{Enter}');
  await waitFor(() => expect(get).toHaveBeenCalledTimes(2));
  expect(lastQuery()).toMatchObject({ range: '15m', status: '5xx', path: '/login' });
});

test('an exact time range is sent as such, and is at most 7 days', async () => {
  show();
  await screen.findByText('No healthy backend');
  await userEvent.selectOptions(screen.getByLabelText('Time'), 'custom');
  expect(get).toHaveBeenCalledTimes(1);
  const type = async (label: string, value: string) => {
    await userEvent.clear(screen.getByLabelText(label));
    await userEvent.type(screen.getByLabelText(label), value);
  };
  await type('From', '2026-12-01T14:00');
  await type('To', '2026-12-20T14:00');
  await userEvent.click(screen.getByRole('button', { name: 'Search' }));
  expect(screen.getByRole('alert')).toHaveTextContent(/7 days/);
  await type('To', '2026-12-01T15:00');
  await userEvent.click(screen.getByRole('button', { name: 'Search' }));
  await waitFor(() => expect(get).toHaveBeenCalledTimes(2));
  expect(lastQuery()).toMatchObject({ start: new Date('2026-12-01T14:00').toISOString(), end: new Date('2026-12-01T15:00').toISOString() });
  expect(lastQuery().range).toBeUndefined();
});

test('Load older adds to the list', async () => {
  get.mockResolvedValueOnce(page({ nextCursor: 'c1' }));
  show();
  await screen.findByText('/a?t=***');
  get.mockResolvedValueOnce(page({ entries: [entry({ path: '/older' })] }));
  await userEvent.click(screen.getByRole('button', { name: 'Load older' }));
  expect(await screen.findByText('/older')).toBeInTheDocument();
  expect(screen.getByText('/a?t=***')).toBeInTheDocument();
  expect(lastQuery().cursor).toBe('c1');
  expect(screen.queryByRole('button', { name: 'Load older' })).not.toBeInTheDocument();
});

test('says when requests may be missing, also after loading older ones', async () => {
  get.mockResolvedValueOnce(page({ nextCursor: 'c1', entriesSkipped: true }));
  show();
  expect(await screen.findByText(/some requests may be missing/i)).toBeInTheDocument();
  get.mockResolvedValueOnce(page({ entries: [entry({ path: '/older' })] }));
  await userEvent.click(screen.getByRole('button', { name: 'Load older' }));
  await screen.findByText('/older');
  expect(screen.getByText(/some requests may be missing/i)).toBeInTheDocument();
});

test('only admins can show values, and hiding removes them at once', async () => {
  const { unmount } = show({ isAdmin: false });
  await screen.findByText('No healthy backend');
  expect(screen.queryByRole('button', { name: 'Show values' })).not.toBeInTheDocument();
  unmount();

  show();
  await screen.findByText('/a?t=***');
  get.mockResolvedValueOnce(page({ valuesHidden: false, entries: [entry({ path: '/a?t=s3cret', otherFields: { auth: 'x' } })] }));
  await userEvent.click(screen.getByRole('button', { name: 'Show values' }));
  expect(await screen.findByText('/a?t=s3cret')).toBeInTheDocument();
  expect(lastQuery().reveal).toBe(true);

  // Even when the next request fails, the values are gone.
  get.mockRejectedValueOnce(new Error('down'));
  await userEvent.click(screen.getByRole('button', { name: 'Hide values' }));
  expect(await screen.findByRole('alert')).toBeInTheDocument();
  expect(screen.queryByText('/a?t=s3cret')).not.toBeInTheDocument();
  expect(lastQuery().reveal).toBeUndefined();
});

test('a path filter with a query string is dropped when values are hidden again', async () => {
  show();
  await screen.findByText('/a?t=***');
  await userEvent.click(screen.getByRole('button', { name: 'Show values' }));
  await userEvent.type(screen.getByLabelText('Path contains'), '?t=1{Enter}');
  await waitFor(() => expect(lastQuery().path).toBe('?t=1'));
  await userEvent.click(screen.getByRole('button', { name: 'Hide values' }));
  await waitFor(() => expect(lastQuery().reveal).toBeUndefined());
  expect(lastQuery().path).toBeUndefined();
});

test('a failed refresh says why and keeps the list', async () => {
  show();
  await screen.findByText('No healthy backend');
  get.mockRejectedValueOnce({ response: { data: { error: 'logs_timeout', message: 'the log system took too long', detail: 'after 10s' } } });
  await userEvent.click(screen.getByRole('button', { name: 'Refresh' }));
  const alert = await screen.findByRole('alert');
  expect(alert).toHaveTextContent('The log system took too long');
  expect(alert).toHaveTextContent('after 10s');
  expect(screen.getByText('No healthy backend')).toBeInTheDocument();
});

test('a late answer to an earlier search is ignored', async () => {
  let answer: (p: LogsPage) => void = () => {};
  get.mockReturnValueOnce(new Promise((r) => { answer = r; }));
  show();
  get.mockResolvedValueOnce(page({ entries: [entry({ path: '/new' })] }));
  await userEvent.selectOptions(screen.getByLabelText('Method'), 'GET');
  await screen.findByText('/new');
  await act(async () => answer(page({ entries: [entry({ path: '/late' })] })));
  expect(screen.queryByText('/late')).not.toBeInTheDocument();
});

test.each([
  [{ setupIssue: 'text_format' as const }, /as text/],
  [{ setupIssue: 'disabled' as const }, /turned off/],
  [{ setupIssue: 'opentelemetry_sink' as const }, /OpenTelemetry/],
  [{ setupIssue: 'missing_fields' as const }, /without the fields this tab needs: :authority, response_code and route_name/],
  [{ nextCursor: 'c' }, /may be older/],
  [{}, /No requests in this time range/],
])('an empty list is explained: %o', async (over, text) => {
  get.mockResolvedValue(page({ entries: [], ...over }));
  show();
  expect(await screen.findByText(text)).toBeInTheDocument();
});

test('without a log system, only admins get the link to set one', async () => {
  get.mockResolvedValue({ configured: false, entries: [], valuesHidden: true });
  const { unmount } = show();
  expect(await screen.findByRole('link', { name: /connect/i })).toHaveAttribute('href', '/projects/p1/settings#access-logs');
  unmount();
  show({ isAdmin: false });
  expect(await screen.findByText(/a project admin can connect/i)).toBeInTheDocument();
  expect(screen.queryByRole('link')).not.toBeInTheDocument();
});
