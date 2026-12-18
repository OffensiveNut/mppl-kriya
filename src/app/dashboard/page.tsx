import { redirect } from "next/navigation";
import { DashboardHomeClient } from "@/components/dashboard/DashboardHomeClient";
import { getCurrentUser } from "@/lib/auth";
import { computeDashboardMovData } from "@/lib/dashboard-data";
import { getSeededDb } from "@/lib/seed";

export const dynamic = "force-dynamic";

export default async function DashboardHomePage() {
  const db = getSeededDb();
  const authUser = await getCurrentUser(undefined, db);
  if (!authUser) {
    redirect("/login");
  }
  const initialData = computeDashboardMovData(db, authUser);
  return <DashboardHomeClient initialData={initialData} />;
}
