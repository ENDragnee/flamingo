import { v7 } from "uuid";

/**
 * Row ids are UUID v7: time-ordered, so new rows land at the end of the
 * primary-key index. Postgres generates them by default (`uuid(7)` in the
 * Prisma schema); this is for ids made in code, such as a client-generated
 * idempotency key.
 */
export function newId(): string {
  return v7();
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isUuid(value: string): boolean {
  return UUID.test(value);
}
