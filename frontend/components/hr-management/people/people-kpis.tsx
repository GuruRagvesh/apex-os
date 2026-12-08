'use client';

// The eight People KPI cards, as in the owner's design. Every number comes from
// the server. Missing gender or date of birth shows "—" or "Not recorded" with
// the count of profiles, never a made-up or 100% value.
import s from './people.module.css';
import type { PeopleTabData } from './people-types';
import { dayMonth } from './people-range';
import { MIX_COLOUR, MIX_LABEL, MIX_ORDER } from './people-format';
import { IconMan, IconWoman, Info, tipText, TipBody, useCountUp, useTip } from './people-ui';

const DASH = '—';
const SHORT: Record<string, string> = { SERVING_NOTICE: 'Notice' };
const pct0 = (v: number | null | undefined) => (v == null ? DASH : `${Math.round(v * 100)}%`);

function Card({ label, tip, alert, flag, children }: { label: string; tip: React.ReactNode; alert?: boolean; flag?: string; children: React.ReactNode }) {
  const tipProps = useTip();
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
  const tipProps = useTip();
  const asOf = `As of ${dayMonth(data.range.until)}`;
  const departments = data.makeup.byDepartment.filter((d) => d.id !== 'none').length;
  const level = data.assumptions.attritionFlagLevel.value;
  const mix = MIX_ORDER.filter((b) => b !== 'OTHER' || k.employmentMix.OTHER > 0);
  const g = k.genderMix;
  const known = (x: { count: number | null; hidden: boolean }) => (x.hidden || x.count == null ? null : x.count);
  const women = known(g.women);
  const men = known(g.men);
  const anyGender = (women ?? 0) + (men ?? 0) + (known(g.nonBinary) ?? 0) > 0;
  const notRecorded = (g.notRecorded.count ?? 0) + (g.preferNotToSay.count ?? 0);
  const fewer = `fewer than ${data.assumptions.smallGroupMin}`;
  const ageMissing = k.age.notRecorded;
  const share = (x: { share: number | null; hidden: boolean }) => (x.hidden || x.share == null ? null : x.share * 100);

  return (
    <section className={s.kpis} aria-label="Key numbers">
      <Card label="Headcount" tip={tipText('Headcount', 'Employees on the last day of the selected dates, interns included.')}>
        <div className={`${s.kv} ${s.num}`}><Count value={k.headcount} format={(v) => String(Math.round(v))} /></div>
        <div className={s.ks}>{asOf} · <b>{departments}</b> departments</div>
      </Card>

      <Card label="Employment mix" tip={tipText('Employment mix', 'The four parts add up to headcount. Serving notice is taken out of full time so no one is counted twice.')}>
        <div className={s.seg}>
          {mix.map((b) => (
            <i
              key={b}
              style={{ background: MIX_COLOUR[b], width: k.headcount ? `${(k.employmentMix[b] / k.headcount) * 100}%` : 0 }}
              {...tipProps(<TipBody label="Employment mix" rows={[[k.employmentMix[b], MIX_LABEL[b], MIX_COLOUR[b]]]} />)}
            />
          ))}
        </div>
        <div className={s.lgm}>
          {mix.map((b) => (
            <span key={b} style={{ ['--c' as string]: MIX_COLOUR[b] }}>
              <b className={s.num}>{k.employmentMix[b]}</b>
              {SHORT[b] ?? MIX_LABEL[b]}
            </span>
          ))}
        </div>
      </Card>

      <Card
        label="Gender mix"
        tip={tipText('Gender mix', `Share of headcount by the gender on each profile. Groups of ${fewer} people are hidden; profiles without a gender count as Not recorded.`)}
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
        <div className={s.ks} style={{ marginTop: 7, display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0 8px' }}>
          <span>Women <b>{g.women.hidden ? fewer : women ?? DASH}</b></span>
          <span>Non-binary <b>{g.nonBinary.hidden ? fewer : known(g.nonBinary) ?? DASH}</b></span>
          <span>Men <b>{g.men.hidden ? fewer : men ?? DASH}</b></span>
          {notRecorded > 0 && <span style={{ flexBasis: '100%' }}><b>{notRecorded}</b> not recorded</span>}
        </div>
      </Card>

      <Card
        label="Attrition · 12 months"
        alert={k.attrition.flagged}
        flag={k.attrition.flagged ? `above ${pct0(level)}` : undefined}
        tip={tipText('Attrition · 12 months', `Leavers in the 12 months up to the end of the selected dates (${monthLabel(k.attrition.fromMonth)} – ${monthLabel(k.attrition.toMonth)}) ÷ average headcount over those months. Flagged above ${pct0(level)} (level to be agreed).`)}
      >
        <div className={`${s.kv} ${s.num}`}><Count value={k.attrition.rate == null ? null : k.attrition.rate * 100} format={(v) => `${v.toFixed(0)}%`} /></div>
        <div className={s.ks}>
          <b>{k.attrition.leavers}</b> left · {monthLabel(k.attrition.fromMonth)} – {monthLabel(k.attrition.toMonth)}
        </div>
      </Card>

      <Card label="Average tenure" tip={tipText('Average tenure', 'Average time since each current employee started.')}>
        <div className={`${s.kv} ${s.num}`}>
          {k.tenure.averageYears == null ? DASH : <><Count value={k.tenure.averageYears} format={(v) => v.toFixed(1)} /><small>yrs</small></>}
        </div>
        <div className={s.ks}>Median <b>{yrs(k.tenure.medianYears)}</b> · longest <b>{yrs(k.tenure.longestYears)}</b></div>
      </Card>

      <Card label="Average age" tip={tipText('Average age', `From date of birth. Profiles without a date of birth are left out (${ageMissing}). With dates of birth for ${fewer} people, no average is shown.`)}>
        <div className={`${s.kv} ${s.num}`}>
          {k.age.averageYears == null ? DASH : <><Count value={k.age.averageYears} format={(v) => String(Math.round(v))} /><small>yrs</small></>}
        </div>
        <div className={s.ks}>
          {k.age.largestGroup && <>Largest group <b>{k.age.largestGroup.label}</b> ({peopleCount(k.age.largestGroup.count)}){ageMissing > 0 ? ' · ' : ''}</>}
          {ageMissing > 0 && <>age known for <b>{k.age.known}</b> of {k.headcount}</>}
        </div>
      </Card>

      <Card label="New joiners" tip={tipText('New joiners', `Employees with under ${data.assumptions.newJoinerMonths} months of tenure: the part of the team still settling in.`)}>
        <div className={`${s.kv} ${s.num}`}><Count value={k.newJoiners.count} format={(v) => String(Math.round(v))} /></div>
        <div className={s.ks}><b>{pct0(k.newJoiners.share)}</b> of headcount · under {data.assumptions.newJoinerMonths} months</div>
      </Card>

      <Card label="Net change" tip={tipText('Net change', 'Joined minus left in the selected dates.')}>
        <div className={`${s.kv} ${s.num}`}><Count value={k.netChange.net} format={(v) => `${Math.round(v) > 0 ? '+' : ''}${Math.round(v)}`} /></div>
        <div className={s.ks}><b>{k.netChange.joined}</b> joined · <b>{k.netChange.left}</b> left</div>
      </Card>
    </section>
  );
}

const yrs = (v: number | null) => (v == null ? DASH : `${v.toFixed(1)} yrs`);
const peopleCount = (n: number) => `${n} ${n === 1 ? 'person' : 'people'}`;
const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** '2026-11' -> "Nov ’26". */
const monthLabel = (m: string) => `${MONTH_SHORT[Number(m.slice(5, 7)) - 1]} ’${m.slice(2, 4)}`;

