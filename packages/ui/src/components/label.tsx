import type { ComponentProps } from "react";
import { cn } from "@waldo/ui/lib/utils";

/** A form label, bold as in the v3 prototype. Pair it with a control through `htmlFor`. */
function Label({ className, ...props }: ComponentProps<"label">) {
  return (
    // oxlint-disable-next-line jsx-a11y/label-has-associated-control -- callers pass `htmlFor`
    <label
      data-slot="label"
      className={cn("flex items-center gap-2 text-[0.94rem] font-semibold", className)}
      {...props}
    />
  );
}

export { Label };
