import type { InnBookingDeps } from "@waldo/api";
import {
  bookingAvailability,
  cancelBooking,
  changeBooking,
  createBooking,
  getBooking,
  markBookingNoShow,
} from "@waldo/core/inn";
import { contextFor } from "@/server/context";

/** Bookings, availability, change, cancel and no-show (FEATURE-0603), wired from `@waldo/core/inn`. */
export const bookings: InnBookingDeps = {
  create: (actor, input, headers) => createBooking(contextFor(actor, headers), input),
  get: (actor, id) => getBooking(contextFor(actor), id),
  change: (actor, id, input, headers) => changeBooking(contextFor(actor, headers), id, input),
  cancel: (actor, id, input, headers) => cancelBooking(contextFor(actor, headers), id, input),
  noShow: (actor, id, headers) => markBookingNoShow(contextFor(actor, headers), id),
  availability: (actor, query) => bookingAvailability(contextFor(actor), query),
};
