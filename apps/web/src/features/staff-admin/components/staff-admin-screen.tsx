import { getStaff } from "@/server/staff";
import { StaffAdmin } from "./staff-admin.client";

/**
 * The admin staff screen. The server names the signed-in account, so the
 * list can mark it; what may be done to it is still the server's to refuse
 * (the `own-account` rule).
 */
export async function StaffAdminScreen() {
  const staff = await getStaff();
  return <StaffAdmin selfId={staff?.id ?? null} />;
}
