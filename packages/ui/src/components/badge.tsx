import { cva, type VariantProps } from "class-variance-authority";
import type { ComponentProps } from "react";
import { cn } from "@waldo/ui/lib/utils";

/** Status tones from the prototype: ready, waiting, preparing, trouble, brand, neutral. */
const badgeVariants = cva(
  "inline-flex items-center gap-1.5 rounded-sm px-2 py-0.5 text-sm font-semibold whitespace-nowrap",
  {
    variants: {
      tone: {
        ready: "bg-ready-soft text-ready",
        waiting: "bg-waiting-soft text-waiting",
        preparing: "bg-preparing-soft text-preparing",
        trouble: "bg-destructive-soft text-destructive",
        brand: "bg-accent text-accent-foreground",
        neutral: "bg-muted text-muted-foreground",
      },
    },
    defaultVariants: { tone: "neutral" },
  },
);

function Badge({
  className,
  tone,
  ...props
}: ComponentProps<"span"> & VariantProps<typeof badgeVariants>) {
  return <span data-slot="badge" className={cn(badgeVariants({ tone }), className)} {...props} />;
}

export { Badge, badgeVariants };
