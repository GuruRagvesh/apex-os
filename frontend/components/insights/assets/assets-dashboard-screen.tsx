'use client';

// Dashboard 07, Assets, in the Night Blue layout.
//
// One GET (/insights/assets/dashboard) per filter choice. Every number, every
// group name ("No department", "Unassigned"...) and every "Needs attention"
// flag comes from the server; this file only formats them and maps them onto
// the kit's six KPI cards and six chart cards.
//
// Period picks the rent month (Monthly Rent) and the financial year of the
// rent and request charts. The other numbers are as things stand now.
import { useMemo, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Boxes, ClipboardList, IndianRupee, PackageCheck, PackageOpen, Wrench } from 'lucide-react';
import { useActiveViewDepartmentName } from '@/components/layout/DefaultDepartment';
import { ColumnChart, DepartmentColumnChart, DonutChart, HorizontalBarChart, LineChart, ScatterChart } from '../charts';
import { NightBlueDashboard, type ChartSlot, type Six } from '../dashboard-layout';
import type { FilterOption } from '../filter-bar';
import { currentMonthKey, formatDate, formatMonthLong, formatMonthShort, formatNumber, formatRupees, formatYearSpan } from '../format';
import { InsightsQueryView, LoadFailed, NotAvailable } from '../insights-notes';
import type { Audience } from '../insights-types';
import type { KpiCardProps } from '../kpi-card';
import { entryFor } from '../insights-nav';
import { NB, NB_TEXT } from '../tokens';
import { useInsightsAvailability } from '../use-insights-availability';
import { assetsDashboardKey, getAssetsDashboard } from './assets-api';
import type { AssetsDashboardData, AssetsDashboardQuery } from './assets-types';

const WHOLE_COMPANY_ONLY = 'Whole company only';

/** This month and the eleven before it, newest first. */
function monthOptions(): FilterOption[] {
  const [y, m] = currentMonthKey().split('-').map(Number);
  return Array.from({ length: 12 }, (_, i) => {
    const total = y * 12 + (m - 1) - i;
    const key = `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, '0')}`;
    return { value: key, label: i === 0 ? 'This month' : formatMonthLong(key) };
  });
}

const pct = (part: number | null | undefined, whole: number | null | undefined) =>
  part == null || whole == null || whole === 0 ? null : Math.round((part / whole) * 100);

const plural = (n: number, word: string) => `${formatNumber(n)} ${n === 1 ? word : `${word}s`}`;

function scopeText(audience: Audience | undefined, topBarDepartment: string | null): string | null {
  if (!audience) return null;
  if (audience.kind === 'SELF') return 'Only me';
  if (audience.kind === 'TEAM') return 'My team';
  return audience.departmentId ? topBarDepartment ?? 'One department' : 'Whole company';
}

function Chip({ children }: { children: ReactNode }) {
  return (
    <span
      className="inline-flex h-8 items-center rounded-full px-3 font-semibold"
      style={{ fontSize: NB_TEXT.min, background: NB.heroControl, border: `1px solid ${NB.heroControlBorder}`, color: NB.onBrand }}
    >
      {children}
    </span>
  );
}

