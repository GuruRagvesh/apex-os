/**
 * Asset statuses for assets that have left the company. They stay in the
 * registry as a record, but they are not stock: they cannot be assigned,
 * picked on an asset form or linked to one.
 */
export const LEFT_COMPANY_STATUSES = ['RETURNED_TO_VENDOR', 'SCRAPPED'] as const;

export const hasLeftCompany = (status: string | null | undefined) =>
  (LEFT_COMPANY_STATUSES as readonly string[]).includes(String(status ?? '').toUpperCase());

/**
 * An open assignment whose record is unclear (the workbook contradicts
 * itself). It stays as it is, shown in red with a reminder, until HR confirms
 * what really happened.
 */
export const CHECK_WITH_HR = 'CHECK_WITH_HR';

export const leftCompanyMessage = (assetCode: string) =>
  `${assetCode} is no longer with the company (returned to the vendor or scrapped).`;
