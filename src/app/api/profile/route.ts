import crypto from "node:crypto";
import { NextResponse } from "next/server";
import {
  hashPassword,
  requireAuth,
  toPublicUser,
  verifyPasswordAsync,
} from "@/lib/auth";
import { recordAuditLog, withWriteTransaction, type UserRow } from "@/lib/db";
import { getSeededDb } from "@/lib/seed";
import { profilePatchSchema } from "@/lib/validators";

export async function GET(req: Request) {
  const db = getSeededDb();
  const auth = await requireAuth(req, db);
  if (auth.error) return auth.error;

  const workshop = auth.user.workshop_id
    ? db
        .prepare("SELECT * FROM workshops WHERE id = ?")
        .get(auth.user.workshop_id) ?? null
    : null;

  const supplier =
    auth.user.role === "pemasok"
      ? db
          .prepare("SELECT * FROM suppliers WHERE user_id = ? LIMIT 1")
          .get(auth.user.id) ?? null
      : null;

  return NextResponse.json({
    user: auth.user,
    workshop,
    supplier,
  });
}

export async function PATCH(req: Request) {
  const db = getSeededDb();
  const auth = await requireAuth(req, db);
  if (auth.error) return auth.error;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { error: "Format JSON permintaan tidak valid." },
      { status: 400 }
    );
  }

  const parsed = profilePatchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Data profil tidak valid.", issues: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const userRow = db
    .prepare("SELECT * FROM users WHERE id = ?")
    .get(auth.user.id) as UserRow | undefined;
  if (!userRow) {
    return NextResponse.json({ error: "Pengguna tidak ditemukan." }, { status: 404 });
  }

  let nextPasswordHash = userRow.password_hash;
  if (parsed.data.new_password) {
    if (!parsed.data.current_password) {
      return NextResponse.json(
        { error: "Masukkan kata sandi saat ini untuk mengubah kata sandi." },
        { status: 400 }
      );
    }
    const ok = await verifyPasswordAsync(
      parsed.data.current_password,
      userRow.password_hash
    );
    if (!ok) {
      return NextResponse.json(
        { error: "Kata sandi saat ini tidak cocok." },
        { status: 403 }
      );
    }
    nextPasswordHash = hashPassword(parsed.data.new_password);
  }

  const now = new Date().toISOString();

  withWriteTransaction(db, () => {
    const nextName = parsed.data.name ?? userRow.name;
    const nextPhone = parsed.data.phone ?? userRow.phone;
    const nextSpecialty =
      parsed.data.craft_specialty ?? userRow.craft_specialty;
    const nextLiteracy = parsed.data.literacy_tier ?? userRow.literacy_tier;
    const nextWorkshopName =
      parsed.data.workshop_name ?? userRow.workshop_name;

    db.prepare(
      `UPDATE users
       SET name = ?, phone = ?, craft_specialty = ?, literacy_tier = ?,
           workshop_name = ?, password_hash = ?
       WHERE id = ?`
    ).run(
      nextName,
      nextPhone,
      nextSpecialty,
      nextLiteracy,
      nextWorkshopName,
      nextPasswordHash,
      userRow.id
    );

    if (userRow.role === "perajin" && userRow.workshop_id) {
      const ws = db
        .prepare("SELECT * FROM workshops WHERE id = ?")
        .get(userRow.workshop_id) as
        | {
            id: string;
            name: string;
            craft_specialty: string;
            address: string;
            kiln_count: number;
            weekly_capacity_baseline: number;
            literacy_tier: string;
          }
        | undefined;
      if (ws) {
        db.prepare(
          `UPDATE workshops
           SET name = ?, craft_specialty = ?, address = ?, kiln_count = ?,
               weekly_capacity_baseline = ?, literacy_tier = ?, updated_at = ?
           WHERE id = ?`
        ).run(
          parsed.data.workshop_name ?? ws.name,
          parsed.data.craft_specialty ?? ws.craft_specialty,
          parsed.data.workshop_address ?? ws.address,
          parsed.data.kiln_count ?? ws.kiln_count,
          parsed.data.weekly_capacity_baseline ?? ws.weekly_capacity_baseline,
          nextLiteracy,
          now,
          ws.id
        );
      }
    }

    recordAuditLog(db, {
      id: `aud_${crypto.randomUUID().slice(0, 8)}`,
      actorUserId: userRow.id,
      actorEmail: userRow.email,
      actorRole: userRow.role,
      actionType: parsed.data.new_password ? "PASSWORD_CHANGED" : "PROFILE_UPDATED",
      targetTable: "users",
      targetId: userRow.id,
      outcome: "ALLOWED",
      detail: parsed.data.new_password
        ? "Pengguna memperbarui kata sandi dan profil akun."
        : "Pengguna memperbarui profil akun dan bengkel.",
      createdAt: now,
    });
  });

  const updatedUser = db
    .prepare("SELECT * FROM users WHERE id = ?")
    .get(userRow.id) as unknown as UserRow;
  const updatedWorkshop = updatedUser.workshop_id
    ? db
        .prepare("SELECT * FROM workshops WHERE id = ?")
        .get(updatedUser.workshop_id) ?? null
    : null;

  return NextResponse.json(
    { user: toPublicUser(updatedUser), workshop: updatedWorkshop },
    { status: 200 }
  );
}
