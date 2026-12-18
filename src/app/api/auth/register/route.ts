import crypto from "node:crypto";
import { NextResponse } from "next/server";
import {
  attachSessionCookie,
  createSession,
  hashPassword,
  toPublicUser,
} from "@/lib/auth";
import {
  recordAuditLog,
  withWriteTransaction,
  type UserRow,
} from "@/lib/db";
import {
  checkRateLimit,
  getClientIp,
  recordFailedAttempt,
} from "@/lib/rate-limit";
import { getSeededDb } from "@/lib/seed";
import { registerSchema } from "@/lib/validators";

const RESTRICTED_ROLES = new Set(["koperasi", "verifikator", "dinas"]);

export async function POST(req: Request) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { error: "Format JSON pendaftaran tidak valid." },
      { status: 400 }
    );
  }

  const rateKey = `register:${getClientIp(req)}`;
  const rate = checkRateLimit(rateKey);
  if (!rate.allowed) {
    return NextResponse.json(
      {
        error: `Terlalu banyak percobaan pendaftaran. Coba lagi dalam ${rate.retryAfterSeconds} detik.`,
      },
      {
        status: 429,
        headers: { "Retry-After": String(rate.retryAfterSeconds) },
      }
    );
  }

  const rawObj = body as { role?: unknown } | null;
  if (
    rawObj &&
    typeof rawObj.role === "string" &&
    RESTRICTED_ROLES.has(rawObj.role.toLowerCase())
  ) {
    recordFailedAttempt(rateKey);
    return NextResponse.json(
      {
        error:
          "Peran Koperasi dan Verifikator (LVLK) hanya dapat ditetapkan resmi oleh konsorsium.",
      },
      { status: 403 }
    );
  }

  const parsed = registerSchema.safeParse(body);
  if (!parsed.success) {
    recordFailedAttempt(rateKey);
    return NextResponse.json(
      {
        error: "Data pendaftaran belum lengkap atau format belum sesuai.",
        issues: parsed.error.flatten().fieldErrors,
      },
      { status: 400 }
    );
  }

  const db = getSeededDb();
  const normalizedEmail = parsed.data.email.toLowerCase();

  const existing = db
    .prepare("SELECT id FROM users WHERE lower(email) = lower(?)")
    .get(normalizedEmail) as { id: string } | undefined;

  if (existing) {
    recordFailedAttempt(rateKey);
    return NextResponse.json(
      { error: "Email ini sudah terdaftar. Silakan masuk dengan akun tersebut." },
      { status: 409 }
    );
  }

  const now = new Date().toISOString();
  const userId = `usr_${crypto.randomUUID().slice(0, 8)}`;
  const passwordHash = hashPassword(parsed.data.password);
  const role = parsed.data.role;
  const orgInput = parsed.data.organization_name.trim();
  const orgName =
    orgInput ||
    (role === "perajin"
      ? `Bengkel ${parsed.data.name}`
      : parsed.data.name);

  const clusterCity =
    role === "perajin" && parsed.data.cluster_city === "Global"
      ? "Jepara"
      : parsed.data.cluster_city;
  const literacyTier =
    role === "perajin" || role === "pemasok" ? "dasar" : "mahir";
  const specialty =
    parsed.data.craft_specialty ||
    (role === "perajin"
      ? "Furnitur & Kerajinan Kayu/Rotan"
      : role === "pemasok"
        ? "Bahan Baku Kayu & Rotan"
        : role === "desainer"
          ? "Desain Produk Kriya Ekspor"
          : "");

  const workshopId =
    role === "perajin"
      ? `ws-${clusterCity.slice(0, 3).toLowerCase()}-${crypto.randomUUID().slice(0, 6)}`
      : null;

  const createdUser = withWriteTransaction(db, () => {
    db.prepare(
      `INSERT INTO users (
        id, email, password_hash, name, role, workshop_id, workshop_name,
        cluster_city, phone, craft_specialty, literacy_tier, is_active, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`
    ).run(
      userId,
      normalizedEmail,
      passwordHash,
      parsed.data.name,
      role,
      workshopId,
      orgName,
      clusterCity,
      parsed.data.phone,
      specialty,
      literacyTier,
      now
    );

    if (role === "perajin" && workshopId) {
      db.prepare(
        `INSERT INTO workshops (
          id, name, cluster_city, craft_specialty, address, kiln_count,
          weekly_capacity_baseline, literacy_tier, owner_user_id, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, 1, 20, 'dasar', ?, ?, ?)`
      ).run(
        workshopId,
        orgName,
        clusterCity,
        specialty,
        `Klaster ${clusterCity}`,
        userId,
        now,
        now
      );
    }

    if (role === "pemasok") {
      const deadlineDate = new Date(Date.now() + 180 * 24 * 60 * 60 * 1000)
        .toISOString()
        .slice(0, 10);
      db.prepare(
        `INSERT INTO suppliers (
          id, name, cluster_city, tier, doc_clinic_enrolled,
          transition_deadline, user_id, updated_at
        ) VALUES (?, ?, ?, 'kecil_transisi', 1, ?, ?, ?)`
      ).run(
        `sup_${crypto.randomUUID().slice(0, 8)}`,
        orgName,
        clusterCity,
        deadlineDate,
        userId,
        now
      );
    }

    recordAuditLog(db, {
      id: `aud_${crypto.randomUUID().slice(0, 8)}`,
      actorUserId: userId,
      actorEmail: normalizedEmail,
      actorRole: role,
      actionType: "USER_REGISTERED",
      targetTable: "users",
      targetId: userId,
      outcome: "ALLOWED",
      detail: `Pendaftaran akun baru ${parsed.data.name} (${role}) di klaster ${clusterCity}.`,
      createdAt: now,
    });

    return db
      .prepare("SELECT * FROM users WHERE id = ?")
      .get(userId) as unknown as UserRow;
  });

  const { token, expiresAt } = createSession(db, createdUser.id);
  const res = NextResponse.json(
    {
      user: toPublicUser(createdUser),
      expires_at: expiresAt,
    },
    { status: 201 }
  );
  return attachSessionCookie(res, token, expiresAt);
}
