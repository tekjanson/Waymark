/* ============================================================
   arcade/games/cyber-snake.js — Cyber Snake (Solo & 2P Versus)
   32×18 neon grid, speed boost, golden bonus orbs, combo streak,
   deterministic rollback state for 2P online & local play.
   ============================================================ */

import { registerGame } from '../engine.js';
import {
  VIRTUAL_W, VIRTUAL_H, drawRect, drawCircle, drawGradientRect,
  drawText, drawRoundRect, drawGlowCircle, drawShadowText, getCtx,
} from '../renderer.js';
import { INPUT } from '../input.js';
import { playEat, playExplosion, playPowerup, playWin, playLose, playScore } from '../sfx.js';

const GRID_W = 32;
const GRID_H = 18;
const CELL = 18;
const OFF_X = (VIRTUAL_W - GRID_W * CELL) / 2;
const OFF_Y = 30;

const DIRS = [
  { x: 1, y: 0 },  // 0: right
  { x: 0, y: 1 },  // 1: down
  { x: -1, y: 0 }, // 2: left
  { x: 0, y: -1 }, // 3: up
];

const WIN_ROUNDS = 3;

function nextRand(seed) {
  return (Math.imul(seed, 1664525) + 1013904223) >>> 0;
}

function createSnake(x, y, dir) {
  const body = [];
  const d = DIRS[dir];
  for (let i = 0; i < 4; i++) {
    body.push({ x: x - d.x * i, y: y - d.y * i });
  }
  return { body, dir, nextDir: dir, grow: 0, boost: false, alive: true };
}

function createState(isVersus) {
  const st = {
    seed: 0x13572468,
    isVersus,
    tick: 0,
    s1: createSnake(6, 9, 0),
    s2: isVersus ? createSnake(25, 9, 2) : null,
    food: { x: 16, y: 9 },
    gold: null,
    goldTimer: 0,
    hazards: [],
    score1: 0,
    score2: 0,
    roundWins1: 0,
    roundWins2: 0,
    combo: 0,
    comboTimer: 0,
    phase: 'play', // 'play' | 'roundover' | 'gameover'
    timer: 0,
    winner: -1,
  };
  placeFood(st);
  return st;
}

function isOccupied(st, x, y) {
  if (st.s1.body.some(seg => seg.x === x && seg.y === y)) return true;
  if (st.s2 && st.s2.body.some(seg => seg.x === x && seg.y === y)) return true;
  if (st.hazards.some(h => h.x === x && h.y === y)) return true;
  return false;
}

function placeFood(st) {
  for (let tries = 0; tries < 60; tries++) {
    st.seed = nextRand(st.seed);
    const fx = st.seed % GRID_W;
    st.seed = nextRand(st.seed);
    const fy = st.seed % GRID_H;
    if (!isOccupied(st, fx, fy)) {
      st.food = { x: fx, y: fy };
      return;
    }
  }
  st.food = { x: 15, y: 8 };
}

function applyDirInput(snake, input) {
  if (!snake) return;
  let want = snake.dir;
  if (input & INPUT.RIGHT) want = 0;
  else if (input & INPUT.DOWN) want = 1;
  else if (input & INPUT.LEFT) want = 2;
  else if (input & INPUT.UP) want = 3;
  // Disallow 180-degree reversal
  if ((want + 2) % 4 !== snake.dir) {
    snake.nextDir = want;
  }
  snake.boost = Boolean(input & INPUT.ACTION1);
}

