import type { ProjectCapabilities } from '@/types';

// Gates for the fields that need a recent Envoy Gateway, mostly 1.10. The server's 400 stays authoritative.

export type EG110Feature =
  | 'healthCheckOptions'
  | 'retryAfterToggle'
  | 'corsOriginRegex'
  | 'udpClientIPRules'
  | 'wasmVMSharing'
  | 'mldsaCertificates'
  | 'dynamicModules';

export interface FeatureGate {
  available: boolean;
  note: string | null;
}

export const EG110_NOTE_NEEDS = 'Needs Envoy Gateway 1.10 or later.';
export const EG18_NOTE_NEEDS = 'Needs Envoy Gateway 1.8 or later.';
export const EG110_NOTE_UNKNOWN =
  "Couldn't detect the Envoy Gateway version. Check the version bar at the top of the page.";

/** For callers with nothing to gate, such as TCP IP rules. */
export const OPEN_GATE: FeatureGate = { available: true, note: null };

const CAPABILITY_FIELD = {
  healthCheckOptions: 'healthCheckOptionsAvailable',
  retryAfterToggle: 'retryAfterToggleAvailable',
  corsOriginRegex: 'corsOriginRegexAvailable',
  udpClientIPRules: 'udpClientIPRulesAvailable',
  wasmVMSharing: 'wasmVMSharingAvailable',
  mldsaCertificates: 'mldsaCertificatesAvailable',
  dynamicModules: 'dynamicModulesAvailable',
} as const satisfies Record<EG110Feature, keyof ProjectCapabilities>;

/** `caps` is null while loading, or after a failed fetch when `fetchFailed` is true. */
export function featureGate(
  caps: ProjectCapabilities | null,
  feature: EG110Feature,
  fetchFailed = false
): FeatureGate {
  if (!caps) {
    return { available: false, note: fetchFailed ? EG110_NOTE_UNKNOWN : null };
  }
  if (caps[CAPABILITY_FIELD[feature]] === true) {
    return OPEN_GATE;
  }
  const needs = feature === 'dynamicModules' ? EG18_NOTE_NEEDS : EG110_NOTE_NEEDS;
  return {
    available: false,
    note: caps.envoyGatewayVersionKnown === true ? needs : EG110_NOTE_UNKNOWN,
  };
}

export type GatedControl = 'editable' | 'clear-only' | 'disabled';

/** A saved value on an unavailable feature stays visible and can be cleared, not changed. */
export function gatedControl(gate: FeatureGate, hasValue: boolean): GatedControl {
  if (gate.available) return 'editable';
  return hasValue ? 'clear-only' : 'disabled';
}
