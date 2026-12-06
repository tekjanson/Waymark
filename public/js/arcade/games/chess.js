/* ============================================================
   arcade/games/chess.js — Chess 2.0: full rules, Alpha-Beta AI,
   captured material sidebars, move log, animations & SFX.
   ============================================================ */

import { pieceColor } from './common.js';
import { registerGame } from '../engine.js';
import {
  VIRTUAL_W, VIRTUAL_H, drawRect, drawCircle, drawGradientRect,
  drawText, strokeRect, drawRoundRect, strokeRoundRect, drawShadowText,
} from '../renderer.js';
import { consumeClick, getMousePos } from '../input.js';
import { MSG, encodeMove, encodeMoveAck, decodeMessage } from '../net.js';
import { playMove, playCapture, playCheck, playPromote, playWin, playLose, playSelect } from '../sfx.js';

/* ---------- Piece Constants ---------- */

const EMPTY  = 0x00;
const W_PAWN = 0x01; const W_KNIGHT = 0x02; const W_BISHOP = 0x03;
const W_ROOK = 0x04; const W_QUEEN  = 0x05; const W_KING   = 0x06;
const B_PAWN = 0x81; const B_KNIGHT = 0x82; const B_BISHOP = 0x83;
const B_ROOK = 0x84; const B_QUEEN  = 0x85; const B_KING   = 0x86;

const PIECE_CHARS = {
  [W_KING]: '♔', [W_QUEEN]: '♕', [W_ROOK]: '♖',
  [W_BISHOP]: '♗', [W_KNIGHT]: '♘', [W_PAWN]: '♙',
  [B_KING]: '♚', [B_QUEEN]: '♛', [B_ROOK]: '♜',
  [B_BISHOP]: '♝', [B_KNIGHT]: '♞', [B_PAWN]: '♟',
};

const PIECE_VALUES = [0, 100, 320, 330, 500, 900, 20000];

const PST_PAWN = [
  0,  0,  0,  0,  0,  0,  0,  0,
  50, 50, 50, 50, 50, 50, 50, 50,
  10, 10, 20, 30, 30, 20, 10, 10,
  5,  5, 10, 25, 25, 10,  5,  5,
  0,  0,  0, 20, 20,  0,  0,  0,
  5, -5,-10,  0,  0,-10, -5,  5,
  5, 10, 10,-20,-20, 10, 10,  5,
  0,  0,  0,  0,  0,  0,  0,  0,
];

const PST_KNIGHT = [
  -50,-40,-30,-30,-30,-30,-40,-50,
  -40,-20,  0,  0,  0,  0,-20,-40,
  -30,  0, 10, 15, 15, 10,  0,-30,
  -30,  5, 15, 20, 20, 15,  5,-30,
  -30,  0, 15, 20, 20, 15,  0,-30,
  -30,  5, 10, 15, 15, 10,  5,-30,
  -40,-20,  0,  5,  5,  0,-20,-40,
  -50,-40,-30,-30,-30,-30,-40,-50,
];

const PST_CENTER = [
  -20,-10,-10,-10,-10,-10,-10,-20,
  -10,  0,  0,  0,  0,  0,  0,-10,
  -10,  0,  5, 10, 10,  5,  0,-10,
  -10,  5,  5, 10, 10,  5,  5,-10,
  -10,  0, 10, 10, 10, 10,  0,-10,
  -10, 10, 10, 10, 10, 10, 10,-10,
  -10,  5,  0,  0,  0,  0,  5,-10,
  -20,-10,-10,-10,-10,-10,-10,-20,
];

function isWhite(p) { return p > 0 && p < 0x80; }
function isBlack(p) { return p >= 0x80; }
function pieceType(p) { return p & 0x0F; }

/* ---------- Board Layout ---------- */

const SQ = 38;
const BOARD_X = (VIRTUAL_W - SQ * 8) / 2;
const BOARD_Y = (VIRTUAL_H - SQ * 8) / 2;

/* ---------- Board Helpers ---------- */

function initialBoard() {
  const b = new Uint8Array(64);
  const backRow = [W_ROOK, W_KNIGHT, W_BISHOP, W_QUEEN, W_KING, W_BISHOP, W_KNIGHT, W_ROOK];
  for (let i = 0; i < 8; i++) {
    b[i] = backRow[i] | 0x80;
    b[8 + i] = B_PAWN;
    b[48 + i] = W_PAWN;
    b[56 + i] = backRow[i];
  }
  return b;
}

function rc(sqIdx) { return { r: sqIdx >> 3, c: sqIdx & 7 }; }
function sq(r, c) { return (r << 3) | c; }
function onBoard(r, c) { return r >= 0 && r < 8 && c >= 0 && c < 8; }
function cloneBoard(b) { return new Uint8Array(b); }

function sqName(sqIdx) {
  const { r, c } = rc(sqIdx);
  return 'abcdefgh'[c] + String(8 - r);
}

/* ---------- Move Generation ---------- */

