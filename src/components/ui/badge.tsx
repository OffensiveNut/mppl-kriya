import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "./utils";

export const badgeVariants = cva(
  "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium tabular-nums transition-colors duration-150 whitespace-nowrap",
  {
    variants: {
      variant: {
        neutral: "border-border bg-subtle text-ink-secondary",
        terracotta: "border-accent-border bg-accent-soft text-accent-fg",
        sage: "border-success-border bg-success-bg text-success-fg",
        amber: "border-warning-border bg-warning-bg text-warning-fg",
        crimson: "border-danger-border bg-danger-bg text-danger-fg",
        outline: "border-border-strong bg-surface text-ink",
      },
    },
    defaultVariants: {
      variant: "neutral",
    },
  }
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

export function Badge({ className, variant, ...props }: BadgeProps) {
  return (
    <span className={cn(badgeVariants({ variant }), className)} {...props} />
  );
}
