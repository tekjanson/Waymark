/* ============================================================
   templates/arcade/modal.js — Game viewport modal, HUD & game-over
   ============================================================ */

import { el } from '../shared.js';
import { initRenderer, destroyRenderer, resize, pageToVirtual } from '../../arcade/renderer.js';
import {
  startInput, stopInput, startMouseInput, stopMouseInput,
  sampleAll, sampleInput, sampleSolo, sampleGamepad,
  P1_KEYS, P2_KEYS, createTouchControls, destroyTouchControls,
} from '../../arcade/input.js';
import {
  createContext, startLoop, stopLoop, restartGame, getGame,
  registerScene, switchScene,
} from '../../arcade/engine.js';
import { createArcadeNet, MSG, decodeMessage } from '../../arcade/net.js';
import { createRollback } from '../../arcade/rollback.js';
import { createFX } from '../../arcade/fx.js';
import { isMuted, toggleMute } from '../../arcade/sfx.js';
import { recordGameResult } from '../../arcade/stats.js';

/* ---------- State ---------- */

let _modal = null;
let _canvas = null;
let _ctx = null;
let _onClose = null;
let _rttEl = null;
let _disconnectTimer = null;
let _pauseBtn = null;
let _muteBtn = null;
let _gameoverOverlay = null;

/* ---------- Public API ---------- */

/**
 * Open the game viewport.
 * @param {Object} opts
 * @param {string} opts.gameKey
 * @param {'solo'|'ai'|'local2p'|'online'} [opts.mode]
 * @param {'easy'|'medium'|'hard'} [opts.aiDifficulty='medium']
 * @param {Object} [opts.waymarkConnect]
 * @param {string} [opts.remotePeerId]
 * @param {function} [opts.onClose]
 * @param {function} [opts.onGameEnd]
 * @param {function} [opts.onSaveResult]
 */
