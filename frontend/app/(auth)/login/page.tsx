'use client';

import { useState, useEffect, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useCompanyBranding } from '@/lib/company-branding';
import Link from 'next/link';
import { useAuthStore } from '@apex/core-identity';
import { authApi } from '@apex/core-identity/api';
import toast from 'react-hot-toast';
import { clearAllStored } from '@apex/operations-tickets-lifecycle/shared/ticket-nav-state';
import { rememberReturnPath, safeReturnPath } from '@/lib/return-path';

function LoginForm() {
  const { brandName, companyName, exampleEmailDomain } = useCompanyBranding();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const { setAuth } = useAuthStore();
  const router = useRouter();
  const searchParams = useSearchParams();

  // Whoever signs in next starts with no saved page state (logout, expiry,
  // or another person on this browser). Local UI state only; no request.
  useEffect(() => {
    try { clearAllStored(window.sessionStorage); } catch { /* storage blocked */ }
  }, []);

  useEffect(() => {
    if (searchParams.get('expired') === 'true') {
      toast.error('Your session has expired. Please log in again.', { id: 'login-error', duration: 5000 });
    }
  }, [searchParams]);

  const showLoginError = (message: string) => {
    // A failed request can be retried, but it should update the same visible
    // message rather than filling the page with identical network toasts.
    toast.error(message, { id: 'login-error' });
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      const res: any = await authApi.login(email, password);
      setAuth(res.user, res.accessToken);
      toast.success(`Welcome back, ${res.user.name}!`);

      const mustChange = res.user?.mustChangePassword;
      // The page they opened while signed out (e.g. "Fill now" in an asset form email).
      const next = safeReturnPath(searchParams.get('next'));
      rememberReturnPath(next);

      // Correct priority order:
      // 1. Force password change first — security above all
      // 2. Welcome page for first-timers
      // 3. The page they were opening, else the dashboard
      // (change-password leads to welcome, and welcome picks up the remembered page.)
      if (mustChange) {
        router.push('/change-password');
      } else if (localStorage.getItem('apexWelcomeSeen') !== 'true') {
        router.push('/welcome');
      } else {
        rememberReturnPath(null);
        router.push(next ?? '/dashboard');
      }
    } catch (err: any) {
      // Safe, specific messages: the server's own text for a rejected sign-in,
      // never a raw transport error.
      const code = err?.statusCode ?? err?.status;
      if (code === 429) {
        showLoginError('Too many sign-in attempts. Please wait a few minutes and try again.');
      } else if (err?.isAxiosError && !err?.response) {
        showLoginError('Cannot reach Apex OS right now. Check your connection and try again.');
      } else if (typeof code === 'number' && code >= 500) {
        showLoginError('Sign-in is temporarily unavailable. Please try again shortly.');
      } else {
        showLoginError(err?.message || 'Invalid credentials');
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-900 via-blue-950 to-slate-900 flex items-center justify-center p-4">
      {/* Home link */}
      <Link href="/" className="absolute top-5 left-5 flex items-center gap-2 text-slate-400 hover:text-white text-sm transition-colors">
        ← Home
      </Link>
      <div className="w-full max-w-md">
        {/* Logo */}
        <div className="text-center mb-8">
          <div
            className="inline-flex items-center justify-center w-16 h-16 rounded-2xl mb-4 shadow-lg"
            style={{ background: 'linear-gradient(135deg, #1e40af 0%, #4f46e5 100%)' }}
          >
            <span className="text-white text-2xl font-bold">A</span>
          </div>
          <h1 className="text-3xl font-bold text-white">Apex OS</h1>
          <p className="text-slate-400 mt-1 text-sm">{`Business OS · ${brandName}`}</p>
        </div>

        {/* Card */}
        <div className="bg-white rounded-2xl shadow-2xl p-8">
          <h2 className="text-xl font-semibold text-slate-800 mb-6">Sign in to your account</h2>

          <form onSubmit={handleLogin} className="space-y-4">
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1.5">Email address</label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full px-3.5 py-2.5 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                placeholder={`you@${exampleEmailDomain}`}
                required
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1.5">Password</label>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full px-3.5 py-2.5 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                placeholder="••••••••"
                required
              />
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full bg-blue-600 hover:bg-blue-700 text-white font-semibold py-2.5 px-4 rounded-lg transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
            >
              {loading ? (
                <>
                  <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                  Signing in...
                </>
              ) : (
                'Sign In'
              )}
            </button>

            <div className="text-center mt-3">
              <Link href="/forgot-password" className="text-xs text-slate-500 hover:text-blue-600 transition-colors">
                Forgot your password?
              </Link>
            </div>
          </form>
        </div>

        <p className="text-center text-slate-500 text-xs mt-6">
          {`© 2026 ${companyName}.`}{' '}
          <Link href="/terms" className="hover:text-slate-300 underline">Terms of Service</Link>
          {' · '}
          <Link href="/privacy" className="hover:text-slate-300 underline">Privacy Policy</Link>
        </p>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={
      <div className="min-h-screen bg-gradient-to-br from-slate-900 via-blue-950 to-slate-900 flex items-center justify-center">
        <div className="w-8 h-8 border-2 border-blue-500 border-t-transparent rounded-full animate-spin" />
      </div>
    }>
      <LoginForm />
    </Suspense>
  );
}
