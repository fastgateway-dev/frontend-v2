import type { HealthCheckConfig } from '@/types';

type ActiveType = 'HTTP' | 'TCP' | 'GRPC';

/**
 * Health check form state of the route create page, in the page's own
 * formats (numbers as strings), so the page can apply each field with its setter.
 */
export interface HealthCheckPrefill {
  panicThreshold: string;
  activeEnabled: boolean;
  activeType: ActiveType;
  activeTimeout: string;
  activeInterval: string;
  activeUnhealthyThreshold: string;
  activeHealthyThreshold: string;
  httpPath: string;
  httpMethod: string;
  httpExpectedStatuses: number[];
  tcpSendText: string;
  tcpReceiveText: string;
  grpcService: string;
  passiveEnabled: boolean;
  passiveConsecutiveGatewayErrors: string;
  passiveConsecutive5xxErrors: string;
  passiveInterval: string;
  passiveBaseEjectionTime: string;
}

const str = (n: number | undefined | null): string => (n != null ? String(n) : '');

/**
 * The active check's type. An import can come from the AI, so a lowercase or
 * missing type is tolerated: it falls back to the http/tcp/grpc block present,
 * then to HTTP (the page's default).
 */
function activeTypeOf(active: NonNullable<HealthCheckConfig['active']>): ActiveType {
  const t = String((active as { type?: unknown }).type ?? '').toUpperCase();
  if (t === 'HTTP' || t === 'TCP' || t === 'GRPC') return t;
  if (active.tcp) return 'TCP';
  if (active.grpc) return 'GRPC';
  return 'HTTP';
}

/**
 * Maps an imported route's health check to the create page's form state.
 * Returns null when there is nothing to apply, so the section stays off.
 */
export function healthCheckPrefill(hc: HealthCheckConfig | undefined | null): HealthCheckPrefill | null {
  if (!hc || (!hc.active && !hc.passive && hc.panicThreshold == null)) return null;

  const active = hc.active;
  const passive = hc.passive;
  const statuses = active?.http?.expectedStatuses;

  return {
    panicThreshold: str(hc.panicThreshold),
    activeEnabled: Boolean(active),
    activeType: active ? activeTypeOf(active) : 'HTTP',
    activeTimeout: active?.timeout ?? '',
    activeInterval: active?.interval ?? '',
    activeUnhealthyThreshold: str(active?.unhealthyThreshold),
    activeHealthyThreshold: str(active?.healthyThreshold),
    httpPath: active?.http?.path || '/healthz',
    httpMethod: active?.http?.method || 'GET',
    httpExpectedStatuses: Array.isArray(statuses) ? statuses.filter((s) => Number.isInteger(s)) : [],
    tcpSendText: active?.tcp?.send?.text ?? '',
    tcpReceiveText: active?.tcp?.receive?.text ?? '',
    grpcService: active?.grpc?.service ?? '',
    passiveEnabled: Boolean(passive),
    passiveConsecutiveGatewayErrors: str(passive?.consecutiveGatewayErrors),
    passiveConsecutive5xxErrors: str(passive?.consecutive5xxErrors),
    passiveInterval: passive?.interval ?? '',
    passiveBaseEjectionTime: passive?.baseEjectionTime ?? '',
  };
}
