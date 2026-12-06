/* ============================================================
   arcade/games/connect-four.js — Connect Four
   7×6 metallic-blue rack, drop physics, winning-4 highlight,
   Alpha-Beta AI (depth 2/4/6), click & keyboard, lockstep netplay.
   ============================================================ */

import { registerGame } from '../engine.js';
import {
  VIRTUAL_W, VIRTUAL_H, drawRect, drawCircle, drawGradientRect,
  drawText, drawRoundRect, strokeRoundRect, strokeCircle, drawShadowText,
} from '../renderer.js';
import { INPUT, consumeClick, getMousePos } from '../input.js';
import { MSG, encodeMove, encodeMoveAck, decodeMessage } from '../net.js';
import { playDrop, playSelect, playWin, playLose } from '../sfx.js';

const COLS = 7;
const ROWS = 6;
const CELL = 44;
const BOARD_W = COLS * CELL;
const BOARD_H = ROWS * CELL;
const BOARD_X = (VIRTUAL_W - BOARD_W) / 2;
const BOARD_Y = 58;

const EMPTY = 0;
const P1 = 1; // Red/Coral
const P2 = 2; // Gold/Yellow

function createState() {
  return {
    board: new Uint8Array(ROWS * COLS),
    turn: 0, // 0 = P1, 1 = P2
    hoverCol: 3,
    prevInput: 0,
    status: 'playing', // 'playing' | 'win1' | 'win2' | 'draw'
    winCells: [],
    dropAnim: null, // { col, row, player, y, targetY, vy }
    aiDelay: 0,
    moveSeq: 0,
    movesCount: 0,
    pulse: 0,
  };
}

function getRow(board, col) {
  for (let r = ROWS - 1; r >= 0; r--) {
    if (board[r * COLS + col] === EMPTY) return r;
  }
  return -1;
}

export function findWinner(board) {
  const dirs = [[0, 1], [1, 0], [1, 1], [1, -1]];
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const p = board[r * COLS + c];
      if (p === EMPTY) continue;
      for (const [dr, dc] of dirs) {
        const cells = [[r, c]];
        for (let k = 1; k < 4; k++) {
          const nr = r + dr * k;
          const nc = c + dc * k;
          if (nr < 0 || nr >= ROWS || nc < 0 || nc >= COLS) break;
          if (board[nr * COLS + nc] !== p) break;
          cells.push([nr, nc]);
        }
        if (cells.length === 4) return { winner: p, cells };
      }
    }
  }
  return null;
}

function isFull(board) {
  for (let c = 0; c < COLS; c++) {
    if (board[c] === EMPTY) return false;
  }
  return true;
}

/* ---------- Alpha-Beta AI ---------- */

function scoreWindow(w, aiPiece) {
  const opp = aiPiece === P2 ? P1 : P2;
  let ai = 0, op = 0, em = 0;
  for (const v of w) {
    if (v === aiPiece) ai++;
    else if (v === opp) op++;
    else em++;
  }
  if (ai === 4) return 10000;
  if (op === 4) return -10000;
  if (ai === 3 && em === 1) return 22;
  if (ai === 2 && em === 2) return 4;
  if (op === 3 && em === 1) return -28;
  return 0;
}

function evalBoard(board) {
  let score = 0;
  for (let r = 0; r < ROWS; r++) {
    if (board[r * COLS + 3] === P2) score += 6;
    else if (board[r * COLS + 3] === P1) score -= 6;
  }
  // Horizontal
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c <= COLS - 4; c++) {
      score += scoreWindow([board[r * COLS + c], board[r * COLS + c + 1], board[r * COLS + c + 2], board[r * COLS + c + 3]], P2);
    }
  }
  // Vertical
  for (let c = 0; c < COLS; c++) {
    for (let r = 0; r <= ROWS - 4; r++) {
      score += scoreWindow([board[r * COLS + c], board[(r + 1) * COLS + c], board[(r + 2) * COLS + c], board[(r + 3) * COLS + c]], P2);
    }
  }
  // Diagonals
  for (let r = 0; r <= ROWS - 4; r++) {
    for (let c = 0; c <= COLS - 4; c++) {
      score += scoreWindow([board[r * COLS + c], board[(r + 1) * COLS + c + 1], board[(r + 2) * COLS + c + 2], board[(r + 3) * COLS + c + 3]], P2);
      score += scoreWindow([board[(r + 3) * COLS + c], board[(r + 2) * COLS + c + 1], board[(r + 1) * COLS + c + 2], board[r * COLS + c + 3]], P2);
    }
  }
  return score;
}

