import type { LoungeBookingDeps } from "@waldo/api";
import {
  changeReservation,
  createReservation,
  getLoungeSettings,
  updateLoungeSettings,
} from "@waldo/core/lounge";
import { contextFor } from "@/server/context";

/** Booking, changing and the default length (FEATURE-0502), wired from `@waldo/core/lounge`. */
export const booking: LoungeBookingDeps = {
  create: (actor, input, headers) => createReservation(contextFor(actor, headers), input),
  change: (actor, id, input, headers) => changeReservation(contextFor(actor, headers), id, input),
  getSettings: (actor) => getLoungeSettings(contextFor(actor)),
  updateSettings: (actor, input, headers) =>
    updateLoungeSettings(contextFor(actor, headers), input),
};
