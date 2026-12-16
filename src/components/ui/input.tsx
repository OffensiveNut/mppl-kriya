import * as React from "react";
import { cn } from "./utils";

export type InputProps = React.InputHTMLAttributes<HTMLInputElement>;

export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ className, type = "text", ...props }, ref) => {
    return (
      <input
        ref={ref}
        type={type}
        className={cn(
          "flex h-11 w-full rounded-lg border border-border-strong bg-surface px-3.5 py-2 text-sm text-ink placeholder:text-ink-muted transition-[border-color,box-shadow,background-color] duration-150 file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-fg focus-visible:ring-offset-1 focus-visible:ring-offset-canvas focus-visible:border-accent-fg disabled:cursor-not-allowed disabled:bg-subtle disabled:text-ink-muted",
          className
        )}
        {...props}
      />
    );
  }
);
Input.displayName = "Input";
