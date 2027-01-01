import { act, render, screen, waitFor, fireEvent, within } from '@testing-library/react';
import { L4RouteForm } from './L4RouteForm';

const push = jest.fn();
jest.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));
jest.mock('@/lib/api', () => ({
  streamsApi: {
    get: jest.fn(),
    listRoutes: jest.fn(),
    createRoute: jest.fn(),
    updateRoute: jest.fn(),
    getRoute: jest.fn(),
    previewCreateRoute: jest.fn(),
    previewUpdateRoute: jest.fn(),
    getEntrypoint: jest.fn(),
  },
  permissionsApi: { getProjectPermissions: jest.fn() },
  projectTeamsApi: { listMyTeams: jest.fn() },
  projectNamespacesApi: { list: jest.fn() },
  kubernetesApi: { listServices: jest.fn() },
  projectsApi: { getCapabilities: jest.fn() },
}));
import {
  streamsApi,
  permissionsApi,
  projectTeamsApi,
  projectNamespacesApi,
  kubernetesApi,
  projectsApi,
} from '@/lib/api';

const ROUTE = {
  id: 'r1', name: 'db', description: 'pg', teamId: 't1', protocol: 'tcp', status: 'active',
  config: { matches: [], listenerPort: 5432, backends: [{ type: 'kubernetes', namespace: 'ns', service: 'pg', port: 5432, weight: 100 }] },
};

// 5432/TCP is used by route r1; the rest are free.
const CLAIMS = [
  { transport: 'TCP', port: 5432 },
  { transport: 'TCP', port: 6379 },
  { transport: 'TCP', port: 6380 },
  { transport: 'UDP', port: 53 },
  { transport: 'UDP', port: 5353 },
];

const CAPS = { rateLimitAvailable: true, udpClientIPRulesAvailable: true, envoyGatewayVersionKnown: true };

const optionLabels = () => within(screen.getByLabelText('Listener Port')).getAllByRole('option').map((o) => o.textContent);

beforeEach(() => {
  jest.resetAllMocks();
  (projectsApi.getCapabilities as jest.Mock).mockResolvedValue(CAPS);
  (streamsApi.get as jest.Mock).mockResolvedValue({
    id: 's1',
    name: 'pg-stream',
    gatewayTemplateId: 'gt1',
    ports: CLAIMS,
  });
  (streamsApi.listRoutes as jest.Mock).mockResolvedValue({
    data: [{ id: 'r1', name: 'db', protocol: 'tcp', status: 'active', config: { listenerPort: 5432 } }],
  });
  (streamsApi.getRoute as jest.Mock).mockResolvedValue(ROUTE);
  (streamsApi.getEntrypoint as jest.Mock).mockResolvedValue({ ports: [] });
  (streamsApi.previewCreateRoute as jest.Mock).mockResolvedValue({ proposedYaml: 'kind: TCPRoute\nname: web' });
  (streamsApi.previewUpdateRoute as jest.Mock).mockResolvedValue({
    currentYaml: 'kind: TCPRoute\nport: 5432',
    proposedYaml: 'kind: TCPRoute\nport: 5433',
  });
  (permissionsApi.getProjectPermissions as jest.Mock).mockResolvedValue({ canManageDomains: true });
  (projectTeamsApi.listMyTeams as jest.Mock).mockResolvedValue([{ team: { id: 't1', name: 'Team' } }]);
  (projectNamespacesApi.list as jest.Mock).mockResolvedValue([{ namespace: 'ns', referenceGrantCreated: true }]);
  (kubernetesApi.listServices as jest.Mock).mockResolvedValue([
    { name: 'pg', namespace: 'ns', ports: [{ name: 'p', port: 5432, protocol: 'TCP' }] },
  ]);
});

const tab = (name: RegExp) => fireEvent.click(screen.getByRole('tab', { name }));

const renderCreate = async () => {
  render(<L4RouteForm projectId="p1" streamId="s1" />);
  await screen.findByLabelText('Name');
  await waitFor(() => expect(kubernetesApi.listServices).toHaveBeenCalledWith('p1', 'ns'));
};

