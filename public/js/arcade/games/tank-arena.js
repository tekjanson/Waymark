/* ============================================================
   arcade/games/tank-arena.js — Tank Arena (Top-Down Ricochet Combat)
   Fixed-point deterministic physics (×100), 4 tactical maps,
   ricochet shells (up to 2 bounces), boost dash, 3-tier AI & rollback.
   ============================================================ */

import { registerGame } from '../engine.js';
import {
  VIRTUAL_W, VIRTUAL_H, drawRect, drawCircle, drawGradientRect,
  drawText, drawLine, drawRoundRect, strokeRoundRect, drawGlowCircle,
  drawPolygon, drawShadowText, getCtx,
} from '../renderer.js';
import { INPUT } from '../input.js';
import { SCALE, toFixed, toFloat, clamp } from '../physics.js';
import { playLaser, playRicochet, playExplosion, playDash, playWin, playLose, playScore } from '../sfx.js';

const W = toFixed(VIRTUAL_W);
const H = toFixed(VIRTUAL_H);
const TOP_BAR = toFixed(28);
const TANK_R = toFixed(14);
const TANK_SPEED = toFixed(2.7);
const DASH_SPEED = toFixed(6.2);
const SHELL_SPEED = toFixed(5.2);
const SHELL_R = toFixed(3.8);
const MAX_SHELLS = 3;
const WIN_ROUNDS = 5;

// 8-direction lookup (fixed-point unit vectors ×100): E, SE, S, SW, W, NW, N, NE
const DIR_VEC = [
  [100, 0], [71, 71], [0, 100], [-71, 71],
  [-100, 0], [-71, -71], [0, -100], [71, -71],
];

// Tactical maps in virtual pixels: { x, y, w, h, crate?: boolean }
const MAPS = [
  [
    { x: 170, y: 80, w: 24, h: 90 },
    { x: 170, y: 215, w: 24, h: 90 },
    { x: 446, y: 80, w: 24, h: 90 },
    { x: 446, y: 215, w: 24, h: 90 },
    { x: 296, y: 152, w: 48, h: 56 },
  ],
  [
    { x: 140, y: 120, w: 90, h: 22 },
    { x: 410, y: 230, w: 90, h: 22 },
    { x: 306, y: 74, w: 28, h: 72 },
    { x: 306, y: 230, w: 28, h: 72 },
    { x: 230, y: 176, w: 32, h: 32, crate: true },
    { x: 378, y: 176, w: 32, h: 32, crate: true },
  ],
  [
    { x: 130, y: 82, w: 24, h: 204 },
    { x: 486, y: 82, w: 24, h: 204 },
    { x: 260, y: 112, w: 120, h: 20 },
    { x: 260, y: 244, w: 120, h: 20 },
  ],
  [
    { x: 200, y: 100, w: 24, h: 60 },
    { x: 416, y: 100, w: 24, h: 60 },
    { x: 200, y: 218, w: 24, h: 60 },
    { x: 416, y: 218, w: 24, h: 60 },
    { x: 298, y: 168, w: 44, h: 44, crate: true },
  ],
];

function buildObstacles(round) {
  return MAPS[round % MAPS.length].map(o => ({
    x: toFixed(o.x),
    y: toFixed(o.y),
    w: toFixed(o.w),
    h: toFixed(o.h),
    crate: Boolean(o.crate),
    alive: true,
  }));
}

function createTank(x, y, dir) {
  return { x, y, dir, fireCd: 0, dash: 0, dashCd: 0, alive: true };
}

function createState() {
  return {
    round: 0,
    score1: 0,
    score2: 0,
    t1: createTank(toFixed(72), toFixed(194), 0),
    t2: createTank(toFixed(568), toFixed(194), 4),
    shells: [],
    obstacles: buildObstacles(0),
    phase: 'play', // 'play' | 'roundover' | 'gameover'
    timer: 0,
    winner: -1,
    prevP0: 0,
    prevP1: 0,
  };
}

function vecToDir(dx, dy, fallback) {
  if (dx === 0 && dy === 0) return fallback;
  if (dx > 0 && dy === 0) return 0;
  if (dx > 0 && dy > 0) return 1;
  if (dx === 0 && dy > 0) return 2;
  if (dx < 0 && dy > 0) return 3;
  if (dx < 0 && dy === 0) return 4;
  if (dx < 0 && dy < 0) return 5;
  if (dx === 0 && dy < 0) return 6;
  return 7;
}

