import type { ReactNode } from "react";
import { BeingBuilt } from "./being-built";
import { ScreenGuard } from "./screen-guard";

interface PlaceholderScreenProps {
  path: string;
  task: string;
  children?: ReactNode;
}

/**
 * What a staff screen shows until it is built: the screen's purpose and the
 * task that builds it. The title is in the top bar. Only roles that see the
 * screen in their navigation reach it (`ScreenGuard`). `children` are the
 * parts of the screen that are ready.
 */
export function PlaceholderScreen({ path, task, children }: PlaceholderScreenProps) {
  return (
    <ScreenGuard path={path}>
      <BeingBuilt path={path} note={task} />
      {children}
    </ScreenGuard>
  );
}
