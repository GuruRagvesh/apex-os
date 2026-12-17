'use client';

// "New Activity" from the Apex top bar's quick add panel (owner, 17 Dec 2026). It is the same shared Quick Add pop-up,
// opened on the activity choice. The panel is available on every Apex page, where the CRM's own colours are not loaded,
// so this wrapper brings the CRM theme tokens with it. `display: contents` adds no box to the page.

import { createPortal } from 'react-dom';
import QuickAdd from '@apex/sales-crm-shared/components/QuickAdd';
import { ThemeProvider, useTheme } from '../lib/theme';
import tokens from '../styles/tokens.module.css';

function Themed({ userId, onClose }: { userId: string; onClose: () => void }) {
  const { theme } = useTheme();
  return createPortal(
    <div className={tokens.salesCrmRoot} data-salescrm-theme={theme} style={{ display: 'contents' }}>
      <QuickAdd userId={userId} onClose={onClose} only="activity" />
    </div>,
    document.body,
  );
}

export default function QuickActivityDialog(props: { userId: string; onClose: () => void }) {
  return <ThemeProvider lightOnly><Themed {...props} /></ThemeProvider>;
}
