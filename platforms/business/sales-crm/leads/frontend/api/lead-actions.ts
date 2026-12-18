// Sales CRM — request bodies for the Leads actions (pure functions, no I/O).
//
// Follow-up dates in the forms are calendar dates and times the person typed
// in India Standard Time (the workspace's time zone, +05:30, no daylight
// saving). The server wants a zoned instant, so they are joined here, once.

import { Activity, type LeadRequirementInput } from "@apex/sales-crm-shared";

const IST_OFFSET = "+05:30";

/** "2026-11-05" + "10:30" -> "2026-11-05T10:30:00+05:30" (date only: 09:00, the form default). */
export function istInstant(date: string, time?: string): string {
  return `${date}T${time && time.trim() ? time.trim() : "09:00"}:00${IST_OFFSET}`;
}

/** Empty values are dropped. */
export function cleanStageDetails(details?: Record<string, string>): Record<string, string> | undefined {
  if (!details) return undefined;
  const kept = Object.fromEntries(Object.entries(details).filter(([, value]) => typeof value === "string" && value.trim() !== ""));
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
  /** Requirements created together with the stage change (Level 3(A), 4(A) and 6). */
  requirements?: LeadRequirementInput[];
}

/**
 * The stage-change body from what the activity modal produced. `requestId` is
 * created when the modal opens and reused on every retry, so a double click or
 * a retried request is one stage change on the server.
 */
export function buildStageChangeBody(activity: Activity, requestId: string, expectedStage?: string, requirements?: LeadRequirementInput[]): StageChangeBody {
  return {
    stage: activity.stage,
    expectedStage,
    comment: activity.comment,
    stageDetails: cleanStageDetails(activity.stageDetails),
    followupDueAt: activity.followupDate ? istInstant(activity.followupDate, activity.followupTime) : undefined,
    followupNote: activity.followupNote || undefined,
    stageChangeRequestId: requestId,
    ...(requirements?.length ? { requirements } : {}),
  };
}

const COMMENT_MAX = 5000;

/** The activity text of a stage that has no comment box but adds requirements. */
export function requirementsStageComment(stageTitle: string, requirements: ReadonlyArray<{ title: string }>): string {
  if (!requirements.length) return `Stage changed to ${stageTitle}`;
  const label = requirements.length === 1 ? "Requirement added" : `${requirements.length} requirements added`;
  return `${label}: ${requirements.map((item) => item.title).join(", ")}`.slice(0, COMMENT_MAX);
}

export const MEETING_SET = "Meeting Set";

/** An ordinary activity (call, email, meeting…), optionally with a scheduled follow-up. */
export function buildActivityBody(activity: Activity) {
  return {
    activityType: activity.activityType,
    comment: activity.comment,
    occurredAt: activity.dateTime,
    followupDueAt: activity.followupDate && activity.followupTime ? istInstant(activity.followupDate, activity.followupTime) : undefined,
    // "Meeting Set" (2026-12-11) schedules a meeting: its follow-up is a Meeting, so it shows under Meetings Scheduled on that day.
    followupType: activity.followupDate && activity.followupTime ? (activity.activityType === MEETING_SET ? "Meeting" : activity.activityType) : undefined,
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
}

export function buildCallLogBody(call: CallLogInput) {
  return {
    phoneUsed: call.phoneUsed,
    callOutcome: call.callOutcome,
    durationMinutes: call.durationMinutes,
    notes: call.notes,
    followupDueAt: call.followupDate && call.followupTime ? istInstant(call.followupDate, call.followupTime) : undefined,
    nextAction: call.nextAction || undefined,
  };
}
