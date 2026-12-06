/* ============================================================
   arcade/games/slime-soccer.js — Slime Soccer 2.0
   Full-width stadium pitch, power kicks, 3-tier AI, twilight
   floodlights, ripple goal nets, FX & Web Audio SFX.
   ============================================================ */

import { registerGame } from '../engine.js';
import {
  VIRTUAL_W, VIRTUAL_H, drawRect, drawCircle, drawGradientRect,
  drawText, drawLine, drawHalfCircle, drawRoundRect, drawArc,
  drawShadowText, strokeCircle, getCtx,
} from '../renderer.js';
import { INPUT } from '../input.js';
import { SCALE, toFixed, toFloat, clamp } from '../physics.js';
import { playBounce, playJump, playKick, playGoal, playWin, playLose } from '../sfx.js';

/* ---------- World Constants (fixed-point ×100) ---------- */

const W = toFixed(VIRTUAL_W);
const H = toFixed(VIRTUAL_H);

const FLOOR_Y = toFixed(312);
const CEILING_Y = toFixed(12);

const GOAL_W = toFixed(14);
const GOAL_H = toFixed(84);
const GOAL_TOP = FLOOR_Y - GOAL_H;
const GOAL1_X = 0;
const GOAL2_X = W - GOAL_W;

const SLIME_R = toFixed(29);
const SLIME_SPEED = toFixed(3.9);
const SLIME_JUMP_V = toFixed(-7.8);

const BALL_R = toFixed(10.5);
const BALL_START_Y = toFixed(110);

const GRAVITY = toFixed(0.32);
const BALL_GRAVITY = toFixed(0.22);
const RESTITUTION = 78;
const SLIME_BOUNCE = 108;
const KICK_IMPULSE = toFixed(8.6);
const KICK_RANGE = SLIME_R + BALL_R + toFixed(14);
const KICK_COOLDOWN = 22;
const SCORE_TO_WIN = 5;

const PHASE_CODE = { serve: 0, play: 1, goal: 2, gameover: 3 };
const CODE_PHASE = ['serve', 'play', 'goal', 'gameover'];

/* ---------- State ---------- */

function createState() {
  return {
    s1x: toFixed(160), s1y: FLOOR_Y, s1vx: 0, s1vy: 0,
    s2x: toFixed(480), s2y: FLOOR_Y, s2vx: 0, s2vy: 0,
    bx: W / 2, by: BALL_START_Y, bvx: 0, bvy: 0,
    score1: 0, score2: 0,
    phase: 'serve',
    serving: 0,
    goalTimer: 0,
    winner: -1,
    s1KickCd: 0,
    s2KickCd: 0,
    ballRot: 0,
  };
}

/* ---------- AI ---------- */

