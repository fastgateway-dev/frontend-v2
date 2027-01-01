import {
  buildHealthCheck,
  validateHealthCheckHostname,
  type HealthCheckFormState,
} from './route-health-check';

const base: HealthCheckFormState = {
  enabled: true,
  activeEnabled: true,
  activeType: 'HTTP',
  timeout: '',
  interval: '',
  unhealthyThreshold: '',
  healthyThreshold: '',
  httpPath: '',
  httpMethod: '',
  httpExpectedStatuses: [],
  httpProtocol: '',
  tcpSendText: '',
  tcpReceiveText: '',
  grpcService: '',
  grpcHostname: '',
  disableConnectionReuse: false,
  passiveEnabled: false,
  passiveConsecutiveGatewayErrors: '',
  passiveConsecutive5xxErrors: '',
  passiveInterval: '',
  passiveBaseEjectionTime: '',
  panicThreshold: '',
};

describe('buildHealthCheck', () => {
  it('matches the payload built before the helper', () => {
    const expected = { active: { type: 'HTTP', http: { path: '/healthz' } } };
    expect(buildHealthCheck(base)).toEqual(expected);
    expect(buildHealthCheck({ ...base, httpMethod: 'GET' })).toStrictEqual(expected);
  });

  it('builds every existing field', () => {
    expect(
      buildHealthCheck({
        ...base,
        timeout: '2s',
        interval: '5s',
        unhealthyThreshold: '4',
        healthyThreshold: '2',
        httpPath: '/ready',
        httpMethod: 'HEAD',
        httpExpectedStatuses: [200, 204],
        passiveEnabled: true,
        passiveConsecutiveGatewayErrors: '3',
        passiveInterval: '10s',
        passiveBaseEjectionTime: '30s',
        panicThreshold: '50',
      })
    ).toStrictEqual({
      active: {
        type: 'HTTP',
        timeout: '2s',
        interval: '5s',
        unhealthyThreshold: 4,
        healthyThreshold: 2,
        http: { path: '/ready', method: 'HEAD', expectedStatuses: [200, 204] },
      },
      passive: { consecutiveGatewayErrors: 3, interval: '10s', baseEjectionTime: '30s' },
      panicThreshold: 50,
    });
  });

  it('builds TCP payloads and a gRPC service', () => {
    expect(
      buildHealthCheck({ ...base, activeType: 'TCP', tcpSendText: 'ping', tcpReceiveText: 'pong' })?.active
    ).toStrictEqual({
      type: 'TCP',
      tcp: { send: { type: 'Text', text: 'ping' }, receive: { type: 'Text', text: 'pong' } },
    });
    expect(buildHealthCheck({ ...base, activeType: 'GRPC', grpcService: 'svc' })?.active?.grpc).toStrictEqual({
      service: 'svc',
    });
  });

  it('returns undefined when disabled or empty', () => {
    expect(buildHealthCheck({ ...base, enabled: false })).toBeUndefined();
    expect(buildHealthCheck({ ...base, activeEnabled: false })).toBeUndefined();
    expect(buildHealthCheck({ ...base, activeEnabled: false, passiveEnabled: true })).toBeUndefined();
  });

  it('sends the HTTP protocol only when set', () => {
    expect(buildHealthCheck({ ...base, httpProtocol: 'HTTP1' })?.active?.http?.protocol).toBe('HTTP1');
    expect('protocol' in buildHealthCheck(base)!.active!.http!).toBe(false);
  });

  it('sends disableConnectionReuse only when true', () => {
    expect(buildHealthCheck({ ...base, disableConnectionReuse: true })?.active?.disableConnectionReuse).toBe(true);
    expect('disableConnectionReuse' in buildHealthCheck(base)!.active!).toBe(false);
  });

  it('sends the trimmed gRPC hostname', () => {
    const active = buildHealthCheck({ ...base, activeType: 'GRPC', grpcHostname: ' health.internal ' })!.active!;
    expect(active.grpc).toStrictEqual({ hostname: 'health.internal' });
    expect('http' in active).toBe(false);
    expect(buildHealthCheck({ ...base, activeType: 'GRPC', grpcHostname: '  ' })!.active!.grpc).toStrictEqual({});
  });

  it('drops the other type\'s fields after a type switch', () => {
    const grpc = buildHealthCheck({ ...base, activeType: 'GRPC', httpProtocol: 'HTTP2' })!.active!;
    expect('http' in grpc).toBe(false);
    const http = buildHealthCheck({ ...base, activeType: 'HTTP', grpcHostname: 'x' })!.active!;
    expect('grpc' in http).toBe(false);
  });

  it('builds passive checks and the panic threshold', () => {
    const hc = buildHealthCheck({
      ...base,
      activeEnabled: false,
      passiveEnabled: true,
      passiveConsecutive5xxErrors: '5',
      panicThreshold: '40',
    });
    expect(hc).toStrictEqual({ passive: { consecutive5xxErrors: 5 }, panicThreshold: 40 });
  });
});

describe('validateHealthCheckHostname', () => {
  const error = 'Hostname must be a lowercase DNS name of at most 253 characters';

  it.each(['', 'health.internal', 'a'.repeat(253)])('accepts %j', (h) => {
    expect(validateHealthCheckHostname(h)).toBeNull();
  });

  it.each(['Health.internal', 'a'.repeat(254), '-bad.example', 'bad-.example', 'a..b'])('rejects %j', (h) => {
    expect(validateHealthCheckHostname(h)).toBe(error);
  });
});
