// Reject exponent notation and fractional paise instead of silently rounding.
export function rupeesInput(value: string): number {
  const text = value.trim();
  if (!/^(?:\d+\.?\d{0,2}|\.\d{1,2})$/.test(text)) return NaN;
  const [whole, fraction = ''] = text.split('.');
  const paise = Number(whole + fraction.padEnd(2, '0'));
  return Number.isSafeInteger(paise) ? paise : NaN;
}
