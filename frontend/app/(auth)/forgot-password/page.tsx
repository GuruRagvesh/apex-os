'use client';

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { authApi } from '@apex/core-identity/api';
import toast from 'react-hot-toast';
import { Mail, KeyRound, Eye, EyeOff } from 'lucide-react';
import { BackButton } from '@apex/shared-ui';

type Step = 'email' | 'reset';

export default function ForgotPasswordPage() {
  const router = useRouter();
  const [step, setStep] = useState<Step>('email');
  const [email, setEmail] = useState('');
  const [otp, setOtp] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showNew, setShowNew] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [loading, setLoading] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = setInterval(() => {
      setResendCooldown((c) => c - 1);
    }, 1000);
    return () => clearInterval(timer);
  }, [resendCooldown]);

  const inputCls = 'w-full px-3.5 h-11 border border-[#D3E3DB] rounded-[10px] text-sm text-[#0C0F0E] placeholder:text-[#8A928E] bg-white focus:outline-none focus:ring-[3px] focus:ring-[#0B7A58]/20 focus:border-[#0B7A58]';

  // Generic, non-enumerating message shown whether or not the account exists.
  const GENERIC_OTP_MESSAGE = 'If an account exists for that email, a one-time code has been sent.';

  const handleSendOtp = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!email.trim()) return;
    setLoading(true);
    try {
      await authApi.forgotPassword(email.trim());
      toast.success(GENERIC_OTP_MESSAGE);
      setStep('reset');
      setResendCooldown(30);
    } catch (err: any) {
      // Do not reveal whether the email exists: treat "user not found" exactly
      // like success (generic message + advance). Surface only genuine failures
      // (rate-limiting, network/server errors) so the user can retry.
      const isNotFound = err?.statusCode === 404 || /not found/i.test(err?.message || '');
      if (isNotFound) {
        toast.success(GENERIC_OTP_MESSAGE);
        setStep('reset');
        setResendCooldown(30);
      } else {
        toast.error(err?.message || 'Could not send the code right now. Please try again.');
      }
    } finally {
      setLoading(false);
    }
  };

  const handleReset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!otp || !newPassword || newPassword !== confirmPassword) return;
    if (newPassword.length < 8) { toast.error('Password must be at least 8 characters'); return; }
    setLoading(true);
    try {
      await authApi.resetPassword(email, otp, newPassword);
      toast.success('Password reset successfully! Please log in.');
      router.push('/login');
    } catch (err: any) {
      toast.error(err?.message || 'Invalid or expired OTP');
    } finally {
      setLoading(false);
    }
  };

  const mismatch = confirmPassword.length > 0 && newPassword !== confirmPassword;

  return (
    <div className="min-h-screen flex items-center justify-center p-4" style={{ background: 'linear-gradient(105deg, #070A09 0%, #053F30 45%, #0B7A58 80%, #3FB58C 100%)' }}>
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
          <p className="text-white/70 mt-1 text-sm">Password recovery</p>
        </div>

        <div className="bg-white rounded-[14px] shadow-2xl p-6 sm:p-8">
          {/* Step indicators */}
          <div className="flex items-center gap-2 mb-6">
            <div className={`flex items-center justify-center w-7 h-7 rounded-full text-xs font-bold ${step === 'email' ? 'bg-[#0B7A58] text-white' : 'bg-[#3FB58C] text-white'}`}>
              {step === 'email' ? '1' : '✓'}
            </div>
            <div className="flex-1 h-0.5 bg-[#E4EAE6]">
              <div className={`h-full bg-[#0B7A58] transition-all ${step === 'reset' ? 'w-full' : 'w-0'}`} />
            </div>
            <div className={`flex items-center justify-center w-7 h-7 rounded-full text-xs font-bold ${step === 'reset' ? 'bg-[#0B7A58] text-white' : 'bg-[#E4EAE6] text-[#565E5A]'}`}>
              2
            </div>
          </div>

          {step === 'email' ? (
            <>
              <h2 className="text-xl font-bold text-[#0C0F0E] mb-1">Forgot your password?</h2>
              <p className="text-sm text-[#565E5A] mb-6">Enter your email and we'll send you a one-time code.</p>
              <form onSubmit={handleSendOtp} className="space-y-4">
                <div>
                  <label className="block text-sm font-semibold text-[#0C0F0E] mb-1.5">Email address</label>
                  <div className="relative">
                    <Mail size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#565E5A]" />
                    <input
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      className="w-full pl-10 pr-4 h-11 border border-[#D3E3DB] rounded-[10px] text-sm text-[#0C0F0E] placeholder:text-[#8A928E] bg-white focus:outline-none focus:ring-[3px] focus:ring-[#0B7A58]/20 focus:border-[#0B7A58]"
                      placeholder="you@technoedge.com"
                      required
                      autoFocus
                    />
                  </div>
                </div>
                <button
                  type="submit"
                  disabled={loading || !email.trim()}
                  className="w-full bg-[#0B7A58] hover:bg-[#054A37] text-white text-base font-bold h-11 rounded-[10px] transition-colors disabled:opacity-50 flex items-center justify-center gap-2"
                >
                  {loading ? <><div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" /> Sending...</> : 'Send OTP'}
                </button>
              </form>
            </>
          ) : (
            <>
              <h2 className="text-xl font-bold text-[#0C0F0E] mb-1">Reset your password</h2>
              <p className="text-sm text-[#565E5A] mb-6">
                Enter the OTP sent to <span className="font-semibold text-[#0C0F0E]">{email}</span> and set a new password.
              </p>
              <form onSubmit={handleReset} className="space-y-4">
                <div>
                  <label className="block text-sm font-semibold text-[#0C0F0E] mb-1.5">One-time code (OTP)</label>
                  <div className="relative">
                    <KeyRound size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#565E5A]" />
                    <input
                      type="text"
                      value={otp}
                      onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      className="w-full pl-10 pr-4 h-11 border border-[#D3E3DB] rounded-[10px] text-sm text-[#0C0F0E] placeholder:text-[#8A928E] bg-white focus:outline-none focus:ring-[3px] focus:ring-[#0B7A58]/20 focus:border-[#0B7A58] font-mono tracking-widest"
                      placeholder="123456"
                      maxLength={6}
                      required
                      autoFocus
                    />
                  </div>
                  <div className="mt-2 text-right">
                    {resendCooldown > 0 ? (
                      <span className="text-xs text-[#565E5A] font-medium">
                        Resend code in {resendCooldown}s
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleSendOtp()}
                        className="text-xs font-semibold text-[#0B7A58] hover:text-[#054A37] hover:underline bg-transparent border-none cursor-pointer"
                      >
                        Resend code
                      </button>
                    )}
                  </div>
                </div>
                <div>
                  <label className="block text-sm font-semibold text-[#0C0F0E] mb-1.5">New password</label>
                  <div className="relative">
                    <input
                      type={showNew ? 'text' : 'password'}
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      className={inputCls + ' pr-10'}
                      placeholder="At least 8 characters"
                      required
                    />
                    <button type="button" onClick={() => setShowNew(!showNew)} className="absolute right-3 top-1/2 -translate-y-1/2 text-[#565E5A]">
                      {showNew ? <EyeOff size={15} /> : <Eye size={15} />}
                    </button>
                  </div>
                </div>
                <div>
                  <label className="block text-sm font-semibold text-[#0C0F0E] mb-1.5">Confirm new password</label>
                  <div className="relative">
                    <input
                      type={showConfirm ? 'text' : 'password'}
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      className={`${inputCls} pr-10 ${mismatch ? 'border-[#B91C1C] focus:ring-[#B91C1C]/10' : ''}`}
                      placeholder="Repeat password"
                      required
                    />
                    <button type="button" onClick={() => setShowConfirm(!showConfirm)} className="absolute right-3 top-1/2 -translate-y-1/2 text-[#565E5A]">
                      {showConfirm ? <EyeOff size={15} /> : <Eye size={15} />}
                    </button>
                  </div>
                  {mismatch && <p className="text-xs text-[#B91C1C] mt-1">Passwords do not match</p>}
                </div>
                <div className="flex gap-3">
                  <BackButton to="email" onClick={() => setStep('email')} className="self-center" />
                  <button
                    type="submit"
                    disabled={loading || !otp || !newPassword || mismatch}
                    className="flex-1 bg-[#0B7A58] hover:bg-[#054A37] text-white text-base font-bold h-11 rounded-[10px] transition-colors disabled:opacity-50 flex items-center justify-center gap-2"
                  >
                    {loading ? <><div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" /> Resetting...</> : 'Reset Password'}
                  </button>
                </div>
              </form>
            </>
          )}

          <div className="mt-5 text-center">
            <BackButton to="sign in" href="/login" />
          </div>
        </div>
      </div>
    </div>
  );
}
