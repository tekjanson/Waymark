/* ============================================================
   arcade/games/star-blaster.js — Star Blaster (Space Shmup)
   8-way flight, weapon upgrades, 5 enemy archetypes + Boss waves,
   3-layer parallax starfield, combo multiplier, FX & SFX.
   ============================================================ */

import { registerGame, createRNG } from '../engine.js';
import {
  VIRTUAL_W, VIRTUAL_H, drawRect, drawCircle, drawGradientRect,
  drawText, drawPolygon, drawGlowCircle, drawRoundRect,
  drawShadowText, strokeCircle, getCtx,
} from '../renderer.js';
import { INPUT } from '../input.js';
import { clamp } from '../physics.js';
import { playLaser, playExplosion, playPowerup, playHit, playDash, playWin, playLose, playCombo } from '../sfx.js';

const WEAPON_NAMES = ['PULSE', 'TWIN', 'SPREAD', 'PLASMA'];
const POWERUP_TYPES = ['weapon', 'shield', 'overdrive'];

function createStars(rng) {
  const stars = [];
  for (let i = 0; i < 72; i++) {
    const layer = i % 3;
    stars.push({
      x: rng.next() * VIRTUAL_W,
      y: rng.next() * VIRTUAL_H,
      speed: 0.45 + layer * 0.75,
      size: 0.7 + layer * 0.55,
      alpha: 0.35 + layer * 0.25,
    });
  }
  return stars;
}

function createState() {
  const rng = createRNG(0x57A2B1A5);
  return {
    rng,
    px: 80,
    py: VIRTUAL_H / 2,
    lives: 3,
    shield: 1,
    weapon: 0,
    overdrive: 0,
    dashCd: 0,
    dashTime: 0,
    invuln: 60,
    fireCd: 0,
    score: 0,
    wave: 1,
    waveTimer: 110,
    waveSpawned: 0,
    waveTarget: 10,
    combo: 0,
    comboTimer: 0,
    bullets: [],
    eBullets: [],
    enemies: [],
    powerups: [],
    stars: createStars(rng),
    gameover: false,
  };
}

function spawnEnemy(st, isBoss) {
  const r = st.rng;
  if (isBoss) {
    st.enemies.push({
      kind: 'boss',
      x: VIRTUAL_W + 46,
      y: VIRTUAL_H / 2,
      vx: -1.1,
      vy: 1.2,
      hp: 26 + st.wave * 8,
      maxHp: 26 + st.wave * 8,
      r: 28,
      fireCd: 55,
      tick: 0,
    });
    return;
  }
  const roll = r.nextInt(0, 99);
  let kind = 'scout';
  if (st.wave >= 2 && roll > 50 && roll <= 78) kind = 'zigzag';
  else if (st.wave >= 2 && roll > 78 && roll <= 92) kind = 'bomber';
  else if (st.wave >= 3 && roll > 92) kind = 'cruiser';

  const y = 34 + r.next() * (VIRTUAL_H - 68);
  const spec = {
    scout: { vx: -2.5 - st.wave * 0.12, vy: 0, hp: 1, r: 11 },
    zigzag: { vx: -2.1 - st.wave * 0.1, vy: 1.9, hp: 2, r: 12 },
    bomber: { vx: -1.45, vy: 0, hp: 3, r: 15 },
    cruiser: { vx: -1.05, vy: 0.7, hp: 5 + Math.floor(st.wave / 2), r: 19 },
  }[kind];

  st.enemies.push({
    kind,
    x: VIRTUAL_W + 24,
    y,
    vx: spec.vx,
    vy: spec.vy,
    hp: spec.hp,
    maxHp: spec.hp,
    r: spec.r,
    fireCd: r.nextInt(40, 100),
    tick: r.nextInt(0, 60),
  });
}

