import { describe, expect, it } from "vitest";
import { venueClock } from "@/shared/venue-clock";
import { boardTable, bookingAt } from "../testing/floor-api";
import { boardBookings, seatingBooking } from "./reservations";

describe("A table's booking", () => {
  const saba = bookingAt("L2", "Saba", { partySize: 6 });

  it("keeps its times and its guest beside what the tile says", () => {
    const { tables } = boardBookings(
      { tables: [saba], sections: [] },
      venueClock("Africa/Addis_Ababa"),
    );
    expect(tables.get("table-L2")).toEqual({
      reserved: "Reserved 20:00",
      guest: "Saba, 6 guests",
      late: false,
      reservation: saba.reservation,
    });
  });

  it("is seated at the board's table, in the board's section", () => {
    expect(seatingBooking(saba.reservation, boardTable("L2"), { name: "Lounge" })).toEqual({
      id: "reservation-Saba",
      guestName: "Saba",
      partySize: 6,
      table: { id: "table-L2", label: "L2" },
      section: { name: "Lounge" },
    });
  });
});
