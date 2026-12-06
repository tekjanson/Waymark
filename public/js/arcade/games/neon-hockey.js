/* ============================================================
   arcade/games/neon-hockey.js — Neon Air Hockey
   Deterministic fixed-point physics (×100), boost dash, 3-tier AI,
   cyberpunk rink, puck trail, goal explosions & Web Audio SFX.
   ============================================================ */

import { registerGame } from '../engine.js';
import {
  VIRTUAL_W, VIRTUAL_H, drawRect, drawCircle, drawGradientRect,
  drawText, drawLine, drawRoundRect, strokeRoundRect, drawGlowCircle,
  drawArc, drawShadowText, strokeCircle, getCtx,
} from '../renderer.js';
import { INPUT } from '../input.js';
import { SCALE, toFixed, toFloat, clamp, isqrt } from '../physics.js';
import { playBounce, playDash, playGoal, playWin, playLose } from '../sfx.js';

const RINK_X = toFixed(28);
const RINK_Y = toFixed(22);
const RINK_W = toFixed(584);
const RINK_H = toFixed(316);
const RINK_R = RINK_X + RINK_W;
const RINK_B = RINK_Y + RINK_H;
const MID_X = RINK_X + RINK_W / 2;
const MID_Y = RINK_Y + RINK_H / 2;

const GOAL_HALF = toFixed(56);
const GOAL_TOP = MID_Y - GOAL_HALF;
const GOAL_BOT = MID_Y + GOAL_HALF;

const MALLET_R = toFixed(22);
const PUCK_R = toFixed(13);
const MALLET_SPEED = toFixed(4.8);
const DASH_SPEED = toFixed(9.5);
const DASH_COOLDOWN = 45;
const DASH_DURATION = 7;
const MAX_PUCK_SPEED = toFixed(13);
const SCORE_TO_WIN = 7;

const PHASE_CODE = { faceoff: 0, play: 1, goal: 2, gameover: 3 };
const CODE_PHASE = ['faceoff', 'play', 'goal', 'gameover'];

function createState() {
  return {
    m1x: toFixed(110), m1y: MID_Y, m1vx: 0, m1vy: 0, m1Dash: 0, m1DashCd: 0,
    m2x: toFixed(530), m2y: MID_Y, m2vx: 0, m2vy: 0, m2Dash: 0, m2DashCd: 0,
    px: MID_X, py: MID_Y, pvx: 0, pvy: 0,
    score1: 0, score2: 0,
    phase: 'faceoff',
    serving: 0,
    timer: 35,
    winner: -1,
  };
}

function computeAIInput(st, difficulty, frame) {
  if (st.phase === 'goal' || st.phase === 'gameover') return 0;
  if (difficulty === 'easy' && (frame % 16) < 4) return 0;

  let tx = toFixed(540);
  let ty = MID_Y;
  const puckInRight = st.px > MID_X - toFixed(20);

  if (puckInRight) {
    if (st.px < st.m2x + toFixed(12)) {
      tx = st.px - toFixed(6);
      ty = st.py + Math.trunc(st.pvy * 3);
    } else {
      // Puck is behind AI mallet — circle back toward goal line cleanly
      tx = Math.min(RINK_R - MALLET_R - toFixed(10), st.px + toFixed(42));
      ty = st.py < MID_Y ? st.py + toFixed(46) : st.py - toFixed(46);
    }
  } else {
    tx = difficulty === 'hard' ? toFixed(520) : toFixed(545);
    ty = clamp(st.py + Math.trunc(st.pvy * 6), GOAL_TOP + toFixed(10), GOAL_BOT - toFixed(10));
  }

  tx = clamp(tx, MID_X + MALLET_R + toFixed(4), RINK_R - MALLET_R);
  ty = clamp(ty, RINK_Y + MALLET_R, RINK_B - MALLET_R);

  const tol = difficulty === 'easy' ? toFixed(16) : difficulty === 'medium' ? toFixed(8) : toFixed(4);
  let bits = 0;
  if (st.m2x < tx - tol) bits |= INPUT.RIGHT;
  else if (st.m2x > tx + tol) bits |= INPUT.LEFT;
  if (st.m2y < ty - tol) bits |= INPUT.DOWN;
  else if (st.m2y > ty + tol) bits |= INPUT.UP;

  const dx = st.px - st.m2x;
  const dy = st.py - st.m2y;
  if (difficulty === 'hard' && puckInRight && dx < 0 && dx * dx + dy * dy < toFixed(55) * toFixed(55) && st.m2DashCd === 0) {
    bits |= INPUT.ACTION1;
  }
  return bits;
}

