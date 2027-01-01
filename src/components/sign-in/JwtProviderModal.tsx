'use client';

import { useEffect, useRef, useState, type FormEvent, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { Button, Input, Modal } from '@/components/ui';
import { PROVIDER_FIELDS, PROVIDER_LABELS, validateJwtProvider } from '@/lib/utils/jwt-provider';
import type { JwtProvider } from '@/types';

interface JwtProviderModalProps {
  /** The provider to edit. Left out: a new one. */
  provider?: JwtProvider;
  /** The other providers in the list. No two may have the same issuer. */
  others: JwtProvider[];
  /** Gets the focus at the end when the control that opened the dialog can't take it. */
  fallbackFocus: RefObject<HTMLElement>;
  onClose: () => void;
  onDone: (provider: JwtProvider) => void;
}

const EMPTY: JwtProvider = { label: '', header: '', issuer: '', audience: '', jwksUrl: '', emailClaim: '' };

const HELP: Record<keyof JwtProvider, { hint: string; placeholder?: string }> = {
  label: { hint: 'A name for this list and the logs.', placeholder: 'Teleport' },
  header: {
    hint: "The request header that holds the proxy's JWT. It can't be Authorization or Cookie.",
    placeholder: 'Teleport-Jwt-Assertion',
  },
  issuer: {
    hint: 'Must be exactly the issuer in the token. For Teleport, the cluster name.',
    placeholder: 'teleport.example.com',
  },
  audience: {
    hint: "For Teleport, the app's internal address. Test shows the audience in your token.",
    placeholder: 'http://fastgateway.internal.example.com',
  },
  jwksUrl: {
    hint: 'Where the proxy publishes its keys: an https:// address.',
    placeholder: 'https://teleport.example.com/.well-known/jwks.json',
  },
  emailClaim: {
    hint: "The claim that holds the person's email. Use one that people can't change themselves in the proxy: a token with an owner's email signs in as that owner. Empty means email. For Teleport, username.",
    placeholder: 'email',
  },
};

const idOf = (field: keyof JwtProvider) => `jwt-provider-${field}`;

/** Edits one provider of the list. Mount it to open it. It saves nothing. */
export function JwtProviderModal({ provider, others, fallbackFocus, onClose, onDone }: JwtProviderModalProps) {
  const dialog = useRef<HTMLDivElement>(null);
  const [form, setForm] = useState(provider ?? EMPTY);
  const [errors, setErrors] = useState<Partial<Record<keyof JwtProvider, string>>>({});

  // The shared Modal only covers the page behind it. Here that page can't be
  // used at all while the dialog is open, and the focus stays in the dialog.
  useEffect(() => {
    const box = dialog.current!;
    const opener = document.activeElement as HTMLElement | null;
    const fallback = fallbackFocus.current;
    const behind = Array.from(document.body.children).filter(
      (element) => !element.contains(box) && !element.hasAttribute('inert')
    );
    behind.forEach((element) => element.setAttribute('inert', ''));
    document.getElementById(idOf('label'))?.focus();

    // On the document, because a click beside the fields can leave the focus
    // on no element at all.
    const keepFocus = (event: KeyboardEvent) => {
      if (event.key !== 'Tab') return;
      const controls = Array.from(box.querySelectorAll<HTMLElement>('input, button'));
      const at = controls.indexOf(document.activeElement as HTMLElement);
      const next = event.shiftKey ? at - 1 : at + 1;
      if (at >= 0 && controls[next]) return;
      event.preventDefault();
      controls[event.shiftKey ? controls.length - 1 : 0].focus();
    };
    document.addEventListener('keydown', keepFocus);

    return () => {
      document.removeEventListener('keydown', keepFocus);
      behind.forEach((element) => element.removeAttribute('inert'));
      opener?.focus();
      if (document.activeElement !== opener) fallback?.focus();
    };
  }, [fallbackFocus]);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const problems = validateJwtProvider(form, others);
    setErrors(problems);
    const first = PROVIDER_FIELDS.find((field) => problems[field]);
    if (first) {
      document.getElementById(idOf(first))?.focus();
      return;
    }
    const trimmed = { ...EMPTY };
    for (const field of PROVIDER_FIELDS) trimmed[field] = form[field].trim();
    onDone(trimmed);
  };

  return createPortal(
    <Modal isOpen onClose={onClose} size="lg">
      {/* It can take the focus, so that a click on its text leaves the focus in it. */}
      <div
        ref={dialog}
        role="dialog"
        aria-modal
        aria-labelledby="jwt-provider-title"
        tabIndex={-1}
        className="focus:outline-none"
      >
        <h3 id="jwt-provider-title" className="text-lg font-semibold text-gray-900">
          {provider ? 'Edit provider' : 'Add provider'}
        </h3>
        <form onSubmit={submit} noValidate className="mt-4 space-y-4">
          {PROVIDER_FIELDS.map((field) => (
            <Input
              key={field}
              id={idOf(field)}
              label={PROVIDER_LABELS[field]}
              hint={HELP[field].hint}
              placeholder={HELP[field].placeholder}
              error={errors[field]}
              value={form[field]}
              onChange={(e) => setForm({ ...form, [field]: e.target.value })}
              autoComplete="off"
              spellCheck={false}
            />
          ))}
          <p className="text-sm text-gray-500">Nothing is saved until you choose Save in the section.</p>
          <div className="flex justify-end gap-3">
            <Button type="button" variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit">Done</Button>
          </div>
        </form>
      </div>
    </Modal>,
    document.body
  );
}
