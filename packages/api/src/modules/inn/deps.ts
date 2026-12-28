import type { StaffActor } from "@waldo/capabilities";
import type {
  AvailabilityQuery,
  AvailabilityView,
  BillPaymentView,
  BookingList,
  BookingListQuery,
  BookingWithContactView,
  CancelBooking,
  ChangeDeparture,
  ChangeRoomStatus,
  ChargeableRoom,
  ChargeView,
  CheckIn,
  CheckInRoom,
  CheckOut,
  CreateBooking,
  CreateRoom,
  CreateRoomType,
  FolioPayment,
  FolioView,
  HousekeepingBoard,
  InnSettingsView,
  MoveRoom,
  RemoveRoom,
  ReverseFolioLine,
  RoomBoardView,
  RoomCharge,
  RoomTypeView,
  RoomView,
  StartFolioCharge,
  StayView,
  UpdateBooking,
  UpdateInnSettings,
  UpdateRoom,
  UpdateRoomType,
} from "@waldo/contracts";
import type { Result } from "@waldo/shared";
import type { UseCaseError } from "../../deps";

/*
 * Inn stays (EPIC-06), one group per feature so each is built and wired on
 * its own. Each call checks its permission and the rows' rules itself
 * (DEC-0017, DEC-0028); `headers` are the request's, for the audit entry. A
 * group the app leaves out answers `unavailable`. Changing a signature here
 * is a shared edit: tell the coordinator.
 */

/** Room types, rooms and the inn settings (FEATURE-0602; D4 to D6). */
export interface InnRoomDeps {
  /** `inn.room.manage`; every type, with its live rooms counted. */
  listRoomTypes(actor: StaffActor): Promise<Result<RoomTypeView[], UseCaseError>>;
  createRoomType(
    actor: StaffActor,
    input: CreateRoomType,
    headers: Headers,
  ): Promise<Result<RoomTypeView, UseCaseError>>;
  updateRoomType(
    actor: StaffActor,
    id: string,
    input: UpdateRoomType,
    headers: Headers,
  ): Promise<Result<RoomTypeView, UseCaseError>>;
  /** `inn.room.manage`; the live rooms by number. */
  listRooms(actor: StaffActor): Promise<Result<RoomView[], UseCaseError>>;
  createRoom(
    actor: StaffActor,
    input: CreateRoom,
    headers: Headers,
  ): Promise<Result<RoomView, UseCaseError>>;
  updateRoom(
    actor: StaffActor,
    id: string,
    input: UpdateRoom,
    headers: Headers,
  ): Promise<Result<RoomView, UseCaseError>>;
  removeRoom(
    actor: StaffActor,
    id: string,
    input: RemoveRoom,
    headers: Headers,
  ): Promise<Result<RoomView, UseCaseError>>;
  /** Any of `inn.room.view`, `inn.booking.manage`, `inn.room.clean` or `inn.settings.manage` (D6). */
  getSettings(actor: StaffActor): Promise<Result<InnSettingsView, UseCaseError>>;
  updateSettings(
    actor: StaffActor,
    input: UpdateInnSettings,
    headers: Headers,
  ): Promise<Result<InnSettingsView, UseCaseError>>;
}

/** Bookings: create, availability, change, cancel and no-show (FEATURE-0603; D7 to D10). */
export interface InnBookingDeps {
  create(
    actor: StaffActor,
    input: CreateBooking,
    headers: Headers,
  ): Promise<Result<BookingWithContactView, UseCaseError>>;
  get(actor: StaffActor, id: string): Promise<Result<BookingWithContactView, UseCaseError>>;
  change(
    actor: StaffActor,
    id: string,
    input: UpdateBooking,
    headers: Headers,
  ): Promise<Result<BookingWithContactView, UseCaseError>>;
  cancel(
    actor: StaffActor,
    id: string,
    input: CancelBooking,
    headers: Headers,
  ): Promise<Result<BookingWithContactView, UseCaseError>>;
  noShow(
    actor: StaffActor,
    id: string,
    headers: Headers,
  ): Promise<Result<BookingWithContactView, UseCaseError>>;
  availability(
    actor: StaffActor,
    query: AvailabilityQuery,
  ): Promise<Result<AvailabilityView, UseCaseError>>;
}