// Fills Basic Info, then picks the backend service; ends on the Backends tab.
const fillValid = async (port: string) => {
  fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'web' } });
  fireEvent.change(screen.getByLabelText('Listener Port'), { target: { value: port } });
  tab(/^Backends/);
  await screen.findByRole('option', { name: 'pg' });
  fireEvent.change(screen.getByLabelText('Service'), { target: { value: 'pg' } });
};

const submitFromPreview = async (label = 'Create Route') => {
  tab(/^Preview/);
  await waitFor(() => expect(screen.queryByText('Generating preview…')).not.toBeInTheDocument());
  // act(async) lets the submit's trailing state updates (setIsSubmitting in `finally`) flush inside the test.
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: label }));
  });
};

test('lays the form out in four tabs and starts on Basic Info', async () => {
  await renderCreate();
  expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(['Basic Info', 'Backends', 'Traffic Policy', 'Preview']);
  expect(screen.getByLabelText('Listener Port')).toBeInTheDocument();
  expect(screen.queryByLabelText('Service')).not.toBeInTheDocument();
  expect(screen.queryByLabelText('Enable load balancer')).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Create Route' })).not.toBeInTheDocument();
});

test('gates policy sections by protocol', async () => {
  await renderCreate();
  tab(/^Traffic Policy/);
  expect(screen.getByLabelText('Enable circuit breaker')).toBeInTheDocument();
  expect(screen.getByLabelText('Enable health check')).toBeInTheDocument();
  expect(screen.getByLabelText('Enable load balancer')).toBeInTheDocument();
  tab(/^Basic Info/);
  fireEvent.click(screen.getByRole('radio', { name: 'UDP' }));
  tab(/^Traffic Policy/);
  expect(screen.queryByLabelText('Enable circuit breaker')).not.toBeInTheDocument();
  expect(screen.queryByLabelText('Enable health check')).not.toBeInTheDocument();
  expect(screen.getByLabelText('Enable load balancer')).toBeInTheDocument();
  expect(screen.getByTestId('udp-policy-note')).toBeInTheDocument();
});

test('lists the stream\'s free claims for the protocol as port/transport options', async () => {
  await renderCreate();
  expect(screen.getByLabelText('Listener Port').tagName).toBe('SELECT');
  expect(optionLabels()).toEqual(['Select...', '6379/TCP', '6380/TCP']);
  fireEvent.click(screen.getByRole('radio', { name: 'UDP' }));
  expect(optionLabels()).toEqual(['Select...', '53/UDP', '5353/UDP']);
});

test('switching protocol clears a selection the new protocol does not offer', async () => {
  await renderCreate();
  fireEvent.change(screen.getByLabelText('Listener Port'), { target: { value: '6379' } });
  expect(screen.getByLabelText('Listener Port')).toHaveValue('6379');
  fireEvent.click(screen.getByRole('radio', { name: 'UDP' }));
  expect(screen.getByLabelText('Listener Port')).toHaveValue('');
  fireEvent.click(screen.getByRole('radio', { name: 'TCP' }));
  expect(screen.getByLabelText('Listener Port')).toHaveValue('');
});

