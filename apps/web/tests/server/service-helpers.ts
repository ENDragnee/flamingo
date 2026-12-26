import type {
  BillView,
  BusinessDayView,
  MenuItemView,
  RealtimeEvent,
  RealtimeTopic,
} from "@waldo/contracts";
import { expect } from "vitest";
import { DELETE, GET, PATCH, POST } from "@/app/api/[[...route]]/route";
import { realtime } from "@/server/realtime";
import { ORIGIN } from "./helpers";
import { addCategory, addItem } from "./menu-helpers";

/** Table service (EPIC-03) requests and test factories. */

const handlers = { DELETE, GET, PATCH, POST };

/** A request to the mounted `/api` route, with an `Idempotency-Key` when given. */
export function call(
  method: keyof typeof handlers,
  path: string,
  cookie: string,
  body?: unknown,
  key?: string,
): Promise<Response> {
  const headers: Record<string, string> = { origin: ORIGIN, cookie };
  if (body !== undefined) headers["content-type"] = "application/json";
  if (key !== undefined) headers["idempotency-key"] = key;
  return handlers[method](
    new Request(`${ORIGIN}${path}`, {
      method,
      headers,
      ...(body !== undefined && { body: JSON.stringify(body) }),
    }),
  );
}

export async function dataOf<T>(response: Response): Promise<T> {
  return ((await response.json()) as { data: T }).data;
}

export async function errorOf(response: Response) {
  return (
    (await response.json()) as {
      error: { code: string; message: string; details?: Record<string, unknown> };
    }
  ).error;
}

/** Opens the business day through the API, as the cashier does. */
export async function openDay(cookie: string, openingFloat = 0): Promise<BusinessDayView> {
  const response = await call("POST", "/api/v1/day", cookie, { openingFloat });
  expect(response.status).toBe(201);
  return dataOf<BusinessDayView>(response);
}

/** Opens (or gets) a table's bill through the API. */
export async function openBill(tableId: string, cookie: string): Promise<BillView> {
  const response = await call("POST", "/api/v1/bills", cookie, { tableId });
  expect([200, 201]).toContain(response.status);
  return dataOf<BillView>(response);
}

export async function openTab(tabName: string, cookie: string): Promise<BillView> {
  const response = await call("POST", "/api/v1/tabs", cookie, { tabName });
  expect(response.status).toBe(201);
  return dataOf<BillView>(response);
}

/** A menu item with one "Regular" serve, through the API. */
export async function menuItem(
  adminCookie: string,
  name: string,
  station: "bar" | "kitchen",
  price: number,
): Promise<MenuItemView & { serveId: string }> {
  const category = await addCategory(adminCookie, `${name} category`);
  const item = await addItem(adminCookie, { categoryId: category.id, name, station, price });
  return { ...item, serveId: item.serves[0]!.id };
}

/** Everything heard on `topics` from now on, as `[topic, event]` pairs. */
export function listen(topics: RealtimeTopic[]) {
  const heard: [RealtimeTopic, RealtimeEvent][] = [];
  const stop = realtime.memory!.subscribe(topics, (topic, event) => heard.push([topic, event]));
  return {
    heard,
    clear: () => {
      heard.length = 0;
    },
    stop,
  };
}
