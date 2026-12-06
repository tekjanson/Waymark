/* ============================================================
   templates/arcade/index.js — Arcade template barrel (12 games)
   ============================================================ */

import { el, registerTemplate, WaymarkConnect, showToast, buildHandshakePasswordRow } from '../shared.js';
import { ARCADE_CATEGORIES, getGameList } from './helpers.js';
import { buildGameGrid, buildLaunchpad, buildPeerList, buildMatchHistory } from './cards.js';
import { openGameModal, isGameActive } from './modal.js';
import { getAllStats, getGameStats } from '../../arcade/stats.js';

/* Side-effect: import all 12 games so they self-register */
import '../../arcade/games/chess.js';
import '../../arcade/games/checkers.js';
import '../../arcade/games/slime-volley.js';
import '../../arcade/games/slime-soccer.js';
import '../../arcade/games/neon-hockey.js';
import '../../arcade/games/star-blaster.js';
import '../../arcade/games/brick-breaker.js';
import '../../arcade/games/cyber-snake.js';
import '../../arcade/games/block-drop.js';
import '../../arcade/games/asteroid-drift.js';
import '../../arcade/games/connect-four.js';
import '../../arcade/games/tank-arena.js';

/* ---------- Module State ---------- */

let _container = null;
let _waymarkConnect = null;
let _peers = new Map();
let _selectedGame = '';
let _activeCategory = 'all';
let _aiDifficulty = 'medium';
let _cols = {};
let _statusDot = null;
let _statusLabel = null;
let _peerCountEl = null;
let _pendingInvite = null;
let _inviteNotification = null;
let _sessionPassword = '';
let _template = null;
let _inviteTimeout = null;

/* ---------- Constants ---------- */

const INVITE_TIMEOUT_MS = 30_000;
const INVITE_COUNTDOWN_STEP = 1000;

/* ---------- Cleanup ---------- */

window.addEventListener('waymark:sheet-hidden', () => {
  if (_waymarkConnect) _waymarkConnect.pause();
  _peers = new Map();
  _container = null;
  _statusDot = null;
  _statusLabel = null;
  _peerCountEl = null;
  _pendingInvite = null;
  dismissInviteNotification();
});

/* ---------- Column Detection ---------- */

function columns(lower) {
  const cols = {};
  cols.game = lower.findIndex(h => /game|title/i.test(h));
  cols.player1 = lower.findIndex((h, i) => /player\s*1|p1|white|home/i.test(h) && i !== cols.game);
  cols.player2 = lower.findIndex((h, i) => /player\s*2|p2|black|away/i.test(h) && i !== cols.game && i !== cols.player1);
  cols.score = lower.findIndex((h, i) => /score|result/i.test(h) && i !== cols.game);
  cols.status = lower.findIndex((h, i) => /status|outcome|winner/i.test(h) && i !== cols.game && i !== cols.score);
  cols.date = lower.findIndex((h, i) => /date|time|played/i.test(h) && i !== cols.game);
  return cols;
}

/* ---------- Start WebRTC Connection ---------- */

function startConnect(template) {
  if (_waymarkConnect && !_waymarkConnect._destroyed) {
    _waymarkConnect.resume().catch(() => {});
    return;
  }
  if (_waymarkConnect) { _waymarkConnect.destroy(); _waymarkConnect = null; }

  _template = template;

  const sheetId = template._rtcSheetId;
  const signal = template._rtcSignal;
  const displayName = template._rtcUserName || 'Anonymous';

  if (!sheetId) return;

  _waymarkConnect = new WaymarkConnect(sheetId, {
    displayName,
    password: _sessionPassword || null,
    signal: signal || null,
    onMessage() {},
    onPeersChanged(peers) {
      _peers = peers;
      refreshPeerList();
      if (_peerCountEl) {
        _peerCountEl.textContent = `${peers.size} player${peers.size !== 1 ? 's' : ''}`;
      }
    },
    onStatusChanged(status) {
      if (_statusDot) {
        _statusDot.className = `arcade-status-dot arcade-status-${status}`;
      }
      if (_statusLabel) {
        const labels = {
          connected: 'Connected',
          listening: 'Searching for players…',
          pairing: 'Found a player…',
          disconnected: 'Disconnected',
        };
        _statusLabel.textContent = labels[status] || status;
      }
    },
    onRemoteStream() {},
    onCallEnded() {},
    onCallActive() {},
    onArcadeMessage(fromPeerId, msg) {
      handleArcadeMessage(fromPeerId, msg);
    },
  });

  _waymarkConnect.start();
}