function firePlayerWeapon(st, ctx) {
  const dmg = st.weapon === 3 ? 2 : 1;
  const speed = st.weapon === 3 ? 11 : 9.2;
  if (st.weapon === 0) {
    st.bullets.push({ x: st.px + 14, y: st.py, vx: speed, vy: 0, r: 3.5, dmg, color: '#38bdf8' });
  } else if (st.weapon === 1) {
    st.bullets.push({ x: st.px + 12, y: st.py - 7, vx: speed, vy: 0, r: 3.5, dmg, color: '#60a5fa' });
    st.bullets.push({ x: st.px + 12, y: st.py + 7, vx: speed, vy: 0, r: 3.5, dmg, color: '#60a5fa' });
  } else if (st.weapon === 2) {
    st.bullets.push({ x: st.px + 14, y: st.py, vx: speed, vy: 0, r: 3.5, dmg, color: '#a78bfa' });
    st.bullets.push({ x: st.px + 12, y: st.py - 4, vx: speed * 0.96, vy: -1.8, r: 3, dmg, color: '#c4b5fd' });
    st.bullets.push({ x: st.px + 12, y: st.py + 4, vx: speed * 0.96, vy: 1.8, r: 3, dmg, color: '#c4b5fd' });
  } else {
    st.bullets.push({ x: st.px + 14, y: st.py, vx: speed, vy: 0, r: 5.5, dmg: 2, color: '#f472b6', pierce: true });
    st.bullets.push({ x: st.px + 10, y: st.py - 8, vx: speed * 0.92, vy: -1.2, r: 3, dmg: 1, color: '#38bdf8' });
    st.bullets.push({ x: st.px + 10, y: st.py + 8, vx: speed * 0.92, vy: 1.2, r: 3, dmg: 1, color: '#38bdf8' });
  }
  st.fireCd = st.overdrive > 0 ? 5 : (st.weapon === 3 ? 11 : 9);
  playLaser();
}

function hurtPlayer(st, ctx) {
  if (st.invuln > 0) return;
  if (st.shield > 0) {
    st.shield--;
    st.invuln = 60;
    playHit();
    ctx.fx?.ring(st.px, st.py, '#38bdf8', 42, 18);
    ctx.fx?.shake(5, 10);
    return;
  }
  st.lives--;
  st.weapon = Math.max(0, st.weapon - 1);
  st.combo = 0;
  st.invuln = 90;
  playExplosion();
  ctx.fx?.burst(st.px, st.py, '#fb7185', 22, { speed: 4, gravity: 0 });
  ctx.fx?.shake(8, 16);
  ctx.fx?.flash('#ef4444', 0.25, 0.03);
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
    gameName: 'Star Blaster',
    winner: `Wave ${st.wave}`,
    outcome: st.score >= 1500 ? 'win' : 'complete',
    score: st.score,
    scoreText: `${st.score} pts`,
    summary: `Reached Wave ${st.wave} with ${st.score.toLocaleString()} pts!`,
  });
}

