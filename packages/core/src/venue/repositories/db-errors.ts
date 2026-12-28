import { Prisma } from "@waldo/db";

/**
 * True when `error` is the unique violation of the index named `index`.
 * Only named indexes are mapped (design.md, "Risks"): any other database
 * error stays a 500.
 */
export function isUniqueViolationOf(error: unknown, index: string): boolean {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== "P2002") {
    return false;
  }
  const cause = (error.meta?.driverAdapterError as { cause?: { constraint?: { index?: string } } })
    ?.cause;
  return cause?.constraint?.index === index;
}
