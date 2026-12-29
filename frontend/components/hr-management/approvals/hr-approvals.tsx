'use client';

// APEX WORKFORCE › HR approvals (owner, 14 Dec 2026): every request HR and admins
// decide, in one place. Attendance requests (from the Attendance page), asset
// requests (from the Assets page) and employee changes (the approvals screen).
// Each list keeps its own reads, decisions and server rules; only where it is
// shown changed. A list shows only when the person may open it.
import { useEffect, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { ApprovalsScreen } from '@apex/core-users-change-requests';
import { HrShellView } from '../hr-shell';
import { useHrAccess } from '../use-hr-access';
import { httpStatus } from '../http-error';
import { TipProvider } from '../people/people-ui';
import { AttendanceRequestsView } from '../attendance/attendance-requests-view';
import { cx } from '../attendance/attendance-ui';
import { EMPTY_FILTERS, assetsApi, assetsKeys } from '../assets/assets-api';
import { AssetsRequests } from '../assets/assets-requests';
import { AS_ROOT, cx as acx } from '../assets/assets-ui';
import { APPROVALS_VIEWS, type ApprovalsView } from './hr-approvals-href';

const CARDS: Array<{ key: ApprovalsView; title: string; text: string; icon: React.ReactNode }> = [
  { key: 'attendance', title: 'Attendance requests', text: 'Leave and corrections', icon: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M3 10h18M8 3v4M16 3v4" /></svg> },
  { key: 'assets', title: 'Asset requests', text: 'New, swap, repair and return', icon: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><rect x="3" y="4" width="18" height="12" rx="2" /><path d="M8 20h8M12 16v4" /></svg> },
  { key: 'changes', title: 'Employee changes', text: 'Role, department and team lead', icon: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><circle cx="9" cy="8" r="4" /><path d="M2 21a7 7 0 0 1 14 0M17 11l2 2 4-4" /></svg> },
];

function AssetRequestsList() {
  const client = useQueryClient();
  const [toast, setToast] = useState('');
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(''), 4000);
    return () => clearTimeout(t);
  }, [toast]);
  const q = useQuery({ queryKey: assetsKeys.requests(EMPTY_FILTERS), queryFn: () => assetsApi.requests(EMPTY_FILTERS), retry: false, staleTime: 60_000, placeholderData: keepPreviousData, meta: { persist: false } });
  const done = async (msg: string) => {
    setToast(msg);
    await client.invalidateQueries({ queryKey: assetsKeys.all });
  };
  return (
    <div className={AS_ROOT}>
      {q.data ? <AssetsRequests data={q.data} onDone={done} part="requests" /> : (
        <section className={acx('card', 'mt')}>
          <p className={acx('sub')}>{!q.isError ? 'Loading asset requests…' : httpStatus(q.error) === 403 ? 'You do not have access to asset requests.' : 'Could not load asset requests. Try again later.'}</p>
        </section>
      )}
      {toast && <div className={acx('toast', 'on')} role="status">{toast}</div>}
    </div>
  );
}

export function HrApprovals() {
  const router = useRouter();
  const pathname = usePathname() ?? '/hrms';
  const params = useSearchParams();
  const access = useHrAccess().data;
  const shown = CARDS.filter((c) =>
    c.key === 'changes' ||
    (c.key === 'attendance' && access?.tabs.attendance === true && access.scope === 'COMPANY') ||
    (c.key === 'assets' && access?.tabs.assets === true),
  );
  const asked = params?.get('view') as ApprovalsView | null;
  const view: ApprovalsView = asked && APPROVALS_VIEWS.includes(asked) && shown.some((c) => c.key === asked) ? asked : shown[0].key;
  const show = (v: ApprovalsView) => {
    const next = new URLSearchParams(params?.toString() ?? '');
    next.set('view', v);
    next.delete('kind');
    next.delete('request');
    router.replace(`${pathname}?${next.toString()}`, { scroll: false });
  };

  return (
    <HrShellView tabs={[]} current={null} title="HR approvals">
      <TipProvider>
        {shown.length > 1 && (
          <nav className={cx('vsw')} aria-label="Approval lists">
            {shown.map((c) => (
              <button key={c.key} type="button" data-v={c.key} className={cx(view === c.key && 'on')} aria-pressed={view === c.key} onClick={() => show(c.key)}>
                <i>{c.icon}</i>
                <span><b>{c.title}</b><small>{c.text}</small></span>
              </button>
            ))}
          </nav>
        )}
        {view === 'attendance' && <AttendanceRequestsView corrections={params?.get('kind') === 'cor'} focusId={params?.get('request') ?? undefined} />}
        {view === 'assets' && <AssetRequestsList />}
        {view === 'changes' && <div style={{ marginTop: 16 }}><ApprovalsScreen /></div>}
      </TipProvider>
    </HrShellView>
  );
}
