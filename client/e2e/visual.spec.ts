// T-27 visual quality gate: pinned Playwright snapshots + functional checks
// that the Lantern Deep grading and UI presentation contract hold.

import { expect, test } from '@playwright/test';

declare global {
  interface Window {
    redHollow: {
      frame(dt: number): void;
      engine: { stopRenderLoop(): void };
      scene: {
        render(): void;
        fogMode: number;
        fogDensity: number;
        lights: unknown[];
        textures: { isReady(): boolean }[];
        clearColor: { r: number; g: number; b: number };
        effectLayers: { name: string }[];
      };
      authority: {
        ready(): void;
        snapshot(): { phase: string };
      } | null;
    };
  }
}

async function hostSolo(page: import('@playwright/test').Page): Promise<void> {
  await page.goto('/?solo=1');
  await page.getByPlaceholder('your callsign').fill('snapshot');
  await page.getByRole('button', { name: 'Host Game' }).click();
  await expect(page.locator('.lobby-screen')).toBeVisible();
}

test('boot to title: fonts, layout, hit-testable buttons — pinned snapshot', async ({ page }) => {
  await page.goto('/?solo=1');
  const logo = page.locator('.game-logo');
  await expect(logo).toHaveText(/the red hollow/i);

  // every UI text has a loaded font and a non-degenerate layout box
  await page.evaluate(() => document.fonts.ready);
  for (const sel of ['.game-logo', '.rh-btn', '.rh-input']) {
    const box = await page.locator(sel).first().boundingBox();
    expect(box, sel).toBeTruthy();
    expect(box!.width).toBeGreaterThan(20);
    expect(box!.height).toBeGreaterThan(10);
  }

  // buttons present a visible, hit-testable surface
  for (const name of ['Host Game', 'Join', 'Leaderboard']) {
    const btn = page.getByRole('button', { name });
    await expect(btn).toBeVisible();
    const box = (await btn.boundingBox())!;
    const hit = await page.evaluate(
      ([x, y]) => document.elementFromPoint(x, y)?.textContent ?? '',
      [box.x + box.width / 2, box.y + box.height / 2],
    );
    expect(hit.toLowerCase()).toContain(name.toLowerCase());
  }

  await expect(page).toHaveScreenshot('title.png');
});

test('combat frame: Lantern Deep grading present — pinned snapshot', async ({ page }) => {
  await hostSolo(page);

  // functional grading assertions (robust across GPUs)
  const grading = await page.evaluate(() => {
    const s = window.redHollow.scene;
    return {
      fogMode: s.fogMode,
      fogDensity: s.fogDensity,
      lights: s.lights.length,
      glow: s.effectLayers.some((l) => l.name === 'glow'),
      clear: s.clearColor,
    };
  });
  expect(grading.fogMode).toBe(2); // FOGMODE_EXP2
  expect(grading.fogDensity).toBeGreaterThan(0);
  expect(grading.glow).toBe(true);
  expect(grading.lights).toBeGreaterThan(4); // amber sourced points
  // zero natural light: near-black warm clear color, red-dominant
  expect(grading.clear.r).toBeLessThan(0.1);
  expect(grading.clear.r).toBeGreaterThanOrEqual(grading.clear.g);
  expect(grading.clear.g).toBeGreaterThanOrEqual(grading.clear.b);

  // deterministic combat frame: stop the free-running loop, step fixed frames
  await page.evaluate(() => {
    const s = window.redHollow;
    s.engine.stopRenderLoop();
    s.authority!.ready(); // lobby -> planning
    for (let i = 0; i < 10; i++) s.frame(1 / 60);
    s.authority!.ready(); // planning -> combat
    for (let i = 0; i < 300; i++) s.frame(1 / 60);
  });
  // let card/tile textures finish, then render the pinned frame
  await page.waitForFunction(() => window.redHollow.scene.textures.every((t) => t.isReady()));
  await page.evaluate(() => {
    window.redHollow.scene.render();
    window.redHollow.scene.render();
  });
  await expect(page.locator('#game-canvas')).toHaveScreenshot('combat.png');
});

test('screens lay out across window sizes', async ({ page }) => {
  for (const size of [
    { width: 1600, height: 900 },
    { width: 1024, height: 640 },
  ]) {
    await page.setViewportSize(size);
    await page.goto('/?solo=1');
    await expect(page.locator('.game-logo')).toBeVisible();
    const logoBox = (await page.locator('.game-logo').boundingBox())!;
    expect(logoBox.x).toBeGreaterThan(0); // centered, not clipped
    expect(logoBox.x + logoBox.width).toBeLessThan(size.width);
    await expect(page.getByRole('button', { name: 'Host Game' })).toBeVisible();
  }
});
