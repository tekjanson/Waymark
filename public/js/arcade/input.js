/* ============================================================
   arcade/input.js — Keyboard, touch, and gamepad input capture
   ============================================================ */

/* ---------- State ---------- */

const _keys = new Set();
let _inputActive = false;
let _mousePos = { x: 0, y: 0 };
let _mouseDown = false;
let _mouseClicked = false;
let _pageToVirtual = null;   // coordinate converter function

/* ---------- Keyboard ---------- */

/**
 * Start capturing keyboard input.
 */
function startInput() {
  if (_inputActive) return;
  _inputActive = true;
  document.addEventListener('keydown', _onKeyDown);
  document.addEventListener('keyup', _onKeyUp);
}

/**
 * Stop capturing keyboard input.
 */
function stopInput() {
  _inputActive = false;
  _keys.clear();
  document.removeEventListener('keydown', _onKeyDown);
  document.removeEventListener('keyup', _onKeyUp);
}

function _onKeyDown(e) {
  // Don't capture if typing in an input field
  if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
  _keys.add(e.code);
  // Prevent arrow keys and space from scrolling
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
    e.preventDefault();
  }
}

function _onKeyUp(e) {
  _keys.delete(e.code);
}

/**
 * Check if a key is currently pressed.
 * @param {string} code — KeyboardEvent.code value
 * @returns {boolean}
 */
function isKeyDown(code) {
  return _keys.has(code);
}

/* ---------- Default Key Mapping ---------- */

/**
 * @typedef {Object} KeyMap
 * @property {string} left
 * @property {string} right
 * @property {string} up
 * @property {string} down
 * @property {string} action1
 * @property {string} action2
 * @property {string} action3
 * @property {string} action4
 */

/** Default key bindings for player 1 (arrow keys + Space/Z/X). */
const P1_KEYS = {
  left: 'ArrowLeft',
  right: 'ArrowRight',
  up: 'ArrowUp',
  down: 'ArrowDown',
  action1: ['KeyZ', 'Space'],
  action2: ['KeyX', 'ShiftRight'],
  action3: 'KeyC',
  action4: 'KeyV',
};

/** WASD key bindings for local player 2. */
const P2_KEYS = {
  left: 'KeyA',
  right: 'KeyD',
  up: 'KeyW',
  down: 'KeyS',
  action1: 'KeyQ',
  action2: 'KeyE',
  action3: 'KeyR',
  action4: 'KeyF',
};

/** Combined solo key bindings (Arrows OR WASD + Space/Z/X/C/Shift). */
const P1_SOLO_KEYS = {
  left: ['ArrowLeft', 'KeyA'],
  right: ['ArrowRight', 'KeyD'],
  up: ['ArrowUp', 'KeyW'],
  down: ['ArrowDown', 'KeyS'],
  action1: ['KeyZ', 'Space', 'Enter'],
  action2: ['KeyX', 'ShiftLeft', 'ShiftRight'],
  action3: ['KeyC', 'KeyE'],
  action4: ['KeyV', 'KeyQ'],
};

/* ---------- Input Bit Packing ---------- */

/**
 * Input bit positions.
 * Bit 0: left
 * Bit 1: right
 * Bit 2: up / jump
 * Bit 3: down
 * Bit 4: action1
 * Bit 5: action2
 * Bit 6: action3
 * Bit 7: action4
 */
const INPUT = {
  LEFT:    0x01,
  RIGHT:   0x02,
  UP:      0x04,
  DOWN:    0x08,
  ACTION1: 0x10,
  ACTION2: 0x20,
  ACTION3: 0x40,
  ACTION4: 0x80,
};

function hasBinding(binding) {
  if (!binding) return false;
  if (Array.isArray(binding)) {
    for (let i = 0; i < binding.length; i++) {
      if (_keys.has(binding[i])) return true;
    }
    return false;
  }
  return _keys.has(binding);
}

