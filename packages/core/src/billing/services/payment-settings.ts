import {
  gatewayMethodSchema,
  paymentProviderSchema,
  type FieldError,
  type GatewayMethod,
  type PaymentProvider as ProviderName,
  type PaymentSettingsView,
  type UpdatePaymentSettings,
} from "@waldo/contracts";
import type { Db, Tx } from "@waldo/db";
import { err, ok, type Result } from "@waldo/shared";
import type { DomainError } from "../../context";
import { withTx } from "../../transaction";
import {
  clearMethodProvider,
  DEFAULT_DISCOUNT_LIMIT,
  ensureVenueSettings,
  methodProviders,
  readVenuePayments,
  setMethodProvider,
  updateDiscountLimit,
} from "../repositories/payment-settings";
import { usable, type ChargeCtx, type Payments } from "./gateway";

const MANAGE = "settings.payments.manage";

const PROVIDER_TEXT: Record<ProviderName, string> = {
  chapa: "Chapa",
  yagoutpay: "YagoutPay",
  simulated: "The simulated provider",
};
const METHOD_TEXT: Record<GatewayMethod, string> = {
  card: "Card",
  telebirr: "Telebirr",
  cbe_birr: "CBE Birr",
};

async function read(db: Db | Tx, payments: Payments): Promise<PaymentSettingsView> {
  // One after the other: inside a transaction they share a connection.
  const venue = await readVenuePayments(db);
  const rows = await methodProviders(db);
  const stored = new Map(rows.map((row) => [row.method, row.provider]));
  return {
    discountLimit: venue?.discountLimit ?? DEFAULT_DISCOUNT_LIMIT,
    methods: gatewayMethodSchema.options.map((method) => {
      const provider = stored.get(method) ?? null;
      return { method, provider, resolved: usable(payments, method, provider ?? "simulated") };
    }),
    available: paymentProviderSchema.options.filter((name) => payments.registry.isEnabled(name)),
    version: venue?.version ?? 0,
  };
}

/**
 * `GET /settings/payments` (EPIC-04/D12, `settings.payments.manage`): the
 * discount limit, the provider set for each gateway method with the one new
 * charges use now, and the providers switched on in this deployment.
 */
export async function getPaymentSettings(
  ctx: ChargeCtx,
): Promise<Result<PaymentSettingsView, DomainError>> {
  ctx.access.assert(ctx.actor, MANAGE);
  return ok(await read(ctx.db, ctx.payments));
}

/**
 * `PUT /settings/payments` (D12): the discount limit and the provider of
 * each method, with the version read (a stale one is `record_changed`). A
 * provider switched off in this deployment, or one that does not take the
 * method, cannot be saved. `null` clears a method's provider. A charge keeps
 * its own provider, so the change applies to new charges only. Audited as
 * `settings.payments-changed`.
 */
export async function updatePaymentSettings(
  ctx: ChargeCtx,
  input: UpdatePaymentSettings,
): Promise<Result<PaymentSettingsView, DomainError>> {
  ctx.access.assert(ctx.actor, MANAGE);
  const fields: FieldError[] = [];
  const seen = new Set<GatewayMethod>();
  for (const [i, { method, provider }] of input.methods.entries()) {
    if (seen.has(method)) {
      fields.push({ field: `methods.${i}.method`, messages: ["Each method is set once"] });
    }
    seen.add(method);
    if (provider === null || usable(ctx.payments, method, provider) !== null) continue;
    fields.push({
      field: `methods.${i}.provider`,
      messages: [
        ctx.payments.registry.isEnabled(provider)
          ? `${PROVIDER_TEXT[provider]} does not take ${METHOD_TEXT[method]}`
          : `${PROVIDER_TEXT[provider]} is switched off in this deployment`,
      ],
    });
  }
  if (fields.length > 0)
    return err({ code: "validation", message: "Some fields are not valid", fields });

  return withTx(ctx.db, async (tx): Promise<Result<PaymentSettingsView, DomainError>> => {
    await ensureVenueSettings(tx);
    const before = await read(tx, ctx.payments);
    const moved = await updateDiscountLimit(tx, input.version, input.discountLimit);
    if (!moved.ok) return moved;

    for (const { method, provider } of input.methods) {
      if (provider === null) {
        await clearMethodProvider(tx, method);
        continue;
      }
      await setMethodProvider(tx, method, provider, ctx.actor.id);
    }
    const after = await read(tx, ctx.payments);
    const stored = (view: PaymentSettingsView) => ({
      discountLimit: view.discountLimit,
      methods: Object.fromEntries(view.methods.map((row) => [row.method, row.provider])),
    });
    await ctx.audit.inTransaction(tx, {
      action: "settings.payments-changed",
      target: { type: "settings", id: "payments", label: "Payment settings" },
      actor: { id: ctx.actor.id, label: ctx.actor.name },
      before: stored(before),
      after: stored(after),
      request: ctx.request,
    });
    return ok(after);
  });
}
