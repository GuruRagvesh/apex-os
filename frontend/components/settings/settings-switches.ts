// Feature-switch controls are not shown in Settings (owner, sidebar v3, 14 Dec 2026): finished features
// are switched on, unfinished ones stay off in code. The controls' code stays; true shows them again.
// The Feature switches page is still opened by its address, for a Super Admin only:
// /settings?tab=feature-switches (it is in no menu). The Compliance "Rollout" block stays hidden.
// The switches themselves are unchanged: the server still reads them, and PATCH /feature-flags/:key and
// PUT /transitions/capabilities/:capability (Super Admin only) still change them.
export const SHOW_SWITCH_CONTROLS_IN_SETTINGS = false;
