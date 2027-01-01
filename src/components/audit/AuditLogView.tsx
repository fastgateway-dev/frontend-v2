'use client';

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { FileText, Download, Trash2 } from 'lucide-react';
import { Card, CardContent, Badge, Button, Modal, Input } from '@/components/ui';
import { saveRefusal, serverError } from '@/lib/utils/settings-error';
import type { AuditLog, PaginatedResponse } from '@/types';

/** The server gives at most 100. */
const PAGE_SIZE = 50;
/** The server refuses more. */
const MAX_CLEANUP_DAYS = 36500;

interface AuditLogViewProps {
  title: string;
  description?: string;
  /** Which entries a clean-up can delete, in a sentence. Shown before it. */
  cleanupScope: string;
  /** Must stay the same function: the log is loaded afresh when it changes. */
  list: (page: number, limit: number) => Promise<PaginatedResponse<AuditLog>>;
  exportCsv: () => Promise<Blob>;
  cleanup: (days: number) => Promise<{ deleted: number; message: string }>;
  /** The name of the exported file, without the date and the extension. */
  exportName: string;
  /** What else to say about an entry, next to who did it and when. */
  entryDetails?: (log: AuditLog) => string[];
  /** What to show at the end of an entry, such as a link. */
  entryAction?: (log: AuditLog) => ReactNode;
}

interface Shown {
  logs: AuditLog[];
  page: number;
  totalPages: number;
  total: number;
}

/**
 * The number of days, or null when it is not one that the server takes. Digits
 * only: "1.000" and "1,000" mean a thousand to some people and one to others,
 * and a clean-up with the wrong one can't be undone.
 */
const parseDays = (text: string): number | null => {
  const days = /^\d+$/.test(text) ? Number(text) : 0;
  return days >= 1 && days <= MAX_CLEANUP_DAYS ? days : null;
};

interface Failure {
  /** The server's own text, if it gave one. */
  reason?: string;
  isForbidden: boolean;
}

const toFailure = (error: unknown): Failure => ({
  reason: serverError(error)?.replace(/\.$/, ''),
  isForbidden: (error as { response?: { status?: number } } | null)?.response?.status === 403,
});

const getActionBadge = (action: string) => {
  switch (action) {
    case 'create':
      return <Badge variant="success">CREATE</Badge>;
    case 'update':
      return <Badge variant="warning">UPDATE</Badge>;
    case 'delete':
      return <Badge variant="error">DELETE</Badge>;
    case 'approve':
      return <Badge variant="success">APPROVED</Badge>;
    case 'reject':
      return <Badge variant="error">REJECTED</Badge>;
    default:
      return <Badge>{action.toUpperCase()}</Badge>;
  }
};

function Problem({ children }: { children: ReactNode }) {
  return (
    <div
      role="alert"
      className="mb-4 flex items-center justify-between gap-4 p-4 bg-red-50 border border-red-200 rounded-lg text-sm text-red-700"
    >
      {children}
    </div>
  );
}

function Entry({ log, details, action }: { log: AuditLog; details: string[]; action: ReactNode }) {
  const domainName = log.details?.domainName;
  const secondLine = [`by ${log.username}`, ...details, new Date(log.createdAt).toLocaleString()].join(' · ');
  return (
    <Card>
      <CardContent className="py-3">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            {getActionBadge(log.action)}
            <div className="min-w-0 break-words">
              <p className="font-medium text-gray-900">
                {log.resourceType} {log.resourceName && `"${log.resourceName}"`}
                {typeof domainName === 'string' && domainName ? (
                  <span className="text-sm font-normal text-gray-500 ml-1">({domainName})</span>
                ) : null}
              </p>
              <p className="text-sm text-gray-500">{secondLine}</p>
            </div>
          </div>
          {action}
        </div>
      </CardContent>
    </Card>
  );
}

