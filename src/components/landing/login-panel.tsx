"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, Eye, EyeOff, Loader2 } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  DEMO_ROLE_ACCOUNTS,
  IS_DEMO_MODE,
  type DemoRoleAccount,
} from "./demo-accounts";

interface AuthApiResponse {
  error?: string;
}

type SelfRegisterRole =
  | "perajin"
  | "pemasok"
  | "desainer"
  | "eksportir";

const REGISTER_ROLE_OPTIONS: ReadonlyArray<{
  value: SelfRegisterRole;
  label: string;
  orgLabel: string;
  orgPlaceholder: string;
}> = [
  {
    value: "perajin",
    label: "Perajin Bengkel",
    orgLabel: "Nama Bengkel",
    orgPlaceholder: "Contoh: Bengkel Jati Makmur",
  },
  {
    value: "pemasok",
    label: "Pemasok Bahan Baku",
    orgLabel: "Nama Pemasok / KTH",
    orgPlaceholder: "Contoh: KTH Rimba Lestari",
  },
  {
    value: "desainer",
    label: "Desainer Produk",
    orgLabel: "Nama Studio (Opsional)",
    orgPlaceholder: "Contoh: Studio Kriya Nusantara",
  },
  {
    value: "eksportir",
    label: "Pembeli / Eksportir",
    orgLabel: "Nama Perusahaan / Butik",
    orgPlaceholder: "Contoh: PT Nusantara Ekspor / Nordic Home",
  },
];

function resolveSafeNextPath(): string {
  if (typeof window === "undefined") return "/dashboard";
  const params = new URLSearchParams(window.location.search);
  const next = params.get("next")?.trim();
  if (next && next.startsWith("/dashboard") && !next.startsWith("//")) {
    return next;
  }
  return "/dashboard";
}

