import { createHash } from 'crypto';
import type { JsonValue, SnapshotManifest, ApprovedMapsDocument } from './contracts';

function normalize(value: JsonValue): JsonValue {
  if (Array.isArray(value)) return value.map(normalize);
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).sort().map((key) => [key, normalize(value[key])])) as JsonValue;
  }
  if (typeof value === 'number' && !Number.isFinite(value)) throw new Error('Non-finite JSON number');
  return value;
}
export function canonicalJson(value: JsonValue): string {
  return JSON.stringify(normalize(value));
}

export function sha256(value: string | Buffer): string {
  return createHash('sha256').update(value).digest('hex');
}

export function snapshotFingerprint(manifest: Omit<SnapshotManifest, 'snapshotSha256'> | SnapshotManifest): string {
  const payload = { ...(manifest as SnapshotManifest) } as Partial<SnapshotManifest>;
  delete payload.snapshotSha256;
  return sha256(canonicalJson(payload as unknown as JsonValue));
}

export function mapsFingerprint(document: Omit<ApprovedMapsDocument, 'mapsSha256'> | ApprovedMapsDocument): string {
  const payload = { ...(document as ApprovedMapsDocument) } as Partial<ApprovedMapsDocument>;
  delete payload.mapsSha256;
  return sha256(canonicalJson(payload as unknown as JsonValue));
}

export function hashOpaque(value: string): string {
  return sha256(`sales-crm-migration:v1:${value}`);
}
