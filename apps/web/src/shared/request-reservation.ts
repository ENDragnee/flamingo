import type { CreateReservation, ReservationPrefill } from "@waldo/api-client";
import type { RequestBookingFormProps } from "./request-booking";

/**
 * What the requests screen gives the lounge's reservation form for a table
 * request (EPIC-08/D11), as `RequestBookingFormProps` does for a room. The
 * route brings the two slices together.
 */
export interface RequestReservationFormProps extends Omit<
  RequestBookingFormProps,
  "staffId" | "prefill" | "send"
> {
  prefill: ReservationPrefill;
  /** The name of the section the guest chose; `null` when they chose none. */
  sectionName: string | null;
  /** They may read the tables. Without that the place stays the section the guest chose. */
  seesTables: boolean;
  /** Confirms the request with the reservation. */
  send: (reservation: CreateReservation) => void;
}
