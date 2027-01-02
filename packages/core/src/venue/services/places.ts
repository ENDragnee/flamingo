import type { Db } from "@waldo/db";
import { compareLabels } from "../domain/labels";
import { liveSectionsWithTables, type SectionTables } from "../repositories/sections";

/**
 * Every live section in floor order with its live tables in natural label
 * order ("T2" before "T10"): ids, names, labels and seats only. For other
 * modules' use cases (`lounge`'s booking form, EPIC-05/D3), which check
 * their own permission before they call it.
 */
export async function sectionsWithTables(db: Db): Promise<SectionTables[]> {
  const sections = await liveSectionsWithTables(db);
  return sections.map((section) => ({
    ...section,
    tables: [...section.tables].sort((a, b) => compareLabels(a.label, b.label)),
  }));
}
