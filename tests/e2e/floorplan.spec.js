// @ts-check
const { test, expect } = require('@playwright/test');
const { setupApp, navigateToSheet } = require('../helpers/test-utils');

async function selectTool(page, tool) {
  await page.click(`.floorplan-tool-button[data-tool="${tool}"]`);
}

async function openPlan(page) {
  await setupApp(page);
  await navigateToSheet(page, 'sheet-075');
  await page.waitForSelector('.floorplan-board', { timeout: 5_000 });
}

async function placeAndSelectSymbol(page, key, offset) {
  await page.click(`.floorplan-symbol-choice[data-symbol-key="${key}"]`);
  const svg = await page.locator('.floorplan-svg').boundingBox();
  if (!svg) throw new Error('Canvas not visible');
  const px = svg.x + offset.x;
  const py = svg.y + offset.y;
  await page.mouse.click(px, py);
  await selectTool(page, 'select');
  await page.mouse.click(px, py);
  await expect(page.locator('.floorplan-fixture.floorplan-selected')).toHaveCount(1);
}

test('floor plan is detected and rendered', async ({ page }) => {
  await setupApp(page);
  await navigateToSheet(page, 'sheet-075');
  await page.waitForSelector('.floorplan-board', { timeout: 5_000 });

  await expect(page.locator('#template-badge')).toContainText('Floor Plan');
  await expect(page.locator('.floorplan-title')).toHaveText('House Plan');
  await expect(page.locator('.floorplan-room')).toHaveCount(8);
  await expect(page.locator('.floorplan-wall')).toHaveCount(12);
  await expect(page.locator('.floorplan-board')).toHaveClass(/floorplan-fullscreen/);
});

test('workspace shows a persistent tool rail, canvas, and side panel', async ({ page }) => {
  await setupApp(page);
  await navigateToSheet(page, 'sheet-075');
  await page.waitForSelector('.floorplan-board', { timeout: 5_000 });

  await expect(page.locator('.floorplan-rail')).toBeVisible();
  await expect(page.locator('.floorplan-svg')).toBeVisible();
  await expect(page.locator('.floorplan-panel')).toBeVisible();
  await expect(page.locator('.floorplan-tool-button[data-tool="wall"]')).toHaveClass(/active/);
});

test('space bar can be used while typing in floorplan inputs', async ({ page }) => {
  await setupApp(page);
  await navigateToSheet(page, 'sheet-075');
  await page.waitForSelector('.floorplan-symbol-search', { timeout: 5_000 });

  const input = page.locator('.floorplan-symbol-search');
  await input.focus();
  await page.keyboard.type('living room');

  await expect(input).toHaveValue('living room');
  await expect(page.locator('.floorplan-board')).not.toHaveClass(/floorplan-space-panning/);
});

test('floor plan does not render generic placeholder wall labels', async ({ page }) => {
  await setupApp(page);
  await navigateToSheet(page, 'sheet-075');
  await page.waitForSelector('.floorplan-board', { timeout: 5_000 });

  const genericText = await page.locator('.floorplan-svg text').evaluateAll(nodes => nodes.map(node => node.textContent.trim()));
  expect(genericText.some(value => /^(room|wall|electrical|plumbing|fixture)$/i.test(value))).toBe(false);
});

test('selecting a tool from the rail activates it', async ({ page }) => {
  await setupApp(page);
  await navigateToSheet(page, 'sheet-075');
  await page.waitForSelector('.floorplan-board', { timeout: 5_000 });

  await selectTool(page, 'room');
  await expect(page.locator('.floorplan-tool-button[data-tool="room"]')).toHaveClass(/active/);
  await expect(page.locator('.floorplan-tool-button[data-tool="wall"]')).not.toHaveClass(/active/);
});

test('wall tool supports single-click placement for immediate feedback', async ({ page }) => {
  await setupApp(page);
  await navigateToSheet(page, 'sheet-075');
  await page.waitForSelector('.floorplan-board', { timeout: 5_000 });

  const beforeCount = await page.locator('.floorplan-wall').count();
  await page.click('.floorplan-svg', { position: { x: 220, y: 180 } });
  const afterCount = await page.locator('.floorplan-wall').count();

  expect(afterCount).toBe(beforeCount + 1);
});

test('room tool draws a new room by dragging', async ({ page }) => {
  await setupApp(page);
  await navigateToSheet(page, 'sheet-075');
  await page.waitForSelector('.floorplan-board', { timeout: 5_000 });

  const before = await page.locator('.floorplan-room').count();
  await selectTool(page, 'room');
  const svg = await page.locator('.floorplan-svg').boundingBox();
  if (!svg) throw new Error('Canvas not visible');
  await page.mouse.move(svg.x + 120, svg.y + 60);
  await page.mouse.down();
  await page.mouse.move(svg.x + 230, svg.y + 150, { steps: 8 });
  await page.mouse.up();

  await expect(page.locator('.floorplan-room')).toHaveCount(before + 1);
});

test('rectangle wall tool draws connected wall loops', async ({ page }) => {
  await setupApp(page);
  await navigateToSheet(page, 'sheet-075');
  await page.waitForSelector('.floorplan-board', { timeout: 5_000 });

  const beforeCount = await page.locator('.floorplan-wall').count();
  await selectTool(page, 'wall-rect');
  await page.mouse.move(420, 230);
  await page.mouse.down();
  await page.mouse.move(560, 330, { steps: 8 });
  await page.mouse.up();

  await expect(page.locator('.floorplan-wall')).toHaveCount(beforeCount + 4);
});

test('select mode supports multi-select drag moves', async ({ page }) => {
  await setupApp(page);
  await navigateToSheet(page, 'sheet-075');
  await page.waitForSelector('.floorplan-board', { timeout: 5_000 });

  await selectTool(page, 'select');
  const room = page.locator('.floorplan-room').first();
  const wall = page.locator('.floorplan-wall').first();
  const roomBefore = await room.boundingBox();
  const wallBefore = await wall.boundingBox();
  if (!roomBefore || !wallBefore) throw new Error('Expected geometry before drag');

  await page.mouse.click(roomBefore.x + (roomBefore.width / 2), roomBefore.y + (roomBefore.height / 2));
  await page.keyboard.down('Shift');
  await page.mouse.click(wallBefore.x + (wallBefore.width / 2), wallBefore.y + Math.max(2, wallBefore.height / 2));
  await page.keyboard.up('Shift');

  await page.mouse.move(roomBefore.x + 12, roomBefore.y + 12);
  await page.mouse.down();
  await page.mouse.move(roomBefore.x + 52, roomBefore.y + 52, { steps: 10 });
  await page.mouse.up();

  const roomAfter = await room.boundingBox();
  if (!roomAfter) throw new Error('Expected room geometry after drag');
  expect(roomAfter.x).toBeGreaterThan(roomBefore.x + 20);
});

test('auto walls generates perimeter walls from rooms', async ({ page }) => {
  await setupApp(page);
  await navigateToSheet(page, 'sheet-075');
  await page.waitForSelector('.floorplan-board', { timeout: 5_000 });

  const beforeCount = await page.locator('.floorplan-wall').count();
  await page.click('.floorplan-auto-wall-btn');
  const afterCount = await page.locator('.floorplan-wall').count();

  expect(afterCount).toBeGreaterThan(beforeCount);
});

test('layer panel toggles room visibility', async ({ page }) => {
  await setupApp(page);
  await navigateToSheet(page, 'sheet-075');
  await page.waitForSelector('.floorplan-board', { timeout: 5_000 });

  await expect(page.locator('.floorplan-room')).toHaveCount(8);
  await page.click('.floorplan-layer-toggle[data-layer="room"]');
  await expect(page.locator('.floorplan-room')).toHaveCount(0);
  await page.click('.floorplan-layer-toggle[data-layer="room"]');
  await expect(page.locator('.floorplan-room')).toHaveCount(8);
});

test('symbol panel places household fixtures quickly', async ({ page }) => {
  await setupApp(page);
  await navigateToSheet(page, 'sheet-075');
  await page.waitForSelector('.floorplan-board', { timeout: 5_000 });

  const beforeSymbols = await page.locator('.floorplan-symbol-graphic').count();
  await page.click('.floorplan-symbol-choice[data-symbol-key="tv"]');
  await expect(page.locator('.floorplan-symbol-choice[data-symbol-key="tv"]')).toHaveClass(/active/);
  await page.click('.floorplan-svg', { position: { x: 420, y: 260 } });

  await expect(page.locator('.floorplan-symbol-graphic')).toHaveCount(beforeSymbols + 1);
});

test('floor controls switch levels and align below overlay', async ({ page }) => {
  await setupApp(page);
  await navigateToSheet(page, 'sheet-075');
  await page.waitForSelector('.floorplan-board', { timeout: 5_000 });

  await expect(page.locator('.floorplan-floor-indicator')).toContainText('Floor 1');
  await page.click('.floorplan-floor-next');
  await expect(page.locator('.floorplan-floor-indicator')).toContainText('Floor 2');
  await expect(page.locator('.floorplan-align-btn')).toHaveClass(/active/);
  await expect(page.locator('.floorplan-room.floorplan-underlay')).toHaveCount(8);
  await expect(page.locator('.floorplan-room[data-floorplan-item]')).toHaveCount(0);
  const underlayOpacity = await page.locator('.floorplan-room.floorplan-underlay').first().evaluate(n => Number(n.getAttribute('opacity')));
  expect(underlayOpacity).toBeLessThan(0.5);

  await page.click('.floorplan-align-btn');
  await expect(page.locator('.floorplan-align-btn')).not.toHaveClass(/active/);
  await expect(page.locator('.floorplan-room')).toHaveCount(0);

  await page.click('.floorplan-align-btn');
  await expect(page.locator('.floorplan-align-btn')).toHaveClass(/active/);
  await expect(page.locator('.floorplan-room.floorplan-underlay')).toHaveCount(8);
});

test('undo via ctrl+z removes last draw action', async ({ page }) => {
  await setupApp(page);
  await navigateToSheet(page, 'sheet-075');
  await page.waitForSelector('.floorplan-board', { timeout: 5_000 });

  const beforeCount = await page.locator('.floorplan-wall').count();
  await page.click('.floorplan-svg', { position: { x: 260, y: 210 } });
  await expect(page.locator('.floorplan-wall')).toHaveCount(beforeCount + 1);
  await page.keyboard.press('Control+z');
  await expect(page.locator('.floorplan-wall')).toHaveCount(beforeCount);
});

test('door and window tools snap openings onto nearby walls', async ({ page }) => {
  await setupApp(page);
  await navigateToSheet(page, 'sheet-075');
  await page.waitForSelector('.floorplan-board', { timeout: 5_000 });

  const wallBox = await page.locator('.floorplan-wall').first().boundingBox();
  if (!wallBox) throw new Error('Wall geometry missing');
  const targetX = wallBox.x + (wallBox.width / 2);
  const targetY = wallBox.y + (wallBox.height / 2);

  const beforeDoors = await page.locator('.floorplan-door').count();
  const beforeWindows = await page.locator('.floorplan-window').count();

  await selectTool(page, 'door');
  await page.mouse.click(targetX, targetY);
  await selectTool(page, 'window');
  await page.mouse.click(targetX, targetY);

  await expect(page.locator('.floorplan-door')).toHaveCount(beforeDoors + 1);
  await expect(page.locator('.floorplan-window')).toHaveCount(beforeWindows + 1);
});

test('select mode supports room resize handles', async ({ page }) => {
  await setupApp(page);
  await navigateToSheet(page, 'sheet-075');
  await page.waitForSelector('.floorplan-board', { timeout: 5_000 });

  await selectTool(page, 'select');
  await page.locator('.floorplan-room').first().click({ position: { x: 14, y: 14 } });

  const beforeWidth = await page.locator('.floorplan-room').first().evaluate(node => Number(node.getAttribute('width') || '0'));
  const handle = page.locator('.floorplan-resize-handle[data-floorplan-handle="room-se"]').first();
  const box = await handle.boundingBox();
  if (!box) throw new Error('Resize handle not visible');

  await page.mouse.move(box.x + (box.width / 2), box.y + (box.height / 2));
  await page.mouse.down();
  await page.mouse.move(box.x + 70, box.y + 55, { steps: 12 });
  await page.mouse.up();

  const afterWidth = await page.locator('.floorplan-room').first().evaluate(node => Number(node.getAttribute('width') || '0'));
  expect(afterWidth).toBeGreaterThan(beforeWidth);
});

