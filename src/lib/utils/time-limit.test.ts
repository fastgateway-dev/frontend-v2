import { withTimeLimit } from './time-limit';

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

const hang = () => {
  const signals: AbortSignal[] = [];
  const request = (signal: AbortSignal) => {
    signals.push(signal);
    return new Promise<string>(() => {});
  };
  return { signals, request };
};

it('gives the answer that comes in time, and leaves no timer', async () => {
  await expect(withTimeLimit(1_000, async () => 'answer', 'late')).resolves.toBe('answer');
  expect(jest.getTimerCount()).toBe(0);
});

it('passes on a failure', async () => {
  await expect(withTimeLimit(1_000, () => Promise.reject(new Error('offline')), 'late')).rejects.toThrow('offline');
});

it('aborts the request at the limit, and its failure then counts for nothing', async () => {
  let signal!: AbortSignal;
  const request = (given: AbortSignal) => {
    signal = given;
    return new Promise<string>((_resolve, reject) => given.addEventListener('abort', () => reject(new Error('aborted'))));
  };
  const result = withTimeLimit(1_000, request, 'late');
  await jest.advanceTimersByTimeAsync(999);
  expect(signal.aborted).toBe(false);

  await jest.advanceTimersByTimeAsync(1);

  await expect(result).resolves.toBe('late');
  expect(signal.aborted).toBe(true);
});

it('can be stopped before the limit, and then starts nothing more', async () => {
  const { signals, request } = hang();
  const stop = new AbortController();
  const result = withTimeLimit(1_000, request, 'late', stop.signal);

  stop.abort();

  await expect(result).resolves.toBe('late');
  expect(signals[0].aborted).toBe(true);
  await expect(withTimeLimit(1_000, request, 'late', stop.signal)).resolves.toBe('late');
  expect(signals).toHaveLength(1);
  expect(jest.getTimerCount()).toBe(0);
});
