import type { CreateBooking, RoomPrefill } from "@waldo/api-client";
import type { Refusal } from "./api-refusal";

/**
 * What the requests screen gives the inn's booking form for a room request
 * (EPIC-08/D11): what to start from, and how to save it. The route brings
 * the two slices together.
 */
export interface RequestBookingFormProps {
  staffId: string;
  prefill: RoomPrefill;
  /** Confirms the request with the booking. */
  send: (booking: CreateBooking) => void;
  /** Forgets the last refusal. */
  clear: () => void;
  pending: boolean;
  /** Why the last one failed, and what to say of it. */
  error: Error | null;
  refusalOf: (error: unknown) => Refusal;
  /** No answer came: only the very same request may be sent again. */
  unanswered: boolean;
  /** The request is decided: what was typed stays to be read, and nothing can be sent. */
  decided: boolean;
  onClose: () => void;
}