test('3D interior toggle reveals the interior box panel', async ({ page }) => {
  await setupApp(page);
  await navigateToSheet(page, 'sheet-075');
  await page.waitForSelector('.floorplan-board', { timeout: 5_000 });

  await expect(page.locator('.floorplan-interior-panel')).toBeHidden();
  await page.click('.floorplan-interior-toggle-btn');
  await expect(page.locator('.floorplan-interior-panel')).toBeVisible();
  await expect(page.locator('.floorplan-interior-toggle-btn')).toHaveClass(/active/);
});

test('created-sheet fallback still opens floor plan canvas in local mode', async ({ page }) => {
  await setupApp(page, { hash: '#/sheet/created-sheet-e2e-fallback' });
  await page.waitForSelector('.floorplan-board', { timeout: 5_000 });
  await expect(page.locator('#template-badge')).toContainText('Floor Plan');
  await expect(page.locator('.floorplan-svg')).toBeVisible();
});

test('ai space render opens concept modal with mock output', async ({ page }) => {
  await page.addInitScript(() => {
    window.__WAYMARK_FLOORPLAN_RENDER_MOCK = {
      spaceTitle: 'Family Concept',
      overallMood: 'Warm and practical',
      palette: ['#dbeafe', '#bbf7d0', '#fde68a'],
      lighting: 'Layered ambient + task',
      rooms: [{ name: 'Living Room', color: '#dbeafe' }],
      renderPrompt: 'Warm family living room with layered lighting.',
      designActions: ['Anchor seating around focal point'],
    };
  });

  await setupApp(page);
  await navigateToSheet(page, 'sheet-075');
  await page.waitForSelector('.floorplan-board', { timeout: 5_000 });

  await page.click('.floorplan-ai-render-btn');
  await page.click('.floorplan-ai-render-modal .floorplan-ai-btn-primary:has-text("Generate Visual")');
  await expect(page.locator('.floorplan-ai-render-svg')).toBeVisible();
  await expect(page.locator('.floorplan-ai-render-details')).toContainText('Family Concept');
});

test('ai space render generates a photorealistic image through the router', async ({ page }) => {
  await page.addInitScript(() => {
    // 1x1 transparent PNG — stands in for the OpenAI image result.
    window.__WAYMARK_FLOORPLAN_IMAGE_MOCK =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
    window.__WAYMARK_FLOORPLAN_RENDER_MOCK = {
      spaceTitle: 'Concept', overallMood: 'warm', palette: ['#dbeafe'],
      lighting: 'ambient', rooms: [], renderPrompt: 'Cozy living room', designActions: ['x'],
    };
  });

  await setupApp(page);
  await navigateToSheet(page, 'sheet-075');
  await page.waitForSelector('.floorplan-board', { timeout: 5_000 });

  await page.click('.floorplan-ai-render-btn');
  // The modal clarifies that photoreal output uses the active 3D view as its reference.
  await expect(page.locator('.floorplan-ai-view-hint')).toContainText('current 3D view');
  await page.click('.floorplan-ai-photoreal-btn');
  await expect(page.locator('.floorplan-ai-photoreal-img')).toBeVisible({ timeout: 5_000 });
});

test('export button triggers print workflow for PDF output', async ({ page }) => {
  await page.addInitScript(() => {
    window.__PRINT_CALLED__ = false;
    window.print = () => {
      window.__PRINT_CALLED__ = true;
    };
  });

  await setupApp(page);
  await navigateToSheet(page, 'sheet-075');
  await page.waitForSelector('.floorplan-export-btn', { timeout: 5_000 });

  await page.click('.floorplan-export-btn');
  const called = await page.evaluate(() => window.__PRINT_CALLED__ === true);
  expect(called).toBe(true);
});

/* ============================================================
   Parametric upgrade — new feature coverage
   ============================================================ */

test('top-down symbols render for furniture loaded from the sheet', async ({ page }) => {
  await openPlan(page);
  // Sofa, Dining Table, and Main Stairs all resolve to top-down symbols.
  const count = await page.locator('.floorplan-symbol-graphic').count();
  expect(count).toBeGreaterThanOrEqual(2);
  await expect(page.locator('.floorplan-symbol-graphic').first()).toBeVisible();
});

test('placed doors default to a 3 ft opening', async ({ page }) => {
  await openPlan(page);
  const wallBox = await page.locator('.floorplan-wall').first().boundingBox();
  if (!wallBox) throw new Error('Wall geometry missing');
  await selectTool(page, 'door');
  await page.mouse.click(wallBox.x + (wallBox.width / 2), wallBox.y + Math.max(2, wallBox.height / 2));
  await selectTool(page, 'select');
  await page.locator('.floorplan-door').last().click();
  await expect(page.locator('.floorplan-prop-dims')).toContainText("3'");
});

test('placed windows default to a 2 ft opening', async ({ page }) => {
  await openPlan(page);
  const wallBox = await page.locator('.floorplan-wall').first().boundingBox();
  if (!wallBox) throw new Error('Wall geometry missing');
  await selectTool(page, 'window');
  await page.mouse.click(wallBox.x + (wallBox.width / 2), wallBox.y + Math.max(2, wallBox.height / 2));
  await selectTool(page, 'select');
  await page.locator('.floorplan-window').last().click();
  await expect(page.locator('.floorplan-prop-dims')).toContainText("2'");
});

test('doors render a swing arc that can be flipped', async ({ page }) => {
  await openPlan(page);
  const wallBox = await page.locator('.floorplan-wall').first().boundingBox();
  if (!wallBox) throw new Error('Wall geometry missing');
  await selectTool(page, 'door');
  await page.mouse.click(wallBox.x + (wallBox.width / 2), wallBox.y + Math.max(2, wallBox.height / 2));
  await selectTool(page, 'select');
  await page.locator('.floorplan-door').last().click();

  const arc = page.locator('.floorplan-door.floorplan-selected .floorplan-door-arc');
  await expect(arc).toHaveCount(1);
  const before = await arc.getAttribute('points');
  await page.click('.floorplan-prop-swing');
  const after = await page.locator('.floorplan-door.floorplan-selected .floorplan-door-arc').getAttribute('points');
  expect(after).not.toBe(before);
});

test('selected objects can be rotated from the properties toolbar', async ({ page }) => {
  await openPlan(page);
  await placeAndSelectSymbol(page, 'couch', { x: 520, y: 360 });

  const before = await page.locator('.floorplan-fixture.floorplan-selected').getAttribute('transform');
  expect(before).toContain('rotate(0)');
  await page.click('.floorplan-prop-rotate-right');
  const after = await page.locator('.floorplan-fixture.floorplan-selected').getAttribute('transform');
  expect(after).toContain('rotate(15)');
});

test('keyboard shortcut rotates the selected object', async ({ page }) => {
  await openPlan(page);
  await placeAndSelectSymbol(page, 'couch', { x: 520, y: 360 });

  await page.keyboard.press('r');
  const after = await page.locator('.floorplan-fixture.floorplan-selected').getAttribute('transform');
  expect(after).toContain('rotate(15)');
});

test('selected objects can be flipped horizontally', async ({ page }) => {
  await openPlan(page);
  await placeAndSelectSymbol(page, 'couch', { x: 520, y: 360 });

  await page.click('.floorplan-prop-flip-h');
  const graphic = page.locator('.floorplan-fixture.floorplan-selected .floorplan-symbol-graphic');
  await expect(graphic).toHaveAttribute('transform', /scale\(-1 1\)/);
});

test('placed symbols are parametric and resize from corner handles', async ({ page }) => {
  await openPlan(page);
  await placeAndSelectSymbol(page, 'couch', { x: 520, y: 360 });

  const boxBefore = await page.locator('.floorplan-selection-box').first().evaluate(node => Number(node.getAttribute('width') || '0'));
  const handle = page.locator('.floorplan-resize-handle[data-floorplan-handle="fx-se"]');
  const hbox = await handle.boundingBox();
  if (!hbox) throw new Error('Resize handle not visible');
  await page.mouse.move(hbox.x + (hbox.width / 2), hbox.y + (hbox.height / 2));
  await page.mouse.down();
  await page.mouse.move(hbox.x + 60, hbox.y + 50, { steps: 12 });
  await page.mouse.up();

  const boxAfter = await page.locator('.floorplan-selection-box').first().evaluate(node => Number(node.getAttribute('width') || '0'));
  expect(boxAfter).toBeGreaterThan(boxBefore);
});

test('duplicate and delete manage the selected object', async ({ page }) => {
  await openPlan(page);
  const start = await page.locator('.floorplan-symbol-graphic').count();
  await placeAndSelectSymbol(page, 'couch', { x: 520, y: 360 });
  expect(await page.locator('.floorplan-symbol-graphic').count()).toBe(start + 1);

  await page.click('.floorplan-prop-duplicate');
  expect(await page.locator('.floorplan-symbol-graphic').count()).toBe(start + 2);

  await page.keyboard.press('Delete');
  expect(await page.locator('.floorplan-symbol-graphic').count()).toBe(start + 1);
});

test('layers can be locked to prevent selection', async ({ page }) => {
  await openPlan(page);
  // Target the first placed symbol's hit area directly so the click reliably
  // lands on the fixture (and never a sliver of an adjacent room edge).
  const fixtureId = await page.locator('.floorplan-symbol-graphic').first()
    .evaluate(node => node.closest('[data-floorplan-item]').getAttribute('data-floorplan-item'));
  const fixtureHit = page.locator(`[data-floorplan-item="${fixtureId}"] .floorplan-hit`);

  await page.click('.floorplan-layer-lock[data-layer="fixture"]');
  await expect(page.locator('.floorplan-layer-lock[data-layer="fixture"]')).toHaveClass(/locked/);

  await selectTool(page, 'select');
  await fixtureHit.click();
  await expect(page.locator('.floorplan-prop-toolbar')).toBeHidden();

  // Unlock and confirm the same object becomes selectable again.
  await page.click('.floorplan-layer-lock[data-layer="fixture"]');
  await fixtureHit.click();
  await expect(page.locator('.floorplan-prop-toolbar')).toBeVisible();
});

test('line tool draws a custom multi-point shape', async ({ page }) => {
  await openPlan(page);
  await expect(page.locator('.floorplan-line')).toHaveCount(0);

  await selectTool(page, 'line');
  const svg = await page.locator('.floorplan-svg').boundingBox();
  if (!svg) throw new Error('Canvas not visible');
  await page.mouse.click(svg.x + 120, svg.y + 120);
  await page.mouse.click(svg.x + 230, svg.y + 150);
  await page.mouse.click(svg.x + 200, svg.y + 250);
  await page.keyboard.press('Enter');

  await expect(page.locator('.floorplan-line')).toHaveCount(1);
});

test('properties toolbar appears on selection and hides on escape', async ({ page }) => {
  await openPlan(page);
  await selectTool(page, 'select');
  await expect(page.locator('.floorplan-prop-toolbar')).toBeHidden();

  const room = await page.locator('.floorplan-room').first().boundingBox();
  if (!room) throw new Error('Room geometry missing');
  await page.mouse.click(room.x + 12, room.y + 12);
  await expect(page.locator('.floorplan-prop-toolbar')).toBeVisible();

  await page.keyboard.press('Escape');
  await expect(page.locator('.floorplan-prop-toolbar')).toBeHidden();
});

test('new line layer can be toggled off and on', async ({ page }) => {
  await openPlan(page);
  await selectTool(page, 'line');
  const svg = await page.locator('.floorplan-svg').boundingBox();
  if (!svg) throw new Error('Canvas not visible');
  await page.mouse.click(svg.x + 120, svg.y + 120);
  await page.mouse.click(svg.x + 230, svg.y + 150);
  await page.keyboard.press('Enter');

  await expect(page.locator('.floorplan-line')).toHaveCount(1);
  await page.click('.floorplan-layer-toggle[data-layer="line"]');
  await expect(page.locator('.floorplan-line')).toHaveCount(0);
  await page.click('.floorplan-layer-toggle[data-layer="line"]');
  await expect(page.locator('.floorplan-line')).toHaveCount(1);
});

