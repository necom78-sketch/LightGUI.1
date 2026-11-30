// Engine perft regression test. Run: node tests/perft.mjs
// Extracts the engine between /*__ENGINE_START__*/ and /*__ENGINE_END__*/ from index.html
// and counts legal move trees on standard test positions.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const html = readFileSync(join(root, 'index.html'), 'utf8');
const sm = html.match(/<script id="gameScript">([\s\S]*?)<\/script>/);
if (!sm) { console.error('gameScript block not found'); process.exit(1); }
const src = sm[1];
const a = src.indexOf('/*__ENGINE_START__*/');
const b = src.indexOf('/*__ENGINE_END__*/');
if (a < 0 || b < 0) { console.error('engine markers not found'); process.exit(1); }
const engine = src.slice(a + 20, b);
const api = new Function(engine + '\n;return {initialState,legalMoves,doMove,undoMove,hashInit};')();
const { initialState, legalMoves, doMove, undoMove, hashInit } = api;

function fromFen(fen) {
  const parts = fen.split(/\s+/);
  const board = new Array(64).fill(null);
  parts[0].split('/').forEach((row, r) => {
    let c = 0;
    for (const ch of row) {
      if (ch >= '1' && ch <= '8') c += +ch;
      else { board[r * 8 + c] = ch; c++; }
    }
  });
  const cast = parts[2] || '-';
  const st = {
    board, turn: parts[1] || 'w',
    castle: { K: cast.includes('K'), Q: cast.includes('Q'), k: cast.includes('k'), q: cast.includes('q') },
    ep: -1, half: parts[4] ? +parts[4] : 0, full: parts[5] ? +parts[5] : 1, z1: 0, z2: 0
  };
  if (parts[3] && parts[3] !== '-') st.ep = (8 - +parts[3][1]) * 8 + 'abcdefgh'.indexOf(parts[3][0]);
  hashInit(st);
  return st;
}

function perft(st, d) {
  if (d === 0) return 1;
  let t = 0;
  for (const m of legalMoves(st)) { const u = doMove(st, m); t += perft(st, d - 1); undoMove(st, u); }
  return t;
}

const tests = [
  ['initial', null, 4, 197281],
  ['kiwipete', 'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1', 3, 97862],
  ['pos3', '8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1', 4, 43238],
  ['pos4', 'r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1', 3, 9467],
  ['pos5', 'rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8', 3, 62379],
  ['pos6', 'r4rk1/1pp1qppp/p1np1n2/2b1p1B1/2B1P1b1/P1NP1N2/1PP1QPPP/R4RK1 w - - 0 10', 3, 89890]
];

let fail = 0;
for (const [name, fen, d, exp] of tests) {
  const st = fen ? fromFen(fen) : initialState();
  const got = perft(st, d);
  const ok = got === exp;
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${name} d${d}: ${got} (expected ${exp})`);
  if (!ok) fail++;
}
process.exit(fail ? 1 : 0);
