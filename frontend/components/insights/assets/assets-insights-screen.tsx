'use client';

import { useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ClipboardList, IndianRupee, Laptop, PackageCheck, UserCheck, Wrench } from 'lucide-react';
import { formatCompanyDate } from '@/lib/company-date';
import { useInsightsAvailability } from '../use-insights-availability';
import type { Availability } from '../insights-types';
import { AsOf, LoadFailed, NotAvailable, OpenMonthBadge } from '../insights-notes';
import { NumberTile } from '../number-tile';
import { InsightsCard } from '../visual-card';
import { CountLines } from '../bar-rows';
import { PersonList } from '../person-list';
import { InsightsChart } from '../insights-chart';
import { AudienceNote, GridCell, InsightsPageFrame, InsightsQueryView, InsightsToolbar, MonthInput, TileRow, VisualGrid } from '../insights-page';
import { currentMonthKey, formatDate, formatDays, formatMonthLong, formatMonthShort, formatNumber, formatRupees } from '../format';
import { TONE, type Tone } from '../tokens';
import { assetsOverviewKey, getAssetsOverview } from './assets-api';
import type { AssetsData, HolderItemRow } from './assets-types';
import { ASSET_WORDS as W, OWNERSHIP_WORDS, WHOLE_COMPANY_ONLY } from './assets-words';

function LoadingTiles() {
  return (
    <TileRow>
      {Array.from({ length: 6 }, (_, i) => (
        <NumberTile key={i} loading value="" label="" sentence="" icon={Laptop} />
      ))}
    </TileRow>
  );
}

function AvailabilityGate({ allowed, children }: { allowed: (a: Availability) => boolean; children: ReactNode }) {
  const availability = useInsightsAvailability();
  if (availability.isError) return <LoadFailed onRetry={() => void availability.refetch()} />;
  if (!availability.data) return <LoadingTiles />;
  if (!allowed(availability.data)) return <NotAvailable />;
  return <>{children}</>;
}

/** Assets overview for HR and admins (insights dashboard 07). */
export function AssetsInsightsScreen() {
  return (
    <InsightsPageFrame title="Assets" description="Who has which laptop or phone, and what it is costing.">
      <AvailabilityGate allowed={(a) => a.dashboards.assets === true && a.audience === 'COMPANY'}>
        <AssetsView />
      </AvailabilityGate>
    </InsightsPageFrame>
  );
}

function AssetsView() {
  const thisMonth = currentMonthKey();
  const [month, setMonth] = useState(thisMonth);
  const param = month === thisMonth ? null : month;
  const query = useQuery({ queryKey: assetsOverviewKey(param), queryFn: () => getAssetsOverview(param) });
  const generatedAt = query.data?.generatedAt;
  return (
    <>
      <InsightsToolbar
        controls={<MonthInput label="Rent month" value={month} max={thisMonth} onChange={setMonth} />}
        notes={
          <>
            <AsOf time={generatedAt ? formatCompanyDate(new Date(generatedAt), 'HH:mm') : null} />
            <AudienceNote audience={query.data?.audience} />
            {month === thisMonth && <OpenMonthBadge />}
          </>
        }
      />
      <InsightsQueryView query={query}>{(data) => <AssetsBody data={data} />}</InsightsQueryView>
    </>
  );
}

/** A status word in a pill; colour never carries the meaning alone. */
function Pill({ text, tone }: { text: string; tone: Tone }) {
  const c = TONE[tone];
  return (
    <span className="inline-flex items-center rounded-full px-2 py-0.5 text-xs font-semibold" style={{ background: c.bg, color: c.text }}>
      {text}
    </span>
  );
}

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);

function holderPill(row: HolderItemRow): ReactNode {
  if (row.link === 'TYPED_NAME') return <Pill text="Typed name" tone="warning" />;
  if (row.link === 'LINK_NOT_FOUND') return <Pill text="Not found in Apex" tone="warning" />;
  if (row.hasLeft) return <Pill text="Has left" tone="danger" />;
  return null;
}

