/* ============================================================
   arcade/games/slime-volley.js — Slime Volleyball 2.0
   Deterministic fixed-point physics (×100), 3-tier AI, spike action,
   night-beach stadium visuals, FX & Web Audio SFX.
   ============================================================ */

import { registerGame } from '../engine.js';
import {
  VIRTUAL_W, VIRTUAL_H, drawRect, drawCircle, drawGradientRect,
  drawText, drawLine, drawHalfCircle, drawRoundRect, drawGlowCircle,
  drawArc, drawShadowText, getCtx,
} from '../renderer.js';
import { INPUT } from '../input.js';
import { SCALE, toFixed, toFloat, clamp } from '../physics.js';
import { playBounce, playJump, playKick, playPoint, playWin, playLose } from '../sfx.js';

/* ---------- World Constants (fixed-point ×100) ---------- */

const W = toFixed(VIRTUAL_W);
const H = toFixed(VIRTUAL_H);

const FLOOR_Y = toFixed(320);
const NET_X = W / 2;
const NET_W = toFixed(6);
const NET_H = toFixed(96);
const NET_TOP = FLOOR_Y - NET_H;

const SLIME_R = toFixed(34);
const SLIME_SPEED = toFixed(4.4);
const SLIME_JUMP_V = toFixed(-8.4);

const BALL_R = toFixed(12);
const BALL_START_Y = toFixed(100);

const GRAVITY = toFixed(0.36);
const BALL_GRAVITY = toFixed(0.24);
const RESTITUTION = 82;
const SLIME_BOUNCE = 112;
const SPIKE_COOLDOWN = 28;
const SCORE_TO_WIN = 7;

const PHASE_CODE = { serve: 0, play: 1, point: 2, gameover: 3 };
const CODE_PHASE = ['serve', 'play', 'point', 'gameover'];

const STARS = [
  [48, 34, 1.3], [112, 62, 1.0], [184, 24, 1.6], [248, 52, 1.1],
  [302, 18, 1.4], [386, 44, 1.2], [442, 22, 1.7], [516, 58, 1.0],
  [588, 30, 1.5], [82, 92, 0.9], [272, 86, 1.1], [478, 88, 1.0],
];

/* ---------- State ---------- */

function createState() {
  return {
    s1x: toFixed(160), s1y: FLOOR_Y, s1vx: 0, s1vy: 0,
    s2x: toFixed(480), s2y: FLOOR_Y, s2vx: 0, s2vy: 0,
    bx: toFixed(160), by: BALL_START_Y, bvx: 0, bvy: 0,
    score1: 0, score2: 0,
    phase: 'serve',
    serving: 0,
    pointTimer: 0,
    winner: -1,
    s1SpikeCd: 0,
    s2SpikeCd: 0,
    rally: 0,
  };
}

/* ---------- AI (Deterministic Parabolic Rollout) ---------- */

function predictLandingX(st) {
  let bx = st.bx;
  let by = st.by;
  let bvx = st.bvx;
  let bvy = st.bvy;
  for (let i = 0; i < 140; i++) {
    bvy += BALL_GRAVITY;
    bx += bvx;
    by += bvy;
    if (bx - BALL_R < 0) { bx = BALL_R; bvx = Math.abs(bvx); }
    if (bx + BALL_R > W) { bx = W - BALL_R; bvx = -Math.abs(bvx); }
    if (by - BALL_R < 0) { by = BALL_R; bvy = Math.abs(bvy); }
    if (by >= FLOOR_Y - SLIME_R) return bx;
  }
  return bx;
}

