"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { LucideIcon } from "lucide-react";
import {
  BookOpen,
  ClipboardCheck,
  Flame,
  Home,
  Layers,
  LogOut,
  Menu,
  QrCode,
  RefreshCw,
  Settings,
  UserCircle,
  Wallet,
} from "lucide-react";
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  Skeleton,
  cn,
} from "@/components/ui";
import { ThemeToggle } from "@/components/theme/ThemeToggle";
import { useDashboard } from "./DashboardContext";
import { OfflineStatusPill } from "./OfflineStatusPill";
import { getRoleLabel } from "./types";

interface NavItem {
  href: string;
  label: string;
  shortLabel: string;
  icon: LucideIcon;
}

const ROUTE_TITLES: Record<string, string> = {
  "/dashboard": "Beranda",
  "/dashboard/kapasitas": "Jadwal Kayu",
  "/dashboard/batch": "Asal Bahan",
  "/dashboard/katalog": "Katalog Desain",
  "/dashboard/pesanan": "Pesanan",
  "/dashboard/margin": "Modal & Untung",
  "/dashboard/sinkronisasi": "Data Offline",
  "/dashboard/pengaturan": "Akun Saya",
};

function getNavItemsForRole(role?: string | null): NavItem[] {
  switch (role) {
    case "pemasok":
      return [
        { href: "/dashboard", label: "Beranda", shortLabel: "Beranda", icon: Home },
        { href: "/dashboard/batch", label: "Asal Bahan", shortLabel: "Bahan", icon: QrCode },
        { href: "/dashboard/kapasitas", label: "Jadwal Kayu", shortLabel: "Kayu", icon: Flame },
      ];
    case "eksportir":
      return [
        { href: "/dashboard", label: "Beranda", shortLabel: "Beranda", icon: Home },
        { href: "/dashboard/katalog", label: "Katalog Desain", shortLabel: "Katalog", icon: BookOpen },
        { href: "/dashboard/pesanan", label: "Pesanan", shortLabel: "Pesanan", icon: ClipboardCheck },
        { href: "/dashboard/kapasitas", label: "Jadwal Kayu", shortLabel: "Kayu", icon: Flame },
      ];
    case "pembeli":
      return [
        { href: "/dashboard", label: "Beranda", shortLabel: "Beranda", icon: Home },
        { href: "/dashboard/katalog", label: "Katalog Desain", shortLabel: "Katalog", icon: BookOpen },
        { href: "/dashboard/pesanan", label: "Pesanan", shortLabel: "Pesanan", icon: ClipboardCheck },
      ];
    case "koperasi":
      return [
        { href: "/dashboard", label: "Beranda", shortLabel: "Beranda", icon: Home },
        { href: "/dashboard/batch", label: "Asal Bahan", shortLabel: "Bahan", icon: QrCode },
        { href: "/dashboard/pesanan", label: "Pesanan", shortLabel: "Pesanan", icon: ClipboardCheck },
        { href: "/dashboard/sinkronisasi", label: "Data Offline", shortLabel: "Offline", icon: RefreshCw },
        { href: "/dashboard/margin", label: "Ringkasan Margin", shortLabel: "Margin", icon: Wallet },
      ];
    case "perajin":
    default:
      return [
        { href: "/dashboard", label: "Beranda", shortLabel: "Beranda", icon: Home },
        { href: "/dashboard/kapasitas", label: "Jadwal Kayu", shortLabel: "Kayu", icon: Flame },
        { href: "/dashboard/batch", label: "Asal Bahan", shortLabel: "Bahan", icon: QrCode },
        { href: "/dashboard/pesanan", label: "Pesanan", shortLabel: "Pesanan", icon: ClipboardCheck },
        { href: "/dashboard/margin", label: "Modal & Untung", shortLabel: "Modal", icon: Wallet },
      ];
  }
}

