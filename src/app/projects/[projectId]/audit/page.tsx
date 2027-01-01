'use client';

import { useCallback } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { AuditLogView } from '@/components/audit/AuditLogView';
import { auditApi } from '@/lib/api';
import type { AuditLog } from '@/types';

export default function AuditLogPage() {
  const params = useParams();
  const projectId = params.projectId as string;

  const list = useCallback((page: number, limit: number) => auditApi.list(projectId, page, limit), [projectId]);

  const approvalLink = (log: AuditLog) => {
    const approvalId = log.details?.approvalId;
    if (typeof approvalId !== 'string' || !approvalId) return null;
    const approvals = log.details?.approvalEntityType === 'client_attachment' ? 'client-approvals' : 'approvals';
    return (
      <Link
        href={`/projects/${projectId}/${approvals}/${encodeURIComponent(approvalId)}`}
        className="inline-flex items-center gap-1 text-xs text-blue-600 hover:text-blue-800 hover:underline whitespace-nowrap"
      >
        View Approval
        <ArrowRight className="h-3 w-3" />
      </Link>
    );
  };

  return (
    <AuditLogView
      key={projectId}
      title="Audit Log"
      cleanupScope="Only entries of this project."
      list={list}
      exportCsv={() => auditApi.export(projectId)}
      cleanup={(days) => auditApi.cleanup(projectId, days)}
      exportName={`audit-log-${projectId}`}
      entryAction={approvalLink}
    />
  );
}
