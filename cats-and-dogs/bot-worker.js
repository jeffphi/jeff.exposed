// Cats & Dogs bot: iterative-deepening minimax with alpha-beta pruning.
//
// This game is "Snort" played on a king-move grid: a cell is off-limits to a
// player if it's 8-adjacent to the *opponent's* color (own color never
// blocks). The player who can't move on their turn loses. There's no cheap
// closed-form strategy for this, so the bot does a real look-ahead search,
// using (own legal moves) - weight*(opponent legal moves) as its heuristic
// whenever the search bottoms out before the game actually ends.

let ROWS = 0;
let COLS = 0;
let NEI = null; // NEI[cellIndex] = array of neighbor cell indices

function buildNeighbors(rows, cols) {
  const nei = new Array(rows * cols);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const list = [];
      for (let dr = -1; dr <= 1; dr++) {
        for (let dc = -1; dc <= 1; dc++) {
          if (dr === 0 && dc === 0) continue;
          const nr = r + dr, nc = c + dc;
          if (nr >= 0 && nr < rows && nc >= 0 && nc < cols) list.push(nr * cols + nc);
        }
      }
      nei[r * cols + c] = list;
    }
  }
  return nei;
}

function ensureNeighbors(rows, cols) {
  if (NEI && ROWS === rows && COLS === cols) return;
  ROWS = rows;
  COLS = cols;
  NEI = buildNeighbors(rows, cols);
}

// Legal cells for `player` (board value 1 or 2), given `opponent`'s value.
// Single pass: a cell is legal unless an opponent stone touches it.
function legalMovesFor(board, player, opponent) {
  const moves = [];
  for (let i = 0; i < board.length; i++) {
    if (board[i] !== 0) continue;
    const nb = NEI[i];
    let blocked = false;
    for (let k = 0; k < nb.length; k++) {
      if (board[nb[k]] === opponent) { blocked = true; break; }
    }
    if (!blocked) moves.push(i);
  }
  return moves;
}

function countLegalFor(board, player, opponent) {
  let count = 0;
  for (let i = 0; i < board.length; i++) {
    if (board[i] !== 0) continue;
    const nb = NEI[i];
    let blocked = false;
    for (let k = 0; k < nb.length; k++) {
      if (board[nb[k]] === opponent) { blocked = true; break; }
    }
    if (!blocked) count++;
  }
  return count;
}

// Cheap move-ordering proxy: moves touching more still-open cells tend to be
// more consequential (central/blocking), and exploring those first gives
// alpha-beta far better cutoffs.
function orderMoves(board, moves) {
  const scored = moves.map((m) => {
    const nb = NEI[m];
    let openCount = 0;
    for (let k = 0; k < nb.length; k++) if (board[nb[k]] === 0) openCount++;
    return [m, openCount];
  });
  scored.sort((a, b) => b[1] - a[1]);
  for (let i = 0; i < moves.length; i++) moves[i] = scored[i][0];
}

const OPP_WEIGHT = 1.5; // reducing the opponent's options is worth more than padding your own
const WIN_SCORE = 1000000;

let deadline = 0;
let aborted = false;
let nodeCount = 0;

function evaluateLeaf(board, toMove, computerSide, humanSide) {
  const opponent = toMove === computerSide ? humanSide : computerSide;
  const toMoveCount = countLegalFor(board, toMove, opponent);
  if (toMoveCount === 0) {
    // toMove is stuck right now -- that's a real win/loss, not a heuristic guess.
    return toMove === computerSide ? -WIN_SCORE : WIN_SCORE;
  }
  const otherCount = countLegalFor(board, opponent, toMove);
  const myCount = toMove === computerSide ? toMoveCount : otherCount;
  const oppCount = toMove === computerSide ? otherCount : toMoveCount;
  return myCount - OPP_WEIGHT * oppCount;
}

