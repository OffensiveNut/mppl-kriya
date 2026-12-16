import Link from "next/link";
import { Layers } from "lucide-react";

interface BrandMarkProps {
  href?: string;
}

export function BrandMark({ href = "/" }: BrandMarkProps) {
  return (
    <Link
      href={href}
      className="inline-flex items-center gap-2.5 rounded-lg py-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-fg focus-visible:ring-offset-2 focus-visible:ring-offset-canvas"
    >
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-accent-bg text-white">
        <Layers className="h-5 w-5" aria-hidden="true" />
      </span>
      <span
        translate="no"
        className="text-lg font-bold tracking-tight text-ink"
      >
        KriyaEkspor
      </span>
    </Link>
  );
}
