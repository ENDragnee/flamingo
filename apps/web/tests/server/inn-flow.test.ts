import type {
  BillPaymentView,
  BookingWithContactView,
  FolioView,
  RoomBoardView,
  RoomTypeView,
  RoomView,
  StayView,
} from "@waldo/contracts";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { audit } from "@/server/audit";
import { clock } from "@/server/clock";
import { db } from "@/server/db";
import { serveRound, viewOf, type Cookies } from "./billing-helpers";
import { signedInStaff } from "./helpers";
import { call, dataOf, errorOf, menuItem, openDay, openTab } from "./service-helpers";

/**
 * One guest's stay across the EPIC-06 lanes, through the mounted `/api`
 * route against a real database: admin sets up the rooms (FEATURE-0602),
 * housekeeping takes one out of order (0607), front desk books (0603) and
 * checks in (0604), a waiter charges a tab to the room (0606), front desk
 * takes the payment on the folio (0605) and checks out, and the board shows
 * each step (0608). Each lane's own tests build the other lanes' rows by
 * hand; this one only uses the API, so it checks the lanes agree.
 */
afterAll(async () => {
  await audit.shutdown();
  await db.$disconnect();
});
afterEach(() => {
  vi.restoreAllMocks();
});

const at = (date: string, time: string) => new Date(`${date}T${time}:00+03:00`);
let now = at("2027-05-10", "08:00");
const tick = () => vi.spyOn(clock, "now").mockImplementation(() => now);

const admin = await signedInStaff("admin", "flow-boss@example.et");
const desk = await signedInStaff("front_desk", "flow-desk@example.et");
const keeper = await signedInStaff("housekeeping", "flow-keeper@example.et");
const cashier = await signedInStaff("cashier", "flow-cashier@example.et");
const waiter = await signedInStaff("waiter", "flow-waiter@example.et");
const bartender = await signedInStaff("bartender", "flow-bar@example.et");
const kitchen = await signedInStaff("kitchen", "flow-kitchen@example.et");
const cookies: Cookies = {
  owner: waiter.cookie,
  cashier: cashier.cookie,
  bar: bartender.cookie,
  kitchen: kitchen.cookie,
};

tick();
await openDay(cashier.cookie, 0);
const beer = await menuItem(admin.cookie, "Flow Lager", "bar", 12_000);
vi.restoreAllMocks();

const folioOf = async (bookingId: string) =>
  dataOf<FolioView>(await call("GET", `/api/v1/inn/bookings/${bookingId}/folio`, desk.cookie));
const board = async () =>
  dataOf<RoomBoardView>(await call("GET", "/api/v1/inn/board", desk.cookie));
const roomOn = (view: RoomBoardViewView, id: string) => view.rooms.find((room) => room.id === id);

