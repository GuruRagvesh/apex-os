'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import {
  NewAssetFormsBuilder,
  clearNewAssetFormsHandoff,
  readNewAssetFormsHandoff,
  type NewAssetFormsHandoff,
} from '@/app/(dashboard)/(operations)/assets/new-asset-forms';

/** New asset forms as a page of its own (owner, 19 Dec 2026): not a pop-up. */
const DEFAULT_BACK = { href: '/analytics/hr/assets#requests', label: 'Assets' };

export default function NewAssetFormsPage() {
  const router = useRouter();
  const qc = useQueryClient();
  // What the button that opened this page handed over (a person, a list of people), read after load.
  const [handoff, setHandoff] = useState<NewAssetFormsHandoff | null>(null);
  useEffect(() => { setHandoff(readNewAssetFormsHandoff()); }, []);
  if (!handoff) return null;
  const back = handoff.back ?? DEFAULT_BACK;

  return (
    <NewAssetFormsBuilder
      back={back}
      preset={handoff.preset}
      prefill={handoff.prefill}
      onSent={async () => {
        clearNewAssetFormsHandoff();
        await qc.invalidateQueries();
        router.push(back.href);
      }}
    />
  );
}
