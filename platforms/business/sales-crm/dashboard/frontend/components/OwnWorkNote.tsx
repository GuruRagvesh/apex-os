import styles from "../styles/sales-analytics.module.css";

/**
 * Said on a report when the only person in view is the viewer (nobody is under them in the Sales CRM): the figures are their own, not
 * the company's (owner, 23 Dec 2026). `people` are the ones the server allows; nothing is said until they are known.
 */
export default function OwnWorkNote({ people, userId }: { people: ReadonlyArray<{ id: string }> | undefined; userId: string }) {
  if (!people || people.some((person) => person.id !== userId)) return null;
  return <p className={styles.blocksFor} role="note">This report shows only your own leads and work.</p>;
}
