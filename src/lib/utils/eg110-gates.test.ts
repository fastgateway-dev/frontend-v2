import {
  EG110_NOTE_NEEDS,
  EG110_NOTE_UNKNOWN,
  OPEN_GATE,
  featureGate,
  gatedControl,
} from './eg110-gates';
import type { ProjectCapabilities } from '@/types';

const caps = (o: Partial<ProjectCapabilities>): ProjectCapabilities => ({ rateLimitAvailable: true, ...o });

test('available when the capability is true', () => {
  expect(featureGate(caps({ corsOriginRegexAvailable: true, envoyGatewayVersionKnown: true }), 'corsOriginRegex'))
    .toEqual({ available: true, note: null });
});

test('needs note when the version is known but too old', () => {
  expect(featureGate(caps({ healthCheckOptionsAvailable: false, envoyGatewayVersionKnown: true }), 'healthCheckOptions'))
    .toEqual({ available: false, note: EG110_NOTE_NEEDS });
});

test('unknown note when the version is unknown', () => {
  expect(featureGate(caps({ udpClientIPRulesAvailable: false, envoyGatewayVersionKnown: false }), 'udpClientIPRules').note)
    .toBe(EG110_NOTE_UNKNOWN);
});

test('WAF VM sharing follows its own capability', () => {
  expect(featureGate(caps({ wasmVMSharingAvailable: true, envoyGatewayVersionKnown: true }), 'wasmVMSharing')).toEqual(OPEN_GATE);
  expect(featureGate(caps({ wasmVMSharingAvailable: false, envoyGatewayVersionKnown: true }), 'wasmVMSharing').note)
    .toBe(EG110_NOTE_NEEDS);
});

test('a missing capability (older backend) counts as false with the unknown note', () => {
  expect(featureGate(caps({}), 'retryAfterToggle')).toEqual({ available: false, note: EG110_NOTE_UNKNOWN });
});

test('still loading: disabled, no note', () => {
  expect(featureGate(null, 'corsOriginRegex')).toEqual({ available: false, note: null });
});

test('fetch failed: unknown note', () => {
  expect(featureGate(null, 'corsOriginRegex', true)).toEqual({ available: false, note: EG110_NOTE_UNKNOWN });
});

test('the note copy is exact', () => {
  expect(EG110_NOTE_NEEDS).toBe('Needs Envoy Gateway 1.10 or later.');
  expect(EG110_NOTE_UNKNOWN).toBe(
    "Couldn't detect the Envoy Gateway version. Check the version bar at the top of the page."
  );
});

test('OPEN_GATE is available with no note', () => {
  expect(OPEN_GATE).toEqual({ available: true, note: null });
});

test.each([
  [true, false, 'editable'],
  [true, true, 'editable'],
  [false, true, 'clear-only'],
  [false, false, 'disabled'],
])('gatedControl(available=%s, hasValue=%s) = %s', (available, hasValue, want) => {
  expect(gatedControl({ available, note: null }, hasValue)).toBe(want);
});

test('ML-DSA certificates follow their own capability', () => {
  expect(featureGate(caps({ mldsaCertificatesAvailable: true, envoyGatewayVersionKnown: true }), 'mldsaCertificates'))
    .toEqual(OPEN_GATE);
  expect(featureGate(caps({ mldsaCertificatesAvailable: false, envoyGatewayVersionKnown: true }), 'mldsaCertificates').note)
    .toBe(EG110_NOTE_NEEDS);
});

test('dynamic modules need Envoy Gateway 1.8, not 1.10', () => {
  expect(featureGate(caps({ dynamicModulesAvailable: true, envoyGatewayVersionKnown: true }), 'dynamicModules')).toEqual(OPEN_GATE);
  expect(featureGate(caps({ dynamicModulesAvailable: false, envoyGatewayVersionKnown: true }), 'dynamicModules').note)
    .toBe('Needs Envoy Gateway 1.8 or later.');
  expect(featureGate(caps({ envoyGatewayVersionKnown: false }), 'dynamicModules').note).toBe(EG110_NOTE_UNKNOWN);
});