function generateMoves(board, color, state) {
  const moves = [];
  const friendly = color === 0 ? isWhite : isBlack;
  const enemy = color === 0 ? isBlack : isWhite;
  const pawnDir = color === 0 ? -1 : 1;
  const pawnStart = color === 0 ? 6 : 1;
  const pawnPromo = color === 0 ? 0 : 7;

  for (let s = 0; s < 64; s++) {
    const p = board[s];
    if (!friendly(p)) continue;
    const { r, c } = rc(s);
    const t = pieceType(p);

    if (t === 1) {
      const fwd = sq(r + pawnDir, c);
      if (onBoard(r + pawnDir, c) && board[fwd] === EMPTY) {
        addPawnMove(moves, s, fwd, r + pawnDir, pawnPromo);
        if (r === pawnStart) {
          const fwd2 = sq(r + pawnDir * 2, c);
          if (board[fwd2] === EMPTY) moves.push({ from: s, to: fwd2, flag: 'double' });
        }
      }
      for (const dc of [-1, 1]) {
        const nc = c + dc;
        if (!onBoard(r + pawnDir, nc)) continue;
        const cap = sq(r + pawnDir, nc);
        if (enemy(board[cap])) addPawnMove(moves, s, cap, r + pawnDir, pawnPromo);
        if (state.enPassant === cap) moves.push({ from: s, to: cap, flag: 'ep' });
      }
    } else if (t === 2) {
      for (const [dr, dc] of [[-2,-1],[-2,1],[-1,-2],[-1,2],[1,-2],[1,2],[2,-1],[2,1]]) {
        const nr = r + dr, nc = c + dc;
        if (!onBoard(nr, nc)) continue;
        const dest = sq(nr, nc);
        if (!friendly(board[dest])) moves.push({ from: s, to: dest });
      }
    } else if (t === 3 || t === 4 || t === 5) {
      const dirs = t === 3
        ? [[-1,-1],[-1,1],[1,-1],[1,1]]
        : t === 4
          ? [[-1,0],[1,0],[0,-1],[0,1]]
          : [[-1,-1],[-1,0],[-1,1],[0,-1],[0,1],[1,-1],[1,0],[1,1]];
      for (const [dr, dc] of dirs) {
        let nr = r + dr, nc = c + dc;
        while (onBoard(nr, nc)) {
          const dest = sq(nr, nc);
          if (friendly(board[dest])) break;
          moves.push({ from: s, to: dest });
          if (enemy(board[dest])) break;
          nr += dr; nc += dc;
        }
      }
    } else if (t === 6) {
      for (const [dr, dc] of [[-1,-1],[-1,0],[-1,1],[0,-1],[0,1],[1,-1],[1,0],[1,1]]) {
        const nr = r + dr, nc = c + dc;
        if (!onBoard(nr, nc)) continue;
        const dest = sq(nr, nc);
        if (!friendly(board[dest])) moves.push({ from: s, to: dest });
      }
      if (color === 0) {
        if (state.castling[0] && board[61] === EMPTY && board[62] === EMPTY &&
            board[63] === W_ROOK && !isAttacked(board, 60, 1) &&
            !isAttacked(board, 61, 1) && !isAttacked(board, 62, 1)) {
          moves.push({ from: 60, to: 62, flag: 'castle-k' });
        }
        if (state.castling[1] && board[59] === EMPTY && board[58] === EMPTY &&
            board[57] === EMPTY && board[56] === W_ROOK && !isAttacked(board, 60, 1) &&
            !isAttacked(board, 59, 1) && !isAttacked(board, 58, 1)) {
          moves.push({ from: 60, to: 58, flag: 'castle-q' });
        }
      } else {
        if (state.castling[2] && board[5] === EMPTY && board[6] === EMPTY &&
            board[7] === B_ROOK && !isAttacked(board, 4, 0) &&
            !isAttacked(board, 5, 0) && !isAttacked(board, 6, 0)) {
          moves.push({ from: 4, to: 6, flag: 'castle-k' });
        }
        if (state.castling[3] && board[3] === EMPTY && board[2] === EMPTY &&
            board[1] === EMPTY && board[0] === B_ROOK && !isAttacked(board, 4, 0) &&
            !isAttacked(board, 3, 0) && !isAttacked(board, 2, 0)) {
          moves.push({ from: 4, to: 2, flag: 'castle-q' });
        }
      }
    }
  }

  return moves.filter(m => {
    const test = cloneBoard(board);
    applyMoveRaw(test, m);
    return !isInCheck(test, color);
  });
}

function addPawnMove(moves, from, to, toRow, promoRow) {
  if (toRow === promoRow) {
    for (const promo of ['q', 'r', 'b', 'n']) {
      moves.push({ from, to, flag: 'promo', promo });
    }
  } else {
    moves.push({ from, to });
  }
}

/* ---------- Board Logic ---------- */