/** Stays: check-in, check-out, departure and moves (FEATURE-0604; D11 to D15). */
export interface InnStayDeps {
  checkIn(
    actor: StaffActor,
    id: string,
    input: CheckIn,
    headers: Headers,
  ): Promise<Result<StayView, UseCaseError>>;
  /** The rooms of the booking's type free for the stay, ready ones first (D11). */
  checkInRooms(actor: StaffActor, id: string): Promise<Result<CheckInRoom[], UseCaseError>>;
  checkOut(
    actor: StaffActor,
    id: string,
    input: CheckOut,
    headers: Headers,
  ): Promise<Result<StayView, UseCaseError>>;
  changeDeparture(
    actor: StaffActor,
    id: string,
    input: ChangeDeparture,
    headers: Headers,
  ): Promise<Result<BookingWithContactView, UseCaseError>>;
  move(
    actor: StaffActor,
    id: string,
    input: MoveRoom,
    headers: Headers,
  ): Promise<Result<BookingWithContactView, UseCaseError>>;
}

/**
 * The folio: view, payments, charges and corrections (FEATURE-0605; D16 to
 * D18). Payments and charges are `billing`'s use cases; the app wires them
 * here. Polling, cancel and the code of a folio charge stay on `/charges/{id}`.
 */
export interface InnFolioDeps {
  /** A booking's folio. */
  getFolio(actor: StaffActor, bookingId: string): Promise<Result<FolioView, UseCaseError>>;
  recordPayment(
    actor: StaffActor,
    folioId: string,
    input: FolioPayment,
    headers: Headers,
  ): Promise<Result<FolioView, UseCaseError>>;
  startCharge(
    actor: StaffActor,
    folioId: string,
    input: StartFolioCharge,
    headers: Headers,
  ): Promise<Result<ChargeView, UseCaseError>>;
  reverseLine(
    actor: StaffActor,
    folioId: string,
    lineId: string,
    input: ReverseFolioLine,
    headers: Headers,
  ): Promise<Result<FolioView, UseCaseError>>;
}

/** Charge to room (FEATURE-0606; D19). `chargeToRoom` is `billing`'s, wired here. */
export interface InnRoomChargeDeps {
  chargeableRooms(actor: StaffActor): Promise<Result<ChargeableRoom[], UseCaseError>>;
  /** `POST /bill-parts/{id}/room-charge`: answers the bill's payment view. */
  chargeToRoom(
    actor: StaffActor,
    partId: string,
    input: RoomCharge,
    headers: Headers,
  ): Promise<Result<BillPaymentView, UseCaseError>>;
}

/** Housekeeping (FEATURE-0607; D20). */
export interface InnHousekeepingDeps {
  changeStatus(
    actor: StaffActor,
    roomId: string,
    input: ChangeRoomStatus,
    headers: Headers,
  ): Promise<Result<RoomView, UseCaseError>>;
  board(actor: StaffActor): Promise<Result<HousekeepingBoard, UseCaseError>>;
}

/** The room board and the booking lists (FEATURE-0608; D21). */
export interface InnBoardDeps {
  board(actor: StaffActor): Promise<Result<RoomBoardView, UseCaseError>>;
  list(actor: StaffActor, query: BookingListQuery): Promise<Result<BookingList, UseCaseError>>;
}

/** The inn module's use cases (EPIC-06/D1). */
export interface InnModuleDeps {
  rooms?: InnRoomDeps;
  bookings?: InnBookingDeps;
  stays?: InnStayDeps;
  folio?: InnFolioDeps;
  roomCharge?: InnRoomChargeDeps;
  housekeeping?: InnHousekeepingDeps;
  board?: InnBoardDeps;
}
