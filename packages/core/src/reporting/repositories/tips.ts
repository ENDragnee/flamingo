import type { ReportStaffMember } from "@waldo/contracts";
import type { Db, Tx } from "@waldo/db";
import type { DateRange } from "../domain/dates";
import { countedBillPaymentsSql, dayCondition } from "./money";

/**
 * The tips report's figures (EPIC-07/D10). Tips are the counted bill
 * payments' `tip` of `money.ts` (D4), credited to the bill's owner; this
 * file only groups them. Read-only.
 */

/** One owner's line of the tips report. */
export interface OwnerTips {
  owner: ReportStaffMember;
  tips: number;
  cashTips: number;
  paidBills: number;
}

interface OwnerTipsRow {
  id: string;
  name: string;
  roleKey: string;
  roleName: string;
  deactivated: boolean;
  tips: number;
  cashTips: number;
  paidBills: number;
}

/**
 * Every owner of a paid bill on the range's business days (D3), with the
 * Σ `tip` of their counted payments, the cash part, and their paid bills;
 * by tips, largest first, then by name (D10). An owner with no tip has 0.
 * Names and roles are the accounts' as they are now, deactivated ones
 * included.
 */
export async function ownerTips(db: Db | Tx, range: DateRange): Promise<OwnerTips[]> {
  const rows = await db.$queryRaw<OwnerTipsRow[]>`
    WITH counted AS (${countedBillPaymentsSql({ range })}),
    tips AS (
      SELECT "ownerId", SUM("tip")::int AS "tips",
             COALESCE(SUM("tip") FILTER (WHERE "method" = 'cash'), 0)::int AS "cashTips"
      FROM counted
      GROUP BY "ownerId"
    ),
    bills AS (
      SELECT b."ownerId", COUNT(*)::int AS "paidBills"
      FROM "BusinessDay" d
      JOIN "Bill" b ON b."businessDayId" = d."id"
      WHERE ${dayCondition({ range })} AND b."status" = 'paid'
      GROUP BY b."ownerId"
    )
    SELECT u."id", u."name", r."key" AS "roleKey", r."name"::text AS "roleName",
           u."banned" AS "deactivated",
           COALESCE(t."tips", 0)::int AS "tips", COALESCE(t."cashTips", 0)::int AS "cashTips",
           COALESCE(bl."paidBills", 0)::int AS "paidBills"
    FROM bills bl
    FULL JOIN tips t ON t."ownerId" = bl."ownerId"
    JOIN "User" u ON u."id" = COALESCE(bl."ownerId", t."ownerId")
    JOIN "Role" r ON r."key" = u."role"
    ORDER BY "tips" DESC, u."name" ASC, u."id" ASC`;
  return rows.map((row) => ({
    owner: {
      id: row.id,
      name: row.name,
      role: { key: row.roleKey, name: row.roleName },
      deactivated: row.deactivated,
    },
    tips: row.tips,
    cashTips: row.cashTips,
    paidBills: row.paidBills,
  }));
}