function applyMoveRaw(board, move) {
  const p = board[move.from];
  board[move.to] = p;
  board[move.from] = EMPTY;

  if (move.flag === 'ep') {
    const capSq = move.to + (isWhite(p) ? 8 : -8);
    board[capSq] = EMPTY;
  } else if (move.flag === 'castle-k') {
    if (isWhite(p)) { board[61] = W_ROOK; board[63] = EMPTY; }
    else { board[5] = B_ROOK; board[7] = EMPTY; }
  } else if (move.flag === 'castle-q') {
    if (isWhite(p)) { board[59] = W_ROOK; board[56] = EMPTY; }
    else { board[3] = B_ROOK; board[0] = EMPTY; }
  } else if (move.flag === 'promo') {
    const color = isWhite(p) ? 0 : 0x80;
    const pieceMap = { q: 5, r: 4, b: 3, n: 2 };
    board[move.to] = color | pieceMap[move.promo];
  }
}

function applyMove(board, move, state) {
  const p = board[move.from];
  let captured = board[move.to];
  if (move.flag === 'ep') {
    captured = board[move.to + (isWhite(p) ? 8 : -8)];
  }

  const newCastling = [...state.castling];
  if (p === W_KING) { newCastling[0] = false; newCastling[1] = false; }
  if (p === B_KING) { newCastling[2] = false; newCastling[3] = false; }
  if (move.from === 63 || move.to === 63) newCastling[0] = false;
  if (move.from === 56 || move.to === 56) newCastling[1] = false;
  if (move.from === 7 || move.to === 7) newCastling[2] = false;
  if (move.from === 0 || move.to === 0) newCastling[3] = false;

  const ep = move.flag === 'double' ? (move.from + move.to) / 2 : -1;
  const wasCapture = captured !== EMPTY;

  applyMoveRaw(board, move);

  return {
    captured,
    castling: newCastling,
    enPassant: ep,
    halfMoves: (pieceType(p) === 1 || wasCapture) ? 0 : state.halfMoves + 1,
    fullMoves: state.turn === 1 ? state.fullMoves + 1 : state.fullMoves,
    turn: 1 - state.turn,
  };
}

/* ---------- Attack Detection ---------- */

function isAttacked(board, targetSq, byColor) {
  const { r: tr, c: tc } = rc(targetSq);
  const enemy = byColor === 0 ? isWhite : isBlack;

  for (const [dr, dc] of [[-2,-1],[-2,1],[-1,-2],[-1,2],[1,-2],[1,2],[2,-1],[2,1]]) {
    const nr = tr + dr, nc = tc + dc;
    if (onBoard(nr, nc)) {
      const p = board[sq(nr, nc)];
      if (enemy(p) && pieceType(p) === 2) return true;
    }
  }
  for (const [dr, dc] of [[-1,-1],[-1,0],[-1,1],[0,-1],[0,1],[1,-1],[1,0],[1,1]]) {
    const nr = tr + dr, nc = tc + dc;
    if (onBoard(nr, nc)) {
      const p = board[sq(nr, nc)];
      if (enemy(p) && pieceType(p) === 6) return true;
    }
  }
  const pawnDir = byColor === 0 ? 1 : -1;
  for (const dc of [-1, 1]) {
    const nr = tr + pawnDir, nc = tc + dc;
    if (onBoard(nr, nc)) {
      const p = board[sq(nr, nc)];
      if (enemy(p) && pieceType(p) === 1) return true;
    }
  }
  for (const [dr, dc] of [[-1,-1],[-1,1],[1,-1],[1,1]]) {
    let nr = tr + dr, nc = tc + dc;
    while (onBoard(nr, nc)) {
      const p = board[sq(nr, nc)];
      if (p !== EMPTY) {
        if (enemy(p) && (pieceType(p) === 3 || pieceType(p) === 5)) return true;
        break;
      }
      nr += dr; nc += dc;
    }
  }
  for (const [dr, dc] of [[-1,0],[1,0],[0,-1],[0,1]]) {
    let nr = tr + dr, nc = tc + dc;
    while (onBoard(nr, nc)) {
      const p = board[sq(nr, nc)];
      if (p !== EMPTY) {
        if (enemy(p) && (pieceType(p) === 4 || pieceType(p) === 5)) return true;
        break;
      }
      nr += dr; nc += dc;
    }
  }
  return false;
}

function findKing(board, color) {
  const king = color === 0 ? W_KING : B_KING;
  for (let i = 0; i < 64; i++) {
    if (board[i] === king) return i;
  }
  return -1;
}

function isInCheck(board, color) {
  const kingSq = findKing(board, color);
  if (kingSq === -1) return true;
  return isAttacked(board, kingSq, 1 - color);
}

/* ---------- Minimax + Alpha-Beta AI ---------- */

function evaluateBoard(board) {
  let score = 0;
  for (let i = 0; i < 64; i++) {
    const p = board[i];
    if (p === EMPTY) continue;
    const t = pieceType(p);
    const white = isWhite(p);
    const idx = white ? i : (7 - (i >> 3)) * 8 + (i & 7);
    let val = PIECE_VALUES[t];
    if (t === 1) val += PST_PAWN[idx];
    else if (t === 2) val += PST_KNIGHT[idx];
    else if (t === 3 || t === 4 || t === 5) val += PST_CENTER[idx];
    score += white ? val : -val;
  }
  return score;
}