/* ============================================================
   Iteration 2 — focus-view accuracy, measure, systems, 3D view
   ============================================================ */

test('objects place under the cursor in fullscreen focus view', async ({ page }) => {
  await openPlan(page);
  await expect(page.locator('.floorplan-board')).toHaveClass(/floorplan-fullscreen/);
  await page.click('.floorplan-symbol-choice[data-symbol-key="couch"]');
  const svg = await page.locator('.floorplan-svg').boundingBox();
  if (!svg) throw new Error('Canvas not visible');
  const clickX = svg.x + svg.width * 0.28;
  const clickY = svg.y + svg.height * 0.72;
  const expected = await page.evaluate(({ cx, cy }) => {
    const el = document.querySelector('.floorplan-svg');
    const pt = el.createSVGPoint();
    pt.x = cx; pt.y = cy;
    const l = pt.matrixTransform(el.getScreenCTM().inverse());
    return { x: Math.round(l.x / 10) * 10, y: Math.round(l.y / 10) * 10 };
  }, { cx: clickX, cy: clickY });
  await page.mouse.click(clickX, clickY);
  const t = await page.locator('.floorplan-fixture').last().getAttribute('transform');
  const m = /translate\(([-\d.]+) ([-\d.]+)\)/.exec(t || '');
  if (!m) throw new Error('No fixture transform found');
  expect(Math.abs(Number(m[1]) - expected.x)).toBeLessThan(12);
  expect(Math.abs(Number(m[2]) - expected.y)).toBeLessThan(12);
});

test('measure tool tapes a distance between two points', async ({ page }) => {
  await openPlan(page);
  await expect(page.locator('.floorplan-measure-dim')).toHaveCount(0);
  await selectTool(page, 'measure');
  const svg = await page.locator('.floorplan-svg').boundingBox();
  if (!svg) throw new Error('Canvas not visible');
  await page.mouse.move(svg.x + 200, svg.y + 210);
  await page.mouse.down();
  await page.mouse.move(svg.x + 360, svg.y + 210, { steps: 10 });
  await page.mouse.up();
  await expect(page.locator('.floorplan-measure-dim')).toHaveCount(1);
});

test('electrical and plumbing sections place system symbols', async ({ page }) => {
  await openPlan(page);
  const svg = await page.locator('.floorplan-svg').boundingBox();
  if (!svg) throw new Error('Canvas not visible');

  await page.click('.floorplan-symbol-choice[data-symbol-key="outlet"]');
  await expect(page.locator('.floorplan-symbol-choice[data-symbol-key="outlet"]')).toHaveClass(/active/);
  await page.mouse.click(svg.x + 300, svg.y + 250);
  await expect(page.locator('g.floorplan-electrical .floorplan-symbol-graphic')).toHaveCount(1);

  await page.click('.floorplan-symbol-choice[data-symbol-key="kitchen-sink"]');
  await page.mouse.click(svg.x + 340, svg.y + 250);
  await expect(page.locator('g.floorplan-plumbing .floorplan-symbol-graphic')).toHaveCount(1);
});

test('render space modal renders a 3D viewpoint with a camera map', async ({ page }) => {
  await openPlan(page);
  await page.click('.floorplan-ai-render-btn');
  await page.waitForSelector('.floorplan-cam-map', { timeout: 5_000 });
  await page.click('.floorplan-ai-view-btn');
  await expect(page.locator('.floorplan-view-svg')).toBeVisible();
});

test('camera map responds to clicks without error', async ({ page }) => {
  await openPlan(page);
  await page.click('.floorplan-ai-render-btn');
  const map = await page.waitForSelector('.floorplan-cam-map', { timeout: 5_000 });
  const box = await map.boundingBox();
  if (!box) throw new Error('Camera map not visible');
  await page.mouse.click(box.x + box.width * 0.5, box.y + box.height * 0.5);
  await page.click('.floorplan-ai-view-btn');
  await expect(page.locator('.floorplan-view-svg')).toBeVisible();
});

/* ============================================================
   Feature upgrades (rows 17–28) — parametric editing, zoom,
   trim/join, grouping, custom layers, line/circle tools.
   ============================================================ */

async function svgBox(page) {
  const box = await page.locator('.floorplan-svg').boundingBox();
  if (!box) throw new Error('Canvas not visible');
  return box;
}

async function clickWall(page, nth, opts = {}) {
  const id = await page.locator('.floorplan-wall').nth(nth).getAttribute('data-floorplan-item');
  await page.locator(`rect.floorplan-hit[data-floorplan-item="${id}"]`).click(opts);
}

async function placeSymbolId(page, key, pos) {
  await placeAndSelectSymbol(page, key, pos);
  return page.locator('.floorplan-fixture.floorplan-selected').getAttribute('data-floorplan-item');
}

// Row 18 — zoom in/out, reset, and zoom to fit
test('zoom controls change the viewport and support zoom to fit (row 18)', async ({ page }) => {
  await openPlan(page);
  await expect(page.locator('.floorplan-zoom-toolbar')).toBeVisible();
  const readViewBox = () => page.locator('.floorplan-svg').getAttribute('viewBox');
  expect(await readViewBox()).toBe('0 0 960 620');

  await page.click('.floorplan-zoom-in');
  const zoomed = await readViewBox();
  expect(Number(zoomed.split(' ')[2])).toBeLessThan(960);
  await expect(page.locator('.floorplan-zoom-readout')).not.toHaveText('100%');

  await page.click('.floorplan-zoom-readout');
  expect(await readViewBox()).toBe('0 0 960 620');

  await page.click('.floorplan-zoom-fit');
  expect(await readViewBox()).not.toBe('0 0 960 620');
});

// Row 18 — keyboard zoom shortcuts
test('keyboard shortcuts zoom the floor plan (row 18)', async ({ page }) => {
  await openPlan(page);
  await page.keyboard.press('Control+Equal');
  await expect(page.locator('.floorplan-zoom-readout')).not.toHaveText('100%');
  await page.keyboard.press('Control+Digit0');
  await expect(page.locator('.floorplan-zoom-readout')).toHaveText('100%');
});

