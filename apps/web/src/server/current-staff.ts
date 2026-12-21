import { staffRoleSchema, type StaffRole } from "@waldo/contracts";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { cache } from "react";
import { auth } from "./auth";

/** The signed-in staff member, as the staff layout draws them. */
export interface CurrentStaff {
  id: string;
  name: string;
  email: string;
  role: StaffRole;
}

/**
 * The signed-in staff member for drawing the staff layout, or a redirect to
 * `/sign-in` (no session or an unknown role) or `/change-password` (a
 * temporary password is in use).
 *
 * STAND-IN for `requireStaff()` from the Data Access Layer (EPIC-01/D3,
 * FEATURE-0103 task 3.6). That one also loads the role's permissions; when it
 * lands, the staff layout calls it and this file goes. It reads request
 * headers, so it must run inside `<Suspense>` (Cache Components). `cache`
 * reads the session once per request however many parts of the page ask.
 */
export const requireCurrentStaff = cache(async (): Promise<CurrentStaff> => {
  // Better Auth reads the clock while checking the session, which Cache
  // Components refuses before a request arrives; wait for one first.
  await connection();
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) redirect("/sign-in");
  const user = session.user as typeof session.user & {
    role?: string | null;
    mustChangePassword?: boolean | null;
  };
  if (user.mustChangePassword) redirect("/change-password");
  const role = staffRoleSchema.safeParse(user.role);
  if (!role.success) redirect("/sign-in");
  return { id: user.id, name: user.name, email: user.email, role: role.data };
});
