import { Prisma } from "@waldo/db";

/**
 * True when `error` is a unique violation (`P2002`) of the index named
 * `index`. Only named indexes are mapped (design.md, "Risks"): any other
 * database error stays a 500. Prisma puts the name in `meta` in a shape that
 * differs between engines, so all of it is searched.
 */
export function isUniqueViolationOf(error: unknown, index: string): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === "P2002" &&
    (JSON.stringify(error.meta ?? {}).includes(index) || error.message.includes(index))
  );
}
