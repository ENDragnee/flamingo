"use client";

import { useFlagsOff } from "@/shared/feature-flags.client";
import { MenuAdmin } from "./menu-admin.client";

/**
 * The menu, with no recipes from when this browser learns that `stock` is
 * off: what the server drew can be from before that (ARCH-007 §5).
 */
export function MenuWithRecipes({ managesRecipes }: { managesRecipes: boolean }) {
  const off = useFlagsOff();
  return <MenuAdmin managesRecipes={managesRecipes && !off.has("stock")} />;
}
