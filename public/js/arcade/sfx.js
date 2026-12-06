/* ============================================================
   arcade/sfx.js — Zero-dependency Web Audio API synth SFX
   ============================================================ */

const MUTE_KEY = 'waymark_arcade_muted';

let _ctx = null;
let _muted = false;

try {
  _muted = localStorage.getItem(MUTE_KEY) === '1';
} catch {
  _muted = false;
}

/**
 * Check if arcade sound effects are muted.
 * @returns {boolean}
 */
export function isMuted() {
  return _muted;
}

/**
 * Set mute state and persist to localStorage.
 * @param {boolean} muted
 */
export function setMuted(muted) {
  _muted = Boolean(muted);
  try {
    localStorage.setItem(MUTE_KEY, _muted ? '1' : '0');
  } catch { /* ignore storage errors */ }
}

/**
 * Toggle mute state and return the new mute flag.
 * @returns {boolean}
 */
export function toggleMute() {
  setMuted(!_muted);
  return _muted;
}

function getAudioCtx() {
  if (_muted) return null;
  try {
    if (!_ctx) {
      const AC = typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext);
      if (!AC) return null;
      _ctx = new AC();
    }
    if (_ctx.state === 'suspended') {
      _ctx.resume().catch(() => {});
    }
    return _ctx;
  } catch {
    return null;
  }
}

function tone(freq, endFreq, dur = 0.08, type = 'sine', gainVal = 0.14, delay = 0) {
  const ctx = getAudioCtx();
  if (!ctx) return;
  try {
    const t = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, freq), t);
    if (endFreq != null && endFreq !== freq) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), t + dur);
    }
    gain.gain.setValueAtTime(gainVal, t);
    gain.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t);
    osc.stop(t + dur + 0.01);
  } catch { /* ignore headless audio errors */ }
}

function noiseBurst(dur = 0.14, gainVal = 0.15, filterFreq = 800, delay = 0) {
  const ctx = getAudioCtx();
  if (!ctx) return;
  try {
    const sampleRate = ctx.sampleRate || 44100;
    const len = Math.max(1, Math.floor(sampleRate * dur));
    const buf = ctx.createBuffer(1, len, sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = filterFreq;

    const gain = ctx.createGain();
    const t = ctx.currentTime + delay;
    gain.gain.setValueAtTime(gainVal, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + dur);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    src.start(t);
  } catch { /* ignore headless audio errors */ }
}

export function playClick() {
  tone(640, 480, 0.04, 'triangle', 0.08);
}

export function playSelect() {
  tone(520, 740, 0.06, 'sine', 0.1);
}

export function playBounce(pitch = 1) {
  tone(300 * pitch, 480 * pitch, 0.07, 'triangle', 0.14);
}

export function playJump() {
  tone(220, 520, 0.12, 'square', 0.08);
}

export function playKick() {
  tone(160, 60, 0.1, 'sawtooth', 0.16);
  noiseBurst(0.06, 0.12, 1200);
}

export function playScore() {
  tone(523.25, 523.25, 0.09, 'triangle', 0.14, 0);
  tone(659.25, 659.25, 0.09, 'triangle', 0.14, 0.08);
  tone(783.99, 1046.5, 0.18, 'triangle', 0.16, 0.16);
}

export function playPoint() {
  tone(440, 660, 0.1, 'triangle', 0.14, 0);
  tone(660, 880, 0.14, 'triangle', 0.14, 0.09);
}

export function playGoal() {
  tone(392, 392, 0.1, 'sawtooth', 0.12, 0);
  tone(523.25, 523.25, 0.1, 'sawtooth', 0.12, 0.09);
  tone(659.25, 783.99, 0.25, 'sawtooth', 0.14, 0.18);
}

export function playMove() {
  tone(280, 200, 0.05, 'triangle', 0.11);
}

export function playCapture() {
  tone(220, 110, 0.09, 'sawtooth', 0.13);
  noiseBurst(0.05, 0.1, 1400);
}

export function playCheck() {
  tone(740, 880, 0.09, 'square', 0.1, 0);
  tone(880, 620, 0.12, 'square', 0.1, 0.09);
}

export function playPromote() {
  tone(440, 554, 0.08, 'triangle', 0.12, 0);
  tone(554, 659, 0.08, 'triangle', 0.12, 0.07);
  tone(659, 880, 0.15, 'triangle', 0.14, 0.14);
}

export function playLaser() {
  tone(880, 220, 0.09, 'sawtooth', 0.08);
}

export function playExplosion() {
  tone(120, 32, 0.25, 'sawtooth', 0.16);
  noiseBurst(0.24, 0.2, 700);
}

export function playPowerup() {
  tone(440, 660, 0.07, 'sine', 0.12, 0);
  tone(660, 880, 0.07, 'sine', 0.12, 0.06);
  tone(880, 1174, 0.12, 'sine', 0.13, 0.12);
}

export function playHit() {
  tone(190, 75, 0.11, 'square', 0.14);
  noiseBurst(0.08, 0.12, 900);
}

export function playDash() {
  tone(320, 640, 0.08, 'triangle', 0.11);
  noiseBurst(0.07, 0.08, 2000);
}

export function playLineClear(lines = 1) {
  const base = 440 + lines * 60;
  tone(base, base * 1.25, 0.09, 'triangle', 0.13, 0);
  tone(base * 1.25, base * 1.5, 0.14, 'triangle', 0.14, 0.08);
}

export function playDrop() {
  tone(180, 90, 0.06, 'triangle', 0.12);
}

export function playRotate() {
  tone(460, 580, 0.04, 'sine', 0.08);
}

export function playEat() {
  tone(480, 760, 0.07, 'sine', 0.11);
}

export function playCombo(step = 1) {
  const f = Math.min(1400, 420 + step * 75);
  tone(f, f * 1.25, 0.09, 'triangle', 0.12);
}

export function playWin() {
  const notes = [523.25, 659.25, 783.99, 1046.5];
  notes.forEach((n, i) => {
    tone(n, n, i === 3 ? 0.28 : 0.1, 'triangle', 0.14, i * 0.09);
  });
}

export function playLose() {
  const notes = [392, 349.23, 311.13, 261.63];
  notes.forEach((n, i) => {
    tone(n, n * 0.94, i === 3 ? 0.28 : 0.12, 'sawtooth', 0.1, i * 0.11);
  });
}

export function playTick() {
  tone(820, 760, 0.025, 'sine', 0.05);
}

export function playRicochet() {
  tone(720, 420, 0.06, 'triangle', 0.1);
}
