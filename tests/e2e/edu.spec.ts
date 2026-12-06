// End-to-end: resilience made visible (acceptance criterion 8), challenge mode, a guided challenge,
// interview mode, and the docked layout (drawer flush right, insights flush bottom).
import { expect, test, type Page } from '@playwright/test';

async function fresh(page: Page) {
  await page.goto('/');
  await page.evaluate(() => localStorage.clear());
  await page.goto('/');
  await expect(page.getByTestId('h-avg')).toBeVisible();
}

const simT = async (page: Page) => Number(await page.getByTestId('clock').getAttribute('data-t'));

async function pick(page: Page, key: string) {
  await page.getByTestId('preset').click();
  await page.locator(`[role=option][data-value="${key}"]`).click();
}

async function skip(page: Page, text: string, atLeast: number) {
  await page.getByRole('button', { name: 'Skip to…' }).click();
  await page.getByTestId('skip-input').fill(text);
  await page.getByTestId('skip-go').click();
  await expect.poll(() => simT(page), { timeout: 20_000 }).toBeGreaterThan(atLeast);
  await page.getByTestId('play').click(); // pause so the numbers hold still
}

async function openTab(page: Page, tab: string) {
  const open = await page.getByTestId('insights-toggle').getAttribute('aria-expanded');
  if (open !== 'true') await page.getByTestId('insights-toggle').click();
  await page.getByTestId(`tab-${tab}`).click();
}

test.describe('acceptance criterion 8: resilience acts visibly', () => {
  test('rate limit on gives 429s at the gateway; off gives 503s', async ({ page }) => {
    await fresh(page);
    await pick(page, 'demo:rateLimitOn');
    await expect(page.getByTestId('demo-card')).toContainText('Rate limit on');
    await skip(page, '+3m', 150);
    await expect(page.locator('[data-card="rejected"]')).toContainText('429');
    await expect(page.locator('[data-card="gateway"]')).toContainText('rate-limit bucket');
    await page.getByTestId('stop').click();
    await pick(page, 'demo:rateLimitOff');
    await skip(page, '+3m', 150);
    await expect(page.locator('[data-card="rejected"]')).toContainText('503');
    await expect(page.locator('[data-card="rejected"]')).not.toContainText('429');
  });

  test('retry storm warns; backoff removes the storm', async ({ page }) => {
    await fresh(page);
    await pick(page, 'demo:retryStorm');
    await skip(page, '+2m', 100);
    await openTab(page, 'bottleneck');
    await expect(page.getByTestId('storm').first()).toBeVisible();
    await page.getByTestId('stop').click();
    await pick(page, 'demo:retryBackoff');
    await skip(page, '+2m', 100);
    await openTab(page, 'bottleneck');
    await expect(page.getByTestId('storm')).toHaveCount(0);
  });

  test('breaker transitions appear in the event log', async ({ page }) => {
    await fresh(page);
    await pick(page, 'demo:breaker');
    await skip(page, '+2m', 100);
    await openTab(page, 'events');
    await expect(page.getByTestId('event-log')).toContainText('Breaker');
  });

  test('the autoscaler flaps without dampening', async ({ page }) => {
    await fresh(page);
    await pick(page, 'demo:flapping');
    await skip(page, '+30m', 1700);
    await expect(page.locator('[data-card="app"]')).toContainText('flapping');
  });

  test('clicking an edge opens its resilience editor', async ({ page }) => {
    await fresh(page);
    await pick(page, 'demo:breaker');
    // a real mouse click on a point of the edge that is not covered by a card or label
    const pt = await page.evaluate(() => {
      const path = document.querySelector<SVGPathElement>('[data-edge="app-profileApi"]')!;
      const svg = path.ownerSVGElement!;
      const len = path.getTotalLength();
      for (let k = 1; k < 40; k++) {
        const p = path.getPointAtLength((len * k) / 40);
        const sp = new DOMPoint(p.x, p.y).matrixTransform(svg.getScreenCTM()!);
        if (document.elementFromPoint(sp.x, sp.y) === path) return { x: sp.x, y: sp.y };
      }
      return null;
    });
    expect(pt).not.toBeNull();
    await page.mouse.click(pt!.x, pt!.y);
    await expect(page.locator('[data-edge-res="app-profileApi"]')).toHaveAttribute('open', '');
  });
});

