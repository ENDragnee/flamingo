/**
 * The one error every API call throws. Normalizes the API's `{ error }` body
 * (`errorBodySchema` in `@waldo/contracts`) and Better Auth's flat
 * `{ message, code }`, so an auth failure shows its real reason instead of
 * the HTTP status text. Adapted from maya-flix `@etm/api-client`.
 */
export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: unknown,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

interface ErrorDetail {
  code?: string;
  message?: string;
  details?: unknown;
}

export function toApiError(status: number, body: unknown, fallbackMessage = "Request failed") {
  // A plain-text body is the only signal there is, but an HTML error page
  // (a proxy's 502) is markup, not a message.
  if (typeof body === "string") {
    const text = body.trim();
    return new ApiError(status, "unknown", (!text.startsWith("<") && text) || fallbackMessage);
  }

  const isObject = typeof body === "object" && body !== null;
  const detail: ErrorDetail = !isObject
    ? {}
    : "error" in body && typeof body.error === "object" && body.error !== null
      ? (body.error as ErrorDetail)
      : "message" in body
        ? (body as ErrorDetail)
        : {};

  return new ApiError(
    status,
    detail.code ?? "unknown",
    detail.message ?? fallbackMessage,
    detail.details,
  );
}