export function openGameModal(opts) {
  const {
    gameKey,
    waymarkConnect = null,
    remotePeerId = '',
    onClose = null,
    onGameEnd = null,
    onSaveResult = null,
  } = opts;
  _onClose = onClose;

  const game = getGame(gameKey);
  if (!game) return;

  const isOnline = Boolean(waymarkConnect && remotePeerId);
  const mode = isOnline
    ? 'online'
    : (opts.mode || (game.modes?.includes('ai') ? 'ai' : 'solo'));
  const aiDifficulty = opts.aiDifficulty || 'medium';

  _canvas = el('canvas', { className: 'arcade-canvas' });
  const wrapper = el('div', { className: 'arcade-canvas-wrap' }, [_canvas]);

  const modeLabel = mode === 'online'
    ? 'Online'
    : mode === 'ai'
      ? 'vs AI'
      : mode === 'local2p'
        ? '2P Local'
        : 'Solo';

  const gameLabel = el('div', { className: 'arcade-modal-title' }, [
    el('span', {}, [`${game.icon} ${game.name}`]),
    el('span', { className: 'arcade-mode-badge' }, [modeLabel]),
  ]);

  _rttEl = isOnline
    ? el('span', { className: 'arcade-rtt', title: 'Round-trip latency to opponent' }, ['--'])
    : null;

  _muteBtn = el('button', {
    type: 'button',
    className: 'arcade-modal-btn',
    title: 'Toggle Sound (M)',
    on: { click: handleToggleMute },
  }, [isMuted() ? '🔇' : '🔊']);

  _pauseBtn = !isOnline
    ? el('button', {
        type: 'button',
        className: 'arcade-modal-btn',
        title: 'Pause / Resume (P)',
        on: { click: handleTogglePause },
      }, ['⏸'])
    : null;

  const restartBtn = !isOnline
    ? el('button', {
        type: 'button',
        className: 'arcade-modal-btn',
        title: 'Restart Match (R)',
        on: { click: handleRestart },
      }, ['↻'])
    : null;

  const fullscreenBtn = el('button', {
    type: 'button',
    className: 'arcade-modal-btn',
    title: 'Toggle Fullscreen',
    on: { click: handleFullscreen },
  }, ['⛶']);

  const closeBtn = el('button', {
    type: 'button',
    className: 'arcade-modal-close',
    title: 'Close (Esc)',
    on: { click: closeGameModal },
  }, ['✕']);

  const diffSelect = !isOnline && mode === 'ai'
    ? el('select', {
        className: 'arcade-modal-diff',
        'aria-label': 'AI Difficulty',
        on: {
          change: (e) => {
            if (_ctx) _ctx.aiDifficulty = e.target.value;
          },
        },
      }, ['easy', 'medium', 'hard'].map(d => {
        const opt = el('option', { value: d }, [d[0].toUpperCase() + d.slice(1)]);
        if (d === aiDifficulty) opt.selected = true;
        return opt;
      }))
    : null;

  const toolbarItems = [];
  if (_rttEl) toolbarItems.push(_rttEl);
  if (diffSelect) toolbarItems.push(diffSelect);
  toolbarItems.push(_muteBtn);
  if (_pauseBtn) toolbarItems.push(_pauseBtn);
  if (restartBtn) toolbarItems.push(restartBtn);
  toolbarItems.push(fullscreenBtn, closeBtn);

  const connectingOverlay = isOnline
    ? el('div', { className: 'arcade-connecting-overlay', id: 'arcade-connecting' }, [
        el('div', { className: 'arcade-connecting-spinner' }),
        el('div', { className: 'arcade-connecting-text' }, ['Connecting to opponent…']),
      ])
    : null;

  if (connectingOverlay) wrapper.append(connectingOverlay);

  const controlsHint = mode === 'local2p' && game.netModel === 'rollback'
    ? 'P1: Arrows + Space/Z   |   P2: WASD + Q/E'
    : (game.controls || '');

  const modalBody = el('div', { className: 'arcade-modal' }, [
    el('div', { className: 'arcade-modal-bar' }, [
      gameLabel,
      el('div', { className: 'arcade-modal-actions' }, toolbarItems),
    ]),
    wrapper,
    el('div', { className: 'arcade-controls-bar' }, [
      el('span', {}, [controlsHint]),
      el('span', { className: 'arcade-controls-keys' }, ['P: Pause • M: Mute • Esc: Exit']),
    ]),
  ]);

  _modal = el('div', { className: 'arcade-modal-overlay' }, [modalBody]);

  _modal.addEventListener('click', (e) => {
    if (e.target === _modal) closeGameModal();
  });

  _modal._keyHandler = (e) => {
    if (e.target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) return;
    if (e.key === 'Escape') {
      closeGameModal();
    } else if ((e.key === 'p' || e.key === 'P') && !isOnline) {
      handleTogglePause();
    } else if (e.key === 'm' || e.key === 'M') {
      handleToggleMute();
    } else if ((e.key === 'r' || e.key === 'R') && !isOnline && _gameoverOverlay) {
      handleRestart();
    }
  };
  document.addEventListener('keydown', _modal._keyHandler);

  document.body.append(_modal);

  initRenderer(_canvas);
  startInput();
  startMouseInput(_canvas, pageToVirtual);

  const touchMode = game.touchMode || (
    game.inputSchema && (game.inputSchema.includes('left') || game.inputSchema.includes('up'))
      ? 'platformer'
      : 'none'
  );
  if (touchMode !== 'none') {
    createTouchControls(wrapper, {
      mode: touchMode,
      showAction1: Boolean(game.inputSchema?.includes('action1')),
      showAction2: Boolean(game.inputSchema?.includes('action2')),
      showKick: Boolean(game.inputSchema?.includes('action1')),
    });
  }

  _ctx = createContext();
  _ctx.canvas = _canvas;
  _ctx.game = game;
  _ctx.gameKey = gameKey;
  _ctx.mode = mode;
  _ctx.aiDifficulty = aiDifficulty;
  _ctx.fx = createFX();
  _ctx.onGameEnd = (result) => {
    const rec = recordGameResult(gameKey, {
      score: result?.score || 0,
      outcome: result?.outcome || 'complete',
    });
    _showGameOverOverlay(wrapper, result, rec, isOnline, onSaveResult);
    if (onGameEnd) onGameEnd(result);
  };

  if (isOnline) {
    _ctx.localPlayerId = waymarkConnect.peerId < remotePeerId ? 0 : 1;
    _ctx.remotePeerId = remotePeerId;

    const arcadeNet = createArcadeNet(waymarkConnect, remotePeerId);
    if (arcadeNet) {
      _ctx.net = arcadeNet;
      _ctx.netReady = false;

      arcadeNet.onOpen = () => {
        _ctx.netReady = true;
        const overlay = document.getElementById('arcade-connecting');
        if (overlay) overlay.remove();
      };

      arcadeNet.onRttUpdate = (rtt) => {
        if (_rttEl) _rttEl.textContent = `~${Math.round(rtt)}ms`;
      };

      arcadeNet.onClose = () => {
        _ctx.netReady = false;
        _showDisconnectOverlay();
      };

      if (game.netModel === 'rollback') {
        setupRollbackGame(_ctx, game, arcadeNet);
      } else {
        setupLockstepGame(_ctx, game, arcadeNet);
      }
    }
  } else {
    _ctx.localPlayerId = 0;
  }

  registerScene('playing', {
    init() {
      game.init(_ctx);
    },
    update() {
      if (_ctx.net && !_ctx.netReady) return;

      if (_ctx.rollback) {
        _ctx.rollback.advance(_ctx);
      } else if (_ctx.mode === 'local2p') {
        const p1 = sampleAll(P1_KEYS);
        const p2 = sampleInput(P2_KEYS) | sampleGamepad(1);
        game.update(_ctx, _ctx.frame, p1, p2);
      } else {
        const input = sampleSolo();
        game.update(_ctx, _ctx.frame, input, 0);
      }
    },
    render(ctx, prevState, currState, alpha) {
      game.render(_ctx, prevState, currState, alpha);
    },
    cleanup() {
      if (game.cleanup) game.cleanup(_ctx);
    },
  });

  switchScene('playing');
  startLoop(_ctx);

  requestAnimationFrame(() => resize());
}