test('challenge mode hides derived numbers and marks estimates', async ({ page }) => {
  await fresh(page);
  await page.getByTestId('challenge').click();
  await expect(page.getByTestId('h-avg')).toHaveText('?');
  await page.getByTestId('est-avgRps').fill('1000');
  await page.getByTestId('est-peakRps').fill('3600');
  await page.getByTestId('est-egress').fill('lots');
  await page.getByTestId('check-estimates').click();
  const res = page.getByTestId('estimate-results');
  await expect(res.locator('tr', { hasText: 'Average req/s' })).toContainText('✓');
  await expect(res.locator('tr', { hasText: 'Peak req/s' })).toContainText('~');
  await expect(res.locator('tr', { hasText: 'Peak req/s' })).toContainText('+20.0%');
  await expect(res.locator('tr', { hasText: 'Egress' })).toContainText('✗');
  await expect(res).toContainText('='); // the substituted formula
});

test('challenge mode shows no Scenario A numbers while stopped', async ({ page }) => {
  await fresh(page);
  await page.getByTestId('challenge').click();
  await expect(page.getByTestId('h-avg')).toHaveText('?');
  const text = await page.locator('body').innerText();
  const svgText = await page.locator('svg.canvas').textContent();
  for (const leak of ['1,000 req/s', '3,000 req/s', '3.0K', '29.7', '2,970', '2.97K', '238 Mbps', '240 Mbps', '18.1 TB', '54.2 TB', '66.7%', '150%', '1.0K']) {
    expect(text, leak).not.toContain(leak);
    expect(svgText ?? '', leak).not.toContain(leak);
  }
});

test('guided challenge: payout fails without the waiting room', async ({ page }) => {
  await fresh(page);
  await openTab(page, 'guided');
  await page.getByTestId('guided-pick').click();
  await page.locator('[role=option][data-value="payout-1"]').click();
  await page.getByTestId('guided-load').click();
  await page.getByTestId('guided-run').click();
  await expect(page.getByTestId('guided-verdict')).toContainText('Not yet', { timeout: 30_000 });
  await expect(page.getByTestId('guided-results')).toContainText('✗ Zero dropped requests');
});

test('interview mode starts a 45:00 timer', async ({ page }) => {
  await fresh(page);
  await page.getByTestId('interview').click();
  const clock = page.getByTestId('interview-clock').first();
  await expect(clock).toContainText('Requirements');
  await expect(clock).toContainText(/4[45]:\d\d/);
});

test('turning a card on only asks why when opted in (or in challenge/interview mode)', async ({ page }) => {
  await fresh(page);
  // Default: no prompt, the toggle is just logged.
  const replicas = page.locator('[data-card="replicas"]').first();
  await replicas.focus();
  await page.keyboard.press('t');
  await expect(page.getByTestId('because')).toHaveCount(0);
  await openTab(page, 'log');
  await expect(page.getByTestId('session-log')).toContainText('turned on Read replicas');
  // Opt in from the Log tab: now turning a card on asks why.
  await page.getByTestId('ask-because').check();
  const cache = page.locator('[data-card="cache"]').first();
  await cache.focus();
  await page.keyboard.press('t');
  await expect(page.getByTestId('because').locator('input')).toBeFocused();
  await page.keyboard.type('reads dominate'); // typed, so a stray "t" from the shortcut would show
  await expect(page.getByTestId('because').locator('input')).toHaveValue('reads dominate');
  await page.getByTestId('because').getByRole('button', { name: 'Log it' }).click();
  await openTab(page, 'log');
  await expect(page.getByTestId('session-log')).toContainText('because reads dominate');
});

