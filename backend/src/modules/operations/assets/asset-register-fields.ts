import { BadRequestException } from '@nestjs/common';

/**
 * The register fields added by migration 20261205133846_hr_assets_additive (Block 7
 * item 1): brand, model, serial, specs, warranty end, condition, company.
 *
 * The older text fields stay in use (Inventory, asset forms, exports read them), so
 * they keep being filled: brandModel from brand + model, modelNumber from model,
 * specification from specs. A request that sends one of them itself wins.
 *
 * Only fields the request sends are returned; empty text clears a field.
 */
export const ASSET_CONDITIONS = ['WORKING', 'DAMAGED'] as const;
/** The same list asset forms accept (asset-forms.service ENTITIES). */
export const ASSET_ENTITIES = ['Company', 'VRN', 'Dot & Dash'] as const;

export interface AssetSpecs {
  cpu: string | null;
  ramGb: number | null;
  storageGb: number | null;
  other: string | null;
}

export interface RegisterFields {
  brand?: string | null;
  model?: string | null;
  serialNumber?: string | null;
  specs?: AssetSpecs | null;
  warrantyEndsOn?: Date | null;
  condition?: string | null;
  entityName?: string | null;
  brandModel?: string;
  modelNumber?: string | null;
  specification?: string | null;
}

/**
 * The Add form asks CPU / RAM / storage for types marked hasSpecs. No type is marked
 * yet (marking them is a data change for the owner), so computers count meanwhile.
 */
const COMPUTER_TYPE = /LAPTOP|DESKTOP|^CPU$|COMPUTER|WORKSTATION/i;
export function specsApply(type: { name: string; hasSpecs: boolean } | null | undefined): boolean {
  return !!type && (type.hasSpecs || COMPUTER_TYPE.test(type.name));
}

const text = (value: unknown, max: number): string | null => {
  const v = typeof value === 'string' || typeof value === 'number' ? String(value).trim().replace(/\s+/g, ' ') : '';
  return v ? v.slice(0, max) : null;
};
const dateOnly = (value: unknown, label: string): Date | null => {
  if (value === null || value === undefined || value === '') return null;
  const s = String(value).slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || Number.isNaN(Date.parse(`${s}T00:00:00.000Z`))) throw new BadRequestException(`${label}: use a date like 2028-03-31.`);
  return new Date(`${s}T00:00:00.000Z`);
};
const whole = (value: unknown, label: string, max: number): number | null => {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1 || n > max) throw new BadRequestException(`${label} is a whole number from 1 to ${max}.`);
  return n;
};

function readSpecs(value: unknown): AssetSpecs | null {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value !== 'object' || Array.isArray(value)) throw new BadRequestException('Specs are CPU, RAM, storage and other.');
  const v = value as Record<string, unknown>;
  const specs: AssetSpecs = {
    cpu: text(v.cpu, 60),
    ramGb: whole(v.ramGb, 'RAM (GB)', 1024),
    storageGb: whole(v.storageGb, 'Storage (GB)', 100000),
    other: text(v.other, 200),
  };
  return Object.values(specs).some((x) => x !== null) ? specs : null;
}

/** "i5 · 16 GB RAM · 512 GB · Win 11", for the text specification and the item story. */
export function specsText(specs: AssetSpecs | null | undefined): string | null {
  if (!specs) return null;
  const parts = [specs.cpu, specs.ramGb ? `${specs.ramGb} GB RAM` : null, specs.storageGb ? `${specs.storageGb} GB` : null, specs.other].filter(Boolean);
  return parts.length ? parts.join(' · ') : null;
}

export function readRegisterFields(
  body: any,
  opts: { specsApply: boolean; current?: { brand: string | null; model: string | null } },
): RegisterFields {
  const b = body ?? {};
  const sent = (k: string) => b[k] !== undefined;
  const out: RegisterFields = {};
  if (sent('brand')) out.brand = text(b.brand, 60);
  if (sent('model')) out.model = text(b.model, 120);
  if (sent('serialNumber')) out.serialNumber = text(b.serialNumber, 120);
  if (sent('warrantyEndsOn')) out.warrantyEndsOn = dateOnly(b.warrantyEndsOn, 'Warranty ends');
  if (sent('condition')) {
    const c = text(b.condition, 20)?.toUpperCase() ?? null;
    if (c !== null && !(ASSET_CONDITIONS as readonly string[]).includes(c)) throw new BadRequestException('Condition is Working or Damaged.');
    out.condition = c;
  }
  if (sent('entityName')) {
    const e = text(b.entityName, 60);
    if (e !== null && !(ASSET_ENTITIES as readonly string[]).includes(e)) throw new BadRequestException(`Company is one of: ${ASSET_ENTITIES.join(', ')}.`);
    out.entityName = e;
  }
  if (sent('specs')) {
    const specs = readSpecs(b.specs);
    if (specs && !opts.specsApply) throw new BadRequestException('This type has no specs. Use Specification instead.');
    out.specs = specs;
    if (specs && !sent('specification')) out.specification = specsText(specs);
  }
  // The older text fields keep being filled.
  if ((sent('brand') || sent('model')) && !sent('brandModel')) {
    const brand = sent('brand') ? out.brand : opts.current?.brand ?? null;
    const model = sent('model') ? out.model : opts.current?.model ?? null;
    const joined = [brand, model].filter(Boolean).join(' ');
    if (joined) out.brandModel = joined.slice(0, 120);
  }
  if (sent('model') && !sent('modelNumber') && out.model) out.modelNumber = out.model;
  return out;
}

/** The company an item belongs to: as saved, else as asset forms derive it (owned: Company; rented: the vendor's entity). */
export function entityOf(asset: { entityName?: string | null; ownership: string; vendorName: string | null }): string | null {
  if (asset.entityName) return asset.entityName;
  if (String(asset.ownership).toUpperCase() !== 'RENTED') return 'Company';
  if (asset.vendorName === 'DAD') return 'Dot & Dash';
  if (asset.vendorName === 'VRN') return 'VRN';
  return null;
}