function orderMoves(board, moves) {
  return moves.sort((a, b) => {
    const sa = (board[a.to] !== EMPTY ? PIECE_VALUES[pieceType(board[a.to])] : 0) + (a.flag === 'promo' ? 800 : 0);
    const sb = (board[b.to] !== EMPTY ? PIECE_VALUES[pieceType(board[b.to])] : 0) + (b.flag === 'promo' ? 800 : 0);
    return sb - sa;
  });
}

function minimax(board, state, depth, alpha, beta, maximizing) {
  const color = maximizing ? 0 : 1;
  const moves = orderMoves(board, generateMoves(board, color, state));

  if (moves.length === 0) {
    if (isInCheck(board, color)) return maximizing ? -30000 - depth : 30000 + depth;
    return 0;
  }
  if (depth === 0) return evaluateBoard(board);

  if (maximizing) {
    let best = -Infinity;
    for (const m of moves) {
      const nb = cloneBoard(board);
      const ns = applyMove(nb, m, state);
      const val = minimax(nb, ns, depth - 1, alpha, beta, false);
      if (val > best) best = val;
      if (best > alpha) alpha = best;
      if (beta <= alpha) break;
    }
    return best;
  }
  let best = Infinity;
  for (const m of moves) {
    const nb = cloneBoard(board);
    const ns = applyMove(nb, m, state);
    const val = minimax(nb, ns, depth - 1, alpha, beta, true);
    if (val < best) best = val;
    if (best < beta) beta = best;
    if (beta <= alpha) break;
  }
  return best;
}

function pickAIMove(gs, difficulty) {
  const moves = orderMoves(gs.board, generateMoves(gs.board, 1, gs));
  if (moves.length === 0) return null;

  const depth = difficulty === 'easy' ? 1 : difficulty === 'medium' ? 2 : 3;
  let bestScore = Infinity;
  let bestMoves = [];

  for (const m of moves) {
    const nb = cloneBoard(gs.board);
    const ns = applyMove(nb, m, gs);
    let score = minimax(nb, ns, depth - 1, -Infinity, Infinity, true);
    if (difficulty === 'easy') score += (Math.random() - 0.5) * 140;
    if (score < bestScore) {
      bestScore = score;
      bestMoves = [m];
    } else if (score === bestScore) {
      bestMoves.push(m);
    }
  }
  return bestMoves[Math.floor(Math.random() * bestMoves.length)];
}

/* ---------- Game State ---------- */

function createGameState() {
  return {
    board: initialBoard(),
    turn: 0,
    castling: [true, true, true, true],
    enPassant: -1,
    halfMoves: 0,
    fullMoves: 1,
    selected: -1,
    legalMoves: [],
    lastMove: null,
    status: 'playing',
    moveSeq: 0,
    waitingForAck: false,
    promoSquare: -1,
    promoFrom: -1,
    moveHistory: [],
    capturedByWhite: [],
    capturedByBlack: [],
    aiDelay: 0,
    anim: null,
  };
}

function formatMoveLabel(boardBefore, move) {
  const p = boardBefore[move.from];
  const t = pieceType(p);
  if (move.flag === 'castle-k') return 'O-O';
  if (move.flag === 'castle-q') return 'O-O-O';
  const letter = ['', '', 'N', 'B', 'R', 'Q', 'K'][t];
  const cap = boardBefore[move.to] !== EMPTY || move.flag === 'ep' ? 'x' : '-';
  const promo = move.flag === 'promo' ? '=' + move.promo.toUpperCase() : '';
  return `${letter}${sqName(move.from)}${cap}${sqName(move.to)}${promo}`;
}

function materialBalance(gs) {
  let w = 0, b = 0;
  for (let i = 0; i < 64; i++) {
    const p = gs.board[i];
    if (p === EMPTY) continue;
    const t = pieceType(p);
    if (t === 6) continue;
    const v = Math.round(PIECE_VALUES[t] / 100);
    if (isWhite(p)) w += v;
    else b += v;
  }
  return w - b;
}

/* ---------- Rendering ---------- */

const LIGHT_SQ = '#f3dec0';
const DARK_SQ = '#a67449';
const SELECT_COLOR = 'rgba(250, 204, 21, 0.5)';
const MOVE_DOT = 'rgba(15, 23, 42, 0.34)';
const LAST_MOVE = 'rgba(132, 204, 22, 0.38)';
const CHECK_COLOR = 'rgba(239, 68, 68, 0.6)';

