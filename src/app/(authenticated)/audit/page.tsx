'use client';

import { AuditLogView } from '@/components/audit/AuditLogView';
import { auditApi } from '@/lib/api';
import type { AuditLog } from '@/types';

const SCOPE =
  'Only entries that belong to no project, such as sign-ins, user changes and the entries of deleted projects.';

const METHODS = new Map([
  ['password', 'password'],
  ['oidc', 'OIDC'],
  ['jwt', 'JWT from a proxy'],
]);

/** The value when it is a text that says something. Details can hold anything. */
const textOf = (value: unknown) => (typeof value === 'string' && value.trim() ? value : undefined);

const signInOf = (log: AuditLog) => {
  const method = textOf(log.details?.method);
  const provider = textOf(log.details?.provider);
  const name = method && (METHODS.get(method) ?? method);
  return name && provider ? `${name} (${provider})` : name ?? provider;
};

const cleanupOf = (log: AuditLog) => {
  const { days, deleted } = log.details ?? {};
  if (log.resourceType !== 'audit_log' || typeof days !== 'number' || typeof deleted !== 'number') return undefined;
  return `older than ${days} ${days === 1 ? 'day' : 'days'}, ${deleted} deleted`;
};

/** How someone signed in, what a clean-up deleted, and the IP address. */
const entryDetails = (log: AuditLog) =>
  [signInOf(log), cleanupOf(log), textOf(log.ipAddress)].filter((text) => text !== undefined);

export default function SystemAuditLogPage() {
  return (
    <AuditLogView
      title="System Audit Log"
      description={SCOPE}
      cleanupScope={SCOPE}
      list={auditApi.listSystem}
      exportCsv={auditApi.exportSystem}
      cleanup={auditApi.cleanupSystem}
      exportName="system-audit-log"
      entryDetails={entryDetails}
    />
  );
}
