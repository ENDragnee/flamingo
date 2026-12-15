import { z } from "zod";

/** The 7 fixed staff roles (Prisma enum `StaffRole`). */
export const STAFF_ROLES = [
  "admin",
  "waiter",
  "cashier",
  "kitchen",
  "bartender",
  "front_desk",
  "housekeeping",
] as const;

export type StaffRole = (typeof STAFF_ROLES)[number];

export const staffRoleSchema = z.enum(STAFF_ROLES).meta({ id: "StaffRole" });
