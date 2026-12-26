/**
 * Runs once when the server starts. The standalone server (`server.js`,
 * docs/deploy.md) does not load `next.config.ts`, so the settings check there
 * does not run; importing `env` here checks them before the first request and
 * stops the server, which Next would otherwise keep running (EPIC-01/D8).
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  try {
    await import("./env");
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  }
}
