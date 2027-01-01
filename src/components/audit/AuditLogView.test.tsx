import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { AuditLog } from '@/types';
import { AuditLogView } from './AuditLogView';

const entry = (id: string, over: Record<string, unknown> = {}) =>
  ({
    id,
    username: 'ana',
    action: 'update',
    resourceType: 'user',
    resourceName: `name-${id}`,
    createdAt: '2027-01-01T00:00:00Z',
    ...over,
  }) as AuditLog;

const answer = (data: AuditLog[], page = 1, totalPages = 1, total = data.length) => ({
  data,
  pagination: { page, limit: 50, total, totalPages },
});

const refusal = (status: number, error: string) => ({ response: { status, data: { error } } });

const list = jest.fn();
const exportCsv = jest.fn();
const cleanup = jest.fn();

const show = (props: Partial<Parameters<typeof AuditLogView>[0]> = {}) =>
  render(
    <AuditLogView
      title="Some Log"
      cleanupScope="Only entries of this kind."
      list={list}
      exportCsv={exportCsv}
      cleanup={cleanup}
      exportName="some-log"
      {...props}
    />
  );

const button = (name: string) => screen.getByRole('button', { name });
const openCleanup = async (user: ReturnType<typeof userEvent.setup>) => {
  await user.click(button('Cleanup'));
  return screen.getByLabelText('Delete logs older than (days)');
};

beforeEach(() => {
  jest.resetAllMocks();
  list.mockResolvedValue(answer([entry('a')]));
});

describe('the list', () => {
  test('shows the first page under the title, asking for no more than the server gives', async () => {
    show();
    expect(await screen.findByText(/name-a/)).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'Some Log' })).toBeInTheDocument();
    expect(list).toHaveBeenCalledTimes(1);
    const [page, limit] = list.mock.calls[0];
    expect(page).toBe(1);
    expect(limit).toBeLessThanOrEqual(100);
  });

  test('says so when there are no entries', async () => {
    list.mockResolvedValue(answer([], 1, 0));
    show();
    expect(await screen.findByText('No audit logs yet')).toBeInTheDocument();
    expect(button('Export CSV')).toBeDisabled();
  });

  test('goes from page to page', async () => {
    const user = userEvent.setup();
    list.mockImplementation(async (page: number) => answer([entry(`p${page}`)], page, 2, 51));
    show();
    expect(await screen.findByText('Showing 1-50 of 51 logs')).toBeInTheDocument();
    expect(button('Previous')).toBeDisabled();
    await user.click(button('Next'));
    expect(await screen.findByText(/name-p2/)).toBeInTheDocument();
    expect(screen.getByText('Showing 51-51 of 51 logs')).toBeInTheDocument();
    expect(screen.queryByText(/name-p1/)).not.toBeInTheDocument();
    expect(button('Next')).toBeDisabled();
    await user.click(button('Previous'));
    expect(await screen.findByText(/name-p1/)).toBeInTheDocument();
  });

  test('shows the last page when the one asked for is gone', async () => {
    const user = userEvent.setup();
    list.mockResolvedValueOnce(answer([entry('old')], 1, 2, 51));
    list.mockImplementation(async (page: number) => answer(page === 1 ? [entry('left')] : [], page, 1, 1));
    show();
    await screen.findByText(/name-old/);
    await user.click(button('Next'));
    expect(await screen.findByText(/name-left/)).toBeInTheDocument();
  });

  test('a first load that fails is not an empty log, and can be tried again', async () => {
    const user = userEvent.setup();
    list.mockRejectedValueOnce(refusal(500, 'database is down'));
    show();
    expect(await screen.findByRole('alert')).toHaveTextContent('The audit log could not be loaded: database is down.');
    expect(screen.queryByText('No audit logs yet')).not.toBeInTheDocument();
    await user.click(button('Try again'));
    expect(await screen.findByText(/name-a/)).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  test('a load that is not allowed does not offer to try again', async () => {
    list.mockRejectedValueOnce(refusal(403, 'Insufficient permissions'));
    show();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The audit log could not be loaded: Insufficient permissions.'
    );
    expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument();
  });

  test('a page that fails leaves the one on screen, and Try again asks for it again', async () => {
    const user = userEvent.setup();
    list.mockResolvedValueOnce(answer([entry('p1')], 1, 2, 51));
    list.mockRejectedValueOnce(new Error('Network Error'));
    list.mockResolvedValueOnce(answer([entry('p2')], 2, 2, 51));
    show();
    await screen.findByText(/name-p1/);
    await user.click(button('Next'));
    expect(await screen.findByRole('alert')).toHaveTextContent('the server did not answer as expected');
    expect(screen.getByText(/name-p1/)).toBeInTheDocument();
    expect(screen.getByText('Page 1 of 2')).toBeInTheDocument();
    await user.click(button('Try again'));
    expect(await screen.findByText(/name-p2/)).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(list.mock.calls.map(([page]) => page)).toEqual([1, 2, 2]);
  });
});