function simulate(ctx, frame, localInput) {
  const st = ctx.state;
  if (ctx.fx) ctx.fx.update();

  for (const s of st.stars) {
    s.x -= s.speed;
    if (s.x < 0) {
      s.x = VIRTUAL_W;
      s.y = st.rng.next() * VIRTUAL_H;
    }
  }

  if (st.gameover) {
    notifyEnd(ctx, st);
    return;
  }

  if (st.invuln > 0) st.invuln--;
  if (st.fireCd > 0) st.fireCd--;
  if (st.overdrive > 0) st.overdrive--;
  if (st.dashCd > 0) st.dashCd--;
  if (st.dashTime > 0) st.dashTime--;
  if (st.comboTimer > 0) {
    st.comboTimer--;
    if (st.comboTimer === 0) st.combo = 0;
  }

  // Movement
  let mx = 0, my = 0;
  if (localInput & INPUT.LEFT) mx -= 1;
  if (localInput & INPUT.RIGHT) mx += 1;
  if (localInput & INPUT.UP) my -= 1;
  if (localInput & INPUT.DOWN) my += 1;

  if ((localInput & INPUT.ACTION2) && st.dashCd === 0) {
    st.dashTime = 10;
    st.dashCd = 65;
    st.invuln = Math.max(st.invuln, 14);
    playDash();
    ctx.fx?.ring(st.px, st.py, '#22d3ee', 34, 15);
  }

  const sp = st.dashTime > 0 ? 7.4 : 4.0;
  if (mx !== 0 && my !== 0) {
    st.px += mx * sp * 0.707;
    st.py += my * sp * 0.707;
  } else {
    st.px += mx * sp;
    st.py += my * sp;
  }
  st.px = clamp(st.px, 18, VIRTUAL_W - 28);
  st.py = clamp(st.py, 20, VIRTUAL_H - 20);

  if (frame % 2 === 0) {
    ctx.fx?.trail(st.px - 12, st.py, 3.2, st.dashTime > 0 ? '#22d3ee' : '#f97316', 8);
  }

  // Fire (hold Space/Z or auto-fire if overdrive)
  if ((localInput & INPUT.ACTION1) && st.fireCd === 0) {
    firePlayerWeapon(st, ctx);
  }

  // Wave spawner
  if (st.waveTimer > 0) {
    st.waveTimer--;
  } else if (st.waveSpawned < st.waveTarget) {
    const interval = Math.max(20, 48 - st.wave * 3);
    if (frame % interval === 0) {
      const isBossWave = st.wave % 4 === 0 && st.waveSpawned === st.waveTarget - 1;
      spawnEnemy(st, isBossWave);
      st.waveSpawned++;
    }
  } else if (st.enemies.length === 0) {
    st.wave++;
    st.waveSpawned = 0;
    st.waveTarget = 9 + st.wave * 3;
    st.waveTimer = 95;
    playWin();
    ctx.fx?.text(VIRTUAL_W / 2, VIRTUAL_H / 2 - 20, `WAVE ${st.wave}`, '#fde047', { size: 22, life: 65 });
  }

  // Update bullets
  for (let i = st.bullets.length - 1; i >= 0; i--) {
    const b = st.bullets[i];
    b.x += b.vx;
    b.y += b.vy;
    if (b.x > VIRTUAL_W + 20 || b.y < -20 || b.y > VIRTUAL_H + 20) {
      st.bullets.splice(i, 1);
    }
  }

  // Update enemy bullets
  for (let i = st.eBullets.length - 1; i >= 0; i--) {
    const eb = st.eBullets[i];
    eb.x += eb.vx;
    eb.y += eb.vy;
    if (eb.x < -20 || eb.x > VIRTUAL_W + 20 || eb.y < -20 || eb.y > VIRTUAL_H + 20) {
      st.eBullets.splice(i, 1);
      continue;
    }
    const dx = eb.x - st.px, dy = eb.y - st.py;
    if (dx * dx + dy * dy < (eb.r + 10) * (eb.r + 10)) {
      st.eBullets.splice(i, 1);
      hurtPlayer(st, ctx);
    }
  }

  // Update enemies
  for (let i = st.enemies.length - 1; i >= 0; i--) {
    const e = st.enemies[i];
    e.tick++;
    if (e.kind === 'zigzag') {
      e.vy = Math.sin(e.tick * 0.1) * 2.5;
    } else if (e.kind === 'boss') {
      if (e.x > VIRTUAL_W - 95) e.x += e.vx;
      e.y += e.vy;
      if (e.y < 52 || e.y > VIRTUAL_H - 52) e.vy *= -1;
    }
    if (e.kind !== 'boss') {
      e.x += e.vx;
      e.y = clamp(e.y + e.vy, 24, VIRTUAL_H - 24);
    }

    e.fireCd--;
    if (e.fireCd <= 0 && e.x < VIRTUAL_W - 10) {
      const ang = Math.atan2(st.py - e.y, st.px - e.x);
      if (e.kind === 'boss') {
        for (let k = -2; k <= 2; k++) {
          const a = ang + k * 0.22;
          st.eBullets.push({ x: e.x - 16, y: e.y, vx: Math.cos(a) * 3.8, vy: Math.sin(a) * 3.8, r: 4.5 });
        }
        e.fireCd = 46;
      } else if (e.kind === 'cruiser' || e.kind === 'bomber') {
        st.eBullets.push({ x: e.x - 10, y: e.y, vx: Math.cos(ang) * 3.6, vy: Math.sin(ang) * 3.6, r: 4 });
        e.fireCd = e.kind === 'cruiser' ? 58 : 78;
      } else if (st.wave >= 2) {
        st.eBullets.push({ x: e.x - 8, y: e.y, vx: -4.2, vy: 0, r: 3.5 });
        e.fireCd = 95;
      } else {
        e.fireCd = 120;
      }
    }

    // Bullet collision
    let destroyed = false;
    for (let j = st.bullets.length - 1; j >= 0; j--) {
      const b = st.bullets[j];
      const dx = b.x - e.x, dy = b.y - e.y;
      if (dx * dx + dy * dy < (b.r + e.r) * (b.r + e.r)) {
        e.hp -= b.dmg;
        if (!b.pierce) st.bullets.splice(j, 1);
        ctx.fx?.burst(b.x, b.y, '#fde047', 4, { speed: 2, gravity: 0 });
        if (e.hp <= 0) {
          destroyed = true;
          break;
        }
        playHit();
      }
    }

    if (destroyed) {
      st.combo = Math.min(12, st.combo + 1);
      st.comboTimer = 110;
      const basePts = e.kind === 'boss' ? 800 : e.kind === 'cruiser' ? 180 : e.kind === 'bomber' ? 120 : 75;
      const pts = basePts * Math.max(1, Math.min(4, Math.ceil(st.combo / 2)));
      st.score += pts;
      playExplosion();
      if (st.combo >= 3) playCombo(st.combo);
      ctx.fx?.burst(e.x, e.y, e.kind === 'boss' ? '#facc15' : '#fb7185', e.kind === 'boss' ? 36 : 16, { speed: 4.2, gravity: 0 });
      ctx.fx?.ring(e.x, e.y, '#f97316', e.r * 2.2, 16);
      ctx.fx?.text(e.x, e.y - 10, `+${pts}`, '#fde047', { size: 12 });
      if (e.kind === 'boss') ctx.fx?.shake(9, 18);

      if (e.kind === 'boss' || st.rng.nextInt(0, 99) < 18) {
        const type = POWERUP_TYPES[st.rng.nextInt(0, POWERUP_TYPES.length - 1)];
        st.powerups.push({ x: e.x, y: e.y, vx: -1.4, type, r: 9 });
      }
      st.enemies.splice(i, 1);
      continue;
    }

    // Player ramming enemy
    const pdx = e.x - st.px, pdy = e.y - st.py;
    if (pdx * pdx + pdy * pdy < (e.r + 11) * (e.r + 11)) {
      if (e.kind !== 'boss') st.enemies.splice(i, 1);
      hurtPlayer(st, ctx);
      continue;
    }

    if (e.x < -40) st.enemies.splice(i, 1);
  }

  // Powerups
  for (let i = st.powerups.length - 1; i >= 0; i--) {
    const p = st.powerups[i];
    p.x += p.vx;
    const dx = p.x - st.px, dy = p.y - st.py;
    if (dx * dx + dy * dy < (p.r + 15) * (p.r + 15)) {
      playPowerup();
      if (p.type === 'weapon') {
        st.weapon = Math.min(3, st.weapon + 1);
        ctx.fx?.text(st.px, st.py - 18, WEAPON_NAMES[st.weapon], '#38bdf8', { size: 13 });
      } else if (p.type === 'shield') {
        st.shield = Math.min(3, st.shield + 1);
        ctx.fx?.text(st.px, st.py - 18, 'SHIELD +1', '#4ade80', { size: 13 });
      } else {
        st.overdrive = 360;
        ctx.fx?.text(st.px, st.py - 18, 'OVERDRIVE!', '#facc15', { size: 13 });
      }
      st.score += 100;
      ctx.fx?.ring(p.x, p.y, '#4ade80', 28, 14);
      st.powerups.splice(i, 1);
      continue;
    }
    if (p.x < -20) st.powerups.splice(i, 1);
  }
}

