// Rubik's Cube solver for rubiks-cube-solver-01-run-20261206.
// Kociemba two-phase solver written from scratch in this session.
// Phase 1 reaches the subgroup G1 (oriented corners/edges, slice edges in
// the slice) with IDA* over twist/flip/slice coordinates; phase 2 finishes
// inside G1 with IDA* over corner/edge/slice permutations. Both the cube
// and its inverse are tried and the shorter solution wins. The search
// budget is a deterministic node count, never the wall clock, so two runs
// of this program answer byte-identically.
//
// Move and facelet definitions follow the competition kit's subject model
// (program/generator/subject/cube.mjs): Kociemba facelet order U,R,F,D,L,B,
// cubie numbering corners URF,UFL,ULB,UBR,DFR,DLF,DBL,DRB and edges
// UR,UF,UL,UB,DR,DF,DL,DB,FR,FL,BL,BR, and the six BASIC face turns.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const FACES = 'URFDLB';
const AXIS = [0, 1, 2, 0, 1, 2]; // U/D, R/L, F/B

// The six face turns as cubie permutations and orientation changes.
const BASIC = [
  { cp: [3, 0, 1, 2, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [4, 1, 2, 0, 7, 5, 6, 3], co: [2, 0, 0, 1, 1, 0, 0, 2], ep: [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [1, 5, 2, 3, 0, 4, 6, 7], co: [1, 2, 0, 0, 2, 1, 0, 0], ep: [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0] },
  { cp: [0, 1, 2, 3, 5, 6, 7, 4], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [0, 2, 6, 3, 4, 1, 5, 7], co: [0, 1, 2, 0, 0, 2, 1, 0], ep: [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [0, 1, 3, 7, 4, 5, 2, 6], co: [0, 0, 1, 2, 0, 0, 2, 1], ep: [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1] },
];

// Facelet positions of each corner / edge (kit subject definition).
const f = (face, n) => 9 * FACES.indexOf(face) + n - 1;
const CORNER_FACELET = [
  [f('U', 9), f('R', 1), f('F', 3)], [f('U', 7), f('F', 1), f('L', 3)],
  [f('U', 1), f('L', 1), f('B', 3)], [f('U', 3), f('B', 1), f('R', 3)],
  [f('D', 3), f('F', 9), f('R', 7)], [f('D', 1), f('L', 9), f('F', 7)],
  [f('D', 7), f('B', 9), f('L', 7)], [f('D', 9), f('R', 9), f('B', 7)],
];
const EDGE_FACELET = [
  [f('U', 6), f('R', 2)], [f('U', 8), f('F', 2)], [f('U', 4), f('L', 2)], [f('U', 2), f('B', 2)],
  [f('D', 6), f('R', 8)], [f('D', 2), f('F', 8)], [f('D', 4), f('L', 8)], [f('D', 8), f('B', 8)],
  [f('F', 6), f('R', 4)], [f('F', 4), f('L', 6)], [f('B', 6), f('L', 4)], [f('B', 4), f('R', 6)],
];
const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

/** Parse a 54-letter facelet string into cubie form, or null if invalid. */
function fromFacelets(s) {
  if (typeof s !== 'string' || !/^[URFDLB]{54}$/.test(s)) return null;
  for (let i = 0; i < 6; i++) if (s[9 * i + 4] !== FACES[i]) return null;
  const cp = new Array(8); const co = new Array(8);
  const ep = new Array(12); const eo = new Array(12);
  const seenC = new Set();
  for (let i = 0; i < 8; i++) {
    let ori = 0;
    while (ori < 3 && s[CORNER_FACELET[i][ori]] !== 'U' && s[CORNER_FACELET[i][ori]] !== 'D') ori++;
    if (ori === 3) return null;
    const col1 = s[CORNER_FACELET[i][(ori + 1) % 3]];
    const col2 = s[CORNER_FACELET[i][(ori + 2) % 3]];
    const j = CORNER_COLOR.findIndex((cc) => cc[0] === s[CORNER_FACELET[i][ori]] && cc[1] === col1 && cc[2] === col2);
    if (j < 0 || seenC.has(j)) return null;
    seenC.add(j);
    cp[i] = j; co[i] = ori;
  }
  const seenE = new Set();
  for (let i = 0; i < 12; i++) {
    const a = s[EDGE_FACELET[i][0]];
    const b = s[EDGE_FACELET[i][1]];
    let j = EDGE_COLOR.findIndex((ec) => ec[0] === a && ec[1] === b);
    let o = 0;
    if (j < 0) {
      j = EDGE_COLOR.findIndex((ec) => ec[0] === b && ec[1] === a);
      o = 1;
    }
    if (j < 0 || seenE.has(j)) return null;
    seenE.add(j);
    ep[i] = j; eo[i] = o;
  }
  return { cp, co, ep, eo };
}

/** Apply one quarter turn of `face` to cubie arrays in place (state * move). */
function quarterTurn(c, face) {
  const m = BASIC[face];
  const ocp = c.cp.slice(); const oco = c.co.slice();
  const oep = c.ep.slice(); const oeo = c.eo.slice();
  for (let i = 0; i < 8; i++) { c.cp[i] = ocp[m.cp[i]]; c.co[i] = (oco[m.cp[i]] + m.co[i]) % 3; }
  for (let i = 0; i < 12; i++) { c.ep[i] = oep[m.ep[i]]; c.eo[i] = (oeo[m.ep[i]] + m.eo[i]) % 2; }
}

/** Apply move number m (face*3+power) to cubie arrays in place. */
function applyMove(c, m) {
  const face = (m / 3) | 0;
  const times = (m % 3) + 1;
  for (let k = 0; k < times; k++) quarterTurn(c, face);
}

const moveName = (m) => FACES[(m / 3) | 0] + ['', '2', "'"][m % 3];

/** The inverse cube (as cubie arrays). */
function invertCube(c) {
  const cp = new Array(8); const co = new Array(8);
  const ep = new Array(12); const eo = new Array(12);
  for (let i = 0; i < 8; i++) { cp[c.cp[i]] = i; co[c.cp[i]] = (3 - c.co[i]) % 3; }
  for (let i = 0; i < 12; i++) { ep[c.ep[i]] = i; eo[c.ep[i]] = c.eo[i]; }
  return { cp, co, ep, eo };
}

/** Invert a move sequence: reverse order, invert each move. */
function invertSeq(seq) {
  const out = new Array(seq.length);
  for (let i = 0; i < seq.length; i++) {
    const m = seq[seq.length - 1 - i];
    const p = m % 3;
    out[i] = m - p + (p === 0 ? 2 : p === 2 ? 0 : 1);
  }
  return out;
}

// The solved slice coordinate: slice edges (8..11) sit in slots 8..11.
const SLICE_SOLVED = 494;
// twist: corner orientations co[0..6] as a base-3 number (2187 values).
// flip:  edge orientations eo[0..10] as a base-2 number (2048 values).
// slice: combination index of the 4 slice-edge slots among 12 (495 values).
// cornerPerm / edgePerm: Lehmer codes of cp (40320) and of the 8 UD edges
//   in slot order (40320). slicePerm: Lehmer code of the 4 slice edges in
//   slot order (24). All move tables are generated at runtime from BASIC.

const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320];
const COMB = [];
for (let n = 0; n <= 12; n++) {
  COMB[n] = [];
  for (let k = 0; k <= 4; k++) {
    if (k === 0) COMB[n][k] = 1;
    else if (k > n) COMB[n][k] = 0;
    else COMB[n][k] = COMB[n - 1][k - 1] + COMB[n - 1][k];
  }
}

function twistOf(co) {
  let t = 0;
  for (let i = 0; i < 7; i++) t = t * 3 + co[i];
  return t;
}
function coOfTwist(t) {
  const co = new Array(8).fill(0);
  let sum = 0;
  for (let i = 6; i >= 0; i--) { co[i] = t % 3; sum += co[i]; t = (t / 3) | 0; }
  co[7] = (3 - (sum % 3)) % 3;
  return co;
}
function flipOf(eo) {
  let v = 0;
  for (let i = 0; i < 11; i++) v = v * 2 + eo[i];
  return v;
}
function eoOfFlip(v) {
  const eo = new Array(12).fill(0);
  let sum = 0;
  for (let i = 10; i >= 0; i--) { eo[i] = v % 2; sum += eo[i]; v = (v / 2) | 0; }
  eo[11] = sum % 2; // edge-orientation parity: the 12 bits sum to an even number
  return eo;
}
function sliceOf(ep) {
  let s = 0; let k = 0;
  for (let i = 0; i < 12; i++) {
    if (ep[i] >= 8) { s += COMB[i][k + 1]; k++; }
  }
  return s;
}
function epOfSlice(s) {
  const ep = new Array(12);
  const slots = [];
  let rem = s;
  for (let k = 4; k >= 1; k--) {
    let p = k - 1;
    while (COMB[p + 1][k] <= rem) p++;
    slots.push(p);
    rem -= COMB[p][k];
  }
  slots.sort((a, b) => a - b);
  let si = 0; let ui = 0;
  for (let i = 0; i < 12; i++) {
    if (si < 4 && slots[si] === i) { ep[i] = 8 + si; si++; }
    else { ep[i] = ui; ui++; }
  }
  return ep;
}
function permCode(p) {
  let code = 0;
  const n = p.length;
  for (let i = 0; i < n; i++) {
    let c = 0;
    for (let j = i + 1; j < n; j++) if (p[j] < p[i]) c++;
    code = code * (n - i) + c;
  }
  return code;
}
function codeToPerm(code, n) {
  const avail = [];
  for (let i = 0; i < n; i++) avail.push(i);
  const p = new Array(n);
  for (let i = 0; i < n; i++) {
    const f = FACT[n - 1 - i];
    const idx = (code / f) | 0;
    p[i] = avail.splice(idx, 1)[0];
    code -= idx * f;
  }
  return p;
}
// UD-edge permutation: the 8 non-slice edges in slot order, Lehmer-coded.
function udPermOf(ep) {
  const seq = [];
  for (let i = 0; i < 12; i++) if (ep[i] < 8) seq.push(ep[i]);
  return permCode(seq);
}
// Slice-edge permutation: the 4 slice edges in slot order (minus 8).
function slicePermOf(ep) {
  const seq = [];
  for (let i = 0; i < 12; i++) if (ep[i] >= 8) seq.push(ep[i] - 8);
  return permCode(seq);
}

// ---- Move tables (generated once at startup) ----
const G1 = [0, 1, 2, 9, 10, 11, 4, 13, 7, 16]; // U U2 U' D D2 D' R2 L2 F2 B2
let twistMove; let flipMove; let sliceMove; // [coord * 18 + move]
let cpMove; let epMove; let spMove;         // [coord * 10 + g1move]

function buildMoveTables() {
  twistMove = new Int16Array(2187 * 18);
  flipMove = new Int16Array(2048 * 18);
  sliceMove = new Int16Array(495 * 18);
  cpMove = new Int32Array(40320 * 10);
  epMove = new Int32Array(40320 * 10);
  spMove = new Int8Array(24 * 10);
  const idCp = [0, 1, 2, 3, 4, 5, 6, 7];
  const idEp = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
  for (let t = 0; t < 2187; t++) {
    for (let m = 0; m < 18; m++) {
      const c = { cp: idCp.slice(), co: coOfTwist(t), ep: idEp.slice(), eo: new Array(12).fill(0) };
      applyMove(c, m);
      twistMove[t * 18 + m] = twistOf(c.co);
    }
  }
  for (let v = 0; v < 2048; v++) {
    for (let m = 0; m < 18; m++) {
      const c = { cp: idCp.slice(), co: new Array(8).fill(0), ep: idEp.slice(), eo: eoOfFlip(v) };
      applyMove(c, m);
      flipMove[v * 18 + m] = flipOf(c.eo);
    }
  }
  for (let s = 0; s < 495; s++) {
    for (let m = 0; m < 18; m++) {
      const c = { cp: idCp.slice(), co: new Array(8).fill(0), ep: epOfSlice(s), eo: new Array(12).fill(0) };
      applyMove(c, m);
      sliceMove[s * 18 + m] = sliceOf(c.ep);
    }
  }
  for (let cp = 0; cp < 40320; cp++) {
    const base = codeToPerm(cp, 8);
    for (let k = 0; k < 10; k++) {
      const c = { cp: base.slice(), co: new Array(8).fill(0), ep: idEp.slice(), eo: new Array(12).fill(0) };
      applyMove(c, G1[k]);
      cpMove[cp * 10 + k] = permCode(c.cp);
    }
  }
  for (let e = 0; e < 40320; e++) {
    const base = codeToPerm(e, 8);
    const full = base.concat([8, 9, 10, 11]);
    for (let k = 0; k < 10; k++) {
      const c = { cp: idCp.slice(), co: new Array(8).fill(0), ep: full.slice(), eo: new Array(12).fill(0) };
      applyMove(c, G1[k]);
      epMove[e * 10 + k] = udPermOf(c.ep);
    }
  }
  for (let sp = 0; sp < 24; sp++) {
    const base = codeToPerm(sp, 4).map((x) => x + 8);
    const full = [0, 1, 2, 3, 4, 5, 6, 7].concat(base);
    for (let k = 0; k < 10; k++) {
      const c = { cp: idCp.slice(), co: new Array(8).fill(0), ep: full.slice(), eo: new Array(12).fill(0) };
      applyMove(c, G1[k]);
      spMove[sp * 10 + k] = slicePermOf(c.ep);
    }
  }
}

// ---- Pruning tables (BFS from solved, generated once at startup) ----
let ptSliceTwist; let ptSliceFlip; let ptCornerSlice; let ptEdgeSlice;

function bfs(size, moves, next, start) {
  const tab = new Int8Array(size).fill(-1);
  const q = new Int32Array(size);
  tab[start] = 0;
  q[0] = start;
  let head = 0; let tail = 1;
  while (head < tail) {
    const s = q[head++];
    const d = tab[s] + 1;
    for (let k = 0; k < moves.length; k++) {
      const ns = next(s, moves[k]);
      if (tab[ns] < 0) { tab[ns] = d; q[tail++] = ns; }
    }
  }
  return tab;
}

function buildPruningTables() {
  const all18 = [];
  for (let m = 0; m < 18; m++) all18.push(m);
  const g1idx = [];
  for (let k = 0; k < 10; k++) g1idx.push(k);
  ptSliceTwist = bfs(495 * 2187, all18, (s, m) => {
    const sl = (s / 2187) | 0; const tw = s % 2187;
    return sliceMove[sl * 18 + m] * 2187 + twistMove[tw * 18 + m];
  }, SLICE_SOLVED * 2187);
  ptSliceFlip = bfs(495 * 2048, all18, (s, m) => {
    const sl = (s / 2048) | 0; const fl = s % 2048;
    return sliceMove[sl * 18 + m] * 2048 + flipMove[fl * 18 + m];
  }, SLICE_SOLVED * 2048);
  ptCornerSlice = bfs(40320 * 24, g1idx, (s, k) => {
    const cp = (s / 24) | 0; const sp = s % 24;
    return cpMove[cp * 10 + k] * 24 + spMove[sp * 10 + k];
  }, 0);
  ptEdgeSlice = bfs(40320 * 24, g1idx, (s, k) => {
    const ep = (s / 24) | 0; const sp = s % 24;
    return epMove[ep * 10 + k] * 24 + spMove[sp * 10 + k];
  }, 0);
}

// ---- Search ----
// Deterministic node budget shared by the whole solve of one cube (both
// the cube and its inverse). Nodes are counted, never wall-clock time.
// Per phase-1 depth, phase-1 solutions are collected first, ranked by
// their phase-2 lower bound, and phase 2 is tried best-first; each
// phase-2 attempt is capped in depth and in nodes so one bad candidate
// cannot eat the budget.
let nodes = 0;
let nodeBudget = 0;
let best = 99;
let bestSeq = null;
let p2Seq = null;
let curInverse = false; // true while searching the inverse cube
let p2Limit = Infinity; // per-attempt node cap for phase 2
let collectCount = 0;

const P2_MAX_DEPTH = 12;
const P2_NODES_PER_TRY = 2000000;
const P1_COLLECT_MAX = 3000;

// Phase-1 IDA*: enumerate phase-1 solutions at exactly maxDepth, calling
// onSolution(seq) for each. Returns true when the search should stop.
function dfs1(tw, fl, sl, depth, maxDepth, lastFace, faceBefore, seq, onSolution) {
  if (nodes >= nodeBudget || best <= 19 || collectCount >= P1_COLLECT_MAX) return true;
  nodes++;
  if (depth === maxDepth) {
    if (tw === 0 && fl === 0 && sl === SLICE_SOLVED) {
      onSolution(seq);
      return nodes >= nodeBudget || best <= 19 || collectCount >= P1_COLLECT_MAX;
    }
    return false;
  }
  const h1 = ptSliceTwist[sl * 2187 + tw];
  const h2 = ptSliceFlip[sl * 2048 + fl];
  const h = h1 > h2 ? h1 : h2;
  if (depth + h > maxDepth) return false;
  for (let m = 0; m < 18; m++) {
    const f = (m / 3) | 0;
    if (f === lastFace) continue;
    if (lastFace >= 0 && AXIS[f] === AXIS[lastFace] && f === faceBefore) continue;
    seq[depth] = m;
    if (dfs1(twistMove[tw * 18 + m], flipMove[fl * 18 + m], sliceMove[sl * 18 + m],
      depth + 1, maxDepth, f, lastFace, seq, onSolution)) return true;
  }
  return false;
}

// Phase-2 IDA* over the 10 G1 moves. Returns true when a solution of
// exactly maxDepth was found (stored in p2Seq).
function dfs2(cp, ep, sp, depth, maxDepth, lastFace, faceBefore, seq) {
  if (nodes >= nodeBudget || nodes >= p2Limit) return false;
  nodes++;
  if (depth === maxDepth) {
    if (cp === 0 && ep === 0 && sp === 0) { p2Seq = seq.slice(0, depth); return true; }
    return false;
  }
  const h1 = ptCornerSlice[cp * 24 + sp];
  const h2 = ptEdgeSlice[ep * 24 + sp];
  const h = h1 > h2 ? h1 : h2;
  if (depth + h > maxDepth) return false;
  for (let k = 0; k < 10; k++) {
    const m = G1[k];
    const f = (m / 3) | 0;
    if (f === lastFace) continue;
    if (lastFace >= 0 && AXIS[f] === AXIS[lastFace] && f === faceBefore) continue;
    seq[depth] = m;
    if (dfs2(cpMove[cp * 10 + k], epMove[ep * 10 + k], spMove[sp * 10 + k],
      depth + 1, maxDepth, f, lastFace, seq)) return true;
    if (nodes >= nodeBudget || nodes >= p2Limit) return false;
  }
  return false;
}

// Phase-2 lower bound of the state reached by a phase-1 solution.
function phase2LB(seq, d1, cube) {
  const c = { cp: cube.cp.slice(), co: cube.co.slice(), ep: cube.ep.slice(), eo: cube.eo.slice() };
  for (let i = 0; i < d1; i++) applyMove(c, seq[i]);
  const cp = permCode(c.cp);
  const ep = udPermOf(c.ep);
  const sp = slicePermOf(c.ep);
  return { cp, ep, sp, lb2: Math.max(ptCornerSlice[cp * 24 + sp], ptEdgeSlice[ep * 24 + sp]) };
}

// Given a phase-1 solution (moves in `seq`, length d1) for `cube`, run
// phase-2 IDA* for increasing d2 while it can still beat `best`.
function tryPhase2(seq, d1, cube) {
  const { cp, ep, sp, lb2 } = phase2LB(seq, d1, cube);
  const d2Max = Math.min(best - d1 - 1, P2_MAX_DEPTH);
  if (lb2 > d2Max) return false;
  p2Limit = nodes + P2_NODES_PER_TRY;
  const seq2 = new Array(12);
  for (let d2 = lb2; d2 <= d2Max; d2++) {
    if (nodes >= nodeBudget || nodes >= p2Limit || best <= 19) break;
    if (dfs2(cp, ep, sp, 0, d2, -1, -1, seq2)) {
      best = d1 + d2;
      const full = seq.slice(0, d1).concat(p2Seq);
      bestSeq = curInverse ? invertSeq(full) : full;
      p2Limit = Infinity;
      return true;
    }
  }
  p2Limit = Infinity;
  return false;
}

// Solve one cube. Tries the cube, then its inverse (inverting the found
// moves back), and returns the shortest move sequence found, or null.
function solveOne(cube, budget) {
  nodes = 0;
  best = 99;
  bestSeq = null;
  const variants = [cube, invertCube(cube)];
  for (let v = 0; v < 2; v++) {
    curInverse = v === 1;
    nodeBudget = v === 0 ? (budget / 2) | 0 : budget;
    const c = variants[v];
    const tw0 = twistOf(c.co);
    const fl0 = flipOf(c.eo);
    const sl0 = sliceOf(c.ep);
    const lb1 = Math.max(ptSliceTwist[sl0 * 2187 + tw0], ptSliceFlip[sl0 * 2048 + fl0]);
    for (let d1 = lb1; d1 <= 12; d1++) {
      if (nodes >= nodeBudget || best <= 19) break;
      const cands = [];
      collectCount = 0;
      const seq = new Array(12);
      dfs1(tw0, fl0, sl0, 0, d1, -1, -1, seq, (s) => {
        collectCount++;
        const { lb2 } = phase2LB(s, d1, c);
        cands.push({ seq: s.slice(0, d1), lb2 });
      });
      cands.sort((a, b) => a.lb2 - b.lb2);
      for (const cand of cands) {
        if (nodes >= nodeBudget || best <= 19) break;
        if (d1 + cand.lb2 >= best) break;
        tryPhase2(cand.seq, d1, c);
      }
    }
    if (best <= 19) break;
  }
  return bestSeq;
}

// ---- Main ----
// Per-cube deterministic node budget. Tables are built once and shared by
// all 10 cubes of the set.
const NODES_PER_CUBE = 30000000;

const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

buildMoveTables();
buildPruningTables();

for (const id of readdirSync(I).sort()) {
  const cube = fromFacelets(readFileSync(join(I, id, 'cube.txt'), 'utf8').trim());
  if (cube === null) throw new Error(`${id}/cube.txt names no cube`);
  const moves = solveOne(cube, NODES_PER_CUBE);
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), (moves ?? []).map(moveName).join(' ') + '\n');
}
