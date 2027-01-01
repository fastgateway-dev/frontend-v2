'use client';

import { Plus, X } from 'lucide-react';
import { MAX_LABEL_FILTERS, type LabelFilterRow } from './label-filter';

interface LabelFilterEditorProps {
  title: string;
  help: string;
  /** What one line is called, for its buttons and screen readers. */
  itemName?: string;
  rows: LabelFilterRow[];
  onChange: (rows: LabelFilterRow[]) => void;
}

const INPUT = 'block w-full min-w-0 rounded-md border border-gray-300 px-3 py-2 text-sm';

export function LabelFilterEditor({ title, help, itemName = 'label', rows, onChange }: LabelFilterEditorProps) {
  const set = (index: number, change: Partial<LabelFilterRow>) =>
    onChange(rows.map((row, i) => (i === index ? { ...row, ...change } : row)));

  const label = itemName.charAt(0).toUpperCase() + itemName.slice(1);

  return (
    <fieldset>
      <legend className="block text-sm font-medium text-gray-700">{title}</legend>
      <p className="mt-1 text-xs text-gray-500">{help}</p>
      {rows.map((row, i) => (
        <div key={i} className="mt-2 flex items-center gap-2">
          <input
            type="text"
            aria-label={`${label} ${i + 1} name`}
            placeholder="cluster"
            value={row.name}
            onChange={(e) => set(i, { name: e.target.value })}
            className={INPUT}
          />
          <span className="text-gray-400" aria-hidden="true">=</span>
          <input
            type="text"
            aria-label={`${label} ${i + 1} value`}
            placeholder="prod"
            maxLength={256}
            value={row.value}
            onChange={(e) => set(i, { value: e.target.value })}
            className={INPUT}
          />
          <button
            type="button"
            aria-label={`Remove ${itemName} ${i + 1}`}
            onClick={() => onChange(rows.filter((_, j) => j !== i))}
            className="p-2 text-gray-400 hover:text-red-600"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      ))}
      {rows.length < MAX_LABEL_FILTERS && (
        <button
          type="button"
          onClick={() => onChange([...rows, { name: '', value: '' }])}
          className="mt-2 inline-flex items-center gap-1 text-sm font-medium text-blue-600 hover:text-blue-700"
        >
          <Plus className="h-4 w-4" />
          Add {itemName}
        </button>
      )}
    </fieldset>
  );
}
