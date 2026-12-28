'use client';

// The eight People KPI cards, as in the owner's design. Every number comes from
// the server. Missing gender or date of birth shows "—" or "Not recorded" with
// the count of profiles, never a made-up or 100% value.
import s from './people.module.css';
import type { PeopleTabData } from './people-types';
import { dayMonth } from './people-range';
import { MIX_LABEL, MIX_ORDER, TOO_FEW } from './people-format';
import { IconMan, IconWoman, Info, tipText, useCountUp, useTip } from './people-ui';

const DASH = '—';
const SHORT: Record<string, string> = { SERVING_NOTICE: 'Notice' };
/** Short names for the small Employment mix card; the hover box has the full ones. */
const MINI: Record<string, string> = { FULL_TIME: 'Full', PROBATION: 'Prob.', INTERN: 'Intern', SERVING_NOTICE: 'Notice', OTHER: 'Other' };
const pct0 = (v: number | null | undefined) => (v == null ? DASH : `${Math.round(v * 100)}%`);

/** A card's hover box: its title, then the figures (once the small line under the number), then what it means. */
const tipOf = (title: string, text: React.ReactNode) => ({ title, text });

function Card({ label, tip: t, sub, alert, flag, children }: { label: string; tip: { title: string; text: React.ReactNode }; sub?: React.ReactNode; alert?: boolean; flag?: string; children: React.ReactNode }) {
  const tipProps = useTip();
  const tip = tipText(t.title, <>{sub ? <><span data-kpi-sub="">{sub}</span><br /></> : null}{t.text}</>);
  return (
    <div className={`${s.kc} ${alert ? s.al : ''}`} {...tipProps(tip)}>
      <div className={s.kl}>
        {label} <Info tip={tip} />
        {flag && <span className={s.flag}>{flag}</span>}
      </div>
      {children}
    </div>
  );
}

function Count({ value, format }: { value: number | null; format: (v: number) => string }) {
  const v = useCountUp(value);
  return <>{v == null ? DASH : format(v)}</>;
}

