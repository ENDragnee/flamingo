import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { createClientEnv } from "./client";
import { findRepoRoot, loadHierarchicalEnv } from "./hierarchy";
import { createServerEnv, envProblemsFrom, InvalidEnvError } from "./server";

describe("createServerEnv", () => {
  it("returns typed values when every setting is valid", () => {
    const env = createServerEnv({
      server: { DATABASE_URL: z.url(), DATABASE_POOL_MAX: z.coerce.number().default(10) },
      runtimeEnv: { DATABASE_URL: "postgres://localhost/flamingo" },
    });
    expect(env.DATABASE_URL).toBe("postgres://localhost/flamingo");
    expect(env.DATABASE_POOL_MAX).toBe(10);
  });

  it("throws at start-up when a setting is missing", () => {
    expect(() => createServerEnv({ server: { DATABASE_URL: z.url() }, runtimeEnv: {} })).toThrow();
  });

  it("treats an empty string as unset", () => {
    expect(() =>
      createServerEnv({ server: { CRON_SECRET: z.string() }, runtimeEnv: { CRON_SECRET: "" } }),
    ).toThrow();
  });
});

describe("createClientEnv", () => {
  it("reads NEXT_PUBLIC_ settings", () => {
    const env = createClientEnv({
      client: { NEXT_PUBLIC_APP_URL: z.url() },
      runtimeEnv: { NEXT_PUBLIC_APP_URL: "http://localhost:3000" },
    });
    expect(env.NEXT_PUBLIC_APP_URL).toBe("http://localhost:3000");
  });
});

describe("loadHierarchicalEnv", () => {
  it("lets the more specific directory win, then real process.env", () => {
    const root = mkdtempSync(join(tmpdir(), "flamingo-env-"));
    const app = join(root, "apps/web");
    mkdirSync(app, { recursive: true });
    writeFileSync(join(root, "pnpm-workspace.yaml"), "");
    writeFileSync(join(root, ".env"), "A=root\nB=root\nC=${A}-x\n");
    writeFileSync(join(app, ".env"), "B=app\n");
    process.env.FLAMINGO_ENV_TEST = "real";
    writeFileSync(join(app, ".env.local"), "FLAMINGO_ENV_TEST=file\n");

    const env = loadHierarchicalEnv({ dirs: [root, app], mode: "development" });
    expect(env).toMatchObject({ A: "root", B: "app", C: "root-x", FLAMINGO_ENV_TEST: "real" });
    expect(findRepoRoot(app)).toBe(root);
    delete process.env.FLAMINGO_ENV_TEST;
  });
});

describe("InvalidEnvError", () => {
  it("names every failing setting without echoing values", () => {
    const thrown = (() => {
      try {
        createServerEnv({
          server: { DATABASE_URL: z.url(), SECRET: z.string().min(32) },
          runtimeEnv: { SECRET: "short-secret-value" },
          onValidationError: (issues) => {
            throw new InvalidEnvError(
              envProblemsFrom(issues, { SECRET: "short-secret-value" }),
              "Copy .env.example to .env.",
            );
          },
        });
      } catch (error) {
        return error;
      }
    })();
    expect(thrown).toBeInstanceOf(InvalidEnvError);
    const message = (thrown as InvalidEnvError).message;
    expect(message).toMatch(
      /^Invalid environment settings:\n {2}- DATABASE_URL: not set\n {2}- SECRET: .+/,
    );
    expect(message).not.toContain("SECRET: not set");
    expect(message).toContain("Copy .env.example to .env.");
    expect(message).not.toContain("short-secret-value");
  });
});
