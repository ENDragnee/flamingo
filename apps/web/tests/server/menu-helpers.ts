import type { MenuCategoryView } from "@waldo/contracts";
import { expect } from "vitest";
import { DELETE, PUT } from "@/app/api/[[...route]]/route";
import { ORIGIN, post } from "./helpers";

/** Helpers for the menu's server tests (EPIC-02). */

export const put = (path: string, body: unknown, cookie: string) =>
  PUT(
    new Request(`${ORIGIN}${path}`, {
      method: "PUT",
      headers: { "content-type": "application/json", origin: ORIGIN, cookie },
      body: JSON.stringify(body),
    }),
  );

export const del = (path: string, cookie: string) =>
  DELETE(
    new Request(`${ORIGIN}${path}`, { method: "DELETE", headers: { origin: ORIGIN, cookie } }),
  );

/** The `data` of a JSON response. */
export async function dataOf<T>(response: Response): Promise<T> {
  return ((await response.json()) as { data: T }).data;
}

/** The `error` of a JSON response. */
export async function errorOf(response: Response) {
  return (
    (await response.json()) as { error: { code: string; message: string; details?: unknown } }
  ).error;
}

/** Adds a category through the API, as the admin screen does. */
export async function addCategory(
  cookie: string,
  name: string,
  parentId: string | null = null,
): Promise<MenuCategoryView> {
  const response = await post("/api/v1/menu/categories", { name, parentId }, cookie);
  expect(response.status).toBe(201);
  return dataOf<MenuCategoryView>(response);
}
