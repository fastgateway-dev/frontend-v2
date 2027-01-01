'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { useAuthStore } from '@/stores/auth';
import { loginPathFor } from '@/lib/utils/login-path';
import { CheckingSignIn, SignInUnavailable } from './sign-in-check';

interface AuthGuardProps {
  children: ReactNode;
}

const loginPathFromHere = () => loginPathFor(window.location.pathname + window.location.search);

export function AuthGuard({ children }: AuthGuardProps) {
  const router = useRouter();
  const { isAuthenticated, isLoading, unavailable, checkAuth } = useAuthStore();
  // Whether this guard's own check is done. Until then, a "signed out" in the
  // store may be left from an earlier page.
  const [isChecked, setIsChecked] = useState(false);

  useEffect(() => {
    checkAuth().then(() => setIsChecked(true));
  }, [checkAuth]);

  const isSignedOut = isChecked && !isLoading && !isAuthenticated && !unavailable;

  useEffect(() => {
    if (isSignedOut) {
      router.replace(loginPathFromHere());
    }
  }, [isSignedOut, router]);

  if (isAuthenticated) {
    return <>{children}</>;
  }
  if (unavailable) {
    return <SignInUnavailable onTryAgain={checkAuth} loginPath={loginPathFromHere()} />;
  }
  return <CheckingSignIn />;
}
