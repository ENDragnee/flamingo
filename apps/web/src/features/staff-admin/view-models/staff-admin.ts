import type { Role, StaffMember } from "@waldo/api-client";
import { SYSTEM_ROLES } from "@waldo/capabilities";
import { STAFF_PASSWORD_MIN_LENGTH } from "@waldo/contracts";
import { refusalOf as sharedRefusalOf, type Refusal } from "@/shared/api-refusal";

/** A role the picker offers. */
export interface RoleOption {
  key: string;
  name: string;
}

export { ACTION_FAILED, SERVER_UNREACHABLE, type Refusal } from "@/shared/api-refusal";

export const CHANGED_ELSEWHERE =
  "Someone else changed this account since the page loaded. Reload the page to see it.";
export const NO_SUCH_ACCOUNT = "This account no longer exists. Reload the page.";
export const PASSWORD_TOO_SHORT = `Use at least ${STAFF_PASSWORD_MIN_LENGTH} characters`;

/** The refusal for a staff call that failed, in the staff screen's words. */
export function refusalOf(error: unknown): Refusal {
  return sharedRefusalOf(error, { changedElsewhere: CHANGED_ELSEWHERE, notFound: NO_SUCH_ACCOUNT });
}

/**
 * The roles the picker offers: every role from `GET /api/v1/roles`. Without
 * that list (it needs `staff.role.manage`), the system roles and any role a
 * listed account holds, so an edit can still keep someone's role.
 */
export function roleOptions(
  roles: readonly Role[] | undefined,
  staff: readonly StaffMember[],
): RoleOption[] {
  if (roles) return roles.map(({ key, name }) => ({ key, name }));
  const options = new Map<string, string>(
    Object.entries(SYSTEM_ROLES).map(([key, { name }]) => [key, name]),
  );
  for (const member of staff) {
    if (!options.has(member.role.key)) options.set(member.role.key, member.role.name);
  }
  return [...options].map(([key, name]) => ({ key, name }));
}

/** Up to two initials for the avatar, from words that start with a letter: "Hana Tesfaye (bar)" → "HT". */
export function initials(name: string): string {
  const words = name.split(/\s+/).filter((word) => /^\p{L}/u.test(word));
  const letters = words.length > 1 ? [words[0], words.at(-1)] : words.slice(0, 1);
  return letters
    .map((word) => [...(word ?? "")][0] ?? "")
    .join("")
    .toUpperCase();
}

/** What the temporary password field is missing before it is sent, or `null`. The server checks again. */
export function temporaryPasswordProblem(password: string): string | null {
  return password.length < STAFF_PASSWORD_MIN_LENGTH ? PASSWORD_TOO_SHORT : null;
}

/** Letters and digits that are hard to mistake for one another when read out. */
const READABLE = "abcdefghjkmnpqrstuvwxyz23456789";

/**
 * A temporary password to read out or write down: three groups of four
 * readable characters, as `kd7p-2mxr-h4ta`. It must be changed at first
 * sign-in, so it only has to last until then.
 */
export function suggestPassword(random: (size: number) => Uint8Array = randomBytes): string {
  const bytes = random(12);
  const chars = [...bytes].map((byte) => READABLE[byte % READABLE.length]);
  return [0, 4, 8].map((start) => chars.slice(start, start + 4).join("")).join("-");
}

function randomBytes(size: number): Uint8Array {
  return crypto.getRandomValues(new Uint8Array(size));
}

/** Active accounts first, each group by name, as the list shows them. */
export function sortStaff(staff: readonly StaffMember[]): StaffMember[] {
  return [...staff].sort(
    (a, b) =>
      Number(a.status === "deactivated") - Number(b.status === "deactivated") ||
      a.name.localeCompare(b.name),
  );
}
