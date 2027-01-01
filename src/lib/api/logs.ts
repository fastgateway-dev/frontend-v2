import apiClient from './client';

export type LogsType = 'loki' | 'victorialogs';
export type LogsRange = '15m' | '1h' | '6h' | '24h' | '7d';
export type LogsSetupIssue = 'disabled' | 'text_format' | 'opentelemetry_sink' | 'missing_fields';

export interface LogEntry {
  time: string;
  method: string;
  path: string;
  /** 0 when the client left before an answer. */
  status: number;
  durationMs?: number;
  clientIp: string;
  reason?: string;
  reasonCode?: string;
  routeId?: string;
  routeName?: string;
  clientName?: string;
  details: Record<string, string>;
  otherFields?: Record<string, string>;
}

export interface LogsPage {
  configured: boolean;
  entries: LogEntry[];
  nextCursor?: string;
  valuesHidden: boolean;
  /** More requests shared one timestamp than can be told apart. */
  entriesSkipped?: boolean;
  setupIssue?: LogsSetupIssue;
}

export interface LogsQuery {
  range?: LogsRange;
  start?: string;
  end?: string;
  status?: string;
  method?: string;
  path?: string;
  requestId?: string;
  cursor?: string;
  reveal?: boolean;
}

export interface LogsTestResult {
  ok: boolean;
  error?: string;
  warning?: string;
}

export const logsApi = {
  get: async (
    projectId: string,
    target: { kind: 'route' | 'domain'; id: string },
    query: LogsQuery,
    signal?: AbortSignal
  ): Promise<LogsPage> => {
    const res = await apiClient.get<LogsPage>(`/projects/${projectId}/${target.kind}s/${target.id}/logs`, {
      params: query,
      signal,
    });
    return res.data;
  },

  testConnection: async (projectId: string): Promise<LogsTestResult> => {
    const res = await apiClient.post<LogsTestResult>(`/projects/${projectId}/logs/test-connection`);
    return res.data;
  },
};
