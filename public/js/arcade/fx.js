/* ============================================================
   arcade/fx.js — Visual particle, shockwave, text & shake FX
   Purely cosmetic; never mutates deterministic simulation state.
   ============================================================ */

import { VIRTUAL_W, VIRTUAL_H, getCtx } from './renderer.js';

const CONFETTI_COLORS = ['#38bdf8', '#f472b6', '#facc15', '#4ade80', '#a78bfa', '#fb7185'];

/**
 * Create a self-contained visual effects manager for one game session.
 * @returns {Object}
 */
export function createFX() {
  const particles = [];
  const rings = [];
  const texts = [];
  const trails = [];
  let shakeMag = 0;
  let shakeTime = 0;
  let shakeDuration = 1;
  let flashColor = '#ffffff';
  let flashAlpha = 0;
  let flashDecay = 0.05;

  function burst(x, y, color = '#fff', count = 12, opts = {}) {
    const speed = opts.speed ?? 3.5;
    const gravity = opts.gravity ?? 0.08;
    const size = opts.size ?? 3;
    const life = opts.life ?? 26;
    const spread = opts.spread ?? Math.PI * 2;
    const baseAngle = opts.angle ?? 0;

    for (let i = 0; i < count; i++) {
      const a = baseAngle - spread / 2 + Math.random() * spread;
      const sp = speed * (0.35 + Math.random() * 0.85);
      particles.push({
        x,
        y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp,
        gravity,
        size: size * (0.6 + Math.random() * 0.7),
        color,
        life,
        maxLife: life,
        square: Boolean(opts.square),
        rot: Math.random() * Math.PI * 2,
        vrot: (Math.random() - 0.5) * 0.25,
      });
    }
  }

  function ring(x, y, color = '#38bdf8', maxR = 36, life = 20, lineWidth = 2.5) {
    rings.push({
      x,
      y,
      color,
      r: 4,
      maxR,
      life,
      maxLife: life,
      lineWidth,
    });
  }

  function text(x, y, label, color = '#fff', opts = {}) {
    texts.push({
      x,
      y,
      vy: opts.vy ?? -0.75,
      label: String(label),
      color,
      size: opts.size ?? 13,
      life: opts.life ?? 42,
      maxLife: opts.life ?? 42,
    });
  }

  function trail(x, y, r, color = '#fff', life = 10) {
    trails.push({ x, y, r, color, life, maxLife: life });
  }

  function confetti(x = VIRTUAL_W / 2, y = VIRTUAL_H / 3, count = 44) {
    for (let i = 0; i < count; i++) {
      const a = -Math.PI + Math.random() * Math.PI * 2;
      const sp = 1.5 + Math.random() * 4.5;
      particles.push({
        x: x + (Math.random() - 0.5) * 80,
        y: y + (Math.random() - 0.5) * 30,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp - 1.5,
        gravity: 0.11,
        size: 3 + Math.random() * 3,
        color: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
        life: 55 + Math.floor(Math.random() * 30),
        maxLife: 85,
        square: true,
        rot: Math.random() * Math.PI * 2,
        vrot: (Math.random() - 0.5) * 0.3,
      });
    }
  }

  function shake(magnitude = 5, frames = 12) {
    if (magnitude >= shakeMag) {
      shakeMag = magnitude;
      shakeTime = frames;
      shakeDuration = Math.max(1, frames);
    }
  }

  function flash(color = '#ffffff', alpha = 0.25, decay = 0.03) {
    flashColor = color;
    flashAlpha = Math.max(flashAlpha, alpha);
    flashDecay = decay;
  }

  function update() {
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.x += p.vx;
      p.y += p.vy;
      p.vy += p.gravity;
      p.vx *= 0.985;
      p.rot += p.vrot;
      p.life--;
      if (p.life <= 0) particles.splice(i, 1);
    }
    for (let i = rings.length - 1; i >= 0; i--) {
      const rg = rings[i];
      rg.life--;
      const t = 1 - rg.life / rg.maxLife;
      rg.r = 4 + (rg.maxR - 4) * t;
      if (rg.life <= 0) rings.splice(i, 1);
    }
    for (let i = texts.length - 1; i >= 0; i--) {
      const tx = texts[i];
      tx.y += tx.vy;
      tx.life--;
      if (tx.life <= 0) texts.splice(i, 1);
    }
    for (let i = trails.length - 1; i >= 0; i--) {
      const tr = trails[i];
      tr.life--;
      if (tr.life <= 0) trails.splice(i, 1);
    }
    if (shakeTime > 0) {
      shakeTime--;
      if (shakeTime <= 0) shakeMag = 0;
    }
    if (flashAlpha > 0) {
      flashAlpha = Math.max(0, flashAlpha - flashDecay);
    }
  }

  function applyShake() {
    const c = getCtx();
    if (!c || shakeTime <= 0 || shakeMag <= 0) return false;
    const damp = shakeTime / shakeDuration;
    const ox = (Math.random() * 2 - 1) * shakeMag * damp;
    const oy = (Math.random() * 2 - 1) * shakeMag * damp;
    c.save();
    c.translate(ox, oy);
    return true;
  }

  function render() {
    const c = getCtx();
    if (!c) return;
    c.save();

    for (const tr of trails) {
      const a = Math.max(0, tr.life / tr.maxLife) * 0.35;
      c.globalAlpha = a;
      c.fillStyle = tr.color;
      c.beginPath();
      c.arc(tr.x, tr.y, Math.max(1, tr.r * (tr.life / tr.maxLife)), 0, Math.PI * 2);
      c.fill();
    }

    for (const rg of rings) {
      const a = Math.max(0, rg.life / rg.maxLife);
      c.globalAlpha = a;
      c.strokeStyle = rg.color;
      c.lineWidth = rg.lineWidth;
      c.beginPath();
      c.arc(rg.x, rg.y, rg.r, 0, Math.PI * 2);
      c.stroke();
    }

    for (const p of particles) {
      const a = Math.max(0, p.life / p.maxLife);
      c.globalAlpha = a;
      c.fillStyle = p.color;
      if (p.square) {
        c.save();
        c.translate(p.x, p.y);
        c.rotate(p.rot);
        c.fillRect(-p.size / 2, -p.size / 2, p.size, p.size * 0.7);
        c.restore();
      } else {
        c.beginPath();
        c.arc(p.x, p.y, p.size * (0.4 + 0.6 * a), 0, Math.PI * 2);
        c.fill();
      }
    }

    for (const tx of texts) {
      const a = Math.min(1, (tx.life / tx.maxLife) * 1.4);
      c.globalAlpha = a;
      c.font = `bold ${tx.size}px monospace`;
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillStyle = 'rgba(0,0,0,0.65)';
      c.fillText(tx.label, tx.x + 1, tx.y + 1);
      c.fillStyle = tx.color;
      c.fillText(tx.label, tx.x, tx.y);
    }

    if (flashAlpha > 0) {
      c.globalAlpha = flashAlpha;
      c.fillStyle = flashColor;
      c.fillRect(0, 0, VIRTUAL_W, VIRTUAL_H);
    }

    c.globalAlpha = 1;
    c.shadowBlur = 0;
    c.shadowColor = 'transparent';
    c.restore();
  }

  function clear() {
    particles.length = 0;
    rings.length = 0;
    texts.length = 0;
    trails.length = 0;
    shakeMag = 0;
    shakeTime = 0;
    flashAlpha = 0;
  }

  return {
    burst,
    ring,
    text,
    trail,
    confetti,
    shake,
    flash,
    update,
    applyShake,
    render,
    clear,
  };
}
