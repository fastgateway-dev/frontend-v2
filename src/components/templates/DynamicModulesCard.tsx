'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Badge, Button, Card, CardContent, Modal } from '@/components/ui';
import { domainTemplatesApi } from '@/lib/api';
import type { TemplateDynamicModule } from '@/types';

interface DynamicModulesCardProps {
  projectId: string;
  templateId: string;
  /** Owners and project admins can stop a module. */
  canManage: boolean;
}

type Action = { kind: 'stop' | 'allow'; sha256: string };
type Failure = { action: Action; message: string; policies: string[] };
type APIError = { response?: { status?: number; data?: { error?: string; policies?: string[] } } };

const count = (n: number, noun: string) => `${n} ${noun}${n === 1 ? '' : 's'}`;
const BUTTON = { stop: 'Stop module', allow: 'Allow again' };
const DONE = {
  stop: 'The module is stopped. Requests pass through without it.',
  allow: 'The module is allowed again.',
};

/** The dynamic modules on this template's gateways. A crash of one affects every route there. */
export function DynamicModulesCard({ projectId, templateId, canManage }: DynamicModulesCardProps) {
  const [modules, setModules] = useState<TemplateDynamicModule[]>([]);
  const [loadFailed, setLoadFailed] = useState(false);
  const [asking, setAsking] = useState<Action | null>(null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [result, setResult] = useState('');

  const load = useCallback(async () => {
    try {
      setModules(await domainTemplatesApi.listDynamicModules(projectId, templateId));
      setLoadFailed(false);
    } catch (error) {
      // An older backend doesn't have this list.
      setLoadFailed((error as APIError).response?.status !== 404);
    }
  }, [projectId, templateId]);

  useEffect(() => {
    load();
  }, [load]);

  const run = async (action: Action) => {
    setBusy(true);
    setFailure(null);
    setResult('');
    try {
      if (action.kind === 'stop') await domainTemplatesApi.stopDynamicModule(projectId, templateId, action.sha256);
      else await domainTemplatesApi.allowDynamicModule(projectId, templateId, action.sha256);
      setResult(DONE[action.kind]);
    } catch (error) {
      const data = (error as APIError).response?.data;
      setFailure({
        action,
        message: data?.error || (action.kind === 'stop' ? "Couldn't stop the module." : "Couldn't allow the module again."),
        policies: data?.policies ?? [],
      });
    }
    setAsking(null);
    await load();
    setBusy(false);
  };

  if (modules.length === 0 && !loadFailed && !failure && !result) return null;

  // Stopping goes by checksum, so it covers every URL that serves the same file.
  const affected = modules.filter((m) => m.sha256 === asking?.sha256);
  const users =
    `${count(affected.reduce((n, m) => n + m.routes.length, 0), 'route')} and ` +
    count(affected.reduce((n, m) => n + m.domains.length, 0), 'domain');

  return (
    <Card className="mb-6">
      <CardContent className="py-4 space-y-4">
        <div>
          <h3 className="font-semibold text-gray-900">Dynamic Modules</h3>
          <p className="text-sm text-gray-500">
            These run inside Envoy on this template&apos;s gateways. If one crashes, every route on its gateway is affected.
          </p>
        </div>

        <p role="status" className={result ? 'text-sm text-green-700' : 'sr-only'}>{result}</p>
        {loadFailed && <p role="alert" className="text-sm text-red-700">Couldn&apos;t load the dynamic modules.</p>}
        {failure && (
          <div role="alert" className="p-3 bg-red-50 border border-red-200 rounded-lg text-sm text-red-700 space-y-2">
            <p>{failure.message}</p>
            {failure.policies.length > 0 && (
              <ul className="pl-5 list-disc font-mono text-xs">
                {failure.policies.map((policy) => <li key={policy}>{policy}</li>)}
              </ul>
            )}
            <Button variant="secondary" size="sm" onClick={() => run(failure.action)} isLoading={busy}>Try again</Button>
          </div>
        )}

        <ul className="space-y-3">
          {modules.map((m) => (
            <li key={`${m.sha256} ${m.url}`} className="p-4 border rounded-md flex items-start justify-between gap-4">
              <div className="min-w-0 space-y-1 text-sm">
                {m.url && <p className="font-mono break-all text-gray-900">{m.url}</p>}
                <p className="font-mono text-xs break-all text-gray-500">{m.sha256}</p>
                {m.stopped && (
                  <Badge variant="error">
                    Stopped{m.stoppedBy && ` by ${m.stoppedBy}`}
                    {m.stoppedAt && ` on ${new Date(m.stoppedAt).toLocaleString()}`}
                  </Badge>
                )}
                {m.routes.length + m.domains.length === 0 ? (
                  <p className="text-gray-500">Nothing uses this file.</p>
                ) : (
                  <p className="text-gray-700">
                    Used by{' '}
                    {[
                      ...m.routes.map((r) => ({ ...r, href: `/projects/${projectId}/domains/${r.domainId}/routes/${r.id}` })),
                      ...m.domains.map((d) => ({ ...d, href: `/projects/${projectId}/domains/${d.id}` })),
                    ].map((user, i) => (
                      <span key={user.id}>
                        {i > 0 && ', '}
                        <Link href={user.href} className="text-primary-600 hover:underline">{user.name}</Link>
                      </span>
                    ))}
                  </p>
                )}
              </div>
              {canManage && (
                <Button
                  variant={m.stopped ? 'secondary' : 'danger'}
                  size="sm"
                  className="shrink-0"
                  disabled={busy}
                  onClick={() => setAsking({ kind: m.stopped ? 'allow' : 'stop', sha256: m.sha256 })}
                >
                  {BUTTON[m.stopped ? 'allow' : 'stop']}
                </Button>
              )}
            </li>
          ))}
        </ul>

        {asking && (
          <Modal
            isOpen
            onClose={() => !busy && setAsking(null)}
            title={asking.kind === 'stop' ? 'Stop this module?' : 'Allow this module again?'}
          >
            <div data-testid="confirm-module" className="space-y-4">
              <p className="text-gray-600">
                {asking.kind === 'stop'
                  ? `This removes it from ${users} at once. Requests pass through without it until someone allows it again.`
                  : `It goes live again at once, without approval, on ${users}.`}
              </p>
              <div className="flex justify-end gap-3">
                <Button variant="secondary" onClick={() => setAsking(null)} disabled={busy}>Cancel</Button>
                <Button variant={asking.kind === 'stop' ? 'danger' : 'primary'} onClick={() => run(asking)} isLoading={busy}>
                  {BUTTON[asking.kind]}
                </Button>
              </div>
            </div>
          </Modal>
        )}
      </CardContent>
    </Card>
  );
}
