import { Badge } from '@/components/ui';
import type { DynamicModuleCheck, DynamicModuleExtensionConfig } from '@/types';

/** What whoever adds or approves a module must know. */
export const DYNAMIC_MODULE_RISKS = [
  'The module runs inside Envoy. If it crashes, the gateway pod restarts and every route on it is affected. It can also read all traffic there.',
  "If Envoy can't download the file, requests pass through without the module. Don't use it for sign-in checks or as a firewall.",
];

export function DynamicModuleStoppedBadge() {
  return <Badge variant="error">Stopped by an admin</Badge>;
}

export function DynamicModuleDetails({ module, stopped }: { module: DynamicModuleExtensionConfig; stopped?: boolean }) {
  // The URL isn't a link: it downloads a file that someone typed in.
  const rows = [
    ['URL', module.url],
    ['SHA-256', module.sha256],
    ['Filter name', module.filterName],
    ['Config', module.config],
  ].filter((row): row is [string, string] => !!row[1]);
  return (
    <div className="space-y-3">
      {stopped && <DynamicModuleStoppedBadge />}
      <dl className="p-4 border rounded-md bg-gray-50 space-y-3">
        {rows.map(([label, text]) => (
          <div key={label}>
            <dt className="text-sm font-medium text-gray-700">{label}</dt>
            <dd className="mt-1 font-mono text-sm text-gray-900 break-all whitespace-pre-wrap">{text}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

/** What FastGateway found when it checked the file for a preview. */
export function DynamicModuleCheckNote({ check }: { check?: DynamicModuleCheck }) {
  if (!check) return null;
  if (check.warning) {
    return (
      <p className="p-3 bg-yellow-50 border border-yellow-200 rounded-lg text-sm text-yellow-800">
        Dynamic module: {check.warning}
      </p>
    );
  }
  return (
    <p className="p-3 bg-gray-50 border rounded-lg text-sm text-gray-700">
      Dynamic module: the checksum matches. The file is {((check.sizeBytes ?? 0) / 1024 / 1024).toFixed(1)} MiB and built
      for {check.arch} nodes.
    </p>
  );
}