function renderGame(ctx) {
  const st = ctx.state;
  const shook = ctx.fx ? ctx.fx.applyShake() : false;

  drawGradientRect(0, 0, VIRTUAL_W, VIRTUAL_H, '#030712', '#0f172a');
  for (const s of st.stars) {
    drawCircle(s.x, s.y, s.size, `rgba(226,232,240,${s.alpha.toFixed(2)})`);
  }

  // Powerups
  for (const p of st.powerups) {
    const col = p.type === 'weapon' ? '#38bdf8' : p.type === 'shield' ? '#4ade80' : '#facc15';
    const label = p.type === 'weapon' ? 'W' : p.type === 'shield' ? 'S' : '⚡';
    drawGlowCircle(p.x, p.y, p.r, col, col, 10);
    drawText(label, p.x, p.y + 1, { size: 10, align: 'center', baseline: 'middle', color: '#0f172a', bold: true });
  }

  // Player ship
  if (st.invuln % 6 < 4) {
    const shipPts = [
      { x: st.px + 15, y: st.py },
      { x: st.px - 11, y: st.py - 10 },
      { x: st.px - 6, y: st.py },
      { x: st.px - 11, y: st.py + 10 },
    ];
    drawPolygon(shipPts, '#38bdf8', '#e0f2fe', 1.5);
    drawCircle(st.px + 2, st.py, 3, '#fde047');
  }
  if (st.shield > 0) {
    strokeCircle(st.px, st.py, 18, 'rgba(74,222,128,0.75)', 2);
  }

  // Bullets
  for (const b of st.bullets) {
    drawGlowCircle(b.x, b.y, b.r, b.color, b.color, 8);
  }
  for (const eb of st.eBullets) {
    drawGlowCircle(eb.x, eb.y, eb.r, '#fb7185', '#ef4444', 8);
  }

  // Enemies
  for (const e of st.enemies) {
    if (e.kind === 'boss') {
      const pts = [
        { x: e.x - 28, y: e.y },
        { x: e.x - 10, y: e.y - 26 },
        { x: e.x + 24, y: e.y - 18 },
        { x: e.x + 24, y: e.y + 18 },
        { x: e.x - 10, y: e.y + 26 },
      ];
      drawPolygon(pts, '#9f1239', '#fda4af', 2);
      drawGlowCircle(e.x - 6, e.y, 7, '#fde047', '#f97316', 10);
      // Boss HP bar
      drawRect(VIRTUAL_W / 2 - 110, 32, 220, 7, 'rgba(15,23,42,0.85)');
      drawRect(VIRTUAL_W / 2 - 110, 32, 220 * Math.max(0, e.hp / e.maxHp), 7, '#fb7185');
    } else if (e.kind === 'cruiser') {
      drawRoundRect(e.x - 17, e.y - 12, 34, 24, 6, '#7e22ce');
      drawCircle(e.x - 6, e.y, 5, '#e879f9');
    } else if (e.kind === 'bomber') {
      drawCircle(e.x, e.y, e.r, '#ea580c');
      strokeCircle(e.x, e.y, e.r, '#fed7aa', 1.5);
    } else if (e.kind === 'zigzag') {
      drawPolygon([
        { x: e.x - 13, y: e.y },
        { x: e.x + 10, y: e.y - 10 },
        { x: e.x + 10, y: e.y + 10 },
      ], '#db2777', '#fbcfe8', 1.2);
    } else {
      drawPolygon([
        { x: e.x - 12, y: e.y },
        { x: e.x + 9, y: e.y - 8 },
        { x: e.x + 5, y: e.y },
        { x: e.x + 9, y: e.y + 8 },
      ], '#ef4444', '#fecaca', 1);
    }
  }

  if (ctx.fx) ctx.fx.render();

  // HUD
  drawRoundRect(8, 6, VIRTUAL_W - 16, 24, 6, 'rgba(15,23,42,0.72)');
  drawShadowText(`SCORE ${st.score.toLocaleString()}`, 18, 22, { size: 12, color: '#f8fafc', bold: true });
  drawText(`WAVE ${st.wave}`, 180, 22, { size: 11, color: '#fde047', bold: true });
  drawText(`WPN: ${WEAPON_NAMES[st.weapon]}`, 275, 22, { size: 11, color: '#38bdf8' });
  if (st.combo >= 2) {
    drawText(`x${Math.min(4, Math.ceil(st.combo / 2))} COMBO`, 415, 22, { size: 11, color: '#f472b6', bold: true });
  }
  drawText(`♥ ${st.lives}  🛡 ${st.shield}`, VIRTUAL_W - 18, 22, { size: 12, align: 'right', color: '#4ade80', bold: true });

  if (ctx.userPaused) {
    drawRect(0, 0, VIRTUAL_W, VIRTUAL_H, 'rgba(2,6,23,0.6)');
    drawShadowText('PAUSED', VIRTUAL_W / 2, VIRTUAL_H / 2, { size: 28, align: 'center', baseline: 'middle', color: '#f8fafc', bold: true });
  }

  if (shook) getCtx()?.restore();
}

