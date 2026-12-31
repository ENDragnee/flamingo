import type { TableQrCode } from "@waldo/contracts";
import { isAuthorizationError } from "@waldo/authz";
import { afterAll, expect, it } from "vitest";
import { audit } from "@/server/audit";
import { db } from "@/server/db";
import { drawCode, drawnTableCodes } from "@/server/table-codes";
import { tableWithQr } from "./calls-helpers";
import { ORIGIN, post, signedInStaff, visitAs } from "./helpers";
import { data } from "./venue-helpers";

/**
 * The tables' codes as the print pages draw them (FEATURE-0811, task 11.2;
 * EPIC-08/D19), against a real database: only for whoever may manage tables,
 * and always the code that works now.
 */
afterAll(async () => {
  await audit.shutdown();
  await db.$disconnect();
});

const admin = await signedInStaff("admin", "codes-boss@example.et");
const waiter = await signedInStaff("waiter", "codes-waiter@example.et");

it("draws each live table's own link, and the new one once it is replaced", async () => {
  const table = await tableWithQr("P1", admin.cookie);
  visitAs(admin.cookie);
  const drawn = async () => (await drawnTableCodes())?.codes.find((code) => code.id === table.id);
  expect(await drawn()).toMatchObject({
    label: "P1",
    version: table.version,
    image: drawCode(`${ORIGIN}/t/${table.qrCode}`),
  });

  const { link } = await data<TableQrCode>(
    await post(
      `/api/v1/venue/tables/${table.id}/qr-code`,
      { version: table.version },
      admin.cookie,
    ),
  );
  expect((await drawn())?.image).toBe(drawCode(link));
});

it("draws nothing for a waiter", async () => {
  visitAs(waiter.cookie);
  await expect(drawnTableCodes()).rejects.toSatisfy(isAuthorizationError);
});
