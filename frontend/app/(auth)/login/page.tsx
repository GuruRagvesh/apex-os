'use client';

import { useState, useEffect, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { BackButton } from '@apex/shared-ui';
import { useAuthStore } from '@apex/core-identity';
import { authApi } from '@apex/core-identity/api';
import toast from 'react-hot-toast';
import { AlertCircle } from 'lucide-react';
import { clearAllStored } from '@apex/operations-tickets-lifecycle/shared/ticket-nav-state';
import { rememberReturnPath, safeReturnPath } from '@/lib/return-path';

function LoginForm() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  // The reason the last sign-in failed, shown under the password (login option A, 17 Dec 2026).
  const [error, setError] = useState<{ message: string; credentials: boolean } | null>(null);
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

  // One message under the form, replaced on each retry. `credentials` marks the
  // password box red only when the email or password was wrong.
  const showLoginError = (message: string, credentials = false) => {
    setError({ message, credentials });
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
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
        // The server's own words, except its plain "Invalid credentials" (owner's board, 17 Dec).
        const said = err?.message;
        showLoginError(!said || /^invalid credentials\.?$/i.test(said) ? 'Wrong email or password' : said, true);
      }
    } finally {
      setLoading(false);
    }
  };

  const inputClass =
    'w-full h-11 px-3.5 rounded-[10px] border bg-white text-sm text-[#0C0F0E] placeholder:text-[#8A928E] focus:outline-none focus:border-[#0B7A58] focus:ring-[3px] focus:ring-[#0B7A58]/20';

  return (
    <div className="min-h-screen flex items-center justify-center p-4" style={{ background: LOGIN_GRADIENT }}>
      {/* Back to the public website (sits on the dark background → white outline) */}
      <BackButton to="website" href="/" className="on-dark absolute top-5 left-5" />
      <div className="w-full max-w-[420px]">
        {/* Logo */}
        <div className="text-center mb-7">
          <div
            className="inline-flex items-center justify-center w-16 h-16 rounded-2xl mb-4 shadow-lg"
            style={{ background: 'linear-gradient(135deg, #0B7A58 0%, #3FB58C 100%)' }}
          >
            <img src="/favicon.svg" alt="Apex OS" className="block h-full w-full" />
          </div>
          <h1 className="text-[28px] font-bold text-white leading-tight">Apex OS</h1>
          <p className="text-white/70 mt-1 text-sm">TechnoEdge</p>
        </div>

        {/* Card */}
        <div className="bg-white rounded-[14px] shadow-2xl p-6 sm:p-8">
          <h2 className="text-xl font-bold text-[#0C0F0E] mb-6">Sign in to your account</h2>

          <form onSubmit={handleLogin}>
            <div className="mb-4">
              <label htmlFor="login-email" className="block text-sm font-semibold text-[#0C0F0E] mb-1.5">Email address</label>
              <input
                id="login-email"
                type="email"
                value={email}
                onChange={(e) => { setEmail(e.target.value); setError(null); }}
                className={`${inputClass} border-[#D3E3DB]`}
                placeholder="you@technoedge.com"
                autoComplete="email"
                required
              />
            </div>

            <div className="mb-4">
              <label htmlFor="login-password" className="block text-sm font-semibold text-[#0C0F0E] mb-1.5">Password</label>
              <input
                id="login-password"
                type="password"
                value={password}
                onChange={(e) => { setPassword(e.target.value); setError(null); }}
                className={`${inputClass} ${error?.credentials ? 'border-[#B91C1C] ring-[3px] ring-[#B91C1C]/10' : 'border-[#D3E3DB]'}`}
                placeholder="••••••••"
                autoComplete="current-password"
                aria-invalid={error?.credentials || undefined}
                aria-describedby={error ? 'login-error' : undefined}
                required
              />
            </div>

            {error && (
              <p id="login-error" role="alert" className="-mt-2 mb-3.5 flex items-center gap-1.5 text-xs text-[#B91C1C]">
                <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                {error.message}
              </p>
            )}

            <button
              type="submit"
              disabled={loading}
              className="mt-2 w-full h-11 rounded-[10px] bg-[#0B7A58] hover:bg-[#054A37] text-white text-base font-bold transition-colors disabled:opacity-75 disabled:cursor-not-allowed flex items-center justify-center gap-2"
            >
              {loading ? (
                <>
                  <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                  Signing in…
                </>
              ) : (
                'Sign in'
              )}
            </button>

            <p className="text-center mt-3.5">
              <Link href="/forgot-password" className="text-xs text-[#565E5A] underline hover:text-[#0B7A58] transition-colors">
                Forgot password?
              </Link>
            </p>
          </form>
        </div>

        <p className="text-center text-white/60 text-xs mt-5">
          By signing in, you agree to our{' '}
          <Link href="/terms" className="underline hover:text-white">Terms of Service</Link>
          {' and '}
          <Link href="/privacy" className="underline hover:text-white">Privacy Policy</Link>
        </p>
      </div>
    </div>
  );
}

/** The green theme's hero gradient (green theme pages, 4 Dec 2026). Apex is green before anyone signs in. */
const LOGIN_GRADIENT = 'linear-gradient(105deg, #070A09 0%, #053F30 45%, #0B7A58 80%, #3FB58C 100%)';

export default function LoginPage() {
  return (
    <Suspense fallback={
      <div className="min-h-screen flex items-center justify-center" style={{ background: LOGIN_GRADIENT }}>
        <div className="w-8 h-8 border-2 border-white border-t-transparent rounded-full animate-spin" />
      </div>
    }>
      <LoginForm />
    </Suspense>
  );
}
