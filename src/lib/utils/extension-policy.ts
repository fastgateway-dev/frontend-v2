import type { EnvoyExtensionPolicyConfig } from '@/types';

/** The extensions that are set, always in the same order, so two policies can be compared as JSON. */
export function buildExtensionPolicy(config: EnvoyExtensionPolicyConfig | undefined): EnvoyExtensionPolicyConfig | undefined {
  const { lua, wasm, extProc, dynamicModule } = config ?? {};
  if (!lua && !wasm && !extProc && !dynamicModule) return undefined;
  return {
    ...(lua && { lua }),
    ...(wasm && { wasm }),
    ...(extProc && { extProc }),
    ...(dynamicModule && { dynamicModule }),
  };
}