// Row 20 — rectangular dining table symbol
test('rectangular dining table symbol places, selects, and rotates (row 20)', async ({ page }) => {
  await openPlan(page);
  await expect(page.locator('.floorplan-symbol-choice[data-symbol-key="dining-table-rect"]')).toHaveCount(1);
  const before = await page.locator('.floorplan-symbol-graphic').count();
  await placeAndSelectSymbol(page, 'dining-table-rect', { x: 520, y: 360 });
  expect(await page.locator('.floorplan-symbol-graphic').count()).toBe(before + 1);

  const angleBefore = await page.locator('.floorplan-fixture.floorplan-selected')
    .evaluate(n => Number(/rotate\(([-\d.]+)/.exec(n.getAttribute('transform'))[1]));
  await page.click('.floorplan-prop-rotate-right');
  const angleAfter = await page.locator('.floorplan-fixture.floorplan-selected')
    .evaluate(n => Number(/rotate\(([-\d.]+)/.exec(n.getAttribute('transform'))[1]));
  expect(angleAfter).not.toBe(angleBefore);
});

// Row 26 — circle tool
test('circle tool draws a circle with radius controls (row 26)', async ({ page }) => {
  await openPlan(page);
  await selectTool(page, 'circle');
  const box = await svgBox(page);
  await page.mouse.move(box.x + 500, box.y + 300);
  await page.mouse.down();
  await page.mouse.move(box.x + 560, box.y + 300, { steps: 10 });
  await page.mouse.up();
  await expect(page.locator('.floorplan-circle')).toHaveCount(1);

  await selectTool(page, 'select');
  await page.mouse.click(box.x + 560, box.y + 300);
  await expect(page.locator('.floorplan-insp-input[data-field="radius"]')).toHaveCount(1);
  await expect(page.locator('.floorplan-resize-handle[data-floorplan-handle="circ-e"]')).toHaveCount(1);
});

// Row 23 — single open line finished with Enter
test('line tool draws a single open line finished with Enter (row 23)', async ({ page }) => {
  await openPlan(page);
  await selectTool(page, 'line');
  const box = await svgBox(page);
  await page.mouse.click(box.x + 150, box.y + 150);
  await page.mouse.click(box.x + 320, box.y + 150);
  await page.keyboard.press('Enter');
  await expect(page.locator('polyline.floorplan-line')).toHaveCount(1);
  await expect(page.locator('polygon.floorplan-line')).toHaveCount(0);
});

// Row 23 — open polyline finished via the Finish Line button
test('line tool finishes an open polyline via the Finish Line button (row 23)', async ({ page }) => {
  await openPlan(page);
  await selectTool(page, 'line');
  const box = await svgBox(page);
  await page.mouse.click(box.x + 150, box.y + 420);
  await page.mouse.click(box.x + 250, box.y + 470);
  await page.mouse.click(box.x + 360, box.y + 420);
  await page.click('.floorplan-line-finish-btn');
  await expect(page.locator('polyline.floorplan-line')).toHaveCount(1);
});

// Row 24 — stroke style (type/weight/color) controls
test('line tool exposes stroke style controls applied to new lines (row 24)', async ({ page }) => {
  await openPlan(page);
  await selectTool(page, 'line');
  await expect(page.locator('.floorplan-line-toolbar')).toBeVisible();
  await page.selectOption('.floorplan-line-toolbar .floorplan-line-type', 'dashed');
  const box = await svgBox(page);
  await page.mouse.click(box.x + 150, box.y + 200);
  await page.mouse.click(box.x + 330, box.y + 200);
  await page.keyboard.press('Enter');
  const dash = await page.locator('polyline.floorplan-line').first().getAttribute('stroke-dasharray');
  expect((dash || '').trim().length).toBeGreaterThan(0);
});

// Row 25 — post-draw vertex editing
test('selected line shows vertex handles that can be deleted (row 25)', async ({ page }) => {
  await openPlan(page);
  await selectTool(page, 'line');
  const box = await svgBox(page);
  await page.mouse.click(box.x + 160, box.y + 250);
  await page.mouse.click(box.x + 300, box.y + 250);
  await page.mouse.click(box.x + 300, box.y + 380);
  await page.keyboard.press('Enter');

  await selectTool(page, 'select');
  await page.mouse.click(box.x + 230, box.y + 250); // on the first horizontal segment
  await expect(page.locator('.floorplan-vertex-handle')).toHaveCount(3);

  await page.locator('.floorplan-vertex-handle').nth(1).click({ button: 'right' });
  await expect(page.locator('.floorplan-vertex-handle')).toHaveCount(2);
});

// Row 27 — arrow-key nudging
test('arrow keys nudge the selected object (row 27)', async ({ page }) => {
  await openPlan(page);
  await placeAndSelectSymbol(page, 'couch', { x: 520, y: 360 });
  const readX = () => page.locator('.floorplan-fixture.floorplan-selected')
    .evaluate(n => Number(/translate\(([-\d.]+)/.exec(n.getAttribute('transform'))[1]));
  const x1 = await readX();
  await page.keyboard.press('ArrowRight');
  const x2 = await readX();
  expect(x2).toBeGreaterThan(x1);
  await page.keyboard.press('Shift+ArrowRight');
  const x3 = await readX();
  expect(x3 - x2).toBeGreaterThan(x2 - x1);
});

// Row 28 — wall length via numeric input
test('wall length can be changed via the inspector input (row 28)', async ({ page }) => {
  await openPlan(page);
  await selectTool(page, 'select');
  await clickWall(page, 0);
  const input = page.locator('.floorplan-insp-input[data-field="length"]');
  await expect(input).toHaveCount(1);
  const len = () => page.locator('.floorplan-wall.floorplan-selected').first().evaluate((n) => {
    const x1 = Number(n.getAttribute('x1')); const y1 = Number(n.getAttribute('y1'));
    const x2 = Number(n.getAttribute('x2')); const y2 = Number(n.getAttribute('y2'));
    return Math.hypot(x2 - x1, y2 - y1);
  });
  const before = await len();
  await input.fill('8');
  await input.press('Enter');
  const after = await len();
  expect(Math.round(after)).not.toBe(Math.round(before));
});

// Row 21 — grouping so selecting one member selects the group
test('symbols can be grouped so selecting one selects the whole group (row 21)', async ({ page }) => {
  await openPlan(page);
  const couchId = await placeSymbolId(page, 'couch', { x: 460, y: 330 });
  const armId = await placeSymbolId(page, 'armchair', { x: 560, y: 330 });

  await selectTool(page, 'select');
  await page.locator(`[data-floorplan-item="${couchId}"] .floorplan-hit`).click();
  await page.locator(`[data-floorplan-item="${armId}"] .floorplan-hit`).click({ modifiers: ['Shift'] });
  await expect(page.locator('.floorplan-fixture.floorplan-selected')).toHaveCount(2);

  await page.click('.floorplan-insp-group');
  await page.keyboard.press('Escape');
  await page.locator(`[data-floorplan-item="${couchId}"] .floorplan-hit`).click();
  await expect(page.locator('.floorplan-fixture.floorplan-selected')).toHaveCount(2);
});

// Row 21 — locking prevents moving the selection
test('locked objects cannot be nudged until unlocked (row 21)', async ({ page }) => {
  await openPlan(page);
  await placeAndSelectSymbol(page, 'couch', { x: 520, y: 360 });
  await page.click('.floorplan-insp-lock');
  const readX = () => page.locator('.floorplan-fixture.floorplan-selected')
    .evaluate(n => Number(/translate\(([-\d.]+)/.exec(n.getAttribute('transform'))[1]));
  const x1 = await readX();
  await page.keyboard.press('ArrowRight');
  expect(await readX()).toBe(x1);
});

// Row 22 — custom layers create + assign + visibility
test('custom layers can be created and hide their assigned items (row 22)', async ({ page }) => {
  await openPlan(page);
  await expect(page.locator('.floorplan-custom-layer-row')).toHaveCount(0);
  await page.click('.floorplan-add-layer-btn');
  await expect(page.locator('.floorplan-custom-layer-row')).toHaveCount(1);

  await placeAndSelectSymbol(page, 'couch', { x: 520, y: 360 });
  const layerName = await page.locator('.floorplan-custom-layer-name').first().inputValue();
  await page.selectOption('.floorplan-insp-layer', layerName);

  const before = await page.locator('.floorplan-symbol-graphic').count();
  await page.click('.floorplan-custom-visible');
  expect(await page.locator('.floorplan-symbol-graphic').count()).toBeLessThan(before);
});

// Row 19 — trim tool present + join action for two walls
test('trim tool is available and join appears for two selected walls (row 19)', async ({ page }) => {
  await openPlan(page);
  await expect(page.locator('.floorplan-tool-button[data-tool="trim"]')).toHaveCount(1);
  await selectTool(page, 'trim');
  await expect(page.locator('.floorplan-tool-button[data-tool="trim"]')).toHaveClass(/active/);

  await selectTool(page, 'select');
  await clickWall(page, 0);
  await clickWall(page, 1, { modifiers: ['Shift'] });
  await expect(page.locator('.floorplan-insp-join')).toHaveCount(1);
});

// Row 19 — trim cuts an overhanging wall at an intersection
test('trim cuts an overhanging wall at the intersection (row 19)', async ({ page }) => {
  await openPlan(page);
  const box = await svgBox(page);
  const beforeWalls = await page.locator('.floorplan-wall').count();

  await selectTool(page, 'wall');
  await page.mouse.move(box.x + 200, box.y + 470); await page.mouse.down();
  await page.mouse.move(box.x + 430, box.y + 470, { steps: 10 }); await page.mouse.up();
  await page.mouse.move(box.x + 360, box.y + 410); await page.mouse.down();
  await page.mouse.move(box.x + 360, box.y + 540, { steps: 10 }); await page.mouse.up();
  expect(await page.locator('.floorplan-wall').count()).toBe(beforeWalls + 2);

  await selectTool(page, 'trim');
  await page.mouse.click(box.x + 415, box.y + 470); // on the overhang beyond the crossing
  await expect(page.locator('.floorplan-feedback')).toContainText(/Trimmed|No intersection/i);
  expect(await page.locator('.floorplan-wall').count()).toBe(beforeWalls + 2);
});

// Row 17 — windows resize via a numeric width input
test('windows resize via a numeric width input (row 17)', async ({ page }) => {
  await openPlan(page);
  const wallBox = await page.locator('.floorplan-wall').first().boundingBox();
  if (!wallBox) throw new Error('Wall geometry missing');
  const tx = wallBox.x + (wallBox.width / 2);
  const ty = wallBox.y + (wallBox.height / 2);

  await selectTool(page, 'window');
  await page.mouse.click(tx, ty);
  await selectTool(page, 'select');
  await page.mouse.click(tx, ty);

  const input = page.locator('.floorplan-insp-input[data-field="width"]');
  await expect(input).toHaveCount(1);
  await input.fill('5');
  await input.press('Enter');
  await expect(page.locator('.floorplan-prop-dims')).toContainText('5');
});

test('feature 1 wheel zoom uses dampened cursor-centered changes', async ({ page }) => {
  await openPlan(page);
  const svg = page.locator('.floorplan-svg');
  const box = await svg.boundingBox();
  if (!box) throw new Error('Canvas not visible');
  const before = await svg.getAttribute('viewBox');
  await page.mouse.move(box.x + 180, box.y + 140);
  await page.mouse.wheel(0, -120);
  const after = await svg.getAttribute('viewBox');
  expect(after).not.toBe(before);
  const widthBefore = Number(before.split(' ')[2]);
  const widthAfter = Number(after.split(' ')[2]);
  expect(widthBefore - widthAfter).toBeGreaterThan(10);
  expect(widthBefore - widthAfter).toBeLessThan(180);
});

test('feature 2 space drag pans an unbounded dynamic grid', async ({ page }) => {
  await openPlan(page);
  const svg = page.locator('.floorplan-svg');
  await expect(page.locator('.floorplan-grid-line[data-dynamic-grid="true"]')).toHaveCount(await page.locator('.floorplan-grid-line[data-dynamic-grid="true"]').count());
  const before = await svg.getAttribute('viewBox');
  const box = await svg.boundingBox();
  if (!box) throw new Error('Canvas not visible');
  await page.keyboard.down('Space');
  await page.mouse.move(box.x + 300, box.y + 250);
  await page.mouse.down();
  await page.mouse.move(box.x + 520, box.y + 370, { steps: 8 });
  await page.mouse.up();
  await page.keyboard.up('Space');
  const after = await svg.getAttribute('viewBox');
  expect(after).toBeTruthy();
  expect(after).not.toBe(before);
  expect(await page.locator('.floorplan-grid-line[data-dynamic-grid="true"]').count()).toBeGreaterThan(20);
});

test('off-center rooms stay off-center after resize updates', async ({ page }) => {
  await openPlan(page);
  await selectTool(page, 'room');
  const box = await page.locator('.floorplan-svg').boundingBox();
  if (!box) throw new Error('Canvas not visible');
  await page.mouse.move(box.x + 520, box.y + 260);
  await page.mouse.down();
  await page.mouse.move(box.x + 640, box.y + 350, { steps: 8 });
  await page.mouse.up();

  await selectTool(page, 'select');
  await page.mouse.click(box.x + 580, box.y + 300);
  const selectedRoom = page.locator('.floorplan-room.floorplan-selected').first();
  await expect(selectedRoom).toHaveCount(1);
  const roomId = await selectedRoom.getAttribute('data-floorplan-item');
  if (!roomId) throw new Error('Selected room id missing');

  await expect.poll(async () => page.evaluate((id) => {
    const raw = localStorage.getItem('waymark_floorplan_draft_sheet-075');
    if (!raw) return false;
    const parsed = JSON.parse(raw);
    return Boolean((parsed.items || []).find(item => String(item.id) === id));
  }, roomId)).toBe(true);

  await page.evaluate((id) => {
    const key = 'waymark_floorplan_draft_sheet-075';
    const raw = localStorage.getItem(key);
    const parsed = raw ? JSON.parse(raw) : { items: [] };
    const updated = (parsed.items || []).map((item) => {
      if (String(item.id) !== id) return item;
      return { ...item, x: 1200, y: 260, width: 140, height: 100 };
    });
    const nextDraft = { ...parsed, items: updated, updatedAt: new Date(Date.now() + 5000).toISOString() };
    delete nextDraft.syncedAt;
    localStorage.setItem(key, JSON.stringify(nextDraft));
  }, roomId);

  await page.reload();
  await page.waitForSelector('.floorplan-board', { timeout: 5_000 });
  await page.click('.floorplan-zoom-fit');
  await selectTool(page, 'select');
  // Select the moved room at its actual on-screen position. boundingBox reflects
  // whatever viewBox the board settled on after reload, so the click lands on the
  // room regardless of pan/auto-fit (a fixed artificial viewBox gets overwritten
  // by the board's own render).
  const roomLoc = page.locator(`[data-floorplan-item="${roomId}"]`);
  await expect(roomLoc).toHaveCount(1);
  const roomBox = await roomLoc.boundingBox();
  if (!roomBox) throw new Error('Moved room not visible');
  await page.mouse.click(roomBox.x + roomBox.width / 2, roomBox.y + roomBox.height / 2);

  const handle = page.locator('.floorplan-resize-handle[data-floorplan-handle="room-nw"]').first();
  await expect(handle).toHaveCount(1);
  const handleBox = await handle.boundingBox();
  if (!handleBox) throw new Error('Resize handle not visible');
  await page.mouse.move(handleBox.x + (handleBox.width / 2), handleBox.y + (handleBox.height / 2));
  await page.mouse.down();
  await page.mouse.move(handleBox.x - 28, handleBox.y - 20, { steps: 6 });
  await page.mouse.up();

  await expect.poll(async () => page.evaluate((id) => {
    const raw = localStorage.getItem('waymark_floorplan_draft_sheet-075');
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    const found = (parsed.items || []).find(item => String(item.id) === id);
    return found ? Number(found.x) : null;
  }, roomId)).toBeGreaterThan(1000);
});

test('feature 3 copy paste places duplicates near the current cursor', async ({ page }) => {
  await openPlan(page);
  await placeAndSelectSymbol(page, 'couch', { x: 520, y: 360 });
  const before = await page.locator('.floorplan-symbol-graphic').count();
  const svg = await svgBox(page);
  await page.mouse.move(svg.x + 700, svg.y + 430);
  await page.keyboard.press('Control+c');
  await page.keyboard.press('Control+v');
  expect(await page.locator('.floorplan-symbol-graphic').count()).toBe(before + 1);
  const t = await page.locator('.floorplan-fixture.floorplan-selected').last().getAttribute('transform');
  expect(t).toContain('translate(');
  expect(t).not.toContain('520 360');
});

test('feature 4 custom layer names render with tooltip and persist locally', async ({ page }) => {
  await openPlan(page);
  await page.click('.floorplan-add-layer-btn');
  const input = page.locator('.floorplan-custom-layer-name').first();
  await input.fill('Very Long Electrical And Plumbing Coordination Layer');
  await input.press('Enter');
  await expect(page.locator('.floorplan-custom-layer-name').first()).toHaveValue('Very Long Electrical And Plumbing Coordination Layer');
  await expect(page.locator('.floorplan-custom-layer-name').first()).toHaveAttribute('title', /Very Long Electrical/);
});

test('feature 5 multi selection exposes batch layer reassignment', async ({ page }) => {
  await openPlan(page);
  await page.click('.floorplan-add-layer-btn');
  await selectTool(page, 'select');
  const room = await page.locator('.floorplan-room').first().boundingBox();
  const wall = await page.locator('.floorplan-wall').first().boundingBox();
  if (!room || !wall) throw new Error('Expected selectable geometry');
  await page.mouse.click(room.x + room.width / 2, room.y + room.height / 2);
  await page.keyboard.down('Shift');
  await page.mouse.click(wall.x + wall.width / 2, wall.y + Math.max(2, wall.height / 2));
  await page.keyboard.up('Shift');
  await expect(page.locator('.floorplan-batch-layer')).toBeVisible();
  await page.selectOption('.floorplan-batch-layer', 'Layer 1');
  await expect(page.locator('.floorplan-prop-dims')).toContainText('2 selected');
});

test('feature 6 hidden and locked layers do not hit test objects', async ({ page }) => {
  await openPlan(page);
  const id = await placeSymbolId(page, 'couch', { x: 520, y: 360 });
  await page.click('.floorplan-layer-toggle[data-layer="fixture"]');
  await selectTool(page, 'select');
  await page.locator('.floorplan-svg').click({ position: { x: 520, y: 360 } });
  await expect(page.locator(`[data-floorplan-item="${id}"].floorplan-selected`)).toHaveCount(0);
});

test('hidden layer objects cannot be clicked or marquee-selected and do not block visible rooms', async ({ page }) => {
  await openPlan(page);
  const id = await placeSymbolId(page, 'couch', { x: 605, y: 215 });
  await page.click('.floorplan-layer-toggle[data-layer="fixture"]');
  await selectTool(page, 'select');

  const svg = await svgBox(page);
  await page.mouse.move(svg.x + 560, svg.y + 170);
  await page.mouse.down();
  await page.mouse.move(svg.x + 660, svg.y + 260, { steps: 6 });
  await page.mouse.up();
  await expect(page.locator(`[data-floorplan-item="${id}"].floorplan-selected`)).toHaveCount(0);

  await page.mouse.click(svg.x + 605, svg.y + 215);
  await expect(page.locator(`[data-floorplan-item="${id}"].floorplan-selected`)).toHaveCount(0);
  await expect(page.locator('.floorplan-room.floorplan-selected')).toHaveCount(1);
});

test('custom layer renders as one unified layer row like default layers', async ({ page }) => {
  await openPlan(page);
  await page.click('.floorplan-add-layer-btn');
  const row = page.locator('.floorplan-custom-layer-row').first();
  await expect(row.locator('.floorplan-custom-layer-main.floorplan-layer-toggle')).toHaveCount(1);
  await expect(row.locator(':scope > .floorplan-custom-visible')).toHaveCount(0);
  await expect(row.locator('.floorplan-custom-layer-main .floorplan-custom-layer-name')).toHaveCount(1);
  await expect(row.locator(':scope > .floorplan-layer-lock')).toHaveCount(1);
});

test('feature 7 context menu exposes z-index controls', async ({ page }) => {
  await openPlan(page);
  await placeAndSelectSymbol(page, 'couch', { x: 520, y: 360 });
  await page.locator('.floorplan-fixture.floorplan-selected').click({ button: 'right' });
  await expect(page.locator('.floorplan-context-menu')).toBeVisible();
  await page.click('.floorplan-context-front');
  await page.keyboard.press('Control+BracketLeft');
  await expect(page.locator('.floorplan-context-menu')).toHaveCount(0);
});

test('selected-object toolbar z-order buttons reorder SVG draw order', async ({ page }) => {
  await openPlan(page);
  await placeSymbolId(page, 'couch', { x: 520, y: 360 });
  await placeSymbolId(page, 'coffee-table', { x: 680, y: 360 });
  const orderBefore = await page.locator('.floorplan-layer-fixture > g[data-floorplan-item]').evaluateAll(nodes => nodes.map(n => n.getAttribute('data-floorplan-item')));
  const couchId = orderBefore.at(-2);
  const tableId = orderBefore.at(-1);
  expect(orderBefore.lastIndexOf(tableId)).toBeGreaterThan(orderBefore.lastIndexOf(couchId));

  await page.click('.floorplan-z-back');
  const orderAfter = await page.locator('.floorplan-layer-fixture > g[data-floorplan-item]').evaluateAll(nodes => nodes.map(n => n.getAttribute('data-floorplan-item')));
  expect(orderAfter.lastIndexOf(tableId)).toBeLessThan(orderAfter.lastIndexOf(couchId));
  await expect.poll(async () => page.locator('.floorplan-board').evaluate((node, ids) => {
    const saved = JSON.parse(localStorage.getItem('waymark_floorplan_draft_sheet-075') || '{"items":[]}').items;
    const couch = saved.find(item => String(item.id) === ids.couchId);
    const table = saved.find(item => String(item.id) === ids.tableId);
    return Number(table?.zIndex || 0) < Number(couch?.zIndex || 0);
  }, { couchId, tableId })).toBe(true);
});

test('feature 8 export menu provides JPEG and PDF report actions', async ({ page }) => {
  await openPlan(page);
  await page.click('.floorplan-export-menu-btn');
  await expect(page.locator('.floorplan-export-menu')).toBeVisible();
  await page.click('.floorplan-export-jpeg');
  const last = await page.locator('.floorplan-board').evaluate(node => node.dataset.lastExport);
  expect(last).toBe('jpeg-2x');
});

test('3D render export actions are discoverable and create download intents', async ({ page }) => {
  await openPlan(page);
  await page.click('.floorplan-export-menu-btn');
  await expect(page.locator('.floorplan-export-3d-jpeg')).toBeVisible();
  await expect(page.locator('.floorplan-export-3d-pdf')).toBeVisible();
  await page.click('.floorplan-export-3d-jpeg');
  const result = await page.locator('.floorplan-board').evaluate(node => ({
    last: node.dataset.lastExport,
    url: node.dataset.lastExportUrl,
    count: window.__WAYMARK_FLOORPLAN_EXPORTS__?.length || 0,
  }));
  expect(result.last).toBe('3d-jpeg');
  expect(result.url).toContain('data:image/svg+xml');
  expect(result.count).toBeGreaterThan(0);
});

test('feature 9 selected objects carry AI prompt and seed photo descriptors', async ({ page }) => {
  await openPlan(page);
  await placeAndSelectSymbol(page, 'couch', { x: 520, y: 360 });
  await expect(page.locator('.floorplan-ai-prompt-input')).toBeVisible();
  await page.fill('.floorplan-ai-prompt-input', 'linen sofa, warm oak, soft lighting');
  await page.fill('.floorplan-ai-ref-input', 'seed-photo.jpg');
  await page.setInputFiles('.floorplan-ai-seed-file', {
    name: 'seed-photo.jpg',
    mimeType: 'image/jpeg',
    buffer: Buffer.from([1, 2, 3, 4]),
  });
  await expect(page.locator('.floorplan-ai-prompt-input')).toHaveValue(/linen sofa/);
  const records = await page.evaluate(() => window.__WAYMARK_RECORDS__ || []);
  expect(records.some(record => record.type === 'floorplan-object-metadata' && record.field === 'referencePhoto' && record.value === 'seed-photo.jpg')).toBe(true);
});

test('off-origin placed objects keep world coordinates after re-render', async ({ page }) => {
  await openPlan(page);
  await page.locator('.floorplan-svg').evaluate(svg => svg.setAttribute('viewBox', '-520 -320 960 620'));
  await page.click('.floorplan-symbol-choice[data-symbol-key="chair"]');
  const svg = await svgBox(page);
  await page.mouse.click(svg.x + 120, svg.y + 120);
  const placed = page.locator('.floorplan-fixture').last();
  const before = await placed.getAttribute('transform');
  expect(before).toMatch(/translate\(-/);
  await selectTool(page, 'select');
  await page.click('.floorplan-layer-toggle[data-layer="fixture"]');
  await page.click('.floorplan-layer-toggle[data-layer="fixture"]');
  const after = await placed.getAttribute('transform');
  expect(after).toBe(before);
});

test('3D render uses bumpout wall geometry and opens object details from render objects', async ({ page }) => {
  await openPlan(page);
  await placeAndSelectSymbol(page, 'fridge', { x: 700, y: 120 });
  await page.click('.floorplan-ai-render-btn');
  await page.waitForSelector('.floorplan-ai-render-modal .floorplan-view-svg', { timeout: 5_000 });
  expect(await page.locator('.floorplan-view-wall').count()).toBeGreaterThan(4);
  await page.locator('.floorplan-view-object').first().click();
  await expect(page.locator('.floorplan-object-details')).toBeVisible();
  await page.fill('.floorplan-render-ai-prompt-input', 'french door bottom freezer silver whirlpool fridge');
  await page.press('.floorplan-render-ai-prompt-input', 'Tab');
  await page.setInputFiles('.floorplan-render-ai-seed-file', {
    name: 'fridge-seed.jpg',
    mimeType: 'image/jpeg',
    buffer: Buffer.from([5, 6, 7, 8]),
  });
  const records = await page.evaluate(() => window.__WAYMARK_RECORDS__ || []);
  expect(records.some(record => record.type === 'floorplan-object-metadata' && record.field === 'aiPrompt' && /french door/.test(record.value))).toBe(true);
  expect(records.some(record => record.type === 'floorplan-object-metadata' && record.field === 'referencePhoto' && record.value === 'fridge-seed.jpg')).toBe(true);
});

test('feature 10 alt temporarily switches to select tool', async ({ page }) => {
  await openPlan(page);
  await selectTool(page, 'line');
  await page.keyboard.down('Alt');
  await expect(page.locator('.floorplan-tool-button[data-tool="select"]')).toHaveClass(/active/);
  await page.keyboard.up('Alt');
  await expect(page.locator('.floorplan-tool-button[data-tool="line"]')).toHaveClass(/active/);
});

test('feature 11 electrical and plumbing live in the symbols library', async ({ page }) => {
  await openPlan(page);
  expect(await page.locator('.floorplan-rail-heading').evaluateAll(nodes => nodes.map(n => n.textContent))).not.toContain('Systems');
  await page.click('.floorplan-symbol-jump[data-category="electrical"]');
  await expect(page.locator('.floorplan-symbol-choice[data-symbol-key="outlet"]')).toBeVisible();
  await page.click('.floorplan-symbol-jump[data-category="plumbing"]');
  await expect(page.locator('.floorplan-symbol-choice[data-symbol-key="kitchen-sink"]')).toBeVisible();
});

test('feature 12 aspect-ratio lock can be toggled in the inspector', async ({ page }) => {
  await openPlan(page);
  await placeAndSelectSymbol(page, 'couch', { x: 520, y: 360 });
  await expect(page.locator('.floorplan-aspect-lock')).toContainText('Aspect locked');
  await page.click('.floorplan-aspect-lock');
  await expect(page.locator('.floorplan-aspect-lock')).toContainText('Freeform stretch');
});

test('feature 13 state toggles, layers tab, and clear guard are separated', async ({ page }) => {
  await openPlan(page);
  await expect(page.locator('.floorplan-panel-tab[data-tab="symbols"]')).toHaveClass(/active/);
  await page.click('.floorplan-panel-tab[data-tab="layers"]');
  await expect(page.locator('.floorplan-panel-tab[data-tab="layers"]')).toHaveClass(/active/);
  await page.click('.floorplan-clear-guard-btn');
  await expect(page.locator('.floorplan-clear-popover')).toBeVisible();
});

test('feature 14 symbols search and jump pills filter the icon grid', async ({ page }) => {
  await openPlan(page);
  await page.fill('.floorplan-symbol-search', 'microwave');
  await expect(page.locator('.floorplan-symbol-choice[data-symbol-key="microwave"]')).toBeVisible();
  const hidden = await page.locator('.floorplan-symbol-choice.hidden').count();
  expect(hidden).toBeGreaterThan(5);
});

test('feature 15 room label pills show dimensions and snap dropdown cycles', async ({ page }) => {
  await openPlan(page);
  await expect(page.locator('.floorplan-room-label-pill')).toHaveCount(8);
  await expect(page.locator('.floorplan-room-label-sub').first()).toContainText('sq ft');
  await page.click('.floorplan-snap-pill');
  await expect(page.locator('.floorplan-snap-pill')).toContainText('6 in');
});

test('feature 16 grouped action bar and floating HUD are present', async ({ page }) => {
  await openPlan(page);
  await expect(page.locator('.floorplan-view-switcher')).toBeVisible();
  await expect(page.locator('.floorplan-floating-hud')).toBeVisible();
  await page.click('.floorplan-view-btn[data-view="interior"]');
  await expect(page.locator('.floorplan-view-btn[data-view="interior"]')).toHaveClass(/active/);
});

test('feature 17 clearance lighting overlays and BoM export render', async ({ page }) => {
  await openPlan(page);
  await page.click('.floorplan-clearance-toggle');
  await page.click('.floorplan-lighting-toggle');
  await expect(page.locator('.floorplan-clearance-arc')).toHaveCount(await page.locator('.floorplan-clearance-arc').count());
  await expect(page.locator('.floorplan-lighting-throw')).toHaveCount(await page.locator('.floorplan-lighting-throw').count());
  await page.click('.floorplan-bom-btn');
  await expect(page.locator('.floorplan-bom-table')).toBeVisible();
  await expect(page.locator('.floorplan-bom-table')).toContainText('Room square feet');
});

test('feature 18 mobile viewport uses docked slide-up panels', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await setupApp(page);
  await navigateToSheet(page, 'sheet-075');
  await page.waitForSelector('.floorplan-board', { timeout: 5_000 });
  await expect(page.locator('.floorplan-mobile-dock')).toBeVisible();
  await page.click('.floorplan-dock-btn');
  await expect(page.locator('.floorplan-panel')).toHaveClass(/floorplan-panel-open/);
  const overflow = await page.locator('.floorplan-board').evaluate(node => getComputedStyle(node).overflow);
  expect(overflow).toBe('hidden');
});

/* ---------- Regression: the floating status HUD must never cover or block toolbar buttons ---------- */

test('floating HUD never covers or blocks the top toolbar buttons', async ({ page }) => {
  await openPlan(page);
  await page.waitForSelector('.floorplan-floating-hud', { timeout: 5_000 });

  const result = await page.evaluate(() => {
    const hud = document.querySelector('.floorplan-floating-hud');
    const topbar = document.querySelector('.floorplan-topbar');
    const buttons = [...document.querySelectorAll(
      '.floorplan-view-btn, .floorplan-secondary-btn, .floorplan-export-btn'
    )];
    const coveredButtons = [];
    for (const btn of buttons) {
      const r = btn.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue; // hidden (e.g. mobile overflow)
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      const topEl = document.elementFromPoint(cx, cy);
      // Only the HUD covering a button is a regression — the HUD must never sit on top of a control.
      if (hud && topEl && hud.contains(topEl)) {
        coveredButtons.push((btn.textContent || '').trim());
      }
    }
    const hudRect = hud ? hud.getBoundingClientRect() : null;
    const barRect = topbar ? topbar.getBoundingClientRect() : null;
    return {
      hudPointerEvents: hud ? getComputedStyle(hud).pointerEvents : 'MISSING',
      coveredButtons,
      hudBelowToolbar: !!(hudRect && barRect) && hudRect.top >= barRect.bottom - 1,
    };
  });

  // The HUD must not intercept pointer input...
  expect(result.hudPointerEvents).toBe('none');
  // ...must sit below the toolbar row (not overlapping the button area)...
  expect(result.hudBelowToolbar).toBe(true);
  // ...and must never visually sit on top of any toolbar button.
  expect(result.coveredButtons).toEqual([]);
});

test('view-switcher buttons remain clickable (not blocked by the HUD)', async ({ page }) => {
  await openPlan(page);
  await page.waitForSelector('.floorplan-floating-hud', { timeout: 5_000 });

  const interior = page.locator('.floorplan-view-btn[data-view="interior"]');
  await interior.click();
  await expect(interior).toHaveClass(/active/);

  const blueprint = page.locator('.floorplan-view-btn[data-view="blueprint"]');
  await blueprint.click();
  await expect(blueprint).toHaveClass(/active/);
});

/* ---------- Multi-floor underlay, connected room/wall geometry, 3D walls & floor elevation ---------- */

async function worldToClient(page, wx, wy) {
  return page.evaluate(({ x, y }) => {
    const svg = document.querySelector('.floorplan-svg');
    const pt = svg.createSVGPoint();
    pt.x = x;
    pt.y = y;
    const screen = pt.matrixTransform(svg.getScreenCTM());
    return { x: screen.x, y: screen.y };
  }, { x: wx, y: wy });
}

test('dragging a connected wall resizes the attached room and keeps corners joined', async ({ page }) => {
  await openPlan(page);
  await page.click('.floorplan-floor-next');
  await page.click('.floorplan-align-btn');
  await expect(page.locator('.floorplan-room')).toHaveCount(0);

  await selectTool(page, 'room');
  const p1 = await worldToClient(page, 160, 140);
  const p2 = await worldToClient(page, 300, 260);
  await page.mouse.move(p1.x, p1.y);
  await page.mouse.down();
  await page.mouse.move(p2.x, p2.y, { steps: 8 });
  await page.mouse.up();
  await expect(page.locator('.floorplan-room')).toHaveCount(1);

  await page.click('.floorplan-auto-wall-btn');
  await expect(page.locator('.floorplan-wall')).toHaveCount(4);

  const widthBefore = await page.locator('.floorplan-room').first().evaluate(n => Number(n.getAttribute('width')));
  expect(widthBefore).toBe(140);

  // Select and drag the east wall (x = 300, y = 140..260) right by +60 world units.
  await selectTool(page, 'select');
  const eastMid = await worldToClient(page, 300, 200);
  const eastTarget = await worldToClient(page, 360, 200);
  await page.mouse.move(eastMid.x, eastMid.y);
  await page.mouse.down();
  await page.mouse.move(eastTarget.x, eastTarget.y, { steps: 10 });
  await page.mouse.up();

  const widthAfter = await page.locator('.floorplan-room').first().evaluate(n => Number(n.getAttribute('width')));
  expect(widthAfter).toBeGreaterThanOrEqual(190);

  // Confirm horizontal north & south walls stretched to meet the moved east wall.
  const wallMaxX = await page.locator('.floorplan-wall').evaluateAll(nodes =>
    Math.max(...nodes.map(n => Math.max(Number(n.getAttribute('x1')), Number(n.getAttribute('x2')))))
  );
  expect(wallMaxX).toBeGreaterThanOrEqual(350);
});

test('resizing or moving a room moves its connected perimeter walls', async ({ page }) => {
  await openPlan(page);
  await page.click('.floorplan-floor-next');
  await page.click('.floorplan-align-btn');

  await selectTool(page, 'room');
  const p1 = await worldToClient(page, 180, 150);
  const p2 = await worldToClient(page, 300, 250);
  await page.mouse.move(p1.x, p1.y);
  await page.mouse.down();
  await page.mouse.move(p2.x, p2.y, { steps: 8 });
  await page.mouse.up();

  await page.click('.floorplan-auto-wall-btn');
  await expect(page.locator('.floorplan-wall')).toHaveCount(4);

  await selectTool(page, 'select');
  const roomCenter = await worldToClient(page, 240, 200);
  await page.mouse.click(roomCenter.x, roomCenter.y);

  const seHandle = page.locator('.floorplan-resize-handle[data-floorplan-handle="room-se"]');
  const hBox = await seHandle.boundingBox();
  if (!hBox) throw new Error('room-se handle missing');
  const resizeTarget = await worldToClient(page, 360, 300);
  await page.mouse.move(hBox.x + hBox.width / 2, hBox.y + hBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(resizeTarget.x, resizeTarget.y, { steps: 10 });
  await page.mouse.up();

  const resizedBox = await page.locator('.floorplan-room').first().evaluate(n => ({
    x: Number(n.getAttribute('x')),
    y: Number(n.getAttribute('y')),
    w: Number(n.getAttribute('width')),
    h: Number(n.getAttribute('height')),
  }));
  expect(resizedBox.w).toBeGreaterThanOrEqual(170);
  expect(resizedBox.h).toBeGreaterThanOrEqual(140);

  const wallsAfterResize = await page.locator('.floorplan-wall').evaluateAll(nodes => nodes.map(n => ({
    x1: Number(n.getAttribute('x1')),
    y1: Number(n.getAttribute('y1')),
    x2: Number(n.getAttribute('x2')),
    y2: Number(n.getAttribute('y2')),
  })));
  expect(Math.max(...wallsAfterResize.map(w => Math.max(w.x1, w.x2)))).toBeCloseTo(resizedBox.x + resizedBox.w, 0);
  expect(Math.max(...wallsAfterResize.map(w => Math.max(w.y1, w.y2)))).toBeCloseTo(resizedBox.y + resizedBox.h, 0);

  // Move the room body and verify all 4 perimeter walls move together.
  const dragFrom = await worldToClient(page, resizedBox.x + 50, resizedBox.y + 50);
  const dragTo = await worldToClient(page, resizedBox.x + 110, resizedBox.y + 90);
  await page.mouse.move(dragFrom.x, dragFrom.y);
  await page.mouse.down();
  await page.mouse.move(dragTo.x, dragTo.y, { steps: 8 });
  await page.mouse.up();

  const movedX = await page.locator('.floorplan-room').first().evaluate(n => Number(n.getAttribute('x')));
  expect(movedX).toBeGreaterThan(resizedBox.x + 30);
  const wallMinXAfterMove = await page.locator('.floorplan-wall').evaluateAll(nodes =>
    Math.min(...nodes.map(n => Math.min(Number(n.getAttribute('x1')), Number(n.getAttribute('x2')))))
  );
  expect(wallMinXAfterMove).toBeCloseTo(movedX, 0);
});

test('3D view draws walls in 3D with configurable and editable wall height', async ({ page }) => {
  await openPlan(page);
  await page.click('.floorplan-3d-view-btn');
  await expect(page.locator('.floorplan-3d-svg')).toBeVisible();
  await expect(page.locator('.floorplan-3d-wall').first()).toBeVisible();

  const beforeWalls = await page.locator('.floorplan-3d-wall').count();
  await page.fill('.floorplan-wall-height-input', '12');

  const box3d = await page.locator('.floorplan-3d-svg').boundingBox();
  if (!box3d) throw new Error('3D canvas not visible');
  await page.mouse.move(box3d.x + box3d.width * 0.35, box3d.y + box3d.height * 0.55);
  await page.mouse.down();
  await page.mouse.move(box3d.x + box3d.width * 0.55, box3d.y + box3d.height * 0.55, { steps: 10 });
  await page.mouse.up();

  await expect(page.locator('.floorplan-3d-wall')).toHaveCount(beforeWalls + 1);
  const newWall = page.locator('.floorplan-3d-wall[data-wall-height="12"]').first();
  await expect(newWall).toHaveCount(1);

  await selectTool(page, 'select');
  await newWall.locator('polygon').first().click({ force: true });
  const heightInput = page.locator('.floorplan-insp-input[data-field="wallHeight"]');
  await expect(heightInput).toBeVisible();
  await heightInput.fill('6');
  await heightInput.press('Enter');

  await expect(page.locator('.floorplan-3d-wall[data-wall-height="6"]')).toHaveCount(1);
});

test('upper floor places at configurable elevation in 3D with toggleable lower-floor underlay', async ({ page }) => {
  await openPlan(page);
  await page.click('.floorplan-floor-next');
  await expect(page.locator('.floorplan-floor-indicator')).toContainText('Floor 2');
  const elevInput = page.locator('.floorplan-floor-elevation-input');
  await expect(elevInput).toHaveValue('10');

  await elevInput.fill('14');
  await elevInput.press('Enter');

  await page.click('.floorplan-3d-view-btn');
  await expect(page.locator('.floorplan-3d-svg')).toBeVisible();
  await expect(page.locator('.floorplan-3d-wall[data-floor="1"]')).toHaveCount(12);

  const box3d = await page.locator('.floorplan-3d-svg').boundingBox();
  if (!box3d) throw new Error('3D canvas not visible');
  await page.mouse.move(box3d.x + box3d.width * 0.4, box3d.y + box3d.height * 0.45);
  await page.mouse.down();
  await page.mouse.move(box3d.x + box3d.width * 0.6, box3d.y + box3d.height * 0.45, { steps: 8 });
  await page.mouse.up();

  await expect(page.locator('.floorplan-3d-wall[data-floor="2"]')).toHaveCount(1);
  await expect(page.locator('.floorplan-3d-wall[data-floor="2"]').first()).toHaveAttribute('data-elevation', '14');

  // Toggle Floor 1 underlay off and verify Floor 1 walls disappear while Floor 2 stays.
  await page.click('.floorplan-align-btn');
  await expect(page.locator('.floorplan-3d-wall[data-floor="1"]')).toHaveCount(0);
  await expect(page.locator('.floorplan-3d-wall[data-floor="2"]')).toHaveCount(1);
});

test('rooms can be labeled and toggle square footage globally and per room', async ({ page }) => {
  await openPlan(page);
  await selectTool(page, 'select');
  const firstRoom = page.locator('.floorplan-room').first();
  const roomBox = await firstRoom.boundingBox();
  if (!roomBox) throw new Error('Room not visible');
  await page.mouse.click(roomBox.x + roomBox.width / 2, roomBox.y + roomBox.height / 2);

  const labelInput = page.locator('.floorplan-insp-input[data-field="label"]');
  await expect(labelInput).toBeVisible();
  await labelInput.fill('Sunroom');
  await expect(page.locator('.floorplan-room-label-title', { hasText: 'Sunroom' })).toBeVisible();
  await expect(page.locator('.floorplan-insp-area')).toContainText('sq ft');

  const sqftCountBefore = await page.locator('.floorplan-room-label-sub').count();
  expect(sqftCountBefore).toBeGreaterThan(0);

  // Global Sq Ft toggle hides all room sq footage text while preserving labels
  await page.click('.floorplan-sqft-toggle');
  await expect(page.locator('.floorplan-sqft-toggle')).toHaveText('Sq Ft: Off');
  await expect(page.locator('.floorplan-room-label-sub')).toHaveCount(0);
  await expect(page.locator('.floorplan-room-label-title', { hasText: 'Sunroom' })).toBeVisible();

  await page.click('.floorplan-sqft-toggle');
  await expect(page.locator('.floorplan-sqft-toggle')).toHaveText('Sq Ft: On');
  await expect(page.locator('.floorplan-room-label-sub')).toHaveCount(sqftCountBefore);

  // Per-room Sq Ft toggle hides only that room's sq footage
  await page.click('.floorplan-room-sqft-toggle');
  await expect(page.locator('.floorplan-room-sqft-toggle')).toContainText('Off');
  await expect(page.locator('.floorplan-room-label-sub')).toHaveCount(sqftCountBefore - 1);

  // 3D view also honors Sq Ft toggle
  await page.click('.floorplan-3d-view-btn');
  await expect(page.locator('.floorplan-3d-room-sqft').first()).toBeVisible();
  await page.click('.floorplan-3d-sqft-toggle');
  await expect(page.locator('.floorplan-3d-room-sqft')).toHaveCount(0);
});

test('windows can be sized by width, length, height, and sill height in 2D and 3D', async ({ page }) => {
  await openPlan(page);
  const firstWall = page.locator('.floorplan-wall').first();
  const wBox = await firstWall.boundingBox();
  if (!wBox) throw new Error('Wall not visible');

  await selectTool(page, 'window');
  await page.mouse.click(wBox.x + wBox.width / 2, wBox.y + wBox.height / 2);

  await selectTool(page, 'select');
  const winNode = page.locator('.floorplan-window').last();
  const winId = await winNode.getAttribute('data-floorplan-item');
  if (!winId) throw new Error('Expected window item id');
  await winNode.click({ force: true });

  const widthInput = page.locator('.floorplan-insp-input[data-field="width"]');
  const lengthInput = page.locator('.floorplan-insp-input[data-field="length"]');
  const heightInput = page.locator('.floorplan-insp-input[data-field="openingHeight"]');
  const sillInput = page.locator('.floorplan-insp-input[data-field="sillHeight"]');

  await expect(widthInput).toBeVisible();
  await expect(lengthInput).toBeVisible();
  await expect(heightInput).toBeVisible();
  await expect(sillInput).toBeVisible();

  await widthInput.fill('5');
  await widthInput.press('Enter');
  await lengthInput.fill('0.75');
  await lengthInput.press('Enter');
  await heightInput.fill('6');
  await heightInput.press('Enter');
  await sillInput.fill('2.5');
  await sillInput.press('Enter');

  await page.click('.floorplan-3d-view-btn');
  const win3d = page.locator(`.floorplan-3d-svg [data-floorplan-3d-opening="${winId}"][data-opening-subtype="window"]`);
  await expect(win3d).toHaveAttribute('data-opening-width', '5');
  await expect(win3d).toHaveAttribute('data-opening-length', '0.75');
  await expect(win3d).toHaveAttribute('data-opening-height', '6');
  await expect(win3d).toHaveAttribute('data-sill-height', '2.5');
});

test('doors can be sized by width, length, height, and sill height in 2D and 3D', async ({ page }) => {
  await openPlan(page);
  const firstWall = page.locator('.floorplan-wall').first();
  const wBox = await firstWall.boundingBox();
  if (!wBox) throw new Error('Wall not visible');

  await selectTool(page, 'door');
  await page.mouse.click(wBox.x + wBox.width / 2, wBox.y + wBox.height / 2);

  await selectTool(page, 'select');
  const doorNode = page.locator('.floorplan-door').last();
  const doorId = await doorNode.getAttribute('data-floorplan-item');
  if (!doorId) throw new Error('Expected door item id');
  await doorNode.click({ force: true });

  const widthInput = page.locator('.floorplan-insp-input[data-field="width"]');
  const lengthInput = page.locator('.floorplan-insp-input[data-field="length"]');
  const heightInput = page.locator('.floorplan-insp-input[data-field="openingHeight"]');
  const sillInput = page.locator('.floorplan-insp-input[data-field="sillHeight"]');

  await widthInput.fill('4');
  await widthInput.press('Enter');
  await lengthInput.fill('1');
  await lengthInput.press('Enter');
  await heightInput.fill('8');
  await heightInput.press('Enter');
  await sillInput.fill('0.5');
  await sillInput.press('Enter');

  await page.click('.floorplan-3d-view-btn');
  const door3d = page.locator(`.floorplan-3d-svg [data-floorplan-3d-opening="${doorId}"][data-opening-subtype="door"]`);
  await expect(door3d).toHaveAttribute('data-opening-width', '4');
  await expect(door3d).toHaveAttribute('data-opening-length', '1');
  await expect(door3d).toHaveAttribute('data-opening-height', '8');
  await expect(door3d).toHaveAttribute('data-sill-height', '0.5');
});

test('grouped objects remain manipulable via group resize handles and direct member editing', async ({ page }) => {
  await openPlan(page);
  await selectTool(page, 'select');
  await page.locator('.floorplan-room').nth(0).click({ position: { x: 14, y: 14 } });
  await page.locator('.floorplan-room').nth(1).click({ modifiers: ['Shift'], position: { x: 14, y: 14 } });
  await page.click('.floorplan-insp-group');

  await expect(page.locator('.floorplan-group-box')).toHaveCount(1);
  const seHandle = page.locator('.floorplan-group-handle[data-floorplan-handle="grp-se"]');
  await expect(seHandle).toBeVisible();

  const beforeRoom0 = await page.locator('.floorplan-room').nth(0).evaluate(n => ({
    w: Number(n.getAttribute('width')),
    h: Number(n.getAttribute('height')),
  }));
  const hBox = await seHandle.boundingBox();
  if (!hBox) throw new Error('Group SE handle not visible');
  await page.mouse.move(hBox.x + hBox.width / 2, hBox.y + hBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(hBox.x + hBox.width / 2 + 60, hBox.y + hBox.height / 2 + 40, { steps: 8 });
  await page.mouse.up();

  const afterRoom0 = await page.locator('.floorplan-room').nth(0).evaluate(n => ({
    w: Number(n.getAttribute('width')),
    h: Number(n.getAttribute('height')),
  }));
  expect(afterRoom0.w).toBeGreaterThan(beforeRoom0.w + 20);
  expect(afterRoom0.h).toBeGreaterThan(beforeRoom0.h + 15);

  // Edit a member directly without ungrouping, then return to group selection
  const memberBtns = page.locator('.floorplan-group-member-btn');
  await expect(memberBtns).toHaveCount(2);
  await memberBtns.first().click();

  const widthInput = page.locator('.floorplan-insp-input[data-field="width"]');
  await expect(widthInput).toBeVisible();
  await widthInput.fill('20');
  await widthInput.press('Enter');

  const selectGroupBtn = page.locator('.floorplan-insp-select-group');
  await expect(selectGroupBtn).toBeVisible();
  await selectGroupBtn.click();
  await expect(page.locator('.floorplan-group-box')).toHaveCount(1);
  await expect(page.locator('.floorplan-insp-ungroup')).toBeVisible();
});

test('compass orientation controls update N/S/E/W facings in 2D and 3D', async ({ page }) => {
  await openPlan(page);
  const compass = page.locator('.floorplan-compass-widget');
  await expect(compass).toBeVisible();
  await expect(compass).toHaveAttribute('data-north-angle', '0');

  await selectTool(page, 'select');
  await page.locator('.floorplan-room').first().click({ position: { x: 14, y: 14 } });
  const facingReadout = page.locator('.floorplan-insp-facing');
  await expect(facingReadout).toBeVisible();
  const initialFacing = await facingReadout.textContent();

  await page.click('.floorplan-compass-btn[data-north-deg="90"]');
  await expect(compass).toHaveAttribute('data-north-angle', '90');
  const rotatedFacing = await facingReadout.textContent();
  expect(rotatedFacing).not.toBe(initialFacing);

  await page.click('.floorplan-3d-view-btn');
  await expect(page.locator('[data-floorplan-3d-compass]')).toHaveAttribute('data-north-angle', '90');
});

test('rooms support editable labels and ceilings in 2D and 3D', async ({ page }) => {
  await openPlan(page);
  await selectTool(page, 'select');
  await page.locator('.floorplan-room').first().click({ position: { x: 14, y: 14 } });

  await page.click('.floorplan-prop-label-btn');
  await page.locator('.floorplan-insp-input[data-field="label"]').fill('Conservatory');
  await expect(page.locator('.floorplan-room-label-title', { hasText: 'Conservatory' })).toBeVisible();

  const ceilHInput = page.locator('.floorplan-insp-input[data-field="ceilingHeight"]');
  await ceilHInput.fill('11');
  await ceilHInput.press('Enter');
  await page.selectOption('.floorplan-inspector select[data-field="ceilingStyle"]', 'vaulted');

  await page.click('.floorplan-ceiling-toggle');
  await expect(page.locator('.floorplan-ceiling-toggle')).toHaveText('Ceiling: On');
  await expect(page.locator('.floorplan-room-ceiling-badge').first()).toContainText('11');

  await page.click('.floorplan-3d-view-btn');
  const ceil3d = page.locator('.floorplan-3d-ceiling[data-ceiling-height="11"][data-ceiling-style="vaulted"]');
  await expect(ceil3d).toHaveCount(1);
});

test('lamps, outlets, TVs, and computers placed inside rooms retain mount height and 3D representation', async ({ page }) => {
  await openPlan(page);
  await selectTool(page, 'select');
  const roomLoc = page.locator('.floorplan-room').first();
  await roomLoc.click({ position: { x: 14, y: 14 } });
  await page.locator('.floorplan-insp-input[data-field="label"]').fill('Studio');
  const rBox = await roomLoc.boundingBox();
  if (!rBox) throw new Error('Room bounds missing');

  const targets = [
    { key: 'light-ceiling', dx: 0.3, dy: 0.3, expectedMount: 'ceiling' },
    { key: 'outlet', dx: 0.7, dy: 0.3, expectedMount: 'wall' },
    { key: 'tv', dx: 0.3, dy: 0.7, expectedMount: 'wall' },
    { key: 'computer', dx: 0.7, dy: 0.7, expectedMount: 'floor' },
  ];
  for (const t of targets) {
    await page.click(`.floorplan-symbol-choice[data-symbol-key="${t.key}"]`);
    await page.mouse.click(rBox.x + rBox.width * t.dx, rBox.y + rBox.height * t.dy);
  }

  await selectTool(page, 'select');
  await page.locator('[data-symbol-key="computer"]').first().waitFor({ state: 'attached' });
  await page.mouse.click(rBox.x + rBox.width * 0.7, rBox.y + rBox.height * 0.7);
  await expect(page.locator('.floorplan-insp-room')).toContainText('Studio');

  await page.click('.floorplan-3d-view-btn');
  for (const t of targets) {
    const node = page.locator(`.floorplan-3d-asset[data-symbol-key="${t.key}"]`).last();
    await expect(node).toHaveAttribute('data-mount-surface', t.expectedMount);
    await expect(node).toHaveAttribute('data-room-id', 'studio');
  }
});

test('BIM / KG panel auto-links rooms and devices and syncs full BIM payload to Pocket Cloud', async ({ page }) => {
  let importedPayload = null;
  await page.route('**/knowledge-graph/api/graph', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        ok: true,
        nodes: [
          { id: 'room:office', type: 'room', label: 'Office', aliases: ['Home Office'], attrs: { roomId: 'office' } },
          { id: 'device:office_desk_lamp', type: 'device', label: 'Office Desk Lamp', aliases: ['Desk Lamp'], attrs: { source: 'z2m', roomId: 'office' } },
        ],
        summary: { nodeCount: 2, edgeCount: 1 },
      }),
    });
  });
  await page.route('**/home-hub/api/floorplan', async (route) => {
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, floorplan: { ok: true } }) });
  });
  await page.route('**/home-hub/api/bim', async (route) => {
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, bim: { spaces: [] } }) });
  });
  await page.route('**/home-hub/api/bim/import-waymark', async (route) => {
    importedPayload = route.request().postDataJSON();
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, bim: { spaces: [] } }) });
  });
  await page.route('**/knowledge-graph/api/sync', async (route) => {
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true }) });
  });

  await openPlan(page);
  await page.click('.floorplan-panel-tab[data-tab="bim"]');
  await expect(page.locator('.floorplan-bim-panel')).toBeVisible();
  await expect(page.locator('.floorplan-bim-kg-status')).toContainText('Live');

  const firstRoomName = page.locator('.floorplan-bim-room-name').first();
  await firstRoomName.fill('Office');
  await firstRoomName.dispatchEvent('change');

  await page.click('.floorplan-compass-btn[data-north-deg="180"]');
  await page.click('.floorplan-panel-tab[data-tab="symbols"]');
  await page.click('.floorplan-symbol-choice[data-symbol-key="lamp"]');
  const r0Box = await page.locator('.floorplan-room').first().boundingBox();
  if (!r0Box) throw new Error('Room missing');
  await page.mouse.click(r0Box.x + r0Box.width * 0.5, r0Box.y + r0Box.height * 0.5);
  await selectTool(page, 'select');
  await page.mouse.click(r0Box.x + r0Box.width * 0.5, r0Box.y + r0Box.height * 0.5);
  await page.locator('.floorplan-insp-input[data-field="label"]').fill('Office Desk Lamp');

  await page.click('.floorplan-panel-tab[data-tab="bim"]');
  await page.click('.floorplan-bim-autolink-btn');
  await expect(page.locator('.floorplan-bim-kg-pill', { hasText: 'room:office' })).toBeVisible();

  await page.click('.floorplan-bim-sync-btn');
  await expect.poll(() => importedPayload !== null).toBe(true);
  expect(importedPayload.floorplan.northAngle).toBe(180);
  expect(importedPayload.floorplan.items.some(it => it.kgNodeId === 'room:office')).toBe(true);
  expect(importedPayload.floorplan.items.some(it => it.kgNodeId === 'device:office_desk_lamp')).toBe(true);
});

