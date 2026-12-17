'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Menu, X } from 'lucide-react';
import { NAV_LINKS } from './content';
import s from './landing.module.css';
import { C, WRAP, brandA, tint } from './theme';

export function ApexMark({ size = 32 }: { size?: number }) {
  return (
    <span
      aria-hidden
      className={`inline-flex items-center justify-center rounded-lg font-black text-white ${s.mark}`}
      style={{
        width: size,
        height: size,
        fontSize: size * 0.45,
        background: `linear-gradient(135deg, ${C.mark} 0%, ${C.brand} 75%)`,
        boxShadow: `0 0 0 1px rgba(255,255,255,0.12) inset, 0 6px 18px ${brandA(0.35)}`,
      }}
    >
      A
    </span>
  );
}

export function SiteNav() {
  const [open, setOpen] = useState(false);
  return (
    <header
      className={`sticky top-0 z-50 ${s.glassBar}`}
    >
      <div className={`${WRAP} flex h-16 items-center gap-4`}>
        <a href="#intro" className="flex flex-shrink-0 items-center gap-2" aria-label="Apex OS home">
          <ApexMark size={36} />
          <span className="leading-none">
            <span className="block text-lg font-black leading-none tracking-tight" style={{ color: C.brand }}>APEX OS</span>
            <span className="mt-1 block text-[10px] font-medium uppercase tracking-[0.14em]" style={{ color: C.inkSoft }}>by TechnoEdge</span>
          </span>
        </a>

        <nav aria-label="Main" className="ml-4 hidden items-center gap-4 lg:flex xl:ml-8 xl:gap-8" style={{ color: tint(C.inkSoft, 85) }}>
          {NAV_LINKS.map((l) => (
            <a key={l.label} href={l.href} className="text-[15px] font-normal transition-colors hover:text-[color:var(--apx-brand)] xl:text-base">
              {l.label}
            </a>
          ))}
        </nav>

        <div className="ml-auto flex flex-shrink-0 items-center gap-3">
          <Link href="/login" className={`hidden px-4 py-2 text-sm font-semibold sm:inline-flex ${s.btnGlass}`}>
            Login
          </Link>
          <Link
            href="/dashboard"
            className={`inline-flex items-center px-4 py-2 text-sm font-semibold ${s.btnPrimary}`}
          >
            Open App
          </Link>
          <button
            type="button"
            className={`inline-flex h-10 w-10 items-center justify-center lg:hidden ${s.btnGlass}`}
            aria-label={open ? 'Close menu' : 'Open menu'}
            aria-expanded={open}
            aria-controls="site-menu"
            onClick={() => setOpen((v) => !v)}
          >
            {open ? <X size={18} /> : <Menu size={18} />}
          </button>
        </div>
      </div>

      {open && (
        <nav id="site-menu" aria-label="Mobile" className="border-t px-4 pb-4 pt-2 sm:px-6 lg:hidden" style={{ borderColor: C.line, backgroundColor: C.paper }}>
          <ul className="grid grid-cols-2 gap-1">
            {NAV_LINKS.map((l) => (
              <li key={l.label}>
                <a href={l.href} onClick={() => setOpen(false)} className="block rounded-lg px-3 py-3 text-sm font-medium text-[color:var(--apx-ink)]">
                  {l.label}
                </a>
              </li>
            ))}
            <li>
              <Link href="/login" className="block rounded-lg px-3 py-3 text-sm font-medium text-[color:var(--apx-ink)]">
                Login
              </Link>
            </li>
          </ul>
        </nav>
      )}
    </header>
  );
}
