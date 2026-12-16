import type { ReactNode } from 'react';
import { C } from '../theme';

// A light, app-like window so each demo reads as "this is the product".
export function AppFrame({ title, children, right }: { title: string; children: ReactNode; right?: ReactNode }) {
  return (
    <div className={`overflow-hidden rounded-xl`} style={{ backgroundColor: C.surface, border: `1px solid ${C.line}`, boxShadow: C.cardShadow }}>
      <div className="flex items-center justify-between gap-3 px-6 py-3" style={{ backgroundColor: C.wash, borderBottom: `1px solid ${C.line}` }}>
        <div className="flex items-center gap-2">
          <span className="flex gap-2" aria-hidden>
            <i className="block h-2.5 w-2.5 rounded-full" style={{ backgroundColor: C.line }} />
            <i className="block h-2.5 w-2.5 rounded-full" style={{ backgroundColor: C.line }} />
            <i className="block h-2.5 w-2.5 rounded-full" style={{ backgroundColor: C.line }} />
          </span>
          <span className="text-xs font-semibold" style={{ color: C.ink }}>{title}</span>
        </div>
        {right ?? <span className="rounded-sm px-2 py-1 text-[10px] font-semibold uppercase tracking-wider" style={{ backgroundColor: C.brandSoft, color: C.brand }}>Sample data</span>}
      </div>
      <div className="p-4 sm:p-6">{children}</div>
    </div>
  );
}