function kpisOf(data: AssetsDashboardData | undefined, loading: boolean): Six<KpiCardProps> {
  const k = data?.kpis;
  const flags = data?.flags;
  const rent = k?.monthlyRent;
  const assignedPct = pct(k?.assigned, k?.totalAssets);
  const sparePct = pct(k?.spare, k?.totalAssets);
  return [
    {
      icon: Boxes,
      label: 'Total Assets',
      value: k ? formatNumber(k.totalAssets) : null,
      subLabel: data ? (data.wholeCompany ? 'Not returned or scrapped' : 'Held by people in this view') : undefined,
      info: 'Items not returned to the vendor or scrapped.',
      flagged: flags?.totalAssets,
      loading,
    },
    {
      icon: PackageCheck,
      label: 'Assigned',
      value: k ? formatNumber(k.assigned) : null,
      subLabel: k
        ? [assignedPct == null ? null : `${assignedPct}% of total`, k.heldByLeavers ? `${plural(k.heldByLeavers, 'item')} with leavers` : null].filter(Boolean).join(' · ') || undefined
        : undefined,
      info: 'Items handed out to one person right now.',
      flagged: flags?.assigned,
      loading,
    },
    {
      icon: PackageOpen,
      label: 'Spare',
      value: k?.spare == null ? null : formatNumber(k.spare),
      subLabel: data ? (k?.spare == null ? WHOLE_COMPANY_ONLY : sparePct == null ? undefined : `${sparePct}% of total`) : undefined,
      info: 'Items marked available that nobody holds.',
      flagged: flags?.spare,
      loading,
    },
    {
      icon: Wrench,
      label: 'In Repair',
      value: k ? formatNumber(k.inRepair) : null,
      subLabel: k?.longestRepairDays != null ? `Longest ${plural(k.longestRepairDays, 'day')}` : undefined,
      info: 'Items marked in repair, even if someone still holds them.',
      flagged: flags?.inRepair,
      loading,
    },
    {
      icon: ClipboardList,
      label: 'Pending Requests',
      value: k ? formatNumber(k.pendingRequests.value) : null,
      subLabel: k ? (k.pendingRequests.oldest ? `Oldest raised ${formatDate(k.pendingRequests.oldest)}` : 'None waiting') : undefined,
      info: 'Asset requests still waiting for a decision.',
      flagged: flags?.pendingRequests,
      loading,
    },
    {
      icon: IndianRupee,
      label: 'Monthly Rent',
      value: rent?.rupees == null ? null : formatRupees(rent.rupees),
      subLabel: data
        ? !rent
          ? WHOLE_COMPANY_ONLY
          : rent.records === 0
            ? `No rent records for ${formatMonthShort(data.month.key)}`
            : `${formatMonthShort(data.month.key)} · ${plural(rent.records, 'record')}, ${formatNumber(rent.paid)} paid`
        : undefined,
      info: 'Rent recorded for the chosen month, paid or not.',
      flagged: flags?.monthlyRent,
      loading,
    },
  ];
}

function chartsOf(data: AssetsDashboardData | undefined, loading: boolean): Six<ChartSlot> {
  const c = data?.charts;
  const flags = data?.flags;
  const yearSpan = data ? formatYearSpan(data.year.label) : undefined;
  const noRows = (rows: unknown[] | undefined, text = 'No items for this choice') => (data && (!rows || rows.length === 0) ? text : null);

  const rentRows = (c?.rentByMonth ?? []).map((r) => ({ label: formatMonthShort(r.month), rent: r.rupees }));
  const statusTotal = (c?.assetsByStatus ?? []).reduce((t, s) => t + s.count, 0);
  const types = c?.byDepartmentAndType.types ?? [];
  const groupRows = (c?.byDepartmentAndType.rows ?? []).map((r) => ({ label: r.label, ...r.counts }));
  const points = (c?.assetsVsHeadcount ?? []).map((r) => ({ label: r.label, x: r.headcount, y: r.assets }));
  const requestRows = (c?.requestsTrend ?? []).map((r) => ({ label: formatMonthShort(r.month), raised: r.raised }));
  const repairRows = (c?.repairByDepartment ?? []).map((r) => ({ label: r.label, inRepair: r.inRepair }));

  return [
    {
      key: 'rentByMonth',
      title: 'Rent by Month',
      subtitle: yearSpan,
      flagged: flags?.rentByMonth,
      loading,
      empty: !data
        ? null
        : !c?.rentByMonth
          ? 'Rent is shown for the whole company only'
          : rentRows.every((r) => r.rent == null)
            ? 'No rent records for this year'
            : null,
      chart: (
        <ColumnChart
          rows={rentRows}
          series={[{ key: 'rent', label: 'Rent' }]}
          valueFormat={(v) => formatRupees(v)}
          ariaLabel="Rent recorded per month of the financial year, paid or not"
        />
      ),
    },
    {
      key: 'assetsByStatus',
      title: 'Assets by Status',
      subtitle: data ? 'Now' : undefined,
      flagged: flags?.assetsByStatus,
      loading,
      empty: data && statusTotal === 0 ? 'No items for this choice' : null,
      chart: (
        <DonutChart
          slices={(c?.assetsByStatus ?? []).map((s) => ({ label: s.label, value: s.count }))}
          centreValue={formatNumber(statusTotal)}
          centreLabel="assets"
          ariaLabel="Assets by status: assigned, spare, in repair and needs review"
        />
      ),
    },
    {
      key: 'byDepartmentAndType',
      title: 'Assets by Department and Type',
      subtitle: data ? 'Now, by holder' : undefined,
      flagged: flags?.byDepartmentAndType,
      loading,
      empty: noRows(groupRows),
      chart: (
        <DepartmentColumnChart
          stacked
          rows={groupRows}
          series={types}
          ariaLabel="Assets by the holder's department, stacked by type, including unassigned items"
        />
      ),
    },
    {
      key: 'assetsVsHeadcount',
      title: 'Assets vs Headcount by Department',
      subtitle: data ? 'Now, active people' : undefined,
      flagged: flags?.assetsVsHeadcount,
      loading,
      empty: noRows(points, 'No people for this choice'),
      chart: (
        <ScatterChart
          points={points}
          xLabel="Headcount"
          yLabel="Assets held"
          ariaLabel="Headcount against assets held, one dot per department"
        />
      ),
    },
    {
      key: 'requestsTrend',
      title: 'Asset Requests Trend',
      subtitle: yearSpan,
      flagged: flags?.requestsTrend,
      loading,
      empty: data && requestRows.every((r) => r.raised == null) ? 'No requests for this choice' : null,
      chart: <LineChart rows={requestRows} series={[{ key: 'raised', label: 'Requests raised' }]} ariaLabel="Asset requests raised per month of the financial year" />,
    },
    {
      key: 'repairByDepartment',
      title: 'Assets in Repair by Department',
      subtitle: data ? 'Now' : undefined,
      flagged: flags?.repairByDepartment,
      loading,
      empty: noRows(repairRows, 'No items in repair'),
      chart: (
        <HorizontalBarChart
          rows={repairRows}
          series={[{ key: 'inRepair', label: 'In repair' }]}
          ariaLabel="Items in repair by the holder's department, including unassigned items"
        />
      ),
    },
  ];
}

