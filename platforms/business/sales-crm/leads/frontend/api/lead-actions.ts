// Sales CRM — request bodies for the Leads actions (pure functions, no I/O).
//
// Follow-up dates in the forms are calendar dates and times the person typed
// in India Standard Time (the workspace's time zone, +05:30, no daylight
// saving). The server wants a zoned instant, so they are joined here, once.

import { Activity } from "@apex/sales-crm-shared";
import { REQUIREMENT_CAPTURE_FIELD_KEYS } from "../../shared/types/stage-forms";

const IST_OFFSET = "+05:30";

/** "2026-11-05" + "10:30" -> "2026-11-05T10:30:00+05:30" (date only: 09:00, the form default). */
export function istInstant(date: string, time?: string): string {
  return `${date}T${time && time.trim() ? time.trim() : "09:00"}:00${IST_OFFSET}`;
}

/**
 * Empty values are dropped. The requirement-capture fields travel only together with a non-blank title (the server creates the
 * requirement from the title; details, a priority or a fulfilment owner without one are ignored by it, so they are not sent).
 */
export function cleanStageDetails(details?: Record<string, string>): Record<string, string> | undefined {
  if (!details) return undefined;
  const capture = new Set<string>(REQUIREMENT_CAPTURE_FIELD_KEYS);
  const hasTitle = typeof details.requirementTitle === "string" && details.requirementTitle.trim() !== "";
  const kept = Object.fromEntries(
    Object.entries(details)
      .filter(([key, value]) => (hasTitle || !capture.has(key)) && typeof value === "string" && value.trim() !== "")
      .map(([key, value]) => [key, capture.has(key) ? value.trim() : value]),
  );
  return Object.keys(kept).length ? kept : undefined;
}

export interface StageChangeBody {
  stage: string;
  comment: string;
  stageDetails?: Record<string, string>;
  followupDueAt?: string;
  followupNote?: string;
  stageChangeRequestId: string;
  /** The stage the person was looking at; the server answers 409 if the lead has moved since. */
  expectedStage?: string;
  /** When the stage changed (the Date & time picker); omitted while the picker was left on "now". */
  occurredAt?: string;
}

/**
 * The stage-change body from what the activity modal produced. `requestId` is
 * created when the modal opens and reused on every retry, so a double click or
 * a retried request is one stage change on the server.
 */
export function buildStageChangeBody(activity: Activity, requestId: string, expectedStage?: string): StageChangeBody {
  return {
    stage: activity.stage,
    expectedStage,
    comment: activity.comment,
    stageDetails: cleanStageDetails(activity.stageDetails),
    followupDueAt: activity.followupDate ? istInstant(activity.followupDate, activity.followupTime) : undefined,
    followupNote: activity.followupNote || undefined,
    stageChangeRequestId: requestId,
    occurredAt: activity.occurredAt,
  };
}

/**
 * An ordinary activity (call, email, meeting…), optionally with a scheduled follow-up. `occurredAt` is sent only when the
 * person moved the Date & time picker; otherwise the server stamps its own clock (a fast browser clock can never make a
 * "now" activity look like a past one).
 */
export function buildActivityBody(activity: Activity) {
  return {
    activityType: activity.activityType,
    comment: activity.comment,
    occurredAt: activity.occurredAt,
    followupDueAt: activity.followupDate && activity.followupTime ? istInstant(activity.followupDate, activity.followupTime) : undefined,
    followupType: activity.followupDate && activity.followupTime ? activity.activityType : undefined,
    followupNote: activity.followupNote || undefined,
  };
}

export interface CallLogInput {
  phoneUsed: string;
  callOutcome: "Connected" | "Not answered" | "Busy" | "Invalid number" | "Callback requested" | "Not interested" | "Converted to meeting";
  durationMinutes: number;
  notes: string;
  followupDate?: string;
  followupTime?: string;
  nextAction?: string;
  /** When the call happened (the Date & time picker); omitted while the picker was left on "now". */
  occurredAt?: string;
}

export function buildCallLogBody(call: CallLogInput) {
  return {
    phoneUsed: call.phoneUsed,
    callOutcome: call.callOutcome,
    durationMinutes: call.durationMinutes,
    notes: call.notes,
    followupDueAt: call.followupDate && call.followupTime ? istInstant(call.followupDate, call.followupTime) : undefined,
    nextAction: call.nextAction || undefined,
    occurredAt: call.occurredAt,
  };
}
