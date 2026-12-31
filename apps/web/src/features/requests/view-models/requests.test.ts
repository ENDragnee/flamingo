import { ApiError, type BookingRequestList } from "@waldo/api-client";
import { describe, expect, it } from "vitest";
import { SERVER_UNREACHABLE, SIGNED_OUT } from "@/shared/api-refusal";
import { venueClock } from "@/shared/venue-clock";
import { decided, minute, roomRequest, tableRequest } from "../testing/requests-api";
import {
  ageText,
  askedText,
  availabilityOf,
  decidedText,
  emptyText,
  kindChips,
  listLabel,
  readPages,
  readProblem,
  viewChips,
  type Loaded,
} from "./requests";

const counts = { room: 2, lounge: 1 };

describe("the chips", () => {
  it("counts the open requests, by kind only while those are shown", () => {
    expect(viewChips(counts).map(({ count }) => count)).toEqual([3, undefined, undefined]);
    expect(viewChips(undefined)[0]!.count).toBeUndefined();
    expect(kindChips("open", counts).map(({ count }) => count)).toEqual([undefined, 2, 1]);
    expect(kindChips("declined", counts).every(({ count }) => count === undefined)).toBe(true);
  });

  it("names each list, and says so when it is empty", () => {
    expect(listLabel({ view: "open", kind: "all" })).toBe("Open requests");
    expect(listLabel({ view: "declined", kind: "lounge" })).toBe("Declined table requests");
    expect(emptyText({ view: "open", kind: "room" })).toMatch(/^No open room requests\. /);
    expect(emptyText({ view: "confirmed", kind: "all" })).toBe(
      "No requests have been confirmed yet.",
    );
  });
});

describe("a card", () => {
  it("says what the guest asks for, on the venue's dates", () => {
    expect(askedText(roomRequest("Abebe"))).toEqual({
      when: "Tue 12 Jan to Thu 14 Jan, 2 nights",
      what: "Deluxe Double, 2 guests",
    });
    expect(askedText(tableRequest("Saba"))).toEqual({
      when: "Wed 20 Jan, 20:00",
      what: "Terrace, 6 guests",
    });
  });

  it("says so when the guest left the room type or the area open", () => {
    const { room } = roomRequest("Abebe");
    const { lounge } = tableRequest("Saba");
    expect(
      askedText(roomRequest("Abebe", { room: { ...room!, roomType: null }, partySize: 1 })).what,
    ).toBe("Any room type, 1 guest");
    expect(askedText(tableRequest("Saba", { lounge: { ...lounge!, section: null } })).what).toBe(
      "Any area, 6 guests",
    );
  });

  it("words the availability, with the nights that are full", () => {
    const full = (fullNights: string[]) =>
      availabilityOf({ verdict: "not_available", freeCount: 0, fullNights })?.label;
    expect(availabilityOf({ verdict: "free", freeCount: 2, fullNights: [] })?.label).toBe("Free");
    expect(availabilityOf({ verdict: "date_passed", freeCount: null, fullNights: [] })?.label).toBe(
      "Date passed",
    );
    expect(full(["2027-01-13"])).toBe("Not available on 13 Jan");
    expect(full(["2027-01-13", "2027-01-14", "2027-01-16"])).toBe(
      "Not available on the nights of 13 Jan to 14 Jan, 16 Jan",
    );
    // A table has no nights.
    expect(full([])).toBe("Not available");
    expect(availabilityOf(null)).toBeNull();
  });

  it("says how long ago it came", () => {
    const at = (minutes: number) => ageText(minute(0), Date.parse(minute(minutes)));
    expect([-1, 0, 5, 200, 26 * 60, 49 * 60].map(at)).toEqual([
      "just now",
      "just now",
      "5 min ago",
      "3 h ago",
      "1 day ago",
      "2 days ago",
    ]);
  });

  it("says who decided and when, on the venue's clock", () => {
    const clock = venueClock("Africa/Addis_Ababa");
    expect(decidedText(roomRequest("Abebe", decided("declined")), clock)).toBe(
      "Declined by Hana Girma, Sun 10 Jan 12:00",
    );
    expect(
      decidedText({ ...roomRequest("Abebe", decided("confirmed")), decidedBy: null }, clock),
    ).toBe("Confirmed, Sun 10 Jan 12:00");
    expect(decidedText(roomRequest("Abebe"), clock)).toBeNull();
  });
});