function computeAIInput(st, difficulty, frame) {
  let bits = 0;
  if (st.phase === 'serve' && st.serving === 1) {
    if (frame % 25 === 0) bits |= INPUT.UP;
    return bits;
  }
  if (st.phase !== 'play') return 0;

  const predX = predictLandingX(st);
  const onAiSide = st.bx >= NET_X - toFixed(24) || predX >= NET_X;
  let targetX = onAiSide ? predX + toFixed(10) : toFixed(475);

  const tol = difficulty === 'easy' ? toFixed(22) : difficulty === 'medium' ? toFixed(10) : toFixed(4);
  if (difficulty === 'easy' && (frame % 18) < 4) {
    return 0;
  }

  targetX = clamp(targetX, NET_X + SLIME_R + toFixed(8), W - SLIME_R);
  if (st.s2x < targetX - tol) bits |= INPUT.RIGHT;
  else if (st.s2x > targetX + tol) bits |= INPUT.LEFT;

  const dx = Math.abs(st.bx - st.s2x);
  const dy = st.s2y - st.by;
  const shouldJump = onAiSide && dx < toFixed(56) && dy > toFixed(16) && dy < toFixed(128) && st.bvy > toFixed(-3);
  if (shouldJump && (difficulty !== 'easy' || frame % 3 !== 0)) {
    bits |= INPUT.UP;
  }
  if (difficulty === 'hard' && onAiSide && dx < toFixed(48) && st.by < FLOOR_Y - toFixed(70) && st.s2y < FLOOR_Y - toFixed(8)) {
    bits |= INPUT.ACTION1;
  }
  return bits;
}

/* ---------- Simulation ---------- */

function simulate(ctx, frame, localInput, remoteInput) {
  const st = ctx.state;
  const fresh = frame >= (ctx._maxSimFrame || 0);
  if (frame > (ctx._maxSimFrame || 0)) ctx._maxSimFrame = frame;

  if (st.phase === 'gameover') {
    notifyEnd(ctx, st);
    return;
  }

  let p0input;
  let p1input;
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

  if (st.s1SpikeCd > 0) st.s1SpikeCd--;
  if (st.s2SpikeCd > 0) st.s2SpikeCd--;

  if (st.phase === 'point') {
    st.pointTimer--;
    if (st.pointTimer <= 0) resetForServe(st);
    return;
  }

  if (st.phase === 'serve') {
    if (st.serving === 0) {
      st.bx = st.s1x;
      st.by = st.s1y - SLIME_R - BALL_R - toFixed(5);
    } else {
      st.bx = st.s2x;
      st.by = st.s2y - SLIME_R - BALL_R - toFixed(5);
    }
    const serveInput = st.serving === 0 ? p0input : p1input;
    if (serveInput & (INPUT.UP | INPUT.ACTION1)) {
      st.phase = 'play';
      st.bvy = toFixed(-6.5);
      st.bvx = st.serving === 0 ? toFixed(2.2) : toFixed(-2.2);
      st.rally = 0;
      if (fresh) playJump();
    }
  }

  moveSlime(st, 's1', p0input, 0, fresh, ctx);
  moveSlime(st, 's2', p1input, 1, fresh, ctx);

  if (st.phase === 'play') {
    st.bvy += BALL_GRAVITY;
    st.bx += st.bvx;
    st.by += st.bvy;

    if (fresh && ctx.fx && frame % 2 === 0) {
      ctx.fx.trail(toFloat(st.bx), toFloat(st.by), toFloat(BALL_R) * 0.72, '#fde047', 10);
    }

    if (st.bx - BALL_R < 0) {
      st.bx = BALL_R;
      st.bvx = Math.abs(st.bvx);
      if (fresh) { playBounce(1.1); ctx.fx?.burst(toFloat(BALL_R), toFloat(st.by), '#7dd3fc', 6, { speed: 2 }); }
    }
    if (st.bx + BALL_R > W) {
      st.bx = W - BALL_R;
      st.bvx = -Math.abs(st.bvx);
      if (fresh) { playBounce(1.1); ctx.fx?.burst(VIRTUAL_W - toFloat(BALL_R), toFloat(st.by), '#fca5a5', 6, { speed: 2 }); }
    }
    if (st.by - BALL_R < 0) {
      st.by = BALL_R;
      st.bvy = Math.abs(st.bvy);
      if (fresh) playBounce(0.95);
    }

    if (ballNetCollision(st) && fresh) {
      playBounce(0.8);
      ctx.fx?.burst(VIRTUAL_W / 2, toFloat(st.by), '#e2e8f0', 7, { speed: 2.2 });
    }

    const hit1 = ballSlimeCollision(st, st.s1x, st.s1y, st.s1vx, st.s1vy, (p0input & INPUT.ACTION1) && st.s1SpikeCd === 0, 0);
    if (hit1) {
      if (hit1 === 'spike') st.s1SpikeCd = SPIKE_COOLDOWN;
      st.rally++;
      if (fresh) {
        if (hit1 === 'spike') {
          playKick();
          ctx.fx?.ring(toFloat(st.bx), toFloat(st.by), '#38bdf8', 32, 16);
          ctx.fx?.shake(4, 8);
        } else {
          playBounce(1.0);
        }
        ctx.fx?.burst(toFloat(st.bx), toFloat(st.by), '#38bdf8', hit1 === 'spike' ? 14 : 8, { speed: 3 });
      }
    }

    const hit2 = ballSlimeCollision(st, st.s2x, st.s2y, st.s2vx, st.s2vy, (p1input & INPUT.ACTION1) && st.s2SpikeCd === 0, 1);
    if (hit2) {
      if (hit2 === 'spike') st.s2SpikeCd = SPIKE_COOLDOWN;
      st.rally++;
      if (fresh) {
        if (hit2 === 'spike') {
          playKick();
          ctx.fx?.ring(toFloat(st.bx), toFloat(st.by), '#fb7185', 32, 16);
          ctx.fx?.shake(4, 8);
        } else {
          playBounce(1.0);
        }
        ctx.fx?.burst(toFloat(st.bx), toFloat(st.by), '#fb7185', hit2 === 'spike' ? 14 : 8, { speed: 3 });
      }
    }

    if (st.by + BALL_R >= FLOOR_Y) {
      st.by = FLOOR_Y - BALL_R;
      st.bvy = 0;
      st.bvx = 0;
      const scorer = st.bx < NET_X ? 1 : 0;
      if (scorer === 1) {
        st.score2++;
        st.serving = 0;
      } else {
        st.score1++;
        st.serving = 1;
      }
      if (fresh) {
        ctx.fx?.burst(toFloat(st.bx), toFloat(FLOOR_Y) - 4, scorer === 0 ? '#38bdf8' : '#fb7185', 22, { speed: 4.5 });
        ctx.fx?.shake(5, 12);
        ctx.fx?.text(toFloat(st.bx), toFloat(FLOOR_Y) - 24, scorer === 0 ? '+1 P1' : '+1 P2', scorer === 0 ? '#38bdf8' : '#fb7185', { size: 15 });
      }
      if (st.score1 >= SCORE_TO_WIN || st.score2 >= SCORE_TO_WIN) {
        st.phase = 'gameover';
        st.winner = st.score1 >= SCORE_TO_WIN ? 0 : 1;
        if (fresh) {
          ctx.fx?.confetti();
          if (st.winner === ctx.localPlayerId) playWin();
          else playLose();
        }
        notifyEnd(ctx, st);
      } else {
        st.phase = 'point';
        st.pointTimer = 58;
        if (fresh) playPoint();
      }
    }
  }
}

