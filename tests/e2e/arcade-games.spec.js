// @ts-check
/* ============================================================
   arcade-games.spec.js — Tests for all 12 Waymark Arcade games,
   Checkers pieceColor fix, Chess/Connect4 AI, FX/SFX & Lobby UI.
   ============================================================ */
const { test, expect } = require('@playwright/test');
const { setupApp, navigateToSheet } = require('../helpers/test-utils');

const ALL_KEYS = [
  'asteroid-drift',
  'block-drop',
  'brick-breaker',
  'checkers',
  'chess',
  'connect-four',
  'cyber-snake',
  'neon-hockey',
  'slime-soccer',
  'slime-volley',
  'star-blaster',
  'tank-arena',
];

test('all 12 games are registered with complete metadata', async ({ page }) => {
  await setupApp(page);
  const games = await page.evaluate(async () => {
    await import('/js/templates/arcade/index.js');
    const { getGameList } = await import('/js/templates/arcade/helpers.js');
    return getGameList();
  });

  expect(games.length).toBe(12);
  for (const key of ALL_KEYS) {
    const g = games.find(item => item.key === key);
    expect(g).toBeTruthy();
    expect(typeof g.name).toBe('string');
    expect(typeof g.icon).toBe('string');
    expect(typeof g.category).toBe('string');
    expect(Array.isArray(g.modes)).toBe(true);
    expect(g.modes.length).toBeGreaterThanOrEqual(1);
    expect(typeof g.controls).toBe('string');
  }
});

test('every game initializes, simulates 15 ticks, renders, serializes, and cleans up without error', async ({ page }) => {
  await setupApp(page);
  const results = await page.evaluate(async (keys) => {
    await import('/js/templates/arcade/index.js');
    const { getGame, createContext } = await import('/js/arcade/engine.js');
    const { initRenderer, destroyRenderer } = await import('/js/arcade/renderer.js');
    const { createFX } = await import('/js/arcade/fx.js');

    const canvas = document.createElement('canvas');
    canvas.width = 640;
    canvas.height = 360;
    document.body.appendChild(canvas);
    initRenderer(canvas);

    const out = [];
    for (const key of keys) {
      const game = getGame(key);
      const ctx = createContext();
      ctx.game = game;
      ctx.gameKey = key;
      ctx.mode = game.modes?.includes('ai') ? 'ai' : 'solo';
      ctx.fx = createFX();
      let error = null;
      let snapLen = 0;
      try {
        game.init(ctx);
        for (let f = 0; f < 15; f++) {
          game.update(ctx, f, f % 2 === 0 ? 0x12 : 0x04, 0);
        }
        const snap = game.serialize(ctx);
        snapLen = snap ? snap.byteLength : 0;
        game.deserialize(ctx, snap);
        game.render(ctx, snap, ctx.state, 0.5);
        game.cleanup(ctx);
      } catch (e) {
        error = e.message || String(e);
      }
      out.push({ key, error, snapLen });
    }

    destroyRenderer();
    document.body.removeChild(canvas);
    return out;
  }, ALL_KEYS);

  for (const r of results) {
    expect(r.error, `Game ${r.key} failed: ${r.error}`).toBeNull();
    expect(r.snapLen).toBeGreaterThan(0);
  }
});

test('checkers checkersColor classifies white, black, and empty pieces properly', async ({ page }) => {
  await setupApp(page);
  const res = await page.evaluate(async () => {
    const { checkersColor, generateMoves } = await import('/js/arcade/games/checkers.js');
    const board = new Uint8Array(32);
    for (let i = 0; i < 12; i++) board[i] = 3; // B_MAN
    for (let i = 20; i < 32; i++) board[i] = 1; // W_MAN
    return {
      empty: checkersColor(0),
      wMan: checkersColor(1),
      wKing: checkersColor(2),
      bMan: checkersColor(3),
      bKing: checkersColor(4),
      whiteMoves: generateMoves(board, 0).length,
      blackMoves: generateMoves(board, 1).length,
    };
  });

  expect(res.empty).toBe(-1);
  expect(res.wMan).toBe(0);
  expect(res.wKing).toBe(0);
  expect(res.bMan).toBe(1);
  expect(res.bKing).toBe(1);
  expect(res.whiteMoves).toBe(7);
  expect(res.blackMoves).toBe(7);
});

