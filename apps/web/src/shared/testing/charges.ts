import type { Charge } from "@waldo/api-client";

/** A Telebirr charge of 1,100 ETB on a bill's first part, waiting for the guest. */
export const chargeOf = (charge: Partial<Charge> = {}): Charge => ({
  id: "charge-1",
  billPartId: "part-1",
  method: "telebirr",
  provider: "simulated",
  amount: 110_000,
  tip: 0,
  phoneMasked: "09•••••678",
  status: "pending",
  failure: null,
  action: { kind: "ussd_push" },
  providerRef: null,
  createdAt: new Date().toISOString(),
  expiresAt: new Date(Date.now() + 90_000).toISOString(),
  settledAt: null,
  ...charge,
});

/** What a bill or a folio says of a charge that waits on it. */
export const pendingOf = ({ id, method, amount, expiresAt }: Charge) => ({
  id,
  method,
  amount,
  expiresAt,
});
