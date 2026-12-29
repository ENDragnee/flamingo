import type { SiteSettingsPublic, SiteSettingsView, UpdateSiteSettings } from "@waldo/contracts";
import type { Db } from "@waldo/db";
import { ok, type Result } from "@waldo/shared";
import type { Ctx, DomainError } from "../../context";
import { withTx } from "../../transaction";
import {
  ensureSettingsRow,
  siteSettingsRow,
  updateSiteSettingsRow,
  type SiteSettingsChange,
  type SiteSettingsRow,
} from "../repositories/site";

const MANAGE = "settings.site.manage";

/** The public site's facts and the per-phone limit (FEATURE-0805; EPIC-08/D17). */

const view = (row: SiteSettingsRow): SiteSettingsView => ({
  headline: row.siteHeadline,
  address: row.siteAddress,
  hours: row.siteHours,
  phone: row.sitePhone,
  mapUrl: row.siteMapUrl,
  requestsPerPhoneDay: row.publicRequestsPerPhoneDay,
  version: row.version,
});

/** The audit entry's fields: the five facts and the limit, as the view names them. */
const audited = (row: SiteSettingsRow) => {
  const { version: _version, ...fields } = view(row);
  return fields;
};

/** A fact as stored: blank (after the schema's trim) is `null`; left out stays left out. */
const stored = (value: string | null | undefined): string | null | undefined =>
  value === "" ? null : value;

/** The columns `input` changes; a field left out is not in it. */
function changeOf(input: UpdateSiteSettings): SiteSettingsChange {
  const change: SiteSettingsChange = {
    siteHeadline: stored(input.headline),
    siteAddress: stored(input.address),
    siteHours: stored(input.hours),
    sitePhone: stored(input.phone),
    siteMapUrl: stored(input.mapUrl),
    publicRequestsPerPhoneDay: input.requestsPerPhoneDay,
  };
  return Object.fromEntries(
    Object.entries(change).filter(([, value]) => value !== undefined),
  ) as SiteSettingsChange;
}

/**
 * The five facts the public pages show (EPIC-08/D17, D20), `null` while
 * unset. A guest has no actor, so there is no access check; the per-phone
 * limit and the version are not in it.
 */
export async function publicSiteSettings(db: Db): Promise<SiteSettingsPublic> {
  const {
    requestsPerPhoneDay: _limit,
    version: _version,
    ...facts
  } = view(await siteSettingsRow(db));
  return facts;
}

/** `GET /settings/site` (`settings.site.manage`, admin only). With no settings row yet, the defaults. */
export async function getSiteSettings(ctx: Ctx): Promise<Result<SiteSettingsView, DomainError>> {
  ctx.access.assert(ctx.actor, MANAGE);
  return ok(view(await siteSettingsRow(ctx.db)));
}

/**
 * `PATCH /settings/site` (`settings.site.manage`): the facts sent, and the
 * per-phone limit, with the version read (a stale one is `record_changed`,
 * DEC-0020). A fact left out keeps its value; `null` or blank clears it.
 * Audited as `settings.site-changed` with the fields before and after
 * (EPIC-08/D16). Once it has committed, `{ kind: "site" }` is cleared, so
 * the public pages show the new facts on their next load (D18; spec "Admin
 * changes the opening hours").
 */
export async function updateSiteSettings(
  ctx: Ctx,
  input: UpdateSiteSettings,
): Promise<Result<SiteSettingsView, DomainError>> {
  ctx.access.assert(ctx.actor, MANAGE);
  const result = await withTx(
    ctx.db,
    async (tx): Promise<Result<SiteSettingsView, DomainError>> => {
      await ensureSettingsRow(tx);
      const before = await siteSettingsRow(tx);
      const updated = await updateSiteSettingsRow(tx, input.version, changeOf(input));
      if (!updated.ok) return updated;
      const after = await siteSettingsRow(tx);
      await ctx.audit.inTransaction(tx, {
        action: "settings.site-changed",
        target: { type: "settings", id: "site", label: "Site settings" },
        actor: { id: ctx.actor.id, label: ctx.actor.name },
        before: audited(before),
        after: audited(after),
        request: ctx.request,
      });
      return ok(view(after));
    },
  );
  // Committed: the public pages' cached facts go, so the next load reads them.
  if (result.ok) await ctx.cache.invalidate({ kind: "site" });
  return result;
}