/** A list of one letter a row, `size` a page, read by the letter it continues after. */
function lettersOf(size: number) {
  const list = { letters: "" };
  const reads: (string | null)[] = [];
  const read = async (cursor: string | null): Promise<BookingRequestList> => {
    reads.push(cursor);
    const after = [...list.letters].filter((letter) => cursor === null || letter > cursor);
    const page = after.slice(0, size);
    return {
      requests: page.map((letter) => roomRequest(letter)),
      nextCursor: after.length > size ? page.at(-1)! : null,
      counts,
    };
  };
  const shown = ({ pages }: Loaded) =>
    pages.flatMap(({ requests }) => requests.map(({ guestName }) => guestName)).join("");
  return { list, reads, read, shown };
}

describe("readPages", () => {
  it("reads one page first, and only the next one for Load more", async () => {
    const { list, reads, read, shown } = lettersOf(2);
    list.letters = "abcde";
    const first = await readPages(read, undefined, null);
    expect(shown(first)).toBe("ab");
    const second = await readPages(read, first, "next");
    expect(shown(second)).toBe("abcd");
    expect(reads).toEqual([null, "b"]);
  });

  it("reads every loaded page again for a signal, none twice and none missed", async () => {
    const { list, read, shown } = lettersOf(2);
    list.letters = "bcdefgh";
    const loaded = await readPages(read, await readPages(read, undefined, null), "next");
    expect(shown(loaded)).toBe("bcde");
    // One decided, one new in front: every later page moves along.
    list.letters = "abdefgh";
    expect(shown(await readPages(read, loaded, null))).toBe("abde");
    list.letters = "defgh";
    expect(shown(await readPages(read, loaded, null))).toBe("defg");
  });

  it("brings the next page along when a live read takes the place of Load more", async () => {
    const { list, read, shown } = lettersOf(2);
    list.letters = "abcdef";
    const first = await readPages(read, undefined, null);
    list.letters = "acdef";
    expect(shown(await readPages(read, first, "with-the-rest"))).toBe("acde");
  });

  it("keeps a list whole that was shown to its end, when a request starts another page", async () => {
    const { list, read, shown } = lettersOf(2);
    list.letters = "ab";
    const whole = await readPages(read, undefined, null);
    list.letters = "abc";
    expect(shown(await readPages(read, whole, null))).toBe("abc");
  });

  it("keeps the rows when only the next page fails, unless they may not be seen", async () => {
    const { list, read, shown } = lettersOf(2);
    list.letters = "abc";
    const first = await readPages(read, undefined, null);
    const lost = new ApiError(0, "internal", "No answer");
    const kept = await readPages(() => Promise.reject(lost), first, "next");
    expect(shown(kept)).toBe("ab");
    expect(kept.moreError).toBe(lost);
    const refused = new ApiError(403, "forbidden", "No");
    await expect(readPages(() => Promise.reject(refused), first, "next")).rejects.toBe(refused);
  });
});

it("gives each failed read plain words", () => {
  const say = (error: unknown) => readProblem(error, "Couldn't load the requests.");
  expect(say(new ApiError(403, "forbidden", "No"))).toMatch(/switched off, or your role/);
  expect(say(new ApiError(0, "internal", ""))).toBe(SERVER_UNREACHABLE);
  expect(say(new ApiError(401, "unauthenticated", ""))).toBe(SIGNED_OUT);
  expect(say(new ApiError(500, "internal", ""))).toBe("Couldn't load the requests.");
});
