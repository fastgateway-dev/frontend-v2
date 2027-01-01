'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Button, Card, CardContent } from '@/components/ui';
import { CANT_CHECK_SIGN_IN } from '@/stores/auth';

/** Full-page spinner while the app finds out who is signed in. */
export function CheckingSignIn() {
  return (
    <div
      role="status"
      aria-label="Checking your sign-in"
      className="min-h-screen flex items-center justify-center bg-gray-50"
    >
      <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary-500" />
    </div>
  );
}

interface SignInUnavailableProps {
  onTryAgain: () => Promise<void>;
  /** The login page's address. */
  loginPath: string;
}

/** Shown instead of a page when the session could not be checked. */
export function SignInUnavailable({ onTryAgain, loginPath }: SignInUnavailableProps) {
  const heading = useRef<HTMLHeadingElement>(null);
  const [isTrying, setIsTrying] = useState(false);

  // Screen readers read the heading when the screen appears, and again after
  // each attempt that changed nothing.
  useEffect(() => {
    if (!isTrying) heading.current?.focus();
  }, [isTrying]);

  const tryAgain = async () => {
    setIsTrying(true);
    await onTryAgain();
    setIsTrying(false);
  };

  return (
    <main className="min-h-screen flex items-center justify-center bg-gray-50 px-4">
      <Card className="w-full max-w-md">
        <CardContent className="py-6 text-center">
          <h1 ref={heading} tabIndex={-1} className="text-xl font-semibold text-gray-900 focus:outline-none">
            {CANT_CHECK_SIGN_IN}
          </h1>
          <p className="mt-2 text-sm text-gray-600">
            The server did not answer as expected. You may still be signed in. If trying again does not help,
            reload the page.
          </p>
          <Button type="button" className="mt-6 w-full" onClick={tryAgain} isLoading={isTrying}>
            Try again
          </Button>
          <Link href={loginPath} className="mt-4 inline-block text-sm text-primary-600 hover:underline">
            Sign in another way
          </Link>
        </CardContent>
      </Card>
    </main>
  );
}
