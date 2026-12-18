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
  Ship,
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
  mobilePrimary?: boolean;
}

const ROUTE_TITLES: Record<string, string> = {
  "/dashboard": "Beranda",
  "/dashboard/kapasitas": "Jadwal Kayu",
  "/dashboard/batch": "Asal Bahan",
  "/dashboard/katalog": "Katalog Desain",
  "/dashboard/pesanan": "Pesanan",
  "/dashboard/pengiriman": "Pengiriman",
  "/dashboard/margin": "Modal & Untung",
  "/dashboard/sinkronisasi": "Data Tanpa Sinyal",
  "/dashboard/pengaturan": "Akun Saya",
};

function getNavItemsForRole(role?: string | null): NavItem[] {
  switch (role) {
    case "pemasok":
      return [
        { href: "/dashboard", label: "Beranda", shortLabel: "Beranda", icon: Home, mobilePrimary: true },
        { href: "/dashboard/batch", label: "Asal Bahan", shortLabel: "Bahan", icon: QrCode, mobilePrimary: true },
        { href: "/dashboard/kapasitas", label: "Kebutuhan Bengkel", shortLabel: "Bengkel", icon: Flame, mobilePrimary: true },
      ];
    case "eksportir":
      return [
        { href: "/dashboard", label: "Beranda", shortLabel: "Beranda", icon: Home, mobilePrimary: true },
        { href: "/dashboard/katalog", label: "Katalog Desain", shortLabel: "Katalog", icon: BookOpen, mobilePrimary: true },
        { href: "/dashboard/pesanan", label: "Pesanan", shortLabel: "Pesanan", icon: ClipboardCheck, mobilePrimary: true },
        { href: "/dashboard/batch", label: "Asal Bahan", shortLabel: "Bahan", icon: QrCode, mobilePrimary: true },
        { href: "/dashboard/kapasitas", label: "Jadwal Kayu", shortLabel: "Kayu", icon: Flame },
        { href: "/dashboard/pengiriman", label: "Pengiriman", shortLabel: "Kirim", icon: Ship },
      ];
    case "desainer":
      return [
        { href: "/dashboard", label: "Beranda", shortLabel: "Beranda", icon: Home, mobilePrimary: true },
        { href: "/dashboard/katalog", label: "Katalog Desain", shortLabel: "Katalog", icon: BookOpen, mobilePrimary: true },
        { href: "/dashboard/pesanan", label: "Pesanan & Revisi", shortLabel: "Pesanan", icon: ClipboardCheck, mobilePrimary: true },
      ];
    case "verifikator":
      return [
        { href: "/dashboard", label: "Beranda", shortLabel: "Beranda", icon: Home, mobilePrimary: true },
        { href: "/dashboard/batch", label: "Verifikasi Bahan", shortLabel: "Verifikasi", icon: QrCode, mobilePrimary: true },
      ];
    case "koperasi":
      return [
        { href: "/dashboard", label: "Beranda", shortLabel: "Beranda", icon: Home, mobilePrimary: true },
        { href: "/dashboard/batch", label: "Asal Bahan", shortLabel: "Bahan", icon: QrCode, mobilePrimary: true },
        { href: "/dashboard/pesanan", label: "Pesanan", shortLabel: "Pesanan", icon: ClipboardCheck, mobilePrimary: true },
        { href: "/dashboard/pengiriman", label: "Pengiriman", shortLabel: "Kirim", icon: Ship },
        { href: "/dashboard/katalog", label: "Katalog & NDA", shortLabel: "Katalog", icon: BookOpen },
        { href: "/dashboard/kapasitas", label: "Jadwal Kayu", shortLabel: "Kayu", icon: Flame },
        { href: "/dashboard/sinkronisasi", label: "Data Tanpa Sinyal", shortLabel: "Offline", icon: RefreshCw, mobilePrimary: true },
        { href: "/dashboard/margin", label: "Ringkasan Margin", shortLabel: "Margin", icon: Wallet },
      ];
    case "perajin":
    default:
      return [
        { href: "/dashboard", label: "Beranda", shortLabel: "Beranda", icon: Home, mobilePrimary: true },
        { href: "/dashboard/kapasitas", label: "Jadwal Kayu", shortLabel: "Kayu", icon: Flame, mobilePrimary: true },
        { href: "/dashboard/batch", label: "Asal Bahan", shortLabel: "Bahan", icon: QrCode },
        { href: "/dashboard/katalog", label: "Katalog Saya", shortLabel: "Katalog", icon: BookOpen },
        { href: "/dashboard/pesanan", label: "Pesanan", shortLabel: "Pesanan", icon: ClipboardCheck, mobilePrimary: true },
        { href: "/dashboard/margin", label: "Modal & Untung", shortLabel: "Modal", icon: Wallet, mobilePrimary: true },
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

  const mobileBarItems = React.useMemo(() => {
    const primaries = navItems.filter((i) => i.mobilePrimary);
    return (primaries.length > 0 ? primaries : navItems).slice(0, 4);
  }, [navItems]);

  const hasSyncInNav = navItems.some(
    (item) => item.href === "/dashboard/sinkronisasi"
  );

  return (
    <div className="min-h-screen bg-canvas text-ink">
      <div className="flex min-h-screen">
        {/* Desktop Sidebar */}
        <aside
          aria-label="Menu utama"
          className="hidden lg:flex lg:w-[244px] lg:shrink-0 lg:flex-col lg:border-r lg:border-border lg:bg-surface"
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
                    isRouteActive(pathname, "/dashboard/pengaturan")
                      ? "border-accent-border bg-accent-soft text-accent-fg"
                      : "border-border bg-surface text-ink-secondary hover:bg-subtle hover:text-ink"
                  )}
                >
                  <UserCircle className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Akun</span>
                </Link>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => void logout()}
                  className="flex-1"
                >
                  <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Keluar</span>
                </Button>
              </div>
            </div>
          </div>
        </aside>

        {/* Main Column */}
        <div className="flex min-w-0 flex-1 flex-col">
          <header className="sticky top-0 z-30 border-b border-border bg-surface/95 backdrop-blur-xs">
            <div className="mx-auto flex h-16 max-w-5xl items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
              <div className="flex min-w-0 items-center gap-2.5">
                <Link
                  href="/dashboard"
                  aria-label="KriyaEkspor Beranda"
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-accent-bg text-white lg:hidden"
                >
                  <Layers className="h-4 w-4" aria-hidden="true" />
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
                  active ? "font-semibold text-accent-fg" : "text-ink-muted"
                )}
              >
                <Icon className="h-5 w-5" aria-hidden="true" />
                <span className="truncate">{item.shortLabel}</span>
              </Link>
            );
          })}
          <button
            type="button"
            onClick={() => setMobileMenuOpen(true)}
            aria-label={
              queue.pendingCount > 0
                ? `Buka menu lainnya (${queue.pendingCount} data menunggu)`
                : "Buka menu lainnya"
            }
            className="relative flex min-h-[58px] flex-col items-center justify-center gap-1 px-1 py-1.5 text-[11px] font-medium text-ink-muted hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent-fg cursor-pointer"
          >
            <span className="relative inline-flex">
              <Menu className="h-5 w-5" aria-hidden="true" />
              {queue.pendingCount > 0 ? (
                <span className="absolute -right-2 -top-1.5 inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-accent-bg px-1 text-[10px] font-bold tabular-nums text-white">
                  {queue.pendingCount}
                </span>
              ) : null}
            </span>
            <span>Menu</span>
          </button>
        </div>
      </nav>

      {/* Mobile Drawer Menu */}
      <Dialog open={mobileMenuOpen} onOpenChange={setMobileMenuOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Menu &amp; Akun</DialogTitle>
            <DialogDescription>
              {user
                ? `${user.name} · ${getRoleLabel(user.role)}`
                : "Pilih halaman yang ingin dibuka."}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-1">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = isRouteActive(pathname, item.href);
              const showBadge =
                item.href === "/dashboard/sinkronisasi" &&
                queue.pendingCount > 0;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={() => setMobileMenuOpen(false)}
                  className={cn(
                    "flex min-h-[44px] items-center justify-between gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
                    active
                      ? "bg-accent-soft font-semibold text-accent-fg"
                      : "text-ink-secondary hover:bg-subtle hover:text-ink"
                  )}
                >
                  <span className="flex items-center gap-3">
                    <Icon className="h-4 w-4" aria-hidden="true" />
                    <span>{item.label}</span>
                  </span>
                  {showBadge ? (
                    <span className="inline-flex h-5 min-w-[20px] items-center justify-center rounded-full bg-accent-bg px-1.5 text-[11px] font-bold text-white">
                      {queue.pendingCount}
                    </span>
                  ) : null}
                </Link>
              );
            })}

            {!hasSyncInNav ? (
              <Link
                href="/dashboard/sinkronisasi"
                onClick={() => setMobileMenuOpen(false)}
                className={cn(
                  "flex min-h-[44px] items-center justify-between gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
                  isRouteActive(pathname, "/dashboard/sinkronisasi")
                    ? "bg-accent-soft font-semibold text-accent-fg"
                    : "text-ink-secondary hover:bg-subtle hover:text-ink"
                )}
              >
                <span className="flex items-center gap-3">
                  <RefreshCw className="h-4 w-4" aria-hidden="true" />
                  <span>Data Tanpa Sinyal</span>
                </span>
                {queue.pendingCount > 0 ? (
                  <span className="inline-flex h-5 min-w-[20px] items-center justify-center rounded-full bg-accent-bg px-1.5 text-[11px] font-bold text-white">
                    {queue.pendingCount}
                  </span>
                ) : null}
              </Link>
            ) : null}

            <Link
              href="/dashboard/pengaturan"
              onClick={() => setMobileMenuOpen(false)}
              className={cn(
                "flex min-h-[44px] items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
                isRouteActive(pathname, "/dashboard/pengaturan")
                  ? "bg-accent-soft font-semibold text-accent-fg"
                  : "text-ink-secondary hover:bg-subtle hover:text-ink"
              )}
            >
              <Settings className="h-4 w-4" aria-hidden="true" />
              <span>Akun Saya</span>
            </Link>
          </div>

          <div className="border-t border-border pt-3">
            <Button
              type="button"
              variant="outline"
              size="md"
              className="w-full"
              onClick={() => {
                setMobileMenuOpen(false);
                void logout();
              }}
            >
              <LogOut className="h-4 w-4" aria-hidden="true" />
              <span>Keluar</span>
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
