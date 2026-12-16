import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { getSeededDb } from "@/lib/seed";

export async function GET(req: Request) {
  const db = getSeededDb();
  const user = await getCurrentUser(req, db);
  if (!user) {
    return NextResponse.json(
      { error: "Sesi tidak ditemukan atau sudah berakhir." },
      { status: 401 }
    );
  }

  return NextResponse.json({ user }, { status: 200 });
}
