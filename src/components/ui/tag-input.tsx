'use client';

import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { flushSync } from 'react-dom';
import { X } from 'lucide-react';
import { cn } from '@/lib/utils/cn';
import { describedByIds } from './input';

export interface TagInputProps {
  label?: string;
  hint?: string;
  error?: string;
  id?: string;
  value: string[];
  onChange: (tags: string[]) => void;
  placeholder?: string;
  disabled?: boolean;
  className?: string;
}

export function TagInput({
  label,
  hint,
  error,
  id,
  value,
  onChange,
  placeholder = 'Type and press Enter',
  disabled = false,
  className,
}: TagInputProps) {
  const [inputValue, setInputValue] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  /** Whether a mouse button, or a tap acting as one, is down. */
  const isPressing = useRef(false);
  /** Whether the last press began in the field, as when its text is selected. */
  const beganInField = useRef(false);
  /** Whether the typed text is still to become a tag, though the field is done with. */
  const isWaiting = useRef(false);

  const addTag = (raw: string) => {
    const tag = raw.trim();
    if (tag && !value.includes(tag)) {
      onChange([...value, tag]);
    }
  };

  const addTyped = () => {
    isWaiting.current = false;
    if (inputValue.trim()) {
      addTag(inputValue);
      setInputValue('');
    }
  };

  // A new tag can move everything below the field. When that happens between
  // the press on a button and its release, the browser sends no click. So text
  // that loses the focus to a press becomes a tag at the release, which is
  // still before the click: the button's own handler then sees the tag.
  useEffect(() => {
    const handlePress = (e: MouseEvent) => {
      isPressing.current = true;
      beganInField.current = e.target === inputRef.current;
    };
    const handleRelease = () => {
      isPressing.current = false;
      if (isWaiting.current) flushSync(addTyped);
    };
    // For a click that left the focus in the field, as some browsers and
    // screen readers do.
    const handleClick = (e: MouseEvent) => {
      const isOwn = beganInField.current || e.target === inputRef.current;
      beganInField.current = false;
      if (isOwn || !inputValue.trim()) return;
      if (e.target instanceof HTMLInputElement) {
        // Rendering now would undo the tick of a checkbox before it is seen.
        isWaiting.current = true;
        setTimeout(() => {
          if (isWaiting.current) addTyped();
        });
      } else {
        flushSync(addTyped);
      }
    };
    window.addEventListener('mousedown', handlePress, true);
    window.addEventListener('mouseup', handleRelease, true);
    window.addEventListener('click', handleClick, true);
    return () => {
      window.removeEventListener('mousedown', handlePress, true);
      window.removeEventListener('mouseup', handleRelease, true);
      window.removeEventListener('click', handleClick, true);
    };
  });

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    // A drag or a menu can swallow the release.
    isPressing.current = false;
    isWaiting.current = false;
    if (e.key === 'Enter' || e.key === ',') {
      e.preventDefault();
      addTag(inputValue);
      setInputValue('');
    } else if (e.key === 'Backspace' && inputValue === '' && value.length > 0) {
      onChange(value.slice(0, -1));
    }
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    const pasted = e.clipboardData.getData('text');
    if (pasted.includes(',')) {
      e.preventDefault();
      const newTags = pasted
        .split(',')
        .map((s) => s.trim())
        .filter((s) => s.length > 0 && !value.includes(s));
      if (newTags.length > 0) {
        onChange([...value, ...newTags]);
      }
      setInputValue('');
    }
  };

  const removeTag = (index: number) => {
    onChange(value.filter((_, i) => i !== index));
  };

  return (
    <div className="w-full">
      {label && (
        <label htmlFor={id} className="block text-sm font-medium text-gray-700 mb-1">
          {label}
        </label>
      )}
      <div
        className={cn(
          'flex flex-wrap items-center gap-1.5 w-full px-2 py-1.5 border rounded-lg min-h-[42px] cursor-text',
          'focus-within:ring-2 focus-within:ring-primary-500 focus-within:border-transparent',
          disabled ? 'bg-gray-100 cursor-not-allowed' : 'bg-white',
          error ? 'border-red-500' : 'border-gray-300',
          className
        )}
        onClick={() => inputRef.current?.focus()}
      >
        {value.map((tag, index) => (
          <span
            key={`${tag}-${index}`}
            className={cn(
              'inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-sm',
              'bg-primary-50 text-primary-700 border border-primary-200',
              disabled && 'opacity-50'
            )}
          >
            {tag}
            {!disabled && (
              <button
                type="button"
                aria-label={`Remove ${tag}`}
                onClick={(e) => {
                  e.stopPropagation();
                  removeTag(index);
                }}
                className="inline-flex items-center justify-center w-4 h-4 rounded-full hover:bg-primary-200 transition-colors"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </span>
        ))}
        <input
          ref={inputRef}
          id={id}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedByIds(id, hint, error)}
          type="text"
          value={inputValue}
          onChange={(e) => setInputValue(e.target.value)}
          onKeyDown={handleKeyDown}
          onPaste={handlePaste}
          onBlur={() => {
            if (isPressing.current) isWaiting.current = true;
            else addTyped();
          }}
          placeholder={value.length === 0 ? placeholder : ''}
          disabled={disabled}
          className="flex-1 min-w-[120px] bg-transparent outline-none text-gray-900 placeholder-gray-400 text-sm py-0.5 disabled:cursor-not-allowed"
        />
      </div>
      {error && <p id={id && `${id}-error`} className="mt-1 text-sm text-red-500">{error}</p>}
      {hint && <p id={id && `${id}-hint`} className="mt-1 text-xs text-gray-500">{hint}</p>}
    </div>
  );
}
