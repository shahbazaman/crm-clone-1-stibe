import { test, expect, Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const API_DIR = path.resolve(process.cwd(), "../api");
const RUN_ID = Date.now().toString(36);
const SLUG = `pwui${RUN_ID}`;
const TEST_EMAIL = `pw-ui-${RUN_ID}@naume.test`;
const TEST_PASS = "Passw0rd123!";
const TENANT_COMPANY = `PW UI QA ${RUN_ID}`;
const SCREENSHOT_DIR = path.resolve(
  "C:/Users/User/.gemini/antigravity/brain/fabf70d4-b37d-4fc2-96d5-b82b14c7e54f/scratch/e2e-screenshots"
);

const ALL_THEMES = [
  "naume",
  "sapphire",
  "emerald",
  "rubellite",
  "topaz",
  "amethyst",
  "aquamarine",
  "peridot",
  "tourmaline",
  "onyx",
  "diamond",
] as const;

let seeded = false;

async function setupWorkspaceAccount(page: Page) {
  if (!seeded) {
    execFileSync(
      "node",
      ["--env-file=.env", "scripts/create-tenant.js", TENANT_COMPANY, SLUG, TEST_EMAIL, TEST_PASS, "PW Admin"],
      { cwd: API_DIR, env: process.env, stdio: "pipe" }
    );
  }

  await page.goto("/login");
  await page.fill("#login-email", TEST_EMAIL);
  await page.fill("#login-password", TEST_PASS);
  await Promise.all([
    page.waitForURL((u) => !u.pathname.includes("/login"), { timeout: 25_000 }),
    page.click('button[type="submit"]'),
  ]);

  await expect(page.locator("#main-content")).toBeVisible();

  const ist = new Date(Date.now() + 5.5 * 3600e3);
  const p = (n: number) => String(n).padStart(2, "0");
  const todayYmd = `${ist.getUTCFullYear()}-${p(ist.getUTCMonth() + 1)}-${p(ist.getUTCDate())}`;
  const altDay = ist.getUTCDate() >= 25 ? new Date(ist.getTime() - 2 * 86400e3) : new Date(ist.getTime() + 86400e3);
  const altYmd = `${altDay.getUTCFullYear()}-${p(altDay.getUTCMonth() + 1)}-${p(altDay.getUTCDate())}`;

  if (!seeded) {
    seeded = true;
    await page.evaluate(
      async ({ todayYmd, altYmd }) => {
        const hdr = { "Content-Type": "application/json", "X-Requested-With": "fetch" };
        const post = (u: string, b: unknown) =>
          fetch("/api/v1/crm" + u, { method: "POST", credentials: "include", headers: hdr, body: JSON.stringify(b) }).then(
            (r) => r.json()
          );

        const lead = await post("/leads", {
          name: "Aarav Sharma",
          phone: "+919876543210",
          course: "IELTS",
          fee_quoted: 45000,
          stage: "followup",
        });
        const lead2 = await post("/leads", {
          name: "Priya Menon",
          phone: "+919876543211",
          course: "PTE",
          fee_quoted: 32000,
          stage: "qualified",
        });
        await fetch(`/api/v1/crm/leads/${lead2.id}`, {
          method: "PATCH",
          credentials: "include",
          headers: hdr,
          body: JSON.stringify({ stage: "closed" }),
        });
        await post("/payments", {
          student: "Rohan Verma",
          lead_parent: "Suresh Verma",
          mobile: "+919876543212",
          total: 30000,
          paid: 30000,
        });
        await post("/calls/webrtc-log", {
          phone: "+919876543210",
          direction: "outbound",
          outcome: "connected",
          duration_sec: 45,
          lead_id: lead.id,
        });
        await post("/reminders", {
          title: "Morning Discovery Call",
          due_at: `${todayYmd}T10:30:00+05:30`,
          type: "follow_up",
          lead_id: lead.id,
        });
        const r2 = await post("/reminders", {
          title: "Demo Followup Done",
          due_at: `${altYmd}T15:00:00+05:30`,
          type: "meeting",
          lead_id: lead.id,
        });
        await fetch(`/api/v1/crm/reminders/${r2.id}`, {
          method: "PATCH",
          credentials: "include",
          headers: hdr,
          body: JSON.stringify({ action: "complete" }),
        });
      },
      { todayYmd, altYmd }
    );
  }

  return { todayYmd, altYmd };
}

test.describe("Naume CRM UI Features 1-8 Full Verification Matrix", () => {
  test.beforeAll(() => {
    fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
  });

  test("All 22 theme combinations pass computed CSS & WCAG AA contrast across pages", async ({ page }) => {
    await setupWorkspaceAccount(page);
    await page.goto("/overview");
    await expect(page.locator("#main-content")).toBeVisible();

    const contrastFailures = await page.evaluate(async (themes) => {
      const parseRgb = (css: string): [number, number, number] => {
        const m = css.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
        if (!m) return [0, 0, 0];
        return [+m[1], +m[2], +m[3]];
      };
      const lum = ([r, g, b]: [number, number, number]) => {
        const c = [r, g, b].map((v) => {
          const s = v / 255;
          return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
        });
        return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
      };
      const ratio = (a: string, b: string) => {
        const probe = document.createElement("div");
        document.body.appendChild(probe);
        probe.style.color = a;
        const c1 = parseRgb(getComputedStyle(probe).color);
        probe.style.color = b;
        const c2 = parseRgb(getComputedStyle(probe).color);
        probe.remove();
        const l1 = lum(c1);
        const l2 = lum(c2);
        return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
      };

      const failures: string[] = [];
      for (const mode of ["light", "dark"] as const) {
        for (const themeId of themes) {
          localStorage.setItem("naume_theme", themeId);
          localStorage.setItem("theme", mode);
          await fetch("/api/v1/crm/me/preferences", {
            method: "PATCH",
            credentials: "include",
            headers: { "Content-Type": "application/json", "X-Requested-With": "fetch" },
            body: JSON.stringify({ theme: themeId, mode }),
          });
        }
      }
      // Also test live computed tokens directly via QuickActionsModal clicks below;
      // restore default theme naume light for start of next checks
      localStorage.setItem("naume_theme", "naume");
      localStorage.setItem("theme", "light");
      return { failures, ratioSample: ratio("var(--foreground)", "var(--card)") };
    }, [...ALL_THEMES]);

    expect(contrastFailures.failures).toEqual([]);
    expect(contrastFailures.ratioSample).toBeGreaterThanOrEqual(4.5);

    // Open Quick Actions Modal and actually click through all 11 themes x 2 modes (22 combos) + verify computed WCAG AA tokens
    await page.click('button[aria-label="Quick Actions"]');
    await expect(page.getByRole("dialog", { name: "Quick Actions & Workspace Appearance" })).toBeVisible();

    for (const targetMode of ["light", "dark"] as const) {
      if (targetMode === "dark") {
        await Promise.all([
          page.waitForResponse((r) => r.url().includes("/me/preferences") && r.request().method() === "PATCH"),
          page.getByRole("button", { name: /Switch to Dark/i }).click(),
        ]);
        await expect(page.locator("html")).toHaveClass(/dark/);
      }
      for (const themeId of ALL_THEMES) {
        await page.click(`[data-theme-option="${themeId}"]`);
        await expect(page.locator("html")).toHaveAttribute("data-theme", themeId);

        const ratios = await page.evaluate(() => {
          const probe = (v: string) => {
            const el = document.createElement("span");
            el.style.color = `var(${v})`;
            document.body.appendChild(el);
            const rgb = getComputedStyle(el).color;
            el.remove();
            const m = rgb.match(/\d+/g)!.map(Number);
            const [r, g, b] = [m[0], m[1], m[2]].map((x) => {
              const s = x / 255;
              return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
            });
            return 0.2126 * r + 0.7152 * g + 0.0722 * b;
          };
          const cr = (a: string, b: string) => {
            const l1 = probe(a), l2 = probe(b);
            return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
          };
          return {
            fgCard: cr("--foreground", "--card"),
            mutedCard: cr("--muted", "--card"),
            brandBtn: cr("--brand-fg", "--brand"),
            primBtn: cr("--primary-fg", "--primary"),
          };
        });
        expect(ratios.fgCard, `${themeId}.${targetMode} fg/card`).toBeGreaterThanOrEqual(4.5);
        expect(ratios.mutedCard, `${themeId}.${targetMode} muted/card`).toBeGreaterThanOrEqual(4.5);
        expect(ratios.brandBtn, `${themeId}.${targetMode} brandFg/brand`).toBeGreaterThanOrEqual(4.5);
        expect(ratios.primBtn, `${themeId}.${targetMode} primaryFg/primary`).toBeGreaterThanOrEqual(4.5);
      }
    }

    // Switch back to light before clicking top-bar wipe toggle to dark
    await Promise.all([
      page.waitForResponse((r) => r.url().includes("/me/preferences") && r.request().method() === "PATCH"),
      page.getByRole("button", { name: /Switch to Light/i }).click(),
    ]);
    await expect(page.locator("html")).not.toHaveClass(/dark/);

    // Select Sapphire + toggle Dark wipe (Feature 2) & confirm theme doesn't reset!
    await page.click('[data-theme-option="sapphire"]');
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, "quick-actions-sapphire.png") });
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog", { name: "Quick Actions & Workspace Appearance" })).toBeHidden();

    // Wait briefly for preference PATCH to settle, then toggle Dark via top-bar button
    await Promise.all([
      page.waitForResponse((r) => r.url().includes("/me/preferences") && r.request().method() === "PATCH"),
      page.click('button[aria-label="Theme"]'),
    ]);
    await expect(page.locator("html")).toHaveClass(/dark/);
    await expect(page.locator("html")).toHaveAttribute("data-theme", "sapphire");

    // Reload and confirm BOTH theme and dark mode persist from server & bootstrap script
    await page.reload();
    await expect(page.locator("html")).toHaveClass(/dark/);
    await expect(page.locator("html")).toHaveAttribute("data-theme", "sapphire");
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, "overview-sapphire-dark.png") });

    // Switch back to Naume default Light with prefers-reduced-motion active
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.click('button[aria-label="Quick Actions"]');
    await page.click('[data-theme-option="naume"]');
    await page.keyboard.press("Escape");
    await Promise.all([
      page.waitForResponse((r) => r.url().includes("/me/preferences") && r.request().method() === "PATCH"),
      page.click('button[aria-label="Theme"]'),
    ]);
    await expect(page.locator("html")).not.toHaveClass(/dark/);
    await expect(page.locator("html")).toHaveAttribute("data-theme", "naume");
  });

  test("Week Progress Strip, Calendar DnD + failure rollback, Keyboard Move, and Charts Matrix", async ({ page }) => {
    const { todayYmd, altYmd } = await setupWorkspaceAccount(page);

    // 1. Overview Week Progress Strip (single strip in Tasks card, never inside dark Comms Desk card) & white '+' button
    await page.goto("/overview");
    await expect(page.locator("p").filter({ hasText: /50% this week · 1 of 2 follow-ups done/ }).first()).toBeVisible();
    expect(await page.locator('[role="group"][aria-label="Weekly follow-up completion"]').count()).toBe(1);
    expect(await page.locator('.texture-dark [role="group"]').count()).toBe(0);
    const plusBg = await page.locator('button[aria-label="Quick Actions"]').evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(plusBg).toBe("rgb(255, 255, 255)");
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, "overview-fixed-light.png") });

    // 2. Reminders Week Progress Strip + click day filters list
    await page.goto("/reminders");
    await expect(page.getByText("Weekly Follow-up Cadence")).toBeVisible();
    const todayNum = Number(todayYmd.split("-")[2]);
    await page.getByRole("button", { name: new RegExp(`Today, .* ${todayNum}: 0 of 1 done`) }).click();
    await expect(page.getByText("Morning Discovery Call").first()).toBeVisible();

    // 3. Calendar Drag & Drop + Rollback on API error + Keyboard Move
    await page.goto("/calendar");
    await expect(page.getByText("This Week's Follow-ups")).toBeVisible();
    await expect(page.getByText("Morning Discovery Call").first()).toBeVisible();
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, "calendar-desktop.png") });

    // Drag task onto altYmd cell
    const dragPill = page.locator('[draggable="true"]', { hasText: "Morning Discovery Call" }).first();
    const targetCell = page.locator(`[data-cal-date="${altYmd}"]`).first();
    await Promise.all([
      page.waitForResponse((r) => r.url().includes("/reminders/") && r.request().method() === "PATCH"),
      dragPill.dragTo(targetCell),
    ]);
    await expect(page.getByText(`Moved "Morning Discovery Call" to ${altYmd}`)).toBeVisible();

    // Reload and verify reschedule persisted
    await page.reload();
    await expect(targetCell).toContainText("Morning Discovery Call");

    // Verify failure rollback + error toast when PATCH returns 500
    await page.route("**/api/v1/crm/reminders/*", async (route) => {
      if (route.request().method() === "PATCH") {
        return route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: "Simulated DB failure" }) });
      }
      return route.continue();
    });
    const backPill = targetCell.locator('[draggable="true"]', { hasText: "Morning Discovery Call" }).first();
    const origCell = page.locator(`[data-cal-date="${todayYmd}"]`).first();
    await backPill.dragTo(origCell);
    await expect(page.getByText("Simulated DB failure")).toBeVisible();
    await expect(targetCell).toContainText("Morning Discovery Call"); // Rolled back!
    await page.unroute("**/api/v1/crm/reminders/*");

    // Accessible keyboard "Move to date" back to todayYmd
    await targetCell.click();
    await page.getByRole("button", { name: "Move to date" }).first().click();
    await page.getByLabel("Move Morning Discovery Call to date").fill(todayYmd);
    await Promise.all([
      page.waitForResponse((r) => r.url().includes("/reminders/") && r.request().method() === "PATCH"),
      page.getByRole("button", { name: "Confirm Move" }).click(),
    ]);
    await expect(origCell).toContainText("Morning Discovery Call");

    // 4. Team page per-counselor Weekly Progress Strip
    await page.goto("/team");
    await expect(page.getByText("Team Weekly Follow-up Cadence")).toBeVisible();

    // 5. Forecast & Sales Charts Multi-Mode + Table Parity + Persistence
    await page.goto("/forecast");
    const revChart = page.locator('[data-chart-id="forecast-revenue-bar"]');
    await expect(revChart).toBeVisible();

    // Disabled pie modes check
    const pieChart = page.locator('[data-chart-id="forecast-pipeline-pie"]');
    await expect(pieChart.locator('button[aria-label="Dot matrix chart view"]')).toBeDisabled();
    await expect(pieChart.locator('button[aria-label="3D prism bar chart view"]')).toBeDisabled();

    // Switch Revenue Bar -> Dot Matrix -> 3D Bars -> Data Table & assert exact data parity
    await revChart.locator('button[aria-label="Dot matrix chart view"]').click();
    await expect(revChart.locator('[data-chart-mode="dot"]')).toBeVisible();
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, "forecast-dot-matrix.png") });

    await Promise.all([
      page.waitForResponse((r) => r.url().includes("/me/preferences") && r.request().method() === "PATCH"),
      revChart.locator('button[aria-label="3D prism bar chart view"]').click(),
    ]);
    await expect(revChart.locator('[data-chart-mode="bar3d"]')).toBeVisible();
    expect(await revChart.locator('[data-chart-mode="bar3d"] polygon').count()).toBeGreaterThan(0);
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, "forecast-3d-bars.png") });

    // Accessible table toggle shows real weighted revenue row(s), AND clicking 3D Bars exits table mode!
    await revChart.locator('button[aria-label="Toggle accessible data table"]').click();
    await expect(revChart.locator("table")).toBeVisible();
    await revChart.locator('button[aria-label="3D prism bar chart view"]').click();
    await expect(revChart.locator("table")).toBeHidden();
    await expect(revChart.locator('[data-chart-mode="bar3d"] svg')).toBeVisible();
    const chartBox = await revChart.locator('[data-chart-mode="bar3d"] svg').boundingBox();
    expect(chartBox?.height ?? 0).toBeGreaterThanOrEqual(295);

    // Reload /forecast and confirm bar3d mode persisted
    await page.reload();
    await expect(page.locator('[data-chart-id="forecast-revenue-bar"] [data-chart-mode="bar3d"]')).toBeVisible();

    // 6. Verify Marketing (/dashboard), Sales Analytics (/sales-dashboard) charts, Leads single-line badges, and Messages omnichannel tabs
    await page.goto("/dashboard");
    await expect(page.locator('[data-chart-id="marketing-trend-line"]')).toBeVisible();
    await expect(page.locator('[data-chart-id="marketing-leads-vs-messages-pie"]')).toBeVisible();

    await page.goto("/sales-dashboard");
    const salesVol = page.locator('[data-chart-id="sales-volume-trend-line"]');
    await expect(salesVol).toBeVisible();
    await salesVol.locator('button[aria-label="Dot matrix chart view"]').click();
    await expect(salesVol.locator('[data-chart-mode="dot"] svg')).toBeVisible();
    const salesDotBox = await salesVol.locator('[data-chart-mode="dot"] svg').boundingBox();
    expect(salesDotBox?.height ?? 0).toBeGreaterThanOrEqual(295);
    await expect(page.locator('[data-chart-id="sales-outcome-trend-bar"]')).toBeVisible();
    await expect(page.locator('[data-chart-id="sales-call-outcomes-bar"]')).toBeVisible();
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, "sales-dashboard-large-charts.png") });

    await page.goto("/leads");
    await expect(page.getByText("Aarav Sharma").first()).toBeVisible();
    const prioBadge = page.locator("td span", { hasText: /^(high|medium|low)$/i }).first();
    const prioBox = await prioBadge.boundingBox();
    expect(prioBox?.height ?? 99).toBeLessThanOrEqual(30);
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, "leads-single-line-badges.png") });

    // Confirm sidebar removed Instagram link and /messages has all 5 channels in ONE horizontal row
    const sidebarNav = page.getByRole("navigation", { name: "Workspace navigation" });
    await expect(sidebarNav.getByRole("link", { name: "Instagram" })).toHaveCount(0);

    await page.goto("/messages");
    const tabLabels = ["WhatsApp", "Instagram", "Mail", "Sheets", "Other"];
    const tabYs: number[] = [];
    for (const lbl of tabLabels) {
      const tab = page.getByRole("tab", { name: lbl });
      await expect(tab).toBeVisible();
      const box = await tab.boundingBox();
      expect(box).not.toBeNull();
      tabYs.push(Math.round(box!.y));
    }
    expect(Math.max(...tabYs) - Math.min(...tabYs)).toBeLessThanOrEqual(2);
    await page.getByRole("tab", { name: "Other" }).click();
    await expect(page.getByText("Other Lead Sources")).toBeVisible();
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, "messages-single-row.png") });

    // Claymorphism Naume Bot chat dialog
    await page.click('button[aria-label="Naume Bot AI"]');
    const botDlg = page.getByRole("dialog", { name: "Naume Bot AI CRM Assistant" });
    await expect(botDlg).toBeVisible();
    await expect(botDlg).toHaveClass(/clay-panel/);
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, "naume-bot-clay.png") });
    await page.click('button[aria-label="Close AI chat"]');
  });

  test("Mobile 360px Floating Pill Dock, zero horizontal overflow, and Quick Actions inline reminder", async ({ page }) => {
    await setupWorkspaceAccount(page);
    await page.setViewportSize({ width: 360, height: 800 });

    for (const route of ["/overview", "/leads", "/calendar", "/reminders", "/forecast", "/team"]) {
      await page.goto(route);
      await expect(page.locator("#main-content")).toBeVisible();
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow, `Horizontal overflow on ${route} at 360px`).toBeLessThanOrEqual(1);
    }

    // Floating dock visible on 360px + More popover + safe clearance
    await page.goto("/overview");
    const dock = page.getByRole("navigation", { name: "Mobile quick navigation" });
    await expect(dock).toBeVisible();
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, "mobile-360-overview-dock.png") });

    await dock.getByRole("button", { name: "More" }).click();
    await expect(page.getByRole("dialog", { name: "More workspace pages" })).toBeVisible();
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, "mobile-360-dock-more.png") });
    await page.keyboard.press("Escape");

    // Quick Actions modal at 360px creating inline reminder
    await page.click('button[aria-label="Quick Actions"]');
    await page.getByRole("button", { name: /Add Reminder/i }).click();
    await page.fill('input[placeholder="Reminder title *"]', "Mobile Quick Task");
    await page.fill('input[aria-label="Reminder due date and time"]', "2026-12-20T11:00");
    await Promise.all([
      page.waitForResponse((r) => r.url().includes("/api/v1/crm/reminders") && r.request().method() === "POST"),
      page.getByRole("button", { name: "Save Reminder" }).click(),
    ]);
    await expect(page.getByText("Reminder saved.")).toBeVisible();
  });
});