for (const [w, h] of [
  [1440, 900],
  [2560, 1440],
] as const) {
  test(`docked layout at ${w}×${h}: drawer flush right, insights flush bottom`, async ({ page }) => {
    await page.setViewportSize({ width: w, height: h });
    await fresh(page);
    const geom = () =>
      page.evaluate(() => {
        const ins = document.querySelector('.insights')!.getBoundingClientRect();
        const d = document.querySelector('.drawer');
        const dr = d && getComputedStyle(d).display !== 'none' ? d.getBoundingClientRect() : null;
        const canvas = document.querySelector('.centre')!.getBoundingClientRect();
        return { iw: innerWidth, ih: innerHeight, insBottom: ins.bottom, insLeft: ins.left, insRight: ins.right, drawerRight: dr?.right ?? null, canvasRight: canvas.right };
      });
    let g = await geom();
    expect(g.insBottom).toBe(g.ih);
    expect(g.insLeft).toBe(0);
    expect(g.insRight).toBe(g.iw);
    // At start the Clients card is selected, so the drawer is open and flush right.
    expect(g.drawerRight).toBe(g.iw);
    await expect(page.locator('.drawer')).toContainText('Clients');
    await page.keyboard.press('Escape'); // close the drawer
    g = await geom();
    expect(g.drawerRight).toBeNull();
    expect(g.canvasRight).toBe(g.iw); // drawer closed: the canvas reaches the right edge
    await page.locator('[data-card="app"]').first().click();
    await page.getByTestId('insights-toggle').click(); // expanded
    g = await geom();
    expect(g.drawerRight).toBe(g.iw);
    expect(g.insBottom).toBe(g.ih);
  });
}

test('writes via the queue at 50%: app → primary and app → queue both active', async ({ page }) => {
  await fresh(page);
  await page.locator('[data-card="queue"] .card-toggle').click();
  await page.keyboard.press('Escape'); // dismiss the "because" prompt
  await page.locator('[data-card="workers"] .card-toggle').click();
  await page.keyboard.press('Escape');
  await page.locator('[data-card="app"]').click();
  const field = page.getByTestId('writes-via-queue').locator('input[type=text], input:not([type])').first();
  await field.fill('50%');
  await field.press('Enter');
  await expect(page.getByTestId('writes-via-queue').locator('input[type=range]')).toHaveValue('50');
  await expect(page.locator('[data-flow="app-primary"]')).toHaveAttribute('data-active', 'true');
  await expect(page.locator('[data-flow="app-queue"]')).toHaveAttribute('data-active', 'true');
  // the queue drawer shows the same, linked value
  await page.locator('[data-card="queue"]').click();
  await expect(page.getByTestId('writes-via-queue').locator('input[type=range]')).toHaveValue('50');
});

test('edge labels disappear when a card is switched off and return when it is on', async ({ page }) => {
  await fresh(page);
  const toggle = page.locator('[data-card="cache"] .card-toggle');
  await toggle.click();
  await page.keyboard.press('Escape'); // dismiss the "because" prompt
  await expect(page.locator('[data-edge-label="app-cache"]')).toHaveCount(1);
  await toggle.click();
  await expect(page.locator('[data-edge-label="app-cache"]')).toHaveCount(0);
  // the pass-through route is drawn unlabelled; cache misses (app → replicas) never touch a cache edge
  await expect(page.locator('[data-edge-label^="cache-"]')).toHaveCount(0);
  await expect(page.locator('[data-edge="app-cache"]')).toHaveCount(0); // no hit area either
  await toggle.click();
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-edge-label="app-cache"]')).toHaveCount(1);
});

