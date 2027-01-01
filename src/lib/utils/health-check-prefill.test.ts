import { healthCheckPrefill, type HealthCheckPrefill } from './health-check-prefill';
import type { HealthCheckConfig } from '@/types';

// The create page's initial health check state; a prefill only changes what the import sets.
const DEFAULTS: HealthCheckPrefill = {
  panicThreshold: '',
  activeEnabled: false,
  activeType: 'HTTP',
  activeTimeout: '',
  activeInterval: '',
  activeUnhealthyThreshold: '',
  activeHealthyThreshold: '',
  httpPath: '/healthz',
  httpMethod: 'GET',
  httpExpectedStatuses: [],
  tcpSendText: '',
  tcpReceiveText: '',
  grpcService: '',
  passiveEnabled: false,
  passiveConsecutiveGatewayErrors: '',
  passiveConsecutive5xxErrors: '',
  passiveInterval: '',
  passiveBaseEjectionTime: '',
};

describe('healthCheckPrefill', () => {
  test('returns null when there is no health check', () => {
    expect(healthCheckPrefill(undefined)).toBeNull();
    expect(healthCheckPrefill(null)).toBeNull();
  });

  test('returns null for an empty health check object', () => {
    expect(healthCheckPrefill({})).toBeNull();
  });

  test('maps an active HTTP check', () => {
    const hc: HealthCheckConfig = {
      active: {
        type: 'HTTP',
        timeout: '1s',
        interval: '3s',
        unhealthyThreshold: 3,
        healthyThreshold: 1,
        http: { path: '/ready', method: 'HEAD', expectedStatuses: [200, 204] },
      },
    };
    expect(healthCheckPrefill(hc)).toEqual({
      ...DEFAULTS,
      activeEnabled: true,
      activeTimeout: '1s',
      activeInterval: '3s',
      activeUnhealthyThreshold: '3',
      activeHealthyThreshold: '1',
      httpPath: '/ready',
      httpMethod: 'HEAD',
      httpExpectedStatuses: [200, 204],
    });
  });

  test('keeps the default path and method when the import leaves them out', () => {
    const got = healthCheckPrefill({ active: { type: 'HTTP', http: { path: '' } } });
    expect(got?.httpPath).toBe('/healthz');
    expect(got?.httpMethod).toBe('GET');
  });

  test('maps an active TCP check', () => {
    const got = healthCheckPrefill({
      active: { type: 'TCP', tcp: { send: { type: 'Text', text: 'PING' }, receive: { type: 'Text', text: 'PONG' } } },
    });
    expect(got).toEqual({ ...DEFAULTS, activeEnabled: true, activeType: 'TCP', tcpSendText: 'PING', tcpReceiveText: 'PONG' });
  });

  test('maps an active gRPC check', () => {
    const got = healthCheckPrefill({ active: { type: 'GRPC', grpc: { service: 'grpc.health.v1.Health' } } });
    expect(got).toEqual({ ...DEFAULTS, activeEnabled: true, activeType: 'GRPC', grpcService: 'grpc.health.v1.Health' });
  });

  test('maps passive checks and the panic threshold', () => {
    const got = healthCheckPrefill({
      panicThreshold: 50,
      passive: { consecutiveGatewayErrors: 5, consecutive5xxErrors: 3, interval: '10s', baseEjectionTime: '30s' },
    });
    expect(got).toEqual({
      ...DEFAULTS,
      panicThreshold: '50',
      passiveEnabled: true,
      passiveConsecutiveGatewayErrors: '5',
      passiveConsecutive5xxErrors: '3',
      passiveInterval: '10s',
      passiveBaseEjectionTime: '30s',
    });
  });

  test('a panic threshold alone is enough to prefill', () => {
    expect(healthCheckPrefill({ panicThreshold: 0 })).toEqual({ ...DEFAULTS, panicThreshold: '0' });
  });

  // Imports can come from the AI, which does not always follow the schema exactly.
  test('accepts a lowercase type', () => {
    const hc = { active: { type: 'grpc', grpc: { service: 'svc' } } } as unknown as HealthCheckConfig;
    expect(healthCheckPrefill(hc)?.activeType).toBe('GRPC');
  });

  test('infers the type from the block present when type is missing or unknown', () => {
    const tcp = { active: { tcp: { send: { type: 'Text', text: 'x' } } } } as unknown as HealthCheckConfig;
    expect(healthCheckPrefill(tcp)?.activeType).toBe('TCP');
    const grpc = { active: { type: 'bogus', grpc: {} } } as unknown as HealthCheckConfig;
    expect(healthCheckPrefill(grpc)?.activeType).toBe('GRPC');
    const none = { active: { interval: '5s' } } as unknown as HealthCheckConfig;
    expect(healthCheckPrefill(none)?.activeType).toBe('HTTP');
  });

  test('drops expected statuses that are not whole numbers', () => {
    const hc = { active: { type: 'HTTP', http: { path: '/', expectedStatuses: [200, '201', 2.5, 503] } } } as unknown as HealthCheckConfig;
    expect(healthCheckPrefill(hc)?.httpExpectedStatuses).toEqual([200, 503]);
  });
});