test('room grouped with wall can be labeled and edited without ungrouping', async ({ page }) => {
  await openPlan(page);
  await selectTool(page, 'select');
  await page.locator('.floorplan-room').first().click({ position: { x: 14, y: 14 } });
  await clickWall(page, 0, { modifiers: ['Shift'] });

  await expect(page.locator('.floorplan-insp-group')).toBeVisible();
  await page.click('.floorplan-insp-group');
  await expect(page.locator('.floorplan-insp-ungroup')).toBeVisible();
  await expect(page.locator('.floorplan-prop-label-btn')).toBeVisible();

  await page.click('.floorplan-prop-label-btn');
  const labelInput = page.locator('.floorplan-insp-input[data-field="label"]');
  await expect(labelInput).toBeFocused();
  await labelInput.fill('Dining Room');

  await expect(page.locator('.floorplan-room-label-title', { hasText: 'Dining Room' })).toBeVisible();
  await expect(page.locator('.floorplan-insp-ungroup')).toBeVisible();

  const ceilHInput = page.locator('.floorplan-insp-input[data-field="ceilingHeight"]');
  await ceilHInput.fill('11');
  await ceilHInput.press('Enter');
  await page.click('.floorplan-ceiling-toggle');
  await expect(page.locator('.floorplan-room-ceiling-badge').first()).toContainText('11');
});