function notifyEnd(ctx, st) {
  if (ctx._endNotified || !ctx.onGameEnd) return;
  ctx._endNotified = true;
  const localWon = st.winner === ctx.localPlayerId;
  const oppLabel = ctx.mode === 'ai' ? `AI (${ctx.aiDifficulty})` : (ctx.mode === 'local2p' ? 'Player 2' : 'Opponent');
  ctx.onGameEnd({
    gameName: 'Slime Volleyball',
    winner: st.winner === 0 ? 'Player 1' : oppLabel,
    outcome: ctx.mode === 'local2p' ? 'complete' : (localWon ? 'win' : 'loss'),
    score: Math.max(st.score1, st.score2) * 100,
    scoreText: `${st.score1}-${st.score2}`,
    summary: st.winner === 0 ? `Player 1 wins ${st.score1}–${st.score2}!` : `${oppLabel} wins ${st.score2}–${st.score1}!`,
  });
}

function moveSlime(st, prefix, input, player, fresh, ctx) {
  const x = prefix + 'x', y = prefix + 'y', vx = prefix + 'vx', vy = prefix + 'vy';
  const prevY = st[y];

  if (input & INPUT.LEFT) st[vx] = -SLIME_SPEED;
  else if (input & INPUT.RIGHT) st[vx] = SLIME_SPEED;
  else st[vx] = 0;

  if ((input & INPUT.UP) && st[y] >= FLOOR_Y) {
    st[vy] = SLIME_JUMP_V;
    if (fresh) {
      playJump();
      ctx.fx?.burst(toFloat(st[x]), toFloat(FLOOR_Y) - 2, player === 0 ? '#7dd3fc' : '#fda4af', 6, { speed: 2, gravity: 0.04 });
    }
  }

  st[vy] += GRAVITY;
  st[x] += st[vx];
  st[y] += st[vy];

  if (st[y] > FLOOR_Y) {
    st[y] = FLOOR_Y;
    if (prevY < FLOOR_Y && fresh) {
      ctx.fx?.burst(toFloat(st[x]), toFloat(FLOOR_Y) - 2, '#4ade80', 4, { speed: 1.4 });
    }
    st[vy] = 0;
  }

  if (player === 0) {
    st[x] = clamp(st[x], SLIME_R, NET_X - NET_W / 2 - SLIME_R);
  } else {
    st[x] = clamp(st[x], NET_X + NET_W / 2 + SLIME_R, W - SLIME_R);
  }
}

