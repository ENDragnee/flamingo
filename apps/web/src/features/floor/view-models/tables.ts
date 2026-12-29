import type { TableBoard, TableStatus } from "@waldo/api-client";
import type { Badge } from "@waldo/ui/components/badge";
import type { ComponentProps } from "react";
import { refusalOf } from "@/shared/api-refusal";

export type BoardSection = TableBoard["sections"][number];
export type BoardTable = BoardSection["tables"][number];

/** How each status reads. The server has already picked the most urgent one (EPIC-03/D8). */
export const TABLE_STATUS: Readonly<
  Record<TableStatus, { label: string; tone: ComponentProps<typeof Badge>["tone"] }>
> = {
  ready_to_serve: { label: "Ready to serve", tone: "ready" },
  sent_back: { label: "Sent back", tone: "trouble" },
  awaiting_cashier: { label: "Awaiting cashier", tone: "waiting" },
  preparing: { label: "Preparing", tone: "preparing" },
  not_sent: { label: "Not sent", tone: "brand" },
  seated: { label: "Seated", tone: "neutral" },
};

/**
 * Whether someone may use a table: it is theirs, or nobody's (EPIC-03/D1). A
 * bartender is never a table's waiter, so has only the unassigned ones. The
 * API decides; this is for drawing a table locked before it is tapped.
 */
export const canUse = ({ waiter }: Pick<BoardTable, "waiter">, staffId: string): boolean =>
  waiter === null || waiter.id === staffId;

/** Whose table it is, as the signed-in person reads it. */
export function waiterText({ waiter }: Pick<BoardTable, "waiter">, staffId: string): string {
  if (!waiter) return "Unassigned";
  return waiter.id === staffId ? "Your table" : waiter.name;
}

export const findTable = ({ sections }: TableBoard, id: string): BoardTable | undefined =>
  sections.flatMap(({ tables }) => tables).find((table) => table.id === id);

/** The free tables someone may use, by section; sections with none are left out. */
export const freeTables = ({ sections }: TableBoard, staffId: string): BoardSection[] =>
  sections
    .map((section) => ({
      ...section,
      tables: section.tables.filter((table) => !table.bill && canUse(table, staffId)),
    }))
    .filter(({ tables }) => tables.length > 0);

/** Why a table's bill was not opened. The API's own words say a locked table and a closed day. */
export const openBillRefusalOf = (error: unknown) =>
  refusalOf(error, {
    changedElsewhere: "Someone else just changed this table. Try again.",
    notFound: "This table is no longer here.",
  });
