import type { ReactNode } from "react";
import styles from "../styles/crm-hero.module.css";

interface CrmHeroProps {
  /** Accessible name of the banner. */
  label: string;
  /** The page's name. Leave out on pages that show none (Leads, Requirements). */
  title?: ReactNode;
  subtitle?: ReactNode;
  /** Buttons at the right of the title: the primary one is white, the others are see-through. */
  actions?: ReactNode;
  /** Figure cards (white). Always above the filters. */
  cards?: ReactNode;
  /** The page's filters: see-through fields and buttons in a soft panel. */
  filters?: ReactNode;
  className?: string;
}

/**
 * The banner at the top of every CRM page (owner, 17 Dec 2026): the Dashboard's hero background with the title and buttons,
 * then the cards, then the filters. Colours come from the --nb-hero-* tokens, so it follows blue and green by itself.
 */
export default function CrmHero({ label, title, subtitle, actions, cards, filters, className = "" }: CrmHeroProps) {
  return (
    <section className={`${styles.hero} ${className}`} aria-label={label}>
      {(title || actions) && (
        <div className={styles.top}>
          <div className={styles.heading}>
            {title && <h1 className={styles.title}>{title}</h1>}
            {subtitle && <p className={styles.subtitle}>{subtitle}</p>}
          </div>
          {actions && <div className={styles.actions}>{actions}</div>}
        </div>
      )}
      {cards}
      {filters && <div className={styles.filters}>{filters}</div>}
    </section>
  );
}
