'use client';

import type { ReactNode } from 'react';
import { SmokeTimer } from './SmokeTimer';
import { useWorkdayClock } from './useWorkdayClock';
import { WIDGET_APPEARANCES, useWidgetAppearance, useWidgetLayout } from './widget-preferences';
import { formatClock } from './workday-time';
import styles from './workday-widget.module.css';

/**
 * Settings, Display & theme: how the minimized workday timer looks. A choice
 * applies and saves at once. It is not part of the page's "Apply changes" draft
 * and never touches the app theme or the workday.
 */
export function WidgetAppearanceSetting({ userId, toggle }: {
  userId: string | undefined;
  toggle: (checked: boolean, onChange: (checked: boolean) => void) => ReactNode;
}) {
  const [appearance, choose] = useWidgetAppearance(userId);
  const [layout, setLayout] = useWidgetLayout(userId);
  const shown = layout.view !== 'closed';
  const { seconds } = useWorkdayClock(!!userId);
  const text = seconds > 0 ? formatClock(seconds) : '01:23:45';

  return (
    <div>
      <h3 id="widget-appearance-heading" className="text-sm font-semibold mb-1" style={{ color: 'var(--text-primary)' }}>Widget Appearance</h3>
      <p className="text-xs mb-4" style={{ color: 'var(--text-secondary)' }}>How your workday timer looks when the widget is minimized. Saved to your account as soon as you choose.</p>
      <div role="radiogroup" aria-labelledby="widget-appearance-heading" className={styles.choices}>
        {WIDGET_APPEARANCES.map(({ id, name }) => (
          <label key={id} className={styles.choice}>
            <input type="radio" name="widget-appearance" className="sr-only" value={id} checked={appearance === id} onChange={() => choose(id)} />
            <span className={styles.preview}><SmokeTimer text={text} appearance={id} /></span>
            <span className={styles.choiceName}>{name}{appearance === id && <span aria-hidden="true">✓ Selected</span>}</span>
          </label>
        ))}
      </div>
      <div className="mt-3 rounded-xl border p-4 flex items-center gap-4" style={{ backgroundColor: 'var(--surface-card)', borderColor: 'var(--border-primary)' }}>
        {/* The switch sits right in front of its label, outlined so it shows on dark cards too. */}
        <span className={styles.showSwitch}>{toggle(shown, (show) => setLayout({ view: show ? 'expanded' : 'closed' }))}</span>
        <div><p className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>Show workday widget <span className={styles.showState} data-on={shown}>{shown ? 'On' : 'Off'}</span></p>
          <p className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>The floating timer on Apex OS pages, on this computer.</p></div>
      </div>
    </div>
  );
}
