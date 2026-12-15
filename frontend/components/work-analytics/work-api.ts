// Typed client for Analytics -> Work and Productivity and Team (read-only).
// Goes through the app's single authenticated client.
import { api, unwrap as r } from '@apex/shared-auth';
import type { HrScopeKind } from '@/components/hr-management/hr-api';
import type { TicketsFilters, TicketsOptions, TicketsViewData } from './tickets/tickets-types';
import { ticketsParams, type TicketsServerView, type TicketsUiQuery } from './tickets/tickets-query';
import type { WorkdayFilters, WorkdayOptions, WorkdayViewData } from './workday/workday-types';
import { workdayParams, type WorkdayServerView, type WorkdayUiQuery } from './workday/workday-query';
import type { TeamTodayData } from './team/team-types';
import type { TeamApprovalsData } from './team/team-approvals-types';
import type { ProductivityFilters, ProductivityOptions, ProductivityViewData } from './productivity/productivity-types';
import { productivityParams, type GapsPick, type ProductivityServerView, type ProductivityUiQuery } from './productivity/productivity-query';

export type WpTab = 'tickets' | 'workday' | 'productivity';

/** GET /work-analytics/access: what the signed-in person may see. */
export interface WorkAccess {
  workProductivity: { visible: boolean; scope: HrScopeKind; tabs: Record<WpTab, boolean> };
  team: { visible: boolean; scope: HrScopeKind };
}

/**
 * Every view's response. "not_built" views send the frame only; "ready" views
 * add the filters used, the filter options and the view's data (typed per page).
 */
export interface WorkView<T = unknown, F = unknown, O = unknown> {
  page: string;
  view: string;
  scope: { kind: 'COMPANY' | 'TEAM'; description: string; peopleInScope: number };
  timeZone: string;
  snapshotAt: string;
  definitionsVersion: string;
  state: 'not_built' | 'ready';
  filters?: F;
  options?: O;
  data?: T;
  kpis: unknown[];
  charts: unknown[];
  rows: unknown[];
}

export type TicketsView = WorkView<TicketsViewData, TicketsFilters, TicketsOptions>;
export type WorkdayView = WorkView<WorkdayViewData, WorkdayFilters, WorkdayOptions>;
export type TeamTodayView = WorkView<TeamTodayData>;
export type TeamApprovalsView = WorkView<TeamApprovalsData>;
export type ProductivityView = WorkView<ProductivityViewData, ProductivityFilters, ProductivityOptions>;

export const workApi = {
  getAccess: () => r<WorkAccess>(api.get('/work-analytics/access')),
  getWpView: (tab: WpTab, view: string) => r<WorkView>(api.get(`/work-analytics/${tab}/${view}`)),
  getTeamView: (view: string) => r<WorkView>(api.get(`/team-analytics/${view}`)),
  /** Team -> Today: attendance, workday and tickets for the viewer's team, from their own services. */
  getTeamToday: () => r<TeamTodayView>(api.get('/team-analytics/today')),
  /** Team -> Approvals and the "Waiting for me" cards: what the viewer can decide, from each deciding screen's own list. */
  getTeamApprovals: () => r<TeamApprovalsView>(api.get('/team-analytics/approvals')),
  /** One Tickets view (analytics | attention | people | reviews), worked out on the server for these filters. */
  getTicketsView: (view: TicketsServerView, query: TicketsUiQuery) =>
    r<TicketsView>(api.get(`/work-analytics/tickets/${view}`, { params: ticketsParams(query) })),
  /** The Work by person table as CSV (authenticated: a plain link would 401). */
  ticketsCsv: (query: TicketsUiQuery) =>
    r<Blob>(api.get('/work-analytics/tickets/people/export.csv', { params: ticketsParams(query), responseType: 'blob' })),
  /** One Workday view (overview | attention | people); page: the auto-closed list's page (attention). */
  getWorkdayView: (view: WorkdayServerView, query: WorkdayUiQuery, page = 1) =>
    r<WorkdayView>(api.get(`/work-analytics/workday/${view}`, { params: workdayParams(query, page) })),
  /** The Workday by person table as CSV (authenticated: a plain link would 401). */
  workdayCsv: (query: WorkdayUiQuery) =>
    r<Blob>(api.get('/work-analytics/workday/people/export.csv', { params: workdayParams(query), responseType: 'blob' })),
  /** One Productivity view (coverage | gaps | people). gaps: the tile picked and the page (25 rows a page). */
  getProductivityView: (view: ProductivityServerView, query: ProductivityUiQuery, gaps?: GapsPick) =>
    r<ProductivityView>(api.get(`/work-analytics/productivity/${view}`, { params: productivityParams(query, view === 'gaps' ? gaps : undefined) })),
  /** The Productivity by person table as CSV (authenticated: a plain link would 401). */
  productivityCsv: (query: ProductivityUiQuery) =>
    r<Blob>(api.get('/work-analytics/productivity/people/export.csv', { params: productivityParams(query), responseType: 'blob' })),
};

export const workKeys = {
  access: ['work-analytics', 'access'] as const,
  wpView: (tab: WpTab, view: string) => ['work-analytics', tab, view] as const,
  teamView: (view: string) => ['team-analytics', view] as const,
  ticketsView: (view: TicketsServerView, query: TicketsUiQuery) => ['work-analytics', 'tickets', view, ticketsParams(query)] as const,
  workdayView: (view: WorkdayServerView, query: WorkdayUiQuery, page = 1) => ['work-analytics', 'workday', view, workdayParams(query, page)] as const,
  productivityView: (view: ProductivityServerView, query: ProductivityUiQuery, gaps?: GapsPick) =>
    ['work-analytics', 'productivity', view, productivityParams(query, view === 'gaps' ? gaps : undefined)] as const,
};
