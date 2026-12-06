/* ============================================================
   arcade/games/asteroid-drift.js — Asteroid Drift
   Neon vector Asteroids with inertial thrust, splitting rocks,
   UFO saucers, rapid/triple/shield power-ups, FX & SFX.
   ============================================================ */

import { registerGame, createRNG } from '../engine.js';
import {
  VIRTUAL_W, VIRTUAL_H, drawRect, drawCircle, drawGradientRect,
  drawText, drawPolygon, drawGlowCircle, drawShadowText, strokeCircle, getCtx,
} from '../renderer.js';
import { INPUT } from '../input.js';
import { playLaser, playExplosion, playPowerup, playHit, playDash, playWin, playLose } from '../sfx.js';

function makeRock(rng, x, y, size) {
  const r = size === 3 ? 28 : size === 2 ? 16 : 9;
  const speed = size === 3 ? 1.15 : size === 2 ? 1.85 : 2.6;
  const ang = rng.next() * Math.PI * 2;
  const verts = [];
  const n = 9;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const rad = r * (0.72 + rng.next() * 0.42);
    verts.push({ a, rad });
  }
  return {
    x,
    y,
    vx: Math.cos(ang) * speed,
    vy: Math.sin(ang) * speed,
    rot: 0,
    vrot: (rng.next() - 0.5) * 0.05,
    r,
    size,
    verts,
  };
}

function spawnWaveRocks(st, count) {
  for (let i = 0; i < count; i++) {
    let x = st.rng.next() * VIRTUAL_W;
    let y = st.rng.next() * VIRTUAL_H;
    if (Math.hypot(x - st.px, y - st.py) < 110) {
      x = (x + VIRTUAL_W / 2) % VIRTUAL_W;
    }
    st.rocks.push(makeRock(st.rng, x, y, 3));
  }
}

function createState() {
  const rng = createRNG(0xA573401D);
  const st = {
    rng,
    px: VIRTUAL_W / 2,
    py: VIRTUAL_H / 2,
    pvx: 0,
    pvy: 0,
    ang: -Math.PI / 2,
    lives: 3,
    shield: 60,
    rapidTimer: 0,
    tripleTimer: 0,
    fireCd: 0,
    dashCd: 0,
    score: 0,
    wave: 1,
    waveTimer: 60,
    ufoCd: 520,
    rocks: [],
    bullets: [],
    ufoBullets: [],
    ufos: [],
    powerups: [],
    stars: Array.from({ length: 48 }, () => ({
      x: rng.next() * VIRTUAL_W,
      y: rng.next() * VIRTUAL_H,
      s: 0.7 + rng.next() * 1.1,
    })),
    gameover: false,
  };
  spawnWaveRocks(st, 4);
  return st;
}

function wrap(obj) {
  if (obj.x < -20) obj.x += VIRTUAL_W + 40;
  if (obj.x > VIRTUAL_W + 20) obj.x -= VIRTUAL_W + 40;
  if (obj.y < -20) obj.y += VIRTUAL_H + 40;
  if (obj.y > VIRTUAL_H + 20) obj.y -= VIRTUAL_H + 40;
}

function hurtShip(st, ctx) {
  if (st.shield > 0) return;
  st.lives--;
  st.px = VIRTUAL_W / 2;
  st.py = VIRTUAL_H / 2;
  st.pvx = 0;
  st.pvy = 0;
  st.shield = 130;
  playExplosion();
  ctx.fx?.burst(st.px, st.py, '#fb7185', 24, { speed: 4.2, gravity: 0 });
  ctx.fx?.shake(7, 14);
  if (st.lives <= 0) {
    st.gameover = true;
    playLose();
    notifyEnd(ctx, st);
  }
}

function notifyEnd(ctx, st) {
  if (ctx._endNotified || !ctx.onGameEnd) return;
  ctx._endNotified = true;
  ctx.onGameEnd({
    gameName: 'Asteroid Drift',
    winner: `Wave ${st.wave}`,
    outcome: st.score >= 1200 ? 'win' : 'complete',
    score: st.score,
    scoreText: `${st.score} pts`,
    summary: `Survived to Wave ${st.wave} — ${st.score.toLocaleString()} pts!`,
  });
}

