'use client';

// PR 1 placeholder for one HR Management tab. It proves the server applies the
// switches and the scope (GET /hr-analytics/tabs/:tab) and shows no numbers
// beyond the count of people in scope.
import { useQuery } from '@tanstack/react-query';
import styles from './hr-management.module.css';
import { hrApi, hrKeys, type HrTab } from './hr-api';

const TITLES: Record<HrTab, { title: string; coming: string }> = {
  people: { title: 'People', coming: 'Headcount, joiners and leavers, team make-up and the people list.' },
  attendance: { title: 'Attendance', coming: 'Attendance analytics, daily register, requests and the monthly register.' },
  assets: { title: 'Assets', coming: 'Asset analytics, the asset register, requests and movements.' },
};

export function HrTabPlaceholder({ tab }: { tab: HrTab }) {
  const info = useQuery({ queryKey: hrKeys.tab(tab), queryFn: () => hrApi.getTab(tab), retry: false, meta: { persist: false } });
  const { title, coming } = TITLES[tab];
  const scope = info.data ? (info.data.scope === 'COMPANY' ? 'Whole company' : 'Your team') : null;

  return (
    <section className={styles.card} aria-labelledby={`hr-${tab}-title`}>
      <h2 id={`hr-${tab}-title`} className={styles.cardTitle}>{title}</h2>
      <p className={styles.muted}>Coming in the next release: {coming}</p>
      {info.isLoading && <p className={styles.muted}>Checking your access…</p>}
      {info.isError && <p className={styles.muted}>Could not load this tab. Try again later.</p>}
      {info.data && (
        <p style={{ marginTop: 12, display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          <span className={styles.pill}>View: {scope}</span>
          <span className={styles.pill}>People in view: {info.data.peopleInScope}</span>
        </p>
      )}
    </section>
  );
}
