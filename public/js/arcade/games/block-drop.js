/* ============================================================
   arcade/games/block-drop.js — Block Drop (Modern Falling-Block Puzzle)
   10×20 board, 7-bag randomizer, SRS rotation + wall kicks, Ghost Piece,
   Hold Piece, Next 3 queue, Hard Drop, line-clear laser sweep & SFX.
   ============================================================ */

import { registerGame } from '../engine.js';
import {
  VIRTUAL_W, VIRTUAL_H, drawRect, drawGradientRect, drawText,
  drawRoundRect, strokeRoundRect, drawShadowText, getCtx,
} from '../renderer.js';
import { INPUT } from '../input.js';
import { playRotate, playDrop, playLineClear, playCombo, playLose, playSelect } from '../sfx.js';

const COLS = 10;
const ROWS = 20;
const CELL = 16;
const BOARD_X = (VIRTUAL_W - COLS * CELL) / 2;
const BOARD_Y = (VIRTUAL_H - ROWS * CELL) / 2;

const COLORS = {
  I: '#22d3ee',
  O: '#facc15',
  T: '#c084fc',
  S: '#4ade80',
  Z: '#fb7185',
  J: '#60a5fa',
  L: '#fb923c',
};

const SHAPES = {
  I: [[0,0,0,0],[1,1,1,1],[0,0,0,0],[0,0,0,0]],
  O: [[1,1],[1,1]],
  T: [[0,1,0],[1,1,1],[0,0,0]],
  S: [[0,1,1],[1,1,0],[0,0,0]],
  Z: [[1,1,0],[0,1,1],[0,0,0]],
  J: [[1,0,0],[1,1,1],[0,0,0]],
  L: [[0,0,1],[1,1,1],[0,0,0]],
};

const TYPES = ['I', 'O', 'T', 'S', 'Z', 'J', 'L'];

function rotateMatrix(mat) {
  const n = mat.length;
  const out = Array.from({ length: n }, () => new Array(n).fill(0));
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      out[c][n - 1 - r] = mat[r][c];
    }
  }
  return out;
}

function shuffledBag() {
  const bag = [...TYPES];
  for (let i = bag.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [bag[i], bag[j]] = [bag[j], bag[i]];
  }
  return bag;
}

function createState() {
  const st = {
    grid: Array.from({ length: ROWS }, () => new Array(COLS).fill(null)),
    bag: shuffledBag(),
    queue: [],
    hold: null,
    canHold: true,
    cur: null,
    prevInput: 0,
    dasDir: 0,
    dasTimer: 0,
    gravTimer: 0,
    lockTimer: 0,
    score: 0,
    lines: 0,
    level: 1,
    combo: 0,
    clearAnim: null, // { rows: number[], timer: number }
    gameover: false,
  };
  while (st.queue.length < 4) refillBag(st);
  spawnPiece(st);
  return st;
}

function refillBag(st) {
  if (st.bag.length === 0) st.bag = shuffledBag();
  st.queue.push(st.bag.pop());
}

function makePiece(type) {
  const mat = SHAPES[type].map(r => [...r]);
  return {
    type,
    mat,
    x: Math.floor((COLS - mat[0].length) / 2),
    y: type === 'I' ? -1 : 0,
  };
}

function collides(grid, mat, px, py) {
  for (let r = 0; r < mat.length; r++) {
    for (let c = 0; c < mat[r].length; c++) {
      if (!mat[r][c]) continue;
      const gx = px + c;
      const gy = py + r;
      if (gx < 0 || gx >= COLS || gy >= ROWS) return true;
      if (gy >= 0 && grid[gy][gx]) return true;
    }
  }
  return false;
}

function spawnPiece(st, specificType = null) {
  const type = specificType || st.queue.shift();
  while (st.queue.length < 4) refillBag(st);
  const p = makePiece(type);
  st.cur = p;
  st.gravTimer = 0;
  st.lockTimer = 0;
  if (collides(st.grid, p.mat, p.x, p.y)) {
    st.gameover = true;
    playLose();
  }
}

