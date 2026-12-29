import type { Station } from "@waldo/api-client";
import { getStaff } from "@/server/staff";
import { TicketQueue } from "./ticket-queue.client";

/** A station's tickets, for the signed-in person: only they may serve their own tabs. */
export async function StationTickets({ station }: { station: Station }) {
  const staff = await getStaff();
  return staff && <TicketQueue station={station} staffId={staff.id} />;
}