function ballSlimeCollision(st, sx, sy, svx, svy, canSpike, player) {
  const dx = st.bx - sx;
  const dy = st.by - sy;
  const d2 = dx * dx + dy * dy;
  const minDist = SLIME_R + BALL_R;
  if (d2 >= minDist * minDist || dy > SLIME_R / 2) return '';

  const d = Math.trunc(Math.sqrt(d2));
  if (d === 0) {
    st.bvy = -Math.abs(st.bvy) - toFixed(3.5);
    return 'hit';
  }

  const nx = Math.trunc((dx * SCALE) / d);
  const ny = Math.trunc((dy * SCALE) / d);

  const dot = Math.trunc((st.bvx * nx + st.bvy * ny) / SCALE);
  const factor = Math.trunc(((SCALE + SLIME_BOUNCE) * dot) / SCALE);
  st.bvx = st.bvx - Math.trunc((factor * nx) / SCALE) + Math.trunc(svx / 3);
  st.bvy = st.bvy - Math.trunc((factor * ny) / SCALE) + Math.trunc(svy / 4);

  const overlap = minDist - d;
  st.bx += Math.trunc((nx * overlap) / SCALE);
  st.by += Math.trunc((ny * overlap) / SCALE);

  let kind = 'hit';
  if (canSpike && sy < FLOOR_Y - toFixed(6)) {
    st.bvx += player === 0 ? toFixed(4.8) : toFixed(-4.8);
    st.bvy += toFixed(2.2);
    kind = 'spike';
  }

  const maxSpeed = toFixed(13.5);
  st.bvx = clamp(st.bvx, -maxSpeed, maxSpeed);
  st.bvy = clamp(st.bvy, -maxSpeed, maxSpeed);
  return kind;
}

function ballNetCollision(st) {
  const netLeft = NET_X - NET_W / 2;
  const netRight = NET_X + NET_W / 2;
  const cx = clamp(st.bx, netLeft, netRight);
  const cy = clamp(st.by, NET_TOP, FLOOR_Y);
  const dx = st.bx - cx;
  const dy = st.by - cy;
  const d2 = dx * dx + dy * dy;
  if (d2 >= BALL_R * BALL_R) return false;

  const d = Math.trunc(Math.sqrt(d2));
  if (d === 0) {
    st.by = NET_TOP - BALL_R;
    st.bvy = -Math.abs(st.bvy);
    return true;
  }

  const nx = Math.trunc((dx * SCALE) / d);
  const ny = Math.trunc((dy * SCALE) / d);
  const overlap = BALL_R - d;
  st.bx += Math.trunc((nx * overlap) / SCALE);
  st.by += Math.trunc((ny * overlap) / SCALE);

  const dot = Math.trunc((st.bvx * nx + st.bvy * ny) / SCALE);
  const factor = Math.trunc(((SCALE + RESTITUTION) * dot) / SCALE);
  st.bvx -= Math.trunc((factor * nx) / SCALE);
  st.bvy -= Math.trunc((factor * ny) / SCALE);
  return true;
}

function resetForServe(st) {
  st.phase = 'serve';
  st.s1x = toFixed(160); st.s1y = FLOOR_Y; st.s1vx = 0; st.s1vy = 0;
  st.s2x = toFixed(480); st.s2y = FLOOR_Y; st.s2vx = 0; st.s2vy = 0;
  st.bvx = 0; st.bvy = 0;
  st.pointTimer = 0;
  st.s1SpikeCd = 0;
  st.s2SpikeCd = 0;
}

