import { domainsApi } from './domains';
import apiClient from './client';

jest.mock('./client');

test('attachCertificate PUTs certificateId', async () => {
  (apiClient.put as jest.Mock).mockResolvedValue({ data: { id: 'd1' } });
  await domainsApi.attachCertificate('p1', 'd1', 'c1');
  expect(apiClient.put).toHaveBeenCalledWith('/projects/p1/domains/d1/certificate', { certificateId: 'c1' });
});

test('detachCertificate DELETEs', async () => {
  (apiClient.delete as jest.Mock).mockResolvedValue({ data: { id: 'd1' } });
  await domainsApi.detachCertificate('p1', 'd1');
  expect(apiClient.delete).toHaveBeenCalledWith('/projects/p1/domains/d1/certificate');
});

test('updateSettings returns save warnings', async () => {
  (apiClient.put as jest.Mock).mockResolvedValue({ data: { settings: {}, warnings: ['w1'] } });
  const result = await domainsApi.updateSettings('p1', 'd1', {});
  expect(apiClient.put).toHaveBeenCalledWith('/projects/p1/domains/d1/settings', {});
  expect(result?.warnings).toEqual(['w1']);
});

test('updateSettings returns null when there are no settings', async () => {
  (apiClient.put as jest.Mock).mockResolvedValue({ data: null });
  await expect(domainsApi.updateSettings('p1', 'd1', {})).resolves.toBeNull();
});

test('getEntrypoint GETs the domain entrypoint', async () => {
  const entrypoint = {
    hostname: 'app.example.com',
    ready: true,
    addresses: [{ value: '203.0.113.10', type: 'ip', recordType: 'A' }],
    mode: 'dedicated',
    status: 'active',
    statusMessage: '',
  };
  (apiClient.get as jest.Mock).mockResolvedValue({ data: entrypoint });
  const result = await domainsApi.getEntrypoint('p1', 'd1');
  expect(apiClient.get).toHaveBeenCalledWith('/projects/p1/domains/d1/entrypoint');
  expect(result).toEqual(entrypoint);
});
