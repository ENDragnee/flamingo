import { createDb, type Db } from "@waldo/db";
import { isUuid, newId } from "@waldo/shared";
import { testDatabaseUrl } from "@waldo/testing/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  createAuth,
  createSessionAuthenticator,
  INVALID_CREDENTIALS,
  PASSWORD_UNCHANGED,
  type AuthConfig,
  type SessionAccount,
} from "../src/server";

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
const passwordChanges: string[] = [];
const failures: { email: string; reason: string }[] = [];

function makeAuth() {
  return createAuth({
    prisma: db,
    config,
    defaultRole: "waiter",
    generateId: newId,
    userFields: {
      mustChangePassword: { type: "boolean", required: false, defaultValue: false, input: false },
    },
    onSignInFailed: ({ email, reason }) => {
      failures.push({ email, reason });
      throw new Error("a failing audit must not change the response");
    },
    onPasswordChanged: ({ userId }) => {
      passwordChanges.push(userId);
    },
  });
}

/** Signs in over HTTP, through the same handler the app mounts. */
async function post(path: string, body: unknown, cookie = "") {
  return auth.handler(
    new Request(`${config.baseUrl}/api/auth${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: config.baseUrl, cookie },
      body: JSON.stringify(body),
    }),
  );
}

async function signIn(email: string, password: string) {
  const response = await post("/sign-in/email", { email, password });
  const cookie = response.headers.get("set-cookie")?.split(";")[0] ?? "";
  return { response, body: await response.text(), headers: new Headers({ cookie }) };
}

async function createAccount(email: string, role: string, password = "correct-horse") {
  const { user } = await auth.api.createUser({
    // The plugin's type names only its own two roles; it stores any key.
    body: { email, password, name: email.split("@")[0]!, role: role as "user" },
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

  it("serves none of the admin endpoints over HTTP, admin included", async () => {
    await createAccount("dee@example.com", "admin");
    const admin = await signIn("dee@example.com", "correct-horse");
    const cookie = admin.headers.get("cookie")!;
    const paths = Object.values(auth.api)
      .map((endpoint) => (endpoint as { path?: string }).path)
      .filter((path) => path?.startsWith("/admin/"));
    expect(paths).toContain("/admin/create-user");
    const served: string[] = [];
    for (const path of paths.flatMap((p) => [p!, `${p}/`])) {
      if ((await post(path, {}, cookie)).status !== 404) served.push(path);
    }
    expect(served).toEqual([]);
  });

  // EPIC-01/D2: why staff management does not go through these calls.
  it("creates an account with any role server-side, but knows no app role as a manager", async () => {
    await db.role.create({ data: { key: "host", name: "Host" } });
    const host = await createAccount("host@example.com", "host");
    expect(host.role).toBe("host");
    const { headers } = await signIn("host@example.com", "correct-horse");
    const target = await createAccount("target@example.com", "waiter");
    const body = { userId: target.id };
    for (const call of [
      () => auth.api.banUser({ body, headers }),
      () => auth.api.setRole({ body: { ...body, role: "admin" }, headers }),
      () => auth.api.setUserPassword({ body: { ...body, newPassword: "another-one" }, headers }),
    ]) {
      await expect(call()).rejects.toMatchObject({ statusCode: 403 });
    }
  });

  it("reports a changed password, and refuses keeping the same one", async () => {
    const user = await createAccount("temp@example.com", "waiter");
    const cookie = (await signIn("temp@example.com", "correct-horse")).headers.get("cookie")!;
    const change = (currentPassword: string, newPassword: string) =>
      post("/change-password", { currentPassword, newPassword }, cookie);

    const same = await change("correct-horse", "correct-horse");
    expect(same.status).toBe(400);
    expect(await same.json()).toEqual(PASSWORD_UNCHANGED);
    expect((await change("wrong-guess", "battery-staple")).ok).toBe(false);
    expect(passwordChanges).toEqual([]);

    expect((await change("correct-horse", "battery-staple")).status).toBe(200);
    expect(passwordChanges).toEqual([user.id]);
    expect((await signIn("temp@example.com", "battery-staple")).response.status).toBe(200);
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
  const resolve = async ({ id, role, attributes }: SessionAccount) =>
    role === "cashier" ? { id, role, grants: [], attributes } : null;

  it("passes the account and its extra fields to resolve", async () => {
    await createAccount("fay@example.com", "cashier");
    const { headers } = await signIn("fay@example.com", "correct-horse");
    const authenticate = createSessionAuthenticator(auth, resolve);
    const principal = await authenticate(headers);
    expect(principal).toMatchObject({ role: "cashier", attributes: { mustChangePassword: false } });
    expect(await authenticate(new Headers())).toBeNull();
  });

  it("refuses an account that resolve refuses", async () => {
    await createAccount("gus@example.com", "waiter");
    const { headers } = await signIn("gus@example.com", "correct-horse");
    expect(await createSessionAuthenticator(auth, resolve)(headers)).toBeNull();
  });
});