describe('an entry', () => {
  test.each([
    ['no details', undefined],
    ['null', null],
    ['a text', 'text'],
    ['a list', [1, { a: 2 }]],
    ['nested values', { domainName: { a: 1 }, approvalId: ['x'] }],
  ])('needs no user and no resource name, and may have any details: %s', async (_, details) => {
    list.mockResolvedValue(
      answer([entry('a', { username: 'system', resourceName: undefined, resourceType: 'audit_log', details })])
    );
    show();
    expect(await screen.findByText('audit_log')).toBeInTheDocument();
    expect(screen.getByText(/by system/)).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent(/undefined|null|\[object/);
  });

  test('shows names and details as text, never as HTML', async () => {
    const html = '<img src=x onerror=alert(1)>';
    list.mockResolvedValue(
      answer([entry('a', { username: html, action: html, resourceName: html, details: { domainName: html } })])
    );
    const { container } = show();
    expect(await screen.findByText(`(${html})`)).toBeInTheDocument();
    expect(screen.getByText(new RegExp(`by ${html.replace(/[()]/g, '\\$&')}`))).toBeInTheDocument();
    expect(container.querySelector('img')).toBeNull();
  });

  test('has what entryDetails gives for it on its second line, as text', async () => {
    show({ entryDetails: (log) => [`id ${log.id}`, '<b>x</b>'] });
    expect(await screen.findByText(/^by ana · id a · <b>x<\/b> · \d/)).toBeInTheDocument();
  });

  test('has only the person and the time there otherwise', async () => {
    list.mockResolvedValue(answer([entry('a', { ipAddress: '10.0.0.1', details: { method: 'jwt' } })]));
    show();
    expect(await screen.findByText(`by ana · ${new Date('2027-01-01T00:00:00Z').toLocaleString()}`)).toBeInTheDocument();
  });

  test('has what entryAction gives for it', async () => {
    show({ entryAction: (log) => <a href="/somewhere">Open {log.id}</a> });
    expect(await screen.findByRole('link', { name: 'Open a' })).toBeInTheDocument();
  });
});

describe('the export', () => {
  let saved: { name: string; href: string }[];

  beforeEach(() => {
    saved = [];
    window.URL.createObjectURL = jest.fn(() => 'blob:csv');
    window.URL.revokeObjectURL = jest.fn();
    jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      saved.push({ name: this.download, href: this.href });
    });
  });

  test("saves the server's file as it is, under the given name and the date", async () => {
    const user = userEvent.setup();
    const csv = new Blob(["Username\n'=1+1\n"], { type: 'text/csv' });
    exportCsv.mockResolvedValue(csv);
    show();
    await screen.findByText(/name-a/);
    await user.click(button('Export CSV'));
    await waitFor(() => expect(saved).toHaveLength(1));
    expect(saved[0].name).toMatch(/^some-log-\d{4}-\d\d-\d\d\.csv$/);
    expect(saved[0].href).toBe('blob:csv');
    expect((window.URL.createObjectURL as jest.Mock).mock.calls[0][0]).toBe(csv);
  });

  test('that fails says so, saves nothing and leaves the list', async () => {
    const user = userEvent.setup();
    exportCsv.mockRejectedValueOnce(new Error('Network Error'));
    show();
    await screen.findByText(/name-a/);
    await user.click(button('Export CSV'));
    expect(await screen.findByRole('alert')).toHaveTextContent('The audit log could not be exported. Try again.');
    expect(screen.getByText(/name-a/)).toBeInTheDocument();
    expect(saved).toHaveLength(0);

    exportCsv.mockResolvedValue(new Blob(['x']));
    await user.click(button('Export CSV'));
    await waitFor(() => expect(saved).toHaveLength(1));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  test.each([
    ['why, and to try again', refusal(500, 'database is down.'), 'could not be exported: database is down. Try again.'],
    ['why, and not to try again after a 403', refusal(403, 'Insufficient permissions'), 'could not be exported: Insufficient permissions.'],
    ['so after a 403 without a text', { response: { status: 403, data: '<html>' } }, 'could not be exported.'],
  ])('that the server refuses says %s', async (_, error, text) => {
    const user = userEvent.setup();
    exportCsv.mockRejectedValueOnce(error);
    show();
    await screen.findByText(/name-a/);
    await user.click(button('Export CSV'));
    expect((await screen.findByRole('alert')).textContent).toBe(`The audit log ${text}`);
  });
});

describe('the clean-up', () => {
  test('first says what will be deleted, and deletes nothing when cancelled', async () => {
    const user = userEvent.setup();
    show();
    await screen.findByText(/name-a/);
    expect(screen.queryByText('Only entries of this kind.')).not.toBeInTheDocument();
    await openCleanup(user);
    const dialog = screen.getByText(/permanently delete audit logs older than 90 days\./).parentElement as HTMLElement;
    expect(dialog).toHaveTextContent('This action cannot be undone.');
    expect(within(dialog).getByText('Only entries of this kind.')).toBeInTheDocument();
    await user.click(button('Cancel'));
    expect(screen.queryByText(/permanently delete/)).not.toBeInTheDocument();
    expect(cleanup).not.toHaveBeenCalled();
  });

  test('then shows the first page again, with the entry of the clean-up itself', async () => {
    const user = userEvent.setup();
    list.mockImplementation(async (page: number) => answer([entry(`p${page}`)], page, 2, 51));
    cleanup.mockResolvedValue({ deleted: 51, message: 'Deleted 51 audit logs older than 30 days' });
    show();
    await screen.findByText(/name-p1/);
    await user.click(button('Next'));
    await screen.findByText(/name-p2/);
    const days = await openCleanup(user);
    expect(days).toHaveValue('90');
    await user.clear(days);
    await user.type(days, '30');
    list.mockReset();
    list.mockResolvedValue(answer([entry('new', { action: 'delete', resourceType: 'audit_log', resourceName: '' })]));
    await user.click(button('Delete Old Logs'));
    expect(await screen.findByText('Deleted 51 audit logs older than 30 days')).toBeInTheDocument();
    expect(await screen.findByText('audit_log')).toBeInTheDocument();
    expect(cleanup.mock.calls).toEqual([[30]]);
    expect(list.mock.calls.map(([page]) => page)).toEqual([1]);
    expect(screen.queryByText(/name-p2/)).not.toBeInTheDocument();
  });

  test('wins over a page that was asked for before it', async () => {
    const user = userEvent.setup();
    let latePage: (value: unknown) => void = () => {};
    list.mockResolvedValueOnce(answer([entry('p1')], 1, 2, 51));
    list.mockReturnValueOnce(new Promise((resolve) => (latePage = resolve)));
    list.mockResolvedValueOnce(answer([entry('new')]));
    cleanup.mockResolvedValue({ deleted: 1, message: 'Deleted 1' });
    show();
    await screen.findByText(/name-p1/);
    await user.click(button('Next'));
    await openCleanup(user);
    await user.click(button('Delete Old Logs'));
    await screen.findByText(/name-new/);
    await act(async () => latePage(answer([entry('p2')], 2, 2, 51)));
    expect(screen.getByText(/name-new/)).toBeInTheDocument();
    expect(screen.queryByText(/name-p2/)).not.toBeInTheDocument();
  });

  // A wrong reading deletes too much for good: 1.000 is not 1.
  test.each(['', '0', '-5', '+5', '1.5', '1e3', '1,000', '1.000', '90.000', '1 000', '90 ', '٣٠', '36501', '9'.repeat(400)])(
    'cannot be started with "%s" days, and names no number',
    async (value) => {
      const user = userEvent.setup();
      show();
      await screen.findByText(/name-a/);
      const days = await openCleanup(user);
      await user.clear(days);
      if (value) await user.type(days, value);
      expect(days).toHaveValue(value);
      expect(button('Delete Old Logs')).toBeDisabled();
      expect(days).toHaveAccessibleDescription(
        'Write the days with digits only, for example 1000. At least 1, at most 36500.'
      );
      expect(screen.getByText(/permanently delete/).textContent).not.toMatch(/\d/);
    }
  );

  test.each([
    ['1', 1, '1 day'],
    ['007', 7, '7 days'],
    ['1000', 1000, '1000 days'],
    ['36500', 36500, '36500 days'],
  ])('with "%s" sends %i, the number that the dialog names', async (value, sent, named) => {
    const user = userEvent.setup();
    cleanup.mockResolvedValue({ deleted: 0, message: 'Deleted 0' });
    show();
    await screen.findByText(/name-a/);
    const days = await openCleanup(user);
    await user.clear(days);
    await user.type(days, value);
    expect(screen.getByText(new RegExp(`permanently delete audit logs older than ${named}\\.`))).toBeInTheDocument();
    await user.click(button('Delete Old Logs'));
    await screen.findByText('Deleted 0');
    expect(cleanup.mock.calls).toEqual([[sent]]);
  });

  test('keeps naming the number that was sent while it runs, also in a dialog opened again', async () => {
    const user = userEvent.setup();
    let finish: (value: unknown) => void = () => {};
    cleanup.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    show();
    await screen.findByText(/name-a/);
    const days = await openCleanup(user);
    await user.clear(days);
    await user.type(days, '30');
    await user.click(button('Delete Old Logs'));
    await user.type(days, '5');
    expect(screen.getByText(/older than 30 days\./)).toBeInTheDocument();
    await user.click(button('Cancel'));
    expect(await openCleanup(user)).toHaveValue('30');
    expect(screen.getByText(/older than 30 days\./)).toBeInTheDocument();
    await act(async () => finish({ deleted: 1, message: 'Deleted 1' }));
    expect(screen.getByText('Deleted 1')).toBeInTheDocument();
    expect(cleanup.mock.calls).toEqual([[30]]);
  });

  test('that the server refuses says why and leaves the list', async () => {
    const user = userEvent.setup();
    cleanup.mockRejectedValue(refusal(403, 'Insufficient permissions'));
    show();
    await screen.findByText(/name-a/);
    await openCleanup(user);
    await user.click(button('Delete Old Logs'));
    expect(await screen.findByRole('alert')).toHaveTextContent('Failed to cleanup audit logs: Insufficient permissions');
    expect(screen.getByText(/name-a/)).toBeInTheDocument();
    expect(list).toHaveBeenCalledTimes(1);
  });

  test.each([
    ['no answer', new Error('Network Error')],
    ["this app's own 502", refusal(502, 'Backend unavailable')],
  ])('with %s does not claim that nothing was deleted', async (_, error) => {
    const user = userEvent.setup();
    cleanup.mockRejectedValue(error);
    show();
    await screen.findByText(/name-a/);
    await openCleanup(user);
    await user.click(button('Delete Old Logs'));
    expect(await screen.findByRole('alert')).toHaveTextContent('old logs may or may not be deleted');
    expect(screen.getByText(/name-a/)).toBeInTheDocument();
  });

  test('tells how it ended also when its dialog was closed before', async () => {
    const user = userEvent.setup();
    let fail: (error: unknown) => void = () => {};
    cleanup.mockReturnValue(new Promise((_, reject) => (fail = reject)));
    show();
    await screen.findByText(/name-a/);
    await openCleanup(user);
    await user.click(button('Delete Old Logs'));
    await user.click(button('Cancel'));
    await act(async () => fail(refusal(500, 'database is down')));
    expect(screen.getByRole('alert')).toHaveTextContent('Failed to cleanup audit logs: database is down');
  });
});