describe('free claims also honour the entry point (pending approvals, deployed ports)', () => {
  const owner = (port: number, routeId: string, extra: Record<string, unknown> = {}) => ({
    transport: 'TCP',
    port,
    owner: { kind: 'stream', streamId: 's1', streamName: 'pg-stream', routeId, routeName: routeId, ...extra },
  });
  const CLAIMS_3 = [
    { transport: 'TCP', port: 5432 },
    { transport: 'TCP', port: 5433 },
    { transport: 'TCP', port: 6379 },
  ];
  beforeEach(() => {
    (streamsApi.get as jest.Mock).mockResolvedValue({ id: 's1', name: 'pg-stream', gatewayTemplateId: 'gt1', ports: CLAIMS_3 });
  });

  test("another route's pending update to a port keeps it out of the list", async () => {
    // Route row still on 5432; its pending update (5433) is only in the entry point.
    (streamsApi.getEntrypoint as jest.Mock).mockResolvedValue({
      ports: [owner(5432, 'r1'), owner(5433, 'r1', { pending: true })],
    });
    await renderCreate();
    expect(streamsApi.getEntrypoint).toHaveBeenCalledWith('p1', 's1');
    expect(optionLabels()).toEqual(['Select...', '6379/TCP']);
  });

  test('a route approved but not deployed still holds its deployed port', async () => {
    // Route row already moved to 5433; the old 5432 is still deployed.
    (streamsApi.listRoutes as jest.Mock).mockResolvedValue({
      data: [{ id: 'r1', name: 'db', protocol: 'tcp', status: 'active', config: { listenerPort: 5433 } }],
    });
    (streamsApi.getEntrypoint as jest.Mock).mockResolvedValue({
      ports: [owner(5432, 'r1', { status: 'pending_deploy' })],
    });
    await renderCreate();
    expect(optionLabels()).toEqual(['Select...', '6379/TCP']);
  });

  test('falls back to the route rows when the entry point fails to load', async () => {
    (streamsApi.getEntrypoint as jest.Mock).mockRejectedValue({ response: { status: 500 } });
    await renderCreate();
    expect(optionLabels()).toEqual(['Select...', '5433/TCP', '6379/TCP']);
  });

  test("editing a route keeps its own claims selectable, but not another route's", async () => {
    (streamsApi.getEntrypoint as jest.Mock).mockResolvedValue({
      ports: [owner(5432, 'r1'), owner(5433, 'r1', { pending: true }), owner(6379, 'r2')],
    });
    render(<L4RouteForm projectId="p1" streamId="s1" routeId="r1" />);
    expect(await screen.findByLabelText('Name')).toHaveValue('db');
    expect(optionLabels()).toEqual(['Select...', '5432/TCP', '5433/TCP']);
    expect(screen.getByLabelText('Listener Port')).toHaveValue('5432');
  });
});

