'use client';

import { useId } from 'react';
import { EG110GateNote } from '@/components/features/eg110-gate-note';
import { DYNAMIC_MODULE_RISKS, DynamicModuleStoppedBadge } from '@/components/DynamicModuleDetails';
import { gatedControl, type FeatureGate } from '@/lib/utils/eg110-gates';
import type { DynamicModuleExtensionConfig } from '@/types';

interface DynamicModuleFormProps {
  value?: DynamicModuleExtensionConfig;
  onChange: (value: DynamicModuleExtensionConfig | undefined) => void;
  gate: FeatureGate;
  /** Checksum of the saved file, when an admin stopped it. */
  stoppedSha256?: string;
  scope: 'route' | 'domain';
  disabled?: boolean;
}

function isJSON(text: string): boolean {
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
}

const FIELD =
  'w-full px-3 py-2 text-sm border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-primary-500 disabled:bg-gray-100 disabled:cursor-not-allowed';
const LABEL = 'block text-sm font-medium text-gray-700 mb-1';

export default function DynamicModuleForm({ value, onChange, gate, stoppedSha256, scope, disabled }: DynamicModuleFormProps) {
  const id = useId();
  const control = gatedControl(gate, !!value);
  const fieldsDisabled = disabled || control !== 'editable';
  const configInvalid = !!value?.config && !isJSON(value.config);
  const stopped = !!value && value.sha256 === stoppedSha256;

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3">
        <input
          type="checkbox"
          id={`${id}-enabled`}
          checked={!!value}
          onChange={(e) => onChange(e.target.checked ? { url: '', sha256: '' } : undefined)}
          disabled={disabled || control === 'disabled'}
          className="h-4 w-4 text-primary-600 rounded border-gray-300"
        />
        <label htmlFor={`${id}-enabled`} className="text-sm font-medium text-gray-700">
          Enable Dynamic Module
        </label>
      </div>
      <p className="text-xs text-gray-500">
        Run a shared library (.so) built for Envoy. It is faster than Wasm, but has no sandbox.
      </p>
      <EG110GateNote gate={gate} />

      {value && (
        <div className="space-y-4 pt-4 border-t">
          {stopped && (
            <div className="space-y-1">
              <DynamicModuleStoppedBadge />
              <p className="text-xs text-gray-700">
                You can&apos;t save with this file. Use another one, turn the module off, or ask an owner or project admin
                to allow it again on the gateway template&apos;s page.
              </p>
            </div>
          )}

          <ul className="p-3 pl-7 list-disc space-y-1 bg-yellow-50 border border-yellow-200 rounded-md text-xs text-yellow-800">
            {DYNAMIC_MODULE_RISKS.map((risk) => <li key={risk}>{risk}</li>)}
            {scope === 'domain' && (
              <>
                <li>A module on a domain goes live as soon as you save, without approval.</li>
                <li>It doesn&apos;t run on routes that have their own extensions or WAF.</li>
              </>
            )}
          </ul>

          <div>
            <label htmlFor={`${id}-url`} className={LABEL}>URL *</label>
            <input
              type="url"
              id={`${id}-url`}
              aria-describedby={`${id}-url-help`}
              placeholder="https://example.com/module.so"
              value={value.url}
              onChange={(e) => onChange({ ...value, url: e.target.value })}
              disabled={fieldsDisabled}
              className={FIELD}
            />
            <ul id={`${id}-url-help`} className="mt-1 pl-4 list-disc space-y-1 text-xs text-gray-500">
              <li>The link must work without a login or a redirect, and the file can be at most 32 MiB.</li>
              <li>Keep the file online for as long as it is in use: new and restarted pods download it again.</li>
              <li>Don&apos;t use a link that contains a token: everyone who can see this {scope} can see it.</li>
              <li>A file works on one CPU type, amd64 or arm64. Gateway pods on other nodes skip the module.</li>
            </ul>
          </div>

          <div>
            <label htmlFor={`${id}-sha`} className={LABEL}>SHA-256 *</label>
            <input
              type="text"
              id={`${id}-sha`}
              placeholder="64-character hex string"
              value={value.sha256}
              onChange={(e) => onChange({ ...value, sha256: e.target.value.trim() })}
              disabled={fieldsDisabled}
              className={`${FIELD} font-mono`}
            />
          </div>

          <div>
            <label htmlFor={`${id}-filter`} className={LABEL}>Filter name (optional)</label>
            <input
              type="text"
              id={`${id}-filter`}
              placeholder="For a file that contains several filters"
              value={value.filterName || ''}
              onChange={(e) => onChange({ ...value, filterName: e.target.value || undefined })}
              disabled={fieldsDisabled}
              className={FIELD}
            />
          </div>

          <div>
            <label htmlFor={`${id}-config`} className={LABEL}>Config (JSON, optional)</label>
            <textarea
              rows={3}
              id={`${id}-config`}
              aria-describedby={`${id}-config-help`}
              aria-invalid={configInvalid}
              placeholder='{"key": "value"}'
              value={value.config || ''}
              onChange={(e) => onChange({ ...value, config: e.target.value || undefined })}
              disabled={fieldsDisabled}
              className={`${FIELD} font-mono`}
            />
            {configInvalid && <p role="alert" className="text-xs text-red-600">This is not valid JSON.</p>}
            <p id={`${id}-config-help`} className="text-xs text-gray-500">
              Only the module can check its config. If it refuses it, later updates to this gateway can be blocked until you
              remove the module, so try it on a test gateway first.
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
