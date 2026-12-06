/* ============================================================
   arcade/games/checkers.js — Checkers 2.0
   Fixes pieceColor bug (local checkersColor), adds Alpha-Beta AI
   with multi-jump search, 3D disc rendering, mandatory jump pulse & SFX.
   ============================================================ */

import { registerGame } from '../engine.js';
import {
  VIRTUAL_W, VIRTUAL_H, drawRect, drawCircle, drawGradientRect,
  drawText, strokeCircle, strokeRect, drawRoundRect, strokeRoundRect,
  drawShadowText,
} from '../renderer.js';
import { consumeClick, getMousePos } from '../input.js';
import { MSG, encodeMove, encodeMoveAck, decodeMessage } from '../net.js';
import { playMove, playCapture, playPromote, playSelect, playWin, playLose } from '../sfx.js';

/* ---------- Constants ---------- */

const EMPTY  = 0;
const W_MAN  = 1;
const W_KING = 2;
const B_MAN  = 3;
const B_KING = 4;

const SQ = 38;
const BOARD_X = (VIRTUAL_W - SQ * 8) / 2;
const BOARD_Y = (VIRTUAL_H - SQ * 8) / 2;

function isWhite(p) { return p === W_MAN || p === W_KING; }
function isBlack(p) { return p === B_MAN || p === B_KING; }
function isKing(p) { return p === W_KING || p === B_KING; }

/**
 * Return 0 for white, 1 for black, -1 for EMPTY.
 * (Fixes bug where common.js chess bitflag helper treated 3 and 4 as white.)
 */
export function checkersColor(p) {
  if (p === W_MAN || p === W_KING) return 0;
  if (p === B_MAN || p === B_KING) return 1;
  return -1;
}

/* ---------- Board Setup ---------- */

function sqToRC(sqIdx) {
  const r = sqIdx >> 2;
  const c = (sqIdx & 3) * 2 + (r % 2 === 0 ? 1 : 0);
  return { r, c };
}

function rcToSq(r, c) {
  if ((r + c) % 2 === 0) return -1;
  return (r * 4) + Math.floor(c / 2);
}

function initialBoard() {
  const b = new Uint8Array(32);
  for (let i = 0; i < 12; i++) b[i] = B_MAN;
  for (let i = 20; i < 32; i++) b[i] = W_MAN;
  return b;
}

function cloneBoard(b) { return new Uint8Array(b); }

/* ---------- Move Generation ---------- */

function getJumps(board, sqIdx, color) {
  const jumps = [];
  const p = board[sqIdx];
  const { r, c } = sqToRC(sqIdx);
  const dirs = isKing(p)
    ? [[-1, -1], [-1, 1], [1, -1], [1, 1]]
    : color === 0
      ? [[-1, -1], [-1, 1]]
      : [[1, -1], [1, 1]];

  for (const [dr, dc] of dirs) {
    const mr = r + dr, mc = c + dc;
    const lr = r + dr * 2, lc = c + dc * 2;
    if (lr < 0 || lr > 7 || lc < 0 || lc > 7) continue;
    const midSq = rcToSq(mr, mc);
    const landSq = rcToSq(lr, lc);
    if (midSq < 0 || landSq < 0) continue;
    const mid = board[midSq];
    if (mid === EMPTY || checkersColor(mid) === color) continue;
    if (board[landSq] !== EMPTY) continue;
    jumps.push({ from: sqIdx, to: landSq, captured: midSq });
  }
  return jumps;
}

function getSimpleMoves(board, sqIdx, color) {
  const moves = [];
  const p = board[sqIdx];
  const { r, c } = sqToRC(sqIdx);
  const dirs = isKing(p)
    ? [[-1, -1], [-1, 1], [1, -1], [1, 1]]
    : color === 0
      ? [[-1, -1], [-1, 1]]
      : [[1, -1], [1, 1]];

  for (const [dr, dc] of dirs) {
    const nr = r + dr, nc = c + dc;
    if (nr < 0 || nr > 7 || nc < 0 || nc > 7) continue;
    const destSq = rcToSq(nr, nc);
    if (destSq < 0 || board[destSq] !== EMPTY) continue;
    moves.push({ from: sqIdx, to: destSq });
  }
  return moves;
}

