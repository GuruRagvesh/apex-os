import { CRM_PERSON } from '../common/sales-crm-person';
/** Owner columns returned with every lead (same select the existing routes used). */
export const LEAD_OWNER_INCLUDE = { owner: { select: { id: true, name: true, email: true, avatar: true, salesCrmMember: { select: { displayName: true } } } } };

const CREATED_BY = CRM_PERSON;
const VOICE_NOTE_FILE = { select: { id: true, fileName: true, mimeType: true, sizeBytes: true } };

/**
 * Only the caller's own live grant is loaded: it is enough to know whether the
 * caller is a former owner, and it exposes nobody else's access.
 */
export function leadAccessInclude(user: any) {
  return { accessGrants: { where: { userId: user?.id ?? '', revokedAt: null }, select: { userId: true, revokedAt: true } } };
}

export function leadDetailInclude(user: any) {
  return {
    ...LEAD_OWNER_INCLUDE,
    ...leadAccessInclude(user),
    phones: { select: { type: true, normalizedPhone: true } },
    activities: { orderBy: { occurredAt: 'desc' as const }, include: { createdBy: CREATED_BY } },
    followups: { orderBy: { createdAt: 'desc' as const }, include: { createdBy: CREATED_BY, voiceNoteFile: VOICE_NOTE_FILE } },
    notes: { orderBy: { createdAt: 'desc' as const }, include: { createdBy: CREATED_BY } },
    requirements: { orderBy: { createdAt: 'desc' as const }, include: { owner: CREATED_BY } },
    deals: { orderBy: { createdAt: 'desc' as const } },
  };
}

export function leadListInclude(user: any) {
  return { ...LEAD_OWNER_INCLUDE, ...leadAccessInclude(user) };
}
