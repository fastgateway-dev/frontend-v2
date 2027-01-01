'use client';

import { useEffect, useState, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { refreshSession, SESSION_LIMIT_MS, type SessionResult } from '@/lib/api/client';
import { clearSignedOut, doubtSignOut } from '@/lib/utils/signed-out-flag';
import { withTimeLimit } from '@/lib/utils/time-limit';

function CallbackContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const errorParam = searchParams.get('error');

    if (errorParam) {
      setError(decodeURIComponent(errorParam));
      return;
    }

    // The SSO callback left the refresh token in an HttpOnly cookie; exchange
    // it for an access token. No token is ever passed in this page's URL.
    let cancelled = false;
    // That cookie is a session, whatever an earlier sign-out said.
    const restoreSignOut = doubtSignOut();
    withTimeLimit<SessionResult>(SESSION_LIMIT_MS, refreshSession, { status: 'unavailable' }).then((session) => {
      if (session.status === 'signed_out') restoreSignOut();
      if (cancelled) return;
      if (session.status !== 'ok') {
        setError('Sign-in did not complete. Please try again.');
        return;
      }
      clearSignedOut();
      router.push('/projects');
    });
    return () => {
      cancelled = true;
    };
  }, [searchParams, router]);

  if (error) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50">
        <div className="max-w-md w-full p-6 bg-white rounded-lg shadow">
          <h2 className="text-xl font-semibold text-red-600 mb-2">SSO Login Failed</h2>
          <p className="text-gray-600 mb-4">{error}</p>
          <a href="/login" className="text-primary-600 hover:underline">
            Back to login
          </a>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50">
      <div className="text-center">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary-600 mx-auto mb-4" />
        <p className="text-gray-600">Completing sign in...</p>
      </div>
    </div>
  );
}

export default function SSOCallbackPage() {
  return (
    <Suspense fallback={
      <div className="min-h-screen flex items-center justify-center bg-gray-50">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary-600" />
      </div>
    }>
      <CallbackContent />
    </Suspense>
  );
}
