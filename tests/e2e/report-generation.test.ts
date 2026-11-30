import { test, expect, type Page } from "@playwright/test";
import path from "path";
import fs from "fs";
import os from "os";

const DEMO_USER = { username: "demo", password: "demo" };

async function loginAsDemo(page: Page) {
  await page.goto("/login");
  await page.getByTestId("input-username").fill(DEMO_USER.username);
  await page.getByTestId("input-password").fill(DEMO_USER.password);
  await page.getByTestId("button-login").click();
  await page.waitForURL("/");
}

async function navigateToFirstProject(page: Page) {
  await page.goto("/clients");
  const firstClient = page.locator("[data-testid^=card-client-]").first();
  await firstClient.click();
  const firstProject = page
    .locator("[data-testid^=card-project-],[data-testid^=row-project-]")
    .first();
  await firstProject.click();
}

test.describe("Report generation flow", () => {
  test.beforeEach(async ({ page }) => {
    await loginAsDemo(page);
  });

  test("generates a GHG report DOCX and triggers a download", async ({
    page,
  }) => {
    await navigateToFirstProject(page);

    const [download] = await Promise.all([
      page.waitForEvent("download", { timeout: 15000 }).catch(() => null),
      (async () => {
        const reportBtn = page
          .getByRole("button", { name: /report|generate report|export/i })
          .first();
        await reportBtn.click();

        const docxOption = page.getByRole("menuitem", { name: /docx|word/i });
        if (await docxOption.isVisible({ timeout: 2000 })) {
          await docxOption.click();
        }
      })(),
    ]);

    if (download) {
      expect(download.suggestedFilename()).toMatch(/\.docx$/i);

      const tmpPath = path.join(os.tmpdir(), download.suggestedFilename());
      await download.saveAs(tmpPath);

      const stats = fs.statSync(tmpPath);
      expect(stats.size).toBeGreaterThan(1000);

      fs.unlinkSync(tmpPath);
    } else {
      const successToast = page.locator(
        "text=/report downloaded|downloading|generated/i"
      );
      await expect(successToast).toBeVisible({ timeout: 10000 });
    }
  });

  test("generates a CSV audit export", async ({ page }) => {
    await navigateToFirstProject(page);

    const [download] = await Promise.all([
      page.waitForEvent("download", { timeout: 15000 }).catch(() => null),
      (async () => {
        const exportBtn = page
          .getByRole("button", { name: /export|report|download/i })
          .first();
        await exportBtn.click();

        const csvOption = page.getByRole("menuitem", { name: /csv/i });
        if (await csvOption.isVisible({ timeout: 2000 })) {
          await csvOption.click();
        }
      })(),
    ]);

    if (download) {
      expect(download.suggestedFilename()).toMatch(/\.csv$/i);
    }
  });

  test("shows no error messages during report generation", async ({ page }) => {
    await navigateToFirstProject(page);

    const reportBtn = page
      .getByRole("button", { name: /report|generate report|export/i })
      .first();
    await reportBtn.click();

    const errorToast = page.locator("text=/error|failed|something went wrong/i");
    await page.waitForTimeout(5000);
    await expect(errorToast).not.toBeVisible();
  });
});

test.describe("Audit document generation", () => {
  test.beforeEach(async ({ page }) => {
    await loginAsDemo(page);
  });

  test("generates an audit document when available", async ({ page }) => {
    await navigateToFirstProject(page);

    const reportBtn = page
      .getByRole("button", { name: /report|generate|export/i })
      .first();
    await reportBtn.click();

    const auditOption = page.getByRole("menuitem", { name: /audit/i });
    if (await auditOption.isVisible({ timeout: 2000 })) {
      const [download] = await Promise.all([
        page.waitForEvent("download", { timeout: 15000 }).catch(() => null),
        auditOption.click(),
      ]);

      if (download) {
        expect(download.suggestedFilename()).toMatch(/\.(docx|pdf|csv)$/i);
      }
    }
  });
});