function getMultiJumps(board, sqIdx, color) {
  const chains = [];

  function search(b, currentSq, chain) {
    const jumps = getJumps(b, currentSq, color);
    if (jumps.length === 0) {
      if (chain.length > 0) chains.push([...chain]);
      return;
    }
    for (const jump of jumps) {
      if (chain.some(j => j.captured === jump.captured)) continue;
      const nb = cloneBoard(b);
      nb[jump.to] = nb[jump.from];
      nb[jump.from] = EMPTY;
      nb[jump.captured] = EMPTY;
      chain.push(jump);
      search(nb, jump.to, chain);
      chain.pop();
    }
  }

  const jumps = getJumps(board, sqIdx, color);
  for (const jump of jumps) {
    const nb = cloneBoard(board);
    nb[jump.to] = nb[jump.from];
    nb[jump.from] = EMPTY;
    nb[jump.captured] = EMPTY;
    search(nb, jump.to, [jump]);
  }

  return chains;
}

export function generateMoves(board, color) {
  const jumpChains = [];
  for (let i = 0; i < 32; i++) {
    if (board[i] === EMPTY || checkersColor(board[i]) !== color) continue;
    const chains = getMultiJumps(board, i, color);
    for (const ch of chains) jumpChains.push(ch);
  }
  if (jumpChains.length > 0) return jumpChains;

  const simpleChains = [];
  for (let i = 0; i < 32; i++) {
    if (board[i] === EMPTY || checkersColor(board[i]) !== color) continue;
    const moves = getSimpleMoves(board, i, color);
    for (const m of moves) simpleChains.push([m]);
  }
  return simpleChains;
}

/* ---------- Move Application ---------- */

function applyMoveChain(board, chain) {
  let promoted = false;
  for (const move of chain) {
    board[move.to] = board[move.from];
    board[move.from] = EMPTY;
    if (move.captured !== undefined) board[move.captured] = EMPTY;
  }
  const last = chain[chain.length - 1];
  const { r } = sqToRC(last.to);
  if (board[last.to] === W_MAN && r === 0) { board[last.to] = W_KING; promoted = true; }
  if (board[last.to] === B_MAN && r === 7) { board[last.to] = B_KING; promoted = true; }
  return promoted;
}

/* ---------- Alpha-Beta AI ---------- */

function evaluateBoard(board) {
  let score = 0;
  for (let i = 0; i < 32; i++) {
    const p = board[i];
    if (p === EMPTY) continue;
    const { r, c } = sqToRC(i);
    const centerBonus = (c >= 2 && c <= 5) ? 6 : 0;
    if (p === W_MAN) score += 100 + (7 - r) * 5 + centerBonus;
    else if (p === W_KING) score += 175 + centerBonus * 2;
    else if (p === B_MAN) score -= 100 + r * 5 + centerBonus;
    else if (p === B_KING) score -= 175 + centerBonus * 2;
  }
  return score;
}

function minimax(board, depth, alpha, beta, maximizing) {
  const color = maximizing ? 0 : 1;
  const chains = generateMoves(board, color);
  if (chains.length === 0) return maximizing ? -10000 - depth : 10000 + depth;
  if (depth === 0) return evaluateBoard(board);

  if (maximizing) {
    let best = -Infinity;
    for (const ch of chains) {
      const nb = cloneBoard(board);
      applyMoveChain(nb, ch);
      const val = minimax(nb, depth - 1, alpha, beta, false);
      if (val > best) best = val;
      if (best > alpha) alpha = best;
      if (beta <= alpha) break;
    }
    return best;
  }
  let best = Infinity;
  for (const ch of chains) {
    const nb = cloneBoard(board);
    applyMoveChain(nb, ch);
    const val = minimax(nb, depth - 1, alpha, beta, true);
    if (val < best) best = val;
    if (best < beta) beta = best;
    if (beta <= alpha) break;
  }
  return best;
}

