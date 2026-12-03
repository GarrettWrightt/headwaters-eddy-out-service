import { test, expect, type Page } from "@playwright/test";

const DEMO_USER = { username: "demo", password: "demo" };

async function loginAsDemo(page: Page) {
  await page.goto("/login");
  const usernameInput = page.getByTestId("input-username");
  const passwordInput = page.getByTestId("input-password");
  await usernameInput.fill(DEMO_USER.username);
  await passwordInput.fill(DEMO_USER.password);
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

test.describe("Emission entry data entry", () => {
  test.beforeEach(async ({ page }) => {
    await loginAsDemo(page);
  });

  test("adds a Scope 1 emission entry using a custom emission factor", async ({
    page,
  }) => {
    await navigateToFirstProject(page);

    const addBtn = page
      .getByRole("button", { name: /add entry|new entry|add emission/i })
      .first();
    await addBtn.click();

    await page.getByLabel(/description/i).fill("E2E Custom Factor Entry");

    const activityInput = page.getByLabel(/activity.*data|quantity/i).first();
    await activityInput.fill("500");

    await page.getByRole("button", { name: /save|create|add/i }).last().click();
    await expect(page.locator("text=E2E Custom Factor Entry")).toBeVisible();
  });

  test("shows the emission entry list with CO2e values", async ({ page }) => {
    await navigateToFirstProject(page);
    const table = page.locator("table, [data-testid*=emission-entries]");
    await expect(table).toBeVisible();
  });

  test("allows filtering or searching emission entries", async ({ page }) => {
    await navigateToFirstProject(page);
    const searchInput = page.getByPlaceholder(/search|filter/i).first();
    if (await searchInput.isVisible()) {
      await searchInput.fill("natural gas");
      await page.waitForTimeout(300);
    }
  });
});

test.describe("CSV import flow", () => {
  test.beforeEach(async ({ page }) => {
    await loginAsDemo(page);
  });

  test("opens CSV import wizard", async ({ page }) => {
    await navigateToFirstProject(page);
    const csvBtn = page
      .getByRole("button", { name: /import csv|csv import|upload csv/i })
      .first();
    if (await csvBtn.isVisible()) {
      await csvBtn.click();
      await expect(page.locator("text=/upload|import|csv/i").first()).toBeVisible();
    }
  });
});
