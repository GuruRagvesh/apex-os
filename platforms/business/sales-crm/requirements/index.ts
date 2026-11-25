// Sales CRM Requirements — component public entry point.
//
// This is the ONLY path other components, platforms or apps may import from.
// Reaching into ./frontend/** or any internal file across a component boundary
// is a boundary violation — see docs/architecture/PUBLIC_API_CONVENTIONS.md.
//
// The backend (controllers, services, access policy, sourcing) lives in
// backend/src/modules/business/sales-crm/requirements and .../sourcing.

export * from './frontend';