test('card hover tooltip wraps its text inside the panel and stays on screen', async ({ page }) => {
  await fresh(page);
  for (const id of ['analytics', 'partnerGateway', 'rtEdge', 'app', 'rejected']) {
    if (id !== 'app' && id !== 'rejected') {
      await page.locator(`[data-card="${id}"] .card-toggle`).click();
      await page.keyboard.press('Escape');
      await page.mouse.move(0, 0);
    }
    const tip = page.getByTestId('card-tip');
    // re-hover until the tooltip shows (a re-render under load can swallow the first mouseenter)
    await expect(async () => {
      await page.mouse.move(0, 0);
      await page.locator(`[data-card="${id}"]`).hover();
      await expect(tip).toBeVisible({ timeout: 1000 });
    }).toPass({ timeout: 10_000 });
    const m = await tip.evaluate((el) => {
      const r = el.getBoundingClientRect();
      const c = el.parentElement!.getBoundingClientRect();
      let inner = 0;
      el.querySelectorAll('*').forEach((k) => (inner = Math.max(inner, (k as HTMLElement).scrollWidth - (k as HTMLElement).clientWidth)));
      return { sw: el.scrollWidth, cw: el.clientWidth, inner, inside: r.left >= c.left - 1 && r.right <= c.right + 1 && r.top >= c.top - 1 && r.bottom <= c.bottom + 1 };
    });
    expect(m.sw, id).toBeLessThanOrEqual(m.cw);
    expect(m.inside, `${id} on screen`).toBe(true);
    await page.mouse.move(0, 0);
  }
});

test('an off endpoint keeps a greyed, unlabelled link to Rejected', async ({ page }) => {
  await fresh(page);
  const primaryLink = page.locator('[data-reject="primaryDb"]');
  await page.locator('[data-card="primaryDb"]').first().focus();
  await page.keyboard.press('t'); // switch the primary DB off: its writes become unserved
  await expect(primaryLink).toHaveAttribute('data-off', 'true');
  await expect(primaryLink).toHaveAttribute('stroke', '#BDBDBD');
  await expect(primaryLink.locator('title')).toHaveCount(0);
});

