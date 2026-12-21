import { cn } from "@waldo/ui/lib/utils";
import type { ComponentProps } from "react";

/**
 * The Flamingo mark and name, from the v3 prototype's logo: a desk with a room
 * key and a ticket in the role colours. Decorative; the name is the text.
 */
export function Brand({ className, ...props }: ComponentProps<"div">) {
  return (
    <div className={cn("flex items-center gap-2.5 text-lg font-extrabold", className)} {...props}>
      <svg viewBox="0 0 32 32" aria-hidden="true" className="size-[30px] flex-none">
        <rect x="2" y="4" width="28" height="4" rx="1" fill="var(--role-admin)" />
        <rect
          x="5"
          y="8"
          width="12"
          height="20"
          rx="1.5"
          fill="var(--card)"
          stroke="var(--role-front-desk)"
          strokeWidth="2"
        />
        <rect x="5" y="8" width="12" height="5" fill="var(--role-front-desk)" />
        <rect
          x="18"
          y="8"
          width="10"
          height="16"
          rx="1.5"
          fill="var(--card)"
          stroke="var(--role-bar)"
          strokeWidth="2"
        />
        <rect x="18" y="8" width="10" height="4" fill="var(--role-bar)" />
        <path
          d="M8 18h6M8 22h4M21 17h4"
          stroke="var(--role-cashier)"
          strokeWidth="2"
          strokeLinecap="round"
        />
      </svg>
      Flamingo
    </div>
  );
}
