import type { ScreenTone } from "@/shared/staff-navigation";

/**
 * Tailwind classes for each colour family. Written out in full so Tailwind
 * finds them: a class built from a template string is never generated.
 */
export interface ToneClasses {
  /** The active sidebar entry: soft ground, role-coloured text and a bar on the leading edge (top edge on a phone). */
  active: string;
  /** A role-coloured avatar. */
  avatar: string;
}

export const TONE_CLASSES: Record<ScreenTone, ToneClasses> = {
  waiter: {
    active:
      "bg-role-waiter-soft text-role-waiter shadow-[inset_0_3px_0_var(--role-waiter)] min-[860px]:shadow-[inset_3px_0_0_var(--role-waiter)]",
    avatar: "bg-role-waiter-soft text-role-waiter",
  },
  cashier: {
    active:
      "bg-role-cashier-soft text-role-cashier shadow-[inset_0_3px_0_var(--role-cashier)] min-[860px]:shadow-[inset_3px_0_0_var(--role-cashier)]",
    avatar: "bg-role-cashier-soft text-role-cashier",
  },
  bar: {
    active:
      "bg-role-bar-soft text-role-bar shadow-[inset_0_3px_0_var(--role-bar)] min-[860px]:shadow-[inset_3px_0_0_var(--role-bar)]",
    avatar: "bg-role-bar-soft text-role-bar",
  },
  kitchen: {
    active:
      "bg-role-kitchen-soft text-role-kitchen shadow-[inset_0_3px_0_var(--role-kitchen)] min-[860px]:shadow-[inset_3px_0_0_var(--role-kitchen)]",
    avatar: "bg-role-kitchen-soft text-role-kitchen",
  },
  "front-desk": {
    active:
      "bg-role-front-desk-soft text-role-front-desk shadow-[inset_0_3px_0_var(--role-front-desk)] min-[860px]:shadow-[inset_3px_0_0_var(--role-front-desk)]",
    avatar: "bg-role-front-desk-soft text-role-front-desk",
  },
  housekeeping: {
    active:
      "bg-role-housekeeping-soft text-role-housekeeping shadow-[inset_0_3px_0_var(--role-housekeeping)] min-[860px]:shadow-[inset_3px_0_0_var(--role-housekeeping)]",
    avatar: "bg-role-housekeeping-soft text-role-housekeeping",
  },
  stock: {
    active:
      "bg-role-stock-soft text-role-stock shadow-[inset_0_3px_0_var(--role-stock)] min-[860px]:shadow-[inset_3px_0_0_var(--role-stock)]",
    avatar: "bg-role-stock-soft text-role-stock",
  },
  admin: {
    active:
      "bg-role-admin-soft text-role-admin shadow-[inset_0_3px_0_var(--role-admin)] min-[860px]:shadow-[inset_3px_0_0_var(--role-admin)]",
    avatar: "bg-role-admin-soft text-role-admin",
  },
};

/** Up to two initials for an avatar: "Liya Bekele" → "LB". */
export function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .map((part) => part[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
}

/** The first name, for the top bar's "Liya · Admin". */
export function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] || name;
}
