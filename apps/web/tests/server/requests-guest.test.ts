import { afterAll, describe, expect, it } from "vitest";
import { audit } from "@/server/audit";
import { db } from "@/server/db";
import { guestFlag, guestFlags } from "@/server/feature-flags";
import { createFormTokens } from "@/server/form-token";
import { putFlag, signedInStaff } from "./helpers";

/**
 * The base's guest pieces (FEATURE-0801 task 1.5): the request forms'
 * token (EPIC-08/D5, layer 3) and the flags as a guest sees them (D7).
 */
afterAll(async () => {
  await audit.shutdown();
  await db.$disconnect();
});

describe("the form token (D5)", () => {
  let now = new Date("2026-12-28T09:00:00Z");
  const tokens = createFormTokens({ secret: "a-test-secret-for-form-tokens", now: () => now });
  const issued = tokens.issue();
  const [issuedAt, mac] = issued.split(".") as [string, string];

  it("reads its own token's age", () => {
    expect(tokens.ageOf(issued)).toBe(0);
    now = new Date(now.getTime() + 4_000);
    expect(tokens.ageOf(issued)).toBe(4_000);
  });

  it("refuses a token signed with another secret", () => {
    const other = createFormTokens({ secret: "another-secret", now: () => now });
    expect(tokens.ageOf(other.issue())).toBeNull();
  });

  it("refuses a token whose time was changed, to look older or newer", () => {
    expect(tokens.ageOf(`${Number(issuedAt) - 10_000}.${mac}`)).toBeNull();
    expect(tokens.ageOf(`${Number(issuedAt) + 1}.${mac}`)).toBeNull();
  });

  it("refuses a reshaped token", () => {
    for (const reshaped of [
      "",
      issuedAt,
      `${issuedAt}.`,
      `.${mac}`,
      `${issuedAt}.${mac}.extra`,
      `+${issuedAt}.${mac}`,
      `0${issuedAt}.${mac}`,
      `${issuedAt}e0.${mac}`,
      `${issuedAt}.${mac.slice(0, -1)}`,
      `${issuedAt}.${mac}A`,
      `${issuedAt}.${Buffer.from(mac, "base64url").toString("hex")}`,
    ]) {
      expect({ reshaped, age: tokens.ageOf(reshaped) }).toEqual({ reshaped, age: null });
    }
  });

  it("does not pass as a realtime token's mac", async () => {
    const { createHmac } = await import("node:crypto");
    const realtimeMac = createHmac("sha256", "a-test-secret-for-form-tokens")
      .update(`realtime:${issuedAt}`)
      .digest("base64url");
    expect(tokens.ageOf(`${issuedAt}.${realtimeMac}`)).toBeNull();
  });
});

describe("guest flags (D7)", () => {
  it("answer a flag's default for a guest, whatever its role targets say", async () => {
    const admin = await signedInStaff("admin", "guest-flags-boss@example.et");
    const target = (value: boolean) => [{ targetType: "role" as const, subjectId: "admin", value }];

    expect(
      (await putFlag("requests", { defaultValue: false, targets: target(true) }, admin.cookie))
        .status,
    ).toBe(200);
    expect(await guestFlag("requests")).toBe(false);
    expect((await guestFlags()).requests).toBe(false);

    expect(
      (
        await putFlag(
          "requests",
          { defaultValue: true, targets: target(false), version: 0 },
          admin.cookie,
        )
      ).status,
    ).toBe(200);
    expect(await guestFlag("requests")).toBe(true);
    expect(await guestFlags()).toEqual({ requests: true, inn: true, lounge: true });

    expect(
      (await putFlag("requests", { defaultValue: true, targets: [], version: 1 }, admin.cookie))
        .status,
    ).toBe(200);
  });
});
