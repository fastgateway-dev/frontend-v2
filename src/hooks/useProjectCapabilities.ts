'use client';

import { useEffect, useState } from 'react';
import { projectsApi } from '@/lib/api';
import type { ProjectCapabilities } from '@/types';

export interface UseProjectCapabilitiesResult {
  capabilities: ProjectCapabilities | null;
  fetchFailed: boolean;
}

export function useProjectCapabilities(projectId: string): UseProjectCapabilitiesResult {
  // Tagged with its project, so one project's answer is never shown for another.
  const [result, setResult] = useState<(UseProjectCapabilitiesResult & { projectId: string }) | null>(null);

  useEffect(() => {
    let cancelled = false;
    projectsApi
      .getCapabilities(projectId)
      .then((capabilities) => {
        if (!cancelled) setResult({ projectId, capabilities, fetchFailed: false });
      })
      .catch(() => {
        console.warn('Failed to fetch project capabilities - Envoy Gateway feature availability unknown');
        if (!cancelled) setResult({ projectId, capabilities: null, fetchFailed: true });
      });
    return () => {
      cancelled = true;
    };
  }, [projectId]);

  const current = result?.projectId === projectId ? result : null;
  return {
    capabilities: current?.capabilities ?? null,
    fetchFailed: current?.fetchFailed ?? false,
  };
}
