'use client';

import { useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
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
import { ASSET_CARDS as C, ASSET_WORDS as W, OWNERSHIP_WORDS, WHOLE_COMPANY_ONLY, WHOLE_COMPANY_ONLY_INFO } from './assets-words';

function LoadingTiles() {
  return (
    <TileRow>
      {Array.from({ length: 6 }, (_, i) => (
        <NumberTile key={i} loading value="" label="" />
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
    <InsightsPageFrame title="Assets">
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
  const companyOnly = (info: string) => (dept ? WHOLE_COMPANY_ONLY_INFO : info);
  const monthWord = data ? formatMonthLong(data.month.key) : null;
  const rentInfo =
    data?.rentRecords && monthWord
      ? data.rentRecords.records > 0
        ? `Rent recorded for ${monthWord}: ${formatNumber(data.rentRecords.paid)} of ${formatNumber(data.rentRecords.records)} marked paid.`
        : `No rent recorded for ${monthWord}.`
      : W.rentThisMonth.info;
  const rentLabel = data && !data.month.isCurrent ? `Rent in ${formatMonthShort(data.month.key)}` : W.rentThisMonth.label;
  const leftOut = data?.leftOut;

  return (
    <>
      <TileRow>
        <NumberTile loading={!ready} value={formatNumber(n?.items)} {...W.items} info={companyOnly(W.items.info)} tone="neutral" />
        <NumberTile loading={!ready} value={formatNumber(n?.withPeople)} {...W.withPeople} tone="success" />
        <NumberTile loading={!ready} value={formatNumber(n?.spare)} {...W.spare} info={companyOnly(W.spare.info)} tone="info" />
        <NumberTile loading={!ready} value={formatNumber(n?.inRepair)} {...W.inRepair} info={companyOnly(W.inRepair.info)} tone="warning" />
        <NumberTile loading={!ready} value={formatNumber(n?.requestsWaiting)} {...W.requestsWaiting} tone="warning" />
        <NumberTile loading={!ready} value={formatRupees(n?.rentThisMonth)} {...W.rentThisMonth} label={rentLabel} info={companyOnly(rentInfo)} tone="neutral" />
      </TileRow>

      {dept && data?.notes.department && <p className="text-xs text-apex-muted">{data.notes.department}</p>}

      <VisualGrid>
        <GridCell span="wide">
          <InsightsCard
            {...C.kinds}
            info={dept ? "Items of each type held by this department's employees." : C.kinds.info}
            ready={ready}
            emptyText={dept ? 'Nobody in this department holds an item' : 'No items are registered'}
          >
            {() =>
              data && data.kinds.length > 0 ? (
                <InsightsChart
                  ariaLabel="Assets by type"
                  data={data.kinds.map((k) => ({ kind: k.kind ?? 'No kind set', withPeople: k.withPeople, spare: k.spare, inRepair: k.inRepair }))}
                  xKey="kind"
                  series={
                    dept
                      ? [{ key: 'withPeople', label: 'Assigned', tone: 'success' }]
                      : [
                          { key: 'withPeople', label: 'Assigned', tone: 'success', stackId: 'items' },
                          { key: 'spare', label: 'Available', tone: 'info', stackId: 'items' },
                          { key: 'inRepair', label: 'In repair', tone: 'warning', stackId: 'items' },
                        ]
                  }
                />
              ) : null
            }
          </InsightsCard>
        </GridCell>

        <GridCell span="narrow">
          <InsightsCard {...C.requests} ready={ready} emptyText="No requests are waiting">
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
          <InsightsCard {...C.holders} ready={ready} emptyText="Nobody holds an item">
            {() =>
              data && (data.holders.length > 0 || (leftOut?.holders ?? 0) > 0) ? (
                <div className="flex flex-col gap-3">
                  <PersonList
                    rows={data.holders}
                    rowKey={(row) => row.id}
                    searchText={(row) => `${row.name} ${row.department?.name ?? ''} ${row.assetCode} ${row.item} ${row.kind ?? ''}`}
                    searchLabel="Find an employee or item"
                    emptyText="Nothing matches"
                    columns={[
                      {
                        key: 'name',
                        header: 'Employee',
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
          <InsightsCard {...C.repairs} ready={ready} emptyText={dept ? WHOLE_COMPANY_ONLY : 'Nothing is in repair'}>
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
            {...C.rent}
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
                    series={[{ key: 'rupees', label: 'Rent', tone: 'neutral' }]}
                  />
                  <p className="text-xs text-apex-muted">A month with no rent records, or still ahead, is left empty.</p>
                </div>
              ) : null
            }
          </InsightsCard>
        </GridCell>

        <GridCell span="narrow">
          <InsightsCard {...C.checks} ready={ready}>
            {() =>
              data ? <CountLines lines={data.checks.map((c) => ({ key: c.kind, label: c.label, value: formatNumber(c.count) }))} /> : null
            }
          </InsightsCard>
        </GridCell>
      </VisualGrid>
    </>
  );
}