/**
 * Sample current keyboard state as a packed input byte.
 * @param {KeyMap} [keyMap] — key mapping (defaults to P1_KEYS)
 * @returns {number} — packed input bits
 */
function sampleInput(keyMap = P1_KEYS) {
  let bits = 0;
  if (hasBinding(keyMap.left))    bits |= INPUT.LEFT;
  if (hasBinding(keyMap.right))   bits |= INPUT.RIGHT;
  if (hasBinding(keyMap.up))      bits |= INPUT.UP;
  if (hasBinding(keyMap.down))    bits |= INPUT.DOWN;
  if (hasBinding(keyMap.action1)) bits |= INPUT.ACTION1;
  if (hasBinding(keyMap.action2)) bits |= INPUT.ACTION2;
  if (hasBinding(keyMap.action3)) bits |= INPUT.ACTION3;
  if (hasBinding(keyMap.action4)) bits |= INPUT.ACTION4;
  return bits;
}

/* ---------- Gamepad ---------- */

/**
 * Sample a connected gamepad as packed input bits.
 * Supports analog sticks, standard D-pad buttons (12-15), and face buttons (0-3).
 * @param {number} [index=0]
 * @returns {number}
 */
function sampleGamepad(index = 0) {
  const gamepads = navigator.getGamepads ? navigator.getGamepads() : [];
  const gp = gamepads[index];
  if (!gp) return 0;
  let bits = 0;
  if (gp.axes[0] < -0.45 || (gp.buttons[14] && gp.buttons[14].pressed)) bits |= INPUT.LEFT;
  if (gp.axes[0] > 0.45  || (gp.buttons[15] && gp.buttons[15].pressed)) bits |= INPUT.RIGHT;
  if (gp.axes[1] < -0.45 || (gp.buttons[12] && gp.buttons[12].pressed)) bits |= INPUT.UP;
  if (gp.axes[1] > 0.45  || (gp.buttons[13] && gp.buttons[13].pressed)) bits |= INPUT.DOWN;
  if (gp.buttons[0] && gp.buttons[0].pressed) bits |= INPUT.ACTION1;
  if (gp.buttons[1] && gp.buttons[1].pressed) bits |= INPUT.ACTION2;
  if (gp.buttons[2] && gp.buttons[2].pressed) bits |= INPUT.ACTION3;
  if (gp.buttons[3] && gp.buttons[3].pressed) bits |= INPUT.ACTION4;
  return bits;
}

/* ---------- Mouse / Click (for board games) ---------- */

/**
 * Attach mouse listeners to a canvas for board game input.
 * @param {HTMLCanvasElement} canvas
 * @param {function} pageToVirtualFn — (pageX, pageY) => { x, y }
 */
function startMouseInput(canvas, pageToVirtualFn) {
  _pageToVirtual = pageToVirtualFn;
  canvas.addEventListener('mousemove', _onMouseMove);
  canvas.addEventListener('mousedown', _onMouseDown);
  canvas.addEventListener('mouseup', _onMouseUp);
  canvas.addEventListener('click', _onClick);
  canvas.addEventListener('touchstart', _onTouchStart, { passive: false });
  canvas.addEventListener('touchmove', _onTouchMove, { passive: false });
  canvas.addEventListener('touchend', _onTouchEnd);
}

/**
 * Remove mouse listeners from a canvas.
 * @param {HTMLCanvasElement} canvas
 */
function stopMouseInput(canvas) {
  canvas.removeEventListener('mousemove', _onMouseMove);
  canvas.removeEventListener('mousedown', _onMouseDown);
  canvas.removeEventListener('mouseup', _onMouseUp);
  canvas.removeEventListener('click', _onClick);
  canvas.removeEventListener('touchstart', _onTouchStart);
  canvas.removeEventListener('touchmove', _onTouchMove);
  canvas.removeEventListener('touchend', _onTouchEnd);
}

function _onMouseMove(e) {
  if (_pageToVirtual) _mousePos = _pageToVirtual(e.clientX, e.clientY);
}

