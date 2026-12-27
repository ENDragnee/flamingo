// Layer rules from ARCH-002 §2 (docs/architecture/), adapted from maya-flix
// ARCH-011. `pnpm lint:depcruise` (scripts/depcruise.mjs) runs apps/web with
// its own tsconfig, so `@/` aliases resolve, and packages from their sources.
// `@waldo/*` imports resolve through the pnpm workspace links to
// `packages/<name>/` (its `dist/` entry once built), so rules match
// `^packages/<name>/`.

/** Matches an npm package, resolved through pnpm or left as a bare name. */
const npm = (names) => `((^|/)node_modules/(${names})/|^(${names})($|/))`;

/** @type {import('dependency-cruiser').IConfiguration} */
module.exports = {
  forbidden: [
    {
      name: "no-circular",
      severity: "error",
      comment: "A runtime import cycle. Cycles through `import type` are erased and allowed.",
      from: {},
      to: {
        circular: true,
        viaOnly: { dependencyTypesNot: ["type-only"] },
      },
    },
    {
      name: "packages-no-apps",
      severity: "error",
      comment: "packages/* never depend on code inside apps/*.",
      from: { path: "^packages/" },
      to: { path: "^apps/" },
    },
    {
      name: "packages-no-next",
      severity: "error",
      comment: "Only packages/ui may import Next.js; every other package runs outside it.",
      from: { path: "^packages/", pathNot: "^packages/ui/" },
      to: { path: npm("next") },
    },
    {
      name: "only-db-imports-prisma",
      severity: "error",
      comment:
        "Prisma stays behind @waldo/db: only db, core infrastructure/ and auth (its adapter) import it.",
      from: {
        pathNot: ["^packages/db/", "^packages/core/src/[^/]+/infrastructure/", "^packages/auth/"],
      },
      to: { path: `${npm("@prisma/[^/]+|prisma|\\.prisma")}|^packages/db/src/generated/` },
    },
    {
      name: "core-domain-pure",
      severity: "error",
      comment:
        "core/<module>/domain is pure TypeScript: no database, Redis, payments, realtime, HTTP, services, repositories, application or infrastructure code (DEC-0044).",
      from: { path: "^packages/core/src/[^/]+/domain/" },
      to: {
        path: [
          "^packages/(db|redis|payments|chapa|yagoutpay|realtime|audit|auth|api)/",
          "^packages/core/src/[^/]+/(services|repositories|application|infrastructure)/",
          npm("@prisma/[^/]+|hono|@hono/[^/]+|ioredis"),
        ],
      },
    },
    {
      name: "core-services-db-types-only",
      severity: "error",
      comment:
        "core/<module>/services import @waldo/db for its types only; queries go in repositories/, and withTx and RECORD_CHANGED come from core's transaction.ts (DEC-0044, EPIC-11/D3).",
      from: { path: "^packages/core/src/[^/]+/services/" },
      to: { path: "^packages/db/", dependencyTypesNot: ["type-only"] },
    },
    {
      name: "core-repositories-no-services",
      severity: "error",
      comment:
        "core/<module>/repositories hold queries, not use cases: they never import services/ (DEC-0044).",
      from: { path: "^packages/core/src/[^/]+/repositories/" },
      to: { path: "^packages/core/src/[^/]+/services/" },
    },
    {
      name: "core-repositories-private",
      severity: "error",
      comment:
        "A module's repositories are its own: another module reaches it through its index.ts (DEC-0044, EPIC-11/D2).",
      from: { path: "^packages/core/src/([^/]+)/" },
      to: { path: "^packages/core/src/[^/]+/repositories/", pathNot: "^packages/core/src/$1/" },
    },
    {
      name: "core-repositories-only-in-core",
      severity: "error",
      comment:
        "Nothing outside packages/core reaches a module's repositories (DEC-0044, EPIC-11/D2).",
      from: { pathNot: "^packages/core/" },
      to: { path: "^packages/core/(src|dist)/[^/]+/repositories/" },
    },
    {
      name: "core-module-public-api",
      severity: "error",
      comment: "A core module imports another only through that module's index.ts.",
      from: { path: "^packages/core/src/([^/]+)/" },
      to: {
        path: "^packages/core/src/[^/]+/.+",
        pathNot: ["^packages/core/src/$1/", "^packages/core/src/[^/]+/index\\.ts$"],
      },
    },
    {
      name: "api-module-isolation",
      severity: "error",
      comment:
        "An API module never imports another; shared route helpers are in src/http.ts (EPIC-11/D4).",
      from: { path: "^packages/api/src/modules/([^/]+)/" },
      to: { path: "^packages/api/src/modules/", pathNot: "^packages/api/src/modules/$1/" },
    },
    {
      name: "api-platform-no-modules",
      severity: "error",
      comment:
        "The platform routes (health, realtime, public, cron, webhooks) read ApiDeps, never a module's routes (EPIC-11/D4).",
      from: { path: "^packages/api/src/platform/" },
      to: { path: "^packages/api/src/(modules|routes)/" },
    },
    {
      name: "payments-standalone",
      severity: "error",
      comment:
        "@waldo/payments (the provider port, settlement rules, contract tests, simulated provider) imports no other workspace package (EPIC-04/D11).",
      from: { path: "^packages/payments/" },
      to: { path: "^packages/", pathNot: "^packages/payments/" },
    },
    {
      name: "provider-adapters-use-only-the-port",
      severity: "error",
      comment: "@waldo/chapa and @waldo/yagoutpay import only @waldo/payments (EPIC-04/D11).",
      from: { path: "^packages/(chapa|yagoutpay)/" },
      to: { path: "^packages/", pathNot: ["^packages/payments/", "^packages/$1/"] },
    },
    {
      name: "provider-adapters-only-in-the-composition-root",
      severity: "error",
      comment:
        "Only apps/web/src/server builds the Chapa and YagoutPay providers; core and the rest see the port alone (EPIC-04/D11, D12).",
      from: { pathNot: ["^packages/(chapa|yagoutpay)/", "^apps/web/src/server/"] },
      to: { path: "^packages/(chapa|yagoutpay)/" },
    },
    {
      name: "hono-only-in-api",
      severity: "error",
      comment:
        "Hono is an implementation detail of @waldo/api. apps/web mounts the handler @waldo/api exports.",
      from: { pathNot: "^packages/api/" },
      to: { path: npm("hono|@hono/[^/]+") },
    },
    {
      name: "client-no-server",
      severity: "error",
      comment: "Client components and packages/ui never import server-only code.",
      from: { path: ["^apps/web/.*\\.client\\.tsx$", "^packages/ui/"] },
      to: {
        path: [
          "^packages/(db|core|redis|payments|chapa|yagoutpay|api|audit)/",
          "^packages/auth/(src|dist)/server",
          npm("@prisma/[^/]+|ioredis|server-only"),
        ],
      },
    },
    {
      name: "web-feature-isolation",
      severity: "error",
      comment: "A feature slice never imports another slice; shared code goes to src/shared/.",
      from: { path: "^apps/web/src/features/([^/]+)/" },
      to: {
        path: "^apps/web/src/features/",
        pathNot: "^apps/web/src/features/$1/",
      },
    },
    {
      name: "web-shared-no-features",
      severity: "error",
      comment: "src/shared sits below the feature slices and never imports them.",
      from: { path: "^apps/web/src/shared/" },
      to: { path: "^apps/web/src/features/" },
    },
  ],
  options: {
    // Built `dist/` folders and node_modules are leaves: rules see the
    // import, but their own imports are not cruised.
    doNotFollow: { path: ["node_modules", "/dist/"] },
    exclude: {
      path: [
        "\\.(spec|test)\\.(ts|tsx)$",
        "/\\.next/",
        "^(apps|packages)/.*/node_modules/",
        "/src/generated/",
      ],
    },
    tsPreCompilationDeps: true,
    enhancedResolveOptions: {
      exportsFields: ["exports"],
      conditionNames: ["import", "require", "node", "default"],
    },
    reporterOptions: { text: { highlightFocused: true } },
  },
};
