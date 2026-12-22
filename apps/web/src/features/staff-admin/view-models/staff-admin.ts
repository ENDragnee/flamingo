import { ApiError, type Role, type StaffMember } from "@waldo/api-client";
import { SYSTEM_ROLES } from "@waldo/capabilities";
import { STAFF_PASSWORD_MIN_LENGTH } from "@waldo/contracts";

/** A role the picker offers. */
export interface RoleOption {
  key: string;
  name: string;
}

/** What the screen shows for a call the server refused: one message, and one per field it names. */
export interface Refusal {
  message: string;
  fields: Readonly<Record<string, string>>;
}

export const CHANGED_ELSEWHERE =
  "Someone else changed this account since the page loaded. Reload the page to see it.";
export const NO_SUCH_ACCOUNT = "This account no longer exists. Reload the page.";
export const SERVER_UNREACHABLE = "Can't reach the server. Check the connection, then try again.";
export const SIGNED_OUT = "Your session has ended. Sign in again.";
export const ACTION_FAILED = "Couldn't save. Try again.";
export const PASSWORD_TOO_SHORT = `Use at least ${STAFF_PASSWORD_MIN_LENGTH} characters`;

/**
 * The refusal for a staff call that failed. The rules (own account, last
 * active admin) and the conflicts (email taken) carry their own words from
 * the server, so those are shown as sent; field errors go beside their field.
 */
export function refusalOf(error: unknown): Refusal {
  if (!(error instanceof ApiError)) return { message: ACTION_FAILED, fields: {} };
  if (error.status === 0) return { message: SERVER_UNREACHABLE, fields: {} };
  switch (error.code) {
    case "record_changed":
      return { message: CHANGED_ELSEWHERE, fields: {} };
    case "not_found":
      return { message: NO_SUCH_ACCOUNT, fields: {} };
    case "unauthenticated":
      return { message: SIGNED_OUT, fields: {} };
    default:
      return { message: error.message || ACTION_FAILED, fields: fieldsOf(error.details) };
  }
}

/** `details.fields` of an error body (`[{ field, messages }]`), first message per field. */
function fieldsOf(details: unknown): Record<string, string> {
  if (typeof details !== "object" || details === null || !("fields" in details)) return {};
  const { fields } = details;
  if (!Array.isArray(fields)) return {};
  const byField: Record<string, string> = {};
  for (const entry of fields as unknown[]) {
    if (typeof entry !== "object" || entry === null) continue;
    const { field, messages } = entry as { field?: unknown; messages?: unknown };
    const first = Array.isArray(messages) ? messages[0] : undefined;
    if (typeof field === "string" && typeof first === "string" && !(field in byField)) {
      byField[field] = first;
    }
  }
  return byField;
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