function pickAIChain(gs, difficulty) {
  const chains = generateMoves(gs.board, 1);
  if (chains.length === 0) return null;
  if (chains.length === 1) return chains[0];

  const depth = difficulty === 'easy' ? 2 : difficulty === 'medium' ? 4 : 6;
  let bestScore = Infinity;
  let bestChains = [];

  for (const ch of chains) {
    const nb = cloneBoard(gs.board);
    applyMoveChain(nb, ch);
    let score = minimax(nb, depth - 1, -Infinity, Infinity, true);
    if (difficulty === 'easy') score += (Math.random() - 0.5) * 80;
    if (score < bestScore) {
      bestScore = score;
      bestChains = [ch];
    } else if (score === bestScore) {
      bestChains.push(ch);
    }
  }
  return bestChains[Math.floor(Math.random() * bestChains.length)];
}

/* ---------- Game State ---------- */

function createGameState() {
  return {
    board: initialBoard(),
    turn: 0,
    selected: -1,
    legalMoves: [],
    jumpChains: [],
    lastMove: null,
    status: 'playing',
    moveSeq: 0,
    whiteCount: 12,
    blackCount: 12,
    whiteKings: 0,
    blackKings: 0,
    aiDelay: 0,
    anim: null,
    pulseTick: 0,
  };
}

function countPieces(board) {
  let w = 0, b = 0, wk = 0, bk = 0;
  for (let i = 0; i < 32; i++) {
    if (board[i] === W_MAN) w++;
    else if (board[i] === W_KING) { w++; wk++; }
    else if (board[i] === B_MAN) b++;
    else if (board[i] === B_KING) { b++; bk++; }
  }
  return { w, b, wk, bk };
}

function updateStatus(ctx, gs) {
  const { w, b, wk, bk } = countPieces(gs.board);
  gs.whiteCount = w;
  gs.blackCount = b;
  gs.whiteKings = wk;
  gs.blackKings = bk;
  if (w === 0) { gs.status = 'win-black'; onFinish(ctx, gs); return; }
  if (b === 0) { gs.status = 'win-white'; onFinish(ctx, gs); return; }
  const chains = generateMoves(gs.board, gs.turn);
  if (chains.length === 0) {
    gs.status = gs.turn === 0 ? 'win-black' : 'win-white';
    onFinish(ctx, gs);
    return;
  }
  gs.status = 'playing';
}

function onFinish(ctx, gs) {
  const winnerIdx = gs.status === 'win-white' ? 0 : 1;
  if (winnerIdx === ctx.localPlayerId) { playWin(); ctx.fx?.confetti(); }
  else playLose();
  notifyEnd(ctx, gs);
}

function notifyEnd(ctx, gs) {
  if (ctx._endNotified || !ctx.onGameEnd) return;
  ctx._endNotified = true;
  const winnerIdx = gs.status === 'win-white' ? 0 : 1;
  const oppLabel = ctx.mode === 'ai' ? `AI (${ctx.aiDifficulty || 'medium'})` : (ctx.mode === 'local2p' ? 'Black' : 'Opponent');
  const winName = winnerIdx === 0 ? 'White' : oppLabel;
  const localWon = winnerIdx === ctx.localPlayerId;
  ctx.onGameEnd({
    gameName: 'Checkers',
    winner: winName,
    outcome: ctx.mode === 'local2p' ? 'complete' : (localWon ? 'win' : 'loss'),
    score: localWon ? (12 - (winnerIdx === 0 ? gs.blackCount : gs.whiteCount)) * 50 : 40,
    scoreText: `${12 - gs.blackCount}-${12 - gs.whiteCount}`,
    summary: `${winName} wins the match!`,
  });
}

/* ---------- Rendering ---------- */

const LIGHT_SQ = '#e9d5b5';
const DARK_SQ = '#7c4d2b';
const SELECT_COLOR = 'rgba(250, 204, 21, 0.45)';
const MOVE_DOT = 'rgba(34, 197, 94, 0.72)';
const LAST_MOVE_COLOR = 'rgba(132, 204, 22, 0.34)';