/* ---------- Sheet Row Saving ---------- */

async function saveMatchToSheet(result) {
  if (!_template || !_template._onAddRow) return;
  const total = Math.max(6, _template._totalColumns || 6);
  const row = new Array(total).fill('');
  const playerName = _template._rtcUserName || 'Player 1';
  const oppName = result.mode === 'ai'
    ? `AI (${result.aiDifficulty || 'medium'})`
    : result.mode === 'local2p'
      ? 'Player 2'
      : result.mode === 'solo'
        ? 'Solo'
        : 'Opponent';

  if (_cols.game >= 0) row[_cols.game] = result.gameName || result.gameKey;
  if (_cols.player1 >= 0) row[_cols.player1] = playerName;
  if (_cols.player2 >= 0) row[_cols.player2] = oppName;
  if (_cols.score >= 0) row[_cols.score] = result.scoreText || String(result.score || 0);
  if (_cols.status >= 0) row[_cols.status] = 'Complete';
  if (_cols.date >= 0) row[_cols.date] = new Date().toISOString().slice(0, 10);

  await _template._onAddRow([row]);
}

/* ---------- Render ---------- */

function buildCategoryFilterBar() {
  return el('div', { className: 'arcade-filter-bar' },
    ARCADE_CATEGORIES.map(cat =>
      el('button', {
        type: 'button',
        className: `arcade-filter-btn${_activeCategory === cat.key ? ' arcade-filter-btn-active' : ''}`,
        dataset: { category: cat.key },
        on: {
          click: () => {
            _activeCategory = cat.key;
            refreshGamesSection();
          },
        },
      }, [`${cat.icon} ${cat.label}`])
    )
  );
}

function renderLaunchpadArea() {
  if (!_container) return;
  const slot = _container.querySelector('.arcade-launchpad-slot');
  if (!slot) return;
  const games = getGameList();
  const game = games.find(g => g.key === _selectedGame) || null;
  const stats = game ? getGameStats(game.key) : null;
  slot.innerHTML = '';
  slot.append(buildLaunchpad(game, {
    aiDifficulty: _aiDifficulty,
    stats,
    onDifficultyChange(diff) {
      _aiDifficulty = diff;
      renderLaunchpadArea();
    },
    onLaunch(gameKey, mode, diff) {
      launchLocalGame(gameKey, mode, diff);
    },
  }));
}

function refreshGamesSection() {
  if (!_container) return;
  const section = _container.querySelector('.arcade-games-section');
  if (!section) return;

  const filterBar = section.querySelector('.arcade-filter-bar');
  if (filterBar) filterBar.replaceWith(buildCategoryFilterBar());

  const oldGrid = section.querySelector('.arcade-game-grid');
  const newGrid = buildGameGrid(onGameSelect, {
    category: _activeCategory,
    stats: getAllStats(),
    onQuickPlay: quickPlayGame,
  });
  if (oldGrid) oldGrid.replaceWith(newGrid);

  applySelectionHighlight();
}

function applySelectionHighlight() {
  if (!_container || !_selectedGame) return;
  const cards = _container.querySelectorAll('.arcade-game-card');
  for (const card of cards) {
    card.classList.toggle('arcade-game-card-selected', card.dataset.game === _selectedGame);
  }
}