function tryRotate(st) {
  const p = st.cur;
  if (!p || p.type === 'O') return false;
  const rot = rotateMatrix(p.mat);
  const kicks = [0, -1, 1, -2, 2];
  for (const dx of kicks) {
    if (!collides(st.grid, rot, p.x + dx, p.y)) {
      p.mat = rot;
      p.x += dx;
      st.lockTimer = 0;
      playRotate();
      return true;
    }
    if (!collides(st.grid, rot, p.x + dx, p.y - 1)) {
      p.mat = rot;
      p.x += dx;
      p.y -= 1;
      st.lockTimer = 0;
      playRotate();
      return true;
    }
  }
  return false;
}

function ghostY(st) {
  const p = st.cur;
  if (!p) return 0;
  let gy = p.y;
  while (!collides(st.grid, p.mat, p.x, gy + 1)) gy++;
  return gy;
}

function lockPiece(st, ctx) {
  const p = st.cur;
  if (!p) return;
  for (let r = 0; r < p.mat.length; r++) {
    for (let c = 0; c < p.mat[r].length; c++) {
      if (!p.mat[r][c]) continue;
      const gx = p.x + c;
      const gy = p.y + r;
      if (gy < 0) {
        st.gameover = true;
        playLose();
        return;
      }
      st.grid[gy][gx] = COLORS[p.type];
    }
  }

  const fullRows = [];
  for (let r = 0; r < ROWS; r++) {
    if (st.grid[r].every(cell => cell !== null)) fullRows.push(r);
  }

  st.canHold = true;
  if (fullRows.length > 0) {
    st.clearAnim = { rows: fullRows, timer: 14 };
    playLineClear(fullRows.length);
    for (const r of fullRows) {
      ctx.fx?.burst(VIRTUAL_W / 2, BOARD_Y + r * CELL + CELL / 2, '#f8fafc', 16, { speed: 4, gravity: 0.04, square: true });
    }
    if (fullRows.length >= 4) ctx.fx?.shake(6, 12);
  } else {
    st.combo = 0;
    playDrop();
    spawnPiece(st);
  }
}

function finishLineClear(st, ctx) {
  const rows = st.clearAnim.rows;
  const count = rows.length;
  for (let i = rows.length - 1; i >= 0; i--) {
    st.grid.splice(rows[i], 1);
  }
  for (let i = 0; i < count; i++) {
    st.grid.unshift(new Array(COLS).fill(null));
  }
  st.clearAnim = null;

  st.combo++;
  st.lines += count;
  st.level = 1 + Math.floor(st.lines / 10);
  const base = [0, 100, 300, 500, 800][count] || 800;
  const pts = base * st.level + (st.combo > 1 ? (st.combo - 1) * 50 * st.level : 0);
  st.score += pts;

  const label = count === 4 ? 'TETRIS!' : count === 3 ? 'TRIPLE!' : count === 2 ? 'DOUBLE!' : 'CLEAR';
  if (count >= 2 || st.combo >= 2) {
    playCombo(st.combo + count);
    ctx.fx?.text(VIRTUAL_W / 2, BOARD_Y + 80, st.combo > 1 ? `${label} x${st.combo}` : label, '#fde047', { size: 15 });
  }
  spawnPiece(st);
}

function notifyEnd(ctx, st) {
  if (ctx._endNotified || !ctx.onGameEnd) return;
  ctx._endNotified = true;
  ctx.onGameEnd({
    gameName: 'Block Drop',
    winner: `Level ${st.level}`,
    outcome: st.lines >= 15 ? 'win' : 'complete',
    score: st.score,
    scoreText: `${st.score} pts`,
    summary: `Cleared ${st.lines} lines (Level ${st.level}) — ${st.score.toLocaleString()} pts!`,
  });
}

