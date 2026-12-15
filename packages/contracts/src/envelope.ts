import { z } from "zod";

/**
 * Every successful response is `{ data }`; every failure is `{ error }`
 * (`errorBodySchema`). The wrapper leaves room for `meta` (paging) without
 * changing the shape of `data`.
 */
export function dataEnvelope<T extends z.ZodType>(data: T) {
  return z.object({ data });
}

export const pageMetaSchema = z.object({
  nextCursor: z.string().nullable(),
});

export function pageEnvelope<T extends z.ZodType>(item: T) {
  return z.object({ data: z.array(item), meta: pageMetaSchema });
}