function moveMallet(st, prefix, input, isLeft, fresh, ctx) {
  const x = prefix + 'x', y = prefix + 'y', vx = prefix + 'vx', vy = prefix + 'vy';
  const dash = prefix + 'Dash', dashCd = prefix + 'DashCd';

  if (st[dashCd] > 0) st[dashCd]--;
  if (st[dash] > 0) st[dash]--;

  let dx = 0, dy = 0;
  if (input & INPUT.LEFT) dx -= 1;
  if (input & INPUT.RIGHT) dx += 1;
  if (input & INPUT.UP) dy -= 1;
  if (input & INPUT.DOWN) dy += 1;

  if ((input & INPUT.ACTION1) && st[dashCd] === 0 && (dx !== 0 || dy !== 0)) {
    st[dash] = DASH_DURATION;
    st[dashCd] = DASH_COOLDOWN;
    if (fresh) {
      playDash();
      ctx.fx?.ring(toFloat(st[x]), toFloat(st[y]), isLeft ? '#38bdf8' : '#f472b6', 32, 14);
    }
  }

  const speed = st[dash] > 0 ? DASH_SPEED : MALLET_SPEED;
  if (dx !== 0 && dy !== 0) {
    const diag = Math.trunc((speed * 71) / 100);
    st[vx] = dx * diag;
    st[vy] = dy * diag;
  } else {
    st[vx] = dx * speed;
    st[vy] = dy * speed;
  }

  st[x] += st[vx];
  st[y] += st[vy];

  const minX = isLeft ? RINK_X + MALLET_R : MID_X + MALLET_R;
  const maxX = isLeft ? MID_X - MALLET_R : RINK_R - MALLET_R;
  st[x] = clamp(st[x], minX, maxX);
  st[y] = clamp(st[y], RINK_Y + MALLET_R, RINK_B - MALLET_R);
}

function puckMalletHit(st, mx, my, mvx, mvy, color, fresh, ctx) {
  const dx = st.px - mx;
  const dy = st.py - my;
  const d2 = dx * dx + dy * dy;
  const minDist = MALLET_R + PUCK_R;
  if (d2 >= minDist * minDist) return;

  const d = isqrt(d2);
  const nx = d > 0 ? Math.trunc((dx * SCALE) / d) : SCALE;
  const ny = d > 0 ? Math.trunc((dy * SCALE) / d) : 0;

  const overlap = minDist - d + 20;
  st.px += Math.trunc((nx * overlap) / SCALE);
  st.py += Math.trunc((ny * overlap) / SCALE);

  const rvx = st.pvx - mvx;
  const rvy = st.pvy - mvy;
  const dot = Math.trunc((rvx * nx + rvy * ny) / SCALE);
  if (dot < 0) {
    const factor = Math.trunc((190 * dot) / SCALE);
    st.pvx -= Math.trunc((factor * nx) / SCALE);
    st.pvy -= Math.trunc((factor * ny) / SCALE);
  }
  st.pvx += Math.trunc((mvx * 45) / 100);
  st.pvy += Math.trunc((mvy * 45) / 100);

  st.pvx = clamp(st.pvx, -MAX_PUCK_SPEED, MAX_PUCK_SPEED);
  st.pvy = clamp(st.pvy, -MAX_PUCK_SPEED, MAX_PUCK_SPEED);

  if (fresh) {
    playBounce(1.15);
    ctx.fx?.burst(toFloat(st.px), toFloat(st.py), color, 10, { speed: 3.4, gravity: 0 });
    ctx.fx?.ring(toFloat(st.px), toFloat(st.py), color, 22, 10);
  }
}

