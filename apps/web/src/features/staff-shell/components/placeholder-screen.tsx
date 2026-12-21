import { screenForPath } from "@/shared/staff-navigation";
import { ScreenGuard } from "./screen-guard";

/**
 * What a staff screen shows until it is built: the screen's purpose and the
 * task that builds it. The title is in the top bar. Only roles that see the
 * screen in their navigation reach it (`ScreenGuard`).
 */
export function PlaceholderScreen({ path, task }: { path: string; task: string }) {
  const screen = screenForPath(path);
  return (
    <ScreenGuard path={path}>
      <section className="rounded-lg border bg-card p-6">
        <h2 className="text-lg font-bold">This screen is being built</h2>
        {screen && <p className="mt-1 text-muted-foreground">{screen.description}.</p>}
        <p className="mt-3 text-sm text-muted-foreground">{task}</p>
      </section>
    </ScreenGuard>
  );
}
