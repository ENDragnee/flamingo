import type { StaffActor } from "@waldo/capabilities";
import type {
  BookingSection,
  CancelReservation,
  CreateReservation,
  LoungeSettingsView,
  ReservationList,
  ReservationListQuery,
  ReservationView,
  SeatableTable,
  SeatReservation,
  ServingWaiter,
  UpcomingReservations,
  UpdateLoungeSettings,
  UpdateReservation,
} from "@waldo/contracts";
import type { Result } from "@waldo/shared";
import type { UseCaseError } from "../../deps";

/*
 * Lounge reservations (EPIC-05), one group per feature so each is built and
 * wired on its own. Each call checks its permission and the reservation's
 * rules itself (D12); `headers` are the request's, for the audit entry. A
 * group the app leaves out answers `unavailable`.
 */

/** Booking, changing and the default length (FEATURE-0502; D3 to D7). */
export interface LoungeBookingDeps {
  create(
    actor: StaffActor,
    input: CreateReservation,
    headers: Headers,
  ): Promise<Result<ReservationView, UseCaseError>>;
  change(
    actor: StaffActor,
    id: string,
    input: UpdateReservation,
    headers: Headers,
  ): Promise<Result<ReservationView, UseCaseError>>;
  getSettings(actor: StaffActor): Promise<LoungeSettingsView>;
  updateSettings(
    actor: StaffActor,
    input: UpdateLoungeSettings,
    headers: Headers,
  ): Promise<Result<LoungeSettingsView, UseCaseError>>;
}

/** What the booking form and the seat dialog choose from (FEATURE-0502, 0503; D3, D8). */
export interface LoungeChoiceDeps {
  /** The live sections in floor order, with their live tables. */
  places(actor: StaffActor): Promise<BookingSection[]>;
  /** The active waiters, by name. */
  waiters(actor: StaffActor): Promise<ServingWaiter[]>;
}

/** Seating (FEATURE-0503; D8). */
export interface LoungeSeatingDeps {
  /** The answer carries the new bill's id. */
  seat(
    actor: StaffActor,
    id: string,
    input: SeatReservation,
    headers: Headers,
  ): Promise<Result<ReservationView, UseCaseError>>;
  /** Free tables of the right section first. */
  seatableTables(actor: StaffActor, id: string): Promise<Result<SeatableTable[], UseCaseError>>;
}

/** Cancel, no-show and "Left without ordering" (FEATURE-0504; D9, D10). */
export interface LoungeEndingDeps {
  cancel(
    actor: StaffActor,
    id: string,
    input: CancelReservation,
    headers: Headers,
  ): Promise<Result<ReservationView, UseCaseError>>;
  noShow(
    actor: StaffActor,
    id: string,
    headers: Headers,
  ): Promise<Result<ReservationView, UseCaseError>>;
  left(
    actor: StaffActor,
    id: string,
    headers: Headers,
  ): Promise<Result<ReservationView, UseCaseError>>;
}

/** The Reservations list and the table board (FEATURE-0505; D11). */
export interface LoungeListDeps {
  list(actor: StaffActor, query: ReservationListQuery): Promise<ReservationList>;
  upcoming(actor: StaffActor): Promise<UpcomingReservations>;
}

/** The lounge module's use cases (EPIC-05/D1). */
export interface LoungeModuleDeps {
  choices?: LoungeChoiceDeps;
  booking?: LoungeBookingDeps;
  seating?: LoungeSeatingDeps;
  ending?: LoungeEndingDeps;
  lists?: LoungeListDeps;
}
