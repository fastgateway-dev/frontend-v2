import { ACCESS_LOG_JSON_DEFAULT, accessLogMissingFields, joinFields } from './observability-defaults';

test('the fields are checked the same way as the backend', () => {
  expect(accessLogMissingFields(ACCESS_LOG_JSON_DEFAULT)).toEqual([]);
  expect(accessLogMissingFields({})).toEqual([]); // Envoy Gateway's own format
  expect(accessLogMissingFields({ ':authority': '%REQ(:authority)%', response_code: '%RESPONSE_CODE%', route_name: '%ROUTE_NAME%' })).toEqual([]);
  expect(accessLogMissingFields({ status: '%RESPONSE_CODE%' })).toEqual([':authority', 'response_code', 'route_name']);
  expect(accessLogMissingFields({ ':authority': '%REQ(:AUTHORITY)%', response_code: '%RESPONSE_CODE%', route_name: '%UPSTREAM_CLUSTER%' })).toEqual(['route_name']);
});

test('fields are joined as a sentence', () => {
  expect(joinFields(['a'])).toBe('a');
  expect(joinFields(['a', 'b'])).toBe('a and b');
  expect(joinFields(['a', 'b', 'c'])).toBe('a, b and c');
});
