/**
 * Returns `data` when it is an object that `isValid` accepts, and throws
 * otherwise. An access proxy whose own login has expired can answer 200 with
 * its login page. Taken for settings, that would be an empty form, which could
 * then be saved over the real ones.
 */
export function expectShape<T>(data: unknown, isValid: (data: Partial<T>) => boolean): T {
  if (typeof data === 'object' && data !== null && isValid(data as Partial<T>)) {
    return data as T;
  }
  throw new Error('The answer is not what the server would send');
}
