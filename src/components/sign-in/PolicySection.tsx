'use client';

import { useState } from 'react';
import { TagInput } from '@/components/ui';
import { signInApi } from '@/lib/api';
import { confirmForceSso, lowerAscii } from '@/lib/utils/force-sso';
import { fieldProblem, SAVE_UNCERTAIN, saveRefusal, staleProblem } from '@/lib/utils/settings-error';
import type { SignInPolicy, SignInPolicyView } from '@/types';
import { CheckboxField, SectionForm, Warning, type SaveOutcome } from './SectionForm';

interface PolicySectionProps {
  /** As the server last returned it. */
  saved: SignInPolicyView;
  onSaved: (policy: SignInPolicyView) => void;
  /** Whether JWT sign-in is on, as stored. Undefined while it is not known. */
  jwtEnabled?: boolean;
}

const FIELD_IDS = { allowedDomains: 'allowed-domains', allowedEmails: 'allowed-emails' };
type ListField = keyof typeof FIELD_IDS;

const toForm = ({ allowedDomains, allowedEmails, autoRegister, forceSSO }: SignInPolicy): SignInPolicy => ({
  allowedDomains,
  allowedEmails,
  autoRegister,
  forceSSO,
});

const sameEntries = (a: string[], b: string[]): boolean =>
  JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());

/** Whether two policies have the same rules. The order of a list has no meaning. */
const samePolicy = (a: SignInPolicy, b: SignInPolicy): boolean =>
  a.autoRegister === b.autoRegister &&
  a.forceSSO === b.forceSSO &&
  sameEntries(a.allowedDomains, b.allowedDomains) &&
  sameEntries(a.allowedEmails, b.allowedEmails);

/** The allowed emails that can't pass the domain check. */
const emailsOutside = ({ allowedDomains, allowedEmails }: SignInPolicy): string[] => {
  if (allowedDomains.length === 0) return [];
  const domains = allowedDomains.map((d) => d.toLowerCase());
  return allowedEmails.filter((email) => {
    const domain = email.split('@')[1]?.toLowerCase();
    return domain && !domains.includes(domain);
  });
};

/** Whether someone whom the list `before` lets in may be refused by `after`. An empty list lets in everyone. */
const letsInFewer = (before: string[], after: string[]): boolean => {
  const kept = after.map(lowerAscii);
  return after.length > 0 && (before.length === 0 || before.some((entry) => !kept.includes(lowerAscii(entry))));
};

export function PolicySection({ saved, onSaved, jwtEnabled }: PolicySectionProps) {
  const [form, setForm] = useState(() => toForm(saved));
  const [errors, setErrors] = useState<Partial<Record<ListField, string>>>({});
  const change = (part: Partial<SignInPolicy>) => setForm((current) => ({ ...current, ...part }));

  const save = async (): Promise<SaveOutcome> => {
    setErrors({});
    // The server drops blank entries and the space around the others.
    const allowedDomains = form.allowedDomains.map((d) => d.trim()).filter(Boolean);
    if (form.forceSSO && !(await confirmForceSso({ policy: { ...form, allowedDomains } }))) {
      return 'cancelled';
    }
    // After the question, which can stay open for long.
    const stale = await staleProblem(signInApi.getPolicy, (stored) => samePolicy(stored, saved));
    if (stale) return { error: stale };
    try {
      const updated = await signInApi.updatePolicy(form);
      setForm(toForm(updated));
      onSaved(updated);
      return 'saved';
    } catch (error) {
      const message = saveRefusal(error);
      if (!message) return { error: SAVE_UNCERTAIN };
      const problem = fieldProblem(message, {
        allowedDomains: form.allowedDomains,
        allowedEmails: form.allowedEmails,
      });
      if (!problem) return { error: message };
      setErrors({ [problem.field]: problem.text });
      return { fieldId: FIELD_IDS[problem.field] };
    }
  };

  const outside = emailsOutside(form);
  const cutsOff =
    jwtEnabled !== false &&
    (letsInFewer(saved.allowedDomains, form.allowedDomains) || letsInFewer(saved.allowedEmails, form.allowedEmails));

  return (
    <SectionForm
      title="Who may sign in"
      description="These rules are for OIDC and for JWT from a proxy."
      hasChanges={JSON.stringify(form) !== JSON.stringify(toForm(saved))}
      onSave={save}
    >
      {!saved.hasPasswordOwner && (
        <Warning>
          No active owner can sign in with a password. If OIDC or the proxy stops working, every owner is locked out.
          Keep one owner with a password who never signs in with OIDC.
        </Warning>
      )}
      <TagInput
        id={FIELD_IDS.allowedDomains}
        label="Allowed domains"
        hint="An empty list allows every domain. Write a domain as example.com. Subdomains are not included: add each one."
        error={errors.allowedDomains}
        value={form.allowedDomains}
        onChange={(allowedDomains) => change({ allowedDomains })}
        placeholder="Type a domain and press Enter"
      />
      <TagInput
        id={FIELD_IDS.allowedEmails}
        label="Allowed emails"
        hint="An empty list allows every email. If both lists have entries, a person must match both. If both are empty, everyone your identity provider or proxy lets through may sign in."
        error={errors.allowedEmails}
        value={form.allowedEmails}
        onChange={(allowedEmails) => change({ allowedEmails })}
        placeholder="Type an email and press Enter"
      />
      {outside.length > 0 && (
        <Warning>
          These emails are not in the allowed domains, so they will always be refused: {outside.join(', ')}
        </Warning>
      )}
      <CheckboxField
        id="auto-register"
        label="Auto-register"
        hint="Gives a person without an account a new one at their first sign-in. When it is off, create the accounts first."
        checked={form.autoRegister}
        onChange={(autoRegister) => change({ autoRegister })}
      />
      <CheckboxField
        id="force-sso"
        label="Force SSO"
        hint="Stops password sign-in for everyone in the allowed domains, or for everyone when there are none. Owners are never covered. It does nothing until OIDC or JWT sign-in is on."
        checked={form.forceSSO}
        onChange={(forceSSO) => change({ forceSSO })}
      />
      {cutsOff && (
        <Warning>
          After you save, people who came in through the proxy and no longer match these lists are signed out at their
          next refresh, within about 15 minutes. That includes owners, and you if you came in that way. This note is
          only about the two lists.
        </Warning>
      )}
    </SectionForm>
  );
}