describe('no free claim on the protocol', () => {
  const NO_FREE = 'All of this stream\'s TCP ports are in use. Claim another port on the stream.';
  beforeEach(() => {
    (streamsApi.get as jest.Mock).mockResolvedValue({
      id: 's1', name: 'pg-stream', gatewayTemplateId: 'gt1', ports: [{ transport: 'TCP', port: 5432 }],
    });
  });

  test('links to the stream for users who can manage it, and blocks Next', async () => {
    await renderCreate();
    expect(await screen.findByText(/All of this stream's TCP ports are in use\./)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Claim another port on the stream.' })).toHaveAttribute(
      'href',
      '/projects/p1/streams/s1'
    );
    expect(screen.getByTestId('no-free-ports')).toHaveTextContent(NO_FREE);
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'web' } });
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(await screen.findByTestId('tab-error-basic')).toBeInTheDocument();
    expect(screen.getByLabelText('Listener Port')).toBeInTheDocument();
  });

  test('is plain text without canManageDomains', async () => {
    (permissionsApi.getProjectPermissions as jest.Mock).mockResolvedValue({ canManageDomains: false });
    await renderCreate();
    expect(await screen.findByTestId('no-free-ports')).toHaveTextContent(NO_FREE);
    expect(screen.queryByRole('link', { name: /Claim another port/ })).not.toBeInTheDocument();
  });

  test('uses the UDP wording when every UDP claim is in use', async () => {
    (streamsApi.get as jest.Mock).mockResolvedValue({
      id: 's1', name: 'pg-stream', gatewayTemplateId: 'gt1',
      ports: [{ transport: 'TCP', port: 5432 }, { transport: 'UDP', port: 53 }],
    });
    (streamsApi.listRoutes as jest.Mock).mockResolvedValue({
      data: [{ id: 'r2', name: 'dns', protocol: 'udp', status: 'active', config: { listenerPort: 53 } }],
    });
    await renderCreate();
    fireEvent.click(screen.getByRole('radio', { name: 'UDP' }));
    expect(screen.getByTestId('no-free-ports')).toHaveTextContent(
      "All of this stream's UDP ports are in use. Claim another port on the stream."
    );
  });

  test('a stream with no claims at all says so, with the same link rule', async () => {
    (streamsApi.get as jest.Mock).mockResolvedValue({ id: 's1', name: 'pg-stream', gatewayTemplateId: 'gt1', ports: [] });
    await renderCreate();
    expect(await screen.findByTestId('no-free-ports')).toHaveTextContent(
      'This stream has no ports claimed. Claim a port on the stream.'
    );
    expect(screen.getByRole('link', { name: 'Claim a port on the stream.' })).toHaveAttribute(
      'href',
      '/projects/p1/streams/s1'
    );
    expect(screen.queryByText(/ports are in use/)).not.toBeInTheDocument();
  });

  test('a stream with no claims is plain text without canManageDomains', async () => {
    (streamsApi.get as jest.Mock).mockResolvedValue({ id: 's1', name: 'pg-stream', gatewayTemplateId: 'gt1', ports: [] });
    (permissionsApi.getProjectPermissions as jest.Mock).mockResolvedValue({ canManageDomains: false });
    await renderCreate();
    expect(await screen.findByTestId('no-free-ports')).toHaveTextContent(
      'This stream has no ports claimed. Claim a port on the stream.'
    );
    expect(screen.queryByRole('link', { name: /Claim a port/ })).not.toBeInTheDocument();
  });

  test('a stream with claims on the other transport only says it has none on this one', async () => {
    await renderCreate();
    fireEvent.click(screen.getByRole('radio', { name: 'UDP' }));
    expect(screen.getByTestId('no-free-ports')).toHaveTextContent(
      'This stream has no UDP ports claimed. Claim a port on the stream.'
    );
    expect(screen.getByRole('link', { name: 'Claim a port on the stream.' })).toHaveAttribute(
      'href',
      '/projects/p1/streams/s1'
    );
    expect(screen.queryByText(/ports are in use/)).not.toBeInTheDocument();
  });

  test('the no-claims-on-this-transport copy is plain text without canManageDomains, and says TCP for UDP-only streams', async () => {
    (permissionsApi.getProjectPermissions as jest.Mock).mockResolvedValue({ canManageDomains: false });
    (streamsApi.get as jest.Mock).mockResolvedValue({
      id: 's1', name: 'pg-stream', gatewayTemplateId: 'gt1', ports: [{ transport: 'UDP', port: 53 }],
    });
    await renderCreate();
    expect(await screen.findByTestId('no-free-ports')).toHaveTextContent(
      'This stream has no TCP ports claimed. Claim a port on the stream.'
    );
    expect(screen.queryByRole('link', { name: /Claim a port/ })).not.toBeInTheDocument();
  });

  test('is plain text when the permissions fetch fails', async () => {
    (permissionsApi.getProjectPermissions as jest.Mock).mockRejectedValue(new Error('boom'));
    await renderCreate();
    expect(await screen.findByTestId('no-free-ports')).toHaveTextContent(NO_FREE);
    expect(screen.queryByRole('link', { name: /Claim another port/ })).not.toBeInTheDocument();
  });

  test('blocks submit', async () => {
    await renderCreate();
    await fillValid('');
    await submitFromPreview();
    expect(await screen.findByTestId('tab-error-basic')).toBeInTheDocument();
    expect(streamsApi.createRoute).not.toHaveBeenCalled();
  });
});

test('Next checks only the current tab, then advances; Back returns', async () => {
  await renderCreate();
  fireEvent.click(screen.getByRole('button', { name: 'Next' }));
  expect(await screen.findByText('Name is required')).toBeInTheDocument();
  expect(screen.getByLabelText('Listener Port')).toBeInTheDocument();
  expect(screen.getByTestId('tab-error-basic')).toBeInTheDocument();
  expect(screen.queryByTestId('tab-error-backends')).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'web' } });
  fireEvent.change(screen.getByLabelText('Listener Port'), { target: { value: '6379' } });
  fireEvent.click(screen.getByRole('button', { name: 'Next' }));
  expect(await screen.findByLabelText('Service')).toBeInTheDocument();
  expect(screen.queryByTestId('tab-error-basic')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Back' }));
  expect(screen.getByLabelText('Name')).toHaveValue('web');
});

