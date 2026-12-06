/* ============================================================
   arcade/stats.js — Local personal-best & W/L/D stats storage
   ============================================================ */

const STATS_KEY = 'waymark_arcade_stats';

function readStore() {
  try {
    const raw = localStorage.getItem(STATS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeStore(data) {
  try {
    localStorage.setItem(STATS_KEY, JSON.stringify(data));
  } catch { /* ignore storage quota / privacy mode errors */ }
}

/**
 * Get stats dictionary for all played games.
 * @returns {Record<string, Object>}
 */
export function getAllStats() {
  return readStore();
}

/**
 * Get stats for a single game.
 * @param {string} gameKey
 * @returns {{ played: number, wins: number, losses: number, draws: number, bestScore: number, lastPlayed: string }}
 */
export function getGameStats(gameKey) {
  const all = readStore();
  return all[gameKey] || {
    played: 0,
    wins: 0,
    losses: 0,
    draws: 0,
    bestScore: 0,
    lastPlayed: '',
  };
}

/**
 * Record a completed match / run and return updated stats.
 * @param {string} gameKey
 * @param {{ score?: number, outcome?: 'win'|'loss'|'draw'|'complete' }} result
 * @returns {{ isNewBest: boolean, stats: Object }}
 */
export function recordGameResult(gameKey, result = {}) {
  if (!gameKey) return { isNewBest: false, stats: getGameStats('') };
  const all = readStore();
  const prev = all[gameKey] || {
    played: 0,
    wins: 0,
    losses: 0,
    draws: 0,
    bestScore: 0,
    lastPlayed: '',
  };

  const score = typeof result.score === 'number' && Number.isFinite(result.score) ? result.score : 0;
  const isNewBest = score > 0 && score > (prev.bestScore || 0);

  const next = {
    played: (prev.played || 0) + 1,
    wins: (prev.wins || 0) + (result.outcome === 'win' ? 1 : 0),
    losses: (prev.losses || 0) + (result.outcome === 'loss' ? 1 : 0),
    draws: (prev.draws || 0) + (result.outcome === 'draw' ? 1 : 0),
    bestScore: Math.max(prev.bestScore || 0, score),
    lastPlayed: new Date().toISOString().slice(0, 10),
  };

  all[gameKey] = next;
  writeStore(all);
  return { isNewBest, stats: next };
}