function AssetsBody({ data }: { data: AssetsData | undefined }) {
  const ready = !!data;
  const n = data?.numbers;
  const dept = data?.departmentView === true;
  const companyOnly = (sentence: string) => (dept ? WHOLE_COMPANY_ONLY : sentence);
  const unclear = data?.unclearItems ?? 0;
  const itemsSentence = unclear > 0 ? `${formatNumber(unclear)} need a check` : W.items.sentence;
  const repairSentence = data?.longestRepairDays != null ? `Longest has been ${formatDays(data.longestRepairDays)}` : W.inRepair.sentence;
  const rentSentence = data?.rentRecords
    ? data.rentRecords.records > 0
      ? `${formatNumber(data.rentRecords.paid)} of ${formatNumber(data.rentRecords.records)} marked paid`
      : 'No rent recorded for this month'
    : W.rentThisMonth.sentence;
  const rentLabel = data && !data.month.isCurrent ? `rent in ${formatMonthLong(data.month.key)}` : W.rentThisMonth.label;
  const leftOut = data?.leftOut;

  return (
    <>
      <TileRow>
        <NumberTile loading={!ready} value={formatNumber(n?.items)} {...W.items} sentence={companyOnly(itemsSentence)} icon={Laptop} tone="info" />
        <NumberTile loading={!ready} value={formatNumber(n?.withPeople)} {...W.withPeople} icon={UserCheck} tone="success" />
        <NumberTile loading={!ready} value={formatNumber(n?.spare)} {...W.spare} sentence={companyOnly(W.spare.sentence)} icon={PackageCheck} tone="accent" />
        <NumberTile loading={!ready} value={formatNumber(n?.inRepair)} {...W.inRepair} sentence={companyOnly(repairSentence)} icon={Wrench} tone="warning" />
        <NumberTile loading={!ready} value={formatNumber(n?.requestsWaiting)} {...W.requestsWaiting} icon={ClipboardList} tone="neutral" />
        <NumberTile loading={!ready} value={formatRupees(n?.rentThisMonth)} {...W.rentThisMonth} label={rentLabel} sentence={companyOnly(rentSentence)} icon={IndianRupee} tone="info" />
      </TileRow>

      {dept && data?.notes.department && <p className="text-xs text-apex-muted">{data.notes.department}</p>}

      <VisualGrid>
        <GridCell span="wide">
          <InsightsCard
            n={1}
            title="What do we have?"
            subtitle={dept ? 'Items held by this department\'s people, by kind' : 'Items by kind: with people, spare, in repair'}
            ready={ready}
            emptyText={dept ? 'Nobody in this department holds an item' : 'No items are registered'}
          >
            {() =>
              data && data.kinds.length > 0 ? (
                <InsightsChart
                  ariaLabel="Items by kind"
                  data={data.kinds.map((k) => ({ kind: k.kind ?? 'No kind set', withPeople: k.withPeople, spare: k.spare, inRepair: k.inRepair }))}
                  xKey="kind"
                  series={
                    dept
                      ? [{ key: 'withPeople', label: 'With people', tone: 'success' }]
                      : [
                          { key: 'withPeople', label: 'With people', tone: 'success', stackId: 'items' },
                          { key: 'spare', label: 'Spare', tone: 'info', stackId: 'items' },
                          { key: 'inRepair', label: 'In repair', tone: 'warning', stackId: 'items' },
                        ]
                  }
                />
              ) : null
            }
          </InsightsCard>
        </GridCell>

        <GridCell span="narrow">
          <InsightsCard n={2} title="What are people asking for?" subtitle="Requests waiting, oldest first" ready={ready} emptyText="No requests are waiting">
            {() =>
              data && (data.requests.length > 0 || (leftOut?.requests ?? 0) > 0) ? (
                <div className="flex flex-col gap-3">
                  {data.requests.length > 0 && (
                    <CountLines lines={data.requests.map((r) => ({ key: r.kind, label: `${r.label} · oldest ${formatDate(r.oldest)}`, value: formatNumber(r.requests) }))} />
                  )}
                  {leftOut && leftOut.requests > 0 && (
                    <p className="text-xs text-apex-muted">
                      <b className="tabular-nums text-apex-text">{formatNumber(leftOut.requests)}</b> {plural(leftOut.requests, 'request is', 'requests are')} from someone Apex cannot place in a department, so left out here.
                    </p>
                  )}
                </div>
              ) : null
            }
          </InsightsCard>
        </GridCell>

        <GridCell span="wide">
          <InsightsCard n={3} title="Who has what?" subtitle="A to Z, by person or the name as typed" ready={ready} emptyText="Nobody holds an item">
            {() =>
              data && (data.holders.length > 0 || (leftOut?.holders ?? 0) > 0) ? (
                <div className="flex flex-col gap-3">
                  <PersonList
                    rows={data.holders}
                    rowKey={(row) => row.id}
                    searchText={(row) => `${row.name} ${row.department?.name ?? ''} ${row.assetCode} ${row.item} ${row.kind ?? ''}`}
                    searchLabel="Find a person or item"
                    emptyText="Nothing matches"
                    columns={[
                      {
                        key: 'name',
                        header: 'Person',
                        render: (row) => (
                          <span className="inline-flex flex-wrap items-center gap-2">
                            <span className="font-semibold">{row.name}</span>
                            {holderPill(row)}
                          </span>
                        ),
                      },
                      { key: 'dept', header: 'Department', render: (row) => (row.department ? row.department.name ?? 'No department' : '—') },
                      {
                        key: 'item',
                        header: 'Item',
                        render: (row) => (
                          <span className="flex flex-col">
                            <span>{row.item}</span>
                            <span className="text-xs text-apex-muted">
                              {row.kind ?? 'No kind set'}
                              {row.inRepair ? ' · in repair' : ''}
                            </span>
                          </span>
                        ),
                      },
                      { key: 'code', header: 'Code', render: (row) => <span className="tabular-nums">{row.assetCode}</span> },
                      { key: 'since', header: 'Since', align: 'right', render: (row) => <span className="tabular-nums">{formatDate(row.since)}</span> },
                      { key: 'own', header: 'Ours or rented', render: (row) => OWNERSHIP_WORDS[row.ownership] },
                    ]}
                  />
                  {leftOut && leftOut.holders > 0 && (
                    <p className="text-xs text-apex-muted">
                      <b className="tabular-nums text-apex-text">{formatNumber(leftOut.holders)}</b> {plural(leftOut.holders, 'item is', 'items are')} held by a typed name or an ID Apex cannot find. {data.notes.unlinked}
                    </p>
                  )}
                </div>
              ) : null
            }
          </InsightsCard>
        </GridCell>

        <GridCell span="narrow">
          <InsightsCard n={4} title="What is in repair, and for how long?" subtitle="Longest first" ready={ready} emptyText={dept ? WHOLE_COMPANY_ONLY : 'Nothing is in repair'}>
            {() =>
              data?.repairs && data.repairs.length > 0 ? (
                <PersonList
                  rows={data.repairs}
                  rowKey={(row) => row.assetId}
                  emptyText="Nothing is in repair"
                  columns={[
                    {
                      key: 'item',
                      header: 'Item',
                      render: (row) => (
                        <span className="flex flex-col">
                          <span className="font-semibold">{row.kind ?? 'No kind set'}</span>
                          <span className="text-xs text-apex-muted tabular-nums">{row.assetCode}</span>
                        </span>
                      ),
                    },
                    { key: 'since', header: 'Since', render: (row) => <span className="tabular-nums">{formatDate(row.since)}</span> },
                    { key: 'days', header: 'Days', align: 'right', render: (row) => <span className="tabular-nums">{formatDays(row.days)}</span> },
                  ]}
                />
              ) : null
            }
          </InsightsCard>
        </GridCell>

        <GridCell span="wide">
          <InsightsCard
            n={5}
            title="What are we paying in rent?"
            subtitle={data ? `Rupees per month, ${formatMonthLong(data.year.from.slice(0, 7))} to ${formatMonthLong(data.year.to.slice(0, 7))}` : 'Rupees per month'}
            ready={ready}
            emptyText={dept ? WHOLE_COMPANY_ONLY : 'No rent is recorded'}
          >
            {() =>
              data?.rent ? (
                <div className="flex flex-col gap-2">
                  <InsightsChart
                    ariaLabel="Rent per month"
                    data={data.rent}
                    xKey="month"
                    xTick={(m) => formatMonthShort(m)}
                    yFormat={(v) => formatRupees(v)}
                    series={[{ key: 'rupees', label: 'Rent', tone: 'info' }]}
                  />
                  <p className="text-xs text-apex-muted">A month with no rent records, or still ahead, is left empty.</p>
                </div>
              ) : null
            }
          </InsightsCard>
        </GridCell>

        <GridCell span="narrow">
          <InsightsCard n={6} title="What needs a check?" subtitle="Records that do not add up" ready={ready}>
            {() =>
              data ? <CountLines lines={data.checks.map((c) => ({ key: c.kind, label: c.label, value: formatNumber(c.count) }))} /> : null
            }
          </InsightsCard>
        </GridCell>
      </VisualGrid>
    </>
  );
}
