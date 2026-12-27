import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";

import { check, modelNames, prismaCalls, runtimeDbImports } from "./lint.mjs";

const models = new Set(["bill", "businessDay"]);

describe("modelNames", () => {
  it("lowers the first letter of each model", () => {
    const schema =
      "model BusinessDay {\n  id String\n}\n\nenum Status {\n  open\n}\nmodel Bill {\n}\n";
    assert.deepEqual([...modelNames(schema)], ["businessDay", "bill"]);
  });
});

describe("prismaCalls", () => {
  it("finds model methods on any client", () => {
    const found = prismaCalls(
      "await ctx.db.bill.findMany({});\nawait tx.businessDay.update({});\n",
      models,
    );
    assert.deepEqual(
      found.map((call) => call.line),
      [1, 2],
    );
  });

  it("finds a model delegate passed on, and raw queries and transactions", () => {
    const found = prismaCalls(
      [
        "await conditionalUpdate(tx.bill, { where: {} });",
        "await tx.$queryRaw`SELECT 1`;",
        "await db.$executeRaw`DELETE`;",
        "await ctx.db.$transaction([]);",
      ].join("\n"),
      models,
    );
    assert.deepEqual(
      found.map((call) => call.line),
      [1, 2, 3, 4],
    );
  });

  it("leaves repository calls, views and unknown names alone", () => {
    const found = prismaCalls(
      [
        "const day = await findOpenDay(ctx.db);",
        "const total = bill.rounds.flatMap((round) => round.items);",
        "const label = payment.bill.number;",
        "await ctx.audit.inTransaction(tx, entry);",
        "items.findMany();",
      ].join("\n"),
      models,
    );
    assert.deepEqual(found, []);
  });
});

describe("runtimeDbImports", () => {
  it("allows type-only imports and refuses values", () => {
    const found = runtimeDbImports(
      [
        'import type { Db, Tx } from "@waldo/db";',
        'import { type Prisma } from "@waldo/db";',
        'import { withTx, type Tx } from "@waldo/db";',
        'import { ok } from "@waldo/shared";',
      ].join("\n"),
    );
    assert.deepEqual(
      found.map((imported) => imported.line),
      [3],
    );
  });
});

describe("check", () => {
  let root;
  const write = (file, text) => {
    const full = join(root, file);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, text);
  };

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "layers-"));
    write("packages/db/prisma/schema/base.prisma", "model Bill {\n}\n");
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  it("passes a moved module whose services call repositories", () => {
    write("packages/core/src/a/services/x.ts", "export const x = (db) => openBills(db);\n");
    write(
      "packages/core/src/a/repositories/x.ts",
      "export const openBills = (db) => db.bill.findMany();\n",
    );
    write("packages/core/src/b/application/y.ts", "export const y = (db) => db.bill.findMany();\n");
    assert.deepEqual(check(root, ["b"]), []);
  });

  it("refuses a Prisma call in a service, but not in a test", () => {
    write("packages/core/src/a/services/x.ts", "\nexport const x = (db) => db.bill.findMany();\n");
    write("packages/core/src/a/services/x.test.ts", "db.bill.findMany();\n");
    assert.deepEqual(check(root, []), [
      "packages/core/src/a/services/x.ts:2 a Prisma call in a service; move it to repositories/: db.bill.findMany",
    ]);
  });

  it("refuses a moved module that kept application/, and a listed module that has none", () => {
    write("packages/core/src/a/services/x.ts", "");
    write("packages/core/src/a/application/x.ts", "");
    write("packages/core/src/b/services/y.ts", "");
    const problems = check(root, ["b", "c"]);
    assert.equal(problems.length, 3);
    assert.match(problems[0], /"b" is moved \(no application\/\); delete it from NOT_YET_MOVED/);
    assert.match(problems[1], /NOT_YET_MOVED names "c", which is no module/);
    assert.match(problems[2], /^packages\/core\/src\/a\/application: a moved module/);
  });
});