function computeAIInput(st, difficulty, frame) {
  let bits = 0;
  if (st.phase === 'serve' && st.serving === 1) {
    if (frame % 22 === 0) bits |= INPUT.UP;
    return bits;
  }
  if (st.phase !== 'play') return 0;

  if (difficulty === 'easy' && (frame % 20) < 5) return 0;

  const ballBehind = st.bx > st.s2x + toFixed(10);
  let targetX;
  if (ballBehind) {
    targetX = Math.min(W - SLIME_R - toFixed(10), st.bx + toFixed(42));
  } else {
    targetX = st.bx + toFixed(18);
  }

  if (difficulty !== 'easy' && st.bx < toFixed(180) && st.bvx < 0) {
    targetX = toFixed(450);
  }

  const tol = difficulty === 'easy' ? toFixed(20) : difficulty === 'medium' ? toFixed(10) : toFixed(5);
  if (st.s2x < targetX - tol) bits |= INPUT.RIGHT;
  else if (st.s2x > targetX + tol) bits |= INPUT.LEFT;

  const dx = st.s2x - st.bx;
  const dist2 = dx * dx + (st.s2y - st.by) * (st.s2y - st.by);
  if (dist2 < KICK_RANGE * KICK_RANGE && dx > 0 && st.s2KickCd === 0) {
    if (difficulty !== 'easy' || frame % 3 === 0) bits |= INPUT.ACTION1;
  }

  if (Math.abs(dx) < toFixed(46) && st.by < FLOOR_Y - toFixed(42) && st.by > FLOOR_Y - toFixed(125)) {
    if (difficulty !== 'easy' || frame % 4 === 0) bits |= INPUT.UP;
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

  if (st.s1KickCd > 0) st.s1KickCd--;
  if (st.s2KickCd > 0) st.s2KickCd--;

  if (st.phase === 'goal') {
    st.goalTimer--;
    if (st.goalTimer <= 0) resetForServe(st);
    return;
  }

  if (st.phase === 'serve') {
    if (st.serving === 0) {
      st.bx = st.s1x + toFixed(22);
      st.by = st.s1y - SLIME_R - BALL_R - toFixed(5);
    } else {
      st.bx = st.s2x - toFixed(22);
      st.by = st.s2y - SLIME_R - BALL_R - toFixed(5);
    }
    const serveInput = st.serving === 0 ? p0input : p1input;
    if (serveInput & (INPUT.UP | INPUT.ACTION1)) {
      st.phase = 'play';
      st.bvy = toFixed(-5.4);
      st.bvx = st.serving === 0 ? toFixed(3.2) : toFixed(-3.2);
      if (fresh) playJump();
    }
  }

  moveSlime(st, 's1', p0input, 0, fresh, ctx);
  moveSlime(st, 's2', p1input, 1, fresh, ctx);
  separateSlimes(st);

  if (st.phase === 'play') {
    if ((p0input & INPUT.ACTION1) && st.s1KickCd === 0) {
      st.s1KickCd = KICK_COOLDOWN;
      if (fresh) ctx.fx?.ring(toFloat(st.s1x), toFloat(st.s1y) - 10, '#38bdf8', 36, 14);
      if (tryKick(st, st.s1x, st.s1y, 0) && fresh) {
        playKick();
        ctx.fx?.burst(toFloat(st.bx), toFloat(st.by), '#38bdf8', 12, { speed: 3.5 });
        ctx.fx?.shake(3, 7);
      }
    }
    if ((p1input & INPUT.ACTION1) && st.s2KickCd === 0) {
      st.s2KickCd = KICK_COOLDOWN;
      if (fresh) ctx.fx?.ring(toFloat(st.s2x), toFloat(st.s2y) - 10, '#fb7185', 36, 14);
      if (tryKick(st, st.s2x, st.s2y, 1) && fresh) {
        playKick();
        ctx.fx?.burst(toFloat(st.bx), toFloat(st.by), '#fb7185', 12, { speed: 3.5 });
        ctx.fx?.shake(3, 7);
      }
    }

    st.bvy += BALL_GRAVITY;
    st.bx += st.bvx;
    st.by += st.bvy;
    st.ballRot = (st.ballRot + Math.trunc(st.bvx / 12)) % 628;

    if (fresh && ctx.fx && frame % 2 === 0 && (Math.abs(st.bvx) + Math.abs(st.bvy) > toFixed(3))) {
      ctx.fx.trail(toFloat(st.bx), toFloat(st.by), toFloat(BALL_R) * 0.65, '#f8fafc', 9);
    }

    if (st.by - BALL_R < CEILING_Y) {
      st.by = CEILING_Y + BALL_R;
      st.bvy = Math.abs(st.bvy);
      if (fresh) playBounce(0.95);
    }

    if (st.bx - BALL_R < 0) {
      if (st.by + BALL_R > GOAL_TOP && st.by - BALL_R < FLOOR_Y) {
        st.score2++;
        scoreGoal(ctx, st, 1, fresh);
        return;
      }
      st.bx = BALL_R;
      st.bvx = Math.abs(st.bvx);
      if (fresh) playBounce(1.05);
    }
    if (st.bx + BALL_R > W) {
      if (st.by + BALL_R > GOAL_TOP && st.by - BALL_R < FLOOR_Y) {
        st.score1++;
        scoreGoal(ctx, st, 0, fresh);
        return;
      }
      st.bx = W - BALL_R;
      st.bvx = -Math.abs(st.bvx);
      if (fresh) playBounce(1.05);
    }

    if (ballGoalPostCollision(st, GOAL1_X + GOAL_W, GOAL_TOP) && fresh) playBounce(1.3);
    if (ballGoalPostCollision(st, GOAL2_X, GOAL_TOP) && fresh) playBounce(1.3);

    if (ballSlimeCollision(st, st.s1x, st.s1y, st.s1vx) && fresh) playBounce(1.0);
    if (ballSlimeCollision(st, st.s2x, st.s2y, st.s2vx) && fresh) playBounce(1.0);

    if (st.by + BALL_R >= FLOOR_Y) {
      st.by = FLOOR_Y - BALL_R;
      if (Math.abs(st.bvy) > toFixed(1.8) && fresh) playBounce(0.8);
      st.bvy = -Math.trunc((Math.abs(st.bvy) * RESTITUTION) / SCALE);
      if (Math.abs(st.bvy) < toFixed(0.5)) st.bvy = 0;
      st.bvx = Math.trunc((st.bvx * 985) / 1000);
    }
  }
}

function separateSlimes(st) {
  const dx = st.s2x - st.s1x;
  const dy = st.s2y - st.s1y;
  const minDist = SLIME_R * 2;
  if (Math.abs(dy) < SLIME_R && Math.abs(dx) < minDist) {
    const push = Math.trunc((minDist - Math.abs(dx)) / 2) + 1;
    if (dx >= 0) {
      st.s1x = clamp(st.s1x - push, SLIME_R, W - SLIME_R);
      st.s2x = clamp(st.s2x + push, SLIME_R, W - SLIME_R);
    } else {
      st.s1x = clamp(st.s1x + push, SLIME_R, W - SLIME_R);
      st.s2x = clamp(st.s2x - push, SLIME_R, W - SLIME_R);
    }
  }
}

function moveSlime(st, prefix, input, player, fresh, ctx) {
  const x = prefix + 'x', y = prefix + 'y', vx = prefix + 'vx', vy = prefix + 'vy';
  if (input & INPUT.LEFT) st[vx] = -SLIME_SPEED;
  else if (input & INPUT.RIGHT) st[vx] = SLIME_SPEED;
  else st[vx] = 0;

  if ((input & INPUT.UP) && st[y] >= FLOOR_Y) {
    st[vy] = SLIME_JUMP_V;
    if (fresh) {
      playJump();
      ctx.fx?.burst(toFloat(st[x]), toFloat(FLOOR_Y) - 2, '#a7f3d0', 5, { speed: 1.8 });
    }
  }

  st[vy] += GRAVITY;
  st[x] += st[vx];
  st[y] += st[vy];

  if (st[y] > FLOOR_Y) { st[y] = FLOOR_Y; st[vy] = 0; }
  st[x] = clamp(st[x], SLIME_R, W - SLIME_R);
}

function tryKick(st, sx, sy, player) {
  const dx = st.bx - sx;
  const dy = st.by - sy;
  const d2 = dx * dx + dy * dy;
  if (d2 > KICK_RANGE * KICK_RANGE) return false;

  const d = Math.trunc(Math.sqrt(d2));
  if (d === 0) return false;

  const nx = Math.trunc((dx * SCALE) / d);
  const ny = Math.trunc((dy * SCALE) / d);
  st.bvx += Math.trunc((nx * KICK_IMPULSE) / SCALE) + (player === 0 ? toFixed(1.5) : toFixed(-1.5));
  st.bvy += Math.trunc((ny * KICK_IMPULSE) / SCALE) - toFixed(2.2);

  const maxSpeed = toFixed(14.5);
  st.bvx = clamp(st.bvx, -maxSpeed, maxSpeed);
  st.bvy = clamp(st.bvy, -maxSpeed, maxSpeed);
  return true;
}

function ballSlimeCollision(st, sx, sy, svx) {
  const dx = st.bx - sx;
  const dy = st.by - sy;
  const d2 = dx * dx + dy * dy;
  const minDist = SLIME_R + BALL_R;
  if (d2 >= minDist * minDist || dy > SLIME_R / 2) return false;

  const d = Math.trunc(Math.sqrt(d2));
  if (d === 0) { st.bvy = -Math.abs(st.bvy) - toFixed(3); return true; }

  const nx = Math.trunc((dx * SCALE) / d);
  const ny = Math.trunc((dy * SCALE) / d);

  const dot = Math.trunc((st.bvx * nx + st.bvy * ny) / SCALE);
  const factor = Math.trunc(((SCALE + SLIME_BOUNCE) * dot) / SCALE);
  st.bvx -= Math.trunc((factor * nx) / SCALE) - Math.trunc(svx / 4);
  st.bvy -= Math.trunc((factor * ny) / SCALE);

  const overlap = minDist - d;
  st.bx += Math.trunc((nx * overlap) / SCALE);
  st.by += Math.trunc((ny * overlap) / SCALE);

  const maxSpeed = toFixed(12.5);
  st.bvx = clamp(st.bvx, -maxSpeed, maxSpeed);
  st.bvy = clamp(st.bvy, -maxSpeed, maxSpeed);
  return true;
}

function ballGoalPostCollision(st, postX, postY) {
  const dx = st.bx - postX;
  const dy = st.by - postY;
  const d2 = dx * dx + dy * dy;
  if (d2 >= BALL_R * BALL_R) return false;

  const d = Math.trunc(Math.sqrt(d2));
  if (d === 0) { st.bvy = -toFixed(3); return true; }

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

function scoreGoal(ctx, st, scorer, fresh) {
  if (fresh) {
    const gx = scorer === 0 ? VIRTUAL_W - 12 : 12;
    ctx.fx?.confetti(gx, toFloat(GOAL_TOP) + 30, 34);
    ctx.fx?.flash(scorer === 0 ? '#38bdf8' : '#fb7185', 0.25, 0.025);
    ctx.fx?.shake(7, 15);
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
    st.goalTimer = 84;
    st.serving = scorer === 0 ? 1 : 0;
    if (fresh) playGoal();
  }
}

function notifyEnd(ctx, st) {
  if (ctx._endNotified || !ctx.onGameEnd) return;
  ctx._endNotified = true;
  const localWon = st.winner === ctx.localPlayerId;
  const oppLabel = ctx.mode === 'ai' ? `AI (${ctx.aiDifficulty})` : (ctx.mode === 'local2p' ? 'Player 2' : 'Opponent');
  ctx.onGameEnd({
    gameName: 'Slime Soccer',
    winner: st.winner === 0 ? 'Player 1' : oppLabel,
    outcome: ctx.mode === 'local2p' ? 'complete' : (localWon ? 'win' : 'loss'),
    score: Math.max(st.score1, st.score2) * 150,
    scoreText: `${st.score1}-${st.score2}`,
    summary: st.winner === 0 ? `Player 1 wins ${st.score1}–${st.score2}!` : `${oppLabel} wins ${st.score2}–${st.score1}!`,
  });
}

function resetForServe(st) {
  st.phase = 'serve';
  st.s1x = toFixed(160); st.s1y = FLOOR_Y; st.s1vx = 0; st.s1vy = 0;
  st.s2x = toFixed(480); st.s2y = FLOOR_Y; st.s2vx = 0; st.s2vy = 0;
  st.bvx = 0; st.bvy = 0;
  st.goalTimer = 0;
  st.s1KickCd = 0;
  st.s2KickCd = 0;
}

/* ---------- Rendering ---------- */

function drawSoccerSlime(x, y, vy, r, color, shine, eyeSide, ballX, ballY, kickCd) {
  const c = getCtx();
  const stretch = clamp(Math.round((-vy / 880) * 100) / 100, -0.14, 0.16);
  const rx = r * (1 - stretch * 0.6);
  const ry = r * (1 + stretch);

  if (c) {
    c.save();
    const groundDist = Math.max(0, toFloat(FLOOR_Y) - y);
    c.fillStyle = `rgba(0,0,0,${Math.max(0.1, 0.35 - groundDist * 0.002).toFixed(2)})`;
    c.beginPath();
    c.ellipse(x, toFloat(FLOOR_Y) + 3, rx * 0.9, 5, 0, 0, Math.PI * 2);
    c.fill();

    c.translate(x, y);
    c.scale(rx / r, ry / r);
    drawHalfCircle(0, 0, r, color);
    c.fillStyle = shine;
    c.beginPath();
    c.ellipse(-r * 0.25 * eyeSide, -r * 0.54, r * 0.26, r * 0.11, -0.35 * eyeSide, 0, Math.PI * 2);
    c.fill();
    c.restore();
  } else {
    drawHalfCircle(x, y, r, color);
  }

  const ex = x + r * 0.32 * eyeSide;
  const ey = y - r * 0.35;
  drawCircle(ex, ey, 4.6, '#fff');
  const ang = Math.atan2(ballY - ey, ballX - ex);
  drawCircle(ex + Math.cos(ang) * 1.8, ey + Math.sin(ang) * 1.8, 2.0, '#0f172a');

  if (kickCd === 0) {
    drawCircle(x + r * 0.65 * eyeSide, y - 5, 2.5, 'rgba(255,255,255,0.6)');
  }
}

function drawGoalNet(x, topY, w, h, leftSide) {
  drawRect(x, topY, w, h, 'rgba(255,255,255,0.16)');
  for (let py = topY + 8; py < topY + h; py += 10) {
    drawLine(x, py, x + w, py, 'rgba(255,255,255,0.32)', 1);
  }
  const postX = leftSide ? x + w : x;
  drawRect(postX - 2, topY, 4, h, '#f8fafc');
  drawCircle(postX, topY, 4, '#f8fafc');
}

function renderGame(ctx, prev, curr, alpha) {
  const st = curr || ctx.state;
  const sr = toFloat(SLIME_R);
  const shook = ctx.fx ? ctx.fx.applyShake() : false;

  drawGradientRect(0, 0, VIRTUAL_W, toFloat(FLOOR_Y), '#0f172a', '#1e3a5f');
  drawCircle(95, 30, 8, '#fef08a');
  drawCircle(545, 30, 8, '#fef08a');
  const c = getCtx();
  if (c) {
    c.save();
    c.fillStyle = 'rgba(254,240,138,0.06)';
    c.beginPath(); c.moveTo(95, 30); c.lineTo(10, toFloat(FLOOR_Y)); c.lineTo(240, toFloat(FLOOR_Y)); c.closePath(); c.fill();
    c.beginPath(); c.moveTo(545, 30); c.lineTo(400, toFloat(FLOOR_Y)); c.lineTo(630, toFloat(FLOOR_Y)); c.closePath(); c.fill();
    c.restore();
  }

  drawRect(0, toFloat(FLOOR_Y) - 20, VIRTUAL_W, 20, '#0b1324');

  const fy = toFloat(FLOOR_Y);
  drawRect(0, fy, VIRTUAL_W, VIRTUAL_H - fy, '#15803d');
  for (let i = 0; i < 10; i++) {
    if (i % 2 === 0) drawRect(i * 64, fy, 64, VIRTUAL_H - fy, '#166534');
  }
  drawLine(0, fy, VIRTUAL_W, fy, 'rgba(255,255,255,0.65)', 2);
  drawLine(VIRTUAL_W / 2, fy - 48, VIRTUAL_W / 2, fy, 'rgba(255,255,255,0.22)', 1.5);
  drawArc(VIRTUAL_W / 2, fy, 36, Math.PI, 0, 'rgba(255,255,255,0.2)', 1.5);

  drawGoalNet(toFloat(GOAL1_X), toFloat(GOAL_TOP), toFloat(GOAL_W), toFloat(GOAL_H), true);
  drawGoalNet(toFloat(GOAL2_X), toFloat(GOAL_TOP), toFloat(GOAL_W), toFloat(GOAL_H), false);

  function prevFloat(byteOffset) {
    if (!prev || alpha == null || prev.byteLength < 48) return null;
    const v = new DataView(prev.buffer, prev.byteOffset, prev.byteLength);
    return toFloat(v.getInt32(byteOffset, true));
  }

  const isP1Local = ctx.localPlayerId === 0;
  const hasNet = Boolean(ctx.net);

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

  drawSoccerSlime(s1x, s1y, st.s1vy, sr, '#0284c7', 'rgba(186,230,253,0.45)', 1, bx, by, st.s1KickCd);
  drawSoccerSlime(s2x, s2y, st.s2vy, sr, '#e11d48', 'rgba(254,205,211,0.45)', -1, bx, by, st.s2KickCd);

  const br = toFloat(BALL_R);
  drawCircle(bx, by, br, '#f8fafc');
  strokeCircle(bx, by, br, '#1e293b', 1.2);
  const rot = (st.ballRot || 0) / 100;
  drawCircle(bx + Math.cos(rot) * 4, by + Math.sin(rot) * 4, 2.8, '#1e293b');
  drawCircle(bx + Math.cos(rot + 2.1) * 4.5, by + Math.sin(rot + 2.1) * 4.5, 2.1, '#1e293b');
  drawCircle(bx + Math.cos(rot + 4.2) * 4.5, by + Math.sin(rot + 4.2) * 4.5, 2.1, '#1e293b');

  if (ctx.fx) ctx.fx.render();

  drawRoundRect(VIRTUAL_W / 2 - 74, 10, 148, 34, 10, 'rgba(15,23,42,0.78)');
  drawShadowText(String(st.score1), VIRTUAL_W / 2 - 32, 33, { size: 22, align: 'center', color: '#38bdf8', bold: true });
  drawText('-', VIRTUAL_W / 2, 31, { size: 18, align: 'center', color: '#94a3b8', bold: true });
  drawShadowText(String(st.score2), VIRTUAL_W / 2 + 32, 33, { size: 22, align: 'center', color: '#fb7185', bold: true });

  if (st.phase === 'serve') {
    const s = st.serving === ctx.localPlayerId
      ? 'Press UP or SPACE to kick off'
      : (ctx.mode === 'ai' ? 'AI kicking off…' : 'Opponent kicking off…');
    drawShadowText(s, VIRTUAL_W / 2, 62, { size: 11, align: 'center', color: '#e2e8f0' });
  } else if (st.phase === 'goal') {
    drawShadowText('GOAL!', VIRTUAL_W / 2, VIRTUAL_H / 2 - 14, {
      size: 36, align: 'center', color: '#fde047', bold: true, baseline: 'middle',
    });
  }

  drawText('← → Move   ↑ Jump   Space/Z Power Kick', VIRTUAL_W / 2, VIRTUAL_H - 9, {
    size: 9, align: 'center', color: 'rgba(255,255,255,0.72)',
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
  v.setInt16(o, st.goalTimer, true); o += 2;
  v.setInt8(o++, st.winner);
  v.setUint8(o++, st.s1KickCd);
  v.setUint8(o++, st.s2KickCd);
  v.setInt16(o, st.ballRot, true); o += 2;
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
    st.goalTimer = v.getInt16(o, true); o += 2;
    st.winner = v.getInt8(o++);
    st.s1KickCd = v.getUint8(o++);
    st.s2KickCd = v.getUint8(o++);
    st.ballRot = v.getInt16(o, true); o += 2;
  }
}

/* ---------- Registration ---------- */

registerGame({
  key: 'slime-soccer',
  name: 'Slime Soccer',
  description: 'Stadium 1v1 soccer with power kicks & smart AI — first to 5!',
  icon: '⚽',
  category: 'sports',
  accent: '#22c55e',
  maxPlayers: 2,
  tickRate: 60,
  netModel: 'rollback',
  modes: ['ai', 'local2p', 'online'],
  inputSchema: ['left', 'right', 'up', 'action1'],
  touchMode: 'platformer',
  controls: 'Move: ← → / A D  |  Jump: ↑ / W  |  Power Kick: Space / Z',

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

export default 'slime-soccer';
