/** Fixed protected-value presentation. The withheld value never reaches props, attributes, tooltips or the DOM. */
export const PROTECTED_MASK = "******";

export default function ProtectedValue({ className }: { className?: string }) {
  return <span role="img" aria-label="Protected information" className={className}>{PROTECTED_MASK}</span>;
}
