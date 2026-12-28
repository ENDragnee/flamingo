const collator = new Intl.Collator("en", { numeric: true, sensitivity: "base" });

/**
 * Orders table labels the way people read them: "T2" before "T10", and
 * "v1" next to "V1" (labels are unique ignoring case, D7).
 */
export function compareLabels(a: string, b: string): number {
  return collator.compare(a, b);
}

/** What floor order needs of a table: its label and its section's place. */
export interface PlacedTable {
  label: string;
  section: { sortOrder: number; name: string };
}

/** Tables by section order, then section name, then label in natural order. */
export function sortTables<T extends PlacedTable>(rows: T[]): T[] {
  return [...rows].sort(
    (a, b) =>
      a.section.sortOrder - b.section.sortOrder ||
      a.section.name.localeCompare(b.section.name) ||
      compareLabels(a.label, b.label),
  );
}
