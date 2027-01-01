/** One line of the label filter form; blank lines are allowed while editing. */
export interface LabelFilterRow {
  name: string;
  value: string;
}

export const MAX_LABEL_FILTERS = 10;

export type LabelFilterTarget = 'prometheus' | 'loki' | 'victorialogs';

// VictoriaLogs has fields such as kubernetes.pod_labels.k8s-app.
const NAME = /^[a-zA-Z_][a-zA-Z0-9_]*$/;
const VICTORIALOGS_NAME = /^[a-zA-Z_][a-zA-Z0-9_./-]*$/;

export function filtersToRows(filters?: Record<string, string>): LabelFilterRow[] {
  return Object.entries(filters ?? {}).map(([name, value]) => ({ name, value }));
}

/**
 * The filter the rows describe, or why they describe none. The server applies
 * the same rules; checking here names the label before anything is sent.
 */
export function rowsToFilters(
  rows: LabelFilterRow[],
  target: LabelFilterTarget = 'prometheus'
): { filters: Record<string, string>; error?: undefined } | { filters?: undefined; error: string } {
  const filters: Record<string, string> = {};
  for (const row of rows) {
    const name = row.name.trim();
    const value = row.value.trim();
    if (!name && !value) continue;
    if (!name) return { error: `Enter a label name for the value "${value}".` };
    if (target === 'victorialogs') {
      if (!VICTORIALOGS_NAME.test(name)) return { error: `"${name}" can't be used as a field name.` };
    } else if (!NAME.test(name)) {
      return { error: `Label name "${name}" can only have letters, digits and underscores, and can't start with a digit.` };
    }
    if (!value) return { error: `Enter a value for the label "${name}".` };
    if (Object.hasOwn(filters, name)) return { error: `The label "${name}" is listed twice.` };
    filters[name] = value;
  }
  return { filters };
}
