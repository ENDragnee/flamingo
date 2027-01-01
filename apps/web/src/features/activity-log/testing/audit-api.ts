import {
  configureApiClient,
  type AuditActors,
  type AuditEntry,
  type AuditEntryDetail,
} from "@waldo/api-client";
import { http, HttpResponse } from "msw";
import { refuse } from "@/shared/testing/refusals";

export const ME = "admin-1";
export const MERON = { id: "11111111-1111-4111-8111-111111111111", name: "Meron Tadesse" };

/** Meron voided a bill at 20:00 on 30 December in Addis Ababa. */
export const entryOf = (id: string, entry: Partial<AuditEntry> = {}): AuditEntry => ({
  id,
  at: "2026-12-30T17:00:05.000Z",
  actor: MERON,
  actorLabel: MERON.name,
  action: "bill.voided",
  entityType: "bill",
  entityId: "bill-12",
  reason: null,
  category: "mutation",
  outcome: "success",
  severity: "info",
  ...entry,
});

export const detailOf = (
  entry: AuditEntry,
  detail: Partial<AuditEntryDetail> = {},
): AuditEntryDetail => ({
  ...entry,
  before: null,
  after: null,
  changes: { changes: [], truncated: false },
  metadata: null,
  requestId: null,
  ipAddress: null,
  userAgent: null,
  ...detail,
});

interface AuditWorld {
  entries?: AuditEntry[];
  details?: AuditEntryDetail[];
  actors?: AuditActors["actors"];
  pageSize?: number;
}

/** The audit routes (EPIC-07/D13, D14), with the queries they were asked. */
export function createAuditApi({
  entries = [],
  details = [],
  actors = [{ ...MERON, deactivated: false }],
  pageSize = 50,
}: AuditWorld = {}) {
  configureApiClient("http://localhost/api/v1");
  const reads: string[] = [];
  const exports: string[] = [];
  return {
    reads,
    exports,
    handlers: [
      http.get("*/api/v1/audit", ({ request }) => {
        const { search, searchParams } = new URL(request.url);
        reads.push(decodeURIComponent(search));
        const start = Number(searchParams.get("cursor") ?? 0);
        const actorId = searchParams.get("actorId");
        const entityId = searchParams.get("entityId");
        const found = entries.filter(
          (entry) =>
            (!actorId || entry.actor?.id === actorId) && (!entityId || entry.entityId === entityId),
        );
        const end = start + pageSize;
        return HttpResponse.json({
          data: {
            entries: found.slice(start, end),
            nextCursor: end < found.length ? String(end) : null,
          },
        });
      }),
      http.get("*/api/v1/audit/actors", () => HttpResponse.json({ data: { actors } })),
      http.get("*/api/v1/audit/export", ({ request }) => {
        exports.push(decodeURIComponent(new URL(request.url).search));
        return new HttpResponse("\uFEFFEntry,At\r\n1,2026-12-30\r\n", {
          headers: {
            "content-type": "text/csv; charset=utf-8",
            "content-disposition":
              'attachment; filename="flamingo-audit-2026-12-30-to-2026-12-30.csv"',
          },
        });
      }),
      http.get<{ id: string }>("*/api/v1/audit/:id", ({ params: { id } }) => {
        const detail = details.find((one) => one.id === id);
        return detail
          ? HttpResponse.json({ data: detail })
          : refuse(404, "not_found", "No such audit entry");
      }),
    ],
  };
}
