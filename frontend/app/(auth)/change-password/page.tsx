'use client';

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { takeReturnPath } from '@/lib/return-path';
import { useAuthStore } from '@apex/core-identity';
import { authApi } from '@apex/core-identity/api';
import toast from 'react-hot-toast';
import { ShieldAlert, Eye, EyeOff, Lock } from 'lucide-react';

export default function ChangePasswordPage() {
  const router = useRouter();
  const { user, setAuth, token } = useAuthStore();

  const [currentPassword, setCurrentPassword]   = useState('');
  const [newPassword, setNewPassword]           = useState('');
  const [confirmPassword, setConfirmPassword]   = useState('');
  const [loading, setLoading]                   = useState(false);
  const [showCurrent, setShowCurrent]           = useState(false);
  const [showNew, setShowNew]                   = useState(false);
  const [showConfirm, setShowConfirm]           = useState(false);

  // Block accidental navigation away
  useEffect(() => {
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, []);

  const newTooShort = newPassword.length > 0 && newPassword.length < 8;
  const mismatch    = confirmPassword.length > 0 && newPassword !== confirmPassword;
  const canSubmit   = currentPassword && newPassword.length >= 8 && newPassword === confirmPassword;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;

    setLoading(true);
    try {
      await authApi.changePassword(currentPassword, newPassword);

      // Refresh user in store so mustChangePassword is cleared
      if (user && token) {
        setAuth({ ...user, mustChangePassword: false } as any, token);
      }

      toast.success('Password updated successfully — welcome to Apex OS!');
      // Straight on to the page they were opening, else the dashboard.
      router.push(takeReturnPath() ?? '/dashboard');
    } catch (err: any) {
      toast.error(err?.message || 'Failed to change password');
    } finally {
      setLoading(false);
    }
  };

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
          <p className="text-white/70 mt-1 text-sm">TechnoEdge</p>
        </div>

        {/* Warning banner */}
        <div className="flex items-start gap-3 bg-white/[0.08] border border-white/[0.16] rounded-[14px] p-4 mb-4">
          <ShieldAlert size={20} className="text-[#FCD34D] flex-shrink-0 mt-0.5" />
          <p className="text-white text-sm leading-relaxed">
            You must change your default password before continuing. This keeps your account secure.
          </p>
        </div>

        {/* Card */}
        <div className="bg-white rounded-[14px] shadow-2xl p-6 sm:p-8">
          <div className="flex items-center gap-2 mb-6">
            <Lock size={18} className="text-[#0B7A58]" />
            <h2 className="text-xl font-bold text-[#0C0F0E]">Set a new password</h2>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            {/* Current password */}
            <div>
              <label className="block text-sm font-semibold text-[#0C0F0E] mb-1.5">Current password</label>
              <div className="relative">
                <input
                  type={showCurrent ? 'text' : 'password'}
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  className="w-full px-3.5 h-11 pr-10 border border-[#D3E3DB] rounded-[10px] text-sm text-[#0C0F0E] placeholder:text-[#8A928E] bg-white focus:outline-none focus:ring-[3px] focus:ring-[#0B7A58]/20 focus:border-[#0B7A58]"
                  placeholder="Your current password"
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowCurrent(!showCurrent)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-[#565E5A] hover:text-[#0C0F0E]"
                >
                  {showCurrent ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
            </div>

            {/* New password */}
            <div>
              <label className="block text-sm font-semibold text-[#0C0F0E] mb-1.5">New password</label>
              <div className="relative">
                <input
                  type={showNew ? 'text' : 'password'}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className={`w-full px-3.5 h-11 pr-10 border rounded-[10px] text-sm text-[#0C0F0E] placeholder:text-[#8A928E] bg-white focus:outline-none focus:ring-[3px] ${
                    newTooShort
                      ? 'border-[#B91C1C] focus:ring-[#B91C1C]/10'
                      : 'border-[#D3E3DB] focus:ring-[#0B7A58]/20 focus:border-[#0B7A58]'
                  }`}
                  placeholder="At least 8 characters"
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowNew(!showNew)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-[#565E5A] hover:text-[#0C0F0E]"
                >
                  {showNew ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
              {newTooShort && (
                <p className="text-xs text-[#B91C1C] mt-1">Password must be at least 8 characters</p>
              )}
              {/* Strength bar */}
              {newPassword.length > 0 && (
                <div className="flex gap-1 mt-2">
                  {[...Array(4)].map((_, i) => {
                    const strength = Math.min(Math.floor(newPassword.length / 3), 4);
                    const colors = ['bg-red-400', 'bg-orange-400', 'bg-yellow-400', 'bg-emerald-400'];
                    return (
                      <div
                        key={i}
                        className={`h-1 flex-1 rounded-full transition-colors ${
                          i < strength ? colors[strength - 1] : 'bg-[#E4EAE6]'
                        }`}
                      />
                    );
                  })}
                </div>
              )}
            </div>

            {/* Confirm password */}
            <div>
              <label className="block text-sm font-semibold text-[#0C0F0E] mb-1.5">Confirm new password</label>
              <div className="relative">
                <input
                  type={showConfirm ? 'text' : 'password'}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className={`w-full px-3.5 h-11 pr-10 border rounded-[10px] text-sm text-[#0C0F0E] placeholder:text-[#8A928E] bg-white focus:outline-none focus:ring-[3px] ${
                    mismatch
                      ? 'border-[#B91C1C] focus:ring-[#B91C1C]/10'
                      : 'border-[#D3E3DB] focus:ring-[#0B7A58]/20 focus:border-[#0B7A58]'
                  }`}
                  placeholder="Repeat new password"
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowConfirm(!showConfirm)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-[#565E5A] hover:text-[#0C0F0E]"
                >
                  {showConfirm ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
              {mismatch && (
                <p className="text-xs text-[#B91C1C] mt-1">Passwords do not match</p>
              )}
            </div>

            <button
              type="submit"
              disabled={!canSubmit || loading}
              className="w-full bg-[#0B7A58] hover:bg-[#054A37] text-white text-base font-bold h-11 px-4 rounded-[10px] transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2 mt-2"
            >
              {loading ? (
                <>
                  <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                  Updating...
                </>
              ) : (
                'Update Password'
              )}
            </button>
          </form>
        </div>

        <p className="text-center text-white/60 text-xs mt-5">
          © 2026 TechnoEdge Learning Services. All rights reserved.
        </p>
      </div>
    </div>
  );
}