test('headline "i" popovers open on hover and click, fully on screen', async ({ page }) => {
  await fresh(page);
  const infos = page.locator('.headline .info-btn');
  const n = await infos.count();
  expect(n).toBeGreaterThan(3);
  for (let k = 0; k < n; k++) {
    await infos.nth(k).hover();
    const pop = page.locator('.headline .info-pop');
    await expect(pop).toBeVisible();
    const r = await pop.evaluate((el) => {
      const b = el.getBoundingClientRect();
      return { l: b.left, t: b.top, r: b.right, b: b.bottom, iw: innerWidth, ih: innerHeight };
    });
    expect(r.l).toBeGreaterThanOrEqual(0);
    expect(r.t).toBeGreaterThanOrEqual(0);
    expect(r.r).toBeLessThanOrEqual(r.iw);
    expect(r.b).toBeLessThanOrEqual(r.ih);
    await page.mouse.move(5, 500); // hover away closes it
    await expect(pop).toHaveCount(0);
  }
  await infos.first().click(); // a click pins it open
  await page.mouse.move(5, 500);
  await expect(page.locator('.headline .info-pop')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.headline .info-pop')).toHaveCount(0);
});

test('cards with more than one node are drawn as a stack with a ×N count', async ({ page }) => {
  await fresh(page);
  await pick(page, 'url'); // URL shortener: app services ×34, gateway ×2, primary ×1
  const app = page.locator('[data-card="app"]').first();
  await expect(app.locator('.card-stack')).toHaveCount(2);
  await expect(app.locator('.card-nodes')).toHaveText(/×34/);
  const gw = page.locator('[data-card="gateway"]').first();
  await expect(gw.locator('.card-stack')).toHaveCount(1);
  await expect(gw.locator('.card-nodes')).toHaveText(/×2/);
  const primary = page.locator('[data-card="primaryDb"]').first();
  await expect(primary.locator('.card-stack')).toHaveCount(0);
  await expect(primary.locator('.card-nodes')).toHaveCount(0);
});

async function setField(page: Page, label: string, value: string) {
  const id = await page.locator('.drawer label', { hasText: label }).first().getAttribute('for');
  const input = page.locator(`[id="${id}"]`);
  await input.fill(value);
  await input.press('Enter');
}

async function turnOn(page: Page, id: string) {
  const label = (await page.locator(`[data-card="${id}"]`).getAttribute('aria-label')) ?? '';
  if (label.includes(': off')) {
    await page.locator(`[data-card="${id}"] .card-toggle`).click();
    await page.keyboard.press('Escape');
  }
}

test('index updates feed analytics, search over app → analytics and workers → analytics', async ({ page }) => {
  await fresh(page);
  await turnOn(page, 'analytics');
  await page.locator('[data-card="app"]').click();
  await setField(page, 'Index updates per write (%)', '50%');
  await expect(page.locator('[data-flow="app-analytics"]')).toHaveAttribute('data-active', 'true');
  await expect(page.locator('[data-flow="workers-analytics"]')).not.toHaveAttribute('data-active', 'true');
  await turnOn(page, 'queue');
  await turnOn(page, 'workers');
  await page.locator('[data-card="app"]').click();
  await setField(page, 'Jobs per request', '0.1');
  await page.locator('[data-card="workers"]').click();
  await setField(page, 'Index updates per message', '1');
  await expect(page.locator('[data-flow="workers-analytics"]')).toHaveAttribute('data-active', 'true');
});

test('worker → LLM label shows served of wanted, and follows the calls-per-job % above the limit', async ({ page }) => {
  await fresh(page);
  await page.locator('[aria-haspopup=listbox]').first().click();
  await page.getByRole('option', { name: /payout/i }).click();
  await page.locator('[data-card="workers"]').click();
  const jobs = page.locator('.drawer fieldset', { hasText: 'External calls per job' });
  await expect(jobs.getByTestId('off-note-llm')).toBeVisible(); // LLM is off in the preset
  await jobs.getByTestId('off-note-llm').getByRole('button', { name: 'turn on' }).click();
  await expect(page.getByTestId('off-note-llm')).toHaveCount(0);
  const field = async (v: string) => {
    const id = await jobs.locator('label', { hasText: 'LLM provider' }).first().getAttribute('for');
    const input = page.locator(`[id="${id}"]`);
    await input.fill(v);
    await input.press('Enter');
  };
  const label = page.locator('[data-edge-label="workers-llm"]');
  await field('100%');
  await expect(label).toContainText(' of ');
  const a = await label.textContent();
  await field('300%');
  await expect(label).not.toHaveText(a ?? '');
  await expect(label).toContainText(' of ');
});

test('fewer cache nodes than the hot set needs: the hit rate falls and the replicas get more reads', async ({ page }) => {
  await fresh(page);
  await page.locator('[aria-haspopup=listbox]').first().click();
  await page.getByRole('option', { name: /feed/i }).click();
  const cache = page.locator('[data-card="cache"]');
  const replicas = page.locator('[data-card="replicas"]');
  await expect(cache).not.toContainText('(memory)');
  const before = await replicas.getAttribute('aria-label');
  await cache.click();
  const id = await page.locator('.drawer label', { hasText: /^Nodes/ }).first().getAttribute('for');
  const nodes = page.locator(`[id="${id}"]`);
  await nodes.fill('1');
  await nodes.press('Enter');
  await expect(cache).toContainText('(memory)'); // "hit 80% → 51% (memory)"
  await expect(cache).toContainText('→');
  await expect.poll(() => replicas.getAttribute('aria-label')).not.toBe(before);
});

test('app → Push at 10%: the call edge appears with a label (hidden while unused)', async ({ page }) => {
  await fresh(page);
  await expect(page.locator('[data-flow="app-push"]')).toHaveCount(0);
  await page.locator('[data-card="app"]').click();
  const calls = page.locator('.drawer fieldset', { hasText: 'External calls per request' });
  const off = calls.getByTestId('off-note-push');
  if (await off.count()) await off.getByRole('button', { name: 'turn on' }).click();
  const id = await calls.locator('label', { hasText: /Push/ }).first().getAttribute('for');
  const input = page.locator(`[id="${id}"]`);
  await input.fill('10%');
  await input.press('Enter');
  await expect(page.locator('[data-flow="app-push"]')).toHaveCount(1);
  await expect(page.locator('[data-edge-label="app-push"]')).toBeVisible();
  // its resilience settings open from the edge
  await page.locator('[data-edge="app-push"]').click({ force: true });
  await expect(page.locator('.drawer')).toContainText(/timeout/i);
});
