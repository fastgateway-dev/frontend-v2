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
