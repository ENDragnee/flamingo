import type { StockModuleDeps } from "@waldo/api";
import { history } from "@/server/api/stock/history";
import { items } from "@/server/api/stock/items";
import { movements } from "@/server/api/stock/movements";
import { recipes } from "@/server/api/stock/recipes";
import { servings } from "@/server/api/stock/servings";

/**
 * The stock module's use cases for `@waldo/api` (EPIC-09/D1, EPIC-11/D5),
 * one group per lane, each wired in its own file in `stock/`. A group that
 * is still `undefined` answers `unavailable`. The `stock-sync` job is in
 * `stock/sync.ts`, registered by `platform.ts`.
 */
export const stock: StockModuleDeps = { items, recipes, servings, movements, history };
