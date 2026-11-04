// Ported from the standalone CRM (backend/src/leads/dto/date-time.constants.ts).
export const ZONED_DATE_TIME_PATTERN = /T.*(?:Z|[+-]\d{2}:\d{2})$/;
export const ZONED_DATE_TIME_MESSAGE = 'must be an ISO date-time containing Z or an explicit UTC offset';