function renderSidebars(ctx, gs) {
  const mat = materialBalance(gs);
  const leftX = 10;
  const rightX = BOARD_X + SQ * 8 + 10;
  const sideW = BOARD_X - 20;

  drawRoundRect(leftX, BOARD_Y, sideW, SQ * 8, 8, 'rgba(15,23,42,0.72)');
  strokeRoundRect(leftX, BOARD_Y, sideW, SQ * 8, 8, 'rgba(148,163,184,0.2)', 1);

  const p2Label = ctx.mode === 'ai' ? `AI (${ctx.aiDifficulty || 'medium'})` : 'Black';
  const bActive = gs.turn === 1 && (gs.status === 'playing' || gs.status === 'check');
  drawRoundRect(leftX + 8, BOARD_Y + 10, sideW - 16, 44, 6, bActive ? 'rgba(245,158,11,0.18)' : 'rgba(30,41,59,0.7)');
  drawText(`♚ ${p2Label}`, leftX + 14, BOARD_Y + 28, { size: 11, color: '#f8fafc', bold: true });
  if (mat < 0) drawText(`+${-mat}`, leftX + sideW - 14, BOARD_Y + 28, { size: 11, color: '#4ade80', align: 'right', bold: true });
  const bCaps = gs.capturedByBlack.map(c => PIECE_CHARS[c] || '').join('');
  drawText(bCaps || '—', leftX + 14, BOARD_Y + 46, { size: 11, color: '#cbd5e1', font: 'serif' });

  const p1Label = ctx.mode === 'ai' ? 'You (White)' : 'White';
  const wActive = gs.turn === 0 && (gs.status === 'playing' || gs.status === 'check');
  drawRoundRect(leftX + 8, BOARD_Y + SQ * 8 - 54, sideW - 16, 44, 6, wActive ? 'rgba(245,158,11,0.18)' : 'rgba(30,41,59,0.7)');
  drawText(`♔ ${p1Label}`, leftX + 14, BOARD_Y + SQ * 8 - 36, { size: 11, color: '#f8fafc', bold: true });
  if (mat > 0) drawText(`+${mat}`, leftX + sideW - 14, BOARD_Y + SQ * 8 - 36, { size: 11, color: '#4ade80', align: 'right', bold: true });
  const wCaps = gs.capturedByWhite.map(c => PIECE_CHARS[c] || '').join('');
  drawText(wCaps || '—', leftX + 14, BOARD_Y + SQ * 8 - 18, { size: 11, color: '#cbd5e1', font: 'serif' });

  const statusStr = gs.status === 'checkmate'
    ? 'Checkmate!'
    : gs.status === 'stalemate' || gs.status === 'draw'
      ? 'Draw'
      : gs.status === 'check'
        ? 'CHECK!'
        : (gs.turn === 0 ? 'White Turn' : 'Black Turn');
  const statusCol = gs.status === 'check' || gs.status === 'checkmate' ? '#fb7185' : '#fde047';
  drawShadowText(statusStr, leftX + sideW / 2, VIRTUAL_H / 2, { size: 13, align: 'center', baseline: 'middle', color: statusCol, bold: true });

  drawRoundRect(rightX, BOARD_Y, sideW, SQ * 8, 8, 'rgba(15,23,42,0.72)');
  strokeRoundRect(rightX, BOARD_Y, sideW, SQ * 8, 8, 'rgba(148,163,184,0.2)', 1);
  drawText(`MOVES (${gs.fullMoves})`, rightX + sideW / 2, BOARD_Y + 20, { size: 10, align: 'center', color: '#94a3b8', bold: true });
  drawRect(rightX + 10, BOARD_Y + 28, sideW - 20, 1, 'rgba(148,163,184,0.2)');

  const pairs = [];
  for (let i = 0; i < gs.moveHistory.length; i += 2) {
    const n = Math.floor(i / 2) + 1;
    const m1 = gs.moveHistory[i]?.label || '';
    const m2 = gs.moveHistory[i + 1]?.label || '';
    pairs.push(`${n}. ${m1} ${m2}`);
  }
  const visible = pairs.slice(-14);
  visible.forEach((line, idx) => {
    drawText(line.slice(0, 19), rightX + 10, BOARD_Y + 46 + idx * 17, {
      size: 10, color: idx === visible.length - 1 ? '#fde047' : '#cbd5e1',
    });
  });
}

