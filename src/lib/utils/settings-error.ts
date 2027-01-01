/** What to say when a save got no usable answer: it may have arrived. */
export const SAVE_UNCERTAIN =
  'The server did not answer as expected, so your changes may not be saved. Try again.';

/**
 * Reads what is stored before a save that replaces it, so that a page opened a
 * while ago doesn't undo a later change, such as a new allowlist. Returns why
 * nothing may be saved, or undefined when the page is up to date. A change made
 * between this read and the save is not seen.
 */
export async function staleProblem<T>(
  read: () => Promise<T>,
  isUpToDate: (stored: T) => boolean
): Promise<string | undefined> {
  try {
    if (isUpToDate(await read())) return undefined;
    return 'Nothing was saved, because these settings changed since you opened this page. Reload the page to see them, then make your changes again.';
  } catch {
    return 'Nothing was saved, because the stored settings could not be read. Try again.';
  }
}

/** The server's own text for a failed request, or undefined when it gave none. */
export function serverError(error: unknown): string | undefined {
  const text = (error as { response?: { data?: { error?: unknown } | null } } | null)?.response?.data?.error;
  return typeof text === 'string' && text.trim() ? text : undefined;
}

/**
 * The server's text for a save that it refused. Undefined when the save may
 * have been done: there was no answer, or only one from something in between,
 * such as the 502 of this app's own proxy when the backend did not answer it.
 */
export function saveRefusal(error: unknown): string | undefined {
  const status = (error as { response?: { status?: number } } | null)?.response?.status;
  return status === 502 || status === 503 || status === 504 ? undefined : serverError(error);
}

/**
 * Finds the field that a refusal such as `allowedDomains[1] must be a domain`
 * is about, and words it for that field. The server counts entries from 0;
 * people see the number counted from 1 and the value. `fields` has the fields
 * of the form, with the entries that were sent for those that are lists. Null
 * when the text names none of them.
 */
export function fieldProblem<Field extends string>(
  message: string,
  fields: Record<Field, readonly string[] | null>
): { field: Field; text: string } | null {
  const match = /^(\w+)(?:\[(\d+)\])? ([^]+)$/.exec(message);
  if (!match || !Object.hasOwn(fields, match[1])) return null;
  const field = match[1] as Field;
  const problem = match[3].endsWith('.') ? match[3] : `${match[3]}.`;
  if (match[2] === undefined) {
    return { field, text: problem[0].toUpperCase() + problem.slice(1) };
  }
  const index = Number(match[2]);
  return { field, text: `Entry ${index + 1}, "${fields[field]?.[index] ?? ''}", ${problem}` };
}
