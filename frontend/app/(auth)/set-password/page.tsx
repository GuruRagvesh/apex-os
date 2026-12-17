'use client';

// Invitation-first onboarding (Phase 0C): the person chooses their own
// password from the single-use link in their welcome email.
//
// The token travels in the URL fragment (#token=...), so it is never sent to
// a server in a request line or written to access logs. It is read once and
// removed from the address bar. Every failure shows one generic message.

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { authApi } from '@apex/core-identity/api';
import toast from 'react-hot-toast';
import { Eye, EyeOff, KeyRound } from 'lucide-react';

const GENERIC_INVALID = 'This link is invalid or has expired. Ask your administrator to send a new one.';

type Phase = 'checking' | 'ready' | 'invalid' | 'done';

export default function SetPasswordPage() {
  const router = useRouter();
  const token = useRef<string>('');
  const [phase, setPhase] = useState<Phase>('checking');
  const [who, setWho] = useState<{ name: string; email: string } | null>(null);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [show, setShow] = useState(false);
  const [saving, setSaving] = useState(false);
  const [doneMessage, setDoneMessage] = useState('');

  useEffect(() => {
    const hash = typeof window !== 'undefined' ? window.location.hash : '';
    const params = new URLSearchParams(hash.replace(/^#/, ''));
    token.current = params.get('token') ?? '';
    // Take the token out of the address bar and history right away.
    if (hash) window.history.replaceState(null, '', window.location.pathname);
    if (!token.current) { setPhase('invalid'); return; }
    authApi.validateInvitation(token.current)
      .then((r) => { setWho({ name: r.name, email: r.email }); setPhase('ready'); })
      .catch(() => setPhase('invalid'));
  }, []);

  const tooShort = password.length > 0 && password.length < 8;
  const tooLong = password.length > 128;
  const blank = password.length > 0 && password.trim().length === 0;
  const mismatch = confirm.length > 0 && password !== confirm;
  const valid = password.length >= 8 && !tooLong && !blank && password === confirm;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!valid || saving) return;
    setSaving(true);
    try {
      const r = await authApi.acceptInvitation(token.current, password, confirm);
      token.current = '';
      setPassword('');
      setConfirm('');
      setDoneMessage(r.message);
      setPhase('done');
      toast.success(r.message);
      if (!r.startsOn) setTimeout(() => router.push('/login'), 1500);
    } catch (err: any) {
      // Policy messages are safe to show; anything about the link is generic.
      const msg = typeof err?.message === 'string' && /password/i.test(err.message) && !/link/i.test(err.message) ? err.message : GENERIC_INVALID;
      if (msg === GENERIC_INVALID) setPhase('invalid');
      else toast.error(msg);
    } finally {
      setSaving(false);
    }
  };

  const inputCls = 'w-full pl-10 pr-10 py-2.5 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent';

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-900 via-blue-950 to-slate-900 flex items-center justify-center p-4">
      <div className="w-full max-w-md">
        <div className="text-center mb-8">
          <div className="inline-flex items-center justify-center w-16 h-16 rounded-2xl mb-4 shadow-lg" style={{ background: 'linear-gradient(135deg, #1e40af 0%, #4f46e5 100%)' }}>
            <img src="/favicon.svg" alt="Apex OS" className="block h-full w-full" />
          </div>
          <h1 className="text-3xl font-bold text-white">Apex OS</h1>
          <p className="text-slate-400 mt-1 text-sm">Set up your account</p>
        </div>

        <div className="bg-white rounded-2xl shadow-2xl p-8" aria-live="polite">
          {phase === 'checking' && <p className="text-sm text-slate-500" role="status">Checking your link…</p>}

          {phase === 'invalid' && (
            <div role="alert" className="space-y-4">
              <h2 className="text-xl font-semibold text-slate-800">Link not valid</h2>
              <p className="text-sm text-slate-600">{GENERIC_INVALID}</p>
              <Link href="/login" className="inline-block text-sm font-semibold text-blue-600 hover:underline">Go to sign in</Link>
            </div>
          )}

          {phase === 'done' && (
            <div role="status" className="space-y-4">
              <h2 className="text-xl font-semibold text-slate-800">Password set</h2>
              <p className="text-sm text-slate-600">{doneMessage}</p>
              <Link href="/login" className="inline-block text-sm font-semibold text-blue-600 hover:underline">Go to sign in</Link>
            </div>
          )}

          {phase === 'ready' && who && (
            <>
              <h2 className="text-xl font-semibold text-slate-800 mb-1">Welcome, {who.name}</h2>
              <p className="text-sm text-slate-500 mb-6">Choose a password for <span className="font-medium text-slate-700">{who.email}</span>. This link works once.</p>
              <form onSubmit={submit} className="space-y-4" noValidate>
                <div>
                  <label htmlFor="set-password-new" className="block text-sm font-medium text-slate-700 mb-1.5">New password</label>
                  <div className="relative">
                    <KeyRound size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden />
                    <input id="set-password-new" type={show ? 'text' : 'password'} autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} className={inputCls} minLength={8} maxLength={128} required autoFocus aria-describedby="set-password-rules" />
                    <button type="button" onClick={() => setShow((v) => !v)} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400" aria-label={show ? 'Hide password' : 'Show password'}>
                      {show ? <EyeOff size={16} /> : <Eye size={16} />}
                    </button>
                  </div>
                  <p id="set-password-rules" className={`mt-1 text-xs ${tooShort || tooLong || blank ? 'text-red-600' : 'text-slate-500'}`}>8 to 128 characters, not only spaces.</p>
                </div>
                <div>
                  <label htmlFor="set-password-confirm" className="block text-sm font-medium text-slate-700 mb-1.5">Confirm password</label>
                  <div className="relative">
                    <KeyRound size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden />
                    <input id="set-password-confirm" type={show ? 'text' : 'password'} autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} className={inputCls} required aria-invalid={mismatch || undefined} />
                  </div>
                  {mismatch && <p className="mt-1 text-xs text-red-600" role="alert">The two passwords do not match.</p>}
                </div>
                <button type="submit" disabled={!valid || saving} className="w-full bg-blue-600 hover:bg-blue-700 text-white font-semibold py-2.5 rounded-lg transition-colors disabled:opacity-50">
                  {saving ? 'Saving…' : 'Set password'}
                </button>
              </form>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