function renderSidePanels(ctx, gs) {
  const leftX = 10;
  const rightX = BOARD_X + SQ * 8 + 10;
  const sideW = BOARD_X - 20;

  drawRoundRect(leftX, BOARD_Y, sideW, SQ * 8, 8, 'rgba(15,23,42,0.72)');
  strokeRoundRect(leftX, BOARD_Y, sideW, SQ * 8, 8, 'rgba(148,163,184,0.2)', 1);

  const oppName = ctx.mode === 'ai' ? `AI (${ctx.aiDifficulty || 'medium'})` : 'Black';
  drawRoundRect(leftX + 8, BOARD_Y + 12, sideW - 16, 70, 6, gs.turn === 1 ? 'rgba(245,158,11,0.16)' : 'rgba(30,41,59,0.7)');
  drawText(`● ${oppName}`, leftX + 14, BOARD_Y + 32, { size: 11, color: '#f8fafc', bold: true });
  drawText(`Pieces: ${gs.blackCount}  Kings: ${gs.blackKings}`, leftX + 14, BOARD_Y + 52, { size: 10, color: '#cbd5e1' });
  drawText(`Captured: ${12 - gs.whiteCount}`, leftX + 14, BOARD_Y + 69, { size: 10, color: '#94a3b8' });

  const p1Name = ctx.mode === 'ai' ? 'You (White)' : 'White';
  drawRoundRect(leftX + 8, BOARD_Y + SQ * 8 - 82, sideW - 16, 70, 6, gs.turn === 0 ? 'rgba(245,158,11,0.16)' : 'rgba(30,41,59,0.7)');
  drawText(`○ ${p1Name}`, leftX + 14, BOARD_Y + SQ * 8 - 62, { size: 11, color: '#f8fafc', bold: true });
  drawText(`Pieces: ${gs.whiteCount}  Kings: ${gs.whiteKings}`, leftX + 14, BOARD_Y + SQ * 8 - 42, { size: 10, color: '#cbd5e1' });
  drawText(`Captured: ${12 - gs.blackCount}`, leftX + 14, BOARD_Y + SQ * 8 - 25, { size: 10, color: '#94a3b8' });

  drawRoundRect(rightX, BOARD_Y, sideW, SQ * 8, 8, 'rgba(15,23,42,0.72)');
  strokeRoundRect(rightX, BOARD_Y, sideW, SQ * 8, 8, 'rgba(148,163,184,0.2)', 1);
  const turnLabel = gs.status === 'win-white'
    ? 'White Wins!'
    : gs.status === 'win-black'
      ? 'Black Wins!'
      : (gs.turn === 0 ? 'White to Move' : 'Black to Move');
  drawShadowText(turnLabel, rightX + sideW / 2, BOARD_Y + 32, { size: 12, align: 'center', color: '#fde047', bold: true });
  drawText('Mandatory Jump:', rightX + sideW / 2, BOARD_Y + 70, { size: 10, align: 'center', color: '#94a3b8' });
  const hasJump = gs.status === 'playing' && generateMoves(gs.board, gs.turn).some(ch => ch[0].captured !== undefined);
  drawText(hasJump ? 'ACTIVE (Gold Ring)' : 'None', rightX + sideW / 2, BOARD_Y + 86, {
    size: 10, align: 'center', color: hasJump ? '#fbbf24' : '#64748b', bold: hasJump,
  });
  drawText('Click piece then', rightX + sideW / 2, BOARD_Y + SQ * 8 - 34, { size: 9, align: 'center', color: '#64748b' });
  drawText('green dot to move', rightX + sideW / 2, BOARD_Y + SQ * 8 - 20, { size: 9, align: 'center', color: '#64748b' });
}

