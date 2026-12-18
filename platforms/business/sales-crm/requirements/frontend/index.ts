// Sales CRM Requirements — frontend surface.
//
// The public surface: the hub (sourcing queue and fulfilled list), the requirement page, the individual screens, and the
// client-page "New requirement" dialog. Routes mount these through thin adapters; the dialogs and the form are internal.

export { default as SourcingQueue } from "./screens/SourcingQueue";
export { default as RequirementDetail } from "./screens/RequirementDetail";
export { default as FulfilledRequirements } from "./screens/FulfilledRequirements";
export { default as RequirementsHub } from "./screens/RequirementsHub";
export { default as RequirementDetailPage } from "./screens/RequirementDetailPage";
export { default as NewRequirementDialog } from "./components/NewRequirementDialog";
export { default as RequirementForm, type RequirementDraftHandle } from "./components/RequirementForm";
