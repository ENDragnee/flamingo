// Part of `pnpm build`: names the public site's photos that are still
// placeholders (EPIC-08/D17), so nobody ships them without knowing. It only
// warns; the build goes on.
// Node strips the types (Node 22.18 or later). An older Node skips the check.
try {
  const { SITE_AREAS } = await import("../src/content/site.ts");
  const placeholders = Object.values(SITE_AREAS).filter(({ photo }) => photo.placeholder);
  if (placeholders.length > 0) {
    console.warn(
      [
        `Warning: ${placeholders.length} of the public site's photos are still placeholders:`,
        ...placeholders.map(({ title, photo }) => `  - ${title}: public${photo.src}`),
        "Replace them in apps/web/public/site/ and apps/web/src/content/site.ts.",
      ].join("\n"),
    );
  }
} catch (error) {
  if (error?.code !== "ERR_UNKNOWN_FILE_EXTENSION") throw error;
  console.warn("Skipped the check for placeholder photos: it needs Node 22.18 or later.");
}