export function LoginPanel() {
  const router = useRouter();
  const emailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);

  const [mode, setMode] = useState<"login" | "register">("login");

  // Login state
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [activeRole, setActiveRole] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [emailError, setEmailError] = useState<string | null>(null);
  const [passwordError, setPasswordError] = useState<string | null>(null);

  // Register state
  const [regName, setRegName] = useState("");
  const [regRole, setRegRole] = useState<SelfRegisterRole>("perajin");
  const [regOrg, setRegOrg] = useState("");
  const [regCluster, setRegCluster] = useState<
    "Jepara" | "Yogyakarta" | "Bali" | "Global"
  >("Jepara");
  const [regEmail, setRegEmail] = useState("");
  const [regPassword, setRegPassword] = useState("");
  const [regConfirm, setRegConfirm] = useState("");
  const [showRegPassword, setShowRegPassword] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const modeParam = new URLSearchParams(window.location.search).get("mode");
    if (modeParam === "register" || modeParam === "signup") {
      setMode("register");
    }
  }, []);

  function switchMode(nextMode: "login" | "register") {
    setMode(nextMode);
    setErrorMessage(null);
    setEmailError(null);
    setPasswordError(null);
  }

  async function submitCredentials(nextEmail: string, nextPassword: string) {
    setErrorMessage(null);
    setEmailError(null);
    setPasswordError(null);

    const trimmedEmail = nextEmail.trim();
    if (!trimmedEmail || !trimmedEmail.includes("@")) {
      setEmailError("Masukkan alamat email yang benar.");
      emailRef.current?.focus();
      return;
    }

    if (!nextPassword) {
      setPasswordError("Masukkan kata sandi terlebih dahulu.");
      passwordRef.current?.focus();
      return;
    }

    setSubmitting(true);
    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          email: trimmedEmail,
          password: nextPassword,
        }),
      });

      const payload = (await response.json().catch(() => ({}))) as AuthApiResponse;

      if (!response.ok) {
        setErrorMessage(
          payload.error
            ? payload.error
            : "Email atau kata sandi belum cocok. Silakan periksa kembali."
        );
        setSubmitting(false);
        setActiveRole(null);
        return;
      }

      const targetPath = resolveSafeNextPath();
      router.push(targetPath);
      router.refresh();
    } catch {
      setErrorMessage("Tidak dapat terhubung ke server. Coba lagi sebentar.");
      setSubmitting(false);
      setActiveRole(null);
    }
  }

  async function handleFormSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;
    setActiveRole(null);
    await submitCredentials(email, password);
  }

  async function handleDemoLogin(account: DemoRoleAccount) {
    if (submitting) return;
    setEmail(account.email);
    setPassword(account.password);
    setActiveRole(account.role);
    await submitCredentials(account.email, account.password);
  }

  async function handleRegisterSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;
    setErrorMessage(null);

    const trimmedName = regName.trim();
    const trimmedEmail = regEmail.trim();
    const trimmedOrg = regOrg.trim();

    if (trimmedName.length < 2) {
      setErrorMessage("Masukkan nama lengkap minimal 2 karakter.");
      return;
    }
    if (regRole !== "desainer" && trimmedOrg.length < 2) {
      setErrorMessage("Masukkan nama bengkel atau usaha Anda.");
      return;
    }
    if (!trimmedEmail || !trimmedEmail.includes("@")) {
      setErrorMessage("Masukkan alamat email yang benar.");
      return;
    }
    if (regPassword.length < 8) {
      setErrorMessage("Kata sandi minimal 8 karakter.");
      return;
    }
    if (regPassword !== regConfirm) {
      setErrorMessage("Konfirmasi kata sandi tidak sama.");
      return;
    }

    setSubmitting(true);
    try {
      const response = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          name: trimmedName,
          role: regRole,
          organization_name: trimmedOrg,
          cluster_city: regCluster,
          email: trimmedEmail,
          password: regPassword,
        }),
      });
      const payload = (await response.json().catch(() => ({}))) as AuthApiResponse;
      if (!response.ok) {
        setErrorMessage(
          payload.error ?? "Pendaftaran belum berhasil. Periksa kembali isian Anda."
        );
        setSubmitting(false);
        return;
      }

      router.push("/dashboard");
      router.refresh();
    } catch {
      setErrorMessage("Tidak dapat terhubung ke server. Coba lagi sebentar.");
      setSubmitting(false);
    }
  }

  const activeRoleMeta =
    REGISTER_ROLE_OPTIONS.find((item) => item.value === regRole) ??
    REGISTER_ROLE_OPTIONS[0];

  return (
    <div className="w-full rounded-2xl border border-border bg-surface p-6 shadow-ledger sm:p-8">
      {/* Mode Switcher: Masuk | Daftar Akun */}
      <div
        role="tablist"
        aria-label="Pilih masuk atau daftar akun"
        className="mb-5 grid grid-cols-2 rounded-xl border border-border bg-canvas p-1"
      >
        <button
          type="button"
          role="tab"
          aria-selected={mode === "login"}
          onClick={() => switchMode("login")}
          disabled={submitting}
          className={`min-h-[40px] rounded-lg px-3 py-2 text-sm font-semibold transition-colors cursor-pointer ${
            mode === "login"
              ? "bg-surface text-ink shadow-sm"
              : "text-ink-muted hover:text-ink"
          }`}
        >
          Masuk
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === "register"}
          onClick={() => switchMode("register")}
          disabled={submitting}
          className={`min-h-[40px] rounded-lg px-3 py-2 text-sm font-semibold transition-colors cursor-pointer ${
            mode === "register"
              ? "bg-surface text-ink shadow-sm"
              : "text-ink-muted hover:text-ink"
          }`}
        >
          Daftar Akun
        </button>
      </div>

      <div>
        <h1 className="text-2xl font-bold tracking-tight text-ink">
          {mode === "login" ? "Masuk ke KriyaEkspor" : "Daftar Akun KriyaEkspor"}
        </h1>
        <p className="mt-1.5 text-sm text-ink-secondary">
          {mode === "login"
            ? "Masukkan email dan kata sandi akun bengkel atau mitra Anda."
            : "Buat akun baru untuk bengkel, pemasok, desainer, atau pembeli/eksportir."}
        </p>
      </div>

      {errorMessage && (
        <Alert variant="error" className="mt-5">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <div>
            <AlertTitle>
              {mode === "login" ? "Gagal Masuk" : "Gagal Mendaftar"}
            </AlertTitle>
            <AlertDescription>{errorMessage}</AlertDescription>
          </div>
        </Alert>
      )}

      {mode === "login" ? (
        <>
          <form onSubmit={handleFormSubmit} noValidate className="mt-6 space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="login-email">Email</Label>
              <Input
                ref={emailRef}
                id="login-email"
                name="email"
                type="email"
                autoComplete="email"
                placeholder="perajin@kriyaekspor.id"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                aria-invalid={Boolean(emailError)}
                disabled={submitting}
              />
              {emailError && (
                <p className="text-xs font-medium text-danger-fg" role="alert">
                  {emailError}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="login-password">Kata Sandi</Label>
              <div className="relative">
                <Input
                  ref={passwordRef}
                  id="login-password"
                  name="password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="current-password"
                  placeholder="Masukkan kata sandi"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  aria-invalid={Boolean(passwordError)}
                  disabled={submitting}
                  className="pr-11"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={
                    showPassword
                      ? "Sembunyikan kata sandi"
                      : "Tampilkan kata sandi"
                  }
                  className="absolute right-1.5 top-1/2 inline-flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-md text-ink-muted hover:bg-subtle hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-fg cursor-pointer"
                >
                  {showPassword ? (
                    <EyeOff className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Eye className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
              </div>
              {passwordError && (
                <p className="text-xs font-medium text-danger-fg" role="alert">
                  {passwordError}
                </p>
              )}
            </div>

            <Button type="submit" size="lg" className="w-full" disabled={submitting}>
              {submitting && activeRole === null ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  Sedang masuk…
                </>
              ) : (
                "Masuk"
              )}
            </Button>
          </form>

          {IS_DEMO_MODE && DEMO_ROLE_ACCOUNTS.length > 0 ? (
            <div className="mt-6 border-t border-border pt-5">
              <p className="text-xs font-semibold text-ink-muted">
                Masuk Cepat (6 Peran Ekosistem Demo)
              </p>
              <div className="mt-3 grid grid-cols-2 gap-2">
                {DEMO_ROLE_ACCOUNTS.map((account) => {
                  const isLoadingThis = submitting && activeRole === account.role;
                  return (
                    <button
                      key={account.role}
                      type="button"
                      onClick={() => handleDemoLogin(account)}
                      disabled={submitting}
                      title={account.summary}
                      className="flex min-h-[44px] items-center justify-center rounded-lg border border-border bg-canvas px-2.5 py-2 text-center text-xs font-semibold text-ink transition-colors hover:bg-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-fg disabled:opacity-60 cursor-pointer"
                    >
                      {isLoadingThis ? (
                        <span className="inline-flex items-center gap-1.5">
                          <Loader2
                            className="h-3.5 w-3.5 animate-spin"
                            aria-hidden="true"
                          />
                          Membuka…
                        </span>
                      ) : (
                        account.roleLabel
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}
        </>
      ) : (
        <form onSubmit={handleRegisterSubmit} noValidate className="mt-6 space-y-3.5">
          <div className="space-y-1.5">
            <Label htmlFor="reg-name">Nama Lengkap</Label>
            <Input
              id="reg-name"
              name="name"
              type="text"
              autoComplete="name"
              placeholder="Contoh: Budi Santoso"
              value={regName}
              onChange={(e) => setRegName(e.target.value)}
              disabled={submitting}
              required
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="reg-role">Peran</Label>
              <select
                id="reg-role"
                name="role"
                value={regRole}
                onChange={(e) => setRegRole(e.target.value as SelfRegisterRole)}
                disabled={submitting}
                className="flex h-10 w-full rounded-lg border border-border bg-surface px-3 text-sm text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-fg"
              >
                {REGISTER_ROLE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="reg-cluster">Wilayah Klaster</Label>
              <select
                id="reg-cluster"
                name="cluster_city"
                value={regCluster}
                onChange={(e) =>
                  setRegCluster(
                    e.target.value as "Jepara" | "Yogyakarta" | "Bali" | "Global"
                  )
                }
                disabled={submitting}
                className="flex h-10 w-full rounded-lg border border-border bg-surface px-3 text-sm text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-fg"
              >
                <option value="Jepara">Jepara</option>
                <option value="Yogyakarta">Yogyakarta</option>
                <option value="Bali">Bali</option>
                {regRole !== "perajin" ? (
                  <option value="Global">Global / Luar Negeri</option>
                ) : null}
              </select>
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="reg-org">{activeRoleMeta.orgLabel}</Label>
            <Input
              id="reg-org"
              name="organization_name"
              type="text"
              autoComplete="organization"
              placeholder={activeRoleMeta.orgPlaceholder}
              value={regOrg}
              onChange={(e) => setRegOrg(e.target.value)}
              disabled={submitting}
              required={regRole !== "desainer"}
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="reg-email">Email</Label>
            <Input
              id="reg-email"
              name="email"
              type="email"
              autoComplete="email"
              placeholder="nama@bengkel.id"
              value={regEmail}
              onChange={(e) => setRegEmail(e.target.value)}
              disabled={submitting}
              required
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="reg-password">Kata Sandi (min. 8)</Label>
              <div className="relative">
                <Input
                  id="reg-password"
                  name="password"
                  type={showRegPassword ? "text" : "password"}
                  autoComplete="new-password"
                  placeholder="Minimal 8 karakter"
                  value={regPassword}
                  onChange={(e) => setRegPassword(e.target.value)}
                  disabled={submitting}
                  className="pr-10"
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowRegPassword((prev) => !prev)}
                  aria-label={
                    showRegPassword
                      ? "Sembunyikan kata sandi pendaftaran"
                      : "Tampilkan kata sandi pendaftaran"
                  }
                  className="absolute right-1.5 top-1/2 inline-flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-md text-ink-muted hover:bg-subtle hover:text-ink cursor-pointer"
                >
                  {showRegPassword ? (
                    <EyeOff className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Eye className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="reg-confirm">Ulangi Kata Sandi</Label>
              <Input
                id="reg-confirm"
                name="confirm_password"
                type={showRegPassword ? "text" : "password"}
                autoComplete="new-password"
                placeholder="Ketik ulang sandi"
                value={regConfirm}
                onChange={(e) => setRegConfirm(e.target.value)}
                disabled={submitting}
                required
              />
            </div>
          </div>

          <p className="text-[11px] leading-relaxed text-ink-muted">
            Akun Koperasi dan Verifikator (LVLK) ditetapkan resmi oleh konsorsium.
          </p>

          <Button type="submit" size="lg" className="w-full" disabled={submitting}>
            {submitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                Mendaftarkan akun…
              </>
            ) : (
              "Daftar & Masuk"
            )}
          </Button>
        </form>
      )}
    </div>
  );
}
