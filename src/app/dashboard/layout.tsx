import type { Metadata } from "next";
import { DashboardProvider } from "@/components/dashboard/DashboardContext";
import { DashboardShell } from "@/components/dashboard/DashboardShell";

export const metadata: Metadata = {
  title: "Portal Ekosistem",
  description:
    "Portal operasional KriyaEkspor Indonesia untuk kapasitas bengkel, batch legalitas, katalog NDA, pesanan QC, margin privat, dan sinkronisasi luring.",
};

export default function DashboardLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <DashboardProvider>
      <DashboardShell>{children}</DashboardShell>
    </DashboardProvider>
  );
}
