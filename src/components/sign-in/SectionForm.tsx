'use client';

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { AlertTriangle } from 'lucide-react';
import { Badge, Button, Card, Checkbox } from '@/components/ui';

/** How a save ended. With `fieldId`, the error is shown at that field. */
export type SaveOutcome = 'saved' | 'cancelled' | { error: string } | { fieldId: string };

interface SectionFormProps {
  title: string;
  description: string;
  /** Whether what the section sets up is on, as stored. Left out: it has no switch. */
  isOn?: boolean;
  hasChanges: boolean;
  /** Saves the section. Must never reject. */
  onSave: () => Promise<SaveOutcome>;
  children: ReactNode;
}

/** One section of the Sign-in page: a form with its own Save and its own result. */
export function SectionForm({ title, description, isOn, hasChanges, onSave, children }: SectionFormProps) {
  const form = useRef<HTMLFormElement>(null);
  const focusNext = useRef<HTMLElement | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [outcome, setOutcome] = useState<SaveOutcome | null>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (isSaving) return;
    const focused = document.activeElement;
    setOutcome(null);
    setIsSaving(true);
    const result = await onSave();
    focusNext.current =
      typeof result === 'object' && 'fieldId' in result
        ? document.getElementById(result.fieldId)
        : (focused as HTMLElement | null);
    setOutcome(result);
    setIsSaving(false);
  };

  // A disabled field loses the focus. Give it back, or move it to the field
  // with the error, unless the person has gone on to another section.
  useEffect(() => {
    const active = document.activeElement;
    if (!isSaving && focusNext.current) {
      if (active === document.body || form.current?.contains(active)) focusNext.current.focus();
      focusNext.current = null;
    }
  }, [isSaving]);

  return (
    <Card>
      <form ref={form} onSubmit={submit} noValidate className="p-6">
        <div className="flex items-start justify-between gap-3 mb-5">
          <div>
            <h2 className="text-lg font-semibold text-gray-900">{title}</h2>
            <p className="text-sm text-gray-500 mt-1">{description}</p>
          </div>
          {isOn !== undefined && <Badge variant={isOn ? 'success' : 'default'}>{isOn ? 'On' : 'Off'}</Badge>}
        </div>

        {/* Changes made during a save would be lost when its answer is shown. */}
        <fieldset disabled={isSaving} className="min-w-0 space-y-5">
          {children}
        </fieldset>

        <div className="mt-6 pt-6 border-t space-y-4">
          {typeof outcome === 'object' && outcome && 'error' in outcome && (
            <p
              role="alert"
              className="bg-red-50 border border-red-200 text-red-700 text-sm px-4 py-3 rounded-lg break-words"
            >
              {outcome.error}
            </p>
          )}
          <div className="flex flex-wrap items-center gap-4">
            <Button type="submit" aria-disabled={isSaving}>
              {isSaving ? 'Saving...' : 'Save'}
            </Button>
            <p role="status" className="text-sm text-green-700">
              {outcome === 'saved' && !hasChanges && 'Saved.'}
            </p>
            {hasChanges && !isSaving && <p className="text-sm text-gray-500">Unsaved changes</p>}
          </div>
        </div>
      </form>
    </Card>
  );
}

interface CheckboxFieldProps {
  id: string;
  label: string;
  hint?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}

export function CheckboxField({ id, label, hint, checked, onChange }: CheckboxFieldProps) {
  return (
    <div>
      <div className="flex items-center gap-3">
        <Checkbox
          id={id}
          checked={checked}
          onChange={(e) => onChange(e.target.checked)}
          aria-describedby={hint && `${id}-hint`}
        />
        <label htmlFor={id} className="text-sm font-medium text-gray-700 cursor-pointer">
          {label}
        </label>
      </div>
      {hint && (
        <p id={`${id}-hint`} className="mt-1 ml-7 text-xs text-gray-500">
          {hint}
        </p>
      )}
    </div>
  );
}

export function Warning({ children }: { children: ReactNode }) {
  return (
    <div className="flex items-start gap-2 bg-yellow-50 border border-yellow-200 text-yellow-800 px-4 py-3 rounded-lg">
      <AlertTriangle className="h-5 w-5 flex-shrink-0" aria-hidden />
      <p className="min-w-0 text-sm break-words">{children}</p>
    </div>
  );
}