function simulate(ctx, frame, localInput, remoteInput) {
  const st = ctx.state;
  const fresh = frame >= (ctx._maxSimFrame || 0);
  if (frame > (ctx._maxSimFrame || 0)) ctx._maxSimFrame = frame;

  if (st.phase === 'gameover') {
    notifyEnd(ctx, st);
    return;
  }

  let p0input, p1input;
  if (!ctx.net && ctx.mode === 'ai') {
    p0input = localInput;
    p1input = computeAIInput(st, ctx.aiDifficulty || 'medium', frame);
  } else if (!ctx.net && ctx.mode === 'local2p') {
    p0input = localInput;
    p1input = remoteInput;
  } else {
    p0input = ctx.localPlayerId === 0 ? localInput : remoteInput;
    p1input = ctx.localPlayerId === 1 ? localInput : remoteInput;
  }

  if (st.phase === 'goal') {
    st.timer--;
    if (st.timer <= 0) {
      st.phase = 'faceoff';
      st.timer = 32;
      st.m1x = toFixed(110); st.m1y = MID_Y;
      st.m2x = toFixed(530); st.m2y = MID_Y;
      st.px = st.serving === 0 ? MID_X - toFixed(60) : MID_X + toFixed(60);
      st.py = MID_Y;
      st.pvx = 0; st.pvy = 0;
    }
    return;
  }

  moveMallet(st, 'm1', p0input, true, fresh, ctx);
  moveMallet(st, 'm2', p1input, false, fresh, ctx);

  if (st.phase === 'faceoff') {
    st.timer--;
    if (st.timer <= 0) st.phase = 'play';
    return;
  }

  // Puck physics + gentle air-hockey friction
  st.px += st.pvx;
  st.py += st.pvy;
  st.pvx = Math.trunc((st.pvx * 994) / 1000);
  st.pvy = Math.trunc((st.pvy * 994) / 1000);

  if (fresh && ctx.fx && frame % 2 === 0 && (Math.abs(st.pvx) + Math.abs(st.pvy) > toFixed(2.2))) {
    ctx.fx.trail(toFloat(st.px), toFloat(st.py), toFloat(PUCK_R) * 0.7, '#fde047', 9);
  }

  // Top / bottom walls
  if (st.py - PUCK_R < RINK_Y) {
    st.py = RINK_Y + PUCK_R;
    st.pvy = Math.abs(st.pvy);
    if (fresh) { playBounce(0.9); ctx.fx?.burst(toFloat(st.px), toFloat(RINK_Y), '#a78bfa', 6, { speed: 2.2, gravity: 0 }); }
  } else if (st.py + PUCK_R > RINK_B) {
    st.py = RINK_B - PUCK_R;
    st.pvy = -Math.abs(st.pvy);
    if (fresh) { playBounce(0.9); ctx.fx?.burst(toFloat(st.px), toFloat(RINK_B), '#a78bfa', 6, { speed: 2.2, gravity: 0 }); }
  }

  // Left / right walls + Goal check
  const inGoalMouth = st.py > GOAL_TOP + toFixed(4) && st.py < GOAL_BOT - toFixed(4);
  if (st.px - PUCK_R < RINK_X) {
    if (inGoalMouth) {
      st.score2++;
      onGoal(ctx, st, 1, fresh);
      return;
    }
    st.px = RINK_X + PUCK_R;
    st.pvx = Math.abs(st.pvx);
    if (fresh) { playBounce(0.95); ctx.fx?.burst(toFloat(RINK_X), toFloat(st.py), '#38bdf8', 6, { speed: 2.2, gravity: 0 }); }
  } else if (st.px + PUCK_R > RINK_R) {
    if (inGoalMouth) {
      st.score1++;
      onGoal(ctx, st, 0, fresh);
      return;
    }
    st.px = RINK_R - PUCK_R;
    st.pvx = -Math.abs(st.pvx);
    if (fresh) { playBounce(0.95); ctx.fx?.burst(toFloat(RINK_R), toFloat(st.py), '#f472b6', 6, { speed: 2.2, gravity: 0 }); }
  }

  puckMalletHit(st, st.m1x, st.m1y, st.m1vx, st.m1vy, '#38bdf8', fresh, ctx);
  puckMalletHit(st, st.m2x, st.m2y, st.m2vx, st.m2vy, '#f472b6', fresh, ctx);
}