/* ---------- Rendering ---------- */

function drawSlimeCharacter(x, y, vy, r, baseColor, highlightColor, eyeSide, ballX, ballY, spikeReady) {
  const c = getCtx();
  const stretch = clamp(Math.round((-vy / 900) * 100) / 100, -0.14, 0.16);
  const rx = r * (1 - stretch * 0.65);
  const ry = r * (1 + stretch);

  if (c) {
    c.save();
    const groundDist = Math.max(0, toFloat(FLOOR_Y) - y);
    const shAlpha = Math.max(0.1, 0.35 - groundDist * 0.002);
    c.fillStyle = `rgba(0,0,0,${shAlpha.toFixed(2)})`;
    c.beginPath();
    c.ellipse(x, toFloat(FLOOR_Y) + 3, rx * 0.9, 5, 0, 0, Math.PI * 2);
    c.fill();

    c.translate(x, y);
    c.scale(rx / r, ry / r);
    drawHalfCircle(0, 0, r, baseColor);
    c.fillStyle = highlightColor;
    c.beginPath();
    c.ellipse(-r * 0.25 * eyeSide, -r * 0.56, r * 0.28, r * 0.12, -0.35 * eyeSide, 0, Math.PI * 2);
    c.fill();
    c.restore();
  } else {
    drawHalfCircle(x, y, r, baseColor);
  }

  const ex = x + r * 0.34 * eyeSide;
  const ey = y - r * 0.36;
  drawCircle(ex, ey, 5.2, '#ffffff');
  const ang = Math.atan2(ballY - ey, ballX - ex);
  drawCircle(ex + Math.cos(ang) * 2.1, ey + Math.sin(ang) * 2.1, 2.3, '#0f172a');
  if (spikeReady) {
    drawCircle(x, y - 4, 2.5, 'rgba(255,255,255,0.45)');
  }
}

