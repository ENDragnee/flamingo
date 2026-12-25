import { toApiError } from "@waldo/api-client";

/**
 * Whether routes the backend has not built yet are answered with sample data
 * in the browser (`NEXT_PUBLIC_API_MOCKS=1`, for development). Next puts the
 * value in the bundle when it builds, so it must be read by its full name.
 */
export const API_MOCKS = process.env.NEXT_PUBLIC_API_MOCKS === "1";

/**
 * Calls a route that has no generated client yet. Failures throw the same
 * `ApiError` as `@waldo/api-client`, so screens need no change once the
 * generated client replaces this.
 */
export async function pendingRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const request = new Request(new URL(`/api/v1${path}`, window.location.origin), init);
  const response = await send(request).catch((error: unknown) => {
    throw toApiError(0, error);
  });
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) throw toApiError(response.status, body, response.statusText);
  return body as T;
}

async function send(request: Request): Promise<Response> {
  if (API_MOCKS) {
    // Separate files, fetched only when mocks are on.
    const [{ getResponse }, { handlers }] = await Promise.all([
      import("msw"),
      import("./mocks/handlers"),
    ]);
    const mocked = await getResponse(handlers, request);
    if (mocked) return mocked;
  }
  return fetch(request);
}

/** The path of a route on one record. */
export interface IdPath {
  path: { id: string };
}

/** A write, with its body as JSON. */
export const write = <T>(method: string, path: string, body?: unknown) =>
  pendingRequest<T>(path, {
    method,
    ...(body === undefined
      ? {}
      : { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
  });
