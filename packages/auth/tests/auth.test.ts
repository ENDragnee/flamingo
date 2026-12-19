import { createDb, type Db } from "@waldo/db";
import { isUuid, newId } from "@waldo/shared";
import { testDatabaseUrl } from "@waldo/testing/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  createAuth,
  createSessionAuthenticator,
  INVALID_CREDENTIALS,
  type AuthConfig,
} from "../src/server";

const ROLES = ["admin", "waiter", "cashier"] as const;
const EXPIRY = 12 * 60 * 60;

const config: AuthConfig = {
  secret: "test-secret-that-is-at-least-32-characters-long",
  baseUrl: "http://localhost:3000",
  trustedOrigins: [],
  sessionExpirySeconds: EXPIRY,
  minPasswordLength: 8,
  rateLimit: {
    enabled: false,
    default: { windowSeconds: 60, max: 100 },
    credentials: { windowSeconds: 60, max: 5 },
  },
  useSecureCookies: false,
};

let db: Db;
let auth: ReturnType<typeof makeAuth>;
const failures: { email: string; reason: string }[] = [];

function makeAuth() {
  return createAuth({
    prisma: db,
    config,
    roles: ROLES,
    managerRoles: ["admin"],
    defaultRole: "waiter",
    generateId: newId,
    userFields: {
      mustChangePassword: { type: "boolean", required: false, defaultValue: false, input: false },
    },
    onSignInFailed: ({ email, reason }) => {
      failures.push({ email, reason });
      throw new Error("a failing audit must not change the response");
    },
  });
}

/** Signs in over HTTP, through the same handler the app mounts. */
async function signIn(email: string, password: string) {
  const response = await auth.handler(
    new Request(`${config.baseUrl}/api/auth/sign-in/email`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: config.baseUrl },
      body: JSON.stringify({ email, password }),
    }),
  );
  const cookie = response.headers.get("set-cookie")?.split(";")[0] ?? "";
  return { response, body: await response.text(), headers: new Headers({ cookie }) };
}

async function createAccount(
  email: string,
  role: (typeof ROLES)[number],
  password = "correct-horse",
) {
  const { user } = await auth.api.createUser({
    body: { email, password, name: email.split("@")[0]!, role },
  });
  return user;
}

beforeAll(() => {
  db = createDb({ url: testDatabaseUrl(), poolMax: 2 });
  auth = makeAuth();
});

afterAll(() => db.$disconnect());

