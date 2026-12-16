import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "./utils";

export const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-lg text-sm font-semibold transition-[background-color,border-color,color,box-shadow,transform] duration-150 ease-out active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-fg focus-visible:ring-offset-2 focus-visible:ring-offset-canvas disabled:pointer-events-none disabled:opacity-50 select-none cursor-pointer",
  {
    variants: {
      variant: {
        primary:
          "bg-accent-bg text-white border border-accent-bg shadow-xs hover:bg-accent-bg-hover hover:border-accent-bg-hover",
        secondary:
          "bg-subtle text-ink border border-border hover:bg-border",
        outline:
          "bg-surface text-ink border border-border-strong hover:bg-subtle",
        ghost:
          "bg-transparent text-ink-secondary border border-transparent hover:bg-subtle hover:text-ink",
        sage:
          "bg-[#15803D] text-white border border-[#15803D] shadow-xs hover:bg-[#166534]",
        danger:
          "bg-[#B91C1C] text-white border border-[#B91C1C] shadow-xs hover:bg-[#991B1B]",
      },
      size: {
        sm: "h-9 px-3.5 text-xs",
        md: "h-11 px-4 text-sm",
        lg: "h-12 px-5 text-base",
        icon: "h-10 w-10 p-0",
      },
    },
    defaultVariants: {
      variant: "primary",
      size: "md",
    },
  }
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, type = "button", ...props }, ref) => {
    const Comp = asChild ? Slot : "button";
    return (
      <Comp
        ref={ref}
        type={asChild ? undefined : type}
        className={cn(buttonVariants({ variant, size, className }))}
        {...props}
      />
    );
  }
);
Button.displayName = "Button";
