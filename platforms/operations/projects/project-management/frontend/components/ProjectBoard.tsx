'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { DndContext, DragOverlay, PointerSensor, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core';
import { ticketsApi } from '@apex/operations-tickets-lifecycle/api';
import { CardContent, DroppableColumn, KANBAN_COLUMNS } from '@apex/operations-tickets-lifecycle/screens/KanbanScreen';
import { cn, pageScale } from '@apex/shared-utilities';
import toast from 'react-hot-toast';
import { projectsApi } from '../api';
import type { ProjectStage } from '../api/projects-api';
import { BTN_MD, BTN_OUTLINE, BTN_PRIMARY, BTN_SM, BTN_TEXT, Box, BoxHead, FIELD_LABEL, INPUT, Popup } from '../screens/project-ui';
import { Empty, TabState } from './tab-state';

type GroupBy = 'status' | 'stage';
type Lane = { key: string; title: string; heading?: string };
const NO_STAGE = 'none';
const NO_STAGES: ProjectStage[] = [];
const VIEWS: Array<[GroupBy, string]> = [['status', 'By status'], ['stage', 'By stage']];
const STATUS_LANES: Lane[] = KANBAN_COLUMNS.map(({ key, title }) => ({ key, title }));

/** The project's tickets as a board. The cards and lanes are the Kanban page's own; the server decides every move. */
export function ProjectBoard({ projectId, tickets, user, canEdit, readOnly, newTicketHref }: { projectId: string; tickets: any[]; user: any; canEdit: boolean; readOnly: boolean; newTicketHref: string }) {
  const qc = useQueryClient();
  const [groupBy, setGroupBy] = useState<GroupBy>('status');
  const [managing, setManaging] = useState(false);
  const [moved, setMoved] = useState<Record<string, string>>({});
  const [dragging, setDragging] = useState<any>(null);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 8 } }));
  const stagesQuery = useQuery({ queryKey: ['project-stages', projectId], queryFn: () => projectsApi.stages(projectId) });
  const stages = stagesQuery.data ?? NO_STAGES;

  const byStage = groupBy === 'stage';
  const lanes: Lane[] = byStage
    ? [{ key: NO_STAGE, title: 'No stage', heading: 'No stage' }, ...stages.map((s) => ({ key: s.id, title: s.name, heading: s.name }))]
    : STATUS_LANES;
  const homeLane = (t: any): string => (byStage ? t.projectStageId ?? NO_STAGE : t.status === 'CLOSED' ? 'DONE' : t.status);
  const laneOf = (t: any) => moved[t.id] ?? homeLane(t);
  // Waiting for approval to be created: not on the board yet, as on the Kanban page.
  const onBoard = tickets.filter((t) => t.status !== 'PENDING_APPROVAL');

  const move = useMutation({
    mutationFn: ({ id, to }: { id: string; to: string }) => (byStage ? projectsApi.setTicketStage(projectId, id, to === NO_STAGE ? null : to) : ticketsApi.updateStatus(id, to)),
    onError: (err: any) => { toast.error(err?.message ?? 'The ticket could not be moved'); },
    onSettled: async (_d, _e, { id }) => {
      await Promise.all([['project', projectId], ['project-space', projectId], ['project-stages', projectId], ['project-timeline', projectId], ['tickets'], ['kanban'], ['my-work'], ['active-timer']]
        .map((queryKey) => qc.invalidateQueries({ queryKey })));
      setMoved(({ [id]: _done, ...rest }) => rest);
    },
  });
  // Only what the buttons offer; the server checks every move again.
  const canMove = (t: any) => !readOnly && (t.status !== 'CLOSED') && (canEdit || t.createdById === user?.id || t.assignedToId === user?.id);
  const go = (id: string, to: string | undefined) => {
    const ticket = onBoard.find((t) => t.id === id);
    if (!ticket || !to || to === laneOf(ticket)) return;
    if (!canMove(ticket)) { toast.error('You do not have permission to move this ticket'); return; }
    setMoved((m) => ({ ...m, [id]: to }));
    move.mutate({ id, to });
  };
  const beside = (key: string, step: number) => lanes[lanes.findIndex((l) => l.key === key) + step]?.key ?? null;

  return (
    <Box>
      <BoxHead title="Board">
        <div className="flex flex-wrap items-center gap-2">
          <div role="tablist" aria-label="Group the board" className="inv-chips">
            {VIEWS.map(([value, label]) => (
              <button key={value} type="button" role="tab" aria-selected={groupBy === value} className="inv-chip" onClick={() => { setMoved({}); setGroupBy(value); }}>{label}</button>
            ))}
          </div>
          {byStage && canEdit && !readOnly && <button type="button" className={cn(BTN_OUTLINE, BTN_SM)} onClick={() => setManaging(true)}>Edit stages</button>}
        </div>
      </BoxHead>
      {managing && <StagesDialog projectId={projectId} stages={stages} onClose={() => setManaging(false)} />}
      <TabState query={byStage ? stagesQuery : { isPending: false, isError: false, refetch: () => undefined }} what="stages">{() => (byStage && stages.length === 0
        ? <Empty>{canEdit && !readOnly ? 'No stages yet. Add them with "Edit stages".' : 'No stages yet'}</Empty>
        : (
          <DndContext
            sensors={sensors}
            onDragStart={(e) => setDragging(e.active.data.current?.ticket ?? null)}
            onDragCancel={() => setDragging(null)}
            onDragEnd={({ active, over }: DragEndEvent) => { setDragging(null); if (over) go(String(active.id), String(over.id)); }}
          >
            <div className="mt-3 overflow-x-auto pb-2" role="region" aria-label="Project board" tabIndex={0}>
              <div className="grid items-start gap-4" style={{ gridTemplateColumns: `repeat(${lanes.length}, minmax(15rem, 1fr))` }}>
                {lanes.map((lane) => (
                  <DroppableColumn
                    key={lane.key}
                    col={lane}
                    heading={lane.heading}
                    laneTitle={(key) => lanes.find((l) => l.key === key)?.title ?? key}
                    newTicketHref={newTicketHref}
                    tickets={onBoard.filter((t) => laneOf(t) === lane.key)}
                    pendingIds={new Set(Object.keys(moved))}
                    canMoveCard={canMove}
                    getPrevStatus={(key) => beside(key, -1)}
                    getNextStatus={(key) => beside(key, 1)}
                    onMovePrev={(id) => go(id, beside(lane.key, -1) ?? undefined)}
                    onMoveNext={(id) => go(id, beside(lane.key, 1) ?? undefined)}
                  />
                ))}
              </div>
            </div>
            <div style={{ zoom: 1 / pageScale() }}>
              <DragOverlay>{dragging && <div style={{ zoom: pageScale() }}><CardContent ticket={dragging} /></div>}</DragOverlay>
            </div>
          </DndContext>
        ))}</TabState>
    </Box>
  );
}