function simulate(ctx, frame, localInput) {
  const st = ctx.state;
  if (ctx.fx) ctx.fx.update();
  if (st.gameover) {
    notifyEnd(ctx, st);
    return;
  }

  if (st.shield > 0) st.shield--;
  if (st.rapidTimer > 0) st.rapidTimer--;
  if (st.tripleTimer > 0) st.tripleTimer--;
  if (st.fireCd > 0) st.fireCd--;
  if (st.dashCd > 0) st.dashCd--;

  if (localInput & INPUT.LEFT) st.ang -= 0.085;
  if (localInput & INPUT.RIGHT) st.ang += 0.085;

  if (localInput & INPUT.UP) {
    st.pvx += Math.cos(st.ang) * 0.19;
    st.pvy += Math.sin(st.ang) * 0.19;
    if (frame % 2 === 0) {
      ctx.fx?.burst(st.px - Math.cos(st.ang) * 11, st.py - Math.sin(st.ang) * 11, '#fb923c', 2, {
        speed: 1.6,
        gravity: 0,
        life: 12,
      });
    }
  }

  if ((localInput & (INPUT.DOWN | INPUT.ACTION2)) && st.dashCd === 0) {
    st.pvx += Math.cos(st.ang) * 4.8;
    st.pvy += Math.sin(st.ang) * 4.8;
    st.shield = Math.max(st.shield, 22);
    st.dashCd = 75;
    playDash();
    ctx.fx?.ring(st.px, st.py, '#22d3ee', 32, 14);
  }

  st.pvx *= 0.988;
  st.pvy *= 0.988;
  const spd = Math.hypot(st.pvx, st.pvy);
  if (spd > 6.5) {
    st.pvx = (st.pvx / spd) * 6.5;
    st.pvy = (st.pvy / spd) * 6.5;
  }

  st.px += st.pvx;
  st.py += st.pvy;
  wrap({ get x() { return st.px; }, set x(v) { st.px = v; }, get y() { return st.py; }, set y(v) { st.py = v; } });

  // Shooting
  if ((localInput & INPUT.ACTION1) && st.fireCd === 0) {
    const angles = st.tripleTimer > 0 ? [st.ang - 0.18, st.ang, st.ang + 0.18] : [st.ang];
    for (const a of angles) {
      st.bullets.push({
        x: st.px + Math.cos(a) * 14,
        y: st.py + Math.sin(a) * 14,
        vx: Math.cos(a) * 8.4 + st.pvx * 0.35,
        vy: Math.sin(a) * 8.4 + st.pvy * 0.35,
        life: 52,
      });
    }
    st.fireCd = st.rapidTimer > 0 ? 6 : 12;
    playLaser();
  }

  // UFO spawn
  st.ufoCd--;
  if (st.ufoCd <= 0 && st.ufos.length === 0) {
    const fromLeft = st.rng.nextInt(0, 1) === 0;
    st.ufos.push({
      x: fromLeft ? -16 : VIRTUAL_W + 16,
      y: 50 + st.rng.next() * (VIRTUAL_H - 100),
      vx: fromLeft ? 2.1 : -2.1,
      vy: 0,
      fireCd: 55,
      r: 13,
    });
    st.ufoCd = 650;
  }

  // Bullets
  for (let i = st.bullets.length - 1; i >= 0; i--) {
    const b = st.bullets[i];
    b.x += b.vx;
    b.y += b.vy;
    wrap(b);
    b.life--;
    if (b.life <= 0) st.bullets.splice(i, 1);
  }

  // UFOs & UFO bullets
  for (let i = st.ufos.length - 1; i >= 0; i--) {
    const u = st.ufos[i];
    u.x += u.vx;
    u.fireCd--;
    if (u.fireCd <= 0) {
      const a = Math.atan2(st.py - u.y, st.px - u.x);
      st.ufoBullets.push({ x: u.x, y: u.y, vx: Math.cos(a) * 4.1, vy: Math.sin(a) * 4.1, life: 90 });
      u.fireCd = 70;
    }
    let dead = false;
    for (let j = st.bullets.length - 1; j >= 0; j--) {
      const b = st.bullets[j];
      if (Math.hypot(b.x - u.x, b.y - u.y) < u.r + 4) {
        st.bullets.splice(j, 1);
        dead = true;
        break;
      }
    }
    if (dead) {
      st.score += 250;
      playExplosion();
      ctx.fx?.burst(u.x, u.y, '#e879f9', 20, { speed: 3.8, gravity: 0 });
      ctx.fx?.text(u.x, u.y - 10, '+250 UFO!', '#e879f9', { size: 12 });
      st.ufos.splice(i, 1);
      continue;
    }
    if (u.x < -30 || u.x > VIRTUAL_W + 30) st.ufos.splice(i, 1);
  }

  for (let i = st.ufoBullets.length - 1; i >= 0; i--) {
    const ub = st.ufoBullets[i];
    ub.x += ub.vx;
    ub.y += ub.vy;
    ub.life--;
    if (Math.hypot(ub.x - st.px, ub.y - st.py) < 12) {
      st.ufoBullets.splice(i, 1);
      hurtShip(st, ctx);
      continue;
    }
    if (ub.life <= 0) st.ufoBullets.splice(i, 1);
  }

  // Rocks
  for (let i = st.rocks.length - 1; i >= 0; i--) {
    const rk = st.rocks[i];
    rk.x += rk.vx;
    rk.y += rk.vy;
    rk.rot += rk.vrot;
    wrap(rk);

    let hit = false;
    for (let j = st.bullets.length - 1; j >= 0; j--) {
      const b = st.bullets[j];
      if (Math.hypot(b.x - rk.x, b.y - rk.y) < rk.r + 3) {
        st.bullets.splice(j, 1);
        hit = true;
        break;
      }
    }

    if (hit) {
      const pts = rk.size === 3 ? 50 : rk.size === 2 ? 80 : 120;
      st.score += pts;
      playHit();
      ctx.fx?.burst(rk.x, rk.y, '#38bdf8', 12, { speed: 3.2, gravity: 0 });
      if (rk.size > 1) {
        st.rocks.push(makeRock(st.rng, rk.x, rk.y, rk.size - 1));
        st.rocks.push(makeRock(st.rng, rk.x, rk.y, rk.size - 1));
      } else if (st.rng.nextInt(0, 99) < 16) {
        const types = ['rapid', 'triple', 'shield'];
        st.powerups.push({ x: rk.x, y: rk.y, type: types[st.rng.nextInt(0, 2)], life: 420 });
      }
      st.rocks.splice(i, 1);
      continue;
    }

    if (Math.hypot(rk.x - st.px, rk.y - st.py) < rk.r + 10) {
      hurtShip(st, ctx);
    }
  }

  // Powerups
  for (let i = st.powerups.length - 1; i >= 0; i--) {
    const pu = st.powerups[i];
    pu.life--;
    if (Math.hypot(pu.x - st.px, pu.y - st.py) < 18) {
      playPowerup();
      if (pu.type === 'rapid') { st.rapidTimer = 420; ctx.fx?.text(st.px, st.py - 16, 'RAPID FIRE!', '#38bdf8', { size: 12 }); }
      else if (pu.type === 'triple') { st.tripleTimer = 420; ctx.fx?.text(st.px, st.py - 16, 'TRIPLE SHOT!', '#facc15', { size: 12 }); }
      else { st.shield = 240; ctx.fx?.text(st.px, st.py - 16, 'SHIELD!', '#4ade80', { size: 12 }); }
      st.powerups.splice(i, 1);
      continue;
    }
    if (pu.life <= 0) st.powerups.splice(i, 1);
  }

  if (st.rocks.length === 0) {
    st.wave++;
    st.score += 300;
    st.shield = Math.max(st.shield, 90);
    spawnWaveRocks(st, 3 + st.wave);
    playWin();
    ctx.fx?.text(VIRTUAL_W / 2, VIRTUAL_H / 2, `WAVE ${st.wave}`, '#fde047', { size: 22, life: 60 });
  }
}