describe("createAuth", () => {
  it("signs in with the right password, with a UUID session that never extends", async () => {
    await createAccount("ada@example.com", "waiter");
    const { response, headers } = await signIn("ada@example.com", "correct-horse");
    expect(response.status).toBe(200);

    const session = await auth.api.getSession({ headers });
    expect(session?.user.email).toBe("ada@example.com");
    expect(isUuid(session!.session.id)).toBe(true);
    expect(isUuid(session!.user.id)).toBe(true);
    const lifetime =
      (session!.session.expiresAt.getTime() - session!.session.createdAt.getTime()) / 1000;
    expect(Math.round(lifetime)).toBe(EXPIRY);

    const again = await auth.api.getSession({ headers });
    expect(again!.session.expiresAt.getTime()).toBe(session!.session.expiresAt.getTime());
  });

  it("refuses a session past its expiry", async () => {
    await createAccount("old@example.com", "waiter");
    const { headers } = await signIn("old@example.com", "correct-horse");
    const session = await auth.api.getSession({ headers });
    await db.session.update({
      where: { id: session!.session.id },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    expect(await auth.api.getSession({ headers })).toBeNull();
  });

  it("gives a wrong password and a deactivated account the same message", async () => {
    const user = await createAccount("bo@example.com", "waiter");
    const wrong = await signIn("bo@example.com", "not-the-password");
    await db.user.update({ where: { id: user.id }, data: { banned: true } });
    const banned = await signIn("bo@example.com", "correct-horse");

    expect(wrong.response.status).toBe(401);
    expect(banned.response.status).toBe(wrong.response.status);
    expect(banned.body).toBe(wrong.body);
    expect(JSON.parse(wrong.body)).toEqual(INVALID_CREDENTIALS);
    expect(failures.filter((f) => f.email === "bo@example.com")).toEqual([
      { email: "bo@example.com", reason: "invalid-credentials" },
      { email: "bo@example.com", reason: "deactivated" },
    ]);
  });

  it("reports an unknown email as a failed sign-in, lowercased", async () => {
    await signIn("Nobody@Example.com", "whatever-password");
    expect(failures).toContainEqual({ email: "nobody@example.com", reason: "invalid-credentials" });
  });

  it("lets an account sign in once its ban has expired", async () => {
    const user = await createAccount("lapsed@example.com", "waiter");
    await db.user.update({
      where: { id: user.id },
      data: { banned: true, banExpires: new Date(Date.now() - 1000) },
    });
    expect((await signIn("lapsed@example.com", "correct-horse")).response.status).toBe(200);
  });

  it("ends every session of an account when an admin bans it", async () => {
    await createAccount("root@example.com", "admin");
    const adminSession = await signIn("root@example.com", "correct-horse");
    const target = await createAccount("cy@example.com", "cashier");
    const targetSession = await signIn("cy@example.com", "correct-horse");
    expect(await auth.api.getSession({ headers: targetSession.headers })).not.toBeNull();

    await auth.api.banUser({ body: { userId: target.id }, headers: adminSession.headers });
    expect(await auth.api.getSession({ headers: targetSession.headers })).toBeNull();
  });

  it("lets only manager roles use the admin endpoints", async () => {
    await createAccount("dee@example.com", "waiter");
    const waiter = await signIn("dee@example.com", "correct-horse");
    await expect(
      auth.api.createUser({
        body: { email: "new@example.com", password: "correct-horse", name: "New", role: "waiter" },
        headers: waiter.headers,
      }),
    ).rejects.toMatchObject({ statusCode: 403 });
  });

  it("refuses public sign-up", async () => {
    const response = await auth.api.signUpEmail({
      body: { email: "self@example.com", password: "correct-horse", name: "Self" },
      asResponse: true,
    });
    expect(response.ok).toBe(false);
    expect(await db.user.count({ where: { email: "self@example.com" } })).toBe(0);
  });

  it("never returns a password or hash", async () => {
    await createAccount("eve@example.com", "waiter", "a-secret-passphrase");
    const { body, headers } = await signIn("eve@example.com", "a-secret-passphrase");
    const session = JSON.stringify(await auth.api.getSession({ headers }));
    const hash = (await db.account.findFirst({ where: { user: { email: "eve@example.com" } } }))!
      .password!;
    for (const text of [body, session]) {
      expect(text).not.toContain("a-secret-passphrase");
      expect(text).not.toContain(hash);
      expect(text).not.toMatch(/"password"/);
    }
  });
});

describe("createSessionAuthenticator", () => {
  it("turns the session cookie into a principal with the user's extra fields", async () => {
    await createAccount("fay@example.com", "cashier");
    const { headers } = await signIn("fay@example.com", "correct-horse");
    const authenticate = createSessionAuthenticator(auth, ROLES);
    const principal = await authenticate(headers);
    expect(principal).toMatchObject({ email: "fay@example.com", roles: ["cashier"] });
    expect(principal!.attributes.mustChangePassword).toBe(false);
    expect(await authenticate(new Headers())).toBeNull();
  });

  it("refuses an account whose role the app does not know", async () => {
    const user = await createAccount("gus@example.com", "waiter");
    const { headers } = await signIn("gus@example.com", "correct-horse");
    expect(await createSessionAuthenticator(auth, ["admin"] as const)(headers)).toBeNull();
    expect(user.role).toBe("waiter");
  });
});
