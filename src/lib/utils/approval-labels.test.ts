import { approvalContextLabel, diffSectionTitles } from './approval-labels';

test('approvalContextLabel: stream for L4, domain for L7, nothing otherwise', () => {
  expect(approvalContextLabel({ streamName: 'tcp-stream' })).toBe('Stream: tcp-stream');
  expect(approvalContextLabel({ domainName: 'api.example.com' })).toBe('api.example.com');
  expect(approvalContextLabel({ streamName: 'tcp-stream', domainName: 'x' })).toBe('Stream: tcp-stream');
  expect(approvalContextLabel({})).toBeNull();
});

test('diffSectionTitles follow routeKind; older backends default to HTTPRoute', () => {
  expect(diffSectionTitles('TCPRoute')).toEqual({
    route: 'TCPRoute Changes',
    backendTrafficPolicy: 'BackendTrafficPolicy Changes',
    securityPolicy: 'SecurityPolicy Changes (Client IP rules)',
  });
  expect(diffSectionTitles('UDPRoute').route).toBe('UDPRoute Changes');
  expect(diffSectionTitles('GRPCRoute')).toEqual({
    route: 'GRPCRoute Changes',
    backendTrafficPolicy: 'BackendTrafficPolicy Changes (Compression)',
    securityPolicy: 'SecurityPolicy Changes (CORS)',
  });
  expect(diffSectionTitles(undefined)).toEqual({
    route: 'HTTPRoute Changes',
    backendTrafficPolicy: 'BackendTrafficPolicy Changes (Compression)',
    securityPolicy: 'SecurityPolicy Changes (CORS)',
  });
});

test('diffSectionTitles: the SecurityPolicy of a stream route holds client IP rules, not CORS', () => {
  expect(diffSectionTitles('TCPRoute').securityPolicy).toBe('SecurityPolicy Changes (Client IP rules)');
  expect(diffSectionTitles('UDPRoute').securityPolicy).toBe('SecurityPolicy Changes (Client IP rules)');
  expect(diffSectionTitles('HTTPRoute').securityPolicy).toBe('SecurityPolicy Changes (CORS)');
  expect(diffSectionTitles(undefined).securityPolicy).toBe('SecurityPolicy Changes (CORS)');
});