registerGame({
  key: 'star-blaster',
  name: 'Star Blaster',
  description: 'Arcade space shooter with weapon upgrades, combos & boss waves',
  icon: '🛸',
  category: 'action',
  accent: '#38bdf8',
  maxPlayers: 1,
  tickRate: 60,
  netModel: 'solo',
  modes: ['solo'],
  inputSchema: ['left', 'right', 'up', 'down', 'action1', 'action2'],
  touchMode: '4way',
  controls: 'Fly: Arrows / WASD  |  Fire: Space / Z  |  Phase Dash: X / Shift',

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
    const buf = new ArrayBuffer(16);
    const v = new DataView(buf);
    v.setInt32(0, Math.round(st.px * 100), true);
    v.setInt32(4, Math.round(st.py * 100), true);
    v.setInt32(8, st.score, true);
    v.setUint16(12, st.wave, true);
    v.setUint8(14, st.lives);
    v.setUint8(15, st.gameover ? 1 : 0);
    return new Uint8Array(buf);
  },
  deserialize(ctx, data) {
    const st = ctx.state;
    const v = new DataView(data.buffer, data.byteOffset, data.byteLength);
    st.px = v.getInt32(0, true) / 100;
    st.py = v.getInt32(4, true) / 100;
    st.score = v.getInt32(8, true);
    st.wave = v.getUint16(12, true);
    st.lives = v.getUint8(14);
    st.gameover = v.getUint8(15) === 1;
  },
  cleanup(ctx) {
    ctx.state = null;
  },
});

export default 'star-blaster';