// Review Focus: the Next -> submit button swap must not submit the form.
// In a browser, React commits before the click's default action, so if the
// two buttons shared a DOM node the same click would submit. jsdom runs the
// default action first and cannot show that, so the guard is asserted
// directly: the submit button must be a different node from Next (distinct
// React keys), never Next re-typed in place.
test('stepping into Preview with Next does not submit the form', async () => {
  (streamsApi.createRoute as jest.Mock).mockResolvedValue({ id: 'r9' });
  await renderCreate();
  await fillValid('6379');
  fireEvent.click(screen.getByRole('button', { name: 'Next' }));
  expect(screen.getByLabelText('Enable load balancer')).toBeInTheDocument();
  const next = screen.getByRole('button', { name: 'Next' });
  fireEvent.click(next);
  expect(await screen.findByText('kind: TCPRoute')).toBeInTheDocument();
  const submit = screen.getByRole('button', { name: 'Create Route' });
  expect(submit).not.toBe(next);
  expect(next).not.toBeInTheDocument();
  expect(streamsApi.createRoute).not.toHaveBeenCalled();
});

test('blocks submit until a port is selected and returns to Basic Info', async () => {
  await renderCreate();
  await fillValid('');
  await submitFromPreview();
  expect(await screen.findAllByText('Select a listener port')).not.toHaveLength(0);
  expect(screen.getByTestId('tab-error-basic')).toBeInTheDocument();
  expect(streamsApi.createRoute).not.toHaveBeenCalled();
});

test('a submit with an incomplete backend jumps to Backends and flags it', async () => {
  await renderCreate();
  fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'web' } });
  fireEvent.change(screen.getByLabelText('Listener Port'), { target: { value: '6379' } });
  await submitFromPreview();
  expect(await screen.findByText('Namespace and service are required')).toBeInTheDocument();
  expect(screen.getByTestId('tab-error-backends')).toBeInTheDocument();
  expect(screen.queryByTestId('tab-error-basic')).not.toBeInTheDocument();
  expect(streamsApi.createRoute).not.toHaveBeenCalled();
});

test('submits listenerPort inside config and returns to the stream', async () => {
  (streamsApi.createRoute as jest.Mock).mockResolvedValue({ id: 'r9', name: 'web' });
  await renderCreate();
  await fillValid('6379');
  await submitFromPreview();
  await waitFor(() => expect(streamsApi.createRoute).toHaveBeenCalled());
  const [, , body] = (streamsApi.createRoute as jest.Mock).mock.calls[0];
  expect(body.config.listenerPort).toBe(6379);
  expect(body.protocol).toBe('tcp');
  expect(body.config.matches).toEqual([]);
  await waitFor(() => expect(push).toHaveBeenCalledWith('/projects/p1/streams/s1'));
});

test('shows the server 409 on the port field back on Basic Info', async () => {
  (streamsApi.createRoute as jest.Mock).mockRejectedValue({
    response: { status: 409, data: { error: 'listener port is already in use: TCP/6379' } },
  });
  await renderCreate();
  await fillValid('6379');
  await submitFromPreview();
  expect(await screen.findByText(/TCP\/6379/)).toBeInTheDocument();
  expect(screen.getByLabelText('Listener Port')).toBeInTheDocument();
  expect(screen.getByTestId('tab-error-basic')).toBeInTheDocument();
  expect(push).not.toHaveBeenCalled();
});

test('shows the server 400 "not claimed" on the port field back on Basic Info', async () => {
  (streamsApi.createRoute as jest.Mock).mockRejectedValue({
    response: { status: 400, data: { error: 'listener port TCP/6379 is not claimed by the stream' } },
  });
  await renderCreate();
  await fillValid('6379');
  await submitFromPreview();
  expect(await screen.findByText(/not claimed by the stream/)).toBeInTheDocument();
  expect(screen.getByLabelText('Listener Port')).toBeInTheDocument();
  expect(screen.getByTestId('tab-error-basic')).toBeInTheDocument();
  expect(push).not.toHaveBeenCalled();
});

