/** One line for an entry of the project's event log. */
const PROJECT_UPDATES: Record<string, (metadata: any) => string> = {
  ARCHIVED: () => 'archived the project',
  RESTORED: () => 'restored the project',
  STAGE_CREATED: (m) => `added stage "${m.stageName ?? ''}"`,
  STAGE_DELETED: (m) => `removed stage "${m.stageName ?? ''}"`,
  LINKS_CHANGED: () => 'changed the linked client or deal',
  NOTE_DELETED: () => 'deleted a note',
  DECISION_DELETED: () => 'deleted a decision',
  FILE_DELETED: () => 'deleted a file',
};

export function describeEvent(ev: any): string {
  const say = ev.action === 'PROJECT_UPDATED' ? PROJECT_UPDATES[ev.metadata?.action] : undefined;
  return say ? say(ev.metadata) : String(ev.action ?? '').toLowerCase().replace(/_/g, ' ');
}
