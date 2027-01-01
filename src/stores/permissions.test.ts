import { usePermissionsStore } from './permissions';
import { permissionsApi } from '@/lib/api';

jest.mock('@/lib/api', () => ({ permissionsApi: { getProjectPermissions: jest.fn() } }));

const getProjectPermissions = permissionsApi.getProjectPermissions as jest.Mock;
const store = () => usePermissionsStore.getState();

beforeEach(() => {
  jest.resetAllMocks();
  store().clearCache();
});

it('an answer from before clearCache does not come back into the cache', async () => {
  let answer!: (permissions: unknown) => void;
  getProjectPermissions.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
  const old = store().fetchPermissions('p1');

  store().clearCache();
  getProjectPermissions.mockResolvedValueOnce({ isOwner: false });
  const current = store().fetchPermissions('p1');
  answer({ isOwner: true });
  await Promise.all([old, current]);

  expect(store().permissionsCache).toEqual({ p1: { isOwner: false } });
  expect(store().isLoading.p1).toBe(false);
});

it('a late answer does not end the loading state of a newer request', async () => {
  let answer!: (permissions: unknown) => void;
  getProjectPermissions.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
  const old = store().fetchPermissions('p1');
  store().clearCache();
  getProjectPermissions.mockReturnValueOnce(new Promise(() => {}));
  void store().fetchPermissions('p1');

  answer({ isOwner: true });
  await old;

  expect(store().permissionsCache).toEqual({});
  expect(store().isLoading.p1).toBe(true);
});
