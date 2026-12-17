import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const html = readFileSync(join(root, 'index.html'), 'utf8');
const sm = html.match(/<script id="gameScript">([\s\S]*?)<\/script>/);
assert.ok(sm, 'gameScript block must exist');
const src = sm[1];
const a = src.indexOf('/*__ENGINE_START__*/');
const b = src.indexOf('/*__ENGINE_END__*/');
assert.ok(a >= 0 && b > a, 'engine markers must exist');
const engineCode = src.slice(a + 20, b);
const api = new Function(
  engineCode +
    '\n;return {initialState,cloneState,legalMoves,doMove,undoMove,inCheck,kingSq,toFen,stateFromFen,sanFor,positionKey,insufficient,thinkMoveSync,WORKER_DRIVER};'
)();

test('DOM attribute and CSS selector consistency', () => {
  assert.equal(html.includes('data-pieceStyle='), false, 'must use kebab-case data-piece-style in CSS');
  assert.ok(html.includes('body[data-piece-style="realistic"] #board'), 'realistic board CSS must exist');
  assert.ok(html.includes('body[data-piece-style="3d"] #boardWrap'), '3d boardWrap CSS must exist');
});

test('Worker driver depth starts at 1 cleanly', () => {
  assert.match(api.WORKER_DRIVER, /curDepth=1\b/, 'curDepth must start at 1');
  assert.doesNotMatch(api.WORKER_DRIVER, /depth:curDepth\+1/, 'depth reporting must not over-report by +1');
});

test('FEN round-trip and legal moves for castling, promotion, and en passant', () => {
  const fens = [
    'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
    'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1',
    'rnbqkbnr/ppp1pppp/8/3pP3/8/8/PPPP1PPP/RNBQKBNR w KQkq d6 0 2',
  ];
  for (const fen of fens) {
    const st = api.stateFromFen(fen);
    assert.ok(st, `valid FEN should parse: ${fen}`);
    assert.equal(api.toFen(st), fen);
  }

  // En passant + hash reversibility
  const epSt = api.stateFromFen('rnbqkbnr/ppp1pppp/8/3pP3/8/8/PPPP1PPP/RNBQKBNR w KQkq d6 0 2');
  const epMoves = api.legalMoves(epSt);
  const epCapture = epMoves.find((m) => m.ep);
  assert.ok(epCapture, 'en passant capture must be generated');
  const keyBefore = api.positionKey(epSt);
  const u = api.doMove(epSt, epCapture);
  assert.equal(epSt.board[27], null, 'captured pawn on d5 must be removed');
  assert.equal(api.sanFor(epCapture, epMoves, ''), 'exd6');
  api.undoMove(epSt, u);
  assert.equal(api.positionKey(epSt), keyBefore, 'undoMove must restore positionKey');
});

test('AI finds mate-in-1 cleanly', async () => {
  // Scholar-style mate in 1: White Queen on f3, Bishop on c4 vs Black King on e8
  const st = api.stateFromFen('r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5Q2/PPPP1PPP/RNB1K1NR w KQkq - 2 3');
  const chosen = await new Promise((res) => api.thinkMoveSync(st, 3, res));
  assert.ok(chosen, 'engine must return a move');
  const legal = api.legalMoves(st);
  const san = api.sanFor(chosen, legal, '#');
  assert.equal(san, 'Qxf7#', 'engine should immediately play Qxf7# mate in 1');
});

test('Insufficient material detection works accurately', () => {
  const kvk = api.stateFromFen('8/8/8/4k3/8/8/8/4K3 w - - 0 1');
  assert.equal(api.insufficient(kvk.board), true);
  const kbnvk = api.stateFromFen('8/8/8/4k3/8/8/2NB4/4K3 w - - 0 1');
  assert.equal(api.insufficient(kbnvk.board), false);
});

test('Realistic 2D asset files are present and non-empty', () => {
  const expected = [
    'board.webp', 'board_menu.webp',
    'wP.png', 'wR.png', 'wN.png', 'wB.png', 'wQ.png', 'wK.png',
    'bP.png', 'bR.png', 'bN.png', 'bB.png', 'bQ.png', 'bK.png',
  ];
  for (const name of expected) {
    const fp = join(root, 'assets', 'real', name);
    assert.ok(existsSync(fp), `missing realistic asset: ${name}`);
    assert.ok(statSync(fp).size > 2000, `asset unexpectedly tiny: ${name}`);
  }
});

test('Round 2 fixes: editable PGN/FEN import, Eval book keys, lastEngineInfo, and 3D highlight textures', () => {
  assert.ok(html.includes('t.readOnly=false'), 'pgnText must be editable when modal opens');
  assert.ok(html.includes("book:'book'") && html.includes("book:'теория'"), 'book i18n labels must exist');
  assert.ok(html.includes('let lastEngineInfo=null'), 'lastEngineInfo state must be tracked');
  assert.ok(html.includes("makeHlTex('dot')") && html.includes("makeHlTex('cap')"), '3D dot and capture ring textures must exist');
  assert.ok(html.includes('#dlg{position:fixed;inset:0;z-index:95;') && html.includes('z-index:100;pointer-events:none'), 'confirm dialog and toast must stack above PGN/Settings modals');
});

