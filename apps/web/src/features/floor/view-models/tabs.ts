import type { OpenTabSummary } from "@waldo/api-client";
import { refusalOf } from "@/shared/api-refusal";

/** Whose tab it is, as the signed-in person reads it. */
export const ownerText = ({ owner }: Pick<OpenTabSummary, "owner">, staffId: string): string =>
  owner.id === staffId ? "Your tab" : owner.name;

/** A request to open a tab that got no answer, and the tabs that were open before it. */
export interface UnansweredTab {
  tabName: string;
  before: ReadonlySet<string>;
}

/** The tab an unanswered request opened after all, among the tabs as they are now. */
export const openedAfterAll = (
  tabs: readonly OpenTabSummary[],
  { tabName, before }: UnansweredTab,
  staffId: string,
): OpenTabSummary | undefined =>
  tabs.find((tab) => tab.owner.id === staffId && tab.tabName === tabName && !before.has(tab.id));

export const NOT_OPENED =
  "No answer came, and the tab is not among the open tabs. Check the connection, then try again.";

/** Why a tab was not opened. The API's own words say that the day is not open. */
export const openTabRefusalOf = (error: unknown) => {
  const changed = "Something changed while the tab was opened. Try again.";
  return refusalOf(error, { changedElsewhere: changed, notFound: changed });
};

/** Why a tab was not moved. The API's own words say that the table was just taken. */
export const moveTabRefusalOf = (error: unknown) =>
  refusalOf(error, {
    changedElsewhere: "This tab was already moved or closed.",
    notFound: "That table is no longer here.",
  });