function AssetsDashboard() {
  const periods = useMemo(() => monthOptions(), []);
  const [month, setMonth] = useState(periods[0].value);
  const [departmentId, setDepartmentId] = useState('');
  const [personId, setPersonId] = useState('');
  const topBarDepartment = useActiveViewDepartmentName();

  const query: AssetsDashboardQuery = useMemo(
    () => ({ month: month === periods[0].value ? undefined : month, departmentId, personId }),
    [month, periods, departmentId, personId],
  );
  const result = useQuery({
    queryKey: assetsDashboardKey(query),
    queryFn: () => getAssetsDashboard(query),
    placeholderData: (previous) => previous,
    retry: false,
  });

  return (
    <InsightsQueryView query={result}>
      {(data, envelope) => {
        const loading = !data;
        const self = envelope?.audience.kind === 'SELF';
        const departments = data?.filters.departments ?? [];
        const people = (data?.filters.people ?? []).filter(
          (p) => !departmentId || (departmentId === 'none' ? p.departmentId == null : p.departmentId === departmentId),
        );
        const scope = scopeText(envelope?.audience, topBarDepartment);
        const entry = entryFor('assets');
        return (
          <NightBlueDashboard
            icon={entry.icon}
            title={entry.label}
            aside={
              <>
                {scope && <Chip>Scope: {scope}</Chip>}
                {data && <Chip>As of {formatDate(data.today)}</Chip>}
              </>
            }
            filters={{
              department: {
                value: departmentId,
                disabled: self,
                options: [{ value: '', label: 'All' }, ...departments],
                onChange: (value) => {
                  setDepartmentId(value);
                  setPersonId('');
                },
              },
              period: { value: month, options: periods, onChange: setMonth },
              person: {
                value: personId,
                disabled: self,
                options: [{ value: '', label: self ? 'Me' : 'All' }, ...(self ? [] : people.map((p) => ({ value: p.id, label: p.name })))],
                onChange: setPersonId,
              },
            }}
            kpis={kpisOf(data, loading)}
            charts={chartsOf(data, loading)}
          />
        );
      }}
    </InsightsQueryView>
  );
}

/** /insights/assets: waits for availability, then shows the dashboard or "Not available yet". */
export function AssetsDashboardScreen() {
  const availability = useInsightsAvailability();
  if (availability.isError) return <LoadFailed onRetry={() => void availability.refetch()} />;
  if (!availability.data) return null;
  if (availability.data.dashboards.assets !== true) return <NotAvailable />;
  return <AssetsDashboard />;
}
