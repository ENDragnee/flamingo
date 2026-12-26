import { z } from "zod";

/** YagoutPay's live API root. */
export const YAGOUTPAY_LIVE_BASE_URL = "https://portal.yagoutpay.com/api/v1";
/** YagoutPay's sandbox API root: test keys only, TELEBIRR and CBE-MB only. */
export const YAGOUTPAY_SANDBOX_BASE_URL = "https://portal.yagoutpay.com/api/sandbox/v1";

export const YagoutPayConfigSchema = z.object({
  /** The publishable key (`yp_pk_live_…` or `yp_pk_test_…`). */
  clientId: z.string().min(1),
  /** The secret key (`yp_sk_…`). Never in the repository. */
  clientSecret: z.string().min(1),
  /** `YAGOUTPAY_LIVE_BASE_URL` or `YAGOUTPAY_SANDBOX_BASE_URL`, with no trailing slash. */
  baseUrl: z.url(),
  /** How long one request may take before it counts as unavailable. */
  timeoutMs: z.int().positive(),
  /** A token is renewed this many seconds before it ends. Default 60. */
  tokenRenewSeconds: z.int().nonnegative().default(60),
});

export type YagoutPayConfig = z.input<typeof YagoutPayConfigSchema> & {
  /** Default `() => new Date()`; decides when the cached token ends. */
  readonly clock?: () => Date;
};
