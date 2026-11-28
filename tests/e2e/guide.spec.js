// @ts-check
const { test, expect } = require('@playwright/test');
const { setupApp, navigateToSheet, getCreatedRecords } = require('../helpers/test-utils');

test('guide fixture is detected as Instruction Guide', async ({ page }) => {
  await setupApp(page);
  await navigateToSheet(page, 'sheet-049');
  await page.waitForSelector('.guide-card', { timeout: 5_000 });
  await expect(page.locator('#template-badge')).toContainText('Instruction Guide');
});

test('guide renders multiple deck cards with slide thumbnails', async ({ page }) => {
  await setupApp(page);
  await navigateToSheet(page, 'sheet-049');
  await page.waitForSelector('.guide-thumb', { timeout: 5_000 });
  await expect(page.locator('.guide-card')).toHaveCount(2);
  await expect(page.locator('.guide-card').first().locator('.guide-thumb')).toHaveCount(3);
});

test('guide next button advances the active slide', async ({ page }) => {
  await setupApp(page);
  await navigateToSheet(page, 'sheet-049');
  const firstCard = page.locator('.guide-card').first();
  await firstCard.locator('.guide-nav-next').click();
  await expect(firstCard.locator('.guide-counter')).toContainText('2 / 3');
  await expect(firstCard.locator('.guide-slide-title')).toContainText('Know what goes in');
});

test('guide thumbnail click changes the visible stage content', async ({ page }) => {
  await setupApp(page);
  await navigateToSheet(page, 'sheet-049');
  const firstCard = page.locator('.guide-card').first();
  await firstCard.locator('.guide-thumb').nth(2).click();
  await expect(firstCard.locator('.guide-slide-title')).toContainText('Avoid contamination');
  await expect(firstCard.locator('.guide-counter')).toContainText('3 / 3');
});

test('guide status button cycles and emits an edit record', async ({ page }) => {
  await setupApp(page);
  await navigateToSheet(page, 'sheet-049');
  const secondCard = page.locator('.guide-card').nth(1);
  const status = secondCard.locator('.guide-status');
  await expect(status).toContainText('In Progress');
  await status.click();
  await expect(status).toContainText('Ready');
  const records = await getCreatedRecords(page);
  expect(records.length).toBeGreaterThan(0);
  expect(records.some(r => r.value === 'Ready')).toBe(true);
});

test('guide stage exposes objective, visual cue, and duration chips', async ({ page }) => {
  await setupApp(page);
  await navigateToSheet(page, 'sheet-049');
  const firstCard = page.locator('.guide-card').first();
  await expect(firstCard.locator('.guide-objective')).toBeVisible();
  await expect(firstCard.locator('.guide-visual-cue')).toBeVisible();
  await expect(firstCard.locator('.guide-duration')).toContainText('2 min');
});

test('guide uses deck layout and clickable controls', async ({ page }) => {
  await setupApp(page);
  await navigateToSheet(page, 'sheet-049');
  await expect(page.locator('.guide-card-body').first()).toHaveCSS('display', /grid|flex/);
  await expect(page.locator('.guide-thumb').first()).toHaveCSS('cursor', 'pointer');
  await expect(page.locator('.guide-status').first()).toHaveCSS('cursor', 'pointer');
});

test('guide remains within viewport on mobile width', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await setupApp(page);
  await navigateToSheet(page, 'sheet-049');
  await page.waitForSelector('.guide-card', { timeout: 5_000 });
  const overflows = await page.evaluate(() => {
    const issues = [];
    document.querySelectorAll('.guide-card *').forEach((node) => {
      const rect = node.getBoundingClientRect();
      if (rect.right > window.innerWidth + 2) issues.push(node.className || node.tagName);
    });
    return issues;
  });
  expect(overflows).toHaveLength(0);
});

/* ---------- Directory view ---------- */

test('guide directoryView shows Sync button', async ({ page }) => {
  await setupApp(page);
  await page.evaluate(() => { window.location.hash = '#/folder/f-guides/Instruction%20Guides'; });
  await page.waitForSelector('.dir-sync-btn', { timeout: 8_000 });
  await expect(page.locator('.dir-sync-btn')).toBeVisible();
  await expect(page.locator('.dir-sync-btn')).toContainText('Sync');
});

test('guide directoryView shows folder refresh button in header', async ({ page }) => {
  await setupApp(page);
  await page.evaluate(() => { window.location.hash = '#/folder/f-guides/Instruction%20Guides'; });
  await page.waitForSelector('.guide-directory', { timeout: 8_000 });
  await expect(page.locator('#folder-refresh-btn')).toBeVisible();
});

