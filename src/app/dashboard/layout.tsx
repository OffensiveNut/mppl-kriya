import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { DashboardProvider } from "@/components/dashboard/DashboardContext";
import { DashboardShell } from "@/components/dashboard/DashboardShell";
import type { SessionUser } from "@/components/dashboard/types";
import { getCurrentUser } from "@/lib/auth";
import { getSeededDb } from "@/lib/seed";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Portal Ekosistem",
  description:
    "Portal operasional KriyaEkspor Indonesia untuk kapasitas bengkel, bahan legalitas, katalog NDA, pesanan cek mutu, modal privat, pengiriman, dan data tanpa sinyal.",
};

export default async function DashboardLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const authUser = await getCurrentUser(undefined, getSeededDb());
  if (!authUser) {
    redirect("/login");
  }

  const initialUser: SessionUser = {
    id: authUser.id,
    email: authUser.email,
    name: authUser.name,
    role: authUser.role,
    workshopId: authUser.workshop_id,
    workshopName: authUser.workshop_name,
    clusterCity: authUser.cluster_city,
    phone: authUser.phone,
    craftSpecialty: authUser.craft_specialty,
    literacyTier: authUser.literacy_tier,
  };

  return (
    <DashboardProvider initialUser={initialUser}>
      <DashboardShell>{children}</DashboardShell>
    </DashboardProvider>
  );
}
