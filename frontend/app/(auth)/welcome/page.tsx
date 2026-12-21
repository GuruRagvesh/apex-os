'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { takeReturnPath } from '@/lib/return-path';

/**
 * The welcome screen was removed (owner, 18 Dec 2026): signing in goes straight to the
 * dashboard. An old link or bookmark to /welcome lands there too.
 */
export default function WelcomeRedirect() {
  const router = useRouter();
  useEffect(() => { router.replace(takeReturnPath() ?? '/dashboard'); }, [router]);
  return null;
}
