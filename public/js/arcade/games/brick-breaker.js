/* ============================================================
   arcade/games/brick-breaker.js — Neon Brick Breaker
   6 stages, Armored & TNT bricks, 6 power-up capsules, multi-ball,
   lasers, fireball pierce, keyboard + mouse/touch tracking & SFX.
   ============================================================ */

import { registerGame } from '../engine.js';
import {
  VIRTUAL_W, VIRTUAL_H, drawRect, drawCircle, drawGradientRect,
  drawText, drawRoundRect, strokeRoundRect, drawGlowCircle,
  drawShadowText, getCtx,
} from '../renderer.js';
import { INPUT, getMousePos, consumeClick } from '../input.js';
import { clamp } from '../physics.js';
import { playBounce, playPowerup, playExplosion, playLaser, playHit, playWin, playLose, playCombo } from '../sfx.js';

const COLS = 12;
const BRICK_W = 46;
const BRICK_H = 16;
const BRICK_GAP = 4;
const GRID_X = (VIRTUAL_W - (COLS * (BRICK_W + BRICK_GAP) - BRICK_GAP)) / 2;
const GRID_Y = 44;

const PADDLE_Y = 330;
const BASE_PW = 86;
const PADDLE_H = 12;

const STAGE_PALETTES = ['#38bdf8', '#818cf8', '#f472b6', '#facc15', '#4ade80', '#fb923c'];
const POWER_CAPS = [
  { id: 'multi', label: 'M', color: '#38bdf8', name: 'MULTI-BALL!' },
  { id: 'wide', label: 'W', color: '#4ade80', name: 'WIDE PADDLE!' },
  { id: 'laser', label: 'L', color: '#f472b6', name: 'LASERS!' },
  { id: 'fire', label: 'F', color: '#fb923c', name: 'FIREBALL!' },
  { id: 'slow', label: 'S', color: '#a78bfa', name: 'SLOW-MO!' },
  { id: 'life', label: '+1', color: '#facc15', name: 'EXTRA LIFE!' },
];

function buildStage(stageNum) {
  const bricks = [];
  const pattern = (stageNum - 1) % 6;
  const rows = 5 + Math.min(2, Math.floor((stageNum - 1) / 2));

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < COLS; c++) {
      if (pattern === 1 && (r + c) % 2 === 1 && r > 0) continue;
      if (pattern === 2 && Math.abs(c - 5.5) > r + 1.5) continue;
      if (pattern === 3 && (c === 3 || c === 8) && r < rows - 1) continue;
      if (pattern === 4 && r % 2 === 1 && (c % 3 === 1)) continue;

      let kind = 'norm';
      let hp = 1;
      if ((r === 0 && stageNum >= 2) || (pattern === 5 && r % 2 === 0 && c % 2 === 0)) {
        kind = 'armor';
        hp = stageNum >= 4 ? 3 : 2;
      } else if ((r === 2 && (c === 2 || c === 9)) || (pattern === 3 && r === 1 && (c === 5 || c === 6))) {
        kind = 'tnt';
        hp = 1;
      }

      bricks.push({
        r,
        c,
        x: GRID_X + c * (BRICK_W + BRICK_GAP),
        y: GRID_Y + r * (BRICK_H + BRICK_GAP),
        w: BRICK_W,
        h: BRICK_H,
        hp,
        maxHp: hp,
        kind,
        color: STAGE_PALETTES[(r + stageNum) % STAGE_PALETTES.length],
      });
    }
  }
  return bricks;
}

function createState() {
  return {
    px: VIRTUAL_W / 2,
    pw: BASE_PW,
    lastMouseX: -1,
    lives: 3,
    score: 0,
    stage: 1,
    combo: 0,
    wideTimer: 0,
    laserTimer: 0,
    fireTimer: 0,
    slowTimer: 0,
    laserCd: 0,
    bricks: buildStage(1),
    balls: [{ x: VIRTUAL_W / 2, y: PADDLE_Y - 8, vx: 3.1, vy: -4.2, r: 6, stuck: true }],
    capsules: [],
    lasers: [],
    gameover: false,
  };
}

