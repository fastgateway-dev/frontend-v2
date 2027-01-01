/**
 * Runs `request`, but waits no longer than `ms`, or until `stop` is aborted.
 * Then it aborts the request and gives `late`; what the request still answers
 * counts for nothing. Rejects only when the request fails in time.
 */
export async function withTimeLimit<T>(
  ms: number,
  request: (signal: AbortSignal) => Promise<T>,
  late: T,
  stop?: AbortSignal
): Promise<T> {
  if (stop?.aborted) return late;
  const controller = new AbortController();
  let giveUp!: () => void;
  const limit = new Promise<T>((resolve) => {
    giveUp = () => {
      // Before the abort, so that `late` comes ahead of the failure it causes.
      resolve(late);
      controller.abort();
    };
  });
  const timer = setTimeout(giveUp, ms);
  stop?.addEventListener('abort', giveUp);
  try {
    return await Promise.race([request(controller.signal), limit]);
  } finally {
    clearTimeout(timer);
    stop?.removeEventListener('abort', giveUp);
  }
}