function _onMouseDown() {
  _mouseDown = true;
}

function _onMouseUp() {
  _mouseDown = false;
}

function _onClick(e) {
  if (_pageToVirtual) {
    _mousePos = _pageToVirtual(e.clientX, e.clientY);
  }
  _mouseClicked = true;
}

function _onTouchStart(e) {
  e.preventDefault();
  const t = e.touches[0];
  if (_pageToVirtual && t) _mousePos = _pageToVirtual(t.clientX, t.clientY);
  _mouseDown = true;
}

function _onTouchMove(e) {
  e.preventDefault();
  const t = e.touches[0];
  if (_pageToVirtual && t) _mousePos = _pageToVirtual(t.clientX, t.clientY);
}

function _onTouchEnd() {
  _mouseDown = false;
  _mouseClicked = true;
}

/**
 * Get the current mouse position in virtual coords.
 * @returns {{ x: number, y: number }}
 */
function getMousePos() {
  return { ..._mousePos };
}

/**
 * Check if mouse button is currently held.
 * @returns {boolean}
 */
function isMouseDown() {
  return _mouseDown;
}

/**
 * Check and consume a mouse click (returns true only once per click).
 * @returns {boolean}
 */
function consumeClick() {
  if (_mouseClicked) {
    _mouseClicked = false;
    return true;
  }
  return false;
}

/* ---------- Combined Input ---------- */

/**
 * Sample all input sources (keyboard + gamepad + touch) as a combined byte.
 * @param {KeyMap} [keyMap]
 * @returns {number}
 */
function sampleAll(keyMap = P1_KEYS) {
  return sampleInput(keyMap) | sampleGamepad(0) | _touchBits;
}

/**
 * Sample combined solo input (Arrows + WASD + Space/Z/X/C/Shift + gamepad 0 + touch).
 * @returns {number}
 */
function sampleSolo() {
  return sampleInput(P1_SOLO_KEYS) | sampleGamepad(0) | _touchBits;
}

/* ============================================================
   Virtual Touch Controls — on-screen d-pad + action buttons
   for mobile / touch-only devices.
   ============================================================ */

let _touchBits = 0;
let _touchOverlay = null;
let _touchActive = false;

/**
 * Is the device likely touch-primary?
 * (Has touch AND small screen, or has no fine pointer.)
 */
function isTouchDevice() {
  if (!('ontouchstart' in window)) return false;
  return matchMedia('(pointer: coarse)').matches ||
         matchMedia('(max-width: 900px)').matches;
}

/**
 * Create and attach the virtual touch control overlay.
 * Should be called when opening a game that uses directional input.
 * @param {HTMLElement} parent — the modal element to attach to
 * @param {Object} [opts]
 * @param {'platformer'|'4way'|'paddle'} [opts.mode='platformer']
 * @param {boolean} [opts.showKick] — backwards-compat alias for showAction1
 * @param {boolean} [opts.showAction1] — show primary action button
 * @param {boolean} [opts.showAction2] — show secondary action button
 * @param {string} [opts.action1Label='Z']
 * @param {string} [opts.action2Label='X']
 */