function damageBrick(st, idx, ctx) {
  const b = st.bricks[idx];
  if (!b) return;
  b.hp--;
  if (b.hp > 0) {
    playHit();
    ctx.fx?.burst(b.x + b.w / 2, b.y + b.h / 2, '#e2e8f0', 5, { speed: 2, gravity: 0.05 });
    return;
  }

  st.combo++;
  const pts = (b.kind === 'armor' ? 90 : b.kind === 'tnt' ? 120 : 50) * Math.min(4, 1 + Math.floor(st.combo / 4));
  st.score += pts;
  const cx = b.x + b.w / 2;
  const cy = b.y + b.h / 2;
  st.bricks.splice(idx, 1);

  if (b.kind === 'tnt') {
    playExplosion();
    ctx.fx?.ring(cx, cy, '#fb923c', 58, 18);
    ctx.fx?.shake(6, 12);
    ctx.fx?.burst(cx, cy, '#fb923c', 22, { speed: 4.5, gravity: 0.08 });
    // Splash damage neighboring bricks
    for (let j = st.bricks.length - 1; j >= 0; j--) {
      const nb = st.bricks[j];
      if (Math.abs(nb.r - b.r) <= 1 && Math.abs(nb.c - b.c) <= 1) {
        damageBrick(st, j, ctx);
      }
    }
  } else {
    if (st.combo >= 4) playCombo(st.combo);
    else playBounce(1.2);
    ctx.fx?.burst(cx, cy, b.color, 10, { speed: 3, gravity: 0.08, square: true });
    if (Math.random() < 0.22) {
      const cap = POWER_CAPS[Math.floor(Math.random() * POWER_CAPS.length)];
      st.capsules.push({ x: cx, y: cy, vy: 2.1, ...cap });
    }
  }
}

function applyCapsule(st, cap, ctx) {
  playPowerup();
  ctx.fx?.text(st.px, PADDLE_Y - 18, cap.name, cap.color, { size: 12 });
  if (cap.id === 'multi') {
    const src = st.balls[0];
    if (src) {
      st.balls.push({ x: src.x, y: src.y, vx: -3.2, vy: -4.1, r: 6, stuck: false });
      st.balls.push({ x: src.x, y: src.y, vx: 3.2, vy: -4.1, r: 6, stuck: false });
    }
  } else if (cap.id === 'wide') {
    st.wideTimer = 600;
    st.pw = 130;
  } else if (cap.id === 'laser') {
    st.laserTimer = 540;
  } else if (cap.id === 'fire') {
    st.fireTimer = 420;
  } else if (cap.id === 'slow') {
    st.slowTimer = 420;
  } else if (cap.id === 'life') {
    st.lives = Math.min(6, st.lives + 1);
  }
}

function notifyEnd(ctx, st) {
  if (ctx._endNotified || !ctx.onGameEnd) return;
  ctx._endNotified = true;
  ctx.onGameEnd({
    gameName: 'Neon Brick Breaker',
    winner: `Stage ${st.stage}`,
    outcome: st.stage >= 3 ? 'win' : 'complete',
    score: st.score,
    scoreText: `${st.score} pts`,
    summary: `Cleared to Stage ${st.stage} with ${st.score.toLocaleString()} pts!`,
  });
}