function onGoal(ctx, st, scorer, fresh) {
  if (fresh) {
    const gx = scorer === 0 ? toFloat(RINK_R) : toFloat(RINK_X);
    ctx.fx?.confetti(gx, toFloat(MID_Y), 32);
    ctx.fx?.shake(7, 14);
    ctx.fx?.flash(scorer === 0 ? '#38bdf8' : '#f472b6', 0.25, 0.025);
  }
  if (st.score1 >= SCORE_TO_WIN || st.score2 >= SCORE_TO_WIN) {
    st.phase = 'gameover';
    st.winner = st.score1 >= SCORE_TO_WIN ? 0 : 1;
    if (fresh) {
      if (st.winner === ctx.localPlayerId) playWin();
      else playLose();
    }
    notifyEnd(ctx, st);
  } else {
    st.phase = 'goal';
    st.timer = 65;
    st.serving = scorer === 0 ? 1 : 0;
    if (fresh) playGoal();
  }
}

function notifyEnd(ctx, st) {
  if (ctx._endNotified || !ctx.onGameEnd) return;
  ctx._endNotified = true;
  const localWon = st.winner === ctx.localPlayerId;
  const opp = ctx.mode === 'ai' ? `AI (${ctx.aiDifficulty || 'medium'})` : (ctx.mode === 'local2p' ? 'Player 2' : 'Opponent');
  ctx.onGameEnd({
    gameName: 'Neon Air Hockey',
    winner: st.winner === 0 ? 'Player 1' : opp,
    outcome: ctx.mode === 'local2p' ? 'complete' : (localWon ? 'win' : 'loss'),
    score: Math.max(st.score1, st.score2) * 120,
    scoreText: `${st.score1}-${st.score2}`,
    summary: st.winner === 0 ? `Player 1 wins ${st.score1}–${st.score2}!` : `${opp} wins ${st.score2}–${st.score1}!`,
  });
}

