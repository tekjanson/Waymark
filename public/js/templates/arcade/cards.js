/* ============================================================
   templates/arcade/cards.js — Game grid, launchpad & peer builders
   ============================================================ */

import { el } from '../shared.js';
import { getGameList, netModelLabel } from './helpers.js';

/**
 * Build the game selection grid.
 * @param {function} onSelect — (gameKey) => void
 * @param {Object} [opts]
 * @param {string} [opts.category='all']
 * @param {Record<string, Object>} [opts.stats={}]
 * @param {function} [opts.onQuickPlay] — (gameKey) => void
 * @returns {HTMLElement}
 */
export function buildGameGrid(onSelect, opts = {}) {
  const category = opts.category || 'all';
  const statsMap = opts.stats || {};
  const onQuickPlay = opts.onQuickPlay || null;

  const games = getGameList().filter(g => category === 'all' || g.category === category);
  const grid = el('div', { className: 'arcade-game-grid' }, []);

  for (const game of games) {
    const st = statsMap[game.key];
    const statLabel = st && st.played > 0
      ? (st.bestScore > 0 ? `Best ${st.bestScore.toLocaleString()}` : `${st.wins}W-${st.losses}L`)
      : '';

    const metaChildren = [
      el('span', { className: 'arcade-game-badge' }, [netModelLabel(game.netModel)]),
      el('span', { className: 'arcade-game-badge' }, [`${game.maxPlayers}P`]),
    ];
    if (statLabel) {
      metaChildren.push(el('span', { className: 'arcade-game-badge arcade-game-badge-best' }, [statLabel]));
    }

    const cardChildren = [
      el('div', { className: `arcade-card-strip arcade-cat-${game.category}` }, []),
      el('div', { className: 'arcade-game-icon' }, [game.icon]),
      el('div', { className: 'arcade-game-info' }, [
        el('div', { className: 'arcade-game-name' }, [game.name]),
        el('div', { className: 'arcade-game-desc' }, [game.description]),
        el('div', { className: 'arcade-game-meta' }, metaChildren),
      ]),
    ];

    if (onQuickPlay) {
      cardChildren.push(
        el('button', {
          type: 'button',
          className: 'arcade-card-play-btn',
          on: {
            click: (e) => {
              e.stopPropagation();
              onQuickPlay(game.key);
            },
          },
        }, ['▶ Play'])
      );
    }

    const card = el('div', {
      className: 'arcade-game-card',
      dataset: { game: game.key, category: game.category },
      on: { click: () => onSelect(game.key) },
    }, cardChildren);
    grid.append(card);
  }

  return grid;
}

/**
 * Build the selected game launchpad bar (Solo, AI + difficulty, 2P Local).
 * @param {Object|null} game
 * @param {Object} opts
 * @param {string} opts.aiDifficulty
 * @param {Object|null} opts.stats
 * @param {function} opts.onDifficultyChange
 * @param {function} opts.onLaunch — (gameKey, mode, difficulty) => void
 * @returns {HTMLElement}
 */
export function buildLaunchpad(game, opts = {}) {
  if (!game) {
    return el('div', { className: 'arcade-launchpad arcade-launchpad-empty' }, [
      el('span', {}, ['Select any game card below to view controls & launch options, or hit ▶ Play to jump straight in!']),
    ]);
  }

  const diff = opts.aiDifficulty || 'medium';
  const modes = game.modes || ['solo'];
  const stats = opts.stats;

  const actions = [];
  if (modes.includes('ai')) {
    const diffPills = el('div', { className: 'arcade-diff-group', role: 'group', 'aria-label': 'AI Difficulty' },
      ['easy', 'medium', 'hard'].map(d =>
        el('button', {
          type: 'button',
          className: `arcade-diff-btn${diff === d ? ' arcade-diff-btn-active' : ''}`,
          on: { click: () => opts.onDifficultyChange && opts.onDifficultyChange(d) },
        }, [d[0].toUpperCase() + d.slice(1)])
      )
    );
    actions.push(
      el('button', {
        type: 'button',
        className: 'arcade-launch-btn arcade-launch-primary',
        on: { click: () => opts.onLaunch(game.key, 'ai', diff) },
      }, ['🤖 Play vs AI']),
      diffPills
    );
  }

  if (modes.includes('solo')) {
    actions.push(
      el('button', {
        type: 'button',
        className: 'arcade-launch-btn arcade-launch-primary',
        on: { click: () => opts.onLaunch(game.key, 'solo', diff) },
      }, ['▶ Play Solo'])
    );
  }

  if (modes.includes('local2p')) {
    actions.push(
      el('button', {
        type: 'button',
        className: 'arcade-launch-btn arcade-launch-secondary',
        on: { click: () => opts.onLaunch(game.key, 'local2p', diff) },
      }, ['👥 2P Local'])
    );
  }

  const statSummary = stats && stats.played > 0
    ? `${stats.played} played${stats.bestScore > 0 ? ` • Best ${stats.bestScore.toLocaleString()}` : ''}${stats.wins ? ` • ${stats.wins}W` : ''}`
    : 'Ready to play offline or online';

  return el('div', { className: 'arcade-launchpad' }, [
    el('div', { className: 'arcade-launchpad-head' }, [
      el('span', { className: 'arcade-launchpad-icon' }, [game.icon]),
      el('div', { className: 'arcade-launchpad-text' }, [
        el('div', { className: 'arcade-launchpad-title' }, [game.name]),
        el('div', { className: 'arcade-launchpad-controls' }, [game.controls || game.description]),
      ]),
      el('span', { className: 'arcade-launchpad-stats' }, [statSummary]),
    ]),
    el('div', { className: 'arcade-launchpad-actions' }, actions),
  ]);
}