test('another 400 stays a form-level error', async () => {
  (streamsApi.createRoute as jest.Mock).mockRejectedValue({
    response: { status: 400, data: { error: 'backend service not found' } },
  });
  await renderCreate();
  await fillValid('6379');
  await submitFromPreview();
  expect(await screen.findByText('backend service not found')).toBeInTheDocument();
  expect(screen.queryByTestId('tab-error-basic')).not.toBeInTheDocument();
});

test('Preview renders the proposed route and BackendTrafficPolicy from the server', async () => {
  (streamsApi.previewCreateRoute as jest.Mock).mockResolvedValue({
    proposedYaml: 'kind: TCPRoute\nname: web',
    proposedBackendTrafficPolicyYaml: 'kind: BackendTrafficPolicy\nname: web',
  });
  await renderCreate();
  await fillValid('6379');
  tab(/^Preview/);
  expect(await screen.findByText('kind: TCPRoute')).toBeInTheDocument();
  expect(screen.getByRole('heading', { name: 'TCPRoute' })).toBeInTheDocument();
  expect(screen.getByRole('heading', { name: 'BackendTrafficPolicy' })).toBeInTheDocument();
  expect(screen.getByText('kind: BackendTrafficPolicy')).toBeInTheDocument();
  const [p, s, body] = (streamsApi.previewCreateRoute as jest.Mock).mock.calls[0];
  expect([p, s]).toEqual(['p1', 's1']);
  expect(body).toMatchObject({ streamId: 's1', name: 'web', protocol: 'tcp', teamId: 't1', config: { listenerPort: 6379, matches: [] } });
});

test('a UDP route previews as UDPRoute', async () => {
  (streamsApi.previewCreateRoute as jest.Mock).mockResolvedValue({ proposedYaml: 'kind: UDPRoute' });
  await renderCreate();
  fireEvent.click(screen.getByRole('radio', { name: 'UDP' }));
  await fillValid('5353');
  tab(/^Preview/);
  expect(await screen.findByRole('heading', { name: 'UDPRoute' })).toBeInTheDocument();
  expect(screen.queryByRole('heading', { name: 'BackendTrafficPolicy' })).not.toBeInTheDocument();
});

test('Preview shows a server 400/409 inline', async () => {
  (streamsApi.previewCreateRoute as jest.Mock).mockRejectedValue({
    response: { status: 409, data: { error: 'listener port is already in use: TCP/6379' } },
  });
  await renderCreate();
  await fillValid('6379');
  tab(/^Preview/);
  expect(await screen.findByTestId('preview-error')).toHaveTextContent('listener port is already in use: TCP/6379');
  expect(streamsApi.createRoute).not.toHaveBeenCalled();
});

test('Preview asks for a listener port instead of calling the server', async () => {
  await renderCreate();
  tab(/^Preview/);
  expect(await screen.findByTestId('preview-error')).toHaveTextContent('Select a listener port');
  expect(streamsApi.previewCreateRoute).not.toHaveBeenCalled();
});

// Review Focus: a slow earlier preview must not overwrite a newer one.
test('ignores a stale preview response after the form changed', async () => {
  let resolveFirst: (v: unknown) => void = () => {};
  (streamsApi.previewCreateRoute as jest.Mock)
    .mockImplementationOnce(() => new Promise((resolve) => { resolveFirst = resolve; }))
    .mockResolvedValueOnce({ proposedYaml: 'kind: TCPRoute\nport: 6380' });
  await renderCreate();
  await fillValid('6379');
  tab(/^Preview/);
  tab(/^Basic Info/);
  fireEvent.change(screen.getByLabelText('Listener Port'), { target: { value: '6380' } });
  tab(/^Preview/);
  expect(await screen.findByText('port: 6380')).toBeInTheDocument();
  await act(async () => {
    resolveFirst({ proposedYaml: 'kind: TCPRoute\nport: 6379' });
  });
  expect(screen.queryByText('port: 6379')).not.toBeInTheDocument();
  expect(screen.getByText('port: 6380')).toBeInTheDocument();
});

