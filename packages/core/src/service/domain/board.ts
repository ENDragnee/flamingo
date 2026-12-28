/** The table board's status (EPIC-03/D8). Pure. */

type RoundStatus = "draft" | "pending" | "rejected" | "approved" | "served";
type TicketStatus = "queued" | "preparing" | "on_hold" | "ready" | "served" | "cancelled";
export type BoardStatus =
  | "ready_to_serve"
  | "sent_back"
  | "awaiting_cashier"
  | "preparing"
  | "not_sent"
  | "seated";

/**
 * The most urgent status among a bill's rounds and tickets, in D8's order:
 * Ready to serve, Sent back, Awaiting cashier, Preparing, Not sent, Seated.
 */
export function boardStatus(
  rounds: readonly { status: RoundStatus; tickets: readonly { status: TicketStatus }[] }[],
): BoardStatus {
  const tickets = rounds.flatMap((round) => round.tickets);
  if (tickets.some((ticket) => ticket.status === "ready")) return "ready_to_serve";
  if (rounds.some((round) => round.status === "rejected")) return "sent_back";
  if (rounds.some((round) => round.status === "pending")) return "awaiting_cashier";
  const preparing = ["queued", "preparing", "on_hold"];
  if (tickets.some((ticket) => preparing.includes(ticket.status))) return "preparing";
  if (rounds.some((round) => round.status === "draft")) return "not_sent";
  return "seated";
}