test('connect-four detects 4-in-a-row win and AI replies in AI mode', async ({ page }) => {
  await setupApp(page);
  const res = await page.evaluate(async () => {
    const { dropDisc, findWinner } = await import('/js/arcade/games/connect-four.js');
    const { getGame, createContext } = await import('/js/arcade/engine.js');
    const game = getGame('connect-four');
    const ctx = createContext();
    ctx.game = game;
    ctx.mode = 'ai';
    ctx.aiDifficulty = 'easy';
    game.init(ctx);

    // P1 drops col 3
    dropDisc(ctx, 3, false);
    const turnAfterP1 = ctx.state.turn;
    // Step ticks so drop animation + AI delay complete
    for (let f = 0; f < 35; f++) game.update(ctx, f, 0, 0);
    const turnAfterAI = ctx.state.turn;

    // Test win detection on synthetic board
    const winBoard = new Uint8Array(42);
    winBoard[35] = 1; winBoard[36] = 1; winBoard[37] = 1; winBoard[38] = 1;
    const win = findWinner(winBoard);

    return {
      turnAfterP1,
      turnAfterAI,
      movesCount: ctx.state.movesCount,
      winDetected: Boolean(win && win.winner === 1 && win.cells.length === 4),
    };
  });

  expect(res.turnAfterP1).toBe(1);
  expect(res.turnAfterAI).toBe(0);
  expect(res.movesCount).toBe(2);
  expect(res.winDetected).toBe(true);
});

test('chess AI responds with a legal black move after white moves in AI mode', async ({ page }) => {
  await setupApp(page);
  const res = await page.evaluate(async () => {
    await import('/js/arcade/games/chess.js');
    const { getGame, createContext } = await import('/js/arcade/engine.js');
    const { initRenderer, destroyRenderer } = await import('/js/arcade/renderer.js');

    const canvas = document.createElement('canvas');
    canvas.width = 640;
    canvas.height = 360;
    document.body.appendChild(canvas);
    initRenderer(canvas);

    const game = getGame('chess');
    const ctx = createContext();
    ctx.game = game;
    ctx.mode = 'ai';
    ctx.aiDifficulty = 'easy';
    game.init(ctx);

    const { startMouseInput, stopMouseInput } = await import('/js/arcade/input.js');
    const { pageToVirtual, getScale } = await import('/js/arcade/renderer.js');
    startMouseInput(canvas, pageToVirtual);

    // Simulate White clicking e2 (row 6, col 4) then e4 (row 4, col 4)
    const SQ = 38;
    const BX = (640 - SQ * 8) / 2;
    const BY = (360 - SQ * 8) / 2;
    const clickAt = (r, c) => {
      const rect = canvas.getBoundingClientRect();
      const scale = getScale();
      const x = rect.left + (BX + c * SQ + SQ / 2) * scale;
      const y = rect.top + (BY + r * SQ + SQ / 2) * scale;
      canvas.dispatchEvent(new MouseEvent('click', { clientX: x, clientY: y, bubbles: true }));
    };

    clickAt(6, 4);
    game.update(ctx, 0, 0, 0);
    clickAt(4, 4);
    game.update(ctx, 1, 0, 0);

    const turnAfterWhite = ctx.state.turn;
    for (let f = 2; f < 16; f++) game.update(ctx, f, 0, 0);

    stopMouseInput(canvas);
    destroyRenderer();
    document.body.removeChild(canvas);

    return {
      turnAfterWhite,
      turnAfterAI: ctx.state.turn,
      historyLen: ctx.state.moveHistory.length,
    };
  });

  expect(res.turnAfterWhite).toBe(1);
  expect(res.turnAfterAI).toBe(0);
  expect(res.historyLen).toBe(2);
});