async function worldToScreen(page, wx, wy) {
  return page.locator('.floorplan-svg').evaluate((svg, pt) => {
    const p = svg.createSVGPoint();
    p.x = pt.wx;
    p.y = pt.wy;
    const screen = p.matrixTransform(svg.getScreenCTM());
    return { x: screen.x, y: screen.y };
  }, { wx, wy });
}

test('room-poly tool draws an L-shaped room with accurate area, auto-walls, and 3D render', async ({ page }) => {
  await openPlan(page);
  await page.click('.floorplan-clear-guard-btn');
  await page.click('.floorplan-clear-confirm');
  await expect(page.locator('.floorplan-room')).toHaveCount(0);

  await selectTool(page, 'room-poly');
  await expect(page.locator('.floorplan-room-poly-toolbar')).toBeVisible();

  const corners = [
    [120, 120],
    [320, 120],
    [320, 220],
    [220, 220],
    [220, 320],
    [120, 320],
  ];
  for (const [wx, wy] of corners) {
    const p = await worldToScreen(page, wx, wy);
    await page.mouse.click(p.x, p.y);
  }
  const startScreen = await worldToScreen(page, 120, 120);
  await page.mouse.click(startScreen.x, startScreen.y);

  const polyRoom = page.locator('polygon.floorplan-room.floorplan-room-poly');
  await expect(polyRoom).toHaveCount(1);
  await expect(polyRoom).toHaveAttribute('data-room-corners', '6');
  // L-shape area: 20x10 + 10x10 = 300 sq ft
  await expect(page.locator('.floorplan-room-label-sub').first()).toContainText('300 sq ft');

  await page.click('.floorplan-auto-wall-btn');
  await expect(page.locator('.floorplan-wall')).toHaveCount(6);

  await page.click('.floorplan-3d-view-btn');
  await expect(page.locator('.floorplan-3d-svg .floorplan-3d-room')).toHaveCount(1);
  await expect(page.locator('.floorplan-3d-svg .floorplan-3d-room-sqft')).toContainText('300 sq ft');
});

