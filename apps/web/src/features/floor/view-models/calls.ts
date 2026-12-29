import type { TableCall } from "@waldo/api-client";
import { refusalOf } from "@/shared/api-refusal";
import type { BoardTable } from "./tables";

/** What to say after a call was attended at a table that can't be opened: it has no bill to go to. */
export const lockedText = (
  { table }: Pick<TableCall, "table">,
  waiter: BoardTable["waiter"],
): string =>
  `${table.label} is ${waiter ? `${waiter.name}'s` : "another waiter's"} table, and has no open bill.`;

export const attendRefusalOf = (error: unknown) =>
  refusalOf(error, {
    changedElsewhere: "Another waiter was first and is on the way.",
    notFound: "This call is no longer here.",
  });
