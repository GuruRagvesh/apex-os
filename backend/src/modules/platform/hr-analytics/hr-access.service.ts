import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service';
import { FeatureFlagsService } from '../feature-flags/feature-flags.service';
import type { FeatureFlag, FeatureFlagMap } from '../feature-flags/feature-flags.definitions';
import { HrScopeService, type HrScope, type HrScopeKind } from './hr-scope.service';

export const HR_TABS = ['people', 'attendance', 'assets'] as const;
export type HrTab = (typeof HR_TABS)[number];

const TAB_FLAG: Record<HrTab, FeatureFlag> = {
  people: 'analytics.hrManagement.people',
  attendance: 'analytics.hrManagement.attendance',
  assets: 'analytics.hrManagement.assets',
};

export interface HrAccessView {
  /** Show "HR Management" in the sidebar. */
  visible: boolean;
  scope: HrScopeKind;
  tabs: Record<HrTab, boolean>;
  selfService: { myAssets: boolean };
  /** analytics.hrManagement is on: the pages it replaces leave the sidebar and redirect (Inventory: see retireInventory). */
  retireOldPages: boolean;
  /**
   * Inventory Management retires only when analytics.hrManagement AND
   * analytics.hrManagement.assets are both on (owner decision, 7 Dec 2026):
   * until the Assets tab is live, Inventory stays in the sidebar and is not redirected.
   * Company-wide switches, not the viewer's own tab access.
   */
  retireInventory: boolean;
}

export interface HrTabView {
  tab: HrTab;
  scope: Exclude<HrScopeKind, 'NONE'>;
  /** People the viewer's scope covers, counted on the server (proof of scope until the tab is built). */
  peopleInScope: number;
}

/**
 * Tabs that need COMPANY scope. Assets: managers and team leads do not see it
 * until the manager step of the Assets schema proposal is approved (owner, 5 Dec).
 */
const COMPANY_ONLY_TABS: readonly HrTab[] = ['assets'];

const isTab = (value: unknown): value is HrTab => typeof value === 'string' && (HR_TABS as readonly string[]).includes(value);

/**
 * What a signed-in user may see of HR Management, from the switches and the
 * scope. A tab is on only when `analytics.hrManagement` AND its own switch are
 * on, and the viewer's scope is COMPANY or TEAM. With every switch off (the
 * default) nothing shows and the tab endpoints answer 404, as if they did not
 * exist. Reads only.
 */
@Injectable()
export class HrAccessService {
  constructor(
    private readonly flags: FeatureFlagsService,
    private readonly scope: HrScopeService,
    private readonly prisma: PrismaService,
  ) {}

  async access(viewer: any): Promise<HrAccessView> {
    const flags = await this.flags.getAll();
    const kind = this.scope.kindOf(viewer);
    const tabs = Object.fromEntries(HR_TABS.map((t) => [t, this.tabOn(flags, t) && kind !== 'NONE' && (kind === 'COMPANY' || !COMPANY_ONLY_TABS.includes(t))])) as Record<HrTab, boolean>;
    return {
      visible: HR_TABS.some((t) => tabs[t]),
      scope: kind,
      tabs,
      selfService: { myAssets: flags['selfService.myAssets'] },
      retireOldPages: flags['analytics.hrManagement'] === true,
      retireInventory: flags['analytics.hrManagement'] === true && flags['analytics.hrManagement.assets'] === true,
    };
  }

  async tab(viewer: any, tab: HrTab): Promise<HrTabView> {
    const scope = await this.assertTab(viewer, tab);
    const peopleInScope = await this.prisma.user.count({ where: this.scope.userWhere(scope) });
    return { tab, scope: scope.kind, peopleInScope };
  }

  /**
   * The gate every HR Management tab endpoint passes first: 404 while the tab
   * is switched off (as if it did not exist), 403 for employees and interns,
   * otherwise the viewer's scope.
   */
  async assertTab(viewer: any, tab: HrTab): Promise<Exclude<HrScope, { kind: 'NONE' }>> {
    if (!isTab(tab)) throw new NotFoundException();
    const flags = await this.flags.getAll();
    if (!this.tabOn(flags, tab)) throw new NotFoundException();
    const scope = await this.scope.resolve(viewer);
    if (scope.kind === 'NONE') throw new ForbiddenException('HR Management is for team leads, managers, HR and admins.');
    if (scope.kind !== 'COMPANY' && COMPANY_ONLY_TABS.includes(tab)) throw new ForbiddenException('Assets is for HR and admins until the manager step is approved.');
    return scope;
  }

  private tabOn(flags: FeatureFlagMap, tab: HrTab): boolean {
    return flags['analytics.hrManagement'] === true && flags[TAB_FLAG[tab]] === true;
  }
}
