import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AccessLogsCard } from './AccessLogsCard';
import { ACCESS_LOG_JSON_DEFAULT, defaultAccessLog } from './observability-defaults';

const sink = { type: 'file' as const, file: { path: '/dev/stdout' as const } };

test('the recommended format has what the Logs tab needs', () => {
  expect(ACCESS_LOG_JSON_DEFAULT).toMatchObject({
    route_name: '%ROUTE_NAME%',
    ':authority': '%REQ(:AUTHORITY)%',
    response_code: '%RESPONSE_CODE%',
  });
});

test('a template with an older JSON preset can be moved to the current one', async () => {
  const onChange = jest.fn();
  render(<AccessLogsCard value={{ format: { type: 'json', json: { path: '%REQ(:PATH)%' } }, sink }} onChange={onChange} />);
  expect(screen.getByDisplayValue('Custom JSON')).toBeInTheDocument();
  await userEvent.selectOptions(screen.getByDisplayValue('Custom JSON'), 'json-recommended');
  expect(onChange).toHaveBeenCalledWith({ format: { type: 'json', json: ACCESS_LOG_JSON_DEFAULT }, sink });
});

test('the recommended format is recognised in any order', () => {
  const json = Object.fromEntries(Object.entries(ACCESS_LOG_JSON_DEFAULT).reverse());
  render(<AccessLogsCard value={{ ...defaultAccessLog(), format: { type: 'json', json } }} onChange={jest.fn()} />);
  expect(screen.getByDisplayValue('JSON (recommended)')).toBeInTheDocument();
});

const OLD_PRESET = {
  start_time: '%START_TIME%', method: '%REQ(:METHOD)%', path: '%REQ(X-ENVOY-ORIGINAL-PATH?:PATH)%', protocol: '%PROTOCOL%',
  status: '%RESPONSE_CODE%', response_flags: '%RESPONSE_FLAGS%', duration: '%DURATION%', upstream_cluster: '%UPSTREAM_CLUSTER%',
  request_id: '%REQ(X-REQUEST-ID)%', user_agent: '%REQ(USER-AGENT)%',
};

test('the earlier recommended format says to choose the current one', () => {
  render(<AccessLogsCard value={{ format: { type: 'json', json: OLD_PRESET }, sink }} onChange={jest.fn()} />);
  expect(screen.getByRole('note')).toHaveTextContent(
    'This is an earlier version of “JSON (recommended)”. It doesn’t have :authority, response_code and route_name, ' +
      'so the Logs tabs of routes and domains can’t show these requests. Choose “JSON (recommended)” to update it, then redeploy the gateways.',
  );
});

test('a custom JSON format names the fields the Logs tabs need', () => {
  const json = { ...ACCESS_LOG_JSON_DEFAULT };
  delete json.route_name;
  render(<AccessLogsCard value={{ format: { type: 'json', json }, sink }} onChange={jest.fn()} />);
  expect(screen.getByRole('note')).toHaveTextContent(
    'This format doesn’t have route_name, so the Logs tabs of routes and domains can’t show these requests. Add it, or choose “JSON (recommended)”.',
  );
});

test('a text format says the Logs tabs read only JSON', () => {
  render(<AccessLogsCard value={{ format: { type: 'text', text: '%START_TIME%' }, sink }} onChange={jest.fn()} />);
  expect(screen.getByRole('note')).toHaveTextContent(
    'The Logs tabs of routes and domains read only JSON. Choose “JSON (recommended)” to see these requests there.',
  );
});

test.each([
  ['the recommended format', { type: 'json' as const, json: ACCESS_LOG_JSON_DEFAULT }],
  ['an empty custom JSON, which means Envoy Gateway’s own format', { type: 'json' as const, json: {} }],
  ['a custom JSON with the fields', { type: 'json' as const, json: { route_name: '%ROUTE_NAME%', ':authority': '%REQ(:authority)%', response_code: '%RESPONSE_CODE%' } }],
  ['access logs turned off', { type: 'disabled' as const }],
])('%s has no note', (_, format) => {
  render(<AccessLogsCard value={{ format, sink }} onChange={jest.fn()} />);
  expect(screen.queryByRole('note')).not.toBeInTheDocument();
});
