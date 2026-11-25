/**
 * The one visible form of a protected value: a fixed mask, never sized to the real value (the real value never reaches the
 * browser). The accessible name says what it is; nothing about the value goes into a title, label or attribute.
 */
export const PROTECTED_MASK = "******";

export default function ProtectedValue({ className }: { className?: string }) {
  return <span role="img" aria-label="Protected information" className={className}>{PROTECTED_MASK}</span>;
}
