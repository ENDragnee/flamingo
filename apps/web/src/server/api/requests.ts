import type { RequestsGuestDeps, RequestsModuleDeps } from "@waldo/api";
import { closedMessage, sitePhone } from "@waldo/core/requests";
import { confirm } from "@/server/api/requests/confirm";
import { queue } from "@/server/api/requests/queue";
import { forms } from "@/server/api/requests/submit";
import { db } from "@/server/db";
import { formTokens } from "@/server/form-token";

/**
 * What every guest route needs, wired by the base (FEATURE-0801): the form
 * token (D5, layer 3) and the closed answer with the venue's phone (D7).
 */
const guest: RequestsGuestDeps = {
  issueToken: () => formTokens.issue(),
  tokenAge: (token) => formTokens.ageOf(token),
  closedMessage: async () => closedMessage(await sitePhone({ db })),
};

/**
 * The requests module's use cases for `@waldo/api` (EPIC-08/D1,
 * EPIC-11/D5), one group per feature, each wired in its own file in
 * `requests/`. A group that is still `undefined` answers `unavailable`.
 */
export const requests: RequestsModuleDeps = { guest, forms, queue, confirm };
