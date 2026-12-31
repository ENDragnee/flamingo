import { ApiError } from "@waldo/api-client";
import { refusalReason } from "./api-refusal";

/**
 * Sends a write that has an `Idempotency-Key`. While the first copy of a
 * request is still being handled, a retry of it is refused with a `conflict`
 * that has no reason. That is no answer either, and has to keep its key.
 */
export async function sendStep<T>(request: Promise<{ data: { data: T } }>): Promise<T> {
  try {
    return (await request).data.data;
  } catch (error) {
    if (error instanceof ApiError && error.code === "conflict" && !refusalReason(error)) {
      throw new ApiError(0, "in_progress", error.message);
    }
    throw error;
  }
}
