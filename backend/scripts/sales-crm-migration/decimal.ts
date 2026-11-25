const DECIMAL = /^-?(?:0|[1-9]\d*)(?:\.\d+)?$/;

export function assertDecimal(value: unknown, label: string): string {
  if (typeof value !== 'string' || !DECIMAL.test(value)) throw new Error(`${label} must be a decimal string`);
  return value;
}
export function addDecimals(left: string, right: string): string {
  const parse = (value: string) => {
    const negative = value.startsWith('-');
    const unsigned = negative ? value.slice(1) : value;
    const [whole, fraction = ''] = unsigned.split('.');
    return { negative, whole, fraction };
  };
  const a = parse(assertDecimal(left, 'left decimal'));
  const b = parse(assertDecimal(right, 'right decimal'));
  const scale = Math.max(a.fraction.length, b.fraction.length);
  const integer = (part: typeof a) => BigInt(`${part.negative ? '-' : ''}${part.whole}${part.fraction.padEnd(scale, '0')}`);
  const sum = integer(a) + integer(b);
  const negative = sum < 0n;
  const digits = (negative ? -sum : sum).toString().padStart(scale + 1, '0');
  if (scale === 0) return `${negative ? '-' : ''}${digits}`;
  const whole = digits.slice(0, -scale);
  const fraction = digits.slice(-scale).replace(/0+$/, '');
  return `${negative ? '-' : ''}${whole}${fraction ? `.${fraction}` : ''}`;
}
