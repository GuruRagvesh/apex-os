'use client';

import Link from 'next/link';
import { useState, type FormEvent, type ReactNode } from 'react';
import { ArrowRight, Building2, ChevronDown, Mail, Send, User, Users, type LucideIcon } from 'lucide-react';
import s from './landing.module.css';
import { CONTACT, CONTACT_EMAIL } from './content';
import { GLASS_FIELD, PhoneField } from './PhoneField';
import { C } from './theme';

// No backend yet: the form composes an email to TechnoEdge in the visitor's
// mail app, so nothing is stored or sent without them seeing it.

const SIZES = ['1–19', '20–50', '51–100', '100+'];

function Field({ label, optional, className = '', icon: Icon, children }: { label: string; optional?: boolean; className?: string; icon?: LucideIcon; children: ReactNode }) {
  return (
    <label className={`block ${className}`}>
      <span className="mb-1.5 block text-sm font-semibold" style={{ color: C.ink }}>
        {label} {optional ? <span className="font-normal">(optional)</span> : <span aria-hidden style={{ color: C.red }}>*</span>}
      </span>
      <span className="relative block">
        {Icon && <Icon size={17} aria-hidden className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2" style={{ color: C.inkSoft }} />}
        {children}
      </span>
    </label>
  );
}

export function Contact() {
  const [sent, setSent] = useState(false);
  const [agreed, setAgreed] = useState(false);

  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const get = (k: string) => String(f.get(k) ?? '').trim();
    const subject = `Apex OS walkthrough request · ${get('company')}`;
    const body = [
      `Name: ${get('name')} ${get('lastName')}`,
      `Company: ${get('company')}`,
      `Email: ${get('email')}`,
      `Phone: ${get('dial')} ${get('phone')}`,
      ...(get('size') ? [`Team size: ${get('size')}`] : []),
      '',
      get('message'),
    ].join('\n');
    window.location.href = `mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
    setSent(true);
  };

  const input = 'w-full rounded-full py-3 pl-11 pr-4 text-sm text-[color:var(--apx-ink)] outline-none transition-colors focus:ring-2 focus:ring-[color:var(--apx-brand)]';
  const inputStyle = { backgroundColor: GLASS_FIELD, border: `1px solid ${C.white}` };

  return (
    <form onSubmit={onSubmit} className={`mx-auto max-w-[710px] rounded-3xl p-5 sm:p-8 ${s.glassCard}`} aria-label="Request a walkthrough">
      <h2 className="text-center text-3xl font-black leading-tight tracking-tight text-balance sm:text-5xl" style={{ color: C.ink }}>{CONTACT.title}</h2>
      <div className="mt-5 grid gap-x-4 gap-y-4 sm:grid-cols-2">
        <Field label="First Name" icon={User}>
          <input name="name" required pattern=".*\S.*" placeholder="Enter your first name" autoComplete="given-name" className={input} style={inputStyle} />
        </Field>
        <Field label="Last Name" icon={User}>
          <input name="lastName" required pattern=".*\S.*" placeholder="Enter your last name" autoComplete="family-name" className={input} style={inputStyle} />
        </Field>
        <Field label="Work email" icon={Mail}>
          <input name="email" type="email" required placeholder="Enter your work email" autoComplete="email" className={input} style={inputStyle} />
        </Field>
        <PhoneField />
        <Field label="Company" icon={Building2}>
          <input name="company" required pattern=".*\S.*" placeholder="Enter your company name" autoComplete="organization" className={input} style={inputStyle} />
        </Field>
        <Field label="Team size" optional icon={Users}>
          <select name="size" defaultValue="" className={`${input} appearance-none`} style={inputStyle}>
            <option value="">Select…</option>
            {SIZES.map((sz) => <option key={sz} value={sz}>{sz} people</option>)}
          </select>
          <ChevronDown size={16} aria-hidden className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2" style={{ color: C.inkSoft }} />
        </Field>
        <Field label="What slows your team down today?" optional className="sm:col-span-2">
          <textarea name="message" rows={1} placeholder="Enter your note here" className={`${input.replace('rounded-full', 'rounded-xl').replace('pl-11', 'pl-4')} block max-h-40 [field-sizing:content]`} style={inputStyle} />
        </Field>
      </div>
      <label className="mt-4 flex items-start gap-3 text-xs leading-relaxed" style={{ color: C.ink }}>
        <input name="agree" type="checkbox" required autoComplete="off" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} className="mt-0.5 h-4 w-4 shrink-0 accent-[color:var(--apx-brand)]" />
        <span>
          By submitting, I agree to Apex OS&rsquo;s <Link href="/privacy" target="_blank" className="font-semibold underline">Privacy Policy</Link> and consent to be contacted about my inquiry via email, phone, or SMS. I can opt out anytime.
        </span>
      </label>
      <button type="submit" disabled={!agreed} className={`mt-4 inline-flex w-full items-center justify-center gap-2 px-6 py-3 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-50 ${s.btnPrimary}`}>
        <Send size={16} aria-hidden /> {CONTACT.submit}
      </button>
      <p className="text-center text-xs" style={{ color: C.ink }} aria-live="polite">
        {sent && <span className="mt-3 block">Your mail app should open with the request ready to send.</span>}
      </p>
      <div className="mt-4 flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-sm font-semibold" style={{ color: C.ink }}>
        <a href={`mailto:${CONTACT_EMAIL}`} className="inline-flex items-center gap-2 underline-offset-4 hover:underline">
          <Mail size={16} aria-hidden /> {CONTACT_EMAIL}
        </a>
        <Link href="/dashboard" className="inline-flex items-center gap-2 underline-offset-4 hover:underline">
          Already a customer? Open App <ArrowRight size={15} aria-hidden />
        </Link>
      </div>
    </form>
  );
}