function renderGame(ctx, prev, curr, alpha) {
  const st = curr || ctx.state;
  const shook = ctx.fx ? ctx.fx.applyShake() : false;

  drawGradientRect(0, 0, VIRTUAL_W, VIRTUAL_H, '#050816', '#0f172a');

  // Rink surface & neon borders
  const rx = toFloat(RINK_X), ry = toFloat(RINK_Y), rw = toFloat(RINK_W), rh = toFloat(RINK_H);
  drawRoundRect(rx, ry, rw, rh, 18, '#0b1224');
  strokeRoundRect(rx, ry, rw, rh, 18, '#818cf8', 2.5);

  // Center line & circle
  drawLine(VIRTUAL_W / 2, ry + 2, VIRTUAL_W / 2, ry + rh - 2, 'rgba(129,140,248,0.35)', 2);
  strokeCircle(VIRTUAL_W / 2, VIRTUAL_H / 2, 46, 'rgba(129,140,248,0.3)', 2);
  drawCircle(VIRTUAL_W / 2, VIRTUAL_H / 2, 5, 'rgba(129,140,248,0.4)');

  // Goal creases & recessed goals
  const gt = toFloat(GOAL_TOP), gb = toFloat(GOAL_BOT);
  drawArc(rx, VIRTUAL_H / 2, 58, -Math.PI / 2, Math.PI / 2, 'rgba(56,189,248,0.35)', 2);
  drawArc(rx + rw, VIRTUAL_H / 2, 58, Math.PI / 2, Math.PI * 1.5, 'rgba(244,114,182,0.35)', 2);
  drawRect(rx - 8, gt, 10, gb - gt, 'rgba(56,189,248,0.45)');
  drawRect(rx + rw - 2, gt, 10, gb - gt, 'rgba(244,114,182,0.45)');

  function prevFloat(byteOffset) {
    if (!prev || alpha == null || prev.byteLength < 48) return null;
    const v = new DataView(prev.buffer, prev.byteOffset, prev.byteLength);
    return toFloat(v.getInt32(byteOffset, true));
  }
  const a = alpha ?? 1;
  const m1x = (prevFloat(0) ?? toFloat(st.m1x)) + (toFloat(st.m1x) - (prevFloat(0) ?? toFloat(st.m1x))) * a;
  const m1y = (prevFloat(4) ?? toFloat(st.m1y)) + (toFloat(st.m1y) - (prevFloat(4) ?? toFloat(st.m1y))) * a;
  const m2x = (prevFloat(16) ?? toFloat(st.m2x)) + (toFloat(st.m2x) - (prevFloat(16) ?? toFloat(st.m2x))) * a;
  const m2y = (prevFloat(20) ?? toFloat(st.m2y)) + (toFloat(st.m2y) - (prevFloat(20) ?? toFloat(st.m2y))) * a;
  const px = (prevFloat(32) ?? toFloat(st.px)) + (toFloat(st.px) - (prevFloat(32) ?? toFloat(st.px))) * a;
  const py = (prevFloat(36) ?? toFloat(st.py)) + (toFloat(st.py) - (prevFloat(36) ?? toFloat(st.py))) * a;

  const mr = toFloat(MALLET_R);
  // P1 Mallet
  drawGlowCircle(m1x, m1y, mr, '#0284c7', '#38bdf8', st.m1Dash > 0 ? 18 : 10);
  strokeCircle(m1x, m1y, mr - 4, '#bae6fd', 2);
  drawCircle(m1x, m1y, 7, '#0ea5e9');
  // P2 Mallet
  drawGlowCircle(m2x, m2y, mr, '#db2777', '#f472b6', st.m2Dash > 0 ? 18 : 10);
  strokeCircle(m2x, m2y, mr - 4, '#fbcfe8', 2);
  drawCircle(m2x, m2y, 7, '#ec4899');

  // Puck
  drawGlowCircle(px, py, toFloat(PUCK_R), '#fef08a', '#facc15', 14);
  strokeCircle(px, py, toFloat(PUCK_R) - 3, '#ca8a04', 1.5);

  if (ctx.fx) ctx.fx.render();

  // Scoreboard
  drawRoundRect(VIRTUAL_W / 2 - 66, 4, 132, 26, 8, 'rgba(15,23,42,0.85)');
  drawShadowText(String(st.score1), VIRTUAL_W / 2 - 28, 22, { size: 17, align: 'center', color: '#38bdf8', bold: true });
  drawText(':', VIRTUAL_W / 2, 21, { size: 15, align: 'center', color: '#94a3b8', bold: true });
  drawShadowText(String(st.score2), VIRTUAL_W / 2 + 28, 22, { size: 17, align: 'center', color: '#f472b6', bold: true });

  if (st.phase === 'goal') {
    drawShadowText('GOAL!', VIRTUAL_W / 2, VIRTUAL_H / 2, { size: 32, align: 'center', baseline: 'middle', color: '#fde047', bold: true });
  } else if (st.phase === 'faceoff') {
    drawShadowText('READY', VIRTUAL_W / 2, VIRTUAL_H / 2 - 28, { size: 18, align: 'center', baseline: 'middle', color: '#e2e8f0', bold: true });
  }

  if (ctx.userPaused) {
    drawRect(0, 0, VIRTUAL_W, VIRTUAL_H, 'rgba(2,6,23,0.6)');
    drawShadowText('PAUSED', VIRTUAL_W / 2, VIRTUAL_H / 2, { size: 28, align: 'center', baseline: 'middle', color: '#f8fafc', bold: true });
  }

  if (shook) getCtx()?.restore();
}