function renderBoard(ctx) {
  const gs = ctx.state;
  const board = gs.board;
  const solo = !ctx.net;
  const flipped = !solo && ctx.localPlayerId === 1;
  const mouse = getMousePos();

  drawGradientRect(0, 0, VIRTUAL_W, VIRTUAL_H, '#0f172a', '#1e293b');

  drawRoundRect(BOARD_X - 8, BOARD_Y - 8, SQ * 8 + 16, SQ * 8 + 16, 8, '#3f2414');
  strokeRoundRect(BOARD_X - 8, BOARD_Y - 8, SQ * 8 + 16, SQ * 8 + 16, 8, '#784b2a', 2);

  const hoverCol = Math.floor((mouse.x - BOARD_X) / SQ);
  const hoverRow = Math.floor((mouse.y - BOARD_Y) / SQ);
  const hoverSq = (hoverCol >= 0 && hoverCol < 8 && hoverRow >= 0 && hoverRow < 8)
    ? sq(flipped ? 7 - hoverRow : hoverRow, flipped ? 7 - hoverCol : hoverCol)
    : -1;

  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const dr = flipped ? 7 - r : r;
      const dc = flipped ? 7 - c : c;
      const x = BOARD_X + dc * SQ;
      const y = BOARD_Y + dr * SQ;
      const isLight = (r + c) % 2 === 0;
      drawRect(x, y, SQ, SQ, isLight ? LIGHT_SQ : DARK_SQ);

      const s = sq(r, c);
      if (gs.lastMove && (gs.lastMove.from === s || gs.lastMove.to === s)) {
        drawRect(x, y, SQ, SQ, LAST_MOVE);
      }
      if (gs.selected === s) {
        drawRect(x, y, SQ, SQ, SELECT_COLOR);
      } else if (hoverSq === s) {
        strokeRect(x + 1, y + 1, SQ - 2, SQ - 2, 'rgba(255,255,255,0.45)', 1.5);
      }
      if ((gs.status === 'check' || gs.status === 'checkmate') && board[s] !== EMPTY &&
          pieceType(board[s]) === 6 && pieceColor(board[s]) === gs.turn) {
        drawRect(x, y, SQ, SQ, CHECK_COLOR);
      }
    }
  }

  for (const move of gs.legalMoves) {
    const { r, c } = rc(move.to);
    const dr = flipped ? 7 - r : r;
    const dc = flipped ? 7 - c : c;
    const x = BOARD_X + dc * SQ + SQ / 2;
    const y = BOARD_Y + dr * SQ + SQ / 2;
    if (board[move.to] !== EMPTY || move.flag === 'ep') {
      strokeRect(BOARD_X + dc * SQ + 3, BOARD_Y + dr * SQ + 3, SQ - 6, SQ - 6, 'rgba(220,38,38,0.65)', 3);
    } else {
      drawCircle(x, y, 5.5, MOVE_DOT);
    }
  }

  if (gs.anim && gs.anim.t < 1) {
    gs.anim.t = Math.min(1, gs.anim.t + 0.18);
  }

  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const s = sq(r, c);
      const p = board[s];
      if (p === EMPTY) continue;
      let dr = flipped ? 7 - r : r;
      let dc = flipped ? 7 - c : c;
      if (gs.anim && gs.anim.t < 1 && gs.anim.to === s) {
        const fr = rc(gs.anim.from);
        const fdr = flipped ? 7 - fr.r : fr.r;
        const fdc = flipped ? 7 - fr.c : fr.c;
        const ease = 1 - Math.pow(1 - gs.anim.t, 2);
        dr = fdr + (dr - fdr) * ease;
        dc = fdc + (dc - fdc) * ease;
      }
      const x = BOARD_X + dc * SQ + SQ / 2;
      const y = BOARD_Y + dr * SQ + SQ / 2;
      const ch = PIECE_CHARS[p];
      if (ch) {
        drawShadowText(ch, x, y + 2, {
          size: SQ - 6,
          align: 'center',
          baseline: 'middle',
          color: isWhite(p) ? '#fffef8' : '#18181b',
          shadowColor: isWhite(p) ? 'rgba(0,0,0,0.7)' : 'rgba(255,255,255,0.22)',
          shadowBlur: 2,
          offsetX: 0,
          offsetY: 1,
          font: 'serif',
        });
      }
    }
  }

  for (let i = 0; i < 8; i++) {
    const file = flipped ? 'hgfedcba'[i] : 'abcdefgh'[i];
    const rank = flipped ? String(i + 1) : String(8 - i);
    drawText(file, BOARD_X + i * SQ + SQ / 2, BOARD_Y + 8 * SQ + 16, { size: 9, align: 'center', color: '#94a3b8' });
    drawText(rank, BOARD_X - 15, BOARD_Y + i * SQ + SQ / 2 + 3, { size: 9, align: 'center', color: '#94a3b8' });
  }

  renderSidebars(ctx, gs);
  if (gs.promoSquare >= 0) renderPromoDialog(ctx);
  if (ctx.fx) ctx.fx.render();

  if (ctx.userPaused) {
    drawRect(0, 0, VIRTUAL_W, VIRTUAL_H, 'rgba(2,6,23,0.6)');
    drawShadowText('PAUSED', VIRTUAL_W / 2, VIRTUAL_H / 2, { size: 28, align: 'center', baseline: 'middle', color: '#f8fafc', bold: true });
  }
}

function renderPromoDialog(ctx) {
  const gs = ctx.state;
  const solo = !ctx.net;
  const promoColor = solo ? gs.turn : ctx.localPlayerId;
  const color = promoColor === 0 ? 0 : 0x80;
  const pieces = [color | 5, color | 4, color | 3, color | 2];

  drawRoundRect(VIRTUAL_W / 2 - 90, VIRTUAL_H / 2 - 28, 180, 56, 8, '#1e293b');
  strokeRoundRect(VIRTUAL_W / 2 - 90, VIRTUAL_H / 2 - 28, 180, 56, 8, '#f59e0b', 2);

  for (let i = 0; i < 4; i++) {
    const x = VIRTUAL_W / 2 - 66 + i * 44;
    const y = VIRTUAL_H / 2;
    drawRoundRect(x - 17, y - 20, 34, 40, 6, '#334155');
    drawText(PIECE_CHARS[pieces[i]], x, y + 2, {
      size: 28, align: 'center', baseline: 'middle', font: 'serif',
      color: color === 0 ? '#fff' : '#111',
    });
  }
}

