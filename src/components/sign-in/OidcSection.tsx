'use client';

import { useState } from 'react';
import { Input, TagInput } from '@/components/ui';
import { ssoApi } from '@/lib/api';
import { confirmForceSso } from '@/lib/utils/force-sso';
import { fieldProblem, SAVE_UNCERTAIN, saveRefusal } from '@/lib/utils/settings-error';
import type { SSOConfig, SSOConfigInput } from '@/types';
import { CheckboxField, SectionForm, type SaveOutcome } from './SectionForm';

interface OidcSectionProps {
  /** As the server last returned it. */
  saved: SSOConfig;
  onSaved: (config: SSOConfig) => void;
}

const FIELD_IDS = {
  providerName: 'oidc-provider-name',
  issuerUrl: 'oidc-issuer-url',
  clientId: 'oidc-client-id',
  clientSecret: 'oidc-client-secret',
  scopes: 'oidc-scopes',
};
type Field = keyof typeof FIELD_IDS;
type Errors = Partial<Record<Field, string>>;

type Form = Required<SSOConfigInput>;

const toForm = ({ enabled, providerName, issuerUrl, clientId, scopes }: SSOConfig): Form => ({
  enabled,
  providerName,
  issuerUrl,
  clientId,
  clientSecret: '',
  scopes,
});

const ISSUER_CHANGED =
  'The issuer URL changed, so enter the client secret again. The stored one is only for the old issuer, and is never sent to another server.';

export function OidcSection({ saved, onSaved }: OidcSectionProps) {
  const [form, setForm] = useState(() => toForm(saved));
  const [errors, setErrors] = useState<Errors>({});
  const change = (part: Partial<Form>) => setForm((current) => ({ ...current, ...part }));

  // A stored issuer always has a stored secret.
  const isFirstSetup = !saved.issuerUrl;
  const issuerChanged = !isFirstSetup && form.issuerUrl.trim() !== saved.issuerUrl.trim();

  const missing = (): Errors => {
    const found: Errors = {};
    if (!form.providerName.trim()) found.providerName = 'Provider name is required.';
    if (!form.issuerUrl.trim()) found.issuerUrl = 'Issuer URL is required.';
    if (!form.clientId.trim()) found.clientId = 'Client ID is required.';
    if (!form.clientSecret.trim() && (isFirstSetup || issuerChanged)) {
      found.clientSecret = 'Client secret is required.';
    }
    return found;
  };

  const fail = (found: Errors): SaveOutcome => {
    setErrors(found);
    const first = (Object.keys(FIELD_IDS) as Field[]).find((field) => found[field]);
    return { fieldId: FIELD_IDS[first ?? 'providerName'] };
  };

  const save = async (): Promise<SaveOutcome> => {
    const found = missing();
    if (Object.keys(found).length > 0) return fail(found);
    setErrors({});

    if (form.enabled && !(await confirmForceSso({ oidcEnabled: true }))) return 'cancelled';
    if (
      saved.enabled &&
      !form.enabled &&
      !window.confirm(
        "Turn OIDC off? Nobody is signed out, but people can't sign in with OIDC again until you turn it back on."
      )
    ) {
      return 'cancelled';
    }

    const { clientSecret, ...rest } = form;
    const input: SSOConfigInput = {
      ...rest,
      providerName: form.providerName.trim(),
      issuerUrl: form.issuerUrl.trim(),
      clientId: form.clientId.trim(),
      ...(clientSecret.trim() && { clientSecret: clientSecret.trim() }),
    };
    try {
      const updated = await ssoApi.updateConfig(input);
      setForm(toForm(updated));
      onSaved(updated);
      return 'saved';
    } catch (error) {
      const message = saveRefusal(error);
      if (!message) return { error: SAVE_UNCERTAIN };
      if (message === 'clientSecret is required when issuerUrl changes') {
        // This form saw no change, so another owner has saved another issuer.
        return fail({
          clientSecret:
            'The stored issuer URL is different from the one here. Enter the client secret for this issuer, or reload the page to see what is stored.',
        });
      }
      const problem = fieldProblem(message, {
        providerName: null,
        issuerUrl: null,
        clientId: null,
        clientSecret: null,
        scopes: form.scopes,
      });
      return problem ? fail({ [problem.field]: problem.text }) : { error: message };
    }
  };

  let secretHint: string | undefined;
  if (issuerChanged) secretHint = ISSUER_CHANGED;
  // An error at the secret means that a blank one is refused.
  else if (!isFirstSetup && !errors.clientSecret) secretHint = 'Leave it blank to keep the stored client secret.';

  return (
    <SectionForm
      title="OIDC"
      description="Sign in with an identity provider such as Google Workspace, Okta or Auth0."
      isOn={saved.enabled}
      hasChanges={JSON.stringify(form) !== JSON.stringify(toForm(saved))}
      onSave={save}
    >
      <CheckboxField
        id="oidc-enabled"
        label="Turn on OIDC sign-in"
        checked={form.enabled}
        onChange={(enabled) => change({ enabled })}
      />
      <Input
        id={FIELD_IDS.providerName}
        label="Provider name"
        hint="Shown on the login page."
        error={errors.providerName}
        value={form.providerName}
        onChange={(e) => change({ providerName: e.target.value })}
      />
      <Input
        id={FIELD_IDS.issuerUrl}
        label="Issuer URL"
        error={errors.issuerUrl}
        value={form.issuerUrl}
        onChange={(e) => change({ issuerUrl: e.target.value })}
        placeholder="https://id.example.com"
      />
      <Input
        id={FIELD_IDS.clientId}
        label="Client ID"
        autoComplete="off"
        error={errors.clientId}
        value={form.clientId}
        onChange={(e) => change({ clientId: e.target.value })}
      />
      <Input
        id={FIELD_IDS.clientSecret}
        label="Client secret"
        type="password"
        // Keeps the browser from filling in the owner's own password.
        autoComplete="new-password"
        hint={secretHint}
        error={errors.clientSecret}
        value={form.clientSecret}
        onChange={(e) => change({ clientSecret: e.target.value })}
      />
      <TagInput
        id={FIELD_IDS.scopes}
        label="Scopes"
        error={errors.scopes}
        value={form.scopes}
        onChange={(scopes) => change({ scopes })}
        placeholder="Type a scope and press Enter"
      />
    </SectionForm>
  );
}
