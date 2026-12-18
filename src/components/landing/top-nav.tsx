import Link from "next/link";
import { Button } from "@/components/ui/button";
import { ThemeToggle } from "@/components/theme/ThemeToggle";
import { BrandMark } from "./brand-mark";

export function TopNav() {
  return (
    <header className="sticky top-0 z-40 border-b border-border bg-surface/95 backdrop-blur-sm">
      <div className="mx-auto flex h-16 max-w-5xl items-center justify-between gap-4 px-5 sm:px-8">
        <BrandMark href="/" />

        <nav aria-label="Menu utama" className="flex items-center gap-4 sm:gap-6">
          <a
            href="#keamanan"
            className="hidden text-sm font-medium text-ink-secondary transition-colors hover:text-ink sm:inline-block"
          >
            Keamanan
          </a>
          <a
            href="#cara-kerja"
            className="hidden text-sm font-medium text-ink-secondary transition-colors hover:text-ink sm:inline-block"
          >
            Cara Kerja
          </a>
          <ThemeToggle />
          <Button asChild size="sm">
            <Link href="/login">Masuk</Link>
          </Button>
        </nav>
      </div>
    </header>
  );
}