function stepSnake(st, snake, other, ctx, fresh, isP1) {
  if (!snake || !snake.alive) return;
  snake.dir = snake.nextDir;
  const head = snake.body[0];
  const d = DIRS[snake.dir];
  const nx = head.x + d.x;
  const ny = head.y + d.y;

  if (nx < 0 || nx >= GRID_W || ny < 0 || ny >= GRID_H) {
    snake.alive = false;
    return;
  }
  if (st.hazards.some(h => h.x === nx && h.y === ny)) {
    snake.alive = false;
    return;
  }
  if (snake.body.slice(0, -1).some(s => s.x === nx && s.y === ny)) {
    snake.alive = false;
    return;
  }
  if (other && other.alive && other.body.some(s => s.x === nx && s.y === ny)) {
    snake.alive = false;
    return;
  }

  snake.body.unshift({ x: nx, y: ny });
  if (snake.grow > 0) snake.grow--;
  else snake.body.pop();

  const cx = OFF_X + nx * CELL + CELL / 2;
  const cy = OFF_Y + ny * CELL + CELL / 2;

  if (nx === st.food.x && ny === st.food.y) {
    snake.grow += 2;
    st.combo = Math.min(8, st.combo + 1);
    st.comboTimer = 240;
    const pts = 50 + (st.combo - 1) * 15;
    if (isP1) st.score1 += pts; else st.score2 += pts;
    placeFood(st);
    if (fresh) {
      playEat();
      ctx.fx?.burst(cx, cy, '#4ade80', 12, { speed: 2.8, gravity: 0 });
      ctx.fx?.text(cx, cy - 8, `+${pts}`, '#4ade80', { size: 11 });
    }
    // Occasionally spawn gold orb
    if (!st.gold && (st.seed % 4 === 0)) {
      st.seed = nextRand(st.seed);
      const gx = st.seed % GRID_W;
      st.seed = nextRand(st.seed);
      const gy = st.seed % GRID_H;
      if (!isOccupied(st, gx, gy)) {
        st.gold = { x: gx, y: gy };
        st.goldTimer = 260;
      }
    }
    // Solo hazard ramp every 400 pts
    if (!st.isVersus && st.score1 % 250 === 0 && st.hazards.length < 14) {
      st.seed = nextRand(st.seed);
      const hx = st.seed % GRID_W;
      st.seed = nextRand(st.seed);
      const hy = st.seed % GRID_H;
      if (!isOccupied(st, hx, hy) && Math.abs(hx - nx) + Math.abs(hy - ny) > 4) {
        st.hazards.push({ x: hx, y: hy });
      }
    }
  }

  if (st.gold && nx === st.gold.x && ny === st.gold.y) {
    snake.grow += 3;
    if (isP1) st.score1 += 200; else st.score2 += 200;
    st.gold = null;
    if (fresh) {
      playPowerup();
      ctx.fx?.burst(cx, cy, '#facc15', 16, { speed: 3.4, gravity: 0 });
      ctx.fx?.text(cx, cy - 10, '+200 GOLD!', '#facc15', { size: 12 });
    }
  }
}

function resetRound(st) {
  st.s1 = createSnake(6, 9, 0);
  st.s2 = st.isVersus ? createSnake(25, 9, 2) : null;
  st.phase = 'play';
  st.gold = null;
  st.hazards = [];
  placeFood(st);
}

function notifyEnd(ctx, st) {
  if (ctx._endNotified || !ctx.onGameEnd) return;
  ctx._endNotified = true;
  if (!st.isVersus) {
    ctx.onGameEnd({
      gameName: 'Cyber Snake',
      winner: 'Run Complete',
      outcome: st.score1 >= 600 ? 'win' : 'complete',
      score: st.score1,
      scoreText: `${st.score1} pts`,
      summary: `Length ${st.s1.body.length} — ${st.score1.toLocaleString()} pts!`,
    });
    return;
  }
  const localWon = st.winner === ctx.localPlayerId;
  const opp = ctx.mode === 'local2p' ? 'Player 2' : 'Opponent';
  ctx.onGameEnd({
    gameName: 'Cyber Snake',
    winner: st.winner === 0 ? 'Player 1' : (st.winner === 1 ? opp : 'Draw'),
    outcome: ctx.mode === 'local2p' ? 'complete' : (localWon ? 'win' : 'loss'),
    score: Math.max(st.score1, st.score2),
    scoreText: `${st.roundWins1}-${st.roundWins2}`,
    summary: `Final Rounds ${st.roundWins1}–${st.roundWins2}!`,
  });
}

