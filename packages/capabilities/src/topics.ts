import { REALTIME_AREAS, userTopic, type RealtimeArea, type RealtimeTopic } from "@waldo/contracts";
import { can, type StaffActor } from "./access";
import type { PermissionKey } from "./permissions";

/**
 * What listening to each area's live updates takes: the permission (and
 * scope) of the screens that show that area. A browser token is granted only
 * the topics its holder passes, so a role edit changes them with no list to
 * keep in step.
 */
export const REALTIME_AREA_ACCESS = {
  staff: { permission: "staff.account.manage" },
  floor: { permission: "service.bill.open" },
  cashier: { permission: "service.round.approve" },
  bar: { permission: "service.ticket.advance", scope: "bar" },
  kitchen: { permission: "service.ticket.advance", scope: "kitchen" },
  lounge: { permission: "lounge.reservation.view" },
  frontdesk: { permission: "inn.room.view" },
  housekeeping: { permission: "inn.room.clean" },
  // Whatever `inn` and `lounge` say (EPIC-08/D15).
  requests: { permission: "requests.request.view" },
} as const satisfies Record<RealtimeArea, { permission: PermissionKey; scope?: string }>;

/** The topics this staff member may listen to: their areas' and their own. */
export function topicsFor(actor: StaffActor): RealtimeTopic[] {
  const areas = REALTIME_AREAS.filter((area) => {
    const access: { permission: PermissionKey; scope?: string } = REALTIME_AREA_ACCESS[area];
    return can(actor, access.permission, access.scope === undefined ? {} : { scope: access.scope });
  });
  return [...areas, userTopic(actor.id)];
}
