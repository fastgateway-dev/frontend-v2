/** What to say when a save got no usable answer: it may have arrived. */
export const SAVE_UNCERTAIN =
  'The server did not answer as expected, so your changes may not be saved. Try again.';

/** The server's own text for a failed request, or undefined when it gave none. */
export function serverError(error: unknown): string | undefined {
  const text = (error as { response?: { data?: { error?: unknown } | null } } | null)?.response?.data?.error;
  return typeof text === 'string' && text.trim() ? text : undefined;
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
