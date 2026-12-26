/**
 * YagoutPay takes and reports amounts as decimal ETB (`250`, `250.00`,
 * `1100.5`); the port counts whole santim. These convert exactly, with no
 * floating-point arithmetic and no rounding: a value that is not a whole
 * number of santim is refused.
 */

/** `110050` → `"1100.50"`. Throws for anything but a non-negative safe integer. */
export function santimToEtb(santim: number): string {
  if (!Number.isSafeInteger(santim) || santim < 0) {
    throw new RangeError(`Not a whole number of santim: ${santim}`);
  }
  const birr = Math.trunc(santim / 100);
  const rest = santim % 100;
  return `${birr}.${rest.toString().padStart(2, "0")}`;
}

const DECIMAL_ETB = /^(\d{1,15})(?:\.(\d{1,2})0*)?$/;

/**
 * `"1100.50"`, `1100.5` or `1100` → `110050` / `110000`. `null` for a value
 * that is not a non-negative decimal with at most two significant places,
 * such as `1100.505`, `-1`, `"1e3"` or `NaN`.
 */
export function etbToSantim(value: number | string): number | null {
  if (typeof value === "number" && !Number.isFinite(value)) return null;
  // For a number, `String` gives the shortest text that reads back as it,
  // so 1100.01 is "1100.01", not its binary approximation.
  const text = typeof value === "number" ? String(value) : value.trim();
  const match = DECIMAL_ETB.exec(text);
  if (match === null) return null;
  const santim = Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0"));
  return Number.isSafeInteger(santim) ? santim : null;
}
