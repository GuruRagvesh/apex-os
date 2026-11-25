// Sales CRM Clients — frontend surface.
//
// The two screens are the only views intended for outside consumption; the dialogs below them are internal and are
// deliberately not re-exported. `ClientRequirementEntry` is the hand-over to the Requirements slice: when a person
// starts a requirement for a client, only these ids travel (the Requirements slice builds the requirement itself).

export { default as ClientList } from './screens/ClientList';
export { default as ClientDetail } from './screens/ClientDetail';

export type { ClientRequirementEntry } from '@apex/sales-crm-shared';

export { initialsOf, uniqueLocations, formatMoney, isStaleRecordError } from './lib/client-view';