function computeAIInput(st, difficulty, frame) {
  if (st.phase !== 'play' || !st.t2.alive) return 0;
  if (difficulty === 'easy' && (frame % 18) < 5) return 0;

  let bits = 0;
  const dx = st.t1.x - st.t2.x;
  const dy = st.t1.y - st.t2.y;
  const dist = Math.hypot(dx, dy);

  // Move roughly toward player or strafe if close
  const dead = toFixed(18);
  if (dist > toFixed(160)) {
    if (dx < -dead) bits |= INPUT.LEFT;
    else if (dx > dead) bits |= INPUT.RIGHT;
    if (dy < -dead) bits |= INPUT.UP;
    else if (dy > dead) bits |= INPUT.DOWN;
  } else {
    // Strafe perpendicular + keep aiming
    const phase = Math.floor(frame / 45) % 2 === 0 ? 1 : -1;
    if (Math.abs(dx) > Math.abs(dy)) {
      bits |= phase > 0 ? INPUT.UP : INPUT.DOWN;
    } else {
      bits |= phase > 0 ? INPUT.LEFT : INPUT.RIGHT;
    }
  }

  // Shoot when roughly aligned with player
  const alignedHoriz = Math.abs(dy) < toFixed(34);
  const alignedVert = Math.abs(dx) < toFixed(34);
  const alignedDiag = Math.abs(Math.abs(dx) - Math.abs(dy)) < toFixed(36);
  const rate = difficulty === 'easy' ? 40 : difficulty === 'medium' ? 24 : 14;
  if ((alignedHoriz || alignedVert || alignedDiag) && frame % rate === 0) {
    bits |= INPUT.ACTION1;
  }

  // Dodge incoming shell on medium/hard
  if (difficulty !== 'easy' && st.t2.dashCd === 0) {
    for (const s of st.shells) {
      if (s.owner === 0 && Math.hypot(s.x - st.t2.x, s.y - st.t2.y) < toFixed(56)) {
        bits |= INPUT.ACTION2;
        break;
      }
    }
  }
  return bits;
}

function resolveTankWall(tank, obstacles) {
  tank.x = clamp(tank.x, TANK_R + toFixed(8), W - TANK_R - toFixed(8));
  tank.y = clamp(tank.y, TOP_BAR + TANK_R + toFixed(8), H - TANK_R - toFixed(8));

  for (const ob of obstacles) {
    if (!ob.alive) continue;
    const cx = clamp(tank.x, ob.x, ob.x + ob.w);
    const cy = clamp(tank.y, ob.y, ob.y + ob.h);
    const dx = tank.x - cx;
    const dy = tank.y - cy;
    const d2 = dx * dx + dy * dy;
    if (d2 < TANK_R * TANK_R) {
      const d = Math.trunc(Math.sqrt(d2));
      if (d === 0) {
        tank.y = ob.y - TANK_R;
      } else {
        const push = TANK_R - d;
        tank.x += Math.trunc((dx * push) / d);
        tank.y += Math.trunc((dy * push) / d);
      }
    }
  }
}

function moveTank(st, tank, input, prevInput, owner, fresh, ctx) {
  if (!tank.alive) return;
  if (tank.fireCd > 0) tank.fireCd--;
  if (tank.dash > 0) tank.dash--;
  if (tank.dashCd > 0) tank.dashCd--;

  let dx = 0, dy = 0;
  if (input & INPUT.LEFT) dx -= 1;
  if (input & INPUT.RIGHT) dx += 1;
  if (input & INPUT.UP) dy -= 1;
  if (input & INPUT.DOWN) dy += 1;

  if (dx !== 0 || dy !== 0) {
    tank.dir = vecToDir(dx, dy, tank.dir);
    if ((input & INPUT.ACTION2) && tank.dashCd === 0) {
      tank.dash = 8;
      tank.dashCd = 65;
      if (fresh) {
        playDash();
        ctx.fx?.ring(toFloat(tank.x), toFloat(tank.y), owner === 0 ? '#38bdf8' : '#fb7185', 28, 12);
      }
    }
    const sp = tank.dash > 0 ? DASH_SPEED : TANK_SPEED;
    const vec = DIR_VEC[tank.dir];
    tank.x += Math.trunc((vec[0] * sp) / SCALE);
    tank.y += Math.trunc((vec[1] * sp) / SCALE);
    resolveTankWall(tank, st.obstacles);
  }

  const fireJust = (input & INPUT.ACTION1) && !(prevInput & INPUT.ACTION1);
  if (fireJust && tank.fireCd === 0) {
    const ownCount = st.shells.filter(s => s.owner === owner).length;
    if (ownCount < MAX_SHELLS) {
      const vec = DIR_VEC[tank.dir];
      const sx = tank.x + Math.trunc((vec[0] * (TANK_R + toFixed(5))) / SCALE);
      const sy = tank.y + Math.trunc((vec[1] * (TANK_R + toFixed(5))) / SCALE);
      st.shells.push({
        x: sx,
        y: sy,
        vx: Math.trunc((vec[0] * SHELL_SPEED) / SCALE),
        vy: Math.trunc((vec[1] * SHELL_SPEED) / SCALE),
        owner,
        bounces: 2,
      });
      tank.fireCd = 16;
      if (fresh) {
        playLaser();
        ctx.fx?.burst(toFloat(sx), toFloat(sy), '#fde047', 6, { speed: 2.2, gravity: 0 });
      }
    }
  }
}

