'use client';

// The eight People KPI cards. Every number comes from the server.
import { useEffect, useState } from 'react';
import s from './people.module.css';
import type { PeopleTabData } from './people-types';
import { dayMonth } from './people-range';
import { DASH, GENDER_COLOUR, GENDER_LABEL, GENDER_ORDER, MIX_COLOUR, MIX_LABEL, MIX_ORDER, num, pct, signed, years } from './people-format';

/** Counts up to `to` once; shows the final value at once when reduced motion is asked for. */
function useCountUp(to: number | null): number | null {
  const [shown, setShown] = useState<{ target: number | null; value: number | null }>({ target: null, value: null });
  useEffect(() => {
    if (to == null || typeof window === 'undefined' || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    let frame = 0;
    const start = performance.now();
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / 600);
      setShown({ target: to, value: Math.round(to * (1 - (1 - t) ** 3)) });
      if (t < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [to]);
  // Until the animation has started for this value (or when it never runs), show the value itself.
  return shown.target === to ? shown.value : to;
}

function Kpi({ label, tip, value, alert, children }: { label: string; tip: string; value: string; alert?: boolean; children?: React.ReactNode }) {
  return (
    <article className={s.kpi}>
      <div className={s.kpiLabel}>
        {label}
        <span className={s.info} title={tip} aria-label={tip} role="img">i</span>
      </div>
      <div className={`${s.kpiValue} ${alert ? s.kpiValueAlert : ''}`}>{value}</div>
      {children}
    </article>
  );
}

function SplitBar({ parts }: { parts: Array<{ key: string; label: string; colour: string; value: number }> }) {
  const total = parts.reduce((a, p) => a + p.value, 0);
  return (
    <>
      <div className={s.bar} aria-hidden="true">
        {total > 0 && parts.filter((p) => p.value > 0).map((p) => <span key={p.key} style={{ width: `${(p.value / total) * 100}%`, background: p.colour }} />)}
      </div>
      <div className={s.legend}>
        {parts.map((p) => (
          <span key={p.key}><span className={s.dot} style={{ background: p.colour }} />{p.label} {p.value}</span>
        ))}
      </div>
    </>
  );
}

export function PeopleKpis({ data }: { data: PeopleTabData }) {
  const k = data.kpis;
  const headcount = useCountUp(k.headcount);
  const level = data.assumptions.attritionFlagLevel.value;
  const mix = MIX_ORDER.filter((b) => b !== 'OTHER' || k.employmentMix.OTHER > 0).map((b) => ({ key: b, label: MIX_LABEL[b], colour: MIX_COLOUR[b], value: k.employmentMix[b] }));
  const genders = GENDER_ORDER.filter((g) => g !== 'preferNotToSay' || (k.genderMix[g].count ?? 0) > 0 || k.genderMix[g].hidden);
  // The headline is men / women (and non-binary when shown); Not recorded and Prefer not to say are never part of it.
  const shown = (['men', 'women', 'nonBinary'] as const).filter((g) => !k.genderMix[g].hidden && (k.genderMix[g].count ?? 0) > 0);

  return (
    <section className={s.kpis} aria-label="Key numbers">
      <Kpi label="Headcount" tip={`People employed on ${dayMonth(data.range.until)}.`} value={num(headcount)}>
        <div className={s.kpiFoot}>On {dayMonth(data.range.until)}</div>
      </Kpi>

      <Kpi label="Employment mix" tip="Type on the last day counted. Notice comes first, then intern, probation, full time. Types typed in free text that match none go to Other." value={k.headcount ? `${pct(k.employmentMix.FULL_TIME / k.headcount)} full time` : DASH}>
        <SplitBar parts={mix} />
      </Kpi>

      <Kpi
        label="Gender mix"
        tip={`Groups of fewer than ${data.assumptions.smallGroupMin} people are hidden. Missing gender is counted as Not recorded.`}
        value={shown.length ? shown.map((g) => pct(k.genderMix[g].share)).join(' / ') : DASH}
      >
        <div className={s.legend}>
          {genders.map((g) => (
            <span key={g}>
              <span className={s.dot} style={{ background: GENDER_COLOUR[g] }} />
              {GENDER_LABEL[g]} {k.genderMix[g].hidden ? 'fewer than 5' : num(k.genderMix[g].count)}
            </span>
          ))}
        </div>
      </Kpi>

      <Kpi
        label="Attrition"
        tip={`Leavers ÷ average headcount over the dates picked. Flagged when the last 12 months pass ${pct(level)} (level to be agreed).`}
        value={pct(k.attrition.rate, 1)}
        alert={k.attrition.flagged}
      >
        <div className={s.kpiFoot}>
          {k.attrition.leavers} left · average headcount {k.attrition.averageHeadcount.toFixed(1)}
          <br />
          Last 12 months {pct(k.attrition.last12Months, 1)}{k.attrition.flagged ? ` · above ${pct(level)}` : ''} <span className={s.confirm}>level to confirm</span>
        </div>
      </Kpi>

      <Kpi label="Average tenure" tip="Years since joining, for people employed on the last day counted." value={years(k.tenure.averageYears)}>
        <div className={s.kpiFoot}>Median {years(k.tenure.medianYears)} · longest {years(k.tenure.longestYears)}</div>
      </Kpi>

      <Kpi label="Average age" tip={`From date of birth. People without one are left out (${k.age.notRecorded}).`} value={years(k.age.averageYears)}>
        <div className={s.kpiFoot}>
          {k.age.largestGroup && <>Largest group {k.age.largestGroup.label} ({k.age.largestGroup.count})<br /></>}
          {k.age.notRecorded > 0 && <>Not recorded {k.age.notRecorded}</>}
        </div>
      </Kpi>

      <Kpi label="New joiners" tip={`People employed less than ${data.assumptions.newJoinerMonths} months.`} value={num(k.newJoiners.count)}>
        <div className={s.kpiFoot}>{pct(k.newJoiners.share)} of headcount · under {data.assumptions.newJoinerMonths} months</div>
      </Kpi>

      <Kpi label="Net change" tip="Joined minus left in the dates picked." value={signed(k.netChange.net)}>
        <div className={s.kpiFoot}>{k.netChange.joined} joined · {k.netChange.left} left</div>
      </Kpi>
    </section>
  );
}