function simulate(ctx, frame, localInput) {
  const st = ctx.state;
  if (ctx.fx) ctx.fx.update();
  if (st.gameover) {
    notifyEnd(ctx, st);
    return;
  }

  if (st.clearAnim) {
    st.clearAnim.timer--;
    if (st.clearAnim.timer <= 0) finishLineClear(st, ctx);
    return;
  }

  const justPressed = localInput & ~st.prevInput;
  st.prevInput = localInput;
  const p = st.cur;
  if (!p) return;

  // Hold piece
  if ((justPressed & (INPUT.ACTION3 | INPUT.ACTION4)) && st.canHold) {
    const prevHold = st.hold;
    st.hold = p.type;
    st.canHold = false;
    playSelect();
    spawnPiece(st, prevHold || null);
    return;
  }

  // Rotate
  if (justPressed & (INPUT.UP | INPUT.ACTION2)) {
    tryRotate(st);
  }

  // Horizontal DAS
  let dir = 0;
  if (localInput & INPUT.LEFT) dir = -1;
  else if (localInput & INPUT.RIGHT) dir = 1;
  if (dir !== 0) {
    if (dir !== st.dasDir) {
      st.dasDir = dir;
      st.dasTimer = 0;
      if (!collides(st.grid, p.mat, p.x + dir, p.y)) { p.x += dir; st.lockTimer = 0; }
    } else {
      st.dasTimer++;
      if (st.dasTimer >= 10 && st.dasTimer % 3 === 0) {
        if (!collides(st.grid, p.mat, p.x + dir, p.y)) { p.x += dir; st.lockTimer = 0; }
      }
    }
  } else {
    st.dasDir = 0;
    st.dasTimer = 0;
  }

  // Hard Drop
  if (justPressed & INPUT.ACTION1) {
    const gy = ghostY(st);
    st.score += Math.max(0, gy - p.y) * 2;
    p.y = gy;
    ctx.fx?.shake(3, 6);
    lockPiece(st, ctx);
    return;
  }

  // Gravity & Soft Drop
  const gravLimit = (localInput & INPUT.DOWN) ? 2 : Math.max(5, 44 - (st.level - 1) * 4);
  st.gravTimer++;
  if (st.gravTimer >= gravLimit) {
    st.gravTimer = 0;
    if (!collides(st.grid, p.mat, p.x, p.y + 1)) {
      p.y++;
      if (localInput & INPUT.DOWN) st.score += 1;
      st.lockTimer = 0;
    } else {
      st.lockTimer++;
    }
  }

  if (collides(st.grid, p.mat, p.x, p.y + 1)) {
    st.lockTimer++;
    if (st.lockTimer >= 26) {
      lockPiece(st, ctx);
    }
  }
}

function drawMiniPiece(type, cx, cy, size) {
  if (!type) return;
  const mat = SHAPES[type];
  const col = COLORS[type];
  const w = mat[0].length * size;
  const h = mat.length * size;
  const sx = cx - w / 2;
  const sy = cy - h / 2;
  for (let r = 0; r < mat.length; r++) {
    for (let c = 0; c < mat[r].length; c++) {
      if (!mat[r][c]) continue;
      drawRoundRect(sx + c * size + 0.5, sy + r * size + 0.5, size - 1, size - 1, 2, col);
    }
  }
}