export function PeopleKpis({ data }: { data: PeopleTabData }) {
  const k = data.kpis;
  const asOf = `As of ${dayMonth(data.range.until)}`;
  const departments = data.makeup.byDepartment.filter((d) => d.id !== 'none').length;
  const level = data.assumptions.attritionFlagLevel.value;
  const mix = MIX_ORDER.filter((b) => b !== 'OTHER' || (k.employmentMix?.OTHER ?? 0) > 0);
  const g = k.genderMix;
  const known = (x: { count: number | null; hidden: boolean }) => (x.hidden || x.count == null ? null : x.count);
  const women = known(g.women);
  const men = known(g.men);
  const anyGender = (women ?? 0) + (men ?? 0) + (known(g.nonBinary) ?? 0) > 0;
  const notRecorded = (g.notRecorded.count ?? 0) + (g.preferNotToSay.count ?? 0);
  const fewer = `fewer than ${data.assumptions.smallGroupMin}`;
  const ageMissing = k.age.notRecorded;
  const tooFew = k.headcount > 0 ? TOO_FEW : null; // no one in view is not "too few"
  const share = (x: { share: number | null; hidden: boolean }) => (x.hidden || x.share == null ? null : x.share * 100);

  return (
    <section className={`${s.kpis} ${s.pk}`} aria-label="Key numbers">
      <Card label="Headcount" tip={tipOf('Headcount', 'Employees today, interns included.')} sub={<>{asOf} · <b>{departments}</b> departments</>}>
        <div className={`${s.kv} ${s.num}`}><Count value={k.headcount} format={(v) => String(Math.round(v))} /></div>
      </Card>

      <Card
        label="Employment mix"
        tip={tipOf('Employment mix', 'Full time, probation, interns and notice period.')}
        sub={!k.employmentMix ? tooFew : mix.map((b, i) => <span key={b}>{i ? ' · ' : ''}<b>{k.employmentMix?.[b]}</b> {SHORT[b] ?? MIX_LABEL[b]}</span>)}
      >
        {/* Numbers instead of a strip (16 Dec 2026), so all eight cards fit in one row. */}
        <div className={s.mixn}>
          {mix.map((b) => (
            <span key={b}>
              <b className={s.num}>{k.employmentMix?.[b] ?? DASH}</b>
              {MINI[b] ?? MIX_LABEL[b]}
            </span>
          ))}
        </div>
      </Card>

      <Card
        label="Gender mix"
        tip={tipOf('Gender mix', 'Men and women, from each profile.')}
        sub={<>
          Women <b>{g.women.hidden ? fewer : women ?? DASH}</b> · Non-binary <b>{g.nonBinary.hidden ? fewer : known(g.nonBinary) ?? DASH}</b> · Men <b>{g.men.hidden ? fewer : men ?? DASH}</b>
          {notRecorded > 0 && <> · <b>{notRecorded}</b> not recorded</>}
        </>}
      >
        <div className={s.gr}>
          <div className={s.w}><IconWoman /><span className={s.num}>{anyGender ? <Count value={share(g.women)} format={(v) => `${Math.round(v)}%`} /> : DASH}</span></div>
          <div className={s.m}><span className={s.num}>{anyGender ? <Count value={share(g.men)} format={(v) => `${Math.round(v)}%`} /> : DASH}</span><IconMan /></div>
        </div>
        <div className={s.gbar}>
          {women != null && women > 0 && <i style={{ background: 'var(--s3)', flexBasis: `${(g.women.share ?? 0) * 100}%` }} />}
          {men != null && men > 0 && <i style={{ background: 'var(--s1)', flexBasis: `${(g.men.share ?? 0) * 100}%` }} />}
          {k.headcount > 0 && (women ?? 0) + (men ?? 0) < k.headcount && <i style={{ background: 'var(--line2)', flexGrow: 1 }} />}
        </div>
      </Card>

      <Card
        label="Attrition" // "· 12 months" is in the hover box title, so the card label fits one line
        alert={k.attrition.flagged}
        flag={k.attrition.flagged ? `above ${pct0(level)}` : undefined}
        sub={<><b>{k.attrition.leavers}</b> left · {monthLabel(k.attrition.fromMonth)} – {monthLabel(k.attrition.toMonth)}</>}
        tip={tipOf('Attrition · 12 months', `How many people left in the last 12 months. Red above ${pct0(level)}.`)}
      >
        <div className={`${s.kv} ${s.num}`}><Count value={k.attrition.rate == null ? null : k.attrition.rate * 100} format={(v) => `${v.toFixed(0)}%`} /></div>
      </Card>

      <Card label="Average tenure" tip={tipOf('Average tenure', 'How long people have been here.')} sub={k.tenure.averageYears == null ? tooFew : <>Median <b>{yrs(k.tenure.medianYears)}</b> · longest <b>{yrs(k.tenure.longestYears)}</b></>}>
        <div className={`${s.kv} ${s.num}`}>
          {k.tenure.averageYears == null ? DASH : <><Count value={k.tenure.averageYears} format={(v) => v.toFixed(1)} /><small>yrs</small></>}
        </div>
      </Card>

      <Card label="Average age" tip={tipOf('Average age', 'Average age of employees.')}
        sub={(k.age.largestGroup || ageMissing > 0) ? <>
          {k.age.largestGroup && <>Largest group <b>{k.age.largestGroup.label}</b> ({peopleCount(k.age.largestGroup.count)}){ageMissing > 0 ? ' · ' : ''}</>}
          {ageMissing > 0 && <>age known for <b>{k.age.known}</b> of {k.headcount}</>}
        </> : null}
      >
        <div className={`${s.kv} ${s.num}`}>
          {k.age.averageYears == null ? DASH : <><Count value={k.age.averageYears} format={(v) => String(Math.round(v))} /><small>yrs</small></>}
        </div>
      </Card>

      <Card label="New joiners" tip={tipOf('New joiners', `Here less than ${data.assumptions.newJoinerMonths} months.`)} sub={<>{k.newJoiners.share != null && <><b>{pct0(k.newJoiners.share)}</b> of headcount · </>}under {data.assumptions.newJoinerMonths} months</>}>
        <div className={`${s.kv} ${s.num}`}><Count value={k.newJoiners.count} format={(v) => String(Math.round(v))} /></div>
      </Card>

      <Card label="Net change" tip={tipOf('Net change', 'Joined minus left.')} sub={<><b>{k.netChange.joined}</b> joined · <b>{k.netChange.left}</b> left</>}>
        <div className={`${s.kv} ${s.num}`}><Count value={k.netChange.net} format={(v) => `${Math.round(v) > 0 ? '+' : ''}${Math.round(v)}`} /></div>
      </Card>
    </section>
  );
}

const yrs = (v: number | null) => (v == null ? DASH : `${v.toFixed(1)} yrs`);
const peopleCount = (n: number) => `${n} ${n === 1 ? 'person' : 'people'}`;
const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** '2026-11' -> "Nov ’26". */
const monthLabel = (m: string) => `${MONTH_SHORT[Number(m.slice(5, 7)) - 1]} ’${m.slice(2, 4)}`;
