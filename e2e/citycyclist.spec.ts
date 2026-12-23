import { test, expect } from '@playwright/test';

const ROUTES = [
  { path: '/', label: 'Every ride deserves a better route' },
  { path: '/planner?city=delhi&preset=true', label: 'City Corridor' },
  { path: '/compare', label: 'Side-by-Side Comparison Matrix' },
  { path: '/environment', label: 'Urban Air Quality' },
  { path: '/insights', label: 'Personal Mobility' },
  { path: '/saved', label: 'Saved Journeys' },
  { path: '/methodology', label: 'Scientific Model' },
];

test.describe('CityCyclist E2E Smoke Suite', () => {
  for (const r of ROUTES) {
    test(`loads ${r.path} with HTTP 200 and zero console errors`, async ({ page }) => {
      const consoleErrors: string[] = [];
      page.on('console', (msg) => {
        if (msg.type() === 'error') consoleErrors.push(msg.text());
      });

      const response = await page.goto(r.path, { waitUntil: 'domcontentloaded' });
      expect(response?.status()).toBe(200);
      await expect(page.getByText(r.label, { exact: false }).first()).toBeVisible();
      expect(consoleErrors).toEqual([]);
    });
  }

  test('planner weight slider adjusts cleanly in Tune tab', async ({ page }) => {
    await page.goto('/planner?city=delhi&preset=true', { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: 'Tune' }).click();
    const cleanAirSlider = page.getByLabel('Clean Air weight');
    await expect(cleanAirSlider).toBeVisible();
    await cleanAirSlider.fill('80');
    await expect(cleanAirSlider).toHaveValue('80');
  });
});
