import { createApiHandler, openApiDocument } from "@waldo/api";
import { afterAll, describe, expect, it } from "vitest";
import { platform } from "@/server/api/platform";
import { requests } from "@/server/api/requests";
import { settings } from "@/server/api/settings";
import { venue } from "@/server/api/venue";
import { audit } from "@/server/audit";
import { db } from "@/server/db";
import { ORIGIN, putFlag, signedInStaff } from "./helpers";
import { errorOf } from "./service-helpers";

/**
 * The route rule of EPIC-08/D8 (FEATURE-0801 task 1.6; booking-requests
 * spec "Waiter opens the requests"): every staff route lists its
 * permissions in `middleware`, before `idempotent` and before the body is
 * read, so a caller without them gets 403 whatever they sent; every guest
 * route checks the address budget and the flags first, so a guest gets 429
 * or 403 whatever they sent; and a group the app has not wired answers
 * `unavailable`.
 *
 * The staff routes are read from the OpenAPI document, so every route a
 * lane adds under the `requests` tag is checked here too. The API is built
 * with every lane's group left out (the base's `guest` group, the form
 * token, kept), so this holds once the lanes have wired theirs.
 */
afterAll(async () => {
  await audit.shutdown();
  await db.$disconnect();
});

const api = createApiHandler({
  ...platform,
  modules: {
    requests: { guest: requests.guest! },
    venue: { ...venue, qrCodes: undefined },
    settings: { ...settings, site: undefined },
  },
});

const admin = await signedInStaff("admin", "requests-routes-boss@example.et");
const waiter = await signedInStaff("waiter", "requests-routes-waiter@example.et");

const paths = openApiDocument({ title: "Flamingo", version: "test" }).paths ?? {};
type Method = "get" | "post" | "put" | "patch" | "delete";
interface Operation {
  method: Method;
  path: string;
}
/** Every operation tagged `requests`, as the OpenAPI document lists them. */
const requestOperations: Operation[] = Object.entries(paths).flatMap(([path, item]) =>
  (["get", "post", "put", "patch", "delete"] as const)
    .filter((method) => (item?.[method]?.tags ?? []).includes("requests"))
    .map((method) => ({ method, path })),
);
/** The QR code and site settings routes of FEATURE-0805 and FEATURE-0806. */
const slotOperations: Operation[] = [
  { method: "get", path: "/venue/tables/qr-codes" },
  { method: "post", path: "/venue/tables/{id}/qr-code" },
  { method: "get", path: "/settings/site" },
  { method: "patch", path: "/settings/site" },
];

const SOME_ID = "00000000-0000-4000-8000-000000000001";
/** A body each route accepts, so the answer is the slot's. */
const VALID_BODY: Record<string, unknown> = {
  "/requests/{id}/decline": { version: 0, reason: "No rooms that week" },
  "/requests/{id}/booking": { version: 0, bookingId: SOME_ID },
  "/requests/{id}/reservation": { version: 0, reservationId: SOME_ID },
  "/venue/tables/{id}/qr-code": { version: 0 },
  "/settings/site": { version: 0 },
};

/** The operation with `{param}` filled, `?view=` set, and the body given (none for a read). */
const call = (
  { method, path }: Operation,
  cookie: string,
  input: { id: string; view: string; body: unknown },
) =>
  api(
    new Request(`${ORIGIN}/api/v1${path.replace(/\{[^}]+\}/g, input.id)}?view=${input.view}`, {
      method: method.toUpperCase(),
      headers: { origin: ORIGIN, cookie, "content-type": "application/json" },
      ...(method === "get" ? {} : { body: JSON.stringify(input.body) }),
    }),
  );
const bad = (operation: Operation, cookie: string) =>
  call(operation, cookie, { id: "not-an-id", view: "bogus", body: {} });
const valid = (operation: Operation, cookie: string) =>
  call(operation, cookie, { id: SOME_ID, view: "open", body: VALID_BODY[operation.path] ?? {} });

/** A guest's request under `/api/public`, from `address`. */
const guest = (method: "GET" | "POST", path: string, address: string, body?: unknown) =>
  api(
    new Request(`${ORIGIN}/api/public${path}`, {
      method,
      headers: { "content-type": "application/json", "x-forwarded-for": address },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }),
  );

