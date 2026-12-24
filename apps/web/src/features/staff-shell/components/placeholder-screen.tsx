import { BeingBuilt } from "./being-built";
import { ScreenGuard } from "./screen-guard";

/**
 * What a staff screen shows until it is built: the screen's purpose and the
 * task that builds it. The title is in the top bar. Only roles that see the
 * screen in their navigation reach it (`ScreenGuard`).
 */
export function PlaceholderScreen({ path, task }: { path: string; task: string }) {
  return (
    <ScreenGuard path={path}>
      <BeingBuilt path={path} note={task} />
    </ScreenGuard>
  );
}
