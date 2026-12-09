'use client';
// Clearance items the signed-in person owns across open exits (board 10: short hero + one white box).
import { redirect } from 'next/navigation';
import { MyClearanceItems } from '@/components/transitions/ExitPanel';
import { SHOW_TRANSFERS_AND_EXIT } from '@/components/transitions/feature';

export default function MyClearancePage() {
  // Transfers & exit is hidden for now (see components/transitions/feature.ts).
  if (!SHOW_TRANSFERS_AND_EXIT) redirect('/users');
  return (
    <div className="mx-auto w-full max-w-5xl space-y-4">
      <section className="apex-page-hero rounded-[20px] p-4 shadow-[0_1px_2px_rgba(0,11,43,.04),0_8px_24px_rgba(0,11,43,.05)] sm:p-6"
        style={{ background: 'linear-gradient(100deg, #142A73 0%, #2A4DB0 38%, #2E7FC4 70%, #A9E5E3 100%)' }}>
        <h1 className="m-0 text-[28px] font-bold leading-9 text-white max-sm:text-[24px]">Exit clearance</h1>
        <p className="mt-1 text-[14px] text-[#DCE7F7]">Handover, assets, documents and access items assigned to you for colleagues who are leaving.</p>
      </section>
      <section className="rounded-[20px] border border-[var(--border-primary)] bg-[var(--surface-card)] p-4 text-[var(--text-primary)] sm:p-6">
        <MyClearanceItems />
      </section>
    </div>
  );
}
