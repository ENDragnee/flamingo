import { screenForPath } from "@/shared/staff-navigation";

/** The message on a screen that is not built: what the screen is for, and `note` on when it comes. */
export function BeingBuilt({ path, note }: { path: string; note: string }) {
  const screen = screenForPath(path);
  return (
    <section className="rounded-lg border bg-card p-6">
      <h2 className="text-lg font-bold">This screen is being built</h2>
      {screen && <p className="mt-1 text-muted-foreground">{screen.description}.</p>}
      <p className="mt-3 text-sm text-muted-foreground">{note}</p>
    </section>
  );
}
