import type { DomainEntrypoint } from '@/types';

/** How far the request for a domain's entry point has got. */
export type EntrypointFetch =
  | { state: 'loading' }
  | { state: 'loaded'; data: DomainEntrypoint }
  | { state: 'failed'; httpStatus?: number };

/** What the "Point your DNS here" box shows. */
export type DnsTargetView =
  | { kind: 'hidden' }
  | { kind: 'loading' }
  | { kind: 'ready'; hostname: string; rows: { value: string; label: string }[]; shared: boolean }
  | { kind: 'waiting'; message: string }
  | { kind: 'error'; message: string };

const WAITING = 'Waiting for the load balancer address';

export function dnsTargetView(dnsManaged: boolean, fetch: EntrypointFetch): DnsTargetView {
  if (dnsManaged) return { kind: 'hidden' };
  if (fetch.state === 'loading') return { kind: 'loading' };
  if (fetch.state === 'failed') {
    return {
      kind: 'error',
      message:
        fetch.httpStatus === 502
          ? "Couldn't read the load balancer address from the cluster. Try again later."
          : "Couldn't load the load balancer address.",
    };
  }

  const { hostname, ready, addresses, mode, status, statusMessage } = fetch.data;
  if (ready && addresses.length > 0) {
    return {
      kind: 'ready',
      hostname,
      rows: addresses.map(({ value, recordType }) => ({ value, label: `${value} (${recordType})` })),
      shared: mode === 'shared',
    };
  }
  return {
    kind: 'waiting',
    message:
      status === 'error' && statusMessage
        ? `${WAITING}. The domain reports an error: ${statusMessage}`
        : WAITING,
  };
}

/** The fetch state for a failed request, with the HTTP status when there was an answer. */
export function entrypointFetchError(error: unknown): EntrypointFetch {
  const httpStatus = (error as { response?: { status?: number } } | null)?.response?.status;
  return httpStatus === undefined ? { state: 'failed' } : { state: 'failed', httpStatus };
}
