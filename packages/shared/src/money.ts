/**
 * Money is a whole number of santim (1 ETB = 100 santim) everywhere: in the
 * database, the API and the UI. Never a float, never birr. Display is the
 * only place birr appears.
 */
export type Santim = number & { readonly __unit: "santim" };

/** Checks that `value` is a whole number of santim and brands it. */
export function santim(value: number): Santim {
  if (!Number.isSafeInteger(value)) {
    throw new RangeError(`Santim must be a whole number, got ${value}`);
  }
  return value as Santim;
}

/** Converts a birr amount typed by a person (e.g. 12.5) to santim. */
export function fromBirr(birr: number): Santim {
  if (!Number.isFinite(birr)) throw new RangeError(`Not a birr amount: ${birr}`);
  return santim(Math.round(birr * 100));
}

const ETB_INPUT = /^(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,2}))?$/;

/**
 * Parses an ETB amount a person typed ("350", "350.5", "5,200.00") into
 * santim, without going through a float. `null` when it is not a
 * non-negative amount with at most two decimals ("350.555", "-5", "abc").
 * Whether zero is allowed is the caller's rule: a price refuses it.
 */
export function parseEtb(text: string): Santim | null {
  const trimmed = text.trim();
  const match = ETB_INPUT.exec(trimmed);
  if (!match) return null;
  const [whole = "0"] = trimmed.replaceAll(",", "").split(".");
  const fraction = (match[1] ?? "").padEnd(2, "0");
  const value = Number(whole) * 100 + Number(fraction);
  return Number.isSafeInteger(value) ? santim(value) : null;
}

export function sum(amounts: readonly Santim[]): Santim {
  return santim(amounts.reduce((total, amount) => total + amount, 0));
}

/**
 * Splits `total` into `parts` shares that differ by at most one santim and add
 * back up to `total`. The leftover santim go to the first shares:
 * 1000.00 ETB in 3 is 333.34, 333.33, 333.33.
 */
export function splitEven(total: Santim, parts: number): Santim[] {
  if (!Number.isInteger(parts) || parts < 1) {
    throw new RangeError(`Cannot split into ${parts} parts`);
  }
  const base = Math.floor(total / parts);
  const leftover = total - base * parts;
  return Array.from({ length: parts }, (_, i) => santim(base + (i < leftover ? 1 : 0)));
}

/**
 * `percent` of `amount`, rounded half up to the santim. `percent` may have up
 * to two decimals (12.5 means 12.5%); it is worked in basis points so the
 * result does not depend on float rounding.
 */
export function percentOf(amount: Santim, percent: number): Santim {
  const basisPoints = Math.round(percent * 100);
  return santim(Math.floor((amount * basisPoints + 5000) / 10000));
}

const birrFormat = new Intl.NumberFormat("en-US", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/** Formats santim for display: 123450 is "1,234.50 ETB". */
export function etb(amount: Santim): string {
  const sign = amount < 0 ? "-" : "";
  return `${sign}${birrFormat.format(Math.abs(amount) / 100)} ETB`;
}