function renderBoard(ctx) {
  const gs = ctx.state;
  gs.pulseTick = (gs.pulseTick + 1) % 60;
  const solo = !ctx.net;
  const flipped = !solo && ctx.localPlayerId === 1;
  const mouse = getMousePos();

  drawGradientRect(0, 0, VIRTUAL_W, VIRTUAL_H, '#111827', '#1f2937');
  drawRoundRect(BOARD_X - 8, BOARD_Y - 8, SQ * 8 + 16, SQ * 8 + 16, 8, '#3f1d0d');
  strokeRoundRect(BOARD_X - 8, BOARD_Y - 8, SQ * 8 + 16, SQ * 8 + 16, 8, '#92400e', 2);

  const hoverCol = Math.floor((mouse.x - BOARD_X) / SQ);
  const hoverRow = Math.floor((mouse.y - BOARD_Y) / SQ);
  let hoverSq = -1;
  if (hoverCol >= 0 && hoverCol < 8 && hoverRow >= 0 && hoverRow < 8) {
    const hr = flipped ? 7 - hoverRow : hoverRow;
    const hc = flipped ? 7 - hoverCol : hoverCol;
    hoverSq = rcToSq(hr, hc);
  }

  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const dr = flipped ? 7 - r : r;
      const dc = flipped ? 7 - c : c;
      const x = BOARD_X + dc * SQ;
      const y = BOARD_Y + dr * SQ;
      const isDark = (r + c) % 2 === 1;
      drawRect(x, y, SQ, SQ, isDark ? DARK_SQ : LIGHT_SQ);
      if (!isDark) continue;

      const s = rcToSq(r, c);
      if (s < 0) continue;
      if (gs.lastMove && (gs.lastMove.from === s || gs.lastMove.to === s)) {
        drawRect(x, y, SQ, SQ, LAST_MOVE_COLOR);
      }
      if (gs.selected === s) {
        drawRect(x, y, SQ, SQ, SELECT_COLOR);
      } else if (hoverSq === s) {
        strokeRect(x + 1, y + 1, SQ - 2, SQ - 2, 'rgba(255,255,255,0.4)', 1.5);
      }
    }
  }

  const mandatoryJumpers = new Set();
  if (gs.status === 'playing' && (solo ? (ctx.mode !== 'ai' || gs.turn === 0) : gs.turn === ctx.localPlayerId)) {
    for (let i = 0; i < 32; i++) {
      if (checkersColor(gs.board[i]) === gs.turn && getJumps(gs.board, i, gs.turn).length > 0) {
        mandatoryJumpers.add(i);
      }
    }
  }

  const destinations = new Set();
  for (const m of gs.legalMoves) destinations.add(m.to);
  for (const chain of gs.jumpChains) {
    if (chain.length > 0) destinations.add(chain[0].to);
  }
  for (const dest of destinations) {
    const { r, c } = sqToRC(dest);
    const dr = flipped ? 7 - r : r;
    const dc = flipped ? 7 - c : c;
    const x = BOARD_X + dc * SQ + SQ / 2;
    const y = BOARD_Y + dr * SQ + SQ / 2;
    drawCircle(x, y, 6.5, MOVE_DOT);
    strokeCircle(x, y, 9.5, 'rgba(74,222,128,0.6)', 1.5);
  }

  if (gs.anim && gs.anim.t < 1) {
    gs.anim.t = Math.min(1, gs.anim.t + 0.18);
  }

  for (let i = 0; i < 32; i++) {
    const p = gs.board[i];
    if (p === EMPTY) continue;
    const rcPos = sqToRC(i);
    let dr = flipped ? 7 - rcPos.r : rcPos.r;
    let dc = flipped ? 7 - rcPos.c : rcPos.c;
    if (gs.anim && gs.anim.t < 1 && gs.anim.to === i) {
      const fr = sqToRC(gs.anim.from);
      const fdr = flipped ? 7 - fr.r : fr.r;
      const fdc = flipped ? 7 - fr.c : fr.c;
      const ease = 1 - Math.pow(1 - gs.anim.t, 2);
      dr = fdr + (dr - fdr) * ease;
      dc = fdc + (dc - fdc) * ease;
    }
    const x = BOARD_X + dc * SQ + SQ / 2;
    const y = BOARD_Y + dr * SQ + SQ / 2;
    const rad = SQ / 2 - 4;

    if (mandatoryJumpers.has(i)) {
      const pulse = 0.5 + 0.5 * Math.sin(gs.pulseTick * 0.2);
      strokeCircle(x, y, rad + 2.5, `rgba(251,191,36,${(0.45 + pulse * 0.5).toFixed(2)})`, 2);
    }

    drawCircle(x, y + 2, rad, 'rgba(0,0,0,0.35)');
    const fill = isWhite(p) ? '#f8fafc' : '#1e293b';
    const rim = isWhite(p) ? '#cbd5e1' : '#0f172a';
    const inner = isWhite(p) ? '#e2e8f0' : '#334155';
    drawCircle(x, y, rad, fill);
    strokeCircle(x, y, rad, rim, 2);
    strokeCircle(x, y, rad - 4, inner, 1.5);

    if (isKing(p)) {
      drawText('♛', x, y + 1, {
        size: 17, align: 'center', baseline: 'middle',
        color: isWhite(p) ? '#b45309' : '#fbbf24',
        font: 'serif',
      });
    }
  }

  renderSidePanels(ctx, gs);
  if (ctx.fx) ctx.fx.render();

  if (ctx.userPaused) {
    drawRect(0, 0, VIRTUAL_W, VIRTUAL_H, 'rgba(2,6,23,0.6)');
    drawShadowText('PAUSED', VIRTUAL_W / 2, VIRTUAL_H / 2, { size: 28, align: 'center', baseline: 'middle', color: '#f8fafc', bold: true });
  }
}

