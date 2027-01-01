'use client';

import { useRef, useState } from 'react';
import { Button } from '@/components/ui';
import { signInApi } from '@/lib/api';
import { cn } from '@/lib/utils/cn';
import { confirmForceSso } from '@/lib/utils/force-sso';
import {
  describeJwtTest,
  explainProviderError,
  MAX_JWT_PROVIDERS,
  providerName,
  sameProvider,
  sameToken,
} from '@/lib/utils/jwt-provider';
import { SAVE_UNCERTAIN, saveRefusal, serverError, staleProblem } from '@/lib/utils/settings-error';
import type { JwtProvider, JwtSettings, SignInPolicy } from '@/types';
import { JwtProviderModal } from './JwtProviderModal';
import { CheckboxField, SectionForm, Warning, type SaveOutcome } from './SectionForm';

interface JwtSectionProps {
  /** As the server last returned it. */
  saved: JwtSettings;
  onSaved: (settings: JwtSettings) => void;
  /** The stored policy. Undefined while it is not known. */
  policy?: SignInPolicy;
}

type TestState = 'running' | { ok: boolean; lines: string[] };

/** Who loses their session when the form is saved, or undefined when nobody does. */
function peopleCutOff(saved: JwtSettings, enabled: boolean, providers: JwtProvider[]): string | undefined {
  if (!saved.enabled) return undefined;
  if (!enabled) return 'the proxy';
  const gone = saved.providers.flatMap((p, i) =>
    providers.some((other) => other.issuer === p.issuer) ? [] : [providerName(p, i)]
  );
  return gone.length > 0 ? gone.join(' or ') : undefined;
}

/** The providers that stay, but may no longer accept the tokens of the people who came in through them. */
function changedProviders(saved: JwtSettings, enabled: boolean, providers: JwtProvider[]): string | undefined {
  if (!saved.enabled || !enabled) return undefined;
  const changed = providers.flatMap((p, i) => {
    const before = saved.providers.find((other) => other.issuer === p.issuer);
    return before && !sameToken(before, p) ? [providerName(p, i)] : [];
  });
  return changed.length > 0 ? changed.join(' or ') : undefined;
}

/** The order counts: the providers are tried one after the other. */
const sameProviders = (a: JwtProvider[], b: JwtProvider[]): boolean =>
  a.length === b.length && a.every((p, i) => sameProvider(p, b[i]));

