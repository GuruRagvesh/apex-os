/**
 * A part of a day as people write it: 0.5 -> "1/2", 8.666… -> "8 2/3".
 * Attendance cuts are thirds and halves, so a decimal would never be exact.
 */
export function dayAmount(days: number | null | undefined): string {
  if (days === null || days === undefined || !Number.isFinite(days)) return '—';
  const sixths = Math.round(days * 6);
  // Not a half, third or sixth (an old figure such as 0.25): two decimals.
  if (Math.abs(days * 6 - sixths) > 0.05) return String(Math.round(days * 100) / 100);
  const n = Math.abs(sixths);
  const whole = Math.floor(n / 6);
  const part = ['', '1/6', '1/3', '1/2', '2/3', '5/6'][n % 6];
  return `${sixths < 0 ? '-' : ''}${[whole || !part ? String(whole) : '', part].filter(Boolean).join(' ')}`;
}