function render(container, rows, cols, template) {
  container.innerHTML = '';
  _container = container;
  _cols = cols;
  _template = template;

  const prevSelected = _selectedGame;
  const lobby = el('div', { className: 'arcade-lobby' }, []);

  const header = el('div', { className: 'arcade-header' }, [
    el('div', { className: 'arcade-title' }, [
      el('span', { className: 'arcade-title-icon' }, ['🎮']),
      el('span', {}, ['Waymark Arcade']),
    ]),
    el('div', { className: 'arcade-subtitle' }, [
      '12 playable browser games — play Solo, vs AI, 2P Local, or challenge a peer!',
    ]),
  ]);
  lobby.append(header);

  const launchpadSlot = el('div', { className: 'arcade-launchpad-slot' }, []);
  lobby.append(launchpadSlot);

  const body = el('div', { className: 'arcade-body' }, []);

  const gamesSection = el('div', { className: 'arcade-section arcade-games-section' }, [
    el('h3', { className: 'arcade-section-title' }, ['Game Library']),
    buildCategoryFilterBar(),
    buildGameGrid(onGameSelect, {
      category: _activeCategory,
      stats: getAllStats(),
      onQuickPlay: quickPlayGame,
    }),
  ]);
  body.append(gamesSection);

  let peersSection;
  if (template && template._standalone) {
    _statusDot = null;
    _statusLabel = null;
    _peerCountEl = null;
    const standaloneChildren = [
      el('p', { className: 'arcade-standalone-title' }, ['Play Offline or Create a Sheet for Online P2P']),
      el('p', { className: 'arcade-standalone-desc' }, [
        'All 12 games work solo, vs AI, and 2P Local right here. To challenge friends over WebRTC or log match history, create an Arcade Google Sheet.',
      ]),
    ];
    if (typeof template._onCreateArcadeSheet === 'function') {
      standaloneChildren.push(
        el('button', {
          type: 'button',
          className: 'arcade-create-sheet-btn',
          on: { click: () => template._onCreateArcadeSheet() },
        }, ['+ Create Arcade Sheet'])
      );
    }
    peersSection = el('div', { className: 'arcade-section arcade-peers-section' }, [
      el('h3', { className: 'arcade-section-title' }, ['Online & Match Log']),
      el('div', { className: 'arcade-standalone-card' }, standaloneChildren),
    ]);
  } else {
    _statusDot = el('span', { className: 'arcade-status-dot arcade-status-listening' });
    _statusLabel = el('span', { className: 'arcade-status-label' }, ['Searching for players…']);
    _peerCountEl = el('span', { className: 'arcade-peer-count-label' }, ['0 players']);

    const { row: pwRow } = buildHandshakePasswordRow({
      prefix: 'arcade',
      initialValue: _sessionPassword,
      onPasswordChange(newPw) {
        _sessionPassword = newPw || '';
        if (_waymarkConnect) _waymarkConnect.setPassword(newPw);
      },
    });

    peersSection = el('div', { className: 'arcade-section arcade-peers-section' }, [
      el('h3', { className: 'arcade-section-title' }, ['Players Online']),
      el('div', { className: 'arcade-connection-bar' }, [
        _statusDot,
        _statusLabel,
        _peerCountEl,
      ]),
      pwRow,
      buildPeerList(_peers, onInvite),
    ]);
  }
  body.append(peersSection);

  lobby.append(body);

  if (rows && rows.length > 0) {
    const histSection = el('div', { className: 'arcade-section arcade-history-section' }, [
      el('h3', { className: 'arcade-section-title' }, ['Match History']),
      buildMatchHistory(rows, cols),
    ]);
    lobby.append(histSection);
  }

  container.append(lobby);

  if (!template?._standalone) {
    startConnect(template);
  }

  if (prevSelected) {
    _selectedGame = prevSelected;
    applySelectionHighlight();
  }
  renderLaunchpadArea();

  if (_waymarkConnect && _peers.size > 0) {
    refreshPeerList();
    if (_peerCountEl) {
      _peerCountEl.textContent = `${_peers.size} player${_peers.size !== 1 ? 's' : ''}`;
    }
  }
}

/* ---------- Interaction Handlers ---------- */

function onGameSelect(gameKey) {
  _selectedGame = gameKey;
  applySelectionHighlight();
  renderLaunchpadArea();
}