function simulate(ctx, frame, localInput, remoteInput) {
  const st = ctx.state;
  const fresh = frame >= (ctx._maxSimFrame || 0);
  if (frame > (ctx._maxSimFrame || 0)) ctx._maxSimFrame = frame;

  if (st.phase === 'gameover') {
    notifyEnd(ctx, st);
    return;
  }

  if (st.phase === 'roundover') {
    st.timer--;
    if (st.timer <= 0) resetRound(st);
    return;
  }

  const p0 = ctx.net ? (ctx.localPlayerId === 0 ? localInput : remoteInput) : localInput;
  const p1 = ctx.net ? (ctx.localPlayerId === 1 ? localInput : remoteInput) : remoteInput;

  applyDirInput(st.s1, p0);
  if (st.s2) applyDirInput(st.s2, p1);

  if (st.comboTimer > 0) {
    st.comboTimer--;
    if (st.comboTimer === 0) st.combo = 0;
  }
  if (st.gold) {
    st.goldTimer--;
    if (st.goldTimer <= 0) st.gold = null;
  }

  st.tick++;
  const baseInterval = st.isVersus ? 6 : Math.max(3, 7 - Math.floor(st.score1 / 350));
  const stepS1 = st.tick % (st.s1.boost ? Math.max(2, Math.floor(baseInterval / 2)) : baseInterval) === 0;
  const stepS2 = st.s2 && (st.tick % (st.s2.boost ? Math.max(2, Math.floor(baseInterval / 2)) : baseInterval) === 0);

  if (stepS1) stepSnake(st, st.s1, st.s2, ctx, fresh, true);
  if (stepS2) stepSnake(st, st.s2, st.s1, ctx, fresh, false);

  if (!st.s1.alive || (st.s2 && !st.s2.alive)) {
    if (fresh) {
      playExplosion();
      ctx.fx?.shake(6, 12);
    }
    if (!st.isVersus) {
      st.phase = 'gameover';
      notifyEnd(ctx, st);
      return;
    }
    if (!st.s1.alive && !st.s2.alive) {
      // tie round
    } else if (!st.s1.alive) {
      st.roundWins2++;
    } else {
      st.roundWins1++;
    }
    if (st.roundWins1 >= WIN_ROUNDS || st.roundWins2 >= WIN_ROUNDS) {
      st.phase = 'gameover';
      st.winner = st.roundWins1 >= WIN_ROUNDS ? 0 : 1;
      if (fresh) {
        ctx.fx?.confetti();
        if (st.winner === ctx.localPlayerId) playWin();
        else playLose();
      }
      notifyEnd(ctx, st);
    } else {
      st.phase = 'roundover';
      st.timer = 60;
      if (fresh) playScore();
    }
  }
}

function drawSnake(snake, headCol, bodyCol) {
  if (!snake) return;
  for (let i = snake.body.length - 1; i >= 0; i--) {
    const seg = snake.body[i];
    const x = OFF_X + seg.x * CELL + 1.5;
    const y = OFF_Y + seg.y * CELL + 1.5;
    const sz = CELL - 3;
    if (i === 0) {
      drawRoundRect(x, y, sz, sz, 5, headCol);
      const d = DIRS[snake.dir];
      const cx = x + sz / 2 + d.x * 3;
      const cy = y + sz / 2 + d.y * 3;
      drawCircle(cx - d.y * 3, cy + d.x * 3, 1.8, '#0f172a');
      drawCircle(cx + d.y * 3, cy - d.x * 3, 1.8, '#0f172a');
    } else {
      drawRoundRect(x + 0.5, y + 0.5, sz - 1, sz - 1, 4, bodyCol);
    }
  }
}

