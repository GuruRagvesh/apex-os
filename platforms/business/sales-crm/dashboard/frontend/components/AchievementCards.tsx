"use client";

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { pageRect, pageViewport } from "@apex/shared-utilities";
import type { AchievementCard, AchievementKey, AchievementLeader, OverviewAchievements } from "@apex/sales-crm-shared";
import styles from "../styles/sales-analytics.module.css";

/** The eight achievement cards, in the approved order (2026-12-02). */
export const ACHIEVEMENT_ORDER: Array<{ key: AchievementKey; title: string }> = [
  { key: "leadGeneration", title: "Lead Generation Champion" },
  { key: "topCalling", title: "Top Calling Champion" },
  { key: "meetingMaker", title: "Meeting Maker" },
  { key: "meetingCompletion", title: "Meeting Completion Champion" },
  { key: "topRequirement", title: "Top Requirement Champion" },
  { key: "trainingCompletion", title: "Training Completion Leader" },
  { key: "leadClosure", title: "Lead Closure" },
  { key: "repeatBusiness", title: "Repeat Business Leader" },
];

/** Lead Closure is reported, not celebrated: no trophy, no celebration colour, no congratulatory words. */
const NEUTRAL: ReadonlySet<AchievementKey> = new Set(["leadClosure"]);

export type AchievementsState =
  | { kind: "ready"; data: OverviewAchievements | undefined }
  | { kind: "loading" }
  | { kind: "failed" }
  | { kind: "no-access" };

const count = (n: number, unit: "lead" | "call") => `${n.toLocaleString("en-IN")} ${unit}${n === 1 ? "" : "s"}`;
export const formatPercent = (percent: number | null) => (percent === null ? "—" : `${percent}%`);

/** The one-line summary under a leader's name: "10 leads · 25%". */
export function leaderLine(card: Pick<AchievementCard, "unit">, leader: AchievementLeader): string {
  return `${count(leader.count, card.unit)} · ${formatPercent(leader.percent)}`;
}

/** The sentence the details give for one leader. */
export function leaderSentence(card: AchievementCard, leader: AchievementLeader): string {
  const { numerator: x, denominator: y } = leader;
  switch (card.key) {
    case "leadGeneration": return `Created ${x} of ${y} leads within the selected scope and period.`;
    case "leadClosure": return `${x} of ${y} leads worked were moved to Closed. Closure does not imply won revenue.`;
    case "trainingCompletion": return `Moved ${x} of ${y} leads worked into Level 4(B).`;
    case "repeatBusiness": return `Moved ${x} of ${y} leads worked at Level 6 to Level 4(A).`;
    case "topCalling": return `${leader.count} completed calls.`;
    default: return `Moved ${x} of ${y} leads worked into ${card.transition?.replace(/^Any stage → /, "") ?? "the stage"}.`;
  }
}

function Trophy() {
  return (
    <svg className={styles.achIcon} viewBox="0 0 20 20" width="16" height="16" aria-hidden="true" focusable="false">
      <path fill="currentColor" d="M5 2h10v2h3v2.5A3.5 3.5 0 0 1 14.7 10 5 5 0 0 1 11 12.9V15h3v2H6v-2h3v-2.1A5 5 0 0 1 5.3 10 3.5 3.5 0 0 1 2 6.5V4h3V2Zm0 4H4v.5c0 .7.4 1.3 1 1.5V6Zm10 2c.6-.2 1-.8 1-1.5V6h-1v2Z" />
    </svg>
  );
}

function PersonDetail({ card, leader, testId }: { card: AchievementCard; leader: AchievementLeader; testId: string }) {
  return (
    <div className={styles.achPopLeader} data-testid={testId}>
      <p className={styles.achPopName}>{leader.personName}</p>
      <p>{leaderSentence(card, leader)}</p>
      {leader.calls ? (
        <dl className={styles.achPopList}>
          <dt>Total completed calls</dt><dd>{leader.calls.total}</dd>
          <dt>Completed scheduled calls</dt><dd>{leader.calls.scheduledCompleted}</dd>
          <dt>Scheduled calls due</dt><dd>{leader.calls.scheduledDue}</dd>
          <dt>Additional unscheduled calls</dt><dd>{leader.calls.unscheduled}</dd>
          <dt>Scheduled-call completion</dt><dd>{leader.denominator > 0 ? formatPercent(leader.percent) : "— (No eligible denominator)"}</dd>
        </dl>
      ) : (
        <dl className={styles.achPopList}>
          <dt>Count</dt><dd>{leader.count}</dd>
          <dt>Denominator ({card.denominatorLabel})</dt><dd>{leader.denominator > 0 ? leader.denominator : "No eligible denominator"}</dd>
          <dt>Percentage</dt><dd>{formatPercent(leader.percent)}</dd>
        </dl>
      )}
    </div>
  );
}

