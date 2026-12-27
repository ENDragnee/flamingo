import { Prisma } from "@waldo/db";

/** Whether `error` is the database refusing a duplicate on a unique index. */
export function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}