const COL_ORDER = [3, 2, 4, 1, 5, 0, 6];

function minimax(board, depth, alpha, beta, maximizing) {
  const win = findWinner(board);
  if (win) return win.winner === P2 ? 50000 + depth : -50000 - depth;
  if (isFull(board)) return 0;
  if (depth === 0) return evalBoard(board);

  if (maximizing) {
    let best = -Infinity;
    for (const c of COL_ORDER) {
      const r = getRow(board, c);
      if (r < 0) continue;
      board[r * COLS + c] = P2;
      const val = minimax(board, depth - 1, alpha, beta, false);
      board[r * COLS + c] = EMPTY;
      if (val > best) best = val;
      if (best > alpha) alpha = best;
      if (beta <= alpha) break;
    }
    return best;
  }
  let best = Infinity;
  for (const c of COL_ORDER) {
    const r = getRow(board, c);
    if (r < 0) continue;
    board[r * COLS + c] = P1;
    const val = minimax(board, depth - 1, alpha, beta, true);
    board[r * COLS + c] = EMPTY;
    if (val < best) best = val;
    if (best < beta) beta = best;
    if (beta <= alpha) break;
  }
  return best;
}

function pickAICol(gs, difficulty) {
  const valid = COL_ORDER.filter(c => getRow(gs.board, c) >= 0);
  if (valid.length === 0) return -1;
  const depth = difficulty === 'easy' ? 2 : difficulty === 'medium' ? 4 : 6;
  const clone = new Uint8Array(gs.board);

  let bestScore = -Infinity;
  let bestCols = [];
  for (const c of valid) {
    const r = getRow(clone, c);
    clone[r * COLS + c] = P2;
    let sc = minimax(clone, depth - 1, -Infinity, Infinity, false);
    clone[r * COLS + c] = EMPTY;
    if (difficulty === 'easy') sc += (Math.random() - 0.5) * 40;
    if (sc > bestScore) {
      bestScore = sc;
      bestCols = [c];
    } else if (sc === bestScore) {
      bestCols.push(c);
    }
  }
  return bestCols[Math.floor(Math.random() * bestCols.length)];
}

/* ---------- Gameplay ---------- */

export function dropDisc(ctx, col, isRemote = false) {
  const gs = ctx.state;
  if (gs.status !== 'playing' || gs.dropAnim) return false;
  const row = getRow(gs.board, col);
  if (row < 0) return false;

  const piece = gs.turn === 0 ? P1 : P2;
  gs.board[row * COLS + col] = piece;
  gs.movesCount++;
  gs.dropAnim = {
    col,
    row,
    player: piece,
    y: BOARD_Y - 20,
    targetY: BOARD_Y + row * CELL + CELL / 2,
    vy: 2,
  };
  playDrop();

  if (ctx.net && !isRemote) {
    const payload = new Uint8Array([col]);
    ctx.net.sendReliable(encodeMove(gs.moveSeq++, payload));
  }

  const win = findWinner(gs.board);
  if (win) {
    gs.status = win.winner === P1 ? 'win1' : 'win2';
    gs.winCells = win.cells;
    const winnerIdx = win.winner === P1 ? 0 : 1;
    if (winnerIdx === ctx.localPlayerId) { playWin(); ctx.fx?.confetti(); }
    else playLose();
    notifyEnd(ctx, gs);
  } else if (isFull(gs.board)) {
    gs.status = 'draw';
    notifyEnd(ctx, gs);
  } else {
    gs.turn = 1 - gs.turn;
  }
  return true;
}

function notifyEnd(ctx, gs) {
  if (ctx._endNotified || !ctx.onGameEnd) return;
  ctx._endNotified = true;
  if (gs.status === 'draw') {
    ctx.onGameEnd({
      gameName: 'Connect Four',
      winner: 'Draw',
      outcome: 'draw',
      score: 50,
      scoreText: 'Draw',
      summary: 'Board full — Draw!',
    });
    return;
  }
  const winnerIdx = gs.status === 'win1' ? 0 : 1;
  const opp = ctx.mode === 'ai' ? `AI (${ctx.aiDifficulty || 'medium'})` : (ctx.mode === 'local2p' ? 'Gold' : 'Opponent');
  const winName = winnerIdx === 0 ? 'Red' : opp;
  const localWon = winnerIdx === ctx.localPlayerId;
  ctx.onGameEnd({
    gameName: 'Connect Four',
    winner: winName,
    outcome: ctx.mode === 'local2p' ? 'complete' : (localWon ? 'win' : 'loss'),
    score: localWon ? Math.max(100, 500 - gs.movesCount * 8) : 40,
    scoreText: winnerIdx === 0 ? '1-0' : '0-1',
    summary: `${winName} connected 4 in ${gs.movesCount} moves!`,
  });
}

