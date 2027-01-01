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
import { isSignedOut } from '@/lib/utils/signed-out-flag';
import type { SSOPublicConfig } from '@/types';

interface LoginForm {
  username: string;
  password: string;
}

function LoginContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { isAuthenticated, isLoading, unavailable, signInError, login, checkAuth, signInAgain } = useAuthStore();
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [ssoConfig, setSSOConfig] = useState<SSOPublicConfig | null>(null);
  // Whether the person had signed out when the page opened. null until the
  // browser's storage has been read, which the server can't do.
  const [signedOut, setSignedOut] = useState<boolean | null>(null);
  // The automatic sign-in, when the person asks for it with a button.
  const [request, setRequest] = useState<'none' | 'running' | 'done'>('none');
  const notice = useRef<HTMLDivElement>(null);

  const ssoError = searchParams?.get('error');
  const passwordChanged = searchParams?.get('passwordChanged') === '1';
  const nextPath = pathAfterSignIn(searchParams?.get('next'));

  // After a sign-out or a password change, nothing happens by itself.
  const mayCheck = signedOut === false && !passwordChanged;
  const mayLeave = mayCheck || request !== 'none';

  const { register, handleSubmit, formState: { errors } } = useForm<LoginForm>();

  useEffect(() => {
    setSignedOut(isSignedOut());
    ssoApi.getPublicConfig().then(setSSOConfig).catch(() => {});
  }, []);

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
    if (request === 'done') notice.current?.focus();
  }, [request]);

  const ask = async (signIn: () => Promise<void>) => {
    setRequest('running');
    await signIn();
    setRequest('done');
  };

  const onSubmit = async (data: LoginForm) => {
    setError(null);
    setIsSubmitting(true);

    try {
      await login(data.username, data.password);
      loadPage(nextPath);
    } catch (err) {
      setError('Invalid username or password');
      setIsSubmitting(false);
    }
  };

  const handleSSOLogin = () => {
    window.location.href = ssoApi.getAuthorizeUrl();
  };

  if (signedOut === null || (mayCheck && isLoading) || (mayLeave && isAuthenticated)) {
    return <CheckingSignIn />;
  }

  const problem = signInError ?? (unavailable ? CANT_CHECK_SIGN_IN : null);
  const askButton = { type: 'button', className: 'mt-3 w-full', isLoading: request === 'running', disabled: isSubmitting } as const;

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

            {problem ? (
              <div className="mb-6">
                <div
                  ref={notice}
                  tabIndex={-1}
                  role="alert"
                  className="p-3 bg-red-50 border border-red-200 rounded-lg text-red-700 text-sm focus:outline-none"
                >
                  <h2 className="font-medium break-words">{problem}</h2>
                </div>
                <Button {...askButton} onClick={() => ask(checkAuth)}>
                  Try again
                </Button>
              </div>
            ) : (
              (signedOut || passwordChanged || request !== 'none') && (
                <div className="mb-6">
                  <div ref={notice} tabIndex={-1} className="text-center focus:outline-none">
                    {signedOut && <h2 className="text-lg font-semibold text-gray-900">{"You're signed out"}</h2>}
                    {request === 'done' && (
                      <p className="mt-2 text-sm text-gray-600">{"That didn't sign you in. Use another way below."}</p>
                    )}
                  </div>
                  {ssoConfig?.proxyJwtEnabled && (
                    <Button {...askButton} onClick={() => ask(signInAgain)}>
                      Sign in again
                    </Button>
                  )}
                </div>
              )
            )}

            <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
              {error && (
                <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-red-700 text-sm">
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
                disabled={request === 'running'}
              >
                Sign In
              </Button>
            </form>

            {ssoConfig?.enabled && (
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
                  className="w-full"
                >
                  Login with {ssoConfig.providerName || 'SSO'}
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