/** An audit log with its pages, export and clean-up. For another log, give it another key. */
export function AuditLogView({
  title,
  description = 'Track all changes and actions',
  cleanupScope,
  list,
  exportCsv,
  cleanup,
  exportName,
  entryDetails,
  entryAction,
}: AuditLogViewProps) {
  const [shown, setShown] = useState<Shown | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<(Failure & { page: number }) | null>(null);
  const latestLoad = useRef(0);

  const [isExporting, setIsExporting] = useState(false);
  const [exportError, setExportError] = useState<Failure | null>(null);

  const [showCleanupModal, setShowCleanupModal] = useState(false);
  const [cleanupDays, setCleanupDays] = useState('90');
  const [isCleaning, setIsCleaning] = useState(false);
  const [cleanupResult, setCleanupResult] = useState<{ text: string; isError: boolean } | null>(null);
  const days = parseDays(cleanupDays);

  /** Shows a page once it is there. Until then, and when that fails, what was on screen stays. */
  const load = useCallback(
    async (page: number) => {
      latestLoad.current += 1;
      const thisLoad = latestLoad.current;
      const isLatest = () => latestLoad.current === thisLoad;
      setIsLoading(true);
      try {
        let answer = await list(page, PAGE_SIZE);
        // Someone may have cleaned up meanwhile.
        const lastPage = Math.max(1, answer.pagination.totalPages);
        if (page > lastPage) answer = await list(lastPage, PAGE_SIZE);
        if (!isLatest()) return;
        const { total, totalPages } = answer.pagination;
        setShown({ logs: answer.data, page: Math.min(page, lastPage), total, totalPages });
        setLoadError(null);
      } catch (error) {
        if (isLatest()) {
          setLoadError({ ...toFailure(error), page });
        }
      } finally {
        if (isLatest()) setIsLoading(false);
      }
    },
    [list]
  );

  useEffect(() => {
    load(1);
  }, [load]);

  const handleExportCSV = async () => {
    setIsExporting(true);
    setExportError(null);
    try {
      const blob = await exportCsv();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const date = new Date().toISOString().split('T')[0];
      a.download = `${exportName}-${date}.csv`;
      document.body.appendChild(a);
      a.click();
      window.URL.revokeObjectURL(url);
      document.body.removeChild(a);
    } catch (error) {
      setExportError(toFailure(error));
    } finally {
      setIsExporting(false);
    }
  };

  const handleCleanup = async () => {
    if (days === null) return;

    setIsCleaning(true);
    setCleanupResult(null);
    try {
      const result = await cleanup(days);
      setCleanupResult({ text: result.message, isError: false });
      // The clean-up is an entry itself.
      load(1);
    } catch (error) {
      const refusal = saveRefusal(error);
      setCleanupResult({
        text: refusal
          ? `Failed to cleanup audit logs: ${refusal}`
          : 'The server did not answer as expected, so the old logs may or may not be deleted. Reload the page to see.',
        isError: true,
      });
    } finally {
      setIsCleaning(false);
    }
  };

  const closeCleanup = () => {
    setShowCleanupModal(false);
    setCleanupResult(null);
  };

  const cleanupMessage = cleanupResult && (
    <p
      role={cleanupResult.isError ? 'alert' : 'status'}
      className={`text-sm p-3 rounded break-words ${
        cleanupResult.isError ? 'text-red-700 bg-red-50' : 'text-gray-700 bg-gray-50'
      }`}
    >
      {cleanupResult.text}
    </p>
  );

  if (!shown && !loadError) {
    return (
      <div className="p-8">
        <div className="animate-pulse space-y-4">
          <div className="h-8 bg-gray-200 rounded w-1/4" />
          <div className="h-32 bg-gray-200 rounded" />
        </div>
      </div>
    );
  }

  return (
    <div className="p-8">
      <div className="flex items-center justify-between gap-4 mb-6">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">{title}</h1>
          <p className="text-gray-600 mt-1">{description}</p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <Button
            variant="danger"
            onClick={() => {
              setCleanupResult(null);
              // While a clean-up runs, the dialog shows the number that was sent.
              if (!isCleaning) setCleanupDays('90');
              setShowCleanupModal(true);
            }}
          >
            <Trash2 className="h-4 w-4" />
            Cleanup
          </Button>
          <button
            onClick={handleExportCSV}
            disabled={isExporting || !shown?.logs.length}
            className="inline-flex items-center gap-2 px-4 py-2 bg-white border border-gray-300 rounded-lg text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <Download className="h-4 w-4" />
            {isExporting ? 'Exporting...' : 'Export CSV'}
          </button>
        </div>
      </div>

      {exportError && (
        <Problem>
          The audit log could not be exported{exportError.reason && `: ${exportError.reason}`}.
          {!exportError.isForbidden && ' Try again.'}
        </Problem>
      )}
      {loadError && (
        <Problem>
          <p className="min-w-0 break-words">
            The audit log could not be loaded: {loadError.reason ?? 'the server did not answer as expected'}.
            {shown && ' The logs below were loaded before.'}
          </p>
          {!loadError.isForbidden && (
            <Button variant="secondary" size="sm" onClick={() => load(loadError.page)} isLoading={isLoading}>
              Try again
            </Button>
          )}
        </Problem>
      )}
      {/* The dialog was closed before the clean-up ended. */}
      {!showCleanupModal && cleanupMessage && <div className="mb-4">{cleanupMessage}</div>}

      {shown && shown.logs.length === 0 && (
        <Card>
          <CardContent className="py-12 text-center">
            <FileText className="h-12 w-12 text-gray-400 mx-auto mb-4" />
            <h3 className="text-lg font-medium text-gray-900 mb-2">No audit logs yet</h3>
            <p className="text-gray-600">Actions will be logged here</p>
          </CardContent>
        </Card>
      )}
      {shown && shown.logs.length > 0 && (
        <>
          <div className="space-y-3">
            {shown.logs.map((log) => (
              <Entry key={log.id} log={log} details={entryDetails?.(log) ?? []} action={entryAction?.(log)} />
            ))}
          </div>

          {shown.totalPages > 1 && (
            <div className="flex items-center justify-between mt-4">
              <p className="text-sm text-gray-500">
                Showing {(shown.page - 1) * PAGE_SIZE + 1}-{Math.min(shown.page * PAGE_SIZE, shown.total)} of{' '}
                {shown.total} logs
              </p>
              <div className="flex items-center gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={isLoading || shown.page <= 1}
                  onClick={() => load(shown.page - 1)}
                >
                  Previous
                </Button>
                <span className="px-3 py-1 text-sm text-gray-700">
                  Page {shown.page} of {shown.totalPages}
                </span>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={isLoading || shown.page >= shown.totalPages}
                  onClick={() => load(shown.page + 1)}
                >
                  Next
                </Button>
              </div>
            </div>
          )}
        </>
      )}

      <Modal isOpen={showCleanupModal} onClose={closeCleanup} title="Cleanup Audit Logs">
        <div className="space-y-4">
          <p className="text-gray-600">
            {days === null
              ? 'This will permanently delete old audit logs.'
              : `This will permanently delete audit logs older than ${days} ${days === 1 ? 'day' : 'days'}.`}{' '}
            This action cannot be undone.
          </p>
          <p className="text-gray-600">{cleanupScope}</p>

          <Input
            id="cleanup-days"
            label="Delete logs older than (days)"
            // Not a number field: that can show one thing and give another.
            type="text"
            inputMode="numeric"
            autoComplete="off"
            value={cleanupDays}
            onChange={(e) => setCleanupDays(e.target.value)}
            disabled={isCleaning}
            error={
              days === null
                ? `Write the days with digits only, for example 1000. At least 1, at most ${MAX_CLEANUP_DAYS}.`
                : undefined
            }
          />

          {cleanupMessage}

          <div className="flex justify-end gap-3 pt-4">
            <Button variant="secondary" onClick={closeCleanup}>
              Cancel
            </Button>
            <Button
              variant="primary"
              onClick={handleCleanup}
              disabled={isCleaning || days === null}
              className="bg-red-600 hover:bg-red-700"
            >
              {isCleaning ? 'Deleting...' : 'Delete Old Logs'}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
