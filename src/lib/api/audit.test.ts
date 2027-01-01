import { auditApi } from './audit';
import apiClient from './client';

jest.mock('./client');

const client = apiClient as jest.Mocked<typeof apiClient>;
const page = { data: [], pagination: { page: 1, limit: 20, total: 0, totalPages: 0 } };
const filters = { resourceType: 'user', action: 'sign_in', userId: 'u1' };

beforeEach(() => jest.resetAllMocks());

test.each([
  ['a project', '/projects/p1/audit', auditApi.list.bind(null, 'p1'), auditApi.export.bind(null, 'p1'), auditApi.cleanup.bind(null, 'p1')],
  ['the system', '/settings/audit', auditApi.listSystem, auditApi.exportSystem, auditApi.cleanupSystem],
])('the calls for the log of %s', async (_, path, list, exportCsv, cleanup) => {
  client.get.mockResolvedValueOnce({ data: page });
  expect(await list(2, 50, 'user', 'sign_in', 'u1')).toEqual(page);
  expect(client.get).toHaveBeenLastCalledWith(path, { params: { page: 2, limit: 50, ...filters } });

  client.get.mockResolvedValueOnce({ data: page });
  await list();
  expect(client.get).toHaveBeenLastCalledWith(path, { params: { page: 1, limit: 20 } });

  const csv = new Blob(['a'], { type: 'text/csv; charset=utf-8' });
  client.get.mockResolvedValueOnce({ data: csv });
  expect(await exportCsv('user', 'sign_in', 'u1')).toBe(csv);
  expect(client.get).toHaveBeenLastCalledWith(`${path}/export`, {
    params: filters,
    headers: { Accept: 'text/csv' },
    responseType: 'blob',
  });

  const result = { deleted: 3, message: 'Deleted 3' };
  client.delete.mockResolvedValueOnce({ data: result });
  expect(await cleanup(30)).toEqual(result);
  expect(client.delete).toHaveBeenLastCalledWith(`${path}/cleanup`, { data: { days: 30 } });
});

// An access proxy whose own login has expired answers 200 with its login page.
test('refuses an answer that is not from the server', async () => {
  const html = '<html>Log in</html>';
  client.delete.mockResolvedValue({ data: html });
  await expect(auditApi.cleanupSystem(30)).rejects.toThrow();
  client.get.mockResolvedValue({ data: html });
  await expect(auditApi.listSystem()).rejects.toThrow();
  client.get.mockResolvedValue({ data: new Blob([html], { type: 'text/html' }) });
  await expect(auditApi.exportSystem()).rejects.toThrow();
});
