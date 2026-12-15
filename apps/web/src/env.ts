import { parseServerEnv } from "./env-schema";

/** The validated server settings. Read settings from here, never from `process.env`. */
export const env = parseServerEnv(process.env);
