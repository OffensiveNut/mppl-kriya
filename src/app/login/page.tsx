import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { BrandMark } from "@/components/landing/brand-mark";
import { LoginPanel } from "@/components/landing/login-panel";
import { ThemeToggle } from "@/components/theme/ThemeToggle";

export default function LoginPage() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-canvas px-4 py-10 text-ink">
      <main id="main-content" className="w-full max-w-md space-y-6">
        <div className="flex items-center justify-between gap-4">
          <BrandMark href="/" />
          <div className="flex items-center gap-2">
            <ThemeToggle />
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-sm font-medium text-ink-secondary transition-colors hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-fg"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              Beranda
            </Link>
          </div>
        </div>

        <LoginPanel />

        <p className="text-center text-xs text-ink-muted">
          Verifikasi legalitas kayu tetap kewenangan lembaga resmi.
        </p>
      </main>
    </div>
  );
}