test('sfx and fx modules run cleanly in headless browser', async ({ page }) => {
  await setupApp(page);
  const res = await page.evaluate(async () => {
    const sfx = await import('/js/arcade/sfx.js');
    const { createFX } = await import('/js/arcade/fx.js');
    const { initRenderer, destroyRenderer } = await import('/js/arcade/renderer.js');

    const canvas = document.createElement('canvas');
    canvas.width = 640; canvas.height = 360;
    document.body.appendChild(canvas);
    initRenderer(canvas);

    sfx.setMuted(true);
    sfx.playClick();
    sfx.playBounce();
    sfx.playExplosion();
    sfx.playWin();

    const fx = createFX();
    fx.burst(100, 100, '#38bdf8', 10);
    fx.ring(100, 100, '#facc15', 30, 10);
    fx.text(100, 100, '+100', '#fff');
    fx.confetti(320, 100, 12);
    fx.shake(4, 5);
    fx.flash('#fff', 0.2, 0.05);
    fx.update();
    fx.render();
    fx.clear();

    destroyRenderer();
    document.body.removeChild(canvas);
    return { muted: sfx.isMuted() };
  });

  expect(res.muted).toBe(true);
});

test('arcade lobby filters by category, shows launchpad, and opens/closes game modal', async ({ page }) => {
  await setupApp(page);
  await navigateToSheet(page, 'sheet-060');
  await page.waitForSelector('.arcade-game-card', { timeout: 5_000 });

  expect(await page.locator('.arcade-game-card').count()).toBe(12);

  // Filter to Board games
  await page.locator('.arcade-filter-btn[data-category="board"]').click();
  const boardCount = await page.locator('.arcade-game-card').count();
  expect(boardCount).toBe(3); // Checkers, Chess, Connect Four

  // Reset to All Games
  await page.locator('.arcade-filter-btn[data-category="all"]').click();
  expect(await page.locator('.arcade-game-card').count()).toBe(12);

  // Select Star Blaster and launch via Launchpad
  await page.locator('.arcade-game-card[data-game="star-blaster"]').click();
  await expect(page.locator('.arcade-launchpad-title')).toContainText('Star Blaster');
  await page.locator('.arcade-launch-primary').click();

  await page.waitForSelector('.arcade-modal .arcade-canvas', { timeout: 5_000 });
  await expect(page.locator('.arcade-modal-title')).toContainText('Star Blaster');

  // Close with Escape
  await page.keyboard.press('Escape');
  await expect(page.locator('.arcade-modal')).toHaveCount(0);
});

test('arcade appears in Create New Waymark modal with default headers', async ({ page }) => {
  await setupApp(page);
  await page.locator('#menu-create-btn').click();
  await expect(page.locator('#create-sheet-modal')).toBeVisible();

  const arcadeCard = page.locator('.create-sheet-card', {
    has: page.locator('.create-sheet-card-name', { hasText: /^Arcade$/ }),
  });
  await expect(arcadeCard).toBeVisible();
  await expect(arcadeCard.locator('.create-sheet-card-headers')).toContainText('Game, Player 1, Player 2, Score, Status, Date');
  await arcadeCard.click();
  await expect(arcadeCard).toHaveClass(/selected/);
});

test('sidebar Arcade button navigates to standalone arcade view and launches a game', async ({ page }) => {
  await setupApp(page);
  await page.locator('#menu-arcade-btn').click();
  await page.waitForSelector('#arcade-view .arcade-lobby', { timeout: 5_000 });
  await expect(page.locator('#menu-arcade-btn')).toHaveClass(/active/);
  expect(await page.locator('#arcade-view .arcade-game-card').count()).toBe(12);
  await expect(page.locator('#arcade-view .arcade-standalone-card')).toBeVisible();

  // Quick-play Neon Air Hockey
  await page.locator('#arcade-view .arcade-game-card[data-game="neon-hockey"] .arcade-card-play-btn').click();
  await page.waitForSelector('.arcade-modal .arcade-canvas', { timeout: 5_000 });
  await expect(page.locator('.arcade-modal-title')).toContainText('Neon Air Hockey');
  await page.keyboard.press('Escape');
  await expect(page.locator('.arcade-modal')).toHaveCount(0);
});
