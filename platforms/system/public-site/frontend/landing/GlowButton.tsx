import type { ReactNode } from 'react';
import { ArrowRight } from 'lucide-react';
import s from './landing.module.css';

/** The one loud call to action: dark, with a light spark crossing it. */
export function GlowButton({ href, className = '', children }: { href: string; className?: string; children: ReactNode }) {
  return (
    <a href={href} className={`${s.glowBtn} ${className}`}>
      {children} <ArrowRight size={16} aria-hidden />
    </a>
  );
}