test('edit keeps the route\'s own port selectable and selected', async () => {
  render(<L4RouteForm projectId="p1" streamId="s1" routeId="r1" />);
  expect(await screen.findByLabelText('Name')).toHaveValue('db');
  expect(optionLabels()).toEqual(['Select...', '5432/TCP', '6379/TCP', '6380/TCP']);
  expect(screen.getByLabelText('Listener Port')).toHaveValue('5432');
  expect(screen.getByRole('radio', { name: 'TCP' })).toBeDisabled();
});

test('edit previews the update diff and returns to the route detail page', async () => {
  (streamsApi.updateRoute as jest.Mock).mockResolvedValue({ id: 'r1' });
  render(<L4RouteForm projectId="p1" streamId="s1" routeId="r1" />);
  expect(await screen.findByLabelText('Name')).toHaveValue('db');
  expect(screen.getByRole('link', { name: /Back to Route/ })).toHaveAttribute('href', '/projects/p1/streams/s1/routes/r1');
  fireEvent.change(screen.getByLabelText('Listener Port'), { target: { value: '6380' } });
  tab(/^Preview/);
  expect(await screen.findByText('port: 5433')).toBeInTheDocument();
  expect(screen.getByText('port: 5432')).toBeInTheDocument();
  expect(streamsApi.previewUpdateRoute).toHaveBeenCalledWith(
    'p1', 's1', 'r1', expect.objectContaining({ config: expect.objectContaining({ listenerPort: 6380 }) })
  );
  fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }));
  await waitFor(() => expect(push).toHaveBeenCalledWith('/projects/p1/streams/s1/routes/r1'));
});

