import { Prisma } from "@waldo/db";

/**
 * The database errors the menu maps to a domain error (EPIC-02, "Risks"):
 * only a unique violation (`P2002`) and a foreign-key violation (`P2003`),
 * each matched by the constraint or column it names. Any other error stays
 * a 500.
 */
export function isUniqueViolation(error: unknown, name: string): boolean {
  return isKnown(error, "P2002") && names(error, name);
}

export function isForeignKeyViolation(error: unknown, name: string): boolean {
  return isKnown(error, "P2003") && names(error, name);
}

function isKnown(error: unknown, code: string): error is Prisma.PrismaClientKnownRequestError {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === code;
}

/**
 * Prisma puts the constraint in `meta`, in a shape that differs between the
 * query engine and driver adapters (`target`, `field_name`,
 * `driverAdapterError.cause.constraint`), so search all of it.
 */
function names(error: Prisma.PrismaClientKnownRequestError, name: string): boolean {
  return JSON.stringify(error.meta ?? {}).includes(name) || error.message.includes(name);
}
