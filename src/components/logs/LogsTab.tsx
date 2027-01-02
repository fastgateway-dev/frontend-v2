'use client';

import { Fragment, useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { AlertTriangle, ChevronDown, ChevronRight, Eye, EyeOff, RefreshCw } from 'lucide-react';
import { Button, Input, Select } from '@/components/ui';
import { logsApi, type LogEntry, type LogsPage, type LogsQuery, type LogsRange, type LogsSetupIssue } from '@/lib/api/logs';

interface LogsTabProps {
  kind: 'route' | 'domain';
  projectId: string;
  domainId: string;
  routeId?: string;
  /** Owners and project admins: may set the log system up and show hidden values. */
  isAdmin: boolean;
}

interface Filters {
  range: LogsRange | 'custom';
  start: string; // value of a datetime-local input
  end: string;
  status: string;
  method: string;
  path: string;
  requestId: string;
}

const NO_FILTERS: Filters = { range: '15m', start: '', end: '', status: '', method: '', path: '', requestId: '' };

const RANGES = [
  { value: '15m', label: 'Last 15 minutes' },
  { value: '1h', label: 'Last hour' },
  { value: '6h', label: 'Last 6 hours' },
  { value: '24h', label: 'Last 24 hours' },
  { value: '7d', label: 'Last 7 days' },
  { value: 'custom', label: 'Exact time…' },
];
const METHODS = ['', 'GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'].map((m) => ({ value: m, label: m || 'Any method' }));

const SETUP_ISSUES: Record<LogsSetupIssue, string> = {
  disabled: 'Access logs are turned off in this domain’s gateway template.',
  text_format: 'This domain’s gateway template writes access logs as text. Choose “JSON (recommended)” there to see them here.',
  opentelemetry_sink: 'This domain’s gateway template sends access logs to OpenTelemetry. Only logs written to the pods’ output can be shown here.',
  missing_fields: 'This domain’s gateway template uses a JSON access log format without the fields this tab needs: :authority, response_code and route_name. In the template, choose “JSON (recommended)”, then redeploy its gateways.',
};

const WEEK = 7 * 24 * 3600 * 1000;

/** The query for the filters, or what is wrong with them. */
function toQuery(f: Filters, reveal: boolean): { query: LogsQuery; error?: undefined } | { query?: undefined; error: string } {
  const query: LogsQuery = {};
  if (f.range === 'custom') {
    const start = new Date(f.start);
    const end = new Date(f.end);
    if (isNaN(+start) || isNaN(+end)) return { error: 'Enter a start and an end.' };
    if (+end <= +start) return { error: 'The end must be after the start.' };
    if (+end - +start > WEEK) return { error: 'At most 7 days can be searched at once.' };
    query.start = start.toISOString();
    query.end = end.toISOString();
  } else {
    query.range = f.range;
  }
  const status = f.status.trim().toLowerCase();
  if (status) {
    if (!/^([1-5]xx|\d{3}|0)$/.test(status)) return { error: 'Status must be a code such as 503, or a class such as 5xx.' };
    query.status = status;
  }
  if (!reveal && f.path.includes('?')) {
    return { error: 'The path filter can’t include a query string while its values are hidden.' };
  }
  if (f.method) query.method = f.method;
  if (f.path.trim()) query.path = f.path.trim();
  if (f.requestId.trim()) query.requestId = f.requestId.trim();
  if (reveal) query.reveal = true;
  return { query };
}

interface Failure {
  message: string;
  detail?: string;
}

function toFailure(err: unknown): Failure {
  const data = (err as { response?: { data?: { message?: string; error?: string; detail?: string } } }).response?.data;
  const text = data?.message || data?.error || 'Access logs could not be loaded';
  return { message: text.charAt(0).toUpperCase() + text.slice(1), detail: data?.detail };
}

export function LogsTab({ kind, projectId, domainId, routeId, isAdmin }: LogsTabProps) {
  const [draft, setDraft] = useState<Filters>(NO_FILTERS);
  const [applied, setApplied] = useState<Filters>(NO_FILTERS);
  const [reveal, setReveal] = useState(false);
  const [page, setPage] = useState<LogsPage | null>(null);
  const [loadedAt, setLoadedAt] = useState<Date | null>(null);
  const [loading, setLoading] = useState<'newest' | 'older' | null>(null);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [filterError, setFilterError] = useState<string | null>(null);
  const [open, setOpen] = useState<ReadonlySet<number>>(new Set());
  const request = useRef<AbortController | null>(null);

  const targetId = kind === 'route' ? routeId : domainId;

  const load = useCallback(
    async (cursor?: string) => {
      const { query } = toQuery(applied, reveal);
      if (!query || !targetId) return;
      request.current?.abort();
      const controller = new AbortController();
      request.current = controller;
      setLoading(cursor ? 'older' : 'newest');
      setFailure(null);
      try {
        const res = await logsApi.get(projectId, { kind, id: targetId }, { ...query, cursor }, controller.signal);
        if (controller.signal.aborted) return;
        setPage((prev) => (cursor && prev ? {
                ...res,
                entries: [...prev.entries, ...res.entries],
                entriesSkipped: prev.entriesSkipped || res.entriesSkipped,
              } : res));
        if (!cursor) {
          setLoadedAt(new Date());
          setOpen(new Set());
        }
      } catch (err) {
        if (!controller.signal.aborted) setFailure(toFailure(err));
      } finally {
        if (!controller.signal.aborted) setLoading(null);
      }
    },
    [applied, reveal, projectId, kind, targetId]
  );

  useEffect(() => {
    load();
    return () => request.current?.abort();
  }, [load]);

  // Entries of another search, or with values that are to be hidden again,
  // must not stay on screen if the next request fails.
  const clear = () => {
    setPage(null);
    setLoadedAt(null);
    setOpen(new Set());
  };

  const apply = (next: Filters) => {
    const { error } = toQuery(next, reveal);
    setFilterError(error ?? null);
    if (error) return;
    clear();
    setApplied({ ...next });
  };

  /** For choices that are complete with one click. */
  const choose = (change: Partial<Filters>) => {
    const next = { ...draft, ...change };
    setDraft(next);
    if (next.range !== 'custom' || (next.start && next.end)) apply(next);
  };

  const toggleReveal = () => {
    const next = !reveal;
    clear();
    if (!next && applied.path.includes('?')) {
      setDraft({ ...draft, path: '' });
      setApplied({ ...applied, path: '' });
    }
    setFilterError(null);
    setReveal(next);
  };

  if (page && !page.configured) {
    return (
      <div className="rounded-lg border border-dashed border-gray-300 bg-gray-50 p-8 text-center text-sm text-gray-600">
        <p>No log system is set for this project, so its access logs can&apos;t be shown.</p>
        {isAdmin ? (
          <Link href={`/projects/${projectId}/settings#access-logs`} className="mt-2 inline-block text-blue-600 hover:underline">
            Connect Loki or VictoriaLogs →
          </Link>
        ) : (
          <p className="mt-2">A project admin can connect Loki or VictoriaLogs in the project settings.</p>
        )}
      </div>
    );
  }

  const entries = page?.entries ?? [];
  const filtered = Boolean(applied.status || applied.method || applied.path || applied.requestId);
  const columns = kind === 'domain' ? 9 : 8;

  return (
    <div className="space-y-4">
      <form
        className="flex flex-wrap items-end gap-3"
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          apply(draft);
        }}
      >
        <div className="w-48">
          <Select id="logs-range" label="Time" options={RANGES} value={draft.range} onChange={(e) => choose({ range: e.target.value as Filters['range'] })} />
        </div>
        {draft.range === 'custom' && (
          <>
            <Input id="logs-start" label="From" type="datetime-local" step={1} value={draft.start} onChange={(e) => setDraft({ ...draft, start: e.target.value })} />
            <Input id="logs-end" label="To" type="datetime-local" step={1} value={draft.end} onChange={(e) => setDraft({ ...draft, end: e.target.value })} />
          </>
        )}
        <div className="w-40">
          <Select id="logs-method" label="Method" options={METHODS} value={draft.method} onChange={(e) => choose({ method: e.target.value })} />
        </div>
        <div className="w-28">
          <Input id="logs-status" label="Status" placeholder="5xx, 404" value={draft.status} onChange={(e) => setDraft({ ...draft, status: e.target.value })} />
        </div>
        <div className="min-w-40 flex-1">
          <Input id="logs-path" label="Path contains" placeholder="/login" maxLength={512} value={draft.path} onChange={(e) => setDraft({ ...draft, path: e.target.value })} />
        </div>
        <div className="min-w-40 flex-1">
          <Input id="logs-request-id" label="Request ID" maxLength={512} value={draft.requestId} onChange={(e) => setDraft({ ...draft, requestId: e.target.value })} />
        </div>
        <Button type="submit">Search</Button>
      </form>
      {filterError && <p role="alert" className="text-sm text-red-600">{filterError}</p>}

      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <span className="text-gray-500">{loadedAt ? `Loaded at ${loadedAt.toLocaleTimeString()}` : ''}</span>
        <div className="flex gap-2">
          {isAdmin && (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={toggleReveal}
              title={reveal ? undefined : 'Shows query string values and fields of custom log formats. This is recorded in the audit log.'}
            >
              {reveal ? <EyeOff className="mr-1 h-4 w-4" /> : <Eye className="mr-1 h-4 w-4" />}
              {reveal ? 'Hide values' : 'Show values'}
            </Button>
          )}
          <Button type="button" variant="secondary" size="sm" onClick={() => load()} disabled={loading !== null}>
            <RefreshCw className={`mr-1 h-4 w-4 ${loading === 'newest' ? 'animate-spin' : ''}`} />
            Refresh
          </Button>
        </div>
      </div>

      {failure && (
        <div role="alert" className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-800">
          <AlertTriangle className="mt-0.5 h-4 w-4 flex-shrink-0 text-red-600" />
          <div className="min-w-0">
            <p className="font-medium">{failure.message}</p>
            {failure.detail && <p className="mt-1 break-words">{failure.detail}</p>}
            {loadedAt && entries.length > 0 && <p className="mt-1">The requests below are from {loadedAt.toLocaleTimeString()}.</p>}
          </div>
        </div>
      )}

      {!page && loading && <p className="py-8 text-center text-sm text-gray-500">Loading requests…</p>}

      {page && entries.length === 0 && (
        <div className="rounded-lg border border-dashed border-gray-300 bg-gray-50 p-8 text-center text-sm text-gray-600">
          {page.setupIssue ? (
            <p>{SETUP_ISSUES[page.setupIssue]}</p>
          ) : page.nextCursor ? (
            <p>None of the newest log entries belong here. There may be older ones.</p>
          ) : (
            <p>{filtered ? 'No requests match these filters in this time range.' : 'No requests in this time range.'}</p>
          )}
        </div>
      )}

      {entries.length > 0 && (
        <div className="overflow-x-auto rounded-lg border border-gray-200">
          <table className="w-full text-left text-sm">
            <thead className="bg-gray-50 text-xs text-gray-500">
              <tr>
                <th className="w-8 px-2 py-2"><span className="sr-only">Details</span></th>
                {['Time', 'Method', 'Path', ...(kind === 'domain' ? ['Route'] : []), 'Status', 'Duration', 'Client IP', 'Reason'].map((h) => (
                  <th key={h} scope="col" className="px-3 py-2 font-medium">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {entries.map((e, i) => (
                <Row
                  key={i}
                  entry={e}
                  columns={columns}
                  routeHref={kind === 'domain' && e.routeId ? `/projects/${projectId}/domains/${domainId}/routes/${e.routeId}` : undefined}
                  showRoute={kind === 'domain'}
                  isOpen={open.has(i)}
                  onToggle={() =>
                    setOpen((prev) => {
                      const next = new Set(prev);
                      if (!next.delete(i)) next.add(i);
                      return next;
                    })
                  }
                />
              ))}
            </tbody>
          </table>
        </div>
      )}

      {page?.entriesSkipped && (
        <p className="text-sm text-amber-700">
          Some requests may be missing here: too many have exactly the same time in the log system. Filters or a log collector
          that keeps fractions of a second help.
        </p>
      )}

      {page?.nextCursor && (
        <div className="text-center">
          <Button type="button" variant="secondary" onClick={() => load(page.nextCursor)} disabled={loading !== null}>
            {loading === 'older' ? 'Loading…' : 'Load older'}
          </Button>
        </div>
      )}
    </div>
  );
}

const statusColor = (status: number) =>
  status >= 500 ? 'text-red-700' : status >= 400 || status === 0 ? 'text-amber-700' : 'text-green-700';

interface RowProps {
  entry: LogEntry;
  columns: number;
  showRoute: boolean;
  routeHref?: string;
  isOpen: boolean;
  onToggle: () => void;
}

function Row({ entry: e, columns, showRoute, routeHref, isOpen, onToggle }: RowProps) {
  const time = new Date(e.time);
  return (
    <Fragment>
      <tr className="align-top hover:bg-gray-50">
        <td className="px-2 py-2">
          <button
            type="button"
            onClick={onToggle}
            aria-expanded={isOpen}
            aria-label={`Details of ${e.method} ${e.path}`}
            className="rounded p-0.5 text-gray-400 hover:text-gray-700"
          >
            {isOpen ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
          </button>
        </td>
        <td className="whitespace-nowrap px-3 py-2 text-gray-600" title={e.time}>
          {time.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}{' '}
          {time.toLocaleTimeString(undefined, { hour12: false })}.{String(time.getMilliseconds()).padStart(3, '0')}
        </td>
        <td className="px-3 py-2 font-medium">{e.method}</td>
        <td className="max-w-md truncate px-3 py-2 font-mono text-xs leading-5" title={e.path}>{e.path}</td>
        {showRoute && (
          <td className="px-3 py-2">
            {routeHref ? <Link href={routeHref} className="text-blue-600 hover:underline">{e.routeName}</Link> : <span className="text-gray-400">None</span>}
          </td>
        )}
        <td className={`px-3 py-2 font-medium ${statusColor(e.status)}`}>{e.status || 'None'}</td>
        <td className="whitespace-nowrap px-3 py-2 text-gray-600">{e.durationMs === undefined ? '' : `${e.durationMs} ms`}</td>
        <td className="whitespace-nowrap px-3 py-2 text-gray-600">{e.clientIp}</td>
        <td className="px-3 py-2">
          {e.reason}
          {e.reasonCode && <span className="block break-all text-xs text-gray-500">{e.reasonCode}</span>}
        </td>
      </tr>
      {isOpen && (
        <tr>
          <td colSpan={columns} className="bg-gray-50 px-4 py-3">
            <FieldList fields={{ path: e.path, ...(e.clientName ? { client: e.clientName } : {}), ...e.details }} />
            {e.otherFields && (
              <>
                <p className="mb-1 mt-3 text-xs font-medium text-gray-500">Other fields in the log</p>
                <FieldList fields={e.otherFields} />
              </>
            )}
          </td>
        </tr>
      )}
    </Fragment>
  );
}

function FieldList({ fields }: { fields: Record<string, string> }) {
  const names = Object.keys(fields);
  return (
    <dl className="grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1 text-xs">
      {names.map((name) => (
        <Fragment key={name}>
          <dt className="text-gray-500">{name}</dt>
          <dd className="break-all font-mono">{fields[name]}</dd>
        </Fragment>
      ))}
    </dl>
  );
}
