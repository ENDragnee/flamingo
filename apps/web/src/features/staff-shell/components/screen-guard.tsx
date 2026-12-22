import { Suspense, type ReactNode } from "react";
import { requireScreen } from "@/server/staff";

/**
 * Shows `children` only to someone whose role opens the screen at `path`,
 * checked on the server; anyone else goes to their own first screen.
 */
export function ScreenGuard({ path, children }: { path: string; children: ReactNode }) {
  return (
    <Suspense fallback={null}>
      <Guarded path={path}>{children}</Guarded>
    </Suspense>
  );
}

async function Guarded({ path, children }: { path: string; children: ReactNode }) {
  await requireScreen(path);
  return children;
}