/* ---------- Click & AI Update ---------- */

function handleUpdate(ctx) {
  const gs = ctx.state;
  if (ctx.fx) ctx.fx.update();
  if (gs.status !== 'playing') {
    notifyEnd(ctx, gs);
    return;
  }

  if (!ctx.net && ctx.mode === 'ai' && gs.turn === 1) {
    consumeClick();
    if (gs.aiDelay <= 0) { gs.aiDelay = 8; return; }
    gs.aiDelay--;
    if (gs.aiDelay === 0) {
      const chain = pickAIChain(gs, ctx.aiDifficulty || 'medium');
      if (chain) executeAndSend(ctx, chain);
    }
    return;
  }

  if (!consumeClick()) return;
  const solo = !ctx.net;
  if (!solo && gs.turn !== ctx.localPlayerId) return;

  const mouse = getMousePos();
  const flipped = !solo && ctx.localPlayerId === 1;

  const boardCol = Math.floor((mouse.x - BOARD_X) / SQ);
  const boardRow = Math.floor((mouse.y - BOARD_Y) / SQ);
  if (boardCol < 0 || boardCol > 7 || boardRow < 0 || boardRow > 7) {
    gs.selected = -1;
    gs.legalMoves = [];
    gs.jumpChains = [];
    return;
  }

  const r = flipped ? 7 - boardRow : boardRow;
  const c = flipped ? 7 - boardCol : boardCol;
  if ((r + c) % 2 === 0) return;
  const clickSq = rcToSq(r, c);
  if (clickSq < 0) return;

  const simpleMove = gs.legalMoves.find(m => m.to === clickSq);
  if (simpleMove) {
    executeAndSend(ctx, [simpleMove]);
    return;
  }

  const jumpChain = gs.jumpChains.find(chain => chain.length > 0 && chain[0].to === clickSq);
  if (jumpChain) {
    executeAndSend(ctx, jumpChain);
    return;
  }

  const p = gs.board[clickSq];
  if (p !== EMPTY && (solo ? checkersColor(p) === gs.turn : checkersColor(p) === ctx.localPlayerId)) {
    const allColorMoves = generateMoves(gs.board, gs.turn);
    const matching = allColorMoves.filter(ch => ch[0].from === clickSq);
    if (matching.length === 0) {
      gs.selected = -1;
      gs.legalMoves = [];
      gs.jumpChains = [];
      return;
    }
    gs.selected = clickSq;
    playSelect();
    if (matching[0][0].captured !== undefined) {
      gs.legalMoves = [];
      gs.jumpChains = matching;
    } else {
      gs.jumpChains = [];
      gs.legalMoves = matching.map(ch => ch[0]);
    }
  } else {
    gs.selected = -1;
    gs.legalMoves = [];
    gs.jumpChains = [];
  }
}

