"use client";

import Link from "next/link";
import { CalendarClock, EllipsisVertical, EyeOff, Heart, Pencil, Pin, PinOff, Share2, Trash2 } from "lucide-react";
import { isLeadReportSlug } from "../../lib/lead-reports";
import { kindLabel, type DirectoryCard } from "../../lib/report-directory";
import ActionMenu, { type MenuAction } from "./ActionMenu";
import styles from "../../styles/report-directory.module.css";

export type CardAction = "pin" | "schedule" | "edit" | "like" | "dashboard" | "hide" | "delete" | "share";

/** The lead report a card opens, when it is one that can be shared by link (22 Dec 2026); otherwise null. */
export const shareableSlug = (card: Pick<DirectoryCard, "href">) => { const last = card.href.split("/").pop() ?? ""; return card.href.includes("/analytics/reports/") && isLeadReportSlug(last) ? last : null; };

interface Props {
  card: DirectoryCard;
  busy?: boolean;
  /** Offers Share report (people who may export). */
  canShare?: boolean;
  onAction: (action: CardAction, card: DirectoryCard) => void;
}

/**
 * One report or analytics page: its name (the link), a short description, a heart and a pin that show and change the person's own
 * state (aria-pressed and a filled icon, never colour alone), and a ⋮ menu: Pin / Unpin, Schedule, Edit, Like / Unlike, Hide,
 * Delete.
 */
export default function DirectoryCardView({ card, busy = false, canShare = false, onAction }: Props) {
  const actions: MenuAction[] = [
    { key: "pin", label: card.pinned ? "Unpin" : "Pin", icon: card.pinned ? PinOff : Pin, onSelect: () => onAction("pin", card) },
    ...(canShare && shareableSlug(card) ? [{ key: "share", label: "Share report", icon: Share2, onSelect: () => onAction("share", card) }] : []),
    { key: "schedule", label: "Schedule", icon: CalendarClock, onSelect: () => onAction("schedule", card) },
    { key: "edit", label: "Edit", icon: Pencil, onSelect: () => onAction("edit", card) },
    { key: "like", label: card.liked ? "Unlike" : "Like", icon: Heart, onSelect: () => onAction("like", card) },
    { key: "hide", label: "Hide", icon: EyeOff, onSelect: () => onAction("hide", card) },
    { key: "delete", label: "Delete", icon: Trash2, onSelect: () => onAction("delete", card) },
  ];
  const titleId = `directory-card-${card.id.replace(/[^a-z0-9-]/gi, "-")}`;

  return (
    <article className={styles.card} aria-labelledby={titleId} data-testid="directory-card" data-id={card.id}>
      <div className={styles.cardHead}>
        <h3 className={styles.cardTitle} id={titleId}>
          <Link href={card.href} className={styles.cardLink}>{card.title}</Link>
        </h3>
        <div className={styles.cardControls}>
          <button
            type="button"
            className={`${styles.iconButton} ${card.liked ? styles.iconOn : ""}`}
            aria-label={`Like ${card.title}`}
            aria-pressed={card.liked}
            title={card.liked ? "Liked" : "Like"}
            disabled={busy}
            onClick={() => onAction("like", card)}
          >
            <Heart size={18} strokeWidth={2} fill={card.liked ? "currentColor" : "none"} aria-hidden="true" />
          </button>
          <button
            type="button"
            className={`${styles.iconButton} ${card.pinned ? styles.iconOn : ""}`}
            aria-label={`Pin ${card.title}`}
            aria-pressed={card.pinned}
            title={card.pinned ? "Pinned" : "Pin"}
            disabled={busy}
            onClick={() => onAction("pin", card)}
          >
            <Pin size={18} strokeWidth={2} fill={card.pinned ? "currentColor" : "none"} aria-hidden="true" />
          </button>
          <ActionMenu
            label={`More actions for ${card.title}`}
            trigger={<EllipsisVertical size={18} strokeWidth={2} aria-hidden="true" />}
            triggerClassName={styles.iconButton}
            actions={actions}
          />
        </div>
      </div>
      <p className={styles.cardSummary}>{card.summary}</p>
      <div className={styles.cardMeta}>
        <span className={styles.kind}>{kindLabel(card)}</span>
        {card.statusNote ? <span className={styles.note}>{card.statusNote}</span> : null}
      </div>
    </article>
  );
}