function Details({ card, id }: { card: AchievementCard; id: string }) {
  const laggards = card.status === "ok" ? card.laggards ?? [] : [];
  if (card.status === "unavailable") {
    return (
      <>
        <p className={styles.achPopTitle}>{card.title}</p>
        <p>Unavailable. {card.reason ?? "The records behind this card could not be read."}</p>
        <p>{card.definition}</p>
      </>
    );
  }
  return (
    <>
      <p className={styles.achPopTitle}>{card.title}</p>
      <p>{card.definition}</p>
      {card.status === "none" ? (
        <p>No achievement in this period.{card.key === "leadClosure" ? " Closure does not imply won revenue." : ""}</p>
      ) : laggards.length > 0 ? (
        // Champion and lagging side by side, so the details stay short enough to open above the card.
        <div className={styles.achPopCompare}>
          <div>
            <p className={styles.achPopSection}>{card.leaders.length === 1 ? "Top" : `Top (${card.leaders.length} tied)`}</p>
            {card.leaders.map((leader) => <PersonDetail key={leader.personId} card={card} leader={leader} testId={`${id}-leader-detail`} />)}
          </div>
          <div>
            <p className={styles.achPopSection}>Vs lagging ({laggards.length === 1 ? "lowest count, at least one" : `${laggards.length} people tied on the lowest count`})</p>
            {laggards.map((leader) => <PersonDetail key={leader.personId} card={card} leader={leader} testId={`${id}-laggard-detail`} />)}
          </div>
        </div>
      ) : (
        card.leaders.map((leader) => <PersonDetail key={leader.personId} card={card} leader={leader} testId={`${id}-leader-detail`} />)
      )}
      <p><strong>Formula:</strong> {card.formula}</p>
      {card.transition && <p><strong>Stage transition:</strong> {card.transition}</p>}
      {card.notes.map((note) => <p key={note} className={styles.achPopNote}>{note}</p>)}
    </>
  );
}

/**
 * One card: title, leader name(s) and "count · percentage"; on the five versus cards, the lagging person beside them (the first name A–Z,
 * "+N" when tied; every name is in the details). The details open on hover, on keyboard focus and on tap (a tap pins
 * them open until a second tap, Escape or a tap elsewhere), and sit below or above the card, aligned to stay on screen.
 */
