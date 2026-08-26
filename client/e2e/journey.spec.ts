// Browser journeys (docs/web-playtest.md): a solo run S1→S6→S7→rematch driven
// through the real UI, and a 2-context co-op session against a local Colyseus
// server — join codes only, no third-party services.

import { expect, test, type Page } from '@playwright/test';

declare global {
  interface Window {
    redHollow: {
      frame(dt: number): void;
      engine: { stopRenderLoop(): void };
      scene: { render(): void };
      authority: { snapshot(): { phase: string; wave: { number: number } } } | null;
    };
  }
}

async function stepUntil(page: Page, phase: string, maxSeconds: number): Promise<void> {
  await page.evaluate(
    ([target, cap]) => {
      const s = window.redHollow;
      const steps = Number(cap) * 60;
      for (let i = 0; i < steps; i++) {
        s.frame(1 / 60);
        if (s.authority!.snapshot().phase === target) return;
      }
    },
    [phase, String(maxSeconds)],
  );
}

test('solo journey: title → lobby → planning (buy) → combat → defeat → record → leaderboard → rematch', async ({ page }) => {
  await page.goto('/?solo=1&lite=1');

  // S1: callsign + host
  await page.getByPlaceholder('your callsign').fill('journey');
  await page.getByRole('button', { name: 'Host Game' }).click();

  // S2: pick a class, ready
  await expect(page.locator('.lobby-screen')).toBeVisible();
  await page.locator('.class-card', { hasText: 'Sawbones' }).click();
  await expect(page.locator('.class-card.picked', { hasText: 'Sawbones' })).toBeVisible();
  await page.evaluate(() => window.redHollow.engine.stopRenderLoop());
  await page.getByRole('button', { name: 'Ready', exact: true }).click();
  await page.evaluate(() => {
    for (let i = 0; i < 10; i++) window.redHollow.frame(1 / 60);
  });

  // S3: planning — shop bar, buy a spike trap with real clicks
  await expect(page.locator('.shop-bar')).toBeVisible();
  await expect(page.locator('.hud-top')).toContainText('Wave 1');
  await page.locator('.shop-item[data-type="spike_trap"]').click();
  await page.mouse.click(640, 480); // ground click south of spawn
  await page.evaluate(() => {
    for (let i = 0; i < 5; i++) window.redHollow.frame(1 / 60);
  });
  await expect(page.locator('.hud-top')).toContainText('425'); // 500 - 75

  // first ESC clears the still-selected shop ghost; second opens the overlay menu
  await page.keyboard.press('Escape');
  await page.evaluate(() => window.redHollow.frame(1 / 60));
  await page.keyboard.press('Escape');
  await page.evaluate(() => window.redHollow.frame(1 / 60));
  await expect(page.locator('.esc-menu')).toBeVisible();
  await page.getByRole('button', { name: 'Back to it' }).click();

  // ready up → combat
  await page.getByRole('button', { name: 'Ready Up' }).click();
  await page.evaluate(() => {
    for (let i = 0; i < 30; i++) window.redHollow.frame(1 / 60);
  });
  await expect(page.locator('.self-bar')).toBeVisible();

  // leave the colony to fall → defeat (DEC-028: defeat is the only ending)
  await stepUntil(page, 'defeat', 120);
  await page.evaluate(() => window.redHollow.frame(1 / 60));
  await expect(page.locator('.defeat-title')).toContainText(/fallen/i);

  // S6: record the run under an edited party name
  const nameInput = page.locator('.party-name-row .rh-input');
  await expect(nameInput).toHaveValue('journey');
  await nameInput.fill('the journeymen');
  await page.getByRole('button', { name: 'Record Run' }).click();
  await expect(page.locator('.defeat-screen .board-row.mine')).toContainText('the journeymen');

  // S7 full leaderboard from defeat
  await page.getByRole('button', { name: 'Full Leaderboard' }).click();
  await expect(page.locator('.leaderboard-screen .board-row').first()).toBeVisible();
  await page.getByRole('button', { name: 'Back' }).click();

  // rematch: same lobby, class retained, match state reset
  await page.getByRole('button', { name: /Retry/ }).click();
  await page.evaluate(() => window.redHollow.frame(1 / 60));
  await expect(page.locator('.lobby-screen')).toBeVisible();
  await expect(page.locator('.class-card.picked', { hasText: 'Sawbones' })).toBeVisible();
});

test('co-op: two tabs, join code, shared lobby, combat starts when all ready', async ({ browser }) => {
  const ctxA = await browser.newContext();
  const ctxB = await browser.newContext();
  const a = await ctxA.newPage();
  const b = await ctxB.newPage();

  await a.goto('/?lite=1');
  await a.getByPlaceholder('your callsign').fill('tex');
  await a.getByRole('button', { name: 'Host Game' }).click();
  await expect(a.locator('.lobby-screen')).toBeVisible();
  const code = (await a.locator('.join-code').textContent())!.trim();
  expect(code).toMatch(/^[A-Z0-9]{6}$/);

  await b.goto('/?lite=1');
  await b.getByPlaceholder('your callsign').fill('doc');
  await b.getByPlaceholder('ABC123').fill(code);
  await b.getByRole('button', { name: 'Join' }).click();
  await expect(b.locator('.lobby-screen')).toBeVisible();

  // both rosters show both players
  await expect(a.locator('.player-list')).toContainText('doc');
  await expect(b.locator('.player-list')).toContainText('tex');

  // a bad join code shows the inline error and stays on S1 (wireframe state)
  const c = await ctxB.newPage();
  await c.goto('/?lite=1');
  await c.getByPlaceholder('your callsign').fill('drifter');
  await c.getByPlaceholder('ABC123').fill('ZZZZZZ');
  await c.getByRole('button', { name: 'Join' }).click();
  await expect(c.locator('.error-text')).toContainText(/join failed/i);
  await expect(c.locator('.title-screen')).toBeVisible();
  await c.close();

  await b.locator('.class-card', { hasText: 'Rancher' }).click();
  await b.getByRole('button', { name: 'Ready', exact: true }).click();
  // host not ready yet → still lobby
  await a.waitForTimeout(400);
  await expect(a.locator('.lobby-screen')).toBeVisible();

  await a.getByRole('button', { name: 'Ready', exact: true }).click();
  // all ready → server starts the match → both see planning
  await expect(a.locator('.shop-bar')).toBeVisible({ timeout: 10_000 });
  await expect(b.locator('.shop-bar')).toBeVisible({ timeout: 10_000 });

  // either player may spend from the shared pool (R-25)
  await b.locator('.shop-item[data-type="turret"]').click();
  await b.mouse.click(640, 480);
  await expect(a.locator('.hud-top')).toContainText('250', { timeout: 5_000 });

  // both ready → combat early
  await a.getByRole('button', { name: 'Ready Up' }).click();
  await b.getByRole('button', { name: 'Ready Up' }).click();
  await expect(a.locator('.self-bar')).toBeVisible({ timeout: 10_000 });
  await expect(b.locator('.self-bar')).toBeVisible({ timeout: 10_000 });

  await ctxA.close();
  await ctxB.close();
});
