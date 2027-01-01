'use client';

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Shield } from 'lucide-react';
import { Button, Card } from '@/components/ui';
import { JwtSection } from '@/components/sign-in/JwtSection';
import { OidcSection } from '@/components/sign-in/OidcSection';
import { PolicySection } from '@/components/sign-in/PolicySection';
import { signInApi, ssoApi } from '@/lib/api';
import { serverError } from '@/lib/utils/settings-error';

interface Settings<T> {
  /** As the server last returned them. Undefined until they are loaded. */
  saved?: T;
  setSaved: (saved: T) => void;
  error?: string;
  isLoading: boolean;
  load: () => Promise<void>;
}

/** Loads the settings of one section, apart from the others. `read` must stay the same function. */
function useSettings<T>(read: () => Promise<T>): Settings<T> {
  const [saved, setSaved] = useState<T>();
  const [error, setError] = useState<string>();
  const [isLoading, setIsLoading] = useState(true);

  const load = useCallback(async () => {
    setIsLoading(true);
    try {
      setSaved(await read());
      setError(undefined);
    } catch (err) {
      setError(serverError(err) ?? 'the server did not answer as expected');
    } finally {
      setIsLoading(false);
    }
  }, [read]);

  useEffect(() => {
    load();
  }, [load]);

  return { saved, setSaved, error, isLoading, load };
}

interface SectionProps<T> {
  title: string;
  settings: Settings<T>;
  children: (saved: T) => ReactNode;
}

/** Shows a section's form only once its settings are known, so an empty form can't be saved over them. */
function Section<T>({ title, settings, children }: SectionProps<T>) {
  const region = useRef<HTMLElement>(null);
  const { saved, error, isLoading, load } = settings;

  const tryAgain = async () => {
    await load();
    // The button goes away when that worked.
    region.current?.focus();
  };

  return (
    <section ref={region} aria-label={title} tabIndex={-1} className="focus:outline-none">
      {saved !== undefined ? (
        children(saved)
      ) : (
        <Card className="p-6">
          <h2 className="text-lg font-semibold text-gray-900">{title}</h2>
          {error ? (
            <>
              <p role="alert" className="mt-3 text-sm text-red-700 break-words">
                These settings could not be loaded: {error}
              </p>
              <Button type="button" variant="secondary" className="mt-4" onClick={tryAgain} isLoading={isLoading}>
                Try again
              </Button>
            </>
          ) : (
            <p role="status" className="mt-3 text-sm text-gray-500">
              Loading...
            </p>
          )}
        </Card>
      )}
    </section>
  );
}

export default function SignInPage() {
  const policy = useSettings(signInApi.getPolicy);
  const oidc = useSettings(ssoApi.getConfig);
  const jwt = useSettings(signInApi.getJwt);

  return (
    <div className="p-8 space-y-6">
      <div className="flex items-center gap-3">
        <Shield className="h-8 w-8 text-gray-600" aria-hidden />
        <div>
          <h1 className="text-2xl font-bold">Sign-in</h1>
          <p className="text-gray-500">Who may sign in to FastGateway, and how</p>
        </div>
      </div>

      <Section title="Who may sign in" settings={policy}>
        {(saved) => <PolicySection saved={saved} onSaved={policy.setSaved} jwtEnabled={jwt.saved?.enabled} />}
      </Section>
      <Section title="OIDC" settings={oidc}>
        {(saved) => <OidcSection saved={saved} onSaved={oidc.setSaved} />}
      </Section>
      <Section title="JWT from a proxy" settings={jwt}>
        {(saved) => <JwtSection saved={saved} onSaved={jwt.setSaved} policy={policy.saved} />}
      </Section>
    </div>
  );
}