export function JwtSection({ saved, onSaved, policy }: JwtSectionProps) {
  const listHeading = useRef<HTMLHeadingElement>(null);
  const [enabled, setEnabled] = useState(saved.enabled);
  const [providers, setProviders] = useState(saved.providers);
  // The provider itself, not its place: the list may change meanwhile.
  const [editing, setEditing] = useState<JwtProvider | 'new' | null>(null);
  // By the provider that was tested: an edit makes a new object, so a result
  // never stands next to other values than it is for.
  const [tests, setTests] = useState<ReadonlyMap<JwtProvider, TestState>>(new Map());

  const hasChanges = enabled !== saved.enabled || !sameProviders(providers, saved.providers);

  const save = async (): Promise<SaveOutcome> => {
    if (enabled && !(await confirmForceSso({ jwtEnabled: true }))) return 'cancelled';
    // After the question, which can stay open for long.
    const stale = await staleProblem(
      signInApi.getJwt,
      (stored) => stored.enabled === saved.enabled && sameProviders(stored.providers, saved.providers)
    );
    if (stale) return { error: stale };
    try {
      const updated = await signInApi.updateJwt({ enabled, providers });
      setEnabled(updated.enabled);
      setProviders(updated.providers);
      onSaved(updated);
      return 'saved';
    } catch (error) {
      const message = saveRefusal(error);
      return { error: message ? explainProviderError(message, providers) : SAVE_UNCERTAIN };
    }
  };

  const test = async (provider: JwtProvider) => {
    const show = (state: TestState) => setTests((current) => new Map(current).set(provider, state));
    show('running');
    try {
      show(describeJwtTest(await signInApi.testJwt(provider), provider));
    } catch (error) {
      const message = serverError(error);
      show({
        ok: false,
        lines: [
          message ? explainProviderError(message, []) : 'The server did not answer as expected. Try the test again.',
        ],
      });
    }
  };

  const remove = (index: number) => {
    setProviders(providers.filter((_, i) => i !== index));
    // The button that had the focus is gone.
    listHeading.current?.focus();
  };

  const finishEditing = (provider: JwtProvider) => {
    const isInList = providers.some((p) => p === editing);
    setProviders(isInList ? providers.map((p) => (p === editing ? provider : p)) : [...providers, provider]);
    setEditing(null);
  };

  const cutOff = peopleCutOff(saved, enabled, providers);
  const changed = changedProviders(saved, enabled, providers);
  const isOpenToAll = policy?.allowedDomains.length === 0 && policy.allowedEmails.length === 0;
  const isFull = providers.length >= MAX_JWT_PROVIDERS;

  return (
    <>
      <SectionForm
        title="JWT from a proxy"
        description="Sign people in with the token that an access proxy such as Teleport adds to each request."
        isOn={saved.enabled}
        hasChanges={hasChanges}
        onSave={save}
      >
        <CheckboxField
          id="jwt-enabled"
          label="Turn on JWT sign-in"
          hint="First make sure that FastGateway can be reached only through the proxy."
          checked={enabled}
          onChange={setEnabled}
        />
        {enabled && isOpenToAll && (
          <Warning>
            Allowed domains and allowed emails are both empty, so everyone the proxy lets through may sign in.
          </Warning>
        )}

        <div>
          <h3 ref={listHeading} tabIndex={-1} className="text-sm font-medium text-gray-700 focus:outline-none">
            Providers
          </h3>
          {providers.length === 0 ? (
            <p className="mt-2 text-sm text-gray-500">No providers yet.</p>
          ) : (
            <ul className="mt-2 divide-y divide-gray-200 border border-gray-200 rounded-lg">
              {providers.map((provider, index) => {
                const name = providerName(provider, index);
                const result = tests.get(provider);
                return (
                  <li key={index} data-provider className="p-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-gray-900 break-words">{name}</p>
                        <p className="text-sm text-gray-500 break-all">{provider.issuer}</p>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          aria-label={`Test ${name}`}
                          aria-disabled={result === 'running'}
                          onClick={() => result !== 'running' && test(provider)}
                        >
                          {result === 'running' ? 'Testing...' : 'Test'}
                        </Button>
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          aria-label={`Edit ${name}`}
                          onClick={() => setEditing(provider)}
                        >
                          Edit
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          aria-label={`Remove ${name}`}
                          className="text-red-600 hover:text-red-700"
                          onClick={() => remove(index)}
                        >
                          Remove
                        </Button>
                      </div>
                    </div>
                    <div role="status">
                      {result && result !== 'running' && (
                        <ul
                          className={cn(
                            'mt-3 space-y-1 rounded-lg border px-4 py-3 text-sm break-words',
                            result.ok
                              ? 'bg-green-50 border-green-200 text-green-800'
                              : 'bg-red-50 border-red-200 text-red-700'
                          )}
                        >
                          {result.lines.map((line) => (
                            <li key={line}>{line}</li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <Button type="button" variant="secondary" size="sm" disabled={isFull} onClick={() => setEditing('new')}>
              Add provider
            </Button>
            {isFull && <p className="text-sm text-gray-500">You can add up to {MAX_JWT_PROVIDERS} providers.</p>}
          </div>
        </div>

        {cutOff && (
          <Warning>
            After you save, people who came in through {cutOff} are signed out at their next refresh, within about 15
            minutes. That includes you if you came in that way.
          </Warning>
        )}
        {changed && (
          <Warning>
            After you save, people who came in through {changed} are signed out at their next refresh, within about 15
            minutes, if the new values don&apos;t match their token. That includes you if you came in that way. Run Test
            first.
          </Warning>
        )}
      </SectionForm>

      {editing !== null && (
        <JwtProviderModal
          provider={editing === 'new' ? undefined : editing}
          others={providers.filter((p) => p !== editing)}
          fallbackFocus={listHeading}
          onClose={() => setEditing(null)}
          onDone={finishEditing}
        />
      )}
    </>
  );
}
