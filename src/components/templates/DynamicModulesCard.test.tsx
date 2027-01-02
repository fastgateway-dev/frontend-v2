import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { DynamicModulesCard } from './DynamicModulesCard';

jest.mock('@/lib/api', () => ({
  domainTemplatesApi: { listDynamicModules: jest.fn(), stopDynamicModule: jest.fn(), allowDynamicModule: jest.fn() },
}));
import { domainTemplatesApi } from '@/lib/api';

const list = domainTemplatesApi.listDynamicModules as jest.Mock;
const stop = domainTemplatesApi.stopDynamicModule as jest.Mock;
const allow = domainTemplatesApi.allowDynamicModule as jest.Mock;

const SHA = 'a'.repeat(64);
const MODULE = {
  url: 'https://example.com/m.so', sha256: SHA, stopped: false,
  routes: [{ id: 'r1', domainId: 'd1', name: 'users' }, { id: 'r2', domainId: 'd1', name: 'orders' }],
  domains: [{ id: 'd2', domainId: 'd2', name: 'shop.example.com' }],
};
const STOPPED = { ...MODULE, stopped: true, stoppedBy: 'alice', stoppedAt: '2027-01-01T00:00:00Z' };

beforeEach(() => {
  jest.resetAllMocks();
  list.mockResolvedValue([MODULE]);
});
const show = async (canManage = true) => {
  const view = render(<DynamicModulesCard projectId="p1" templateId="t1" canManage={canManage} />);
  await act(async () => {});
  return view;
};
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const confirm = (name: string) => fireEvent.click(within(screen.getByTestId('confirm-module')).getByRole('button', { name }));

test('lists the modules with links to their routes and domains', async () => {
  await show();
  expect(list).toHaveBeenCalledWith('p1', 't1');
  expect(screen.getByText(MODULE.url)).toBeInTheDocument();
  expect(screen.getByText(SHA)).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'users' })).toHaveAttribute('href', '/projects/p1/domains/d1/routes/r1');
  expect(screen.getByRole('link', { name: 'shop.example.com' })).toHaveAttribute('href', '/projects/p1/domains/d2');
});

test('is hidden when there are no modules, or the backend is too old to know them', async () => {
  list.mockResolvedValue([]);
  expect((await show()).container).toBeEmptyDOMElement();
  list.mockRejectedValue({ response: { status: 404 } });
  expect((await show()).container).toBeEmptyDOMElement();
});

test('says when the list cannot be loaded', async () => {
  list.mockRejectedValue({ response: { status: 500 } });
  await show();
  expect(screen.getByRole('alert')).toHaveTextContent("Couldn't load the dynamic modules.");
});

test('only owners and project admins get the buttons', async () => {
  await show(false);
  expect(screen.queryByRole('button')).not.toBeInTheDocument();
});

test('Stop asks first and says who loses the module', async () => {
  stop.mockResolvedValue(undefined);
  await show();
  press('Stop module');
  expect(screen.getByText(/2 routes and 1 domain/)).toHaveTextContent('Requests pass through without it');
  expect(stop).not.toHaveBeenCalled();
  list.mockResolvedValue([STOPPED]);
  confirm('Stop module');
  await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('The module is stopped.'));
  expect(stop).toHaveBeenCalledWith('p1', 't1', SHA);
  expect(screen.getByText('Stopped by alice', { exact: false })).toBeInTheDocument();
  expect(screen.queryByTestId('confirm-module')).not.toBeInTheDocument();
});

test('the count covers every URL that serves the same file', async () => {
  list.mockResolvedValue([MODULE, { ...MODULE, url: 'https://mirror.example.com/m.so', routes: [{ id: 'r3', domainId: 'd1', name: 'carts' }], domains: [] }]);
  await show();
  fireEvent.click(screen.getAllByRole('button', { name: 'Stop module' })[0]);
  expect(screen.getByText(/3 routes and 1 domain/)).toBeInTheDocument();
});

test('Cancel changes nothing', async () => {
  await show();
  press('Stop module');
  confirm('Cancel');
  expect(screen.queryByTestId('confirm-module')).not.toBeInTheDocument();
  expect(stop).not.toHaveBeenCalled();
});

test('Allow again says that it goes live at once', async () => {
  allow.mockResolvedValue(undefined);
  list.mockResolvedValue([STOPPED]);
  await show();
  press('Allow again');
  expect(screen.getByText(/live again at once, without approval/)).toBeInTheDocument();
  list.mockResolvedValue([MODULE]);
  confirm('Allow again');
  await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('The module is allowed again.'));
  expect(allow).toHaveBeenCalledWith('p1', 't1', SHA);
});

test('a stopped file that nothing uses any more is still listed', async () => {
  list.mockResolvedValue([{ ...STOPPED, url: undefined, routes: [], domains: [] }]);
  await show();
  expect(screen.getByText(SHA)).toBeInTheDocument();
  expect(screen.getByText('Nothing uses this file.')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Allow again' })).toBeInTheDocument();
});

test('a partial failure lists the policies and can be tried again', async () => {
  stop.mockRejectedValueOnce({ response: { status: 502, data: { error: 'Some policies still run the module.', policies: ['ns1/users-eep'] } } });
  await show();
  press('Stop module');
  list.mockResolvedValue([STOPPED]);
  confirm('Stop module');
  const alert = await screen.findByRole('alert');
  expect(alert).toHaveTextContent('Some policies still run the module.');
  expect(alert).toHaveTextContent('ns1/users-eep');
  // It is already marked as stopped, so its own button now says "Allow again".
  stop.mockResolvedValue(undefined);
  press('Try again');
  await waitFor(() => expect(stop).toHaveBeenCalledTimes(2));
  await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
});
