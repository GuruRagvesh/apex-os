'use client';

// New Lead and New Activity in the top bar's quick add panel (owner, 17 Dec 2026). Offered only to people the server says
// may open the Sales CRM, and each one only with its own action; the server checks every save again.

import { useState } from 'react';
import dynamic from 'next/dynamic';
import { useRouter } from 'next/navigation';
import { PhoneCall, UserPlus } from 'lucide-react';
import { showsSalesCrmWorkspace, useSalesCrmAccess } from '@apex/sales-crm-shared/api';

const QuickActivityDialog = dynamic(() => import('@apex/sales-crm-shell/components/QuickActivityDialog'), { ssr: false });

export function useCrmQuickAdd(userId: string | undefined) {
  const router = useRouter();
  const access = useSalesCrmAccess();
  // The pop-up belongs to the person who opened it.
  const [activityFor, setActivityFor] = useState<string | null>(null);

  const allowed = showsSalesCrmWorkspace(access, userId);
  const can = (action: string) => allowed && access.entitlement?.actions.includes(action) === true;
  const canLead = can('leads.create');
  const canActivity = can('leads.activity.create') && can('leads.view');

  const actions = [
    ...(canLead ? [{ id: 'lead', label: 'New Lead', icon: <UserPlus size={16} />, onSelect: () => router.push('/sales-crm/leads?action=add') }] : []),
    ...(canActivity ? [{ id: 'activity', label: 'New Activity', icon: <PhoneCall size={16} />, onSelect: () => setActivityFor(userId ?? null) }] : []),
  ];
  const dialog = userId && activityFor === userId && canActivity
    ? <QuickActivityDialog userId={userId} onClose={() => setActivityFor(null)} />
    : null;

  return { actions, dialog };
}