describe("the staff routes (D8)", () => {
  it("are the queue, one request, decline and both confirmations", () => {
    expect(requestOperations).toEqual(
      expect.arrayContaining([
        { method: "get", path: "/requests" },
        { method: "get", path: "/requests/{id}" },
        { method: "post", path: "/requests/{id}/decline" },
        { method: "post", path: "/requests/{id}/booking" },
        { method: "post", path: "/requests/{id}/reservation" },
      ]),
    );
    expect(Object.keys(paths)).toEqual(
      expect.arrayContaining(["/venue/tables/qr-codes", "/venue/tables/{id}/qr-code"]),
    );
    expect(paths["/settings/site"]).toHaveProperty("get");
    expect(paths["/settings/site"]).toHaveProperty("patch");
  });

  it("Waiter opens the requests: 403 for `GET /requests?view=bogus` and an empty `POST /requests/{id}/booking`", async () => {
    const list = await bad({ method: "get", path: "/requests" }, waiter.cookie);
    expect(list.status).toBe(403);
    expect((await errorOf(list)).code).toBe("forbidden");

    const booking = await call({ method: "post", path: "/requests/{id}/booking" }, waiter.cookie, {
      id: SOME_ID,
      view: "open",
      body: {},
    });
    expect(booking.status).toBe(403);
    expect((await errorOf(booking)).code).toBe("forbidden");
  });

  it("answers 403, not a validation error, to a waiter's bad input on every route", async () => {
    for (const operation of [...requestOperations, ...slotOperations]) {
      const response = await bad(operation, waiter.cookie);
      expect({ ...operation, status: response.status }).toEqual({ ...operation, status: 403 });
      expect((await errorOf(response)).code).toBe("forbidden");
    }
  });

  it("answers unavailable while the route's slot is undefined", async () => {
    for (const operation of [...requestOperations, ...slotOperations]) {
      const response = await valid(operation, admin.cookie);
      expect({ ...operation, status: response.status }).toEqual({ ...operation, status: 503 });
      expect((await errorOf(response)).code).toBe("unavailable");
    }
  });
});

describe("the guest routes (D5 to D7)", () => {
  it("issue a form token, which the base wires", async () => {
    const response = await guest("GET", "/requests/token", "198.51.100.80");
    expect(response.status).toBe(200);
    const { data } = (await response.json()) as { data: { token: string } };
    expect(requests.guest!.tokenAge(data.token)).toBeGreaterThanOrEqual(0);
  });

  it("answer unavailable for a valid room or lounge request while the forms are not wired", async () => {
    const tokenAnswer = await guest("GET", "/requests/token", "198.51.100.81");
    const { data } = (await tokenAnswer.json()) as { data: { token: string } };
    const visitor = { guestName: "Hanna Girma", phone: "+251911000111", formToken: data.token };
    const room = await guest("POST", "/requests/room", "198.51.100.81", {
      ...visitor,
      checkInDate: "2027-03-01",
      checkOutDate: "2027-03-03",
      guests: 2,
    });
    const lounge = await guest("POST", "/requests/lounge", "198.51.100.81", {
      ...visitor,
      date: "2027-03-01",
      time: "20:00",
      partySize: 4,
    });
    for (const response of [room, lounge]) {
      expect(response.status).toBe(503);
      expect((await errorOf(response)).code).toBe("unavailable");
    }
  });

  it("refuse an empty request with module-off while requests is off, and with 429 once over the address budget", async () => {
    expect((await putFlag("requests", { defaultValue: false }, admin.cookie)).status).toBe(200);
    try {
      for (let n = 0; n < 10; n += 1) {
        const closed = await guest("POST", "/requests/room", "203.0.113.80", {});
        expect(closed.status).toBe(403);
        const error = await errorOf(closed);
        expect(error.code).toBe("forbidden");
        expect(error.details).toMatchObject({ reason: "module-off" });
        expect(error.message).toMatch(/^Online requests are closed/);
      }
      // The lounge form shares the room form's budget (D5).
      const over = await guest("POST", "/requests/lounge", "203.0.113.80", "not json at all");
      expect(over.status).toBe(429);
      expect((await errorOf(over)).code).toBe("rate_limited");
      expect(Number(over.headers.get("retry-after"))).toBeGreaterThan(0);

      const token = await guest("GET", "/requests/token", "203.0.113.81");
      expect(token.status).toBe(403);
    } finally {
      expect(
        (await putFlag("requests", { defaultValue: true, version: 0 }, admin.cookie)).status,
      ).toBe(200);
    }
  });
});
