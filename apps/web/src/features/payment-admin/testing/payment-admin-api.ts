import { configureApiClient, type Payment, type PaymentReviewEntry } from "@waldo/api-client";
import { http, HttpResponse } from "msw";
import { changed, refuse } from "@/shared/testing/refusals";
import type { PaymentSettings, SettingsUpdate } from "../view-models/settings";

/** A Telebirr payment of 570 ETB on Table 4, entered by hand at 20:00 in Addis Ababa. */
export function manualEntry(
  payment: Partial<Payment> = {},
  entry: Partial<PaymentReviewEntry> = {},
): PaymentReviewEntry {
  return {
    payment: {
      id: "payment-1",
      method: "telebirr",
      entry: "manual",
      amount: 57_000,
      tip: 0,
      reference: "TB-1",
      manualReason: "Telebirr was down",
      isOverpayment: false,
      takenBy: { id: "waiter-1", name: "Hana Girma" },
      at: "2026-12-30T17:00:00.000Z",
      reviewedBy: null,
      reviewedAt: null,
      ...payment,
    },
    bill: { id: "bill-1", number: 12, label: "Table 4" },
    flag: "manual",
    ...entry,
  };
}

/** A CBE Birr charge of 300 ETB and a 20 ETB tip, confirmed after the bill was paid. */
export const overpaymentEntry = (): PaymentReviewEntry =>
  manualEntry(
    {
      id: "payment-2",
      method: "cbe_birr",
      entry: "gateway",
      amount: 30_000,
      tip: 2_000,
      reference: "CBE-9",
      manualReason: null,
      isOverpayment: true,
    },
    { bill: { id: "bill-2", number: 13, label: "Table 7" }, flag: "overpayment" },
  );

/** The review list (EPIC-04/D10), with what was sent and what others did. */
export function createReviewHandlers(initial: readonly PaymentReviewEntry[]) {
  configureApiClient("http://localhost/api/v1");
  let entries = [...initial];
  const reviewedElsewhere = new Set<string>();
  const received: { id: string; key: string | null }[] = [];
  return {
    received,
    /** Someone else reviews it, and no signal has come yet. */
    reviewElsewhere: (id: string) => {
      entries = entries.filter(({ payment }) => payment.id !== id);
      reviewedElsewhere.add(id);
    },
    handlers: [
      http.get("*/api/v1/payments/review", () => HttpResponse.json({ data: entries })),
      http.post<{ id: string }>("*/api/v1/payments/:id/review", ({ params: { id }, request }) => {
        received.push({ id, key: request.headers.get("idempotency-key") });
        if (reviewedElsewhere.has(id)) {
          return refuse(409, "record_changed", "This payment was already reviewed");
        }
        const entry = entries.find(({ payment }) => payment.id === id);
        if (!entry) return refuse(404, "not_found", "No such payment");
        entries = entries.filter((other) => other !== entry);
        return HttpResponse.json({ data: entry });
      }),
    ],
  };
}

/** Chapa is on and charges Telebirr; nothing is set for the others. */
export const settingsOf = (settings: Partial<PaymentSettings> = {}): PaymentSettings => ({
  discountLimit: 20_000,
  methods: [
    { method: "card", provider: null, resolved: null },
    { method: "telebirr", provider: "chapa", resolved: "chapa" },
    { method: "cbe_birr", provider: null, resolved: null },
  ],
  available: ["chapa", "yagoutpay"],
  version: 3,
  ...settings,
});

/** The payment settings (EPIC-04/D12), with what was sent and what others did. */
export function createSettingsHandlers(initial = settingsOf()) {
  configureApiClient("http://localhost/api/v1");
  let settings = initial;
  const received: SettingsUpdate[] = [];
  return {
    received,
    /** Someone else saves other settings. */
    changeElsewhere: (change: Partial<PaymentSettings>) => {
      settings = { ...settings, ...change, version: settings.version + 1 };
    },
    handlers: [
      http.get("*/api/v1/settings/payments", () => HttpResponse.json({ data: settings })),
      http.put("*/api/v1/settings/payments", async ({ request }) => {
        const body = (await request.json()) as SettingsUpdate;
        received.push(body);
        const fields = body.methods.flatMap(({ method, provider }, index) => {
          const field = `methods.${index}.provider`;
          if (method === "card" && provider === "chapa") {
            return [{ field, messages: ["Chapa does not take Card"] }];
          }
          return provider && !settings.available.includes(provider)
            ? [{ field, messages: ["It is switched off in this deployment"] }]
            : [];
        });
        if (fields.length > 0) {
          return refuse(422, "validation", "Some fields are not valid", { fields });
        }
        if (body.version !== settings.version) return changed();
        settings = {
          ...settings,
          discountLimit: body.discountLimit,
          methods: settings.methods.map((row) => {
            const sent = body.methods.find(({ method }) => method === row.method);
            return sent ? { ...sent, resolved: sent.provider } : row;
          }),
          version: settings.version + 1,
        };
        return HttpResponse.json({ data: settings });
      }),
    ],
  };
}