describe("A stay across the inn lanes", () => {
  it("rooms, out of order, booking, check-in, charge to room, folio payment, check-out", async () => {
    tick();

    // 0602: a room type and two rooms.
    const typeResponse = await call("POST", "/api/v1/inn/room-types", admin.cookie, {
      name: "Flow Suite",
      maxGuests: 2,
      nightlyRate: 300_000,
    });
    expect(typeResponse.status).toBe(201);
    const suite = await dataOf<RoomTypeView>(typeResponse);
    const addRoom = async (number: string) => {
      const response = await call("POST", "/api/v1/inn/rooms", admin.cookie, {
        number,
        floor: 7,
        roomTypeId: suite.id,
      });
      expect(response.status).toBe(201);
      return dataOf<RoomView>(response);
    };
    const broken = await addRoom("701");
    const good = await addRoom("702");
    expect(good.status).toBe("ready");

    // 0607: housekeeping takes 701 out of order; the board shows it (0608).
    const outOfOrder = await call("POST", `/api/v1/inn/rooms/${broken.id}/status`, keeper.cookie, {
      to: "out_of_order",
      note: "Shower is leaking",
      version: broken.version,
    });
    expect(outOfOrder.status).toBe(200);
    expect(roomOn(await board(), broken.id)).toMatchObject({
      status: "out_of_order",
      outOfOrderNote: "Shower is leaking",
    });

    // 0603: booking the out-of-order room is refused with its note.
    const guest = { fullName: "Meron Tadesse", surname: "Tadesse", phone: "0911000777", guests: 2 };
    const stayDates = { checkInDate: "2027-05-10", checkOutDate: "2027-05-12" };
    const refused = await call("POST", "/api/v1/inn/bookings", desk.cookie, {
      ...guest,
      ...stayDates,
      roomId: broken.id,
    });
    expect(refused.status).toBe(409);
    expect((await errorOf(refused)).details).toMatchObject({
      reason: "room_out_of_order",
      note: "Shower is leaking",
    });

    // 0603: by type it is booked, since 702 is free.
    const booked = await call("POST", "/api/v1/inn/bookings", desk.cookie, {
      ...guest,
      ...stayDates,
      roomTypeId: suite.id,
    });
    expect(booked.status).toBe(201);
    const booking = await dataOf<BookingWithContactView>(booked);

    // 0604: in the afternoon, check-in to 701 is refused; 702 is taken.
    now = at("2027-05-10", "15:00");
    const offered = await call("GET", `/api/v1/inn/bookings/${booking.id}/rooms`, desk.cookie);
    expect(offered.status).toBe(200);
    const checkInBody = (roomId: string, version: number) => ({
      roomId,
      idDocumentType: "passport",
      idNumber: "EP7654321",
      version,
    });
    const intoBroken = await call(
      "POST",
      `/api/v1/inn/bookings/${booking.id}/check-in`,
      desk.cookie,
      checkInBody(broken.id, booking.version),
    );
    expect(intoBroken.status).toBe(409);
    expect((await errorOf(intoBroken)).details).toMatchObject({
      reason: "room_not_ready",
      status: "out_of_order",
    });
    const checkedIn = await call(
      "POST",
      `/api/v1/inn/bookings/${booking.id}/check-in`,
      desk.cookie,
      checkInBody(good.id, booking.version),
    );
    expect(checkedIn.status).toBe(200);
    const stay = await dataOf<StayView>(checkedIn);
    expect(stay.folio).toMatchObject({ status: "open", balance: 300_000 });
    expect(roomOn(await board(), good.id)).toMatchObject({
      status: "occupied",
      stay: { bookingId: booking.id },
    });

    // 0606: the waiter's tab, charged to 702 with a tip.
    const chargeable = await call("GET", "/api/v1/inn/rooms/chargeable", waiter.cookie);
    expect(chargeable.status).toBe(200);
    expect(await dataOf<{ roomId: string }[]>(chargeable)).toContainEqual({
      roomId: good.id,
      number: "702",
    });
    const tab = await openTab("Meron", waiter.cookie);
    await serveRound(tab.id, [[beer.serveId, 2]], cookies);
    const bill: BillPaymentView = await viewOf(tab.id, waiter.cookie);
    const charged = await call(
      "POST",
      `/api/v1/bill-parts/${bill.parts[0]!.id}/room-charge`,
      waiter.cookie,
      { roomId: good.id, surname: "tadesse", tip: 3_000 },
    );
    expect(charged.status).toBe(201);
    const afterCharge = await folioOf(booking.id);
    expect(afterCharge.balance).toBe(300_000 + 24_000 + 3_000);
    expect(afterCharge.lines.map((line) => line.kind)).toEqual(["night", "room_charge"]);

    // 0605: a cash payment on the folio.
    const paid = await call("POST", `/api/v1/inn/folios/${stay.folio.id}/payments`, desk.cookie, {
      entry: "counter",
      method: "cash",
      amount: 100_000,
    });
    expect(paid.status).toBe(201);
    expect((await folioOf(booking.id)).balance).toBe(227_000);

    // 0604: on departure morning, check-out posts the second night and is
    // refused while anything is owed; after the rest is paid it closes.
    now = at("2027-05-12", "10:00");
    const owed = await call("POST", `/api/v1/inn/bookings/${booking.id}/check-out`, desk.cookie, {
      version: stay.booking.version,
    });
    expect(owed.status).toBe(409);
    expect((await errorOf(owed)).details).toMatchObject({ reason: "balance_due" });
    const due = await folioOf(booking.id);
    expect(due.balance).toBe(527_000);
    expect(due.lines.filter((line) => line.kind === "night")).toHaveLength(2);
    expect(roomOn(await board(), good.id)?.stay).toMatchObject({ dueOut: true });

    const rest = await call("POST", `/api/v1/inn/folios/${stay.folio.id}/payments`, desk.cookie, {
      entry: "counter",
      method: "cash",
      amount: due.balance,
    });
    expect(rest.status).toBe(201);
    const version = (
      await db.booking.findUniqueOrThrow({ where: { id: booking.id }, select: { version: true } })
    ).version;
    const out = await call("POST", `/api/v1/inn/bookings/${booking.id}/check-out`, desk.cookie, {
      version,
    });
    expect(out.status).toBe(200);
    const done = await dataOf<StayView>(out);
    expect(done.booking.status).toBe("checked_out");
    expect(done.folio).toMatchObject({ status: "closed", balance: 0 });
    expect(roomOn(await board(), good.id)).toMatchObject({ status: "dirty", stay: null });
  });
});
