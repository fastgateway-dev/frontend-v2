import type {
  TelemetryAccessLogConfig,
  TelemetryAccessLogFormat,
  TelemetryTracingConfig,
} from '@/types';

export const ACCESS_LOG_TEXT_DEFAULT =
  '[%START_TIME%] "%REQ(:METHOD)% %REQ(X-ENVOY-ORIGINAL-PATH?:PATH)% %PROTOCOL%" ' +
  '%RESPONSE_CODE% %RESPONSE_FLAGS% %BYTES_RECEIVED% %BYTES_SENT% ' +
  '%DURATION% %RESP(X-ENVOY-UPSTREAM-SERVICE-TIME)% "%REQ(X-FORWARDED-FOR)%" ' +
  '"%REQ(USER-AGENT)%" "%REQ(X-REQUEST-ID)%" "%REQ(:AUTHORITY)%" "%UPSTREAM_HOST%"';

// Envoy Gateway's own default format. The Logs tab needs route_name and
// :authority to tell which route and domain a request belongs to.
export const ACCESS_LOG_JSON_DEFAULT: Record<string, string> = {
  start_time: '%START_TIME%',
  method: '%REQ(:METHOD)%',
  'x-envoy-origin-path': '%REQ(X-ENVOY-ORIGINAL-PATH?:PATH)%',
  protocol: '%PROTOCOL%',
  response_code: '%RESPONSE_CODE%',
  response_flags: '%RESPONSE_FLAGS%',
  response_code_details: '%RESPONSE_CODE_DETAILS%',
  connection_termination_details: '%CONNECTION_TERMINATION_DETAILS%',
  upstream_transport_failure_reason: '%UPSTREAM_TRANSPORT_FAILURE_REASON%',
  bytes_received: '%BYTES_RECEIVED%',
  bytes_sent: '%BYTES_SENT%',
  duration: '%DURATION%',
  'x-envoy-upstream-service-time': '%RESP(X-ENVOY-UPSTREAM-SERVICE-TIME)%',
  'x-forwarded-for': '%REQ(X-FORWARDED-FOR)%',
  'user-agent': '%REQ(USER-AGENT)%',
  'x-request-id': '%REQ(X-REQUEST-ID)%',
  ':authority': '%REQ(:AUTHORITY)%',
  upstream_host: '%UPSTREAM_HOST%',
  upstream_cluster: '%UPSTREAM_CLUSTER%',
  upstream_local_address: '%UPSTREAM_LOCAL_ADDRESS%',
  downstream_local_address: '%DOWNSTREAM_LOCAL_ADDRESS%',
  downstream_remote_address: '%DOWNSTREAM_REMOTE_ADDRESS%',
  requested_server_name: '%REQUESTED_SERVER_NAME%',
  route_name: '%ROUTE_NAME%',
};

export type AccessLogFormatPreset =
  | 'default-envoy'
  | 'json-recommended'
  | 'custom-text'
  | 'custom-json'
  | 'disabled';

export function presetToFormat(preset: AccessLogFormatPreset): TelemetryAccessLogFormat {
  switch (preset) {
    case 'default-envoy':
      return { type: 'text', text: ACCESS_LOG_TEXT_DEFAULT };
    case 'json-recommended':
      return { type: 'json', json: { ...ACCESS_LOG_JSON_DEFAULT } };
    case 'custom-text':
      return { type: 'text', text: '' };
    case 'custom-json':
      return { type: 'json', json: {} };
    case 'disabled':
      return { type: 'disabled' };
  }
}

export function defaultAccessLog(): TelemetryAccessLogConfig {
  return {
    format: presetToFormat('json-recommended'),
    sink: { type: 'file', file: { path: '/dev/stdout' } },
  };
}

export function defaultTracing(): TelemetryTracingConfig {
  return {
    samplingRate: 1,
    provider: { namespace: 'observability', service: 'otel-collector', port: 4317 },
    customTags: [],
  };
}

export type SamplingPreset = 'off' | '1' | '10' | '100' | 'custom';

export function samplingPresetToValue(p: SamplingPreset, custom: number): number {
  if (p === 'custom') return custom;
  if (p === 'off') return 0;
  return Number(p);
}

export function valueToSamplingPreset(v: number): SamplingPreset {
  if (v === 0) return 'off';
  if (v === 1) return '1';
  if (v === 10) return '10';
  if (v === 100) return '100';
  return 'custom';
}

// The "JSON (recommended)" preset before the Logs tab existed. Templates saved
// with it still have it, and it lacks the fields the Logs tab needs.
const ACCESS_LOG_JSON_PREVIOUS: Record<string, string> = {
  start_time: '%START_TIME%',
  method: '%REQ(:METHOD)%',
  path: '%REQ(X-ENVOY-ORIGINAL-PATH?:PATH)%',
  protocol: '%PROTOCOL%',
  status: '%RESPONSE_CODE%',
  response_flags: '%RESPONSE_FLAGS%',
  duration: '%DURATION%',
  upstream_cluster: '%UPSTREAM_CLUSTER%',
  request_id: '%REQ(X-REQUEST-ID)%',
  user_agent: '%REQ(USER-AGENT)%',
};

function sameFields(a: Record<string, string>, b: Record<string, string>): boolean {
  return Object.keys(a).length === Object.keys(b).length && Object.entries(b).every(([k, v]) => a[k] === v);
}

export function isRecommendedJson(json: Record<string, string>): boolean {
  return sameFields(json, ACCESS_LOG_JSON_DEFAULT);
}

export function isPreviousRecommendedJson(json: Record<string, string>): boolean {
  return sameFields(json, ACCESS_LOG_JSON_PREVIOUS);
}

/**
 * The fields the Logs tabs need that a JSON format lacks, checked the same way
 * as the backend. An empty format means Envoy Gateway's own, which has them.
 */
export function accessLogMissingFields(json: Record<string, string>): string[] {
  if (Object.keys(json).length === 0) return [];
  const missing: string[] = [];
  if (!(json[':authority'] ?? '').toUpperCase().includes(':AUTHORITY')) missing.push(':authority');
  if (!json.response_code) missing.push('response_code');
  if (!(json.route_name ?? '').includes('ROUTE_NAME')) missing.push('route_name');
  return missing;
}

/** "a", "a and b", "a, b and c". */
export function joinFields(fields: string[]): string {
  return fields.length < 2 ? fields.join('') : `${fields.slice(0, -1).join(', ')} and ${fields[fields.length - 1]}`;
}