function renderGame(ctx, prev, curr, alpha) {
  const st = curr || ctx.state;
  const shook = ctx.fx ? ctx.fx.applyShake() : false;

  drawGradientRect(0, 0, VIRTUAL_W, toFloat(FLOOR_Y), '#090d24', '#1e1b4b');
  drawGradientRect(0, toFloat(FLOOR_Y) - 24, VIRTUAL_W, 24, '#0f294a', '#164e63');
  for (const [sx, sy, sr] of STARS) {
    drawCircle(sx, sy, sr, 'rgba(226,232,240,0.65)');
  }
  drawGlowCircle(560, 56, 20, '#fef9c3', '#fde047', 16);

  const fy = toFloat(FLOOR_Y);
  drawGradientRect(0, fy, VIRTUAL_W, VIRTUAL_H - fy, '#ca8a04', '#854d0e');
  drawLine(24, fy + 1, VIRTUAL_W - 24, fy + 1, '#fef08a', 2);

  const netX = toFloat(NET_X) - toFloat(NET_W) / 2;
  const netY = toFloat(NET_TOP);
  const netH = toFloat(NET_H);
  drawRect(netX, netY, toFloat(NET_W), netH, 'rgba(226,232,240,0.85)');
  for (let py = netY + 8; py < fy; py += 12) {
    drawLine(netX - 2, py, netX + toFloat(NET_W) + 2, py, 'rgba(148,163,184,0.5)', 1);
  }
  drawGlowCircle(toFloat(NET_X), netY, 4, '#ffffff', '#38bdf8', 8);

  function prevFloat(byteOffset) {
    if (!prev || alpha == null || prev.byteLength < 48) return null;
    const v = new DataView(prev.buffer, prev.byteOffset, prev.byteLength);
    return toFloat(v.getInt32(byteOffset, true));
  }

  const isP1Local = ctx.localPlayerId === 0;
  const hasNet = Boolean(ctx.net);
  const sr = toFloat(SLIME_R);

  const s1xCurr = toFloat(st.s1x);
  const s1yCurr = toFloat(st.s1y);
  let s1x, s1y;
  if (isP1Local) {
    const px0 = prevFloat(0) ?? s1xCurr;
    const py0 = prevFloat(4) ?? s1yCurr;
    s1x = px0 + (s1xCurr - px0) * (alpha ?? 1);
    s1y = py0 + (s1yCurr - py0) * (alpha ?? 1);
  } else if (hasNet) {
    if (!ctx._vs) ctx._vs = { s1x: s1xCurr, s1y: s1yCurr };
    ctx._vs.s1x += (s1xCurr - ctx._vs.s1x) * 0.5;
    ctx._vs.s1y += (s1yCurr - ctx._vs.s1y) * 0.5;
    s1x = ctx._vs.s1x; s1y = ctx._vs.s1y;
  } else {
    s1x = s1xCurr; s1y = s1yCurr;
  }

  const s2xCurr = toFloat(st.s2x);
  const s2yCurr = toFloat(st.s2y);
  let s2x, s2y;
  if (!isP1Local) {
    const px16 = prevFloat(16) ?? s2xCurr;
    const py20 = prevFloat(20) ?? s2yCurr;
    s2x = px16 + (s2xCurr - px16) * (alpha ?? 1);
    s2y = py20 + (s2yCurr - py20) * (alpha ?? 1);
  } else if (hasNet) {
    if (!ctx._vs) ctx._vs = {};
    if (ctx._vs.s2x == null) { ctx._vs.s2x = s2xCurr; ctx._vs.s2y = s2yCurr; }
    ctx._vs.s2x += (s2xCurr - ctx._vs.s2x) * 0.5;
    ctx._vs.s2y += (s2yCurr - ctx._vs.s2y) * 0.5;
    s2x = ctx._vs.s2x; s2y = ctx._vs.s2y;
  } else {
    s2x = s2xCurr; s2y = s2yCurr;
  }

  const bxCurr = toFloat(st.bx);
  const byCurr = toFloat(st.by);
  const bxPrev = prevFloat(32) ?? bxCurr;
  const byPrev = prevFloat(36) ?? byCurr;
  const bx = bxPrev + (bxCurr - bxPrev) * (alpha ?? 1);
  const by = byPrev + (byCurr - byPrev) * (alpha ?? 1);

  drawSlimeCharacter(s1x, s1y, st.s1vy, sr, '#0284c7', 'rgba(186,230,253,0.45)', 1, bx, by, st.s1SpikeCd === 0);
  drawSlimeCharacter(s2x, s2y, st.s2vy, sr, '#e11d48', 'rgba(254,205,211,0.45)', -1, bx, by, st.s2SpikeCd === 0);

  const br = toFloat(BALL_R);
  drawGlowCircle(bx, by, br, '#fef08a', '#facc15', 12);
  drawArc(bx, by, br * 0.68, 0.3, 2.5, 'rgba(133,77,14,0.45)', 1.5);

  if (ctx.fx) ctx.fx.render();

  drawRoundRect(VIRTUAL_W / 2 - 74, 10, 148, 34, 10, 'rgba(15,23,42,0.72)');
  drawShadowText(String(st.score1), VIRTUAL_W / 2 - 32, 33, { size: 22, align: 'center', color: '#38bdf8', bold: true });
  drawText('-', VIRTUAL_W / 2, 31, { size: 18, align: 'center', color: '#94a3b8', bold: true });
  drawShadowText(String(st.score2), VIRTUAL_W / 2 + 32, 33, { size: 22, align: 'center', color: '#fb7185', bold: true });

  if ((st.score1 === SCORE_TO_WIN - 1 || st.score2 === SCORE_TO_WIN - 1) && st.phase !== 'gameover') {
    drawShadowText('MATCH POINT', VIRTUAL_W / 2, 56, { size: 10, align: 'center', color: '#fde047', bold: true });
  }

  if (st.rally >= 4 && st.phase === 'play') {
    drawText(`Rally ${st.rally}`, VIRTUAL_W / 2, 72, { size: 10, align: 'center', color: '#cbd5e1' });
  }

  if (st.phase === 'serve') {
    const servingStr = st.serving === ctx.localPlayerId
      ? 'Press UP or SPACE to serve'
      : (ctx.mode === 'ai' ? 'AI serving…' : 'Waiting for serve…');
    drawShadowText(servingStr, VIRTUAL_W / 2, 76, { size: 12, align: 'center', color: '#e2e8f0' });
  } else if (st.phase === 'point') {
    drawShadowText('POINT!', VIRTUAL_W / 2, VIRTUAL_H / 2 - 18, {
      size: 26, align: 'center', color: '#fde047', bold: true, baseline: 'middle',
    });
  }

  drawText('← → Move   ↑ Jump   Space/Z Air Spike', VIRTUAL_W / 2, VIRTUAL_H - 10, {
    size: 9, align: 'center', color: 'rgba(255,255,255,0.65)',
  });

  if (ctx.userPaused) {
    drawRect(0, 0, VIRTUAL_W, VIRTUAL_H, 'rgba(2,6,23,0.55)');
    drawShadowText('PAUSED', VIRTUAL_W / 2, VIRTUAL_H / 2, {
      size: 28, align: 'center', baseline: 'middle', color: '#f8fafc', bold: true,
    });
  }

  if (shook) getCtx()?.restore();
}