function search(board, depth, alpha, beta, toMove, computerSide, humanSide) {
  nodeCount++;
  if ((nodeCount & 2047) === 0 && performance.now() > deadline) aborted = true;
  if (aborted) return 0;

  if (depth === 0) {
    return evaluateLeaf(board, toMove, computerSide, humanSide);
  }

  const opponent = toMove === computerSide ? humanSide : computerSide;
  const moves = legalMovesFor(board, toMove, opponent);

  if (moves.length === 0) {
    // toMove has nowhere to go -- toMove loses, right now, at this depth.
    const sign = toMove === computerSide ? -1 : 1;
    return sign * (WIN_SCORE + depth);
  }

  orderMoves(board, moves);
  const maximizing = toMove === computerSide;
  let best = maximizing ? -Infinity : Infinity;

  for (let i = 0; i < moves.length; i++) {
    const m = moves[i];
    board[m] = toMove;
    const val = search(board, depth - 1, alpha, beta, opponent, computerSide, humanSide);
    board[m] = 0;
    if (aborted) return 0;

    if (maximizing) {
      if (val > best) best = val;
      if (best > alpha) alpha = best;
    } else {
      if (val < best) best = val;
      if (best < beta) beta = best;
    }
    if (alpha >= beta) break;
  }
  return best;
}

function findBestMove(board, computerSide, humanSide, timeBudgetMs) {
  deadline = performance.now() + timeBudgetMs;
  aborted = false;
  nodeCount = 0;

  const rootMoves = legalMovesFor(board, computerSide, humanSide);
  orderMoves(board, rootMoves);

  let bestMove = rootMoves[0];
  let bestScore = -Infinity;
  let depthCompleted = 0;
  let depth = 1;
  const TIE_EPS = 1e-6;

  while (true) {
    let alpha = -Infinity;
    const beta = Infinity;
    let roundBestMoves = [];
    let roundBestScore = -Infinity;
    let roundAborted = false;

    for (let i = 0; i < rootMoves.length; i++) {
      const m = rootMoves[i];
      board[m] = computerSide;
      const val = search(board, depth - 1, alpha, beta, humanSide, computerSide, humanSide);
      board[m] = 0;
      if (aborted) { roundAborted = true; break; }
      if (val > roundBestScore + TIE_EPS) {
        roundBestScore = val;
        roundBestMoves = [m];
      } else if (Math.abs(val - roundBestScore) <= TIE_EPS) {
        roundBestMoves.push(m);
      }
      if (roundBestScore > alpha) alpha = roundBestScore;
    }

    if (roundAborted) break;

    // Among moves that are genuinely tied at this depth, pick randomly --
    // keeps play strength identical (they score the same) while avoiding a
    // bot that replays the literal same game every time, which matters for
    // self-play statistics (see the auto-play feature).
    bestMove = roundBestMoves[Math.floor(Math.random() * roundBestMoves.length)];
    bestScore = roundBestScore;
    depthCompleted = depth;

    // Bubble the best move to the front so the next (deeper) iteration's
    // alpha-beta ordering benefits from this round's answer.
    const pos = rootMoves.indexOf(bestMove);
    if (pos > 0) {
      rootMoves.splice(pos, 1);
      rootMoves.unshift(bestMove);
    }

    if (Math.abs(bestScore) >= WIN_SCORE) break; // forced win/loss found, no need to go deeper
    if (rootMoves.length <= 1) break; // only one legal move anyway
    if (performance.now() > deadline) break;
    if (depth > rootMoves.length + 5) break; // can't meaningfully exceed remaining game length

    depth++;
  }

  return { move: bestMove, score: bestScore, depth: depthCompleted, nodes: nodeCount };
}

self.onmessage = function (e) {
  const { board, rows, cols, computerSide, timeBudgetMs, requestId } = e.data;
  ensureNeighbors(rows, cols);
  const humanSide = computerSide === 1 ? 2 : 1;
  const flat = Int8Array.from(board);
  const started = performance.now();
  const result = findBestMove(flat, computerSide, humanSide, timeBudgetMs || 1200);
  const elapsedMs = Math.round(performance.now() - started);
  self.postMessage({
    requestId, // echoed back verbatim so the caller can detect stale responses
    r: Math.floor(result.move / COLS),
    c: result.move % COLS,
    depth: result.depth,
    nodes: result.nodes,
    score: result.score,
    elapsedMs,
  });
};
