// Sales CRM Requirements — frontend surface.
//
// The public surface: the hub (sourcing queue and fulfilled list), the requirement page and the individual screens. Routes mount
// these through thin adapters; the dialogs and the form are internal.

export { default as SourcingQueue } from "./screens/SourcingQueue";
export { default as RequirementDetail } from "./screens/RequirementDetail";
export { default as FulfilledRequirements } from "./screens/FulfilledRequirements";
export { default as RequirementsHub } from "./screens/RequirementsHub";
export { default as RequirementDetailPage } from "./screens/RequirementDetailPage";
