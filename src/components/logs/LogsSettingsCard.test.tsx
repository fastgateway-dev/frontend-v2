import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { LogsSettingsCard } from './LogsSettingsCard';
import type { Project } from '@/types';

jest.mock('@/lib/api', () => ({ projectsApi: { update: jest.fn() } }));
jest.mock('@/lib/api/logs', () => ({ logsApi: { testConnection: jest.fn() } }));
import { projectsApi } from '@/lib/api';
import { logsApi } from '@/lib/api/logs';
const update = projectsApi.update as jest.Mock;

const saved = {
  id: 'p1', logsType: 'loki', logsEndpointUrl: 'https://loki.example', logsAuthType: 'bearer', logsLabelFilters: { cluster: 'prod' },
} as unknown as Project;
const show = (project: Project = saved) => render(<LogsSettingsCard project={project} onSaved={jest.fn()} />);
const save = () => userEvent.click(screen.getByRole('button', { name: 'Save log settings' }));
const setUrl = async (url: string) => {
  await userEvent.clear(screen.getByLabelText('Log system URL'));
  if (url) await userEvent.type(screen.getByLabelText('Log system URL'), url);
};

beforeEach(() => {
  jest.clearAllMocks();
  update.mockImplementation(async (_id, data) => ({ ...saved, ...data }));
});

test('saves without sending an unchanged token', async () => {
  show();
  await save();
  expect(await screen.findByText('Log settings saved')).toBeInTheDocument();
  expect(update.mock.calls[0][1]).toMatchObject({ logsType: 'loki', logsEndpointUrl: 'https://loki.example', logsLabelFilters: { cluster: 'prod' } });
  expect(update.mock.calls[0][1]).not.toHaveProperty('logsToken');
});

test('a new URL needs the token again', async () => {
  show();
  await setUrl('https://new.example');
  await save();
  expect(screen.getByRole('alert')).toHaveTextContent(/enter the token/i);
  expect(update).not.toHaveBeenCalled();
  await userEvent.type(screen.getByLabelText('Log system token'), 'tok');
  await save();
  expect(update.mock.calls[0][1]).toMatchObject({ logsEndpointUrl: 'https://new.example', logsToken: 'tok' });
});

test('Loki needs a label; VictoriaLogs only warns', async () => {
  show({ ...saved, logsAuthType: 'none', logsLabelFilters: {} } as Project);
  await save();
  expect(screen.getByRole('alert')).toHaveTextContent(/at least one label/i);
  await userEvent.selectOptions(screen.getByLabelText('Log system'), 'victorialogs');
  expect(screen.getByText(/without a filter/i)).toBeInTheDocument();
  await save();
  expect(update.mock.calls[0][1]).toMatchObject({ logsType: 'victorialogs', logsLabelFilters: {} });
});

test('VictoriaLogs accepts field names that Loki does not', async () => {
  show({ ...saved, logsLabelFilters: { 'kubernetes.pod_labels.k8s-app': 'envoy' } } as Project);
  await save();
  expect(screen.getByRole('alert')).toBeInTheDocument();
  expect(update).not.toHaveBeenCalled();
  await userEvent.selectOptions(screen.getByLabelText('Log system'), 'victorialogs');
  await save();
  expect(update).toHaveBeenCalled();
});

test('the test result shows its warning or error', async () => {
  show();
  (logsApi.testConnection as jest.Mock).mockResolvedValueOnce({ ok: true, warning: 'No Envoy access logs were found.' });
  await userEvent.click(screen.getByRole('button', { name: 'Test log system' }));
  expect(await screen.findByText(/No Envoy access logs/)).toBeInTheDocument();
  (logsApi.testConnection as jest.Mock).mockResolvedValueOnce({ ok: false, error: 'login refused' });
  await userEvent.click(screen.getByRole('button', { name: 'Test log system' }));
  expect(await screen.findByText(/login refused/)).toBeInTheDocument();
});

test('the test needs saved settings', () => {
  show({ id: 'p1' } as Project);
  expect(screen.getByRole('button', { name: 'Test log system' })).toBeDisabled();
});