/* ---------- Modal Actions ---------- */

function handleToggleMute() {
  const muted = toggleMute();
  if (_muteBtn) _muteBtn.textContent = muted ? '🔇' : '🔊';
}

function handleTogglePause() {
  if (!_ctx || _ctx.net) return;
  _ctx.userPaused = !_ctx.userPaused;
  if (_pauseBtn) _pauseBtn.textContent = _ctx.userPaused ? '▶' : '⏸';
}

function handleRestart() {
  if (!_ctx || _ctx.net) return;
  if (_gameoverOverlay) {
    _gameoverOverlay.remove();
    _gameoverOverlay = null;
  }
  if (_pauseBtn) _pauseBtn.textContent = '⏸';
  restartGame(_ctx);
}

function handleFullscreen() {
  if (!_modal) return;
  const target = _modal.querySelector('.arcade-modal') || _modal;
  if (document.fullscreenElement) {
    document.exitFullscreen().catch(() => {});
  } else if (target.requestFullscreen) {
    target.requestFullscreen().catch(() => {});
  }
}

/* ---------- Game Over Overlay ---------- */

function _showGameOverOverlay(wrapper, result, rec, isOnline, onSaveResult) {
  if (!wrapper || _gameoverOverlay) return;

  const badge = rec?.isNewBest
    ? el('span', { className: 'arcade-gameover-best' }, ['★ NEW PERSONAL BEST!'])
    : null;

  const buttons = [];
  if (!isOnline) {
    buttons.push(
      el('button', {
        type: 'button',
        className: 'arcade-gameover-btn arcade-gameover-btn-primary',
        on: { click: handleRestart },
      }, ['↻ Play Again'])
    );
  }
  if (onSaveResult) {
    const saveBtn = el('button', {
      type: 'button',
      className: 'arcade-gameover-btn arcade-gameover-btn-save',
      on: {
        click: async () => {
          saveBtn.disabled = true;
          saveBtn.textContent = 'Saving…';
          try {
            await onSaveResult({
              gameKey: _ctx?.gameKey || '',
              gameName: result?.gameName || _ctx?.game?.name || '',
              mode: _ctx?.mode || 'solo',
              aiDifficulty: _ctx?.aiDifficulty || 'medium',
              ...result,
            });
            saveBtn.textContent = '✓ Saved';
          } catch {
            saveBtn.disabled = false;
            saveBtn.textContent = 'Save to Sheet';
          }
        },
      },
    }, ['Save to Sheet']);
    buttons.push(saveBtn);
  }
  buttons.push(
    el('button', {
      type: 'button',
      className: 'arcade-gameover-btn',
      on: { click: closeGameModal },
    }, ['Back to Lobby'])
  );

  const children = [
    el('div', { className: 'arcade-gameover-title' }, [result?.winner ? `${result.winner}` : 'Match Complete']),
    el('div', { className: 'arcade-gameover-summary' }, [result?.summary || '']),
  ];
  if (badge) children.push(badge);
  children.push(el('div', { className: 'arcade-gameover-actions' }, buttons));

  _gameoverOverlay = el('div', { className: 'arcade-gameover-overlay' }, [
    el('div', { className: 'arcade-gameover-card' }, children),
  ]);
  wrapper.append(_gameoverOverlay);
}

