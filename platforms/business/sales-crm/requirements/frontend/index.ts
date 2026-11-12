// Sales CRM Requirements — frontend surface.
//
// The three screens are the views intended for outside consumption; the dialogs and the form below them are internal.
// The routes that mount these screens, the client "New requirement" button and the Leads stage-capture control are
// activated in a later slice; nothing here mounts itself.

export { default as SourcingQueue } from "./screens/SourcingQueue";
export { default as RequirementDetail } from "./screens/RequirementDetail";
export { default as FulfilledRequirements } from "./screens/FulfilledRequirements";
