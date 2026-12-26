const collator = new Intl.Collator("en", { numeric: true, sensitivity: "base" });

/**
 * Orders table labels the way people read them: "T2" before "T10", and
 * "v1" next to "V1" (labels are unique ignoring case, D7).
 */
export function compareLabels(a: string, b: string): number {
  return collator.compare(a, b);
}
