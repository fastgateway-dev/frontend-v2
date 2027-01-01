'use client';

import { useState, useEffect, useId, useRef, Suspense, type ReactNode, type RefObject } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Image from 'next/image';
import { useForm } from 'react-hook-form';
import { CANT_CHECK_SIGN_IN, useAuthStore } from '@/stores/auth';
import { Button, Input, Card, CardContent } from '@/components/ui';
import { CheckingSignIn } from '@/components/features/sign-in-check';
import { ssoApi } from '@/lib/api';
import { loadPage } from '@/lib/utils/load-page';
import { pathAfterSignIn, type PasswordRefusal } from '@/lib/utils/login-path';
import { signOutState, type SignOutState } from '@/lib/utils/signed-out-flag';
import type { SSOPublicConfig } from '@/types';

interface LoginForm {
  username: string;
  password: string;
}

const CONFIG_RETRY_MS = 5_000;

/** How long the page shows only a spinner while it finds out who is signed in. */
const FORM_DELAY_MS = 5_000;

// The backend's text for an account that Force SSO or an OIDC link keeps from
// using a password.
const USE_SSO_ERROR = 'please use SSO to log in';

/** Why a password sign-in failed. Blames the password only when the server refused it. */
const passwordSignInError = (error: unknown, config: SSOPublicConfig | null): string => {
  const response = (error as { response?: { status?: number; data?: { error?: unknown } } } | null)?.response;
  if (response?.status !== 401) return "Can't sign you in right now. Try again.";
  if (response.data?.error !== USE_SSO_ERROR) return 'Invalid username or password';
  // Without OIDC there is no single sign-on button on this page.
  return config && !config.enabled && config.proxyJwtEnabled
    ? "Your account can't use a password here. Open FastGateway through the access proxy."
    : "Your account can't use a password here. Use single sign-on.";
};

const PASSWORD_REFUSED: Record<PasswordRefusal, string> = {
  account:
    'Your account changed while the password was being changed, so the new password was not saved. Sign in again.',
  // Makes no claim about the password: not every 401 comes from the change itself.
  session: 'Your session ended while the password was being changed. Sign in again.',
};

const passwordRefusedText = (code: string | null | undefined): string | null =>
  code && Object.hasOwn(PASSWORD_REFUSED, code) ? PASSWORD_REFUSED[code as PasswordRefusal] : null;

const DID_NOT_SIGN_IN = "That didn't sign you in. Use another way below.";

interface WarningProps {
  title: string;
  children?: ReactNode;
  onTryAgain: () => void;
  isTrying: boolean;
  isBlocked: boolean;
  /** Set when the warning is what the page should move the focus to. */
  focusRef?: RefObject<HTMLDivElement>;
}

/** What went wrong, and a button to try that again. The title tells two such buttons apart. */
function Warning({ title, children, onTryAgain, isTrying, isBlocked, focusRef }: WarningProps) {
  const titleId = useId();
  return (
    <div className="mb-4">
      <div
        ref={focusRef}
        tabIndex={-1}
        role="alert"
        className="p-3 bg-red-50 border border-red-200 rounded-lg text-red-700 text-sm focus:outline-none"
      >
        <h2 id={titleId} className="font-medium break-words">
          {title}
        </h2>
        {children}
      </div>
      <Button
        type="button"
        className="mt-3 w-full"
        onClick={onTryAgain}
        isLoading={isTrying}
        disabled={isBlocked}
        aria-describedby={titleId}
      >
        Try again
      </Button>
    </div>
  );
}

function LoginContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { isAuthenticated, isLoading, unavailable, signInError, skippedProxyJwt, signInConfig, ...auth } =
    useAuthStore();
  const { login, stopCheck, checkAuth, signInAgain, retrySignOut, loadSignInConfig } = auth;
  const [passwordError, setPasswordError] = useState<unknown>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isTakingLong, setIsTakingLong] = useState(false);
  // Whether the person has signed out, read when the page opens and after all
  // that can change it here. null until the browser's storage has been read,
  // which the server can't do.
  const [signOut, setSignOut] = useState<SignOutState | null>(null);
  // What the person last asked for with a button above the form.
  const [asked, setAsked] = useState<'signIn' | 'signOut' | null>(null);
  const [isAsking, setIsAsking] = useState(false);
  const notice = useRef<HTMLDivElement>(null);

  const ssoError = searchParams?.get('error');
  const passwordChanged = searchParams?.get('passwordChanged') === '1';
  const passwordRefused = passwordRefusedText(searchParams?.get('passwordRefused'));
  const afterPasswordChange = passwordChanged || passwordRefused !== null;
  const nextPath = pathAfterSignIn(searchParams?.get('next'));

  // After a sign-out or a password change, nothing happens by itself.
  const mayCheck = signOut === 'none' && !afterPasswordChange;
  const mayLeave = mayCheck || asked === 'signIn';

  const { register, handleSubmit, formState: { errors } } = useForm<LoginForm>();

  useEffect(() => {
    setSignOut(signOutState());
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => setIsTakingLong(true), FORM_DELAY_MS);
    return () => clearTimeout(timer);
  }, []);

  // The config decides which ways to sign in the page offers. While it can't be
  // read, ask for it every few seconds, and after everything the person tries.
  const isConfigMissing = signInConfig === null;
  useEffect(() => {
    if (!isConfigMissing) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let isActive = true;
    const load = async () => {
      if ((await loadSignInConfig()) || !isActive) return;
      timer = setTimeout(load, CONFIG_RETRY_MS);
    };
    load();
    return () => {
      isActive = false;
      clearTimeout(timer);
    };
  }, [isConfigMissing, loadSignInConfig]);

  const loadMissingConfig = () => {
    if (isConfigMissing) loadSignInConfig();
  };

  // isLoading is true only until the first check of this page load. When a
  // guard's check has sent the person here, it is not repeated.
  useEffect(() => {
    if (mayCheck && isLoading) {
      // The check may have had to undo its own sign-in.
      checkAuth().then(() => setSignOut(signOutState()));
    }
  }, [mayCheck, isLoading, checkAuth]);

  useEffect(() => {
    if (mayLeave && isAuthenticated) {
      router.replace(nextPath);
    }
  }, [mayLeave, isAuthenticated, nextPath, router]);

  // Still here after asking, so have screen readers read what the page says now.
  useEffect(() => {
    if (asked && !isAsking) notice.current?.focus();
  }, [asked, isAsking]);

  const askToSignIn = async () => {
    setAsked('signIn');
    setIsAsking(true);
    await signInAgain();
    setSignOut(signOutState());
    setIsAsking(false);
    loadMissingConfig();
  };

  const askToSignOut = async () => {
    setAsked('signOut');
    setIsAsking(true);
    await retrySignOut();
    setSignOut(signOutState());
    setIsAsking(false);
    loadMissingConfig();
  };

  const onSubmit = async (data: LoginForm) => {
    setPasswordError(null);
    setIsSubmitting(true);
    // This takes the place of an attempt above the form that is still running.
    setAsked(null);

    try {
      await login(data.username, data.password);
      loadPage(nextPath);
    } catch (err) {
      setPasswordError(err);
      setIsSubmitting(false);
      loadMissingConfig();
    }
  };

  const handleSSOLogin = async () => {
    // As with a password, this takes the place of an attempt above the form.
    setAsked(null);
    await stopCheck();
    loadPage(ssoApi.getAuthorizeUrl());
  };

  // The form doesn't have to wait for a slow check: a password stops it.
  const isChecking = mayCheck && isLoading;
  if (signOut === null || (isChecking && !isTakingLong) || (mayLeave && isAuthenticated)) {
    return <CheckingSignIn />;
  }

  const signedOut = signOut !== 'none';
  const problem = signInError ?? (unavailable ? CANT_CHECK_SIGN_IN : null);
  const mayBeSignedIn = signOut === 'failed';
  // Without a problem, asking again is the way back in after a sign-out.
  const offersSignInAgain =
    problem === null &&
    Boolean(signInConfig?.proxyJwtEnabled) &&
    (signedOut || afterPasswordChange || asked !== null || skippedProxyJwt);
  const isSigningIn = isAsking && asked === 'signIn';
  const isSigningOut = isAsking && asked === 'signOut';
  const isBlocked = isAsking || isSubmitting;
  const didNotSignIn = problem === null && asked === 'signIn' && !isAsking;

  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50 px-4">
      <div className="w-full max-w-md">
        <div className="text-center mb-8">
          <Image
            src="/android-chrome-192x192.png"
            alt="FastGateway"
            width={80}
            height={80}
            className="mx-auto mb-4"
            priority
          />
          <h1 className="text-3xl font-bold text-gray-900">FastGateway</h1>
          <p className="text-gray-600 mt-2">Kubernetes Gateway API Management</p>
        </div>

        <Card>
          <CardContent className="pt-6">
            {passwordChanged && (
              <div className="mb-4 p-3 bg-green-50 border border-green-200 rounded-lg text-green-700 text-sm">
                Your password was changed. Sign in again with the new password.
              </div>
            )}

            {passwordRefused && (
              <div className="mb-4 p-3 bg-red-50 border border-red-200 rounded-lg text-red-700 text-sm">
                {passwordRefused}
              </div>
            )}

            {isChecking && (
              <p role="status" className="mb-4 text-center text-sm text-gray-600">
                Still checking whether you are signed in. You don&apos;t have to wait for it.
              </p>
            )}

            {problem !== null && (
              <Warning
                title={problem}
                onTryAgain={askToSignIn}
                isTrying={isSigningIn}
                isBlocked={isBlocked}
                focusRef={notice}
              />
            )}

            {mayBeSignedIn && (
              <Warning
                title="You may still be signed in"
                onTryAgain={askToSignOut}
                isTrying={isSigningOut}
                isBlocked={isBlocked}
                focusRef={problem === null ? notice : undefined}
              >
                {/* Has to hold in both cases: this browser's session may be valid,
                    or it has ended and only the other browsers' may be. */}
                <p className="mt-1">
                  The server did not confirm that your sessions ended, in this browser or in others. If trying
                  again does not help, sign in and sign out again.
                </p>
                {didNotSignIn && <p className="mt-1">{DID_NOT_SIGN_IN}</p>}
              </Warning>
            )}

            {problem === null && !mayBeSignedIn && (signedOut || didNotSignIn) && (
              <div ref={notice} tabIndex={-1} className="mb-4 text-center focus:outline-none">
                {signedOut && <h2 className="text-lg font-semibold text-gray-900">{"You're signed out"}</h2>}
                {didNotSignIn && <p className="mt-2 text-sm text-gray-600">{DID_NOT_SIGN_IN}</p>}
              </div>
            )}

            {offersSignInAgain && (
              <Button
                type="button"
                variant={mayBeSignedIn ? 'secondary' : 'primary'}
                className="mb-4 w-full"
                onClick={askToSignIn}
                isLoading={isSigningIn}
                disabled={isBlocked}
              >
                Sign in again
              </Button>
            )}

            <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
              {passwordError !== null && (
                <div
                  role="alert"
                  className="p-3 bg-red-50 border border-red-200 rounded-lg text-red-700 text-sm"
                >
                  {passwordSignInError(passwordError, signInConfig)}
                </div>
              )}

              <Input
                id="username"
                label="Username"
                placeholder="Enter your username"
                {...register('username', { required: 'Username is required' })}
                error={errors.username?.message}
              />

              <Input
                id="password"
                type="password"
                label="Password"
                placeholder="Enter your password"
                {...register('password', { required: 'Password is required' })}
                error={errors.password?.message}
              />

              <Button
                type="submit"
                className="w-full"
                isLoading={isSubmitting}
                disabled={isSigningOut}
              >
                Sign In
              </Button>
            </form>

            {signInConfig?.enabled && (
              <div className="mt-4">
                <div className="relative my-4">
                  <div className="absolute inset-0 flex items-center">
                    <div className="w-full border-t border-gray-300" />
                  </div>
                  <div className="relative flex justify-center text-sm">
                    <span className="px-2 bg-white text-gray-500">or</span>
                  </div>
                </div>
                <Button
                  type="button"
                  variant="secondary"
                  onClick={handleSSOLogin}
                  disabled={isSigningOut}
                  className="w-full"
                >
                  Login with {signInConfig.providerName || 'SSO'}
                </Button>
              </div>
            )}

            {ssoError && (
              <div className="mt-4 p-3 bg-red-50 border border-red-200 rounded text-red-700 text-sm">
                SSO login failed: {ssoError}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<CheckingSignIn />}>
      <LoginContent />
    </Suspense>
  );
}
