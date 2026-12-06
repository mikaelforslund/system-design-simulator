// End-to-end smoke test (DESIGN §10): headline numbers, controls, payout with and without the
// waiting room, drawer, export/import, keyboard walk.
import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';

async function fresh(page: Page) {
  await page.goto('/');
  await page.evaluate(() => localStorage.clear());
  await page.goto('/');
  await expect(page.getByTestId('h-avg')).toBeVisible();
}

const simT = async (page: Page) => Number(await page.getByTestId('clock').getAttribute('data-t'));

async function skipTo(page: Page, text: string) {
  await page.getByRole('button', { name: 'Skip to…' }).click();
  await page.getByTestId('skip-input').fill(text);
  await page.getByTestId('skip-go').click();
}

test('headline shows Scenario A: 1,000 / 3,000 / 29.7 / 238 Mbps / 18.1 TB', async ({ page }) => {
  await fresh(page);
  await expect(page.getByTestId('h-avg')).toHaveText('1,000 req/s');
  await expect(page.getByTestId('h-peak')).toHaveText('3,000 req/s');
  await expect(page.getByTestId('h-writes')).toHaveText('29.7 req/s');
  await expect(page.getByTestId('h-egress')).toHaveText('238 Mbps');
  await expect(page.getByTestId('h-storage')).toHaveText('18.1 TB');
  await expect(page.getByText('planned (approx.)')).toBeVisible();
  await expect(page.getByTestId('h-throughput').locator('xpath=..')).toContainText('planned at peak'); // stopped: the static plan is shown
});

test('start, pause, step, stop', async ({ page }) => {
  await fresh(page);
  await page.getByTestId('play').click();
  await expect(page.getByTestId('play')).toHaveText('Pause');
  await expect.poll(() => simT(page), { timeout: 10_000 }).toBeGreaterThan(1);
  await page.getByTestId('play').click(); // pause
  await expect(page.getByTestId('play')).toHaveText('Resume');
  await page.waitForTimeout(300);
  const t0 = await simT(page);
  await page.waitForTimeout(600);
  expect(await simT(page)).toBe(t0);
  await page.getByTestId('step').click();
  await expect.poll(() => simT(page)).toBeCloseTo(t0 + 0.1, 5);
  await page.getByTestId('stop').click();
  await expect(page.getByTestId('play')).toHaveText('Start');
  await expect.poll(() => simT(page)).toBe(0);
  await expect(page.getByTestId('h-throughput').locator('xpath=..')).toContainText('planned at peak'); // stopped: the static plan is shown
});

test('payout: identity saturates without the waiting room; with it, success is 100%', async ({ page }) => {
  await fresh(page);
  await page.getByTestId('preset').click();
  await page.getByRole('option', { name: /Grant payout/ }).click();
  await skipTo(page, '09:02');
  await expect.poll(() => simT(page), { timeout: 15_000 }).toBeGreaterThan(700);
  const identity = page.locator('[data-card="identity"]').first();
  await expect(identity).toHaveAttribute('aria-label', /saturated/);
  await expect(page.getByTestId('bottleneck')).toContainText('Identity provider');
  // turn the waiting room on and replay from the start
  await page.getByTestId('stop').click();
  const wr = page.locator('[data-card="waitingRoom"]').first();
  await expect(wr).toHaveAttribute('aria-label', /off/);
  await wr.focus();
  await page.keyboard.press('t'); // T toggles the focused card
  await expect(wr).not.toHaveAttribute('aria-label', /: off/);
  await skipTo(page, '09:02');
  await expect.poll(() => simT(page), { timeout: 15_000 }).toBeGreaterThan(700);
  await expect(page.getByTestId('h-success')).toHaveText('100%');
  await expect(page.locator('[data-card="identity"]').first()).not.toHaveAttribute('aria-label', /saturated/);
});

test('open the drawer for a card', async ({ page }) => {
  await fresh(page);
  await page.locator('[data-card="app"]').first().click();
  const drawer = page.getByRole('complementary', { name: 'Details: App services' });
  await expect(drawer).toBeVisible();
  await expect(drawer.getByRole('heading', { name: 'App services' })).toBeVisible();
  await expect(drawer.getByText('Formula with values')).toBeVisible();
  await expect(drawer.getByText('Stateless business logic.')).toBeVisible();
});

test('export and import JSON: the headline is unchanged', async ({ page }) => {
  await fresh(page);
  const downloadP = page.waitForEvent('download');
  // below 1600 px the secondary actions live in the "⋯" menu
  if (await page.getByTestId('more').isVisible()) await page.getByTestId('more').click();
  await page.getByTestId('export').click();
  const download = await downloadP;
  const path = await download.path();
  const json = readFileSync(path, 'utf8');
  expect(JSON.parse(json).scenario.inputs.dau).toBe(10_000_000);
  // change the scenario, then import the export back
  const dau = page.getByLabel('Daily active users', { exact: true });
  await dau.fill('20,000,000');
  await dau.press('Enter');
  await expect(page.getByTestId('h-avg')).toHaveText('2,000 req/s');
  await page.getByTestId('import-file').setInputFiles({ name: 'scenario.json', mimeType: 'application/json', buffer: Buffer.from(json) });
  await expect(page.getByTestId('h-avg')).toHaveText('1,000 req/s');
  await expect(page.getByTestId('h-storage')).toHaveText('18.1 TB');
});

test('keyboard walk through the cards', async ({ page }) => {
  await fresh(page);
  await page.locator('[data-card="gateway"]').first().focus();
  await page.keyboard.press('ArrowDown');
  await expect(page.locator(':focus')).toHaveAttribute('data-card', 'app');
  await page.keyboard.press('ArrowRight');
  await expect(page.locator(':focus')).toHaveAttribute('data-card', 'queue');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('complementary', { name: 'Details: Queue' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('complementary', { name: 'Details: Queue' })).toHaveCount(0);
});
