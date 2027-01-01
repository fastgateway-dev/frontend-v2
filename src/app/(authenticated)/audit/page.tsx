'use client';

import { AuditLogView } from '@/components/audit/AuditLogView';
import { auditApi } from '@/lib/api';

export default function SystemAuditLogPage() {
  return (
    <AuditLogView
      title="System Audit Log"
      scope="Only entries that belong to no project, such as sign-ins, user changes and the entries of deleted projects."
      list={auditApi.listSystem}
      exportCsv={auditApi.exportSystem}
      cleanup={auditApi.cleanupSystem}
      exportName="system-audit-log"
    />
  );
}
