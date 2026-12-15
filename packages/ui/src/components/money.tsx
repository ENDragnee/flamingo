import { etb, type Santim } from "@waldo/shared";
import type { ComponentProps } from "react";
import { cn } from "@waldo/ui/lib/utils";

/** An amount in santim, shown in birr with tabular figures: "1,234.50 ETB". */
function Money({
  amount,
  className,
  ...props
}: { amount: Santim } & Omit<ComponentProps<"span">, "children">) {
  return (
    <span data-slot="money" className={cn("whitespace-nowrap tabular-nums", className)} {...props}>
      {etb(amount)}
    </span>
  );
}

export { Money };