function createTouchControls(parent, opts = {}) {
  if (_touchActive) destroyTouchControls();
  if (!isTouchDevice()) return;

  const mode = opts.mode || 'platformer';
  if (mode === 'none') return;

  _touchBits = 0;
  _touchActive = true;

  const overlay = document.createElement('div');
  overlay.className = 'arcade-touch-overlay';

  // --- D-Pad (left side) ---
  const dpad = document.createElement('div');
  dpad.className = mode === '4way' ? 'arcade-touch-dpad arcade-touch-dpad-4way' : 'arcade-touch-dpad';

  const btnLeft = _touchBtn('arcade-touch-btn arcade-touch-left', '◀', INPUT.LEFT);
  const btnRight = _touchBtn('arcade-touch-btn arcade-touch-right', '▶', INPUT.RIGHT);

  if (mode === '4way') {
    const btnUp = _touchBtn('arcade-touch-btn arcade-touch-up', '▲', INPUT.UP);
    const btnDown = _touchBtn('arcade-touch-btn arcade-touch-down', '▼', INPUT.DOWN);
    dpad.append(btnUp, btnLeft, btnDown, btnRight);
  } else {
    dpad.append(btnLeft, btnRight);
  }

  // --- Action buttons (right side) ---
  const actions = document.createElement('div');
  actions.className = 'arcade-touch-actions';

  if (mode === 'platformer') {
    const btnJump = _touchBtn('arcade-touch-btn arcade-touch-jump', '▲', INPUT.UP);
    actions.append(btnJump);
  }

  if (opts.showAction1 || opts.showKick) {
    const label1 = opts.action1Label || (mode === 'platformer' ? 'Z' : '⚡');
    const btnAct1 = _touchBtn('arcade-touch-btn arcade-touch-kick', label1, INPUT.ACTION1);
    actions.append(btnAct1);
  }

  if (opts.showAction2) {
    const label2 = opts.action2Label || 'X';
    const btnAct2 = _touchBtn('arcade-touch-btn arcade-touch-act2', label2, INPUT.ACTION2);
    actions.append(btnAct2);
  }

  overlay.append(dpad, actions);
  parent.append(overlay);
  _touchOverlay = overlay;

  // Prevent any touch on the overlay from propagating to the canvas
  overlay.addEventListener('touchstart', _eatEvent, { passive: false });
  overlay.addEventListener('touchmove', _eatEvent, { passive: false });
  overlay.addEventListener('touchend', _eatEvent, { passive: false });
}

/**
 * Remove the virtual touch controls.
 */
function destroyTouchControls() {
  _touchBits = 0;
  _touchActive = false;
  if (_touchOverlay) {
    _touchOverlay.removeEventListener('touchstart', _eatEvent);
    _touchOverlay.removeEventListener('touchmove', _eatEvent);
    _touchOverlay.removeEventListener('touchend', _eatEvent);
    _touchOverlay.remove();
    _touchOverlay = null;
  }
}

function _eatEvent(e) { e.preventDefault(); e.stopPropagation(); }

/**
 * Create a single touch button element.
 * Uses multi-touch–friendly touchstart/touchend (not click).
 */
function _touchBtn(className, label, bit) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = className;
  btn.textContent = label;
  btn.setAttribute('data-bit', bit);

  // Track per-button presses using touch events for multi-touch
  btn.addEventListener('touchstart', (e) => {
    e.preventDefault();
    _touchBits |= bit;
    btn.classList.add('active');
  }, { passive: false });

  btn.addEventListener('touchend', (e) => {
    e.preventDefault();
    _touchBits &= ~bit;
    btn.classList.remove('active');
  }, { passive: false });

  // Also clear on touchcancel
  btn.addEventListener('touchcancel', () => {
    _touchBits &= ~bit;
    btn.classList.remove('active');
  });

  // Mouse fallback for testing on desktop
  btn.addEventListener('mousedown', (e) => {
    e.preventDefault();
    _touchBits |= bit;
    btn.classList.add('active');
  });
  btn.addEventListener('mouseup', () => {
    _touchBits &= ~bit;
    btn.classList.remove('active');
  });
  btn.addEventListener('mouseleave', () => {
    _touchBits &= ~bit;
    btn.classList.remove('active');
  });

  return btn;
}

export {
  INPUT,
  P1_KEYS,
  P1_SOLO_KEYS,
  P2_KEYS,
  consumeClick,
  createTouchControls,
  destroyTouchControls,
  getMousePos,
  isKeyDown,
  isMouseDown,
  sampleAll,
  sampleGamepad,
  sampleInput,
  sampleSolo,
  startInput,
  startMouseInput,
  stopInput,
  stopMouseInput,
};
