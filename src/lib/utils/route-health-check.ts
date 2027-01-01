import type {
  ActiveHealthCheckConfig,
  HealthCheckConfig,
  HealthCheckHTTPProtocol,
  PassiveHealthCheckConfig,
  TCPActiveHealthCheckConfig,
} from '@/types';

// Health check payload for the route create and edit pages.

export interface HealthCheckFormState {
  enabled: boolean;
  activeEnabled: boolean;
  activeType: 'HTTP' | 'TCP' | 'GRPC';
  timeout: string;
  interval: string;
  unhealthyThreshold: string;
  healthyThreshold: string;
  httpPath: string;
  httpMethod: string;
  httpExpectedStatuses: number[];
  httpProtocol: '' | HealthCheckHTTPProtocol;
  tcpSendText: string;
  tcpReceiveText: string;
  grpcService: string;
  grpcHostname: string;
  disableConnectionReuse: boolean;
  passiveEnabled: boolean;
  passiveConsecutiveGatewayErrors: string;
  passiveConsecutive5xxErrors: string;
  passiveInterval: string;
  passiveBaseEjectionTime: string;
  panicThreshold: string;
}

export function buildHealthCheck(f: HealthCheckFormState): HealthCheckConfig | undefined {
  if (!f.enabled) return undefined;
  const hc: HealthCheckConfig = {};

  if (f.activeEnabled) {
    const active: ActiveHealthCheckConfig = { type: f.activeType };
    if (f.timeout) active.timeout = f.timeout;
    if (f.interval) active.interval = f.interval;
    if (f.unhealthyThreshold) active.unhealthyThreshold = parseInt(f.unhealthyThreshold, 10);
    if (f.healthyThreshold) active.healthyThreshold = parseInt(f.healthyThreshold, 10);
    if (f.disableConnectionReuse) active.disableConnectionReuse = true;

    if (f.activeType === 'HTTP') {
      active.http = { path: f.httpPath || '/healthz' };
      if (f.httpMethod && f.httpMethod !== 'GET') active.http.method = f.httpMethod;
      if (f.httpExpectedStatuses.length > 0) active.http.expectedStatuses = f.httpExpectedStatuses;
      if (f.httpProtocol) active.http.protocol = f.httpProtocol;
    } else if (f.activeType === 'TCP') {
      const tcp: TCPActiveHealthCheckConfig = {};
      if (f.tcpSendText) tcp.send = { type: 'Text', text: f.tcpSendText };
      if (f.tcpReceiveText) tcp.receive = { type: 'Text', text: f.tcpReceiveText };
      active.tcp = tcp;
    } else if (f.activeType === 'GRPC') {
      active.grpc = f.grpcService ? { service: f.grpcService } : {};
      const hostname = f.grpcHostname.trim();
      if (hostname) active.grpc.hostname = hostname;
    }
    hc.active = active;
  }

  if (f.passiveEnabled) {
    const passive: PassiveHealthCheckConfig = {};
    if (f.passiveConsecutiveGatewayErrors) passive.consecutiveGatewayErrors = parseInt(f.passiveConsecutiveGatewayErrors, 10);
    if (f.passiveConsecutive5xxErrors) passive.consecutive5xxErrors = parseInt(f.passiveConsecutive5xxErrors, 10);
    if (f.passiveInterval) passive.interval = f.passiveInterval;
    if (f.passiveBaseEjectionTime) passive.baseEjectionTime = f.passiveBaseEjectionTime;
    if (Object.keys(passive).length > 0) hc.passive = passive;
  }

  if (f.panicThreshold) hc.panicThreshold = parseInt(f.panicThreshold, 10);
  return Object.keys(hc).length > 0 ? hc : undefined;
}

const DNS_SUBDOMAIN = /^[a-z0-9]([-a-z0-9]*[a-z0-9])?(\.[a-z0-9]([-a-z0-9]*[a-z0-9])?)*$/;

/** Returns an error message, or null when the hostname is empty or a DNS-1123 subdomain. */
export function validateHealthCheckHostname(h: string): string | null {
  if (!h || (h.length <= 253 && DNS_SUBDOMAIN.test(h))) return null;
  return 'Hostname must be a lowercase DNS name of at most 253 characters';
}
