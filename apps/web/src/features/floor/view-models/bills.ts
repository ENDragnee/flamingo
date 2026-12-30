import {
  ApiError,
  type Bill,
  type Round,
  type RoundStatus,
  type RoundTicket,
  type TicketStatus,
} from "@waldo/api-client";
import type { Badge } from "@waldo/ui/components/badge";
import type { ComponentProps } from "react";
import { refusalOf, refusalReason } from "@/shared/api-refusal";
import { TABLE_STATUS } from "./tables";

type StatusText = { label: string; tone: ComponentProps<typeof Badge>["tone"] };

export const ROUND_STATUS: Readonly<Record<RoundStatus, StatusText>> = {
  draft: TABLE_STATUS.not_sent,
  pending: TABLE_STATUS.awaiting_cashier,
  rejected: TABLE_STATUS.sent_back,
  approved: { label: "Approved", tone: "preparing" },
  served: { label: "Served", tone: "neutral" },
};

/** How each ticket's status reads to whoever carries it out, in the board's words. */
export const TICKET_STATUS: Readonly<Record<TicketStatus, StatusText>> = {
  queued: TABLE_STATUS.preparing,
  preparing: TABLE_STATUS.preparing,
  on_hold: { label: "On hold", tone: "waiting" },
  ready: TABLE_STATUS.ready_to_serve,
  served: ROUND_STATUS.served,
  cancelled: { label: "Cancelled", tone: "neutral" },
};

/** Which ticket says how far an approved round is: what can be done first (EPIC-03/D8). */
const MOST_URGENT: readonly TicketStatus[] = [
  "ready",
  "queued",
  "preparing",
  "on_hold",
  "cancelled",
];

/** How a round reads, as the board would say it: an approved one goes by its tickets. */
export function roundStatus({ status, tickets }: Pick<Round, "status" | "tickets">): StatusText {
  const urgent =
    status === "approved" &&
    MOST_URGENT.find((one) => tickets.some((ticket) => ticket.status === one));
  return urgent ? TICKET_STATUS[urgent] : ROUND_STATUS[status];
}

/** A round's lines on one of its tickets. */
export const linesOn = ({ items }: Pick<Round, "items">, { id }: Pick<RoundTicket, "id">) =>
  items.filter(({ ticketId }) => ticketId === id);

/** What is waiting to be carried out, the longest first. */
export const readyTickets = ({ rounds }: Pick<Bill, "rounds">) =>
  rounds
    .flatMap((round) => round.tickets.map((ticket) => ({ round, ticket })))
    .filter(({ ticket }) => ticket.status === "ready")
    .sort((a, b) => (a.ticket.readyAt ?? "").localeCompare(b.ticket.readyAt ?? ""));

/** Why a ticket was not marked served. */
export const serveRefusalOf = (error: unknown) =>
  refusalOf(error, {
    changedElsewhere: "This ticket was already handled.",
    notFound: "This ticket is no longer on the bill.",
  });

/** Its table's label, or the guest's name for a tab. A moved tab goes by its table. */
export const billName = ({ table, tabName }: Pick<Bill, "table" | "tabName">): string =>
  table?.label ?? tabName ?? "";

/** Only the bill's owner changes it, admin included (EPIC-03/D1), and only while it is open. */
export const canChange = ({ owner, status }: Pick<Bill, "owner" | "status">, staffId: string) =>
  owner.id === staffId && status === "open";

export const draftOf = ({ rounds }: Pick<Bill, "rounds">): Round | undefined =>
  rounds.find(({ status }) => status === "draft");

export const newestFirst = ({ rounds }: Pick<Bill, "rounds">): Round[] =>
  [...rounds].sort((a, b) => b.seq - a.seq);

/** Why someone can only read a bill. */
export function readOnlyText({ owner, status }: Pick<Bill, "owner" | "status">): string {
  if (status === "paid") return "This bill is paid and closed.";
  if (status === "voided") return "This bill was voided.";
  return `Only ${owner.name} can change this bill.`;
}

const WAYS_BACK = [
  { path: "/floor", label: "Back to the floor" },
  { path: "/station/bar", label: "Back to the bar" },
] as const;

/** Where a bill is opened from: the floor, or the bar for someone who has no floor. */
export const wayBack = (screens: readonly string[]): { path: string; label: string } =>
  WAYS_BACK.find(({ path }) => screens.includes(path)) ?? { path: "/start", label: "Back" };

/** A line that stopped a send, with its prices when one changed. */
interface ProblemLine {
  roundItemId: string;
  itemName: string;
  serveName: string;
  oldPrice?: number;
  newPrice?: number;
}

/** What stopped a send, when it is about some of the lines (EPIC-03/D4). */
export interface SendProblem {
  reason: "prices_changed" | "unavailable";
  lines: readonly ProblemLine[];
}

/** The lines a refused send names, or `null` when the refusal is about something else. */
export function sendProblemOf(error: unknown): SendProblem | null {
  if (!(error instanceof ApiError)) return null;
  const reason = refusalReason(error);
  if (reason !== "prices_changed" && reason !== "unavailable") return null;
  const { prices, lines } = error.details as { prices?: ProblemLine[]; lines?: ProblemLine[] };
  const named = reason === "prices_changed" ? prices : lines;
  return Array.isArray(named) ? { reason, lines: named } : null;
}

/** Why a draft was not changed or a round not sent. The API's own words say most of it. */
export const roundRefusalOf = (error: unknown) =>
  refusalOf(error, {
    changedElsewhere: "This round was already handled.",
    notFound: "This is no longer on the bill.",
  });