function simulate(ctx, frame, localInput) {
  const st = ctx.state;
  if (ctx.fx) ctx.fx.update();
  if (st.gameover) {
    notifyEnd(ctx, st);
    return;
  }

  if (st.wideTimer > 0) {
    st.wideTimer--;
    if (st.wideTimer === 0) st.pw = BASE_PW;
  }
  if (st.laserTimer > 0) st.laserTimer--;
  if (st.fireTimer > 0) st.fireTimer--;
  if (st.slowTimer > 0) st.slowTimer--;
  if (st.laserCd > 0) st.laserCd--;

  // Keyboard movement
  if (localInput & INPUT.LEFT) st.px -= 6.4;
  if (localInput & INPUT.RIGHT) st.px += 6.4;

  // Mouse tracking when mouse actually moves
  const mouse = getMousePos();
  if (mouse.x > 0 && Math.abs(mouse.x - st.lastMouseX) > 0.5) {
    st.lastMouseX = mouse.x;
    st.px = mouse.x;
  }
  st.px = clamp(st.px, st.pw / 2 + 8, VIRTUAL_W - st.pw / 2 - 8);

  const clicked = consumeClick();
  const launchPressed = (localInput & (INPUT.ACTION1 | INPUT.UP)) || clicked;

  if (launchPressed) {
    for (const b of st.balls) {
      if (b.stuck) {
        b.stuck = false;
        b.vy = -4.6;
        b.vx = (b.x - st.px) * 0.08 || 2.8;
        playBounce(1.1);
      }
    }
    if (st.laserTimer > 0 && st.laserCd === 0) {
      st.lasers.push({ x: st.px - st.pw / 2 + 8, y: PADDLE_Y - 4 });
      st.lasers.push({ x: st.px + st.pw / 2 - 8, y: PADDLE_Y - 4 });
      st.laserCd = 16;
      playLaser();
    }
  }

  // Lasers
  for (let i = st.lasers.length - 1; i >= 0; i--) {
    const l = st.lasers[i];
    l.y -= 8.5;
    let hit = false;
    for (let j = st.bricks.length - 1; j >= 0; j--) {
      const b = st.bricks[j];
      if (l.x >= b.x && l.x <= b.x + b.w && l.y >= b.y && l.y <= b.y + b.h) {
        damageBrick(st, j, ctx);
        hit = true;
        break;
      }
    }
    if (hit || l.y < 0) st.lasers.splice(i, 1);
  }

  // Capsules
  for (let i = st.capsules.length - 1; i >= 0; i--) {
    const c = st.capsules[i];
    c.y += c.vy;
    if (c.y >= PADDLE_Y - 6 && c.y <= PADDLE_Y + PADDLE_H && Math.abs(c.x - st.px) <= st.pw / 2 + 10) {
      applyCapsule(st, c, ctx);
      st.capsules.splice(i, 1);
      continue;
    }
    if (c.y > VIRTUAL_H + 16) st.capsules.splice(i, 1);
  }

  // Balls
  const speedScale = st.slowTimer > 0 ? 0.68 : 1;
  for (let bi = st.balls.length - 1; bi >= 0; bi--) {
    const ball = st.balls[bi];
    if (ball.stuck) {
      ball.x = st.px;
      ball.y = PADDLE_Y - ball.r - 1;
      continue;
    }

    ball.x += ball.vx * speedScale;
    ball.y += ball.vy * speedScale;

    if (frame % 2 === 0) {
      ctx.fx?.trail(ball.x, ball.y, ball.r * 0.7, st.fireTimer > 0 ? '#fb923c' : '#38bdf8', 8);
    }

    if (ball.x - ball.r < 6) { ball.x = 6 + ball.r; ball.vx = Math.abs(ball.vx); playBounce(0.9); }
    if (ball.x + ball.r > VIRTUAL_W - 6) { ball.x = VIRTUAL_W - 6 - ball.r; ball.vx = -Math.abs(ball.vx); playBounce(0.9); }
    if (ball.y - ball.r < 32) { ball.y = 32 + ball.r; ball.vy = Math.abs(ball.vy); playBounce(0.95); }

    // Paddle bounce
    if (ball.vy > 0 && ball.y + ball.r >= PADDLE_Y && ball.y - ball.r <= PADDLE_Y + PADDLE_H &&
        ball.x >= st.px - st.pw / 2 - 4 && ball.x <= st.px + st.pw / 2 + 4) {
      const hitOffset = clamp((ball.x - st.px) / (st.pw / 2), -1, 1);
      const speed = Math.min(7.5, Math.hypot(ball.vx, ball.vy) * 1.015);
      const angle = hitOffset * 1.15;
      ball.vx = Math.sin(angle) * speed;
      ball.vy = -Math.cos(angle) * speed;
      ball.y = PADDLE_Y - ball.r;
      st.combo = 0;
      playBounce(1.05);
      ctx.fx?.burst(ball.x, PADDLE_Y, '#38bdf8', 6, { speed: 2, gravity: 0.05 });
    }

    // Brick collision
    for (let j = st.bricks.length - 1; j >= 0; j--) {
      const br = st.bricks[j];
      const cx = clamp(ball.x, br.x, br.x + br.w);
      const cy = clamp(ball.y, br.y, br.y + br.h);
      const dx = ball.x - cx, dy = ball.y - cy;
      if (dx * dx + dy * dy <= ball.r * ball.r) {
        if (st.fireTimer <= 0) {
          if (Math.abs(dx) > Math.abs(dy)) ball.vx = -ball.vx;
          else ball.vy = -ball.vy;
        }
        damageBrick(st, j, ctx);
        if (st.fireTimer <= 0) break;
      }
    }

    if (ball.y - ball.r > VIRTUAL_H + 12) {
      st.balls.splice(bi, 1);
    }
  }

  if (st.balls.length === 0) {
    st.lives--;
    st.combo = 0;
    st.wideTimer = 0;
    st.pw = BASE_PW;
    st.laserTimer = 0;
    st.fireTimer = 0;
    playLose();
    ctx.fx?.shake(6, 12);
    if (st.lives <= 0) {
      st.gameover = true;
      notifyEnd(ctx, st);
      return;
    }
    st.balls.push({ x: st.px, y: PADDLE_Y - 8, vx: 3.1, vy: -4.2, r: 6, stuck: true });
  }

  if (st.bricks.length === 0) {
    st.stage++;
    st.score += 500;
    st.bricks = buildStage(st.stage);
    st.balls = [{ x: st.px, y: PADDLE_Y - 8, vx: 3.2, vy: -4.4, r: 6, stuck: true }];
    playWin();
    ctx.fx?.confetti();
    ctx.fx?.text(VIRTUAL_W / 2, VIRTUAL_H / 2, `STAGE ${st.stage}!`, '#fde047', { size: 24, life: 60 });
  }
}

