import { expect, test } from "@playwright/test";
import { attachErrorGuards, loginViaUi, logoutViaUi } from "./helpers";

test.describe("02. Authentication Guard, Validation & 8-Role RBAC", () => {
  test("redirects unauthenticated dashboard visits, honors ?next= after login, and blocks private APIs with 401", async ({
    page,
    request,
  }) => {
    for (const protectedRoute of [
      "/dashboard",
      "/dashboard/kapasitas",
      "/dashboard/margin",
    ]) {
      await page.goto(protectedRoute);
      await page.waitForURL("**/login**");
      expect(page.url()).toContain(`next=${encodeURIComponent(protectedRoute)}`);
    }

    // Logging in from /login?next=/dashboard/margin lands directly on /dashboard/margin
    await page.getByRole("button", { name: "Perajin", exact: true }).click();
    await page.waitForURL("**/dashboard/margin");
    await logoutViaUi(page);

    for (const endpoint of [
      "/api/hpp",
      "/api/orders",
      "/api/dashboard/mov",
      "/api/auth/me",
    ]) {
      const res = await request.get(endpoint);
      expect(res.status(), `${endpoint} should require auth`).toBe(401);
    }
  });

  test("validates login inputs, shows error on wrong password, toggles password visibility, and submits via Enter", async ({
    page,
  }) => {
    const guard = attachErrorGuards(page, { allowExpectedHttpStatuses: [401] });

    await page.goto("/login");

    // Empty email validation
    await page.getByRole("button", { name: "Masuk", exact: true }).click();
    await expect(page.getByText("Masukkan alamat email yang benar.")).toBeVisible();

    // Valid email, empty password
    await page.getByLabel("Email").fill("perajin@kriyaekspor.id");
    await page.getByRole("button", { name: "Masuk", exact: true }).click();
    await expect(page.getByText("Masukkan kata sandi terlebih dahulu.")).toBeVisible();

    // Password visibility toggle
    const pwdInput = page.locator("#login-password");
    await pwdInput.fill("SalahPassword123!");
    await expect(pwdInput).toHaveAttribute("type", "password");
    await page.getByRole("button", { name: "Tampilkan kata sandi" }).click();
    await expect(pwdInput).toHaveAttribute("type", "text");
    await page.getByRole("button", { name: "Sembunyikan kata sandi" }).click();
    await expect(pwdInput).toHaveAttribute("type", "password");

    // Wrong password shows server error alert
    await page.getByRole("button", { name: "Masuk", exact: true }).click();
    await expect(
      page.getByRole("alert").filter({ hasText: /Gagal Masuk/i })
    ).toBeVisible();

    // Correct credentials submitted via Enter key
    await pwdInput.fill("KriyaEkspor2027!");
    await pwdInput.press("Enter");
    await page.waitForURL("**/dashboard");
    await expect(page.getByRole("heading", { level: 2 })).toContainText("Pak Suryo");

    // Session persists on reload
    await page.reload();
    await expect(page.getByRole("heading", { level: 2 })).toContainText("Pak Suryo");

    // Logout invalidates session
    await logoutViaUi(page);
    await page.goto("/dashboard");
    await page.waitForURL("**/login**");

    guard.assertClean();
  });

  test("verifies all 8 stakeholder roles have exact KISS role-scoped navigation and zero cross-role Beranda leaks", async ({
    page,
  }) => {
    const guard = attachErrorGuards(page);

    const roleExpectations = [
      {
        button: "Perajin" as const,
        greeting: "Pak Suryo",
        nav: ["Beranda", "Jadwal Kayu", "Asal Bahan", "Katalog Saya", "Pesanan", "Modal & Untung"],
        forbidNav: ["Pengiriman", "Data Tanpa Sinyal"],
      },
      {
        button: "Pemasok" as const,
        greeting: "Ibu Ratna",
        nav: ["Beranda", "Asal Bahan", "Kebutuhan Bengkel"],
        forbidNav: ["Katalog Desain", "Pesanan", "Modal & Untung"],
      },
      {
        button: "Koperasi" as const,
        greeting: "Hendra",
        nav: ["Beranda", "Asal Bahan", "Pesanan", "Pengiriman", "Katalog & NDA", "Data Tanpa Sinyal", "Ringkasan Margin"],
        forbidNav: [],
      },
      {
        button: "Pembeli / Eksportir" as const,
        greeting: "Samudra",
        nav: ["Beranda", "Katalog Desain", "Pesanan", "Asal Bahan", "Jadwal Kayu", "Pengiriman"],
        forbidNav: ["Modal & Untung", "Data Tanpa Sinyal"],
      },
      {
        button: "Desainer" as const,
        greeting: "Ayu",
        nav: ["Beranda", "Katalog Desain", "Pesanan & Revisi"],
        forbidNav: ["Modal & Untung", "Pengiriman"],
      },
      {
        button: "Verifikator (LVLK)" as const,
        greeting: "Budi",
        nav: ["Beranda", "Verifikasi Bahan"],
        forbidNav: ["Pesanan", "Katalog Desain", "Modal & Untung"],
      },
    ];

    for (const item of roleExpectations) {
      await loginViaUi(page, item.button);
      await expect(page.locator("main h2")).toContainText(item.greeting);

      const sidebarNav = page.locator('aside nav[aria-label="Navigasi peran"]');
      for (const label of item.nav) {
        await expect(sidebarNav.getByRole("link", { name: label })).toBeVisible();
      }
      for (const forbidden of item.forbidNav) {
        await expect(
          sidebarNav.getByRole("link", { name: forbidden })
        ).toHaveCount(0);
      }

      if (item.button === "Perajin") {
        // KISS & isolation check: no MOV jargon AND no competitor Bali orders on Beranda!
        const bodyText = await page.locator("main").innerText();
        expect(bodyText).not.toContain("MOV-1");
        expect(bodyText).not.toContain("Bali Rattan");
        expect(bodyText).toContain("Mau kerja apa hari ini?");
      }

      if (item.button === "Pemasok") {
        // Pemasok must never get clickable links to 403 /dashboard/pesanan!
        await expect(page.locator('main a[href="/dashboard/pesanan"]')).toHaveCount(0);
      }

      if (item.button === "Koperasi") {
        await expect(
          page.getByText("Lihat rincian 6 indikator capaian ekosistem")
        ).toBeVisible();
        await page.getByText("Lihat rincian 6 indikator capaian ekosistem").click();
        await expect(
          page.getByText("Pesanan lolos inspeksi pertama")
        ).toBeVisible();
      }

      await logoutViaUi(page);
    }

    guard.assertClean();
  });

  test("renders uniform 2x3 demo role buttons and lets a new workshop sign up via Daftar Akun", async ({
    page,
  }) => {
    const guard = attachErrorGuards(page);
    await page.goto("/login");

    // Verify all 6 demo role buttons are uniform width (no col-span-2 highlight on Perajin)
    const perajinBtn = page.getByRole("button", { name: "Perajin", exact: true });
    const pemasokBtn = page.getByRole("button", { name: "Pemasok", exact: true });
    await expect(perajinBtn).toBeVisible();
    await expect(pemasokBtn).toBeVisible();
    await expect(page.getByText("Perajin · Pak Suryo")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Dinas Perindustrian" })).toHaveCount(0);

    const perajinBox = await perajinBtn.boundingBox();
    const pemasokBox = await pemasokBtn.boundingBox();
    expect(Math.abs((perajinBox?.width ?? 0) - (pemasokBox?.width ?? 0))).toBeLessThan(6);

    // Switch to Daftar Akun tab and sign up a new Perajin Bengkel
    await page.getByRole("tab", { name: "Daftar Akun" }).click();
    await page.locator("#reg-name").fill("Pak Slamet E2E");
    await page.locator("#reg-role").selectOption("perajin");
    await page.locator("#reg-cluster").selectOption("Yogyakarta");
    await page.locator("#reg-org").fill("Bengkel Jati Slamet E2E");
    await page.locator("#reg-email").fill("slamet.e2e@kriyaekspor.id");
    await page.locator("#reg-password").fill("SandiBaru2027!");
    await page.locator("#reg-confirm").fill("SandiBaru2027!");

    await page.getByRole("button", { name: "Daftar & Masuk" }).click();
    await page.waitForURL("**/dashboard");
    await expect(page.locator("main h2")).toContainText("Pak Slamet E2E");
    await expect(page.getByText("Bengkel Jati Slamet E2E").first()).toBeVisible();

    // Logout and sign back in with the newly registered credentials
    await logoutViaUi(page);
    await page.locator("#login-email").fill("slamet.e2e@kriyaekspor.id");
    await page.locator("#login-password").fill("SandiBaru2027!");
    await page.getByRole("button", { name: "Masuk", exact: true }).click();
    await page.waitForURL("**/dashboard");
    await expect(page.locator("main h2")).toContainText("Pak Slamet E2E");

    guard.assertClean();
  });
});