/**
 * Build a peer list for inviting opponents.
 * @param {Map} peers — peerId → { name, channel }
 * @param {function} onInvite — (peerId) => void
 * @returns {HTMLElement}
 */
export function buildPeerList(peers, onInvite) {
  if (!peers || peers.size === 0) {
    return el('div', { className: 'arcade-no-peers' }, [
      el('p', {}, ['No peers connected.']),
      el('p', { className: 'arcade-hint' }, [
        'Open this sheet on another device to play together!',
      ]),
    ]);
  }

  const list = el('div', { className: 'arcade-peer-list' }, []);
  for (const [peerId, info] of peers) {
    const lockEl = info.protected
      ? el('span', { className: 'arcade-peer-lock', title: 'Password-protected session' }, ['🔒'])
      : null;
    const children = [
      el('span', { className: 'arcade-peer-name' }, [info.name || 'Peer']),
      el('span', { className: 'arcade-peer-channel' }, [
        info.channel === 'rtc' ? '🟢' : '🟡',
      ]),
      el('button', {
        type: 'button',
        className: 'arcade-invite-btn',
        on: { click: () => onInvite(peerId) },
      }, ['Invite']),
    ];
    if (lockEl) children.unshift(lockEl);
    const peerCard = el('div', {
      className: `arcade-peer-card${info.protected ? ' arcade-peer-protected' : ''}`,
      dataset: { peerId },
    }, children);
    list.append(peerCard);
  }
  return list;
}

/**
 * Build match history rows from sheet data.
 * @param {string[][]} rows — sheet rows
 * @param {Object} cols — column indices
 * @returns {HTMLElement}
 */
export function buildMatchHistory(rows, cols) {
  if (!rows || rows.length === 0) {
    return el('div', { className: 'arcade-no-history' }, [
      'No matches played yet.',
    ]);
  }

  const table = el('div', { className: 'arcade-history' }, []);
  const header = el('div', { className: 'arcade-history-row arcade-history-header' }, [
    el('span', {}, ['Game']),
    el('span', {}, ['Player 1']),
    el('span', {}, ['Player 2']),
    el('span', {}, ['Score']),
    el('span', {}, ['Result']),
  ]);
  table.append(header);

  for (const row of rows) {
    const game = (row[cols.game] || '').trim();
    const p1 = (row[cols.player1] || '').trim();
    const p2 = (row[cols.player2] || '').trim();
    const score = (row[cols.score] || '').trim();
    const status = (row[cols.status] || '').trim();
    const statusSlug = status.toLowerCase().replace(/[^a-z0-9]+/g, '-');

    const rowEl = el('div', { className: 'arcade-history-row' }, [
      el('span', { className: 'arcade-history-game' }, [game]),
      el('span', {}, [p1]),
      el('span', {}, [p2]),
      el('span', { className: 'arcade-history-score' }, [score]),
      el('span', { className: `arcade-history-status arcade-status-${statusSlug}` }, [status]),
    ]);
    table.append(rowEl);
  }

  return table;
}
