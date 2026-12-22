"use client";

import { Button as ButtonPrimitive } from "@base-ui/react/button";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@waldo/ui/lib/utils";

/**
 * shadcn's Button on Base UI (from maya-flix `@etm/ui`), resized for staff on
 * phones and tablets: every size but `sm` is at least 44 px tall.
 */
const buttonVariants = cva(
  "inline-flex shrink-0 items-center justify-center gap-1.5 rounded-md border border-transparent font-semibold whitespace-nowrap transition-colors outline-none select-none disabled:cursor-not-allowed disabled:opacity-45 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-5",
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground hover:bg-primary-hover",
        outline: "border-border bg-card hover:border-foreground/30",
        ready: "bg-ready text-on-tone hover:brightness-110",
        ghost: "bg-transparent hover:bg-muted",
        destructive: "bg-destructive-soft text-destructive hover:bg-destructive/20",
      },
      size: {
        default: "min-h-11 px-3.5 py-2",
        sm: "min-h-9 px-2.5 py-1.5 text-sm",
        lg: "min-h-12 px-5 text-lg",
        icon: "size-11",
      },
    },
    defaultVariants: { variant: "default", size: "default" },
  },
);

function Button({
  className,
  variant = "default",
  size = "default",
  ...props
}: ButtonPrimitive.Props & VariantProps<typeof buttonVariants>) {
  return (
    <ButtonPrimitive
      data-slot="button"
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  );
}

export { Button, buttonVariants };