function renderGame(ctx) {
  const st = ctx.state;
  const shook = ctx.fx ? ctx.fx.applyShake() : false;

  drawGradientRect(0, 0, VIRTUAL_W, VIRTUAL_H, '#060919', '#111827');
  strokeRoundRect(4, 30, VIRTUAL_W - 8, VIRTUAL_H - 34, 8, 'rgba(56,189,248,0.28)', 2);

  for (const b of st.bricks) {
    const col = b.kind === 'tnt' ? '#f97316' : b.color;
    drawRoundRect(b.x, b.y, b.w, b.h, 3, col);
    if (b.kind === 'armor') {
      strokeRoundRect(b.x + 1, b.y + 1, b.w - 2, b.h - 2, 3, '#f8fafc', 1.5);
      drawText(String(b.hp), b.x + b.w / 2, b.y + b.h / 2 + 1, { size: 9, align: 'center', baseline: 'middle', color: '#0f172a', bold: true });
    } else if (b.kind === 'tnt') {
      drawText('TNT', b.x + b.w / 2, b.y + b.h / 2 + 1, { size: 8, align: 'center', baseline: 'middle', color: '#0f172a', bold: true });
    }
  }

  for (const c of st.capsules) {
    drawRoundRect(c.x - 10, c.y - 6, 20, 12, 6, c.color);
    drawText(c.label, c.x, c.y + 1, { size: 8, align: 'center', baseline: 'middle', color: '#0f172a', bold: true });
  }

  for (const l of st.lasers) {
    drawRect(l.x - 1.5, l.y - 8, 3, 12, '#f472b6');
  }

  // Paddle
  const pCol = st.laserTimer > 0 ? '#f472b6' : st.wideTimer > 0 ? '#4ade80' : '#38bdf8';
  drawRoundRect(st.px - st.pw / 2, PADDLE_Y, st.pw, PADDLE_H, 6, pCol);
  drawRect(st.px - st.pw / 2 + 8, PADDLE_Y + 2, st.pw - 16, 3, 'rgba(255,255,255,0.45)');

  for (const ball of st.balls) {
    const col = st.fireTimer > 0 ? '#fb923c' : '#f8fafc';
    const glow = st.fireTimer > 0 ? '#f97316' : '#38bdf8';
    drawGlowCircle(ball.x, ball.y, ball.r, col, glow, 10);
  }

  if (ctx.fx) ctx.fx.render();

  drawRect(0, 0, VIRTUAL_W, 28, 'rgba(15,23,42,0.85)');
  drawShadowText(`SCORE ${st.score.toLocaleString()}`, 14, 19, { size: 12, color: '#f8fafc', bold: true });
  drawText(`STAGE ${st.stage}`, VIRTUAL_W / 2, 19, { size: 11, align: 'center', color: '#fde047', bold: true });
  drawText(`♥ ${st.lives}`, VIRTUAL_W - 14, 19, { size: 12, align: 'right', color: '#4ade80', bold: true });

  if (st.balls.some(b => b.stuck)) {
    drawShadowText('Move Mouse or ← →  |  Space / Click to Launch', VIRTUAL_W / 2, VIRTUAL_H - 12, {
      size: 10, align: 'center', color: '#cbd5e1',
    });
  }

  if (ctx.userPaused) {
    drawRect(0, 0, VIRTUAL_W, VIRTUAL_H, 'rgba(2,6,23,0.6)');
    drawShadowText('PAUSED', VIRTUAL_W / 2, VIRTUAL_H / 2, { size: 28, align: 'center', baseline: 'middle', color: '#f8fafc', bold: true });
  }

  if (shook) getCtx()?.restore();
}