function resetRound(st) {
  st.round++;
  st.t1 = createTank(toFixed(72), toFixed(194), 0);
  st.t2 = createTank(toFixed(568), toFixed(194), 4);
  st.shells = [];
  st.obstacles = buildObstacles(st.round);
  st.phase = 'play';
}

function notifyEnd(ctx, st) {
  if (ctx._endNotified || !ctx.onGameEnd) return;
  ctx._endNotified = true;
  const localWon = st.winner === ctx.localPlayerId;
  const opp = ctx.mode === 'ai' ? `AI (${ctx.aiDifficulty || 'medium'})` : (ctx.mode === 'local2p' ? 'Player 2' : 'Opponent');
  ctx.onGameEnd({
    gameName: 'Tank Arena',
    winner: st.winner === 0 ? 'Player 1' : opp,
    outcome: ctx.mode === 'local2p' ? 'complete' : (localWon ? 'win' : 'loss'),
    score: Math.max(st.score1, st.score2) * 150,
    scoreText: `${st.score1}-${st.score2}`,
    summary: st.winner === 0 ? `Player 1 wins ${st.score1}–${st.score2}!` : `${opp} wins ${st.score2}–${st.score1}!`,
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

  let p0, p1;
  if (!ctx.net && ctx.mode === 'ai') {
    p0 = localInput;
    p1 = computeAIInput(st, ctx.aiDifficulty || 'medium', frame);
  } else if (!ctx.net && ctx.mode === 'local2p') {
    p0 = localInput;
    p1 = remoteInput;
  } else {
    p0 = ctx.localPlayerId === 0 ? localInput : remoteInput;
    p1 = ctx.localPlayerId === 1 ? localInput : remoteInput;
  }

  moveTank(st, st.t1, p0, st.prevP0, 0, fresh, ctx);
  moveTank(st, st.t2, p1, st.prevP1, 1, fresh, ctx);
  st.prevP0 = p0;
  st.prevP1 = p1;

  // Update shells
  for (let i = st.shells.length - 1; i >= 0; i--) {
    const s = st.shells[i];
    s.x += s.vx;
    s.y += s.vy;

    if (fresh && ctx.fx && frame % 2 === 0) {
      ctx.fx.trail(toFloat(s.x), toFloat(s.y), 2.5, s.bounces < 2 ? '#f472b6' : '#fde047', 7);
    }

    let bounced = false;
    if (s.x - SHELL_R < toFixed(8)) { s.x = toFixed(8) + SHELL_R; s.vx = Math.abs(s.vx); bounced = true; }
    else if (s.x + SHELL_R > W - toFixed(8)) { s.x = W - toFixed(8) - SHELL_R; s.vx = -Math.abs(s.vx); bounced = true; }
    if (s.y - SHELL_R < TOP_BAR + toFixed(8)) { s.y = TOP_BAR + toFixed(8) + SHELL_R; s.vy = Math.abs(s.vy); bounced = true; }
    else if (s.y + SHELL_R > H - toFixed(8)) { s.y = H - toFixed(8) - SHELL_R; s.vy = -Math.abs(s.vy); bounced = true; }

    for (const ob of st.obstacles) {
      if (!ob.alive) continue;
      if (s.x + SHELL_R >= ob.x && s.x - SHELL_R <= ob.x + ob.w &&
          s.y + SHELL_R >= ob.y && s.y - SHELL_R <= ob.y + ob.h) {
        if (ob.crate) {
          ob.alive = false;
          s.bounces = -1; // destroy shell with crate
          if (fresh) {
            playExplosion();
            ctx.fx?.burst(toFloat(ob.x + ob.w / 2), toFloat(ob.y + ob.h / 2), '#fb923c', 16, { speed: 3.4, square: true });
          }
          break;
        }
        const ox1 = Math.abs((s.x + SHELL_R) - ob.x);
        const ox2 = Math.abs((ob.x + ob.w) - (s.x - SHELL_R));
        const oy1 = Math.abs((s.y + SHELL_R) - ob.y);
        const oy2 = Math.abs((ob.y + ob.h) - (s.y - SHELL_R));
        const minX = Math.min(ox1, ox2);
        const minY = Math.min(oy1, oy2);
        if (minX < minY) {
          s.vx = -s.vx;
          s.x += s.vx * 2;
        } else {
          s.vy = -s.vy;
          s.y += s.vy * 2;
        }
        bounced = true;
        break;
      }
    }

    if (bounced) {
      s.bounces--;
      if (s.bounces < 0) {
        if (fresh) ctx.fx?.burst(toFloat(s.x), toFloat(s.y), '#94a3b8', 5, { speed: 2, gravity: 0 });
        st.shells.splice(i, 1);
        continue;
      }
      if (fresh) {
        playRicochet();
        ctx.fx?.burst(toFloat(s.x), toFloat(s.y), '#f472b6', 5, { speed: 2, gravity: 0 });
      }
    }

    // Hit Tank 1
    if (st.t1.alive && Math.hypot(s.x - st.t1.x, s.y - st.t1.y) < TANK_R + SHELL_R) {
      st.t1.alive = false;
      st.shells.splice(i, 1);
      st.score2++;
      onTankDestroyed(ctx, st, st.t1, 1, fresh);
      return;
    }

    // Hit Tank 2
    if (st.t2.alive && Math.hypot(s.x - st.t2.x, s.y - st.t2.y) < TANK_R + SHELL_R) {
      st.t2.alive = false;
      st.shells.splice(i, 1);
      st.score1++;
      onTankDestroyed(ctx, st, st.t2, 0, fresh);
      return;
    }
  }
}

function onTankDestroyed(ctx, st, deadTank, scorer, fresh) {
  if (fresh) {
    playExplosion();
    ctx.fx?.burst(toFloat(deadTank.x), toFloat(deadTank.y), scorer === 0 ? '#fb7185' : '#38bdf8', 28, { speed: 4.5, gravity: 0 });
    ctx.fx?.ring(toFloat(deadTank.x), toFloat(deadTank.y), '#fde047', 46, 18);
    ctx.fx?.shake(8, 16);
  }
  if (st.score1 >= WIN_ROUNDS || st.score2 >= WIN_ROUNDS) {
    st.phase = 'gameover';
    st.winner = st.score1 >= WIN_ROUNDS ? 0 : 1;
    if (fresh) {
      ctx.fx?.confetti();
      if (st.winner === ctx.localPlayerId) playWin();
      else playLose();
    }
    notifyEnd(ctx, st);
  } else {
    st.phase = 'roundover';
    st.timer = 64;
    if (fresh) playScore();
  }
}

function drawTank(tank, bodyCol, rimCol) {
  if (!tank.alive) return;
  const x = toFloat(tank.x);
  const y = toFloat(tank.y);
  const c = getCtx();
  const ang = (tank.dir * Math.PI) / 4;

  if (c) {
    c.save();
    c.translate(x, y);
    c.rotate(ang);
    drawRoundRect(-13, -11, 26, 22, 4, bodyCol);
    strokeRoundRect(-13, -11, 26, 22, 4, rimCol, 1.5);
    drawRect(2, -3, 15, 6, rimCol);
    drawCircle(0, 0, 6, rimCol);
    c.restore();
  } else {
    drawCircle(x, y, toFloat(TANK_R), bodyCol);
  }
}

function renderGame(ctx) {
  const st = ctx.state;
  const shook = ctx.fx ? ctx.fx.applyShake() : false;

  drawGradientRect(0, 0, VIRTUAL_W, VIRTUAL_H, '#090d16', '#111827');
  strokeRoundRect(8, toFloat(TOP_BAR) + 8, VIRTUAL_W - 16, VIRTUAL_H - toFloat(TOP_BAR) - 16, 8, '#334155', 3);

  for (const ob of st.obstacles) {
    if (!ob.alive) continue;
    const x = toFloat(ob.x), y = toFloat(ob.y), w = toFloat(ob.w), h = toFloat(ob.h);
    if (ob.crate) {
      drawRoundRect(x, y, w, h, 4, '#b45309');
      strokeRoundRect(x, y, w, h, 4, '#fbbf24', 1.5);
      drawLine(x + 3, y + 3, x + w - 3, y + h - 3, '#fbbf24', 1);
    } else {
      drawRoundRect(x, y, w, h, 4, '#1e293b');
      strokeRoundRect(x, y, w, h, 4, '#64748b', 1.5);
    }
  }

  drawTank(st.t1, '#0284c7', '#7dd3fc');
  drawTank(st.t2, '#be123c', '#fda4af');

  for (const s of st.shells) {
    const col = s.bounces < 2 ? '#f472b6' : '#fde047';
    drawGlowCircle(toFloat(s.x), toFloat(s.y), toFloat(SHELL_R), col, col, 9);
  }

  if (ctx.fx) ctx.fx.render();

  drawRect(0, 0, VIRTUAL_W, toFloat(TOP_BAR), 'rgba(15,23,42,0.9)');
  drawShadowText(`P1: ${st.score1}`, 16, 19, { size: 13, color: '#38bdf8', bold: true });
  drawText(`ROUND ${st.round + 1} • FIRST TO ${WIN_ROUNDS}`, VIRTUAL_W / 2, 19, { size: 10, align: 'center', color: '#cbd5e1', bold: true });
  drawShadowText(`P2: ${st.score2}`, VIRTUAL_W - 16, 19, { size: 13, align: 'right', color: '#fb7185', bold: true });

  if (st.phase === 'roundover') {
    drawShadowText('DIRECT HIT!', VIRTUAL_W / 2, VIRTUAL_H / 2, { size: 26, align: 'center', baseline: 'middle', color: '#fde047', bold: true });
  }

  if (ctx.userPaused) {
    drawRect(0, 0, VIRTUAL_W, VIRTUAL_H, 'rgba(2,6,23,0.6)');
    drawShadowText('PAUSED', VIRTUAL_W / 2, VIRTUAL_H / 2, { size: 28, align: 'center', baseline: 'middle', color: '#f8fafc', bold: true });
  }

  if (shook) getCtx()?.restore();
}

function serializeState(ctx) {
  const st = ctx.state;
  const buf = new ArrayBuffer(36);
  const v = new DataView(buf);
  let o = 0;
  v.setInt32(o, st.t1.x, true); o += 4;
  v.setInt32(o, st.t1.y, true); o += 4;
  v.setUint8(o++, st.t1.dir);
  v.setUint8(o++, st.t1.fireCd);
  v.setInt32(o, st.t2.x, true); o += 4;
  v.setInt32(o, st.t2.y, true); o += 4;
  v.setUint8(o++, st.t2.dir);
  v.setUint8(o++, st.t2.fireCd);
  v.setUint8(o++, st.score1);
  v.setUint8(o++, st.score2);
  v.setUint8(o++, st.round);
  v.setUint8(o++, st.phase === 'gameover' ? 2 : st.phase === 'roundover' ? 1 : 0);
  v.setInt8(o++, st.winner);
  v.setInt16(o, st.timer, true); o += 2;
  return new Uint8Array(buf);
}

function deserializeState(ctx, data) {
  const st = ctx.state;
  const v = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let o = 0;
  st.t1.x = v.getInt32(o, true); o += 4;
  st.t1.y = v.getInt32(o, true); o += 4;
  st.t1.dir = v.getUint8(o++);
  st.t1.fireCd = v.getUint8(o++);
  st.t2.x = v.getInt32(o, true); o += 4;
  st.t2.y = v.getInt32(o, true); o += 4;
  st.t2.dir = v.getUint8(o++);
  st.t2.fireCd = v.getUint8(o++);
  st.score1 = v.getUint8(o++);
  st.score2 = v.getUint8(o++);
  st.round = v.getUint8(o++);
  const ph = v.getUint8(o++);
  st.phase = ph === 2 ? 'gameover' : ph === 1 ? 'roundover' : 'play';
  st.winner = v.getInt8(o++);
  st.timer = v.getInt16(o, true); o += 2;
}

registerGame({
  key: 'tank-arena',
  name: 'Tank Arena',
  description: 'Ricochet tank battles across 4 tactical maps with destructible crates — first to 5!',
  icon: '👾',
  category: 'action',
  accent: '#f43f5e',
  maxPlayers: 2,
  tickRate: 60,
  netModel: 'rollback',
  modes: ['ai', 'local2p', 'online'],
  inputSchema: ['left', 'right', 'up', 'down', 'action1', 'action2'],
  touchMode: '4way',
  controls: 'Drive: Arrows / WASD  |  Fire: Space / Z  |  Dash: X / Shift',

  init(ctx) {
    ctx.state = createState();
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

export default 'tank-arena';
