import type { UpdateFeatureFlag } from "@waldo/contracts";
import { GET, PATCH, POST, PUT } from "@/app/api/[[...route]]/route";
import { auth } from "@/server/auth";
import { db } from "@/server/db";
import { pageRequest } from "./page-request";

export const ORIGIN = "http://localhost:3000";
export const PASSWORD = "a-correct-passphrase";

/** Creates an account; `<role>@…` when no email is given. */
export async function createStaff(role: string, email = `${role}@example.et`) {
  const { user } = await auth.api.createUser({
    // The plugin's type names only its own two roles; it stores any key.
    body: { email, password: PASSWORD, name: email.split("@")[0]!, role: role as "user" },
  });
  return user;
}

const handlers = { PATCH, POST, PUT };
const send = (method: keyof typeof handlers, path: string, body: unknown, cookie: string) =>
  handlers[method](
    new Request(`${ORIGIN}${path}`, {
      method,
      headers: { "content-type": "application/json", origin: ORIGIN, cookie },
      body: JSON.stringify(body),
    }),
  );

export const post = (path: string, body: unknown, cookie = "") => send("POST", path, body, cookie);
export const patch = (path: string, body: unknown, cookie: string) =>
  send("PATCH", path, body, cookie);
export const get = (path: string, cookie: string) =>
  GET(new Request(`${ORIGIN}${path}`, { headers: { cookie } }));

export async function signIn(email: string, password = PASSWORD) {
  const response = await post("/api/auth/sign-in/email", { email, password });
  const setCookie = response.headers.get("set-cookie") ?? "";
  return {
    status: response.status,
    text: await response.text(),
    setCookie,
    cookie: setCookie.split(";")[0]!,
  };
}

/** Creates an account with this role and signs it in. */
export async function signedInStaff(role: string, email?: string) {
  const user = await createStaff(role, email);
  const { cookie } = await signIn(user.email);
  return { id: user.id, email: user.email, cookie, headers: new Headers({ cookie }) };
}

/** Pages rendered after this are for whoever holds the cookie. */
export function visitAs(cookie: string): void {
  pageRequest.headers = new Headers(cookie ? { cookie } : {});
}

/** Saves a flag through the API, as the admin screen does. */
export function putFlag(key: string, change: Partial<UpdateFeatureFlag>, cookie: string) {
  const settings: UpdateFeatureFlag = {
    enabled: true,
    defaultValue: false,
    startsAt: null,
    endsAt: null,
    targets: [],
    version: null,
    ...change,
  };
  return send("PUT", `/api/v1/feature-flags/${key}`, settings, cookie);
}

/** One person's audit entries of one action, oldest first. */
export const auditEntries = (action: string, actorId: string) =>
  db.auditEntry.findMany({
    where: { action, actorId },
    orderBy: { id: "asc" },
    omit: { id: true },
  });
