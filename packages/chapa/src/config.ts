import { z } from "zod";

/** Chapa API v2. Pass it as `baseUrl`; the app decides, so tests can point elsewhere. */
export const CHAPA_BASE_URL = "https://api.chapa.global/v2";

export const ChapaConfigSchema = z.object({
  /** The secret key from Chapa's dashboard (`CHASECK-…`). Never in the repository. */
  secretKey: z.string().min(1),
  /** Chapa's API root, such as `CHAPA_BASE_URL`, with no trailing slash. */
  baseUrl: z.url(),
  /** How long one request may take before it counts as unavailable. */
  timeoutMs: z.int().positive(),
});

export type ChapaConfig = z.input<typeof ChapaConfigSchema>;