function executeAndSend(ctx, moveChain) {
  const gs = ctx.state;
  const hadCapture = moveChain.some(m => m.captured !== undefined);
  const promoted = applyMoveChain(gs.board, moveChain);
  const from = moveChain[0].from;
  const to = moveChain[moveChain.length - 1].to;
  gs.lastMove = { from, to };
  gs.anim = { from, to, t: 0 };

  gs.turn = 1 - gs.turn;
  gs.selected = -1;
  gs.legalMoves = [];
  gs.jumpChains = [];
  updateStatus(ctx, gs);

  if (promoted) playPromote();
  else if (hadCapture) playCapture();
  else playMove();

  if (ctx.net) {
    const payload = new Uint8Array(1 + moveChain.length * 3);
    payload[0] = moveChain.length;
    for (let i = 0; i < moveChain.length; i++) {
      payload[1 + i * 3] = moveChain[i].from;
      payload[2 + i * 3] = moveChain[i].to;
      payload[3 + i * 3] = moveChain[i].captured !== undefined ? moveChain[i].captured : 255;
    }
    ctx.net.sendReliable(encodeMove(gs.moveSeq++, payload));
  }
}

/* ---------- Network Receive ---------- */

function onRemoteMove(ctx, buffer) {
  const msg = decodeMessage(buffer);
  if (msg.type !== MSG.MOVE) return;

  const gs = ctx.state;
  const p = msg.payload;
  const chainLen = p[0];
  const chain = [];
  for (let i = 0; i < chainLen; i++) {
    chain.push({
      from: p[1 + i * 3],
      to: p[2 + i * 3],
      captured: p[3 + i * 3] === 255 ? undefined : p[3 + i * 3],
    });
  }

  const legal = generateMoves(gs.board, gs.turn);
  const match = legal.find(lc =>
    lc.length === chain.length &&
    lc.every((m, idx) => m.from === chain[idx].from && m.to === chain[idx].to)
  );
  if (!match) return;

  const hadCapture = match.some(m => m.captured !== undefined);
  const promoted = applyMoveChain(gs.board, match);
  const from = match[0].from;
  const to = match[match.length - 1].to;
  gs.lastMove = { from, to };
  gs.anim = { from, to, t: 0 };

  gs.turn = 1 - gs.turn;
  updateStatus(ctx, gs);
  if (promoted) playPromote();
  else if (hadCapture) playCapture();
  else playMove();

  if (ctx.net) ctx.net.sendReliable(encodeMoveAck(msg.seq));
}

/* ---------- Registration ---------- */

registerGame({
  key: 'checkers',
  name: 'Checkers',
  description: 'Classic checkers with mandatory multi-jumps, kings & smart AI',
  icon: '⛀',
  category: 'board',
  accent: '#d97706',
  maxPlayers: 2,
  tickRate: 30,
  netModel: 'lockstep',
  modes: ['ai', 'local2p', 'online'],
  inputSchema: ['click'],
  touchMode: 'none',
  controls: 'Click piece & green destination dot',

  init(ctx) {
    ctx.state = createGameState();
  },

  update(ctx) {
    handleUpdate(ctx);
  },

  render(ctx) {
    renderBoard(ctx);
  },

  serialize(ctx) {
    const gs = ctx.state;
    const data = new Uint8Array(34);
    data.set(gs.board, 0);
    data[32] = gs.turn;
    data[33] = (gs.status === 'playing' ? 0 : gs.status === 'win-white' ? 1 : 2);
    return data;
  },

  deserialize(ctx, data) {
    const gs = ctx.state;
    gs.board.set(data.subarray(0, 32));
    gs.turn = data[32];
    const s = data[33];
    gs.status = s === 0 ? 'playing' : s === 1 ? 'win-white' : 'win-black';
    const { w, b, wk, bk } = countPieces(gs.board);
    gs.whiteCount = w;
    gs.blackCount = b;
    gs.whiteKings = wk;
    gs.blackKings = bk;
  },

  cleanup(ctx) {
    ctx.state = null;
  },

  onNetMessage(ctx, buffer) {
    onRemoteMove(ctx, buffer);
  },
});

export default 'checkers';