function quickPlayGame(gameKey) {
  onGameSelect(gameKey);
  const game = getGameList().find(g => g.key === gameKey);
  const defaultMode = game?.modes?.includes('ai') ? 'ai' : (game?.modes?.[0] || 'solo');
  launchLocalGame(gameKey, defaultMode, _aiDifficulty);
}

function launchLocalGame(gameKey, mode, difficulty) {
  if (isGameActive()) {
    showToast('A game is already in progress', 'error');
    return;
  }
  openGameModal({
    gameKey,
    mode,
    aiDifficulty: difficulty,
    onSaveResult: _template?._onAddRow ? saveMatchToSheet : null,
    onClose() {
      refreshGamesSection();
      renderLaunchpadArea();
    },
  });
}

function onInvite(peerId) {
  if (!_selectedGame) {
    showToast('Select a game first', 'error');
    return;
  }
  if (isGameActive()) {
    showToast('A game is already in progress', 'error');
    return;
  }
  if (_pendingInvite) {
    showToast('Already waiting for a response…', 'error');
    return;
  }

  const games = getGameList();
  const game = games.find(g => g.key === _selectedGame);
  const gameName = game ? game.name : _selectedGame;

  _waymarkConnect.sendToPeer(peerId, {
    type: 'arcade-invite',
    gameKey: _selectedGame,
    gameName,
    peerId: _waymarkConnect.peerId,
    name: _waymarkConnect.displayName,
  });

  _pendingInvite = { peerId, gameKey: _selectedGame };
  showWaitingState(peerId);
  showToast('Invite sent! Waiting for response…', 'info');

  let remaining = Math.round(INVITE_TIMEOUT_MS / 1000);
  _updateInviteCountdown(peerId, remaining);
  _inviteTimeout = setInterval(() => {
    remaining--;
    if (remaining <= 0) {
      clearInterval(_inviteTimeout);
      _inviteTimeout = null;
      _pendingInvite = null;
      clearWaitingState();
      showToast('Invite timed out — no response received', 'error');
    } else {
      _updateInviteCountdown(peerId, remaining);
    }
  }, INVITE_COUNTDOWN_STEP);
}

/* ---------- Arcade Message Dispatch ---------- */

function handleArcadeMessage(fromPeerId, msg) {
  switch (msg.type) {
    case 'arcade-invite':
      handleIncomingInvite(fromPeerId, msg);
      break;
    case 'arcade-accept':
      handleAccept(fromPeerId, msg);
      break;
    case 'arcade-decline':
      handleDecline(fromPeerId, msg);
      break;
    default:
      break;
  }
}

function handleIncomingInvite(fromPeerId, msg) {
  if (isGameActive()) {
    _waymarkConnect.sendToPeer(fromPeerId, {
      type: 'arcade-decline',
      reason: 'busy',
      peerId: _waymarkConnect.peerId,
    });
    return;
  }

  dismissInviteNotification();

  const peerName = msg.name || 'A player';
  const gameName = msg.gameName || msg.gameKey;

  _inviteNotification = el('div', { className: 'arcade-invite-notification' }, [
    el('div', { className: 'arcade-invite-text' }, [
      el('span', { className: 'arcade-invite-icon' }, ['🎮']),
      el('span', {}, [`${peerName} wants to play `]),
      el('strong', {}, [gameName]),
    ]),
    el('div', { className: 'arcade-invite-actions' }, [
      el('button', {
        type: 'button',
        className: 'arcade-invite-accept',
        on: { click: () => acceptInvite(fromPeerId, msg.gameKey) },
      }, ['Accept']),
      el('button', {
        type: 'button',
        className: 'arcade-invite-decline',
        on: { click: () => declineInvite(fromPeerId) },
      }, ['Decline']),
    ]),
  ]);

  if (_container) {
    const lobby = _container.querySelector('.arcade-lobby');
    if (lobby) lobby.prepend(_inviteNotification);
  }
}

