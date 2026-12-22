import { z } from "zod";

/** The shortest password a staff account may have, temporary ones included. */
export const STAFF_PASSWORD_MIN_LENGTH = 8;
/** The longest password accepted, so hashing a huge input cannot tie up the server. */
export const STAFF_PASSWORD_MAX_LENGTH = 128;

const name = z.string().trim().min(1, "Enter a name").max(100);
/** A role key from the `Role` table. Which ones exist is checked by the use case. */
const role = z.string({ error: "Choose a role" }).trim().min(1, "Choose a role").max(100);
/** Set by admin and given to the staff member, who must change it at next sign-in. */
const temporaryPassword = z
  .string()
  .min(STAFF_PASSWORD_MIN_LENGTH, `Use at least ${STAFF_PASSWORD_MIN_LENGTH} characters`)
  .max(STAFF_PASSWORD_MAX_LENGTH);

/**
 * A staff account as the admin staff list shows it. It never carries a
 * password or its hash (EPIC-01 staff-access spec, "Password storage").
 */
export const staffMemberSchema = z
  .object({
    id: z.string(),
    name: z.string(),
    email: z.string(),
    role: z.object({ key: z.string(), name: z.string() }),
    status: z.enum(["active", "deactivated"]),
    /** A temporary password is in use: the account may do nothing until it is changed. */
    mustChangePassword: z.boolean(),
    /** Send it back with an edit, so a change made since loading is not overwritten (DEC-0020). */
    version: z.int(),
  })
  .meta({ id: "StaffMember" });
export type StaffMember = z.infer<typeof staffMemberSchema>;

export const createStaffSchema = z
  .object({
    name,
    email: z.email("Enter a valid email").max(254).toLowerCase(),
    role,
    temporaryPassword,
  })
  .meta({ id: "CreateStaff" });
export type CreateStaff = z.infer<typeof createStaffSchema>;

export const updateStaffSchema = z
  .object({ name, role, version: z.int().nonnegative() })
  .meta({ id: "UpdateStaff" });
export type UpdateStaff = z.infer<typeof updateStaffSchema>;

export const resetStaffPasswordSchema = z
  .object({ temporaryPassword })
  .meta({ id: "ResetStaffPassword" });
export type ResetStaffPassword = z.infer<typeof resetStaffPasswordSchema>;