function serializeState(ctx) {
  const st = ctx.state;
  const buf = new ArrayBuffer(64);
  const v = new DataView(buf);
  let o = 0;
  v.setInt32(o, st.m1x, true); o += 4;
  v.setInt32(o, st.m1y, true); o += 4;
  v.setInt32(o, st.m1vx, true); o += 4;
  v.setInt32(o, st.m1vy, true); o += 4;
  v.setInt32(o, st.m2x, true); o += 4;
  v.setInt32(o, st.m2y, true); o += 4;
  v.setInt32(o, st.m2vx, true); o += 4;
  v.setInt32(o, st.m2vy, true); o += 4;
  v.setInt32(o, st.px, true); o += 4;
  v.setInt32(o, st.py, true); o += 4;
  v.setInt32(o, st.pvx, true); o += 4;
  v.setInt32(o, st.pvy, true); o += 4;
  v.setUint8(o++, st.score1);
  v.setUint8(o++, st.score2);
  v.setUint8(o++, PHASE_CODE[st.phase] ?? 0);
  v.setUint8(o++, st.serving);
  v.setInt16(o, st.timer, true); o += 2;
  v.setInt8(o++, st.winner);
  v.setUint8(o++, st.m1Dash);
  v.setUint8(o++, st.m1DashCd);
  v.setUint8(o++, st.m2Dash);
  v.setUint8(o++, st.m2DashCd);
  return new Uint8Array(buf);
}

function deserializeState(ctx, data) {
  const st = ctx.state;
  const v = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let o = 0;
  st.m1x = v.getInt32(o, true); o += 4;
  st.m1y = v.getInt32(o, true); o += 4;
  st.m1vx = v.getInt32(o, true); o += 4;
  st.m1vy = v.getInt32(o, true); o += 4;
  st.m2x = v.getInt32(o, true); o += 4;
  st.m2y = v.getInt32(o, true); o += 4;
  st.m2vx = v.getInt32(o, true); o += 4;
  st.m2vy = v.getInt32(o, true); o += 4;
  st.px = v.getInt32(o, true); o += 4;
  st.py = v.getInt32(o, true); o += 4;
  st.pvx = v.getInt32(o, true); o += 4;
  st.pvy = v.getInt32(o, true); o += 4;
  st.score1 = v.getUint8(o++);
  st.score2 = v.getUint8(o++);
  st.phase = CODE_PHASE[v.getUint8(o++)] || 'faceoff';
  st.serving = v.getUint8(o++);
  st.timer = v.getInt16(o, true); o += 2;
  st.winner = v.getInt8(o++);
  st.m1Dash = v.getUint8(o++);
  st.m1DashCd = v.getUint8(o++);
  st.m2Dash = v.getUint8(o++);
  st.m2DashCd = v.getUint8(o++);
}

registerGame({
  key: 'neon-hockey',
  name: 'Neon Air Hockey',
  description: 'High-speed cyberpunk air hockey with boost dashes & smart AI — first to 7!',
  icon: '🏒',
  category: 'sports',
  accent: '#818cf8',
  maxPlayers: 2,
  tickRate: 60,
  netModel: 'rollback',
  modes: ['ai', 'local2p', 'online'],
  inputSchema: ['left', 'right', 'up', 'down', 'action1'],
  touchMode: '4way',
  controls: '4-Way Move: Arrows / WASD  |  Boost Dash: Space / Z',

  init(ctx) {
    ctx.state = createState();
    ctx._maxSimFrame = 0;
  },

  update(ctx, frame, localInput, remoteInput) {
    simulate(ctx, frame, localInput, remoteInput);
    if (ctx.fx) ctx.fx.update();
  },

  render(ctx, prev, curr, alpha) {
    renderGame(ctx, prev, curr, alpha);
  },

  serialize: serializeState,
  deserialize: deserializeState,

  cleanup(ctx) {
    ctx.state = null;
  },
});

export default 'neon-hockey';