function isRouteActive(pathname: string, href: string): boolean {
  if (href === "/dashboard") {
    return pathname === "/dashboard";
  }
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function DashboardShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { user, userLoading, userError, logout, queue } = useDashboard();
  const [mobileMenuOpen, setMobileMenuOpen] = React.useState(false);

  const navItems = React.useMemo(
    () => getNavItemsForRole(user?.role),
    [user?.role]
  );

  const pageTitle = React.useMemo(() => {
    const matched = navItems.find((item) => isRouteActive(pathname, item.href));
    if (matched) return matched.label;
    return ROUTE_TITLES[pathname] ?? "KriyaEkspor";
  }, [navItems, pathname]);

  const mobileBarItems = navItems.slice(0, 4);

  return (
    <div className="min-h-screen bg-canvas text-ink">
      <div className="flex min-h-screen">
        {/* Desktop Sidebar */}
        <aside
          aria-label="Menu utama"
          className="hidden lg:flex lg:w-[240px] lg:shrink-0 lg:flex-col lg:border-r lg:border-border lg:bg-surface"
        >
          <div className="sticky top-0 flex h-screen flex-col justify-between overflow-y-auto px-4 py-5">
            <div className="space-y-6">
              <Link
                href="/dashboard"
                className="flex items-center gap-2.5 rounded-lg px-2 py-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-fg"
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

              <nav aria-label="Navigasi peran" className="space-y-1">
                {navItems.map((item) => {
                  const Icon = item.icon;
                  const active = isRouteActive(pathname, item.href);
                  const showQueueBadge =
                    item.href === "/dashboard/sinkronisasi" &&
                    queue.pendingCount > 0;
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      aria-current={active ? "page" : undefined}
                      className={cn(
                        "flex min-h-[44px] items-center justify-between gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-fg",
                        active
                          ? "bg-accent-soft font-semibold text-accent-fg"
                          : "text-ink-secondary hover:bg-subtle hover:text-ink"
                      )}
                    >
                      <span className="flex min-w-0 items-center gap-2.5">
                        <Icon
                          className={cn(
                            "h-4 w-4 shrink-0",
                            active ? "text-accent-fg" : "text-ink-muted"
                          )}
                          aria-hidden="true"
                        />
                        <span className="truncate">{item.label}</span>
                      </span>
                      {showQueueBadge ? (
                        <span className="inline-flex h-5 min-w-[20px] items-center justify-center rounded-full bg-accent-bg px-1.5 text-[11px] font-bold tabular-nums text-white">
                          {queue.pendingCount}
                        </span>
                      ) : null}
                    </Link>
                  );
                })}
              </nav>
            </div>

            <div className="mt-6 space-y-3 border-t border-border pt-4">
              {userLoading ? (
                <div className="space-y-1.5 px-2">
                  <Skeleton className="h-4 w-28" />
                  <Skeleton className="h-3 w-20" />
                </div>
              ) : user ? (
                <div className="px-2">
                  <p className="truncate text-sm font-semibold text-ink">
                    {user.name}
                  </p>
                  <p className="truncate text-xs text-ink-muted">
                    {getRoleLabel(user.role)}
                    {user.clusterCity ? ` · ${user.clusterCity}` : ""}
                  </p>
                </div>
              ) : null}

              <div className="flex items-center gap-2">
                <Link
                  href="/dashboard/pengaturan"
                  className={cn(
                    "inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-fg",
                    pathname === "/dashboard/pengaturan"
                      ? "border-accent-border bg-accent-soft text-accent-fg"
                      : "border-border bg-surface text-ink-secondary hover:bg-subtle hover:text-ink"
                  )}
                >
                  <Settings className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Akun</span>
                </Link>
                <button
                  type="button"
                  onClick={() => void logout()}
                  className="inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-lg border border-border bg-surface px-2.5 text-xs font-medium text-ink-secondary transition-colors hover:bg-subtle hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-fg cursor-pointer"
                >
                  <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Keluar</span>
                </button>
              </div>
            </div>
          </div>
        </aside>

        {/* Main Column */}
        <div className="flex min-w-0 flex-1 flex-col">
          <header className="sticky top-0 z-30 border-b border-border bg-surface/95 backdrop-blur-xs">
            <div className="mx-auto flex h-16 max-w-5xl items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
              <div className="flex min-w-0 items-center gap-3">
                <Link
                  href="/dashboard"
                  aria-label="Beranda KriyaEkspor"
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-accent-bg text-white lg:hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-fg"
                >
                  <Layers className="h-5 w-5" aria-hidden="true" />
                </Link>
                <h1 className="truncate text-base font-semibold text-ink sm:text-lg">
                  {pageTitle}
                </h1>
              </div>

              <div className="flex items-center gap-2">
                <ThemeToggle />
                <OfflineStatusPill compact />
              </div>
            </div>
          </header>

          <main
            id="main-content"
            className="mx-auto w-full max-w-5xl min-w-0 flex-1 overflow-x-hidden px-4 py-6 pb-24 sm:px-6 lg:px-8 lg:py-8 lg:pb-12"
          >
            {userError ? (
              <div
                role="status"
                className="mb-5 rounded-xl border border-warning-border bg-warning-bg px-4 py-3 text-sm text-warning-fg"
              >
                {userError}
              </div>
            ) : null}
            {children}
          </main>
        </div>
      </div>

      {/* Mobile Bottom Navigation */}
      <nav
        aria-label="Navigasi seluler"
        className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-surface/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-xs lg:hidden"
      >
        <div
          className="grid"
          style={{
            gridTemplateColumns: `repeat(${mobileBarItems.length + 1}, minmax(0, 1fr))`,
          }}
        >
          {mobileBarItems.map((item) => {
            const Icon = item.icon;
            const active = isRouteActive(pathname, item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex min-h-[58px] flex-col items-center justify-center gap-1 px-1 py-1.5 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent-fg",
                  active ? "font-semibold text-accent-fg" : "text-ink-secondary"
                )}
              >
                <Icon className="h-5 w-5 shrink-0" aria-hidden="true" />
                <span className="max-w-full truncate">{item.shortLabel}</span>
              </Link>
            );
          })}
          <button
            type="button"
            onClick={() => setMobileMenuOpen(true)}
            aria-label="Buka menu akun dan lainnya"
            className="flex min-h-[58px] flex-col items-center justify-center gap-1 px-1 py-1.5 text-[11px] font-medium text-ink-secondary transition-colors hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent-fg cursor-pointer"
          >
            <Menu className="h-5 w-5 shrink-0" aria-hidden="true" />
            <span>Menu</span>
          </button>
        </div>
      </nav>

      {/* Mobile Drawer */}
      <Dialog open={mobileMenuOpen} onOpenChange={setMobileMenuOpen}>
        <DialogContent className="max-w-md p-6">
          <DialogHeader>
            <DialogTitle>Menu</DialogTitle>
            <DialogDescription>
              Pilih halaman yang ingin Anda buka.
            </DialogDescription>
          </DialogHeader>

          {user ? (
            <div className="flex items-center gap-3 rounded-xl border border-border bg-canvas p-3.5">
              <UserCircle
                className="h-8 w-8 shrink-0 text-accent-fg"
                aria-hidden="true"
              />
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-ink">
                  {user.name}
                </p>
                <p className="truncate text-xs text-ink-muted">
                  {getRoleLabel(user.role)}
                  {user.clusterCity ? ` · ${user.clusterCity}` : ""}
                </p>
              </div>
            </div>
          ) : null}

          <nav aria-label="Menu lengkap" className="grid gap-1.5">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = isRouteActive(pathname, item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={() => setMobileMenuOpen(false)}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "flex min-h-[44px] items-center gap-2.5 rounded-lg border px-3.5 py-2 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-fg",
                    active
                      ? "border-accent-border bg-accent-soft font-semibold text-accent-fg"
                      : "border-border bg-surface text-ink hover:bg-subtle"
                  )}
                >
                  <Icon className="h-4 w-4 text-accent-fg" aria-hidden="true" />
                  <span>{item.label}</span>
                </Link>
              );
            })}
            <Link
              href="/dashboard/sinkronisasi"
              onClick={() => setMobileMenuOpen(false)}
              className="flex min-h-[44px] items-center justify-between rounded-lg border border-border bg-surface px-3.5 py-2 text-sm font-medium text-ink hover:bg-subtle"
            >
              <span className="flex items-center gap-2.5">
                <RefreshCw className="h-4 w-4 text-ink-muted" aria-hidden="true" />
                <span>Data Offline</span>
              </span>
              {queue.pendingCount > 0 ? (
                <span className="rounded-full bg-accent-bg px-2 py-0.5 text-xs font-bold tabular-nums text-white">
                  {queue.pendingCount}
                </span>
              ) : null}
            </Link>
            <Link
              href="/dashboard/pengaturan"
              onClick={() => setMobileMenuOpen(false)}
              className="flex min-h-[44px] items-center gap-2.5 rounded-lg border border-border bg-surface px-3.5 py-2 text-sm font-medium text-ink hover:bg-subtle"
            >
              <Settings className="h-4 w-4 text-ink-muted" aria-hidden="true" />
              <span>Akun Saya</span>
            </Link>
          </nav>

          <Button
            variant="outline"
            size="lg"
            onClick={() => {
              setMobileMenuOpen(false);
              void logout();
            }}
            className="w-full"
          >
            <LogOut className="h-4 w-4" aria-hidden="true" />
            <span>Keluar</span>
          </Button>
        </DialogContent>
      </Dialog>
    </div>
  );
}