/* ---------- Disconnect Overlay ---------- */

const DISCONNECT_TIMEOUT_S = 10;

function _showDisconnectOverlay() {
  const wrap = _modal && _modal.querySelector('.arcade-canvas-wrap');
  if (!wrap || document.getElementById('arcade-disconnected')) return;

  let remaining = DISCONNECT_TIMEOUT_S;
  const countdownEl = el('span', { className: 'arcade-connecting-text' }, [`Returning to lobby in ${remaining}s…`]);
  const returnBtn = el('button', {
    type: 'button',
    className: 'arcade-disconnect-btn',
    on: { click: closeGameModal },
  }, ['Return to Lobby']);

  const dcOverlay = el('div', {
    className: 'arcade-connecting-overlay',
    id: 'arcade-disconnected',
  }, [
    el('div', { className: 'arcade-disconnect-icon' }, ['⚠️']),
    el('div', { className: 'arcade-connecting-text arcade-disconnect-title' }, ['Connection lost']),
    countdownEl,
    returnBtn,
  ]);
  wrap.append(dcOverlay);

  _disconnectTimer = setInterval(() => {
    remaining--;
    if (remaining <= 0) {
      clearInterval(_disconnectTimer);
      _disconnectTimer = null;
      closeGameModal();
    } else {
      countdownEl.textContent = `Returning to lobby in ${remaining}s…`;
    }
  }, 1000);
}

/**
 * Close the game modal and clean up all resources.
 */
export function closeGameModal() {
  if (_disconnectTimer) {
    clearInterval(_disconnectTimer);
    _disconnectTimer = null;
  }
  if (_ctx) {
    stopLoop(_ctx);
    if (_ctx.net) _ctx.net.destroy();
    _ctx = null;
  }

  stopInput();
  destroyTouchControls();
  if (_canvas) stopMouseInput(_canvas);
  destroyRenderer();

  if (_modal) {
    if (_modal._keyHandler) {
      document.removeEventListener('keydown', _modal._keyHandler);
    }
    _modal.remove();
    _modal = null;
  }

  _canvas = null;
  _rttEl = null;
  _pauseBtn = null;
  _muteBtn = null;
  _gameoverOverlay = null;
  if (_onClose) _onClose();
  _onClose = null;
}

/* ---------- Network Setup Helpers ---------- */

function setupRollbackGame(ctx, game, arcadeNet) {
  const rollback = createRollback({
    serialize: game.serialize,
    deserialize: game.deserialize,
    simulate(c, frame, localInput, remoteInput) {
      game.update(c, frame, localInput, remoteInput);
    },
    net: arcadeNet,
    localPlayer: ctx.localPlayerId,
  });

  ctx.rollback = rollback;

  arcadeNet.onFastMessage = (buffer) => {
    const view = new DataView(buffer);
    const type = view.getUint8(0);
    if (type === MSG.INPUT) {
      rollback.onRemoteInput(ctx, buffer);
    } else if (type === MSG.INPUT_ACK) {
      rollback.onInputAck(buffer);
    }
  };

  arcadeNet.onReliableMessage = (buffer) => {
    const msg = decodeMessage(buffer);
    if (msg.type === MSG.GAME_END) {
      ctx.ended = true;
    } else if (msg.type === MSG.STATE_SNAP) {
      rollback.onStateSnap(ctx, buffer);
    }
  };
}

function setupLockstepGame(ctx, game, arcadeNet) {
  arcadeNet.onReliableMessage = (buffer) => {
    if (game.onNetMessage) game.onNetMessage(ctx, buffer);
  };
  arcadeNet.onFastMessage = () => {};
}

/**
 * Check if a game is currently active.
 * @returns {boolean}
 */
export function isGameActive() {
  return _modal !== null;
}