test('guide renders hardware assembly BOM, warning, visual link, checklist, and Complete & Next', async ({ page }) => {
  await setupApp(page);
  await navigateToSheet(page, 'sheet-049');
  await page.waitForSelector('.guide-card', { timeout: 5_000 });

  await page.evaluate(async () => {
    const mod = await import('/js/templates/guide/index.js');
    const host = document.getElementById('template-container') || document.querySelector('.guide-card').parentElement;
    const headers = ['Guide', 'Slide', 'Objective', 'Instruction', 'Visual', 'Duration', 'Status', 'Parts', 'Checklist', 'Warning'];
    const cols = mod.default.columns(headers.map(h => h.toLowerCase()));
    const rows = [
      ['Hardware Deck', 'Wire Layer 1', 'Route power rails', 'Press GND and VIN jumpers.', 'Layer 1 Blueprint | http://pocket-cloud.local:8080/cad-studio/', '5 min', 'In Progress', 'ESP32 | 22 AWG | 100kΩ', '[ ] Seat GND | [ ] Seat VIN', 'Verify polarity before power on'],
      ['Hardware Deck', 'Wire Layer 2', 'Route signals', 'Press signal jumpers.', 'Layer 2 Blueprint', '4 min', 'Draft', '6x Switches | KY-040', '[ ] Test clicks', ''],
    ];
    mod.default.render(host, rows, cols);
  });

  await expect(page.locator('.guide-bom-toggle')).toContainText('Parts / BOM (5)');
  await page.locator('.guide-bom-toggle').click();
  await expect(page.locator('.guide-bom-panel')).toBeVisible();

  await expect(page.locator('.guide-warning')).toContainText('Verify polarity');
  await expect(page.locator('.guide-visual-link')).toHaveAttribute('href', 'http://pocket-cloud.local:8080/cad-studio/');
  await expect(page.locator('.guide-check-item')).toHaveCount(2);

  await page.locator('.guide-check-input').first().click();
  await expect(page.locator('.guide-check-item').first()).toHaveClass(/checked/);

  await page.locator('.guide-complete-btn').click();
  await expect(page.locator('.guide-counter')).toContainText('2 / 2');
  await expect(page.locator('.guide-slide-title')).toContainText('Wire Layer 2');

  const records = await getCreatedRecords(page);
  expect(records.some(r => r.value === '[x] Seat GND | [ ] Seat VIN')).toBe(true);
  expect(records.some(r => r.value === 'Done')).toBe(true);
});

test('guide renders dark surface under data-wm-palette="1" without mobile overflow', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await setupApp(page);
  await navigateToSheet(page, 'sheet-049');
  await page.waitForSelector('.guide-card', { timeout: 5_000 });

  await page.evaluate(async () => {
    document.documentElement.setAttribute('data-wm-palette', '1');
    const mod = await import('/js/templates/guide/index.js');
    const host = document.getElementById('template-container') || document.querySelector('.guide-card').parentElement;
    const headers = ['Guide', 'Slide', 'Objective', 'Instruction', 'Visual', 'Duration', 'Status', 'Parts', 'Checklist', 'Warning'];
    const cols = mod.default.columns(headers.map(h => h.toLowerCase()));
    mod.default.render(host, [
      ['Hardware Deck', 'Wire Layer 1', 'Route power rails cleanly', 'Press jumpers flush into channels.', 'Layer 1 Blueprint | https://example.com/cad', '5 min', 'In Progress', 'ESP32 | 22 AWG | 100kΩ', '[ ] Seat GND | [ ] Seat VIN', 'Verify polarity first'],
    ], cols);
  });

  const stageBgRgb = await page.evaluate(() => {
    const el = document.querySelector('.guide-stage-frame');
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 1;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = getComputedStyle(el).backgroundColor;
    ctx.fillRect(0, 0, 1, 1);
    return Array.from(ctx.getImageData(0, 0, 1, 1).data);
  });
  expect(stageBgRgb[0]).toBeLessThan(64);
  expect(stageBgRgb[1]).toBeLessThan(64);
  expect(stageBgRgb[2]).toBeLessThan(64);

  const overflows = await page.evaluate(() => {
    const bad = [];
    document.querySelectorAll('.guide-card *').forEach((n) => {
      if (n.getBoundingClientRect().right > window.innerWidth + 2) bad.push(n.className || n.tagName);
    });
    return bad;
  });
  expect(overflows).toHaveLength(0);
});

test('guide displays inline step diagram with tap-to-zoom lightbox and external link', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await setupApp(page);
  await navigateToSheet(page, 'sheet-049');
  await page.waitForSelector('.guide-card', { timeout: 5_000 });

  await page.evaluate(async () => {
    const mod = await import('/js/templates/guide/index.js');
    const host = document.getElementById('template-container') || document.querySelector('.guide-card').parentElement;
    const headers = ['Guide', 'Slide', 'Objective', 'Instruction', 'Visual', 'Duration', 'Status', 'Parts', 'Checklist', 'Warning'];
    const cols = mod.default.columns(headers.map(h => h.toLowerCase()));
    const imgUrl = `${window.location.origin}/assets/logo.svg`;
    mod.default.render(host, [
      ['Hardware Deck', 'Wire Layer 1', 'Route rails', 'Press GND jumper.', `Layer 1 Power | ${imgUrl} | https://example.com/cad`, '5 min', 'Ready', 'Layer 1', '[ ] Seated', ''],
    ], cols);
  });

  await expect(page.locator('.guide-visual-figure .guide-visual-img')).toBeVisible();
  await expect(page.locator('.guide-visual-link')).toHaveAttribute('href', 'https://example.com/cad');

  await page.locator('.guide-visual-zoom-btn').click();
  await expect(page.locator('.guide-lightbox')).toBeVisible();
  await page.locator('.guide-lightbox-close').click();
  await expect(page.locator('.guide-lightbox')).toHaveCount(0);

  const overflows = await page.evaluate(() => {
    const bad = [];
    document.querySelectorAll('.guide-card *').forEach((n) => {
      if (n.getBoundingClientRect().right > window.innerWidth + 2) bad.push(n.className || n.tagName);
    });
    return bad;
  });
  expect(overflows).toHaveLength(0);
});