function renderGame(ctx) {
  const st = ctx.state;
  const shook = ctx.fx ? ctx.fx.applyShake() : false;

  drawGradientRect(0, 0, VIRTUAL_W, VIRTUAL_H, '#040914', '#0f172a');
  drawRect(OFF_X, OFF_Y, GRID_W * CELL, GRID_H * CELL, '#091122');

  // Subtle grid lines
  for (let c = 0; c <= GRID_W; c++) {
    drawRect(OFF_X + c * CELL, OFF_Y, 1, GRID_H * CELL, 'rgba(30,41,59,0.55)');
  }
  for (let r = 0; r <= GRID_H; r++) {
    drawRect(OFF_X, OFF_Y + r * CELL, GRID_W * CELL, 1, 'rgba(30,41,59,0.55)');
  }

  for (const h of st.hazards) {
    drawRoundRect(OFF_X + h.x * CELL + 2, OFF_Y + h.y * CELL + 2, CELL - 4, CELL - 4, 3, '#ef4444');
  }

  // Orbs
  drawGlowCircle(OFF_X + st.food.x * CELL + CELL / 2, OFF_Y + st.food.y * CELL + CELL / 2, 6, '#4ade80', '#22c55e', 10);
  if (st.gold) {
    drawGlowCircle(OFF_X + st.gold.x * CELL + CELL / 2, OFF_Y + st.gold.y * CELL + CELL / 2, 7, '#fde047', '#facc15', 14);
  }

  drawSnake(st.s1, '#38bdf8', '#0284c7');
  drawSnake(st.s2, '#f472b6', '#db2777');

  if (ctx.fx) ctx.fx.render();

  drawRect(0, 0, VIRTUAL_W, 26, 'rgba(15,23,42,0.85)');
  if (st.isVersus) {
    drawShadowText(`P1: ${st.roundWins1} (${st.score1})`, 16, 18, { size: 12, color: '#38bdf8', bold: true });
    drawText(`FIRST TO ${WIN_ROUNDS}`, VIRTUAL_W / 2, 18, { size: 11, align: 'center', color: '#fde047', bold: true });
    drawShadowText(`P2: ${st.roundWins2} (${st.score2})`, VIRTUAL_W - 16, 18, { size: 12, align: 'right', color: '#f472b6', bold: true });
  } else {
    drawShadowText(`SCORE ${st.score1.toLocaleString()}`, 16, 18, { size: 12, color: '#38bdf8', bold: true });
    drawText(`LENGTH ${st.s1.body.length}`, VIRTUAL_W / 2, 18, { size: 11, align: 'center', color: '#4ade80', bold: true });
    drawText(st.combo >= 2 ? `COMBO x${st.combo}` : 'HOLD SPACE BOOST', VIRTUAL_W - 16, 18, { size: 11, align: 'right', color: '#fde047' });
  }

  if (st.phase === 'roundover') {
    drawShadowText('NEXT ROUND…', VIRTUAL_W / 2, VIRTUAL_H / 2, { size: 22, align: 'center', baseline: 'middle', color: '#fde047', bold: true });
  }

  if (ctx.userPaused) {
    drawRect(0, 0, VIRTUAL_W, VIRTUAL_H, 'rgba(2,6,23,0.6)');
    drawShadowText('PAUSED', VIRTUAL_W / 2, VIRTUAL_H / 2, { size: 28, align: 'center', baseline: 'middle', color: '#f8fafc', bold: true });
  }

  if (shook) getCtx()?.restore();
}