describe('client IP rules', () => {
  const RULES = { allow: ['10.0.0.0/8', '192.168.1.1'], deny: ['10.1.0.0/16'] };
  const UDP_ROUTE = {
    ...ROUTE,
    name: 'dns',
    protocol: 'udp',
    config: { ...ROUTE.config, listenerPort: 53, clientIPRules: RULES },
  };
  const allowed = () => screen.getByLabelText('Allowed CIDRs');
  const denied = () => screen.getByLabelText('Denied CIDRs');
  const capabilityOff = () =>
    (projectsApi.getCapabilities as jest.Mock).mockResolvedValue({ ...CAPS, udpClientIPRulesAvailable: false });

  const renderEdit = async () => {
    render(<L4RouteForm projectId="p1" streamId="s1" routeId="r1" />);
    await screen.findByLabelText('Name');
    tab(/^Traffic Policy/);
  };

  test('TCP is not gated by the UDP capability', async () => {
    capabilityOff();
    await renderEdit();
    expect(projectsApi.getCapabilities).toHaveBeenCalledWith('p1');
    expect(screen.getByTestId('client-ip-rules')).toBeInTheDocument();
    expect(allowed()).toBeEnabled();
    expect(denied()).toBeEnabled();
    expect(allowed()).not.toHaveAttribute('readonly');
    expect(screen.queryByTestId('eg110-gate-note')).not.toBeInTheDocument();
  });

  test('UDP without the capability disables both lists and says why', async () => {
    capabilityOff();
    await renderCreate();
    fireEvent.click(screen.getByRole('radio', { name: 'UDP' }));
    tab(/^Traffic Policy/);
    expect(allowed()).toBeDisabled();
    expect(denied()).toBeDisabled();
    expect(screen.getByTestId('eg110-gate-note')).toHaveTextContent('Needs Envoy Gateway 1.10 or later.');
    expect(screen.getByTestId('udp-policy-note')).toHaveTextContent(
      'UDP routes support load balancing and client IP rules. Circuit breaker and health checks do not apply to datagrams.'
    );
  });

  test('UDP saved rules stay read-only without the capability and are still sent', async () => {
    capabilityOff();
    (streamsApi.getRoute as jest.Mock).mockResolvedValue(UDP_ROUTE);
    (streamsApi.updateRoute as jest.Mock).mockResolvedValue({ id: 'r1' });
    await renderEdit();
    for (const box of [allowed(), denied()]) {
      expect(box).toBeEnabled();
      expect(box).toHaveAttribute('readonly');
    }
    expect(allowed()).toHaveValue('10.0.0.0/8\n192.168.1.1');
    expect(denied()).toHaveValue('10.1.0.0/16');
    await submitFromPreview('Save Changes');
    const [, , , body] = (streamsApi.updateRoute as jest.Mock).mock.calls[0];
    expect(body.config.clientIPRules).toEqual(RULES);
  });

  test('Clear removes both saved UDP lists as one value without the capability', async () => {
    capabilityOff();
    (streamsApi.getRoute as jest.Mock).mockResolvedValue(UDP_ROUTE);
    (streamsApi.updateRoute as jest.Mock).mockResolvedValue({ id: 'r1' });
    await renderEdit();
    const section = within(screen.getByTestId('client-ip-rules'));
    expect(section.getAllByRole('button', { name: 'Clear client IP rules' })).toHaveLength(1);
    expect(section.queryByRole('button', { name: 'Clear' })).not.toBeInTheDocument();
    fireEvent.click(section.getByRole('button', { name: 'Clear client IP rules' }));
    for (const box of [allowed(), denied()]) {
      expect(box).toHaveValue('');
      expect(box).toBeDisabled();
    }
    await submitFromPreview('Save Changes');
    const [, , , body] = (streamsApi.updateRoute as jest.Mock).mock.calls[0];
    expect('clientIPRules' in body.config).toBe(false);
  });

  test('Clear also removes the list errors', async () => {
    capabilityOff();
    (streamsApi.getRoute as jest.Mock).mockResolvedValue({
      ...UDP_ROUTE,
      config: { ...UDP_ROUTE.config, clientIPRules: { allow: ['nope'] } },
    });
    await renderEdit();
    await submitFromPreview('Save Changes');
    expect(screen.getByText('"nope" is not an IP address or CIDR')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Clear client IP rules' }));
    expect(screen.queryByText('"nope" is not an IP address or CIDR')).not.toBeInTheDocument();
    expect(screen.queryByTestId('tab-error-policy')).not.toBeInTheDocument();
  });

  test('a new TCP route sends the typed rules', async () => {
    (streamsApi.createRoute as jest.Mock).mockResolvedValue({ id: 'r9' });
    await renderCreate();
    await fillValid('6379');
    tab(/^Traffic Policy/);
    fireEvent.change(allowed(), { target: { value: '10.0.0.0/8' } });
    await submitFromPreview();
    const [, , body] = (streamsApi.createRoute as jest.Mock).mock.calls[0];
    expect(body.config.clientIPRules).toEqual({ allow: ['10.0.0.0/8'] });
  });

  test('an invalid entry blocks submit and is reported on the Traffic Policy tab', async () => {
    await renderCreate();
    await fillValid('6379');
    tab(/^Traffic Policy/);
    fireEvent.change(allowed(), { target: { value: 'nope' } });
    await submitFromPreview();
    expect(screen.getByText('"nope" is not an IP address or CIDR')).toBeInTheDocument();
    expect(screen.getByTestId('tab-error-policy')).toBeInTheDocument();
    expect(allowed()).toHaveValue('nope');
    expect(streamsApi.createRoute).not.toHaveBeenCalled();
  });
});

// Kept last: the success-with-warnings path schedules a delayed redirect.
test('renders backend-returned warnings after a successful submit', async () => {
  (streamsApi.createRoute as jest.Mock).mockResolvedValue({ id: 'r9', name: 'web', warnings: ['mixed protocol LB notice'] });
  await renderCreate();
  await fillValid('6379');
  await submitFromPreview();
  expect(await screen.findByTestId('submit-warnings')).toHaveTextContent('mixed protocol LB notice');
});
