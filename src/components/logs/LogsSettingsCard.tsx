'use client';

import { useState } from 'react';
import { Button, Card, CardContent, CardHeader, Checkbox, Input, Select } from '@/components/ui';
import { LabelFilterEditor } from '@/components/observability/LabelFilterEditor';
import { filtersToRows, rowsToFilters, type LabelFilterRow } from '@/components/observability/label-filter';
import { projectsApi } from '@/lib/api';
import { logsApi, type LogsTestResult, type LogsType } from '@/lib/api/logs';
import { metricsSecretRequired, type MetricsAuthType } from '@/lib/utils/project-settings';
import type { Project } from '@/types';

interface LogsSettingsCardProps {
  project: Project;
  onSaved: (project: Project) => void;
}

const serverError = (err: unknown, fallback: string) => {
  const data = (err as { response?: { data?: { error?: string; message?: string } } }).response?.data;
  return data?.message || data?.error || fallback;
};

export function LogsSettingsCard({ project, onSaved }: LogsSettingsCardProps) {
  const savedUrl = project.logsEndpointUrl ?? '';
  const [type, setType] = useState<LogsType>(project.logsType || 'loki');
  const [url, setUrl] = useState(savedUrl);
  const [authType, setAuthType] = useState<MetricsAuthType>(project.logsAuthType ?? 'none');
  const [username, setUsername] = useState(project.logsUsername ?? '');
  const [secret, setSecret] = useState('');
  const [tenant, setTenant] = useState(project.logsTenant ?? '');
  const [labels, setLabels] = useState<LabelFilterRow[]>(filtersToRows(project.logsLabelFilters));
  const [skipVerify, setSkipVerify] = useState(project.logsTlsSkipVerify ?? false);
  const [caCert, setCaCert] = useState(project.logsCaCert ?? '');
  const [busy, setBusy] = useState<'saving' | 'testing' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [test, setTest] = useState<LogsTestResult | null>(null);

  const loki = type === 'loki';
  const secretName = authType === 'bearer' ? 'token' : 'password';
  const secretNeeded = metricsSecretRequired(savedUrl, url.trim(), authType) !== null;
  const noLabels = labels.every((l) => !l.name.trim() && !l.value.trim());

  const save = async () => {
    setError(null);
    setSaved(false);
    setTest(null);
    const filter = rowsToFilters(labels, loki ? 'loki' : 'victorialogs');
    if (filter.error !== undefined) return setError(filter.error);
    if (url.trim() && loki && noLabels) return setError('Loki needs at least one label, such as namespace = envoy-gateway-system.');
    if (secretNeeded && !secret) return setError(`The URL changed: enter the ${secretName} for the new one.`);
    setBusy('saving');
    try {
      const updated = await projectsApi.update(project.id, {
        logsType: type,
        logsEndpointUrl: url.trim(),
        logsAuthType: authType,
        logsUsername: username,
        logsTenant: tenant.trim(),
        logsLabelFilters: filter.filters,
        logsTlsSkipVerify: skipVerify,
        logsCaCert: caCert,
        ...(secret && authType === 'bearer' ? { logsToken: secret } : {}),
        ...(secret && authType === 'basic' ? { logsPassword: secret } : {}),
      });
      onSaved(updated);
      setUrl(url.trim());
      setSecret('');
      setLabels(filtersToRows(filter.filters));
      setSaved(true);
    } catch (err) {
      setError(serverError(err, 'Failed to save the log settings'));
    } finally {
      setBusy(null);
    }
  };

  const runTest = async () => {
    setBusy('testing');
    setTest(null);
    try {
      setTest(await logsApi.testConnection(project.id));
    } catch (err) {
      setTest({ ok: false, error: serverError(err, 'The test failed') });
    } finally {
      setBusy(null);
    }
  };

  return (
    <Card id="access-logs" className="mb-6">
      <CardHeader>
        <h2 className="text-lg font-semibold text-gray-900">Access logs</h2>
        <p className="text-sm text-gray-600">
          Connect to Grafana Loki or VictoriaLogs to see requests on route and domain pages. Your own collector must send the
          Envoy pods&apos; output there.
        </p>
      </CardHeader>
      <CardContent className="space-y-4">
        <Select
          id="logs-type"
          label="Log system"
          value={type}
          onChange={(e) => setType(e.target.value as LogsType)}
          options={[
            { value: 'loki', label: 'Grafana Loki' },
            { value: 'victorialogs', label: 'VictoriaLogs' },
          ]}
        />
        <div>
          <Input
            id="logs-url"
            label="Log system URL"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder={loki ? 'https://loki.internal:3100' : 'https://victorialogs.internal:9428'}
          />
          <p className="mt-1 text-xs text-gray-500">Leave empty to turn access logs off for this project.</p>
        </div>
        <Select
          id="logs-auth"
          label="Log system login"
          value={authType}
          onChange={(e) => {
            setAuthType(e.target.value as MetricsAuthType);
            setSecret('');
          }}
          options={[
            { value: 'none', label: 'None' },
            { value: 'basic', label: 'Username and password' },
            { value: 'bearer', label: 'Bearer token' },
          ]}
        />
        {authType === 'basic' && (
          <Input id="logs-username" label="Log system username" value={username} onChange={(e) => setUsername(e.target.value)} />
        )}
        {authType !== 'none' && (
          <Input
            id="logs-secret"
            label={authType === 'bearer' ? 'Log system token' : 'Log system password'}
            type="password"
            autoComplete="off"
            value={secret}
            onChange={(e) => setSecret(e.target.value)}
            placeholder={secretNeeded ? `Enter the ${secretName} for this URL` : `Leave blank to keep the saved ${secretName}`}
          />
        )}
        <div>
          <Input
            id="logs-tenant"
            label="Tenant (optional)"
            value={tenant}
            onChange={(e) => setTenant(e.target.value)}
            placeholder={loki ? 'team-a' : '0:0'}
          />
          <p className="mt-1 text-xs text-gray-500">
            {loki ? 'Sent as X-Scope-OrgID.' : 'AccountID, or AccountID:ProjectID.'}
          </p>
        </div>
        <LabelFilterEditor
          title={loki ? 'Log label filter' : 'Log field filter (optional)'}
          help={
            loki
              ? 'Labels of the Envoy logs in Loki, such as namespace or cluster. Loki needs at least one.'
              : 'Fields of the Envoy logs, such as kubernetes.pod_namespace or cluster.'
          }
          itemName={loki ? 'log label' : 'log field'}
          rows={labels}
          onChange={setLabels}
        />
        {!loki && url.trim() && noLabels && (
          <p className="text-xs text-amber-700">
            Without a filter, requests of another cluster that shares this VictoriaLogs can show up when it uses the same
            hostname or route name.
          </p>
        )}
        <label className="flex cursor-pointer items-center gap-2">
          <Checkbox checked={skipVerify} onChange={(e) => setSkipVerify(e.target.checked)} />
          <span className="text-sm text-gray-700">Skip TLS certificate verification of the log system</span>
        </label>
        <div>
          <label htmlFor="logs-ca" className="block text-sm font-medium text-gray-700">Log system CA certificate (PEM, optional)</label>
          <textarea
            id="logs-ca"
            rows={4}
            value={caCert}
            onChange={(e) => setCaCert(e.target.value)}
            placeholder="-----BEGIN CERTIFICATE----- ..."
            className="mt-1 block w-full rounded-md border border-gray-300 px-3 py-2 font-mono text-xs"
          />
        </div>

        {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
        {saved && <p className="rounded-lg bg-green-50 p-3 text-sm text-green-700">Log settings saved</p>}
        <div className="flex flex-wrap items-center gap-3">
          <Button onClick={save} disabled={busy !== null}>{busy === 'saving' ? 'Saving…' : 'Save log settings'}</Button>
          <Button variant="secondary" onClick={runTest} disabled={busy !== null || !savedUrl}>
            {busy === 'testing' ? 'Testing…' : 'Test log system'}
          </Button>
          {test && (
            <span className={`text-sm ${!test.ok ? 'text-red-600' : test.warning ? 'text-amber-700' : 'text-green-600'}`}>
              {test.ok ? `✓ Connected. ${test.warning ?? 'Readable access logs were found.'}` : `✗ ${test.error ?? 'Failed'}`}
            </span>
          )}
        </div>
        <p className="text-xs text-gray-500">The test uses the saved settings.</p>
      </CardContent>
    </Card>
  );
}