/* ---------- Click & AI Loop ---------- */

function handleUpdate(ctx) {
  const gs = ctx.state;
  if (ctx.fx) ctx.fx.update();
  if (gs.status === 'checkmate' || gs.status === 'stalemate' || gs.status === 'draw') {
    notifyEnd(ctx, gs);
    return;
  }

  if (!ctx.net && ctx.mode === 'ai' && gs.turn === 1) {
    consumeClick();
    if (gs.aiDelay <= 0) {
      gs.aiDelay = 8;
      return;
    }
    gs.aiDelay--;
    if (gs.aiDelay === 0) {
      const aiMove = pickAIMove(gs, ctx.aiDifficulty || 'medium');
      if (aiMove) executeAndSendMove(ctx, aiMove);
    }
    return;
  }

  if (!consumeClick()) return;
  const solo = !ctx.net;
  if (!solo && gs.turn !== ctx.localPlayerId) return;
  if (gs.waitingForAck) return;

  const mouse = getMousePos();
  const flipped = !solo && ctx.localPlayerId === 1;

  if (gs.promoSquare >= 0) {
    const promos = ['q', 'r', 'b', 'n'];
    for (let i = 0; i < 4; i++) {
      const x = VIRTUAL_W / 2 - 66 + i * 44;
      const y = VIRTUAL_H / 2;
      if (mouse.x >= x - 17 && mouse.x <= x + 17 && mouse.y >= y - 20 && mouse.y <= y + 20) {
        const move = { from: gs.promoFrom, to: gs.promoSquare, flag: 'promo', promo: promos[i] };
        executeAndSendMove(ctx, move);
        gs.promoSquare = -1;
        gs.promoFrom = -1;
        return;
      }
    }
    return;
  }

  const boardCol = Math.floor((mouse.x - BOARD_X) / SQ);
  const boardRow = Math.floor((mouse.y - BOARD_Y) / SQ);
  if (boardCol < 0 || boardCol > 7 || boardRow < 0 || boardRow > 7) {
    gs.selected = -1;
    gs.legalMoves = [];
    return;
  }

  const r = flipped ? 7 - boardRow : boardRow;
  const c = flipped ? 7 - boardCol : boardCol;
  const clickSq = sq(r, c);

  const legalMove = gs.legalMoves.find(m => m.to === clickSq);
  if (legalMove) {
    if (legalMove.flag === 'promo') {
      gs.promoSquare = clickSq;
      gs.promoFrom = legalMove.from;
      return;
    }
    executeAndSendMove(ctx, legalMove);
    return;
  }

  const p = gs.board[clickSq];
  if (p !== EMPTY && (solo ? pieceColor(p) === gs.turn : pieceColor(p) === ctx.localPlayerId)) {
    gs.selected = clickSq;
    gs.legalMoves = generateMoves(gs.board, gs.turn, gs).filter(m => m.from === clickSq);
    playSelect();
  } else {
    gs.selected = -1;
    gs.legalMoves = [];
  }
}

function executeAndSendMove(ctx, move) {
  const gs = ctx.state;
  const mover = gs.turn;
  const label = formatMoveLabel(gs.board, move);

  const newState = applyMove(gs.board, move, gs);
  const captured = newState.captured;
  delete newState.captured;
  Object.assign(gs, newState);

  if (captured !== EMPTY) {
    if (mover === 0) gs.capturedByWhite.push(captured);
    else gs.capturedByBlack.push(captured);
  }

  gs.lastMove = { from: move.from, to: move.to };
  gs.anim = { from: move.from, to: move.to, t: 0 };
  gs.selected = -1;
  gs.legalMoves = [];
  gs.moveHistory.push({ from: move.from, to: move.to, flag: move.flag, promo: move.promo, label });

  updateStatus(ctx, gs);

  if (move.flag === 'promo') playPromote();
  else if (gs.status === 'check') playCheck();
  else if (captured !== EMPTY) playCapture();
  else playMove();

  if (ctx.net) {
    const payload = new Uint8Array(3);
    payload[0] = move.from;
    payload[1] = move.to;
    let flags = 0;
    if (move.flag === 'ep') flags = 1;
    else if (move.flag === 'castle-k') flags = 2;
    else if (move.flag === 'castle-q') flags = 3;
    else if (move.flag === 'double') flags = 4;
    else if (move.flag === 'promo') flags = 5 + ['q', 'r', 'b', 'n'].indexOf(move.promo);
    payload[2] = flags;
    ctx.net.sendReliable(encodeMove(gs.moveSeq++, payload));
  }
}

function updateStatus(ctx, gs) {
  const moves = generateMoves(gs.board, gs.turn, gs);
  const inCheck = isInCheck(gs.board, gs.turn);
  if (moves.length === 0) {
    gs.status = inCheck ? 'checkmate' : 'stalemate';
    if (inCheck) {
      const winner = gs.turn === 0 ? 1 : 0;
      if (winner === ctx.localPlayerId) { playWin(); ctx.fx?.confetti(); }
      else playLose();
    }
    notifyEnd(ctx, gs);
  } else if (inCheck) {
    gs.status = 'check';
  } else if (gs.halfMoves >= 100) {
    gs.status = 'draw';
    notifyEnd(ctx, gs);
  } else {
    gs.status = 'playing';
  }
}

