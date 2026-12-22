import type { Db } from "./client";
import { withTx } from "./tx";

export interface SeedFirstAdminOptions {
  name: string;
  email: string;
  /** Temporary: the account must change it at first sign-in. */
  password: string;
  /** The hash sign-in checks against, such as `hashPassword` from `@waldo/auth/server`. */
  hashPassword: (password: string) => Promise<string>;
  generateId: () => string;
}

/** `exists`: some account already has the admin role, so nothing was written. */
export type SeedFirstAdminResult = { status: "created"; id: string } | { status: "exists" };

/**
 * Creates the first admin account, with `mustChangePassword` set, unless the
 * database already has an admin (a deactivated one counts). The user and
 * its password are saved together or not at all, and a lock makes
 * simultaneous runs wait for each other, so only one admin is ever seeded.
 *
 * Throws when the email belongs to an account that is not an admin: seeding
 * never changes an existing account's role or password.
 */
export async function seedFirstAdmin(
  db: Db,
  { name, email, password, hashPassword, generateId }: SeedFirstAdminOptions,
): Promise<SeedFirstAdminResult> {
  return withTx(db, async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('seed-first-admin'))`;
    if (await tx.user.findFirst({ where: { role: "admin" }, select: { id: true } })) {
      return { status: "exists" };
    }
    // Better Auth looks accounts up by lowercased email.
    const address = email.toLowerCase();
    if (await tx.user.findUnique({ where: { email: address }, select: { id: true } })) {
      throw new Error(`${address} already belongs to a staff account that is not an admin`);
    }

    const id = generateId();
    await tx.user.create({
      data: { id, name, email: address, role: "admin", mustChangePassword: true },
    });
    await tx.account.create({
      data: {
        id: generateId(),
        userId: id,
        accountId: id,
        providerId: "credential",
        password: await hashPassword(password),
      },
    });
    return { status: "created", id };
  });
}