function renderGame(ctx) {
  const st = ctx.state;
  const shook = ctx.fx ? ctx.fx.applyShake() : false;

  drawGradientRect(0, 0, VIRTUAL_W, VIRTUAL_H, '#070b19', '#111827');

  // Playfield
  drawRoundRect(BOARD_X - 4, BOARD_Y - 4, COLS * CELL + 8, ROWS * CELL + 8, 6, '#090d16');
  strokeRoundRect(BOARD_X - 4, BOARD_Y - 4, COLS * CELL + 8, ROWS * CELL + 8, 6, '#38bdf8', 2);

  for (let c = 1; c < COLS; c++) {
    drawRect(BOARD_X + c * CELL, BOARD_Y, 1, ROWS * CELL, 'rgba(30,41,59,0.5)');
  }
  for (let r = 1; r < ROWS; r++) {
    drawRect(BOARD_X, BOARD_Y + r * CELL, COLS * CELL, 1, 'rgba(30,41,59,0.5)');
  }

  // Locked blocks
  for (let r = 0; r < ROWS; r++) {
    const clearing = st.clearAnim && st.clearAnim.rows.includes(r);
    for (let c = 0; c < COLS; c++) {
      const col = st.grid[r][c];
      if (!col) continue;
      drawRoundRect(BOARD_X + c * CELL + 1, BOARD_Y + r * CELL + 1, CELL - 2, CELL - 2, 2.5, clearing ? '#ffffff' : col);
    }
  }

  // Ghost & active piece
  if (st.cur && !st.clearAnim) {
    const gy = ghostY(st);
    const p = st.cur;
    for (let r = 0; r < p.mat.length; r++) {
      for (let c = 0; c < p.mat[r].length; c++) {
        if (!p.mat[r][c]) continue;
        if (gy + r >= 0) {
          strokeRoundRect(BOARD_X + (p.x + c) * CELL + 1.5, BOARD_Y + (gy + r) * CELL + 1.5, CELL - 3, CELL - 3, 2, 'rgba(248,250,252,0.32)', 1);
        }
        if (p.y + r >= 0) {
          drawRoundRect(BOARD_X + (p.x + c) * CELL + 1, BOARD_Y + (p.y + r) * CELL + 1, CELL - 2, CELL - 2, 2.5, COLORS[p.type]);
        }
      }
    }
  }

  // Left Panel (Hold + Stats)
  const lx = BOARD_X - 134;
  drawRoundRect(lx, BOARD_Y, 118, 92, 8, 'rgba(15,23,42,0.8)');
  strokeRoundRect(lx, BOARD_Y, 118, 92, 8, 'rgba(148,163,184,0.2)', 1);
  drawText('HOLD (C)', lx + 59, BOARD_Y + 18, { size: 10, align: 'center', color: '#94a3b8', bold: true });
  drawMiniPiece(st.hold, lx + 59, BOARD_Y + 56, 12);

  drawRoundRect(lx, BOARD_Y + 106, 118, 130, 8, 'rgba(15,23,42,0.8)');
  strokeRoundRect(lx, BOARD_Y + 106, 118, 130, 8, 'rgba(148,163,184,0.2)', 1);
  drawText('SCORE', lx + 59, BOARD_Y + 126, { size: 10, align: 'center', color: '#94a3b8' });
  drawShadowText(st.score.toLocaleString(), lx + 59, BOARD_Y + 144, { size: 14, align: 'center', color: '#fde047', bold: true });
  drawText('LEVEL', lx + 59, BOARD_Y + 172, { size: 10, align: 'center', color: '#94a3b8' });
  drawShadowText(String(st.level), lx + 59, BOARD_Y + 190, { size: 14, align: 'center', color: '#38bdf8', bold: true });
  drawText(`LINES: ${st.lines}`, lx + 59, BOARD_Y + 218, { size: 11, align: 'center', color: '#4ade80', bold: true });

  // Right Panel (Next 3)
  const rx = BOARD_X + COLS * CELL + 16;
  drawRoundRect(rx, BOARD_Y, 118, 210, 8, 'rgba(15,23,42,0.8)');
  strokeRoundRect(rx, BOARD_Y, 118, 210, 8, 'rgba(148,163,184,0.2)', 1);
  drawText('NEXT', rx + 59, BOARD_Y + 18, { size: 10, align: 'center', color: '#94a3b8', bold: true });
  for (let i = 0; i < 3; i++) {
    drawMiniPiece(st.queue[i], rx + 59, BOARD_Y + 58 + i * 54, 11);
  }

  if (ctx.fx) ctx.fx.render();

  if (ctx.userPaused) {
    drawRect(0, 0, VIRTUAL_W, VIRTUAL_H, 'rgba(2,6,23,0.6)');
    drawShadowText('PAUSED', VIRTUAL_W / 2, VIRTUAL_H / 2, { size: 28, align: 'center', baseline: 'middle', color: '#f8fafc', bold: true });
  }

  if (shook) getCtx()?.restore();
}

registerGame({
  key: 'block-drop',
  name: 'Block Drop',
  description: 'Modern falling-block puzzle with Ghost Piece, Hold, Wall Kicks & Combos',
  icon: '🧩',
  category: 'puzzle',
  accent: '#c084fc',
  maxPlayers: 1,
  tickRate: 60,
  netModel: 'solo',
  modes: ['solo'],
  inputSchema: ['left', 'right', 'up', 'down', 'action1', 'action2', 'action3'],
  touchMode: '4way',
  controls: 'Move: ← →  |  Rotate: ↑ / X  |  Soft Drop: ↓  |  Hard Drop: Space  |  Hold: C',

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
    v.setInt32(0, st.score, true);
    v.setUint16(4, st.lines, true);
    v.setUint16(6, st.level, true);
    v.setUint8(8, st.gameover ? 1 : 0);
    return new Uint8Array(buf);
  },
  deserialize(ctx, data) {
    const st = ctx.state;
    const v = new DataView(data.buffer, data.byteOffset, data.byteLength);
    st.score = v.getInt32(0, true);
    st.lines = v.getUint16(4, true);
    st.level = v.getUint16(6, true);
    st.gameover = v.getUint8(8) === 1;
  },
  cleanup(ctx) {
    ctx.state = null;
  },
});

export default 'block-drop';