/* ---------- Serialization ---------- */

function serializeState(ctx) {
  const st = ctx.state;
  const buf = new ArrayBuffer(64);
  const v = new DataView(buf);
  let o = 0;
  v.setInt32(o, st.s1x, true); o += 4;
  v.setInt32(o, st.s1y, true); o += 4;
  v.setInt32(o, st.s1vx, true); o += 4;
  v.setInt32(o, st.s1vy, true); o += 4;
  v.setInt32(o, st.s2x, true); o += 4;
  v.setInt32(o, st.s2y, true); o += 4;
  v.setInt32(o, st.s2vx, true); o += 4;
  v.setInt32(o, st.s2vy, true); o += 4;
  v.setInt32(o, st.bx, true); o += 4;
  v.setInt32(o, st.by, true); o += 4;
  v.setInt32(o, st.bvx, true); o += 4;
  v.setInt32(o, st.bvy, true); o += 4;
  v.setUint8(o++, st.score1);
  v.setUint8(o++, st.score2);
  v.setUint8(o++, PHASE_CODE[st.phase] ?? 0);
  v.setUint8(o++, st.serving);
  v.setInt16(o, st.pointTimer, true); o += 2;
  v.setInt8(o++, st.winner);
  v.setUint8(o++, st.s1SpikeCd);
  v.setUint8(o++, st.s2SpikeCd);
  v.setUint8(o++, Math.min(255, st.rally));
  return new Uint8Array(buf);
}

function deserializeState(ctx, data) {
  const st = ctx.state;
  const v = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let o = 0;
  st.s1x = v.getInt32(o, true); o += 4;
  st.s1y = v.getInt32(o, true); o += 4;
  st.s1vx = v.getInt32(o, true); o += 4;
  st.s1vy = v.getInt32(o, true); o += 4;
  st.s2x = v.getInt32(o, true); o += 4;
  st.s2y = v.getInt32(o, true); o += 4;
  st.s2vx = v.getInt32(o, true); o += 4;
  st.s2vy = v.getInt32(o, true); o += 4;
  st.bx = v.getInt32(o, true); o += 4;
  st.by = v.getInt32(o, true); o += 4;
  st.bvx = v.getInt32(o, true); o += 4;
  st.bvy = v.getInt32(o, true); o += 4;
  if (data.byteLength >= 64) {
    st.score1 = v.getUint8(o++);
    st.score2 = v.getUint8(o++);
    st.phase = CODE_PHASE[v.getUint8(o++)] || 'serve';
    st.serving = v.getUint8(o++);
    st.pointTimer = v.getInt16(o, true); o += 2;
    st.winner = v.getInt8(o++);
    st.s1SpikeCd = v.getUint8(o++);
    st.s2SpikeCd = v.getUint8(o++);
    st.rally = v.getUint8(o++);
  }
}

/* ---------- Registration ---------- */

registerGame({
  key: 'slime-volley',
  name: 'Slime Volleyball',
  description: 'Night-beach 1v1 volleyball with air spikes & smart AI — first to 7!',
  icon: '🏐',
  category: 'sports',
  accent: '#38bdf8',
  maxPlayers: 2,
  tickRate: 60,
  netModel: 'rollback',
  modes: ['ai', 'local2p', 'online'],
  inputSchema: ['left', 'right', 'up', 'action1'],
  touchMode: 'platformer',
  controls: 'Move: ← → / A D  |  Jump: ↑ / W  |  Air Spike: Space / Z',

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

export default 'slime-volley';