function serializeState(ctx) {
  const st = ctx.state;
  const s1Len = st.s1.body.length;
  const s2Len = st.s2 ? st.s2.body.length : 0;
  const buf = new ArrayBuffer(36 + (s1Len + s2Len) * 2);
  const v = new DataView(buf);
  let o = 0;
  v.setUint32(o, st.seed, true); o += 4;
  v.setUint32(o, st.tick, true); o += 4;
  v.setUint32(o, st.score1, true); o += 4;
  v.setUint32(o, st.score2, true); o += 4;
  v.setUint8(o++, st.roundWins1);
  v.setUint8(o++, st.roundWins2);
  v.setUint8(o++, st.food.x);
  v.setUint8(o++, st.food.y);
  v.setUint8(o++, st.s1.dir);
  v.setUint8(o++, st.s1.nextDir);
  v.setUint8(o++, st.s1.grow);
  v.setUint8(o++, st.s1.alive ? 1 : 0);
  v.setUint8(o++, st.s2 ? st.s2.dir : 0);
  v.setUint8(o++, st.s2 ? st.s2.nextDir : 0);
  v.setUint8(o++, st.s2 ? st.s2.grow : 0);
  v.setUint8(o++, st.s2 && st.s2.alive ? 1 : 0);
  v.setUint8(o++, st.phase === 'gameover' ? 2 : st.phase === 'roundover' ? 1 : 0);
  v.setInt8(o++, st.winner);
  v.setUint16(o, s1Len, true); o += 2;
  v.setUint16(o, s2Len, true); o += 2;
  v.setUint16(o, st.timer, true); o += 2;
  for (const seg of st.s1.body) { v.setUint8(o++, seg.x); v.setUint8(o++, seg.y); }
  if (st.s2) for (const seg of st.s2.body) { v.setUint8(o++, seg.x); v.setUint8(o++, seg.y); }
  return new Uint8Array(buf);
}

function deserializeState(ctx, data) {
  const st = ctx.state;
  const v = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let o = 0;
  st.seed = v.getUint32(o, true); o += 4;
  st.tick = v.getUint32(o, true); o += 4;
  st.score1 = v.getUint32(o, true); o += 4;
  st.score2 = v.getUint32(o, true); o += 4;
  st.roundWins1 = v.getUint8(o++);
  st.roundWins2 = v.getUint8(o++);
  st.food.x = v.getUint8(o++);
  st.food.y = v.getUint8(o++);
  st.s1.dir = v.getUint8(o++);
  st.s1.nextDir = v.getUint8(o++);
  st.s1.grow = v.getUint8(o++);
  st.s1.alive = v.getUint8(o++) === 1;
  const s2dir = v.getUint8(o++);
  const s2nd = v.getUint8(o++);
  const s2gr = v.getUint8(o++);
  const s2al = v.getUint8(o++) === 1;
  const ph = v.getUint8(o++);
  st.phase = ph === 2 ? 'gameover' : ph === 1 ? 'roundover' : 'play';
  st.winner = v.getInt8(o++);
  const s1Len = v.getUint16(o, true); o += 2;
  const s2Len = v.getUint16(o, true); o += 2;
  st.timer = v.getUint16(o, true); o += 2;
  st.s1.body = [];
  for (let i = 0; i < s1Len; i++) st.s1.body.push({ x: v.getUint8(o++), y: v.getUint8(o++) });
  if (s2Len > 0) {
    if (!st.s2) st.s2 = createSnake(25, 9, 2);
    st.s2.dir = s2dir; st.s2.nextDir = s2nd; st.s2.grow = s2gr; st.s2.alive = s2al;
    st.s2.body = [];
    for (let i = 0; i < s2Len; i++) st.s2.body.push({ x: v.getUint8(o++), y: v.getUint8(o++) });
  }
}

registerGame({
  key: 'cyber-snake',
  name: 'Cyber Snake',
  description: 'Solo high-score or 2P head-to-head neon snake battle with boost',
  icon: '🐍',
  category: 'arcade',
  accent: '#4ade80',
  maxPlayers: 2,
  tickRate: 60,
  netModel: 'rollback',
  modes: ['solo', 'local2p', 'online'],
  inputSchema: ['left', 'right', 'up', 'down', 'action1'],
  touchMode: '4way',
  controls: 'Steer: Arrows / WASD  |  Turbo Boost: Space / Z',

  init(ctx) {
    const isVersus = ctx.mode === 'local2p' || ctx.mode === 'online' || Boolean(ctx.net);
    ctx.state = createState(isVersus);
    ctx._maxSimFrame = 0;
  },
  update(ctx, frame, localInput, remoteInput) {
    simulate(ctx, frame, localInput, remoteInput);
    if (ctx.fx) ctx.fx.update();
  },
  render(ctx) {
    renderGame(ctx);
  },
  serialize: serializeState,
  deserialize: deserializeState,
  cleanup(ctx) {
    ctx.state = null;
  },
});

export default 'cyber-snake';
