import type { Resource, Rule } from "@waldo/authz";
import type { PermissionKey, StaffActor } from "@waldo/capabilities";
import { ROLE_ACCESS_RULES } from "./role-rules";

/** What a staff-management call does to the account it names, for the rules below. */
export type StaffChange = "details" | "role" | "deactivate" | "reactivate" | "password-reset";

/** The facts about an account that the rules test. The use case loads them. */
export interface StaffFacts {
  id: string;
  /** It is an active admin account and no other active admin exists. */
  lastActiveAdmin: boolean;
}

/** The access options for a check of `staff.account.manage` on one account. */
export function staffCheck(
  facts: StaffFacts,
  change: StaffChange,
): { resource: Resource; context: { change: StaffChange } } {
  return {
    resource: {
      kind: "staff",
      id: facts.id,
      attributes: { lastActiveAdmin: facts.lastActiveAdmin },
    },
    context: { change },
  };
}

const changeOf = (context: Readonly<Record<string, unknown>> | undefined) =>
  context?.["change"] as StaffChange | undefined;

/**
 * The staff module's rules (DEC-0028, EPIC-01 staff-access spec "Admin
 * cannot be locked out"). They refuse whatever the caller's role holds, admin
 * included. Each needs the facts from `staffCheck`; a check without them
 * (the route's own permission check) is not refused here. The role rules
 * (`ROLE_ACCESS_RULES`) are part of this list.
 */
export const STAFF_ACCESS_RULES: readonly Rule<StaffActor, PermissionKey>[] = [
  {
    name: "own-account",
    effect: "deny",
    permissions: ["staff.account.manage"],
    when: ({ principal, resource, context }) =>
      resource?.kind === "staff" &&
      resource.id === principal.id &&
      (changeOf(context) === "deactivate" || changeOf(context) === "password-reset"),
    refusal: {
      message: "You cannot do this to your own account",
      details: { rule: "own-account" },
    },
  },
  {
    name: "last-active-admin",
    effect: "deny",
    permissions: ["staff.account.manage"],
    when: ({ resource, context }) =>
      resource?.kind === "staff" &&
      resource.attributes?.["lastActiveAdmin"] === true &&
      (changeOf(context) === "role" || changeOf(context) === "deactivate"),
    refusal: {
      message: "Keep at least one active admin: this is the last one",
      details: { rule: "last-active-admin" },
    },
  },
  ...ROLE_ACCESS_RULES,
];
