import { getStaff } from "@/server/staff";
import { MenuWithRecipes } from "./menu-with-recipes.client";

/** Admin's menu screen, with the recipes for whoever may set them (EPIC-09/D22). */
export async function MenuScreen() {
  const staff = await getStaff();
  return <MenuWithRecipes managesRecipes={staff?.managesRecipes ?? false} />;
}