function notifyEnd(ctx, gs) {
  if (ctx._endNotified || !ctx.onGameEnd) return;
  ctx._endNotified = true;
  if (gs.status === 'stalemate' || gs.status === 'draw') {
    ctx.onGameEnd({
      gameName: 'Chess',
      winner: 'Draw',
      outcome: 'draw',
      score: 50,
      scoreText: '½-½',
      summary: gs.status === 'stalemate' ? 'Stalemate — Draw!' : '50-Move Draw!',
    });
    return;
  }
  const winnerIdx = gs.turn === 0 ? 1 : 0;
  const oppLabel = ctx.mode === 'ai' ? `AI (${ctx.aiDifficulty || 'medium'})` : (ctx.mode === 'local2p' ? 'Black' : 'Opponent');
  const winName = winnerIdx === 0 ? 'White' : oppLabel;
  const localWon = winnerIdx === ctx.localPlayerId;
  ctx.onGameEnd({
    gameName: 'Chess',
    winner: winName,
    outcome: ctx.mode === 'local2p' ? 'complete' : (localWon ? 'win' : 'loss'),
    score: localWon ? Math.max(100, 600 - gs.fullMoves * 5) : 50,
    scoreText: winnerIdx === 0 ? '1-0' : '0-1',
    summary: `Checkmate in ${gs.fullMoves} moves! ${winName} wins.`,
  });
}

/* ---------- Network Receive ---------- */

function onRemoteMove(ctx, buffer) {
  const msg = decodeMessage(buffer);
  if (msg.type === MSG.MOVE) {
    const gs = ctx.state;
    const from = msg.payload[0];
    const to = msg.payload[1];
    const flags = msg.payload[2];

    const move = { from, to };
    if (flags === 1) move.flag = 'ep';
    else if (flags === 2) move.flag = 'castle-k';
    else if (flags === 3) move.flag = 'castle-q';
    else if (flags === 4) move.flag = 'double';
    else if (flags >= 5 && flags <= 8) {
      move.flag = 'promo';
      move.promo = ['q', 'r', 'b', 'n'][flags - 5];
    }

    const legalMoves = generateMoves(gs.board, gs.turn, gs);
    const legal = legalMoves.find(m =>
      m.from === move.from && m.to === move.to &&
      (m.flag || '') === (move.flag || '') && (m.promo || '') === (move.promo || '')
    );
    if (!legal) return;

    const mover = gs.turn;
    const label = formatMoveLabel(gs.board, move);
    const newState = applyMove(gs.board, move, gs);
    const captured = newState.captured;
    delete newState.captured;
    Object.assign(gs, newState);

    if (captured !== EMPTY) {
      if (mover === 0) gs.capturedByWhite.push(captured);
      else gs.capturedByBlack.push(captured);
    }

    gs.lastMove = { from, to };
    gs.anim = { from, to, t: 0 };
    gs.moveHistory.push({ ...move, label });
    updateStatus(ctx, gs);

    if (gs.status === 'check') playCheck();
    else if (captured !== EMPTY) playCapture();
    else playMove();

    if (ctx.net) ctx.net.sendReliable(encodeMoveAck(msg.seq));
  }
}

/* ---------- Game Registration ---------- */

registerGame({
  key: 'chess',
  name: 'Chess',
  description: 'Full-rules chess with Alpha-Beta AI, move log & captured material',
  icon: '♟️',
  category: 'board',
  accent: '#f59e0b',
  maxPlayers: 2,
  tickRate: 30,
  netModel: 'lockstep',
  modes: ['ai', 'local2p', 'online'],
  inputSchema: ['click'],
  touchMode: 'none',
  controls: 'Click piece & destination square',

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
    const data = new Uint8Array(64 + 10);
    data.set(gs.board, 0);
    data[64] = gs.turn;
    data[65] = (gs.castling[0] ? 1 : 0) | (gs.castling[1] ? 2 : 0) |
               (gs.castling[2] ? 4 : 0) | (gs.castling[3] ? 8 : 0);
    data[66] = gs.enPassant === -1 ? 255 : gs.enPassant;
    data[67] = gs.halfMoves;
    data[68] = gs.fullMoves & 0xFF;
    data[69] = (gs.fullMoves >> 8) & 0xFF;
    return data;
  },

  deserialize(ctx, data) {
    const gs = ctx.state;
    gs.board.set(data.subarray(0, 64));
    gs.turn = data[64];
    gs.castling = [!!(data[65] & 1), !!(data[65] & 2), !!(data[65] & 4), !!(data[65] & 8)];
    gs.enPassant = data[66] === 255 ? -1 : data[66];
    gs.halfMoves = data[67];
    gs.fullMoves = data[68] | (data[69] << 8);
  },

  cleanup(ctx) {
    ctx.state = null;
  },

  onNetMessage(ctx, buffer) {
    onRemoteMove(ctx, buffer);
  },
});

export default 'chess';
