// `next build` leaves the static files out of `.next/standalone`
// (docs/deploy.md). Copy them in, so the standalone folder runs as it is.
import { cpSync, existsSync, rmSync } from "node:fs";
import { join } from "node:path";

const appDir = process.cwd();
const target = join(appDir, ".next/standalone/apps/web");
if (!existsSync(target))
  throw new Error(`No standalone server at ${target}; run next build first.`);

for (const dir of [".next/static", "public"]) {
  const from = join(appDir, dir);
  if (!existsSync(from)) continue;
  rmSync(join(target, dir), { recursive: true, force: true });
  cpSync(from, join(target, dir), { recursive: true });
}