function Achievement({ card }: { card: AchievementCard }) {
  const baseId = useId().replace(/:/g, "");
  const popId = `ach-${card.key}-${baseId}`;
  const wrap = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [pinned, setPinned] = useState(false);
  const [place, setPlace] = useState<{ x: "start" | "end"; y: "below" | "above"; maxHeight?: number }>({ x: "start", y: "above" });

  const pop = useRef<HTMLDivElement>(null);
  const show = useCallback(() => setOpen(true), []);
  const hide = useCallback(() => { setOpen(false); setPinned(false); }, []);

  // Place the open details on screen without scrolling the page (2026-12-02): above the card by default, capped to the room between
  // the sticky top bar and the card (the box scrolls inside itself if it is still taller); below only when the room above is too
  // small to be useful and there is more below. Aligned to the card's right edge when the left alignment would leave the screen.
  useLayoutEffect(() => {
    if (!open) return;
    if (!wrap.current) return;
    const rect = pageRect(wrap.current);
    const viewport = pageViewport();
    const height = pop.current?.scrollHeight ?? 0;
    const width = pop.current?.offsetWidth ?? Math.min(320, viewport.width - 16);
    const topBar = 72;
    const gap = 6;
    const roomAbove = Math.floor(rect.top - gap - topBar - 4);
    const roomBelow = Math.floor(viewport.height - rect.bottom - gap - 8);
    const above = roomAbove >= Math.min(height, 200) || roomAbove >= roomBelow;
    const room = above ? roomAbove : roomBelow;
    setPlace({ x: rect.left + width > viewport.width - 8 ? "end" : "start", y: above ? "above" : "below", maxHeight: height > room ? Math.max(120, room) : undefined });
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") hide(); };
    const onDown = (event: PointerEvent) => { if (wrap.current && !wrap.current.contains(event.target as Node)) hide(); };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onDown);
    return () => { document.removeEventListener("keydown", onKey); document.removeEventListener("pointerdown", onDown); };
  }, [open, hide]);

  const neutral = NEUTRAL.has(card.key);
  const laggards = card.laggards ?? [];
  return (
    <div
      ref={wrap}
      className={`${styles.achCard} ${neutral ? styles.achNeutral : ""}`}
      data-testid={`achievement-${card.key}`}
      data-status={card.status}
      onPointerEnter={(event) => { if (event.pointerType !== "touch") show(); }}
      onPointerLeave={(event) => { if (event.pointerType !== "touch" && !pinned) setOpen(false); }}
    >
      <button
        type="button"
        className={styles.achButton}
        aria-expanded={open}
        aria-describedby={open ? popId : undefined}
        onFocus={show}
        onBlur={(event) => { if (!pinned && !wrap.current?.contains(event.relatedTarget as Node)) setOpen(false); }}
        onClick={() => { if (pinned) hide(); else { setPinned(true); show(); } }}
      >
        <span className={styles.achTitle}>
          {!neutral && <Trophy />}
          <span>{card.title}</span>
        </span>
        {card.status === "ok" ? (
          <span className={laggards.length ? styles.achVersus : undefined}>
            <span className={styles.achLeaders}>
              {card.leaders.map((leader) => (
                <span key={leader.personId} className={styles.achLeader}>
                  <span className={styles.achName}>{leader.personName}</span>
                  <span className={styles.achValue}>{leaderLine(card, leader)}</span>
                </span>
              ))}
            </span>
            {laggards.length > 0 && (
              <>
                <span className={styles.achVs} aria-hidden="true">vs</span>
                <span className={styles.achLaggard} data-testid={`achievement-${card.key}-laggard`}>
                  <span className="sr-only">versus lowest: </span>
                  <span className={styles.achName}>
                    {laggards[0].personName}
                    {laggards.length > 1 && <span className={styles.achMore} title={laggards.map((person) => person.personName).join(", ")}>+{laggards.length - 1}</span>}
                  </span>
                  <span className={styles.achValue}>{leaderLine(card, laggards[0])}</span>
                </span>
              </>
            )}
          </span>
        ) : (
          <span className={styles.achEmpty}>{card.status === "none" ? "No achievement in this period" : "Unavailable"}</span>
        )}
        <span className="sr-only">, show details</span>
      </button>
      {open && (
        <div ref={pop} id={popId} role="tooltip" className={styles.achPop} data-x={place.x} data-y={place.y} data-wide={laggards.length > 0 ? "true" : undefined} style={place.maxHeight ? { maxHeight: place.maxHeight } : undefined} data-testid={`achievement-${card.key}-details`}>
          <Details card={card} id={`achievement-${card.key}`} />
        </div>
      )}
    </div>
  );
}

/** A placeholder card while the figures load, when they failed, or when the person cannot open Activity. */
function Placeholder({ title, text, keyName }: { title: string; text: string; keyName: AchievementKey }) {
  return (
    <div className={`${styles.achCard} ${NEUTRAL.has(keyName) ? styles.achNeutral : ""}`} data-testid={`achievement-${keyName}`} data-status="placeholder">
      <div className={styles.achButton}>
        <span className={styles.achTitle}>{!NEUTRAL.has(keyName) && <Trophy />}<span>{title}</span></span>
        <span className={styles.achEmpty}>{text}</span>
      </div>
    </div>
  );
}

const MISSING = "The server did not return this card for the period.";

export default function AchievementCards({ state }: { state: AchievementsState }) {
  const cards = state.kind === "ready" ? new Map((state.data?.cards ?? []).map((card) => [card.key, card])) : null;
  return (
    <section className={styles.achGrid} aria-label="Achievements" data-testid="overview-achievements">
      {ACHIEVEMENT_ORDER.map(({ key, title }) => {
        if (state.kind === "loading") return <Placeholder key={key} keyName={key} title={title} text="…" />;
        if (state.kind === "failed") return <Placeholder key={key} keyName={key} title={title} text="Could not be loaded" />;
        if (state.kind === "no-access") return <Placeholder key={key} keyName={key} title={title} text="Not part of your access" />;
        const card = cards?.get(key) ?? { key, title, unit: key === "topCalling" ? "call" : "lead", status: "unavailable", leaders: [], definition: "", formula: "", denominatorLabel: "", transition: null, notes: [], reason: MISSING } satisfies AchievementCard;
        return <Achievement key={key} card={{ ...card, title }} />;
      })}
    </section>
  );
}
