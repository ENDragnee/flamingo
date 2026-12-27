/**
 * The module layering checks dependency-cruiser cannot make (DEC-0044,
 * EPIC-11/D6): a core module's `services/` make no Prisma calls, and each
 * module is either moved to `domain/`, `services/` and `repositories/` or
 * listed in `NOT_YET_MOVED` with its old `application/` folder.
 *
 *   pnpm lint:layers
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import ts from "typescript";

/**
 * Core modules still in the old layout (`application/`), which the layer
 * rules skip. A lane that moves a module deletes its name here, in the same
 * change (EPIC-11/D8).
 */
export const NOT_YET_MOVED = ["billing", "menu", "service", "staff", "venue"];

/** Prisma model delegate methods: `tx.<model>.<method>(…)`. */
const MODEL_METHODS = new Set([
  "aggregate",
  "count",
  "create",
  "createMany",
  "createManyAndReturn",
  "delete",
  "deleteMany",
  "findFirst",
  "findFirstOrThrow",
  "findMany",
  "findUnique",
  "findUniqueOrThrow",
  "groupBy",
  "update",
  "updateMany",
  "updateManyAndReturn",
  "upsert",
]);

/** Client methods that run SQL or open a transaction of their own. */
const CLIENT_METHODS = new Set([
  "$executeRaw",
  "$executeRawUnsafe",
  "$queryRaw",
  "$queryRawUnsafe",
  "$transaction",
]);

/** Names a Prisma client or transaction usually goes by. */
const CLIENT_NAMES = /^(?:.*\.)?(?:db|tx|prisma|client)$/;

/** The client's delegate names (`businessDay`) for each `model BusinessDay {` in the schema. */
export function modelNames(schema) {
  return new Set(
    [...schema.matchAll(/^model\s+(\w+)\s*\{/gm)].map(
      ([, name]) => name[0].toLowerCase() + name.slice(1),
    ),
  );
}

/**
 * Prisma calls in one file's source: a model method (`tx.bill.findMany`),
 * a model delegate passed on (`conditionalUpdate(tx.bill, …)`), or a raw
 * query or transaction on the client. Each as `{ line, text }`, 1-based.
 */
export function prismaCalls(source, models, fileName = "file.ts") {
  const file = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true);
  const found = [];
  const report = (node) => {
    const { line } = file.getLineAndCharacterOfPosition(node.getStart(file));
    found.push({ line: line + 1, text: node.getText(file) });
  };
  const visit = (node) => {
    if (ts.isPropertyAccessExpression(node)) {
      const name = node.name.text;
      const target = node.expression;
      if (CLIENT_METHODS.has(name)) {
        report(node);
        return;
      }
      if (
        MODEL_METHODS.has(name) &&
        ts.isPropertyAccessExpression(target) &&
        models.has(target.name.text)
      ) {
        report(node);
        return;
      }
      if (models.has(name) && CLIENT_NAMES.test(target.getText(file))) {
        report(node);
        return;
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return found;
}

/** `@waldo/db` imports that bring in values, not only types: `{ line, text }`, 1-based. */
export function runtimeDbImports(source, fileName = "file.ts") {
  const file = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true);
  const found = [];
  for (const statement of file.statements) {
    if (!ts.isImportDeclaration(statement)) continue;
    if (!ts.isStringLiteral(statement.moduleSpecifier)) continue;
    if (statement.moduleSpecifier.text !== "@waldo/db") continue;
    const clause = statement.importClause;
    if (!clause || clause.isTypeOnly) continue;
    const bindings = clause.namedBindings;
    const onlyTypes =
      !clause.name &&
      bindings &&
      ts.isNamedImports(bindings) &&
      bindings.elements.every((element) => element.isTypeOnly);
    if (onlyTypes) continue;
    const { line } = file.getLineAndCharacterOfPosition(statement.getStart(file));
    found.push({ line: line + 1, text: statement.getText(file).split("\n")[0] });
  }
  return found;
}

const isDir = (dir) => existsSync(dir) && statSync(dir).isDirectory();

function sourceFiles(dir) {
  return readdirSync(dir, { recursive: true })
    .map(String)
    .filter((name) => /\.tsx?$/.test(name) && !/\.(test|spec)\.tsx?$/.test(name))
    .map((name) => path.join(dir, name))
    .toSorted();
}

/**
 * Every problem in the repository at `root`, as `path:line message` (paths
 * relative to `root`). Empty when the layers hold.
 */
export function check(root, notYetMoved = NOT_YET_MOVED) {
  const problems = [];
  const coreDir = path.join(root, "packages/core/src");
  const schemaDir = path.join(root, "packages/db/prisma/schema");
  const schema = readdirSync(schemaDir)
    .filter((name) => name.endsWith(".prisma"))
    .map((name) => readFileSync(path.join(schemaDir, name), "utf8"))
    .join("\n");
  const models = modelNames(schema);
  const rel = (file) => path.relative(root, file);

  const modules = readdirSync(coreDir).filter((name) => isDir(path.join(coreDir, name)));
  for (const name of notYetMoved) {
    if (!modules.includes(name)) {
      problems.push(`scripts/layers/lint.mjs: NOT_YET_MOVED names "${name}", which is no module`);
    } else if (!isDir(path.join(coreDir, name, "application"))) {
      problems.push(
        `scripts/layers/lint.mjs: "${name}" is moved (no application/); delete it from NOT_YET_MOVED`,
      );
    }
  }

  for (const name of modules.toSorted()) {
    if (notYetMoved.includes(name)) continue;
    const dir = path.join(coreDir, name);
    for (const old of ["application", "infrastructure"]) {
      if (isDir(path.join(dir, old))) {
        problems.push(
          `${rel(path.join(dir, old))}: a moved module has only domain/, services/ and repositories/ (move it, or list "${name}" in NOT_YET_MOVED)`,
        );
      }
    }
    const services = path.join(dir, "services");
    if (!isDir(services)) {
      problems.push(`${rel(dir)}: no services/ folder`);
      continue;
    }
    for (const file of sourceFiles(services)) {
      const source = readFileSync(file, "utf8");
      for (const call of prismaCalls(source, models, file)) {
        problems.push(
          `${rel(file)}:${call.line} a Prisma call in a service; move it to repositories/: ${call.text}`,
        );
      }
      for (const imported of runtimeDbImports(source, file)) {
        problems.push(
          `${rel(file)}:${imported.line} services import only types from @waldo/db (withTx and RECORD_CHANGED come from ../../transaction): ${imported.text}`,
        );
      }
    }
  }
  return problems;
}