function renderGame(ctx) {
  const st = ctx.state;
  const shook = ctx.fx ? ctx.fx.applyShake() : false;

  drawGradientRect(0, 0, VIRTUAL_W, VIRTUAL_H, '#020617', '#0b1120');
  for (const s of st.stars) drawCircle(s.x, s.y, s.s, 'rgba(226,232,240,0.45)');

  // Rocks
  for (const rk of st.rocks) {
    const pts = rk.verts.map(v => ({
      x: rk.x + Math.cos(v.a + rk.rot) * v.rad,
      y: rk.y + Math.sin(v.a + rk.rot) * v.rad,
    }));
    drawPolygon(pts, 'rgba(30,41,59,0.75)', '#38bdf8', 1.8);
  }

  // UFOs
  for (const u of st.ufos) {
    drawPolygon([
      { x: u.x - 14, y: u.y },
      { x: u.x - 6, y: u.y - 7 },
      { x: u.x + 6, y: u.y - 7 },
      { x: u.x + 14, y: u.y },
      { x: u.x + 7, y: u.y + 6 },
      { x: u.x - 7, y: u.y + 6 },
    ], '#701a75', '#e879f9', 1.5);
  }

  // Powerups
  for (const pu of st.powerups) {
    const col = pu.type === 'rapid' ? '#38bdf8' : pu.type === 'triple' ? '#facc15' : '#4ade80';
    drawGlowCircle(pu.x, pu.y, 8, col, col, 10);
    drawText(pu.type[0].toUpperCase(), pu.x, pu.y + 1, { size: 9, align: 'center', baseline: 'middle', color: '#0f172a', bold: true });
  }

  // Bullets
  for (const b of st.bullets) drawGlowCircle(b.x, b.y, 2.8, '#fef08a', '#facc15', 8);
  for (const ub of st.ufoBullets) drawGlowCircle(ub.x, ub.y, 3.2, '#f472b6', '#ef4444', 8);

  // Ship
  const cos = Math.cos(st.ang), sin = Math.sin(st.ang);
  const shipPts = [
    { x: st.px + cos * 14, y: st.py + sin * 14 },
    { x: st.px + Math.cos(st.ang + 2.4) * 11, y: st.py + Math.sin(st.ang + 2.4) * 11 },
    { x: st.px - cos * 5, y: st.py - sin * 5 },
    { x: st.px + Math.cos(st.ang - 2.4) * 11, y: st.py + Math.sin(st.ang - 2.4) * 11 },
  ];
  drawPolygon(shipPts, '#0284c7', '#e0f2fe', 1.8);
  if (st.shield > 0) {
    strokeCircle(st.px, st.py, 17, 'rgba(74,222,128,0.75)', 2);
  }

  if (ctx.fx) ctx.fx.render();

  drawRect(0, 0, VIRTUAL_W, 26, 'rgba(15,23,42,0.8)');
  drawShadowText(`SCORE ${st.score.toLocaleString()}`, 14, 18, { size: 12, color: '#f8fafc', bold: true });
  drawText(`WAVE ${st.wave}`, VIRTUAL_W / 2, 18, { size: 11, align: 'center', color: '#fde047', bold: true });
  drawText(`♥ ${st.lives}`, VIRTUAL_W - 14, 18, { size: 12, align: 'right', color: '#4ade80', bold: true });

  if (ctx.userPaused) {
    drawRect(0, 0, VIRTUAL_W, VIRTUAL_H, 'rgba(2,6,23,0.6)');
    drawShadowText('PAUSED', VIRTUAL_W / 2, VIRTUAL_H / 2, { size: 28, align: 'center', baseline: 'middle', color: '#f8fafc', bold: true });
  }

  if (shook) getCtx()?.restore();
}

registerGame({
  key: 'asteroid-drift',
  name: 'Asteroid Drift',
  description: 'Vector space survival with drift physics, UFOs & weapon power-ups',
  icon: '🚀',
  category: 'action',
  accent: '#22d3ee',
  maxPlayers: 1,
  tickRate: 60,
  netModel: 'solo',
  modes: ['solo'],
  inputSchema: ['left', 'right', 'up', 'down', 'action1', 'action2'],
  touchMode: '4way',
  controls: 'Rotate: ← →  |  Thrust: ↑  |  Shoot: Space / Z  |  Boost: ↓ / X',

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
    v.setUint16(4, st.wave, true);
    v.setUint8(6, st.lives);
    v.setUint8(7, st.gameover ? 1 : 0);
    return new Uint8Array(buf);
  },
  deserialize(ctx, data) {
    const st = ctx.state;
    const v = new DataView(data.buffer, data.byteOffset, data.byteLength);
    st.score = v.getInt32(0, true);
    st.wave = v.getUint16(4, true);
    st.lives = v.getUint8(6);
    st.gameover = v.getUint8(7) === 1;
  },
  cleanup(ctx) {
    ctx.state = null;
  },
});

export default 'asteroid-drift';
