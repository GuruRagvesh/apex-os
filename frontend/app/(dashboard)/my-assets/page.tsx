'use client';

// Self-service -> My assets (PR 1 placeholder). Shown only when the
// `selfService.myAssets` switch is on; the page itself arrives in PR 7.
import styles from '@/components/hr-management/hr-management.module.css';
import { HrNotAvailable } from '@/components/hr-management/hr-shell';
import { useHrAccess } from '@/components/hr-management/use-hr-access';

export default function MyAssetsPage() {
  const access = useHrAccess();
  const on = access.data?.selfService?.myAssets === true;

  return (
    <div className={styles.root} data-hr="my-assets">
      <header className={styles.header}>
        <nav aria-label="Breadcrumb" className={styles.breadcrumb}>
          <span>Self-service</span>
          <span aria-hidden="true">/</span>
          <span aria-current="page">My assets</span>
        </nav>
        <h1 className={styles.title}>My assets</h1>
      </header>
      {access.isLoading ? null : on ? (
        <section className={styles.card} aria-labelledby="my-assets-coming">
          <h2 id="my-assets-coming" className={styles.cardTitle}>Coming soon</h2>
          <p className={styles.muted}>This page will let you:</p>
          <ul className={styles.list}>
            <li>Raise a request for a new item, a replacement, a repair or a return</li>
            <li>See what you have</li>
            <li>Follow your requests</li>
          </ul>
        </section>
      ) : (
        <HrNotAvailable />
      )}
    </div>
  );
}
