import { test, expect } from '@playwright/test';

const ROUTES = [
  { path: '/', label: 'Plan cycling routes for air, effort, and safety' },
  { path: '/planner?city=delhi&preset=true', label: 'City Corridor' },
  { path: '/compare', label: 'Side-by-Side Comparison Matrix' },
  { path: '/environment', label: 'Air quality, weather, and stations' },
  { path: '/insights', label: 'Riding stats and city infrastructure gaps' },
  { path: '/saved', label: 'Saved Journeys' },
  { path: '/methodology', label: 'Scientific Model' },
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

  test('planner weight slider adjusts cleanly in Tune tab', async ({ page }) => {
    await page.goto('/planner?city=delhi&preset=true', { waitUntil: 'domcontentloaded' });
    const tuneBtn = page.getByRole('button', { name: 'Tune' });
    await expect(tuneBtn).toBeVisible({ timeout: 15_000 });
    await tuneBtn.click();
    const cleanAirSlider = page.getByLabel('Clean Air weight');
    await expect(cleanAirSlider).toBeVisible({ timeout: 10_000 });
    await cleanAirSlider.fill('80');
    await expect(cleanAirSlider).toHaveValue('80');
  });
});