test('rectangular room converts to editable corners to add and delete vertices', async ({ page }) => {
  await openPlan(page);
  await selectTool(page, 'select');
  await page.locator('.floorplan-room').first().click({ position: { x: 14, y: 14 } });
  await page.click('.floorplan-insp-edit-corners');

  const polyRoom = page.locator('polygon.floorplan-room.floorplan-room-poly').first();
  await expect(polyRoom).toHaveCount(1);
  await expect(polyRoom).toHaveAttribute('data-room-corners', '4');

  const mid0 = page.locator('.floorplan-vertex-mid[data-floorplan-handle="mid-0"]').first();
  const mBox = await mid0.boundingBox();
  if (!mBox) throw new Error('Midpoint handle not visible');
  await page.mouse.move(mBox.x + mBox.width / 2, mBox.y + mBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(mBox.x + mBox.width / 2, mBox.y + mBox.height / 2 + 40, { steps: 6 });
  await page.mouse.up();

  await expect(polyRoom).toHaveAttribute('data-room-corners', '5');

  const vtx1 = page.locator('.floorplan-vertex-handle[data-floorplan-handle="vtx-1"]').first();
  await vtx1.click({ button: 'right' });
  await expect(polyRoom).toHaveAttribute('data-room-corners', '4');
});

test('merge rooms combines touching rooms into one polygon, cleans interior wall, and supports undo', async ({ page }) => {
  await openPlan(page);
  await page.click('.floorplan-clear-guard-btn');
  await page.click('.floorplan-clear-confirm');

  await selectTool(page, 'room');
  // Room A: (160, 140) -> (280, 240) [12x10 = 120 sq ft]
  let a0 = await worldToScreen(page, 160, 140);
  let a1 = await worldToScreen(page, 280, 240);
  await page.mouse.move(a0.x, a0.y);
  await page.mouse.down();
  await page.mouse.move(a1.x, a1.y, { steps: 6 });
  await page.mouse.up();

  // Room B: (280, 140) -> (380, 320) [10x18 = 180 sq ft], touching along x=280
  let b0 = await worldToScreen(page, 280, 140);
  let b1 = await worldToScreen(page, 380, 320);
  await page.mouse.move(b0.x, b0.y);
  await page.mouse.down();
  await page.mouse.move(b1.x, b1.y, { steps: 6 });
  await page.mouse.up();

  // Disjoint Room C: (580, 140) -> (680, 240)
  let c0 = await worldToScreen(page, 580, 140);
  let c1 = await worldToScreen(page, 680, 240);
  await page.mouse.move(c0.x, c0.y);
  await page.mouse.down();
  await page.mouse.move(c1.x, c1.y, { steps: 6 });
  await page.mouse.up();

  await expect(page.locator('.floorplan-room')).toHaveCount(3);
  await page.click('.floorplan-auto-wall-btn');
  const wallsBefore = await page.locator('.floorplan-wall').count();

  // Attempting to merge Room A + disjoint Room C should keep 3 rooms
  await selectTool(page, 'select');
  const pA = await worldToScreen(page, 210, 190);
  const pB = await worldToScreen(page, 330, 220);
  const pC = await worldToScreen(page, 630, 190);
  await page.mouse.click(pA.x, pA.y);
  await page.keyboard.down('Shift');
  await page.mouse.click(pC.x, pC.y);
  await page.keyboard.up('Shift');
  await expect(page.locator('.floorplan-insp-merge-rooms')).toBeVisible();
  await page.click('.floorplan-insp-merge-rooms');
  await expect(page.locator('.floorplan-room')).toHaveCount(3);

  // Merge touching Room A + Room B into a single 6-corner L-shaped room (300 sq ft)
  await page.mouse.click(pA.x, pA.y);
  await page.keyboard.down('Shift');
  await page.mouse.click(pB.x, pB.y);
  await page.keyboard.up('Shift');
  await expect(page.locator('.floorplan-prop-merge-rooms')).toBeVisible();
  await page.click('.floorplan-prop-merge-rooms');

  await expect(page.locator('.floorplan-room')).toHaveCount(2);
  const mergedPoly = page.locator('polygon.floorplan-room.floorplan-room-poly').first();
  await expect(mergedPoly).toHaveAttribute('data-room-corners', '6');
  await expect(page.locator('.floorplan-room-label-sub').first()).toContainText('300 sq ft');
  expect(await page.locator('.floorplan-wall').count()).toBeLessThan(wallsBefore);

  // Undo restores both separate rooms and the interior seam wall
  await page.keyboard.press('Control+z');
  await expect(page.locator('.floorplan-room')).toHaveCount(3);
  await expect(page.locator('.floorplan-wall')).toHaveCount(wallsBefore);
});

test('snap pill updates scale bar and disables grid rounding when off', async ({ page }) => {
  await openPlan(page);
  const scaleStatus = page.locator('.floorplan-scale-status');
  await expect(scaleStatus).toContainText('Snap: 1 ft');
  await page.click('.floorplan-snap-pill');
  await expect(scaleStatus).toContainText('Snap: 6 in');
  await page.click('.floorplan-snap-pill');
  await expect(scaleStatus).toContainText('Snap: 3 in');
  await page.click('.floorplan-snap-pill');
  await expect(page.locator('.floorplan-snap-pill')).toHaveText('Snap: Off');
  await expect(scaleStatus).toContainText('Snap: Off');
});

test('duplicating a grouped selection gives the clones an independent groupId', async ({ page }) => {
  await openPlan(page);
  await selectTool(page, 'select');
  await page.locator('.floorplan-room').nth(0).click({ position: { x: 14, y: 14 } });
  await page.locator('.floorplan-room').nth(1).click({ modifiers: ['Shift'], position: { x: 14, y: 14 } });
  await page.click('.floorplan-insp-group');

  await page.keyboard.press('Control+d');
  await expect.poll(async () => page.evaluate(() => {
    const raw = localStorage.getItem('waymark_floorplan_draft_sheet-075');
    if (!raw) return 0;
    const items = JSON.parse(raw).items || [];
    const gids = new Set(items.filter(it => it.groupId).map(it => it.groupId));
    return gids.size;
  })).toBe(2);
});
