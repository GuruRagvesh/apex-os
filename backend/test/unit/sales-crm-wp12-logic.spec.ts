import 'reflect-metadata';
import { readFileSync, readdirSync } from 'fs';
import { join } from 'path';
import { newRequirementCode, REQUIREMENT_CODE_PATTERN } from '../../src/modules/business/sales-crm/requirements/requirement-code';
import { isoDate } from '../../src/modules/business/sales-crm/requirements/requirement-dates';
import { FULFILLED_REQUIREMENT_STATUSES, REQUIREMENT_STATUSES } from '../../src/modules/business/sales-crm/requirements/requirement.constants';

describe('WP-12 requirement code generator (D12-7)', () => {
  it('has the REQ- prefix, eight characters of the 32-letter alphabet, and never ambiguous letters', () => {
    for (let i = 0; i < 500; i += 1) {
      const code = newRequirementCode();
      expect(code).toMatch(REQUIREMENT_CODE_PATTERN);
      expect(code.slice(4)).not.toMatch(/[ILOU]/);
    }
  });

  it('does not collide across 20,000 draws and is not derived from time or sequence', () => {
    const seen = new Set<string>();
    for (let i = 0; i < 20000; i += 1) seen.add(newRequirementCode());
    expect(seen.size).toBe(20000);
    const first = newRequirementCode();
    const second = newRequirementCode();
    expect(first.slice(0, 8)).not.toBe(second.slice(0, 8));
  });

  it('draws from a CSPRNG, not Math.random', () => {
    const source = readFileSync(join(__dirname, '../../src/modules/business/sales-crm/requirements/requirement-code.ts'), 'utf8');
    expect(source).toContain("from 'crypto'");
    expect(source).not.toMatch(/Math\.random|Date\.now/);
  });
});

describe('WP-12 constants and helpers', () => {
  it('the status list is the 14 database values and the fulfilled list is a subset', () => {
    expect(REQUIREMENT_STATUSES).toHaveLength(14);
    for (const status of FULFILLED_REQUIREMENT_STATUSES) expect(REQUIREMENT_STATUSES).toContain(status);
  });

  it('isoDate returns the calendar date or undefined', () => {
    expect(isoDate(new Date('2026-11-05T00:00:00.000Z'))).toBe('2026-11-05');
    expect(isoDate('2026-11-05')).toBe('2026-11-05');
    expect(isoDate(null)).toBeUndefined();
    expect(isoDate('nope')).toBeUndefined();
  });
});

describe('WP-12 source rules (requirements module)', () => {
  const dir = join(__dirname, '../../src/modules/business/sales-crm/requirements');
  const files = readdirSync(dir, { recursive: true } as any).map(String).filter((f) => f.endsWith('.ts')).map((f) => join(dir, f));

  it('never reads a role name: authority is actions, relationships and scope (D12-11)', () => {
    for (const file of files) {
      const source = readFileSync(file, 'utf8');
      expect({ file, hit: /\.role\b|Role\.|roleName|['"]ADMIN['"]|SUPER_ADMIN|MANAGER/.test(source) }).toEqual({ file, hit: false });
    }
  });

  it('touches no storage: the requirements module only holds the pure file rules; storage is called from the sourcing file service', () => {
    for (const file of files) {
      const source = readFileSync(file, 'utf8');
      expect({ file, hit: /UploadsService|storeCrmFile|readCrmFile|discardCrmFile|cloudinary|SalesCrmFileService/i.test(source.replace(/CLOUDINARY_AUTHENTICATED/g, '')) }).toEqual({ file, hit: false });
      // The file rules are pure (bytes in, verdict out): no framework storage, no network.
      if (file.endsWith('requirement-file.rules.ts')) expect({ file, hit: /fetch\(|axios|from 'cloudinary'|PrismaService/.test(source) }).toEqual({ file, hit: false });
    }
  });

  it('has no delete of a requirement and never imports client or trainer services (WP-13 owns them)', () => {
    for (const file of files) {
      const source = readFileSync(file, 'utf8');
      expect({ file, hit: /requirement\.delete\(|\.deleteMany\(\{ where: \{ id/.test(source) }).toEqual({ file, hit: false });
      expect({ file, hit: /clients\.service|trainers\.service|ClientsService|TrainersService/.test(source) }).toEqual({ file, hit: false });
    }
  });
});
