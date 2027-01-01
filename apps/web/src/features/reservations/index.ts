/**
 * The Reservations list (EPIC-05/D11, D16). Routes import the slice from
 * here; its components, hooks and view models stay internal (ARCH-007 §1).
 */
export { ReservationsScreen } from "./components/reservations-screen";
/** For the website's requests, which a route hands it to (EPIC-08, task 10.2). */
export { RequestReservationForm } from "./components/request-reservation.client";
/** For the table board, which a route hands it to (EPIC-05, task 6.1). */
export { SeatReservation } from "./components/seat-reservation.client";