function acceptInvite(fromPeerId, gameKey) {
  dismissInviteNotification();

  openGameModal({
    gameKey,
    mode: 'online',
    waymarkConnect: _waymarkConnect,
    remotePeerId: fromPeerId,
    onSaveResult: _template?._onAddRow ? saveMatchToSheet : null,
    onClose() { clearWaitingState(); },
  });

  _waymarkConnect.sendToPeer(fromPeerId, {
    type: 'arcade-accept',
    gameKey,
    peerId: _waymarkConnect.peerId,
    name: _waymarkConnect.displayName,
  });
}

function declineInvite(fromPeerId) {
  dismissInviteNotification();
  _waymarkConnect.sendToPeer(fromPeerId, {
    type: 'arcade-decline',
    peerId: _waymarkConnect.peerId,
  });
}

function handleAccept(fromPeerId) {
  if (!_pendingInvite || _pendingInvite.peerId !== fromPeerId) return;
  const gameKey = _pendingInvite.gameKey;
  _pendingInvite = null;
  clearWaitingState();

  openGameModal({
    gameKey,
    mode: 'online',
    waymarkConnect: _waymarkConnect,
    remotePeerId: fromPeerId,
    onSaveResult: _template?._onAddRow ? saveMatchToSheet : null,
    onClose() {},
  });
}

function handleDecline(fromPeerId, msg) {
  if (!_pendingInvite || _pendingInvite.peerId !== fromPeerId) return;
  _pendingInvite = null;
  clearWaitingState();
  const reason = msg.reason === 'busy' ? 'They are already in a game' : 'Invite declined';
  showToast(reason, 'error');
}

function dismissInviteNotification() {
  if (_inviteNotification) {
    _inviteNotification.remove();
    _inviteNotification = null;
  }
}

function showWaitingState(peerId) {
  if (!_container) return;
  const btns = _container.querySelectorAll('.arcade-invite-btn');
  for (const btn of btns) {
    const card = btn.closest('.arcade-peer-card');
    if (!card) continue;
    btn.disabled = true;
    if (card.dataset.peerId === peerId) {
      btn.textContent = 'Waiting…';
      btn.classList.add('arcade-invite-btn-waiting');
    }
  }
}

function clearWaitingState() {
  _pendingInvite = null;
  if (_inviteTimeout) {
    clearInterval(_inviteTimeout);
    _inviteTimeout = null;
  }
  if (!_container) return;
  const btns = _container.querySelectorAll('.arcade-invite-btn');
  for (const btn of btns) {
    btn.disabled = false;
    btn.textContent = 'Invite';
    btn.classList.remove('arcade-invite-btn-waiting');
  }
}

function _updateInviteCountdown(peerId, seconds) {
  if (!_container) return;
  const cards = _container.querySelectorAll('.arcade-peer-card');
  for (const card of cards) {
    if (card.dataset.peerId !== peerId) continue;
    const btn = card.querySelector('.arcade-invite-btn');
    if (btn) btn.textContent = `Waiting… ${seconds}s`;
    break;
  }
}

/* ---------- Template Definition ---------- */

const definition = {
  name: 'Arcade',
  icon: '🎮',
  color: '#7c3aed',
  priority: 20,
  itemNoun: 'Match',
  defaultHeaders: ['Game', 'Player 1', 'Player 2', 'Score', 'Status', 'Date'],

  detect(lower) {
    if (lower.some(h => /\b(arcade|game\s*lobby|game\s*room|multiplayer)\b/i.test(h))) return true;
    const hasGame = lower.some(h => /^\s*game\s*$/i.test(h));
    const hasPlayer = lower.some(h => /\bplayer\b/i.test(h));
    return hasGame && hasPlayer;
  },

  columns,

  render(container, rows, cols, template) {
    render(container, rows, cols, template);
  },
};

function refreshPeerList() {
  if (!_container) return;
  const section = _container.querySelector('.arcade-peers-section');
  if (!section) return;
  const existingList = section.querySelector('.arcade-peer-list, .arcade-no-peers');
  const newList = buildPeerList(_peers, onInvite);
  if (existingList) {
    existingList.replaceWith(newList);
  } else {
    section.append(newList);
  }
}

registerTemplate('arcade', definition);
export default definition;
