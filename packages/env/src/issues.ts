import type { StandardSchemaV1 } from "@t3-oss/env-core";

/** One failing setting: its name and why it failed. Never its value, which may be a secret. */
export interface EnvProblem {
  name: string;
  message: string;
}

/**
 * Turns validator issues into one problem per setting. Pass the env that was
 * checked, and a setting absent from it (or empty) is reported as "not set"
 * rather than as a type error.
 */
export function envProblemsFrom(
  issues: readonly StandardSchemaV1.Issue[],
  runtimeEnv?: Record<string, string | undefined>,
): EnvProblem[] {
  return issues.map((issue) => {
    const [first] = issue.path ?? [];
    const key = typeof first === "object" && first !== null ? first.key : first;
    if (key === undefined) return { name: "(settings)", message: issue.message };
    const name = String(key);
    const unset = runtimeEnv !== undefined && !runtimeEnv[name];
    return { name, message: unset ? "not set" : issue.message };
  });
}

/**
 * Thrown when settings are missing or malformed. The message lists every
 * failing setting on its own line, so a start-up failure says what to fix.
 */
export class InvalidEnvError extends Error {
  declare readonly problems: readonly EnvProblem[];

  constructor(problems: readonly EnvProblem[], hint?: string) {
    const lines = problems.map((p) => `  - ${p.name}: ${p.message}`);
    super(["Invalid environment settings:", ...lines, ...(hint ? ["", hint] : [])].join("\n"));
    this.name = "InvalidEnvError";
    // Not enumerable, so a logged error shows the readable message only.
    Object.defineProperty(this, "problems", { value: problems, enumerable: false });
  }
}
