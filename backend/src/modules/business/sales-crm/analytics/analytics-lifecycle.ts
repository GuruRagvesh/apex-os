import { ANALYTICS_STAGES } from './analytics.constants';

export interface LifecycleMove {
  createdById: string;
  personName: string;
  actorDepartmentId: string | null;
  personDepartmentId: string | null;
  personDepartmentName: string | null;
  previousStage: string | null;
  newStage: string | null;
}

/** A11: who moved leads between which stages in the period. `departmentNames` resolves the actor department stored on each activity. */
export function computeLifecycle(input: { moves: LifecycleMove[]; departmentNames: Map<string, string>; filters: unknown }) {
  const transitions = new Map<string, number>();
  for (const move of input.moves) {
    if (!move.previousStage || !move.newStage) continue;
    const key = [
      move.createdById,
      move.personName,
      move.actorDepartmentId ?? move.personDepartmentId ?? '',
      input.departmentNames.get(move.actorDepartmentId ?? '') ?? move.personDepartmentName ?? '',
      move.previousStage,
      move.newStage,
    ].join('\u0000');
    transitions.set(key, (transitions.get(key) ?? 0) + 1);
  }
  const rows = [...transitions].map(([key, movementCount]) => {
    const [employeeId, employeeName, departmentId, departmentName, previousStage, newStage] = key.split('\u0000');
    return {
      employeeId,
      employeeName,
      departmentId,
      departmentName,
      previousStage,
      newStage,
      direction: ANALYTICS_STAGES.indexOf(newStage as never) >= ANALYTICS_STAGES.indexOf(previousStage as never) ? 'forward' : 'backward',
      movementCount,
    };
  });
  return { filters: input.filters, totalMovements: rows.reduce((sum, row) => sum + row.movementCount, 0), stages: [...ANALYTICS_STAGES], transitions: rows };
}
