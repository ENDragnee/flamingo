import type { ScreenIcon as ScreenIconName } from "@/shared/staff-navigation";

/** Stroke paths from the prototype's sidebar icons (24 × 24). */
const PATHS: Record<ScreenIconName | "sign-out" | "more", string> = {
  overview: "M4 20V10M10 20V4M16 20v-7M22 20H2",
  reports: "M4 19h16M7 16V9M12 16V5M17 16v-4",
  floor: "M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z",
  cashier: "M4 12l5 5L20 6",
  bar: "M8 3h8l-1 8a3 3 0 01-6 0zM12 14v6M8 21h8",
  kitchen: "M6 3v8a3 3 0 006 0V3M9 3v18M17 3c-2 2-2 7 0 9v9",
  rooms: "M3 21V5h12v16M15 9h6v12M7 9h4M7 13h4M7 17h4M3 21h18",
  bookings: "M4 5h16v15H4zM4 10h16M8 3v4M16 3v4M8 14h3",
  reservations: "M4 11V8a3 3 0 013-3h10a3 3 0 013 3v3M3 11h3v4h12v-4h3v7H3zM5 18v2M19 18v2",
  requests: "M3 13l3-8h12l3 8v6H3zM3 13h5l2 3h4l2-3h5",
  housekeeping: "M7 21l2-9h6l2 9M9 12V4h6v8M5 21h14",
  staff: "M12 11a4 4 0 100-8 4 4 0 000 8M4 21a8 8 0 0116 0",
  roles: "M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6zM9 12l2 2 4-4",
  audit: "M5 4h14v16l-3-2-2 2-2-2-2 2-2-2-3 2zM9 9h6M9 13h4",
  flags: "M8 6h8a6 6 0 010 12H8A6 6 0 018 6M8 9a3 3 0 100 6 3 3 0 100-6",
  menu: "M4 7l8-4 8 4-8 4zM4 7v10l8 4 8-4V7M12 11v10",
  stock: "M4 7l8-4 8 4-8 4zM4 7v10l8 4 8-4V7M12 11v10",
  tables: "M3 5h18M3 12h18M3 19h18M8 3v4M16 10v4M8 17v4",
  payments: "M3 6h18v12H3zM3 10h18M7 14h4",
  "payment-settings":
    "M4 7h10M18 7h2M4 17h2M10 17h10M16 5a2 2 0 100 4 2 2 0 100-4M8 15a2 2 0 100 4 2 2 0 100-4",
  site: "M12 3a9 9 0 100 18 9 9 0 000-18M3 12h18M12 3c-5 5-5 13 0 18M12 3c5 5 5 13 0 18",
  "room-setup": "M3 20V8l9-5 9 5v12M9 20v-6h6v6",
  roster: "M4 5h16v15H4zM4 10h16M8 3v4M16 3v4M9 10v10M15 10v10",
  tasks: "M4 5h16v11H9l-5 4zM8 9h8M8 12h5",
  expenses: "M12 4v16M6 14l6 6 6-6",
  maintenance: "M14 6a4 4 0 015-1l-3 3 2 2 3-3a4 4 0 01-5 5l-8 8-3-3 8-8a4 4 0 011-3z",
  targets: "M4 7h10M18 7h2M4 17h2M10 17h10M14 5v4M8 15v4",
  "my-day": "M12 11a4 4 0 100-8 4 4 0 000 8M4 21a8 8 0 0116 0",
  "sign-out": "M9 4H4v16h5M16 8l4 4-4 4M20 12H9",
  more: "M4 12a1 1 0 102 0 1 1 0 10-2 0M11 12a1 1 0 102 0 1 1 0 10-2 0M18 12a1 1 0 102 0 1 1 0 10-2 0",
};

/** A sidebar icon. Decorative: the label beside it names the screen. */
export function ScreenIcon({
  name,
  className = "size-[19px]",
}: {
  name: ScreenIconName | "sign-out" | "more";
  className?: string;
}) {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
      className={`flex-none fill-none stroke-current [stroke-linecap:round] [stroke-linejoin:round] [stroke-width:1.8] ${className}`}
    >
      <path d={PATHS[name]} />
    </svg>
  );
}