function handleUpdate(ctx, frame, localInput) {
  const gs = ctx.state;
  if (ctx.fx) ctx.fx.update();
  gs.pulse = (gs.pulse + 1) % 60;

  if (gs.dropAnim) {
    gs.dropAnim.vy += 1.9;
    gs.dropAnim.y += gs.dropAnim.vy;
    if (gs.dropAnim.y >= gs.dropAnim.targetY) {
      gs.dropAnim = null;
    }
  }

  if (gs.status !== 'playing') {
    notifyEnd(ctx, gs);
    return;
  }
  if (gs.dropAnim) {
    consumeClick();
    gs.prevInput = localInput;
    return;
  }

  // AI turn
  if (!ctx.net && ctx.mode === 'ai' && gs.turn === 1) {
    consumeClick();
    gs.prevInput = localInput;
    if (gs.aiDelay <= 0) { gs.aiDelay = 8; return; }
    gs.aiDelay--;
    if (gs.aiDelay === 0) {
      const col = pickAICol(gs, ctx.aiDifficulty || 'medium');
      if (col >= 0) dropDisc(ctx, col, false);
    }
    return;
  }

  const solo = !ctx.net;
  const canAct = solo || gs.turn === ctx.localPlayerId;
  if (!canAct) {
    consumeClick();
    gs.prevInput = localInput;
    return;
  }

  // Mouse hover & click
  const mouse = getMousePos();
  if (mouse.x >= BOARD_X && mouse.x <= BOARD_X + BOARD_W) {
    const col = Math.floor((mouse.x - BOARD_X) / CELL);
    if (col >= 0 && col < COLS) gs.hoverCol = col;
  }

  if (consumeClick()) {
    if (mouse.x >= BOARD_X && mouse.x <= BOARD_X + BOARD_W && mouse.y >= BOARD_Y - 36 && mouse.y <= BOARD_Y + BOARD_H) {
      const col = Math.floor((mouse.x - BOARD_X) / CELL);
      if (col >= 0 && col < COLS) dropDisc(ctx, col, false);
    }
  }

  // Keyboard navigation
  const just = localInput & ~gs.prevInput;
  gs.prevInput = localInput;
  if (just & INPUT.LEFT) { gs.hoverCol = (gs.hoverCol + COLS - 1) % COLS; playSelect(); }
  if (just & INPUT.RIGHT) { gs.hoverCol = (gs.hoverCol + 1) % COLS; playSelect(); }
  if (just & (INPUT.ACTION1 | INPUT.DOWN)) {
    dropDisc(ctx, gs.hoverCol, false);
  }
}

