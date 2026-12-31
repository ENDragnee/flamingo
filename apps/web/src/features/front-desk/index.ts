/**
 * Front desk's inn screens: the room board, the bookings and one booking
 * (EPIC-06/D21, D26). Routes import the slice from here; its components,
 * hooks and view models stay internal (ARCH-007 §1).
 */
export { RequestBookingForm } from "./components/request-booking.client";
export { BookingScreen, BookingsScreen, RoomBoardScreen } from "./components/screens";
