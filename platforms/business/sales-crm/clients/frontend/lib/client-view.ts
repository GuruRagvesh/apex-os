// Sales CRM Clients — view helpers (WP-13). The formatting and form helpers shared with Trainers live in
// @apex/sales-crm-shared/lib/crm-format; this file only adds what is specific to clients and keeps the
// locations vocabulary the screens use.

import type { ClientContact } from "@apex/sales-crm-shared";

export {
  initialsOf,
  formatDate,
  formatDateTime,
  formatMoney,
  istInstant,
  localToday,
  isStaleRecordError,
  duplicateField,
  newRequestKey,
  isEmail,
  isWebAddress,
  blankToUndefined,
  personName,
  uniqueList as uniqueLocations,
  parseList as parseLocations,
  listText as locationsText,
} from "@apex/sales-crm-shared/lib/crm-format";

export function contactName(contact: Pick<ClientContact, "firstName" | "lastName"> | null | undefined): string {
  return contact ? `${contact.firstName} ${contact.lastName}`.trim() : "";
}
