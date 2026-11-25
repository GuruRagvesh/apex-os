/**
 * Read ports through which client and trainer detail reach requirements. WP-13 owns the ports; WP-12 owns the
 * requirement visibility policy and replaces the default provider (`SalesCrmRequirementReadDefaultProvider`)
 * by providing these two tokens itself. Clients and Trainers never query requirements anywhere else, so there
 * is exactly one place where "which requirements may this person see" is decided.
 */

export const CLIENT_REQUIREMENTS_READER = Symbol('SALES_CRM_CLIENT_REQUIREMENTS_READER');
export const TRAINER_REQUIREMENTS_READER = Symbol('SALES_CRM_TRAINER_REQUIREMENTS_READER');

export interface RequirementPageQuery {
  page: number;
  pageSize: number;
  search?: string;
}

export interface RequirementPage<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

/** A requirement as a client or trainer page shows it. Budgets and rates are never part of this shape. */
export interface RequirementSummaryRow {
  id: string;
  code: string | null;
  title: string;
  status: string;
  clientId: string | null;
  clientName: string | null;
  ownerId: string | null;
  ownerName: string | null;
  createdAt: Date;
}

/** A requirement a trainer is mapped to; `mappingStatus` is the trainer's state on it. */
export interface TrainerRequirementRow extends RequirementSummaryRow {
  mappingStatus: string;
}

export interface ClientRequirementsReader {
  /** Requirements of one client that `actor` may view. */
  listForClient(clientId: string, actor: any, query: RequirementPageQuery): Promise<RequirementPage<RequirementSummaryRow>>;
  /** How many requirements `actor` may view for each of the given clients (missing ids count 0). */
  countsForClients(actor: any, clientIds: string[]): Promise<Record<string, number>>;
  /** Figures for the client list stat strip, over what `actor` may view. */
  summary(actor: any): Promise<{ totalRequirements: number; repeatClients: number }>;
}

export interface TrainerRequirementsReader {
  /** Requirements a trainer is mapped to that `actor` may view. */
  listForTrainer(trainerId: string, actor: any, query: RequirementPageQuery): Promise<RequirementPage<TrainerRequirementRow>>;
  /** Whether `actor` may view this requirement (used before a trainer feedback is tied to it). Unknown ids are `false`. */
  canView(requirementId: string, actor: any): Promise<boolean>;
}
