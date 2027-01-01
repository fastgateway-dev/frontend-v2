import apiClient from './client';
import { expectShape } from './expect-shape';
import type { AuditLog, PaginatedResponse } from '@/types';

interface CleanupResult {
  deleted: number;
  message: string;
}

// The log of a project and the system log have the same three endpoints, each
// under its own path.

const listLog = async (
  path: string,
  page: number,
  limit: number,
  resourceType?: string,
  action?: string,
  userId?: string
): Promise<PaginatedResponse<AuditLog>> => {
  const response = await apiClient.get(path, { params: { page, limit, resourceType, action, userId } });
  return expectShape<PaginatedResponse<AuditLog>>(
    response.data,
    (answer) => Array.isArray(answer.data) && typeof answer.pagination?.totalPages === 'number'
  );
};

/**
 * The error of a request for a file comes as a file too. Puts what the server
 * wrote in its place, as other failed requests have it.
 */
const unpackError = async (error: unknown): Promise<void> => {
  const response = (error as { response?: { data?: unknown } } | null)?.response;
  if (!(response?.data instanceof Blob) || !response.data.type.startsWith('application/json')) return;
  try {
    response.data = JSON.parse(await response.data.text());
  } catch {
    // Not the server's error after all.
  }
};

const exportLog = async (path: string, resourceType?: string, action?: string, userId?: string): Promise<Blob> => {
  try {
    const response = await apiClient.get(`${path}/export`, {
      params: { resourceType, action, userId },
      headers: { Accept: 'text/csv' },
      responseType: 'blob',
    });
    return expectShape<Blob>(response.data, (file) => Boolean(file.type?.startsWith('text/csv')));
  } catch (error) {
    await unpackError(error);
    throw error;
  }
};

const cleanupLog = async (path: string, days: number): Promise<CleanupResult> => {
  const response = await apiClient.delete(`${path}/cleanup`, { data: { days } });
  return expectShape<CleanupResult>(
    response.data,
    (result) => typeof result.deleted === 'number' && typeof result.message === 'string'
  );
};

const projectLog = (projectId: string) => `/projects/${projectId}/audit`;
/** The entries without a project. Owners only. */
const SYSTEM_LOG = '/settings/audit';

/** A list gives at most 100 entries a page. A clean-up takes at most 36500 days. */
export const auditApi = {
  list: (projectId: string, page = 1, limit = 20, resourceType?: string, action?: string, userId?: string) =>
    listLog(projectLog(projectId), page, limit, resourceType, action, userId),

  export: (projectId: string, resourceType?: string, action?: string, userId?: string) =>
    exportLog(projectLog(projectId), resourceType, action, userId),

  cleanup: (projectId: string, days: number) => cleanupLog(projectLog(projectId), days),

  listSystem: (page = 1, limit = 20, resourceType?: string, action?: string, userId?: string) =>
    listLog(SYSTEM_LOG, page, limit, resourceType, action, userId),

  exportSystem: (resourceType?: string, action?: string, userId?: string) =>
    exportLog(SYSTEM_LOG, resourceType, action, userId),

  cleanupSystem: (days: number) => cleanupLog(SYSTEM_LOG, days),
};
