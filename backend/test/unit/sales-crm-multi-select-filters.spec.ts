import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { filterList } from '../../src/modules/business/sales-crm/dashboard/team-dashboard.service';
import { TeamFilterQueryDto } from '../../src/modules/business/sales-crm/dashboard/dto/team-dashboard-query.dto';
import { LeadListQueryDto } from '../../src/modules/business/sales-crm/leads/dto/lead-list-query.dto';

/** 2026-12-09: the report and Leads page filters are multi-selects; several values travel in one parameter. */
describe('multi-select filters', () => {
  it('a comma-separated value is a list of distinct choices; empty is All', () => {
    expect(filterList('u1, u2,u1')).toEqual(['u1', 'u2']);
    expect(filterList('')).toBeNull();
    expect(filterList(undefined)).toBeNull();
  });

  it('the report filters accept several people, and refuse anything that is not a list of ids', () => {
    const ok = plainToInstance(TeamFilterQueryDto, { personId: 'u1,u2', stage: 'Cold,Level 3', source: 'Website,Referral' });
    expect(validateSync(ok)).toHaveLength(0);
    expect(validateSync(plainToInstance(TeamFilterQueryDto, { personId: 'u1;drop' }))).not.toHaveLength(0);
  });

  it('the Leads list accepts several owners (comma separated) and several sources (a JSON array)', () => {
    const dto = plainToInstance(LeadListQueryDto, { ownerIds: 'u1,u2', leadSources: JSON.stringify(['Website, Referral', 'LinkedIn']) });
    expect(validateSync(dto)).toHaveLength(0);
    expect(dto.ownerIds).toEqual(['u1', 'u2']);
    expect(dto.leadSources).toEqual(['Website, Referral', 'LinkedIn']);
    expect(validateSync(plainToInstance(LeadListQueryDto, { ownerIds: 'u1,bad id' }))).not.toHaveLength(0);
  });
});
