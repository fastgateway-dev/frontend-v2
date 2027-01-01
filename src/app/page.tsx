'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { AuthGuard } from '@/components/features/auth-guard';
import { CheckingSignIn } from '@/components/features/sign-in-check';

function OpenProjects() {
  const router = useRouter();

  useEffect(() => {
    router.replace('/projects');
  }, [router]);

  return <CheckingSignIn />;
}

export default function HomePage() {
  return (
    <AuthGuard>
      <OpenProjects />
    </AuthGuard>
  );
}
