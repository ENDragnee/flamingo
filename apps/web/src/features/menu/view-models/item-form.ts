import { santim, type Santim } from "@waldo/shared";
import { refusalOf as sharedRefusalOf, type Refusal } from "@/shared/api-refusal";
import { ApiError, type MenuItem } from "@waldo/api-client";
import { ONLY_SERVE } from "@/shared/serves";
import { servePrices } from "./menu-admin";

export const CHANGED_ELSEWHERE =
  "Someone else changed this item since the page loaded. Reload the page to see it.";
export const NO_SUCH_ITEM = "This item no longer exists. Reload the page.";

/** The refusal for a menu call that failed, in the menu screen's words. */
export function refusalOf(error: unknown): Refusal {
  return sharedRefusalOf(error, { changedElsewhere: CHANGED_ELSEWHERE, notFound: NO_SUCH_ITEM });
}

/** Whether the server refused a delete because the item was sold before, and offers to hide it (EPIC-02/D4). */
export function offersHide(error: unknown): boolean {
  if (!(error instanceof ApiError)) return false;
  const { details } = error;
  return (
    typeof details === "object" &&
    details !== null &&
    "offer" in details &&
    details.offer === "hide"
  );
}

/** Messages by field, named as the server names them: `name`, `serves.0.price`. */
export type Problems = Readonly<Record<string, string>>;

/** A price as typed, in birr, read without floats (EPIC-02/D6); or what is wrong with it. */
export function parsePrice(typed: string): { price: Santim } | { problem: string } {
  const text = typed.replaceAll(/[\s,]/g, "");
  if (!text) return { problem: "Enter a price" };
  const match = /^(\d+)(?:\.(\d*))?$/.exec(text);
  if (!match) return { problem: "Enter a price in birr, like 350 or 350.50" };
  const [, birr = "", cents = ""] = match;
  if (cents.length > 2) return { problem: "Use at most two decimals" };
  if (birr.replace(/^0+/, "").length > 7) return { problem: "This price is too high" };
  const price = santim(Number(birr) * 100 + Number(cents.padEnd(2, "0")));
  return price > 0 ? { price } : { problem: "Enter a price above zero" };
}

/** One serve as typed. */
export interface ServeDraft {
  /** Tells rows apart while they move; the saved serve's id, if it has one. */
  key: string;
  id?: string;
  name: string;
  price: string;
}

export const EMPTY_SERVE: ServeDraft = { key: "first", name: "", price: "" };

/** An item's serves as the form starts: a lone "Regular" has no name to show. */
export function serveDrafts(item: MenuItem): ServeDraft[] {
  return servePrices(item).map(({ id, name, price }) => ({
    key: id,
    id,
    name: name ?? "",
    price: (price / 100).toFixed(price % 100 === 0 ? 0 : 2),
  }));
}

/** Names matter once there is a choice, or when the only serve already has one. */
export function showsServeNames(drafts: readonly ServeDraft[]): boolean {
  return drafts.length > 1 || drafts.some(({ name }) => name !== "");
}

/** A serve to save. Without an `id` it is a new one. */
export interface ServeInput {
  id?: string;
  name: string;
  /** santim */
  price: number;
}

/**
 * The serves to save, or what to fix first. One unnamed serve is "Regular"
 * (EPIC-02/D2). `item` is the one they belong to: a serve removed from it keeps
 * its name for past bills, so only adding that same serve again may use it.
 */
export function readServes(
  drafts: readonly ServeDraft[],
  item?: MenuItem,
): { serves: ServeInput[] } | { problems: Problems } {
  const problems: Record<string, string> = {};
  const names = drafts.map(({ name }) => name.trim() || (drafts.length === 1 ? ONLY_SERVE : ""));
  const taken = (name: string, ownId: string | undefined) =>
    item?.serves.some(
      (serve) =>
        serve.name === name &&
        serve.id !== ownId &&
        !drafts.some(({ id }) => id === serve.id) &&
        (serve.retiredAt !== null || ownId !== undefined),
    );
  const serves = drafts.map((draft, index): ServeInput => {
    const name = names[index] ?? "";
    if (!name) problems[`serves.${index}.name`] = "Name each serve, like Single or Bottle";
    else if (names.findIndex((other) => other.toLowerCase() === name.toLowerCase()) < index) {
      problems[`serves.${index}.name`] = "Another serve has this name";
    } else if (taken(name, draft.id)) {
      problems[`serves.${index}.name`] =
        `A serve you removed was called ${name}, so use another name`;
    }
    const parsed = parsePrice(draft.price);
    if ("problem" in parsed) problems[`serves.${index}.price`] = parsed.problem;
    return {
      ...(draft.id === undefined ? {} : { id: draft.id }),
      name,
      price: "price" in parsed ? parsed.price : 0,
    };
  });
  return Object.keys(problems).length > 0 ? { problems } : { serves };
}

/** Whether the drafts say something other than what is saved. */
export function servesChanged(drafts: readonly ServeDraft[], item: MenuItem): boolean {
  const saved = serveDrafts(item);
  return (
    drafts.length !== saved.length ||
    drafts.some((draft, index) => {
      const old = saved[index];
      return draft.id !== old?.id || draft.name !== old?.name || draft.price !== old.price;
    })
  );
}

/** Name, category, description, station and tags as typed. */
export interface DetailsDraft {
  name: string;
  categoryId: string;
  description: string;
  station: string;
  tags: string;
}

export const EMPTY_DETAILS: DetailsDraft = {
  name: "",
  categoryId: "",
  description: "",
  station: "",
  tags: "",
};

export function detailsDraft(item: MenuItem): DetailsDraft {
  return {
    name: item.name,
    categoryId: item.categoryId,
    description: item.description ?? "",
    station: item.station,
    tags: item.tags.join(", "),
  };
}

/** The details to send, or what to fix first (menu-catalog spec, "Menu item fields"). */
export function readDetails(draft: DetailsDraft) {
  const { categoryId, station } = draft;
  const name = draft.name.trim();
  const typed = draft.tags.split(",").map((tag) => tag.trim());
  const tags = [...new Set(typed.filter(Boolean))];
  const tagsFit = tags.length <= 10 && tags.every((tag) => tag.length <= 30);
  if (name && categoryId && tagsFit && (station === "bar" || station === "kitchen")) {
    const details = {
      name,
      categoryId,
      description: draft.description.trim() || null,
      station,
      tags,
    } as const;
    return { details };
  }
  const problems: Problems = {
    ...(name ? {} : { name: "Enter a name" }),
    ...(categoryId ? {} : { categoryId: "Choose a category" }),
    ...(station ? {} : { station: "Choose who prepares it" }),
    ...(tagsFit ? {} : { tags: "Use at most 10 tags, each up to 30 letters" }),
  };
  return { problems };
}