function StagesDialog({ projectId, stages, onClose }: { projectId: string; stages: ProjectStage[]; onClose: () => void }) {
  const qc = useQueryClient();
  const [name, setName] = useState('');
  const change = useMutation({
    mutationFn: (run: () => Promise<unknown>) => run(),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['project-stages', projectId] }),
    onError: (err: any) => { toast.error(err?.message ?? 'The stage could not be saved'); },
  });
  const add = () => { if (name.trim()) change.mutate(() => projectsApi.addStage(projectId, name.trim()), { onSuccess: () => setName('') }); };
  return (
    <Popup title="Stages" titleId="project-stages-title" onClose={onClose} maxWidth={440} footer={<button type="button" onClick={onClose} className={cn(BTN_OUTLINE, BTN_MD)}>Close</button>}>
      {stages.length > 0 && (
        <ul className="m-0 list-none space-y-2 p-0">
          {stages.map((s) => (
            <li key={s.id} className="flex items-center gap-2">
              <input className={INPUT} defaultValue={s.name} aria-label={`Name of stage ${s.name}`} onBlur={(e) => {
                const next = e.target.value.trim();
                if (next && next !== s.name) change.mutate(() => projectsApi.renameStage(projectId, s.id, next));
                else e.target.value = s.name;
              }} />
              <button type="button" className={BTN_TEXT} disabled={change.isPending || s._count.tickets > 0} title={s._count.tickets > 0 ? 'Move its tickets to another stage first' : undefined}
                aria-label={`Delete stage ${s.name}`} onClick={() => change.mutate(() => projectsApi.deleteStage(projectId, s.id))}>Delete</button>
            </li>
          ))}
        </ul>
      )}
      <form onSubmit={(e) => { e.preventDefault(); add(); }}>
        <label className={FIELD_LABEL} htmlFor="new-stage">New stage</label>
        <div className="flex gap-2">
          <input id="new-stage" className={INPUT} value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
          <button type="submit" disabled={!name.trim() || change.isPending} className={cn(BTN_PRIMARY, BTN_MD)}>Add</button>
        </div>
      </form>
    </Popup>
  );
}