registerGame({
  key: 'brick-breaker',
  name: 'Neon Brick Breaker',
  description: '6 neon stages, TNT & armored bricks, multi-ball, lasers & power-ups',
  icon: '🧱',
  category: 'arcade',
  accent: '#fb923c',
  maxPlayers: 1,
  tickRate: 60,
  netModel: 'solo',
  modes: ['solo'],
  inputSchema: ['left', 'right', 'action1', 'click'],
  touchMode: 'paddle',
  controls: 'Paddle: Mouse / ← → / A D  |  Launch / Laser: Space / Z / Click',

  init(ctx) {
    ctx.state = createState();
  },
  update(ctx, frame, localInput) {
    simulate(ctx, frame, localInput);
  },
  render(ctx) {
    renderGame(ctx);
  },
  serialize(ctx) {
    const st = ctx.state;
    const buf = new ArrayBuffer(12);
    const v = new DataView(buf);
    v.setInt32(0, Math.round(st.px * 100), true);
    v.setInt32(4, st.score, true);
    v.setUint16(8, st.stage, true);
    v.setUint8(10, st.lives);
    v.setUint8(11, st.gameover ? 1 : 0);
    return new Uint8Array(buf);
  },
  deserialize(ctx, data) {
    const st = ctx.state;
    const v = new DataView(data.buffer, data.byteOffset, data.byteLength);
    st.px = v.getInt32(0, true) / 100;
    st.score = v.getInt32(4, true);
    st.stage = v.getUint16(8, true);
    st.lives = v.getUint8(10);
    st.gameover = v.getUint8(11) === 1;
  },
  cleanup(ctx) {
    ctx.state = null;
  },
});

export default 'brick-breaker';
