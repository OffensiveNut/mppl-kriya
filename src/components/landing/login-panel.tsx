"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, Eye, EyeOff, Loader2 } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  DEMO_ROLE_ACCOUNTS,
  type DemoRoleAccount,
} from "./demo-accounts";

interface LoginApiResponse {
  error?: string;
}

export function LoginPanel() {
  const router = useRouter();
  const emailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [activeRole, setActiveRole] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [emailError, setEmailError] = useState<string | null>(null);
  const [passwordError, setPasswordError] = useState<string | null>(null);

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

      const payload = (await response.json().catch(() => ({}))) as LoginApiResponse;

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

      router.push("/dashboard");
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

  return (
    <div className="w-full rounded-2xl border border-border bg-surface p-6 shadow-ledger sm:p-8">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-ink">
          Masuk ke KriyaEkspor
        </h1>
        <p className="mt-1.5 text-sm text-ink-secondary">
          Masukkan email dan kata sandi akun bengkel atau mitra Anda.
        </p>
      </div>

      {errorMessage && (
        <Alert variant="error" className="mt-5">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <div>
            <AlertTitle>Gagal Masuk</AlertTitle>
            <AlertDescription>{errorMessage}</AlertDescription>
          </div>
        </Alert>
      )}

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
              aria-label={showPassword ? "Sembunyikan kata sandi" : "Tampilkan kata sandi"}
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

      <div className="mt-6 border-t border-border pt-5">
        <p className="text-xs font-semibold text-ink-muted">
          Masuk Cepat (Akun Demo)
        </p>
        <div className="mt-3 grid grid-cols-2 gap-2">
          {DEMO_ROLE_ACCOUNTS.map((account, idx) => {
            const isLoadingThis = submitting && activeRole === account.role;
            return (
              <button
                key={account.role}
                type="button"
                onClick={() => handleDemoLogin(account)}
                disabled={submitting}
                className={`flex min-h-[44px] items-center justify-center rounded-lg border px-3 py-2 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-fg disabled:opacity-60 cursor-pointer ${
                  idx === 0
                    ? "col-span-2 border-accent-border bg-accent-soft text-accent-fg hover:opacity-90"
                    : "border-border bg-canvas text-ink hover:bg-subtle"
                }`}
              >
                {isLoadingThis ? (
                  <span className="inline-flex items-center gap-1.5">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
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
    </div>
  );
}
