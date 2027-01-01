'use client';

import { forwardRef, type InputHTMLAttributes } from 'react';
import { cn } from '@/lib/utils/cn';

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  /** Help under the field. Needs an id, as the error does, to be read with it. */
  hint?: string;
  error?: string;
}

/** The ids of the error and the hint under a field, for its aria-describedby. */
export const describedByIds = (id?: string, hint?: string, error?: string) =>
  (id && [error && `${id}-error`, hint && `${id}-hint`].filter(Boolean).join(' ')) || undefined;

const Input = forwardRef<HTMLInputElement, InputProps>(
  ({ className, label, hint, error, id, ...props }, ref) => {
    const describedBy = describedByIds(id, hint, error);
    return (
      <div className="w-full">
        {label && (
          <label htmlFor={id} className="block text-sm font-medium text-gray-700 mb-1">
            {label}
          </label>
        )}
        <input
          ref={ref}
          id={id}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          className={cn(
            'w-full px-3 py-2 border rounded-lg text-gray-900 placeholder-gray-400',
            'focus:outline-none focus:ring-2 focus:ring-primary-500 focus:border-transparent',
            'disabled:bg-gray-100 disabled:cursor-not-allowed',
            error ? 'border-red-500' : 'border-gray-300',
            className
          )}
          {...props}
        />
        {error && <p id={id && `${id}-error`} className="mt-1 text-sm text-red-500">{error}</p>}
        {hint && <p id={id && `${id}-hint`} className="mt-1 text-xs text-gray-500">{hint}</p>}
      </div>
    );
  }
);

Input.displayName = 'Input';

export { Input };
