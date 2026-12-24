import { test, expect } from '@playwright/test';

const ROUTES = [
  { path: '/', label: 'Find a better way to get there' },
  { path: '/planner?city=delhi&preset=true', label: 'Routes' },
  { path: '/compare', label: 'Pareto Route Explorer' },
  { path: '/environment', label: 'Air quality, weather, and stations' },
  { path: '/insights', label: 'Riding stats and city infrastructure gaps' },
  { path: '/saved', label: 'Saved Journeys' },
  { path: '/methodology', label: 'Scientific Model' },
  { path: '/diagnostics', label: 'Engine Diagnostics' },
];

test.describe('CityCyclist E2E Smoke Suite', () => {
  for (const r of ROUTES) {
    test(`loads ${r.path} with HTTP 200 and zero app errors`, async ({ page }) => {
      const appConsoleErrors: string[] = [];
      const pageErrors: string[] = [];

      page.on('pageerror', (err) => pageErrors.push(err.message));
      page.on('console', (msg) => {
        if (msg.type() !== 'error') return;
        const loc = msg.location().url || '';
        const text = msg.text();
        // Ignore transient third-party tile/API failures when running offline/CI
        const isThirdParty =
          loc.length > 0 &&
          !loc.startsWith(process.env.PLAYWRIGHT_BASE_URL || 'http://localhost:3001');
        if (!isThirdParty || /hydration|mismatch|uncaught/i.test(text)) {
          appConsoleErrors.push(text);
        }
      });

      const response = await page.goto(r.path, { waitUntil: 'domcontentloaded' });
      expect(response?.status()).toBe(200);
      await expect(page.getByText(r.label, { exact: false }).first()).toBeVisible({
        timeout: 15_000,
      });
      expect(pageErrors).toEqual([]);
      expect(appConsoleErrors).toEqual([]);
    });
  }

  test('desktop navigation dropdowns open Explore and More routes', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/', { waitUntil: 'domcontentloaded' });

    await page.getByRole('button', { name: /Explore/i }).click();
    await page.getByRole('link', { name: /Air & Weather/i }).click();
    await expect(page).toHaveURL(/\/environment/);

    await page.getByRole('button', { name: /More/i }).click();
    await page.getByRole('link', { name: /Engine Diagnostics/i }).click();
    await expect(page).toHaveURL(/\/diagnostics/);
  });

  test('planner weight slider adjusts cleanly in Preferences tab', async ({ page }) => {
    await page.goto('/planner?city=delhi&preset=true', { waitUntil: 'domcontentloaded' });
    const prefsBtn = page.getByRole('button', { name: 'Preferences' });
    await expect(prefsBtn).toBeVisible({ timeout: 15_000 });
    await prefsBtn.click();
    const cleanAirSlider = page.getByLabel('Clean Air weight');
    await expect(cleanAirSlider).toBeVisible({ timeout: 10_000 });
    await cleanAirSlider.fill('80');
    await expect(cleanAirSlider).toHaveValue('80');
  });

  test('compare expands technical matrix after Pareto Explorer loads', async ({ page }) => {
    await page.goto('/compare', { waitUntil: 'domcontentloaded' });
    const expandBtn = page.getByRole('button', { name: /Show full technical matrix/i });
    await expect(expandBtn).toBeVisible({ timeout: 15_000 });
    await expandBtn.click();
    await expect(page.getByText('Side-by-Side Comparison Matrix')).toBeVisible({
      timeout: 10_000,
    });
  });

  test('mobile 390x844 layout has zero horizontal overflow across key routes', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    for (const path of [
      '/',
      '/compare',
      '/environment',
      '/insights',
      '/saved',
      '/methodology',
      '/diagnostics',
    ]) {
      await page.goto(path, { waitUntil: 'domcontentloaded' });
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth,
      );
      expect(overflow, `Horizontal overflow detected on ${path}`).toBe(false);
    }
  });
});