function renderBoard(ctx) {
  const gs = ctx.state;
  drawGradientRect(0, 0, VIRTUAL_W, VIRTUAL_H, '#0f172a', '#1e293b');

  // Header status
  let statusText;
  let statusColor = '#f8fafc';
  if (gs.status === 'win1') { statusText = 'Red Wins!'; statusColor = '#fb7185'; }
  else if (gs.status === 'win2') { statusText = ctx.mode === 'ai' ? 'AI Wins!' : 'Gold Wins!'; statusColor = '#facc15'; }
  else if (gs.status === 'draw') { statusText = 'Draw!'; statusColor = '#cbd5e1'; }
  else {
    const pName = gs.turn === 0 ? 'Red' : (ctx.mode === 'ai' ? 'AI' : 'Gold');
    statusText = `${pName}'s Turn`;
    statusColor = gs.turn === 0 ? '#fb7185' : '#facc15';
  }
  drawShadowText(statusText, VIRTUAL_W / 2, 22, { size: 16, align: 'center', color: statusColor, bold: true });

  // Preview disc above board
  if (gs.status === 'playing' && !gs.dropAnim && (ctx.mode !== 'ai' || gs.turn === 0)) {
    const px = BOARD_X + gs.hoverCol * CELL + CELL / 2;
    const py = BOARD_Y - 18;
    const col = gs.turn === 0 ? '#ef4444' : '#facc15';
    drawCircle(px, py, 14, col);
    strokeCircle(px, py, 14, '#f8fafc', 1.5);
  }

  // Metallic-blue rack
  drawRoundRect(BOARD_X - 8, BOARD_Y - 6, BOARD_W + 16, BOARD_H + 14, 12, '#1d4ed8');
  strokeRoundRect(BOARD_X - 8, BOARD_Y - 6, BOARD_W + 16, BOARD_H + 14, 12, '#60a5fa', 2);

  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const cx = BOARD_X + c * CELL + CELL / 2;
      const cy = BOARD_Y + r * CELL + CELL / 2;
      const piece = gs.board[r * COLS + c];
      const isAnimatingThis = gs.dropAnim && gs.dropAnim.row === r && gs.dropAnim.col === c;

      drawCircle(cx, cy, 17, '#0b1220');
      if (piece !== EMPTY && !isAnimatingThis) {
        const col = piece === P1 ? '#ef4444' : '#facc15';
        const rim = piece === P1 ? '#b91c1c' : '#ca8a04';
        drawCircle(cx, cy, 16, col);
        strokeCircle(cx, cy, 13, rim, 2);
      }
    }
  }

  if (gs.dropAnim) {
    const cx = BOARD_X + gs.dropAnim.col * CELL + CELL / 2;
    const col = gs.dropAnim.player === P1 ? '#ef4444' : '#facc15';
    drawCircle(cx, gs.dropAnim.y, 16, col);
  }

  // Winning-4 highlight
  if (gs.winCells.length > 0) {
    const pulse = 2 + Math.sin(gs.pulse * 0.25) * 1.2;
    for (const [r, c] of gs.winCells) {
      const cx = BOARD_X + c * CELL + CELL / 2;
      const cy = BOARD_Y + r * CELL + CELL / 2;
      strokeCircle(cx, cy, 18, '#ffffff', pulse);
    }
  }

  if (ctx.fx) ctx.fx.render();

  drawText('Click Column or ← → + Space', VIRTUAL_W / 2, VIRTUAL_H - 10, {
    size: 10, align: 'center', color: '#94a3b8',
  });

  if (ctx.userPaused) {
    drawRect(0, 0, VIRTUAL_W, VIRTUAL_H, 'rgba(2,6,23,0.6)');
    drawShadowText('PAUSED', VIRTUAL_W / 2, VIRTUAL_H / 2, { size: 28, align: 'center', baseline: 'middle', color: '#f8fafc', bold: true });
  }
}

function onRemoteMove(ctx, buffer) {
  const msg = decodeMessage(buffer);
  if (msg.type !== MSG.MOVE) return;
  const col = msg.payload[0];
  if (col < 0 || col >= COLS) return;
  if (dropDisc(ctx, col, true) && ctx.net) {
    ctx.net.sendReliable(encodeMoveAck(msg.seq));
  }
}

registerGame({
  key: 'connect-four',
  name: 'Connect Four',
  description: 'Gravity disc strategy with Alpha-Beta AI & online multiplayer',
  icon: '🔴',
  category: 'board',
  accent: '#ef4444',
  maxPlayers: 2,
  tickRate: 30,
  netModel: 'lockstep',
  modes: ['ai', 'local2p', 'online'],
  inputSchema: ['click', 'left', 'right', 'action1'],
  touchMode: 'none',
  controls: 'Click column  or  ← → + Space / Enter',

  init(ctx) {
    ctx.state = createState();
  },
  update(ctx, frame, localInput) {
    handleUpdate(ctx, frame, localInput);
  },
  render(ctx) {
    renderBoard(ctx);
  },
  serialize(ctx) {
    const gs = ctx.state;
    const data = new Uint8Array(ROWS * COLS + 2);
    data.set(gs.board, 0);
    data[ROWS * COLS] = gs.turn;
    data[ROWS * COLS + 1] = gs.status === 'playing' ? 0 : gs.status === 'win1' ? 1 : gs.status === 'win2' ? 2 : 3;
    return data;
  },
  deserialize(ctx, data) {
    const gs = ctx.state;
    gs.board.set(data.subarray(0, ROWS * COLS));
    gs.turn = data[ROWS * COLS];
    const s = data[ROWS * COLS + 1];
    gs.status = s === 0 ? 'playing' : s === 1 ? 'win1' : s === 2 ? 'win2' : 'draw';
  },
  cleanup(ctx) {
    ctx.state = null;
  },
  onNetMessage(ctx, buffer) {
    onRemoteMove(ctx, buffer);
  },
});

export default 'connect-four';
