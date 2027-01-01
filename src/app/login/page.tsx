'use client';

import { useState, useEffect, useRef, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Image from 'next/image';
import { useForm } from 'react-hook-form';
import { CANT_CHECK_SIGN_IN, useAuthStore } from '@/stores/auth';
import { Button, Input, Card, CardContent } from '@/components/ui';
import { CheckingSignIn } from '@/components/features/sign-in-check';
import { ssoApi } from '@/lib/api';
import { loadPage } from '@/lib/utils/load-page';
import { pathAfterSignIn } from '@/lib/utils/login-path';
import { signOutState, type SignOutState } from '@/lib/utils/signed-out-flag';

interface LoginForm {
  username: string;
  password: string;
}

const CONFIG_RETRY_MS = 5_000;

// The backend's text for an account that Force SSO or an OIDC link keeps from
// using a password.
const USE_SSO_ERROR = 'please use SSO to log in';

/** Why a password sign-in failed. Blames the password only when the server refused it. */
const passwordSignInError = (error: unknown): string => {
  const response = (error as { response?: { status?: number; data?: { error?: unknown } } } | null)?.response;
  if (response?.status !== 401) return "Can't sign you in right now. Try again.";
  return response.data?.error === USE_SSO_ERROR
    ? "Your account can't use a password here. Use single sign-on."
    : 'Invalid username or password';
};

const DID_NOT_SIGN_IN = "That didn't sign you in. Use another way below.";

function LoginContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { isAuthenticated, isLoading, unavailable, signInError, signInConfig, ...auth } = useAuthStore();
  const { login, checkAuth, signInAgain, retrySignOut, loadSignInConfig } = auth;
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  // Whether the config was missing at some point, here or in the check that sent
  // the person here, so that the automatic sign-in may have been skipped.
  const [wasConfigMissing, setWasConfigMissing] = useState(signInConfig === null && !isLoading);
  // Whether the person had signed out when the page opened, or after a retry.
  // null until the browser's storage has been read, which the server can't do.
  const [signOut, setSignOut] = useState<SignOutState | null>(null);
  // What the person last asked for with a button above the form.
  const [asked, setAsked] = useState<'signIn' | 'signOut' | null>(null);
  const [isAsking, setIsAsking] = useState(false);
  const notice = useRef<HTMLDivElement>(null);

  const ssoError = searchParams?.get('error');
  const passwordChanged = searchParams?.get('passwordChanged') === '1';
  const nextPath = pathAfterSignIn(searchParams?.get('next'));

  // After a sign-out or a password change, nothing happens by itself.
  const mayCheck = signOut === 'none' && !passwordChanged;
  const mayLeave = mayCheck || asked === 'signIn';

  const { register, handleSubmit, formState: { errors } } = useForm<LoginForm>();

  useEffect(() => {
    setSignOut(signOutState());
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
      setWasConfigMissing(true);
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
      checkAuth();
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
    setError(null);
    setIsSubmitting(true);

    try {
      await login(data.username, data.password);
      loadPage(nextPath);
    } catch (err) {
      setError(passwordSignInError(err));
      setIsSubmitting(false);
      loadMissingConfig();
    }
  };

  const handleSSOLogin = () => {
    window.location.href = ssoApi.getAuthorizeUrl();
  };

  if (signOut === null || (mayCheck && isLoading) || (mayLeave && isAuthenticated)) {
    return <CheckingSignIn />;
  }

  const signedOut = signOut !== 'none';
  const problem = signInError ?? (unavailable ? CANT_CHECK_SIGN_IN : null);
  const warning =
    problem !== null
      ? { title: problem, text: null, tryAgain: askToSignIn }
      : signOut === 'failed'
        ? {
            title: 'You may still be signed in',
            // Has to hold in both cases: this browser's session may be valid,
            // or it has ended and only the other browsers' may be.
            text: 'The server did not confirm that your sessions ended, in this browser or in others. If trying again does not help, sign in and sign out again.',
            tryAgain: askToSignOut,
          }
        : null;
  // Without a problem, asking again is the way back in after a sign-out.
  const offersSignInAgain =
    problem === null &&
    Boolean(signInConfig?.proxyJwtEnabled) &&
    (signedOut || passwordChanged || asked !== null || wasConfigMissing);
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

            {warning && (
              <div className="mb-4">
                <div
                  ref={notice}
                  tabIndex={-1}
                  role="alert"
                  className="p-3 bg-red-50 border border-red-200 rounded-lg text-red-700 text-sm focus:outline-none"
                >
                  <h2 className="font-medium break-words">{warning.title}</h2>
                  {warning.text && <p className="mt-1">{warning.text}</p>}
                  {didNotSignIn && <p className="mt-1">{DID_NOT_SIGN_IN}</p>}
                </div>
                <Button
                  type="button"
                  className="mt-3 w-full"
                  onClick={warning.tryAgain}
                  isLoading={isAsking && (problem !== null || asked === 'signOut')}
                  disabled={isBlocked}
                >
                  Try again
                </Button>
              </div>
            )}

            {!warning && (signedOut || didNotSignIn) && (
              <div ref={notice} tabIndex={-1} className="mb-4 text-center focus:outline-none">
                {signedOut && <h2 className="text-lg font-semibold text-gray-900">{"You're signed out"}</h2>}
                {didNotSignIn && <p className="mt-2 text-sm text-gray-600">{DID_NOT_SIGN_IN}</p>}
              </div>
            )}

            {offersSignInAgain && (
              <Button
                type="button"
                variant={warning ? 'secondary' : 'primary'}
                className="mb-4 w-full"
                onClick={askToSignIn}
                isLoading={isAsking && asked === 'signIn'}
                disabled={isBlocked}
              >
                Sign in again
              </Button>
            )}

            <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
              {error && (
                <div
                  role="alert"
                  className="p-3 bg-red-50 border border-red-200 rounded-lg text-red-700 text-sm"
                >
                  {error}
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
                disabled={isAsking}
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
                  disabled={isAsking}
                  className="w-full"
                >
                  Login with {signInConfig.providerName || 'SSO'}
                </Button>
              </div>
            )}

            {ssoError && (
              <div className="mt-4 p-3 bg-red-50 border border-red-200 rounded text-red-700 text-sm">
                SSO login failed: {decodeURIComponent(ssoError)}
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
