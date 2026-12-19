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
    '\n;return {initialState,cloneState,legalMoves,doMove,undoMove,inCheck,kingSq,toFen,stateFromFen,sanFor,positionKey,insufficient,thinkMoveSync,premoveTargets,classifyCpLoss,WORKER_DRIVER};'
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
  const assetBase = existsSync(join(root, 'public', 'assets')) ? join(root, 'public', 'assets') : join(root, 'assets');
  for (const name of expected) {
    const fp = join(assetBase, 'real', name);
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

test('Premove target generation and centipawn loss classification', () => {
  const st = api.initialState();
  // Pawn on e2 (sq 52): can premove e3 (44), e4 (36), d3 (43), f3 (45)
  const pawnTgts = api.premoveTargets(st.board, 52);
  assert.deepEqual(pawnTgts.sort((a, b) => a - b), [36, 43, 44, 45]);
  // Knight on g1 (sq 62): e2 (52), f3 (45), h3 (47)
  const knTgts = api.premoveTargets(st.board, 62);
  assert.deepEqual(knTgts.sort((a, b) => a - b), [45, 47, 52]);
  // King on e1 (sq 60): adjacent squares + castling g1 (62) and c1 (58)
  const kgTgts = api.premoveTargets(st.board, 60);
  assert.ok(kgTgts.includes(62) && kgTgts.includes(58), 'king premove must include castling squares');

  assert.equal(api.classifyCpLoss(0), 'best');
  assert.equal(api.classifyCpLoss(15), 'best');
  assert.equal(api.classifyCpLoss(40), 'good');
  assert.equal(api.classifyCpLoss(90), 'inacc');
  assert.equal(api.classifyCpLoss(200), 'mistake');
  assert.equal(api.classifyCpLoss(450), 'blunder');
});

test('Round 3 improvements: wood sound, premoves, analysis sheet, confirmDlg cleanup, and 3D optimizations', () => {
  assert.ok(html.includes('function playWood('), 'tactile wood sound synthesizer must exist');
  assert.ok(html.includes('function closeConfirmDlg('), 'closeConfirmDlg cleanup helper must exist');
  assert.ok(html.includes('id="analysisSheet"') && html.includes('id="btnAnalyze"'), 'post-game analysis UI must exist');
  assert.ok(html.includes('function mergeBufferGeos('), '3D geometry merger must exist');
  assert.ok(html.includes('const THEME_3D={') && html.includes('T.applyTheme='), 'unified 3D themes must exist');
  assert.ok(html.includes('pmrem.fromScene(es,0.02)'), 'PMREM sigma must stay within safe r158 limit');
  assert.ok(!html.includes('MeshPhysicalMaterial'), 'expensive clearcoat physical materials should be replaced by MeshStandardMaterial');
  assert.ok(html.includes('shadowMap.autoUpdate=false'), 'shadows must update on-demand only');
  assert.ok(html.includes('M34.5 74.5'), 'crisp Modern 2D Staunton knight SVG path must be active');
});

test('Round 4 improvements: 3D study room, instanced meshes, sculpted knight, unstretched coord labels, and photo app icon', () => {
  const assetBase = existsSync(join(root, 'public', 'assets')) ? join(root, 'public', 'assets') : join(root, 'assets');
  const iconWebp = join(assetBase, 'app_icon.webp');
  assert.ok(existsSync(iconWebp) && statSync(iconWebp).size > 2000, 'assets/app_icon.webp must exist');
  assert.ok(html.includes('href="assets/app_icon.webp"') && html.includes('src="assets/app_icon.webp"'), 'favicon and menu logo must use app_icon.webp');
  assert.ok(html.includes('function buildKnightHeadParts('), 'parametric 3D Staunton knight sculptor must exist');
  assert.ok(html.includes('function buildStudyRoom('), '3D parlor study room & chess table builder must exist');
  assert.ok(html.includes('new THREE.InstancedMesh('), '3D pieces must use GPU instancing');
  assert.ok(html.includes('worldH=8*(pxH/2048)'), '3D coordinate strip aspect ratio must match canvas 1:1');
  assert.ok(!html.includes('x.scale(1.45,1)'), 'stretched coordinate text scaling must be removed');
  assert.ok(html.includes('Math.round(dg.slot.x+3.5)'), '3D drag-drop must use lifted piece board coordinates');
});

test('Round 5 improvements: worker loop, analysis repMap reset, 3D room/camera/drag/pacing fixes', () => {
  assert.ok(!api.WORKER_DRIVER.includes('setTimeout(step,0)'), 'worker must run synchronous iterative deepening instead of clamped setTimeout steps');
  assert.ok(html.includes('tdGen++') && html.includes('gen!==tdGen'), 'async enable3D must be guarded against stale race conditions');
  assert.ok(html.includes('T.cancelDrag=function()'), '3D mode must provide drag cancellation on blur/visibility/endGame');
  assert.ok(html.includes('T.dropTween='), '3D legal drag-drop must settle smoothly without teleporting back to origin');
  assert.ok(html.includes('BoxGeometry(40,22,40)'), '3D study room must be large enough to prevent camera wall/bookcase clipping');
  assert.ok(html.includes('0.0295,4.035'), 'brass inlay must sit flush above frame top surface');
  assert.ok(html.includes('clientWaitSync'), 'software WebGL mode must pace frames via WebGL2 fenceSync');
  assert.ok(/T\.dirty=false[\s\S]*?renderer\.render\(scene,camera\);\s*\n\s*if\(active\|\|T\.dirty\)T\.scheduleFrame\(\)/.test(html), 'T.dirty must clear before render to avoid double renders');
  assert.ok(html.includes('sc.left=-5.6;sc.right=5.6;sc.top=5.6;sc.bottom=-5.6'), 'shadow camera frustum must cover full board and tall pieces');
  assert.ok(/\.anCard \.ah,\.anCard>b/.test(html), 'analysis cards must style .ah/.av/.ac elements');
});

test('Round 6 improvements: FEN castling validation, PGN strip, atomic online finish, bulk replay, XSS & 3D fixes', () => {
  // 1. stateFromFen strips impossible castling flags when kings/rooks are missing/displaced
  const missingRooks = api.stateFromFen('4k3/8/8/8/8/8/8/4K3 w KQkq - 0 1');
  assert.ok(missingRooks);
  assert.deepEqual(missingRooks.castle, { K: false, Q: false, k: false, q: false });
  const partialRook = api.stateFromFen('r3k3/8/8/8/8/8/8/4K2R w KQkq - 0 1');
  assert.ok(partialRook);
  assert.deepEqual(partialRook.castle, { K: true, Q: false, k: false, q: true });

  // 2. Actual pgnStripComments handles {comments (parens)}, ; line comments, 1. ... e5, and ...
  const stripMatch = src.match(/function pgnStripComments\(t\)\{[\s\S]*?\.trim\(\)\}/);
  assert.ok(stripMatch, 'pgnStripComments must exist');
  const pgnStripComments = new Function(stripMatch[0] + '\nreturn pgnStripComments;')();
  const sample = '1. e4 {Best (by test) move!} (1. d4 d5) 1. ... e5 ; king pawn\n2. Nf3 ... Nc6 $1 1-0';
  assert.equal(pgnStripComments(sample), 'e4 e5 Nf3 Nc6 1-0');

  // 3. Round 6 UI/online/3D structural invariants
  assert.ok(html.includes('sendMoveToRoom(m,over)'), 'online terminal moves must commit result atomically inside sendMoveToRoom');
  assert.ok(html.includes('deferRender:true') && html.includes('bulk:true'), 'bulk replay paths must defer intermediate renders');
  assert.ok(html.includes('esc(s.info.desc)'), 'renderSavesPanel must escape saved game descriptions');
  assert.ok(html.includes("if(!$('settingsDlg').classList.contains('hidden'))"), 'global Escape handler must dismiss modals from any screen');
  assert.ok(html.includes("var orph=$('boardWrap').querySelector('canvas')"), 'enable3D fallback must clean up orphaned canvas elements');
  assert.ok(!html.includes('live&&G.hint'), 'Analysis historical G.hint highlights must render in both 2D and 3D');
  assert.ok(html.includes("G.humanColor==='b'&&G.history.length<=1&&G.st.turn==='b'"), 'undo must avoid re-triggering AI move 1 when playing as Black with no human move yet');
  assert.ok(html.includes('if(TD.pool[k0]===dSlot){') && html.includes('!dg.pre&&pSq2>=0&&pSq2!==dg.sq'), '3D sync3D must preserve dSlot across drags and allow click-through past selected overhang');
});

test('Round 7 improvements: floor Z-fighting elimination, 60-FPS drag shadows, instanced highlights, and 3D optimizations', () => {
  assert.ok(html.includes('nrm.getY(a)>-0.9') && html.includes('wallGeo.clearGroups()'), 'roomShell bottom face must be stripped so it never Z-fights with floor plane');
  assert.ok(html.includes('PerspectiveCamera(45,1,0.65,85)'), '3D camera must cover deep 3D night sky while keeping near plane tight');
  assert.ok(html.includes('BoxGeometry(17.4,0.036,14.2)'), 'study rug must use solid geometry proud of floor instead of thin plane');
  assert.ok(html.includes('PCFSoftShadowMap') && !html.includes('lastShadowAt>=160'), '3D shadows must use PCFSoftShadowMap and update without 160ms drag throttling');
  assert.ok(html.includes('if(T.dragDirty){T.dragDirty=false;instDirty=true;}') && html.includes('if(hiDetail&&T.shadowDirty){renderer.shadowMap.needsUpdate=true;T.shadowDirty=false;}'), 'T.loop must coalesce drag instances and lock shadow updates per frame');
  assert.ok(html.includes('var hlInst={sq:makeHlInst(') && html.includes('T.syncHighlights=function('), '3D highlights must use pooled InstancedMesh with lightweight T.syncHighlights');
  assert.ok(html.includes('var liftFade=Math.max(0,1-lift*2.8)'), 'lifted pieces must fade ground contact-AO blob to avoid double shadows');
  assert.ok(html.includes('bumpMap:pieceBump') && html.includes('function makeAtlas('), 'pieces must bind wood bumpMap in hiDetail and coord rails must share merged atlas textures');
});

test('Round 8 improvements: MIT 3D Staunton models, single-sided pure analog clock, hollow mug with crema & steam, tall parlor chairs', () => {
  const assetBase = existsSync(join(root, 'public', 'assets')) ? join(root, 'public', 'assets') : join(root, 'assets');
  const stauntonJs = join(assetBase, 'staunton_pieces.js');
  const stauntonLic = join(assetBase, 'staunton_LICENSE.txt');
  assert.ok(existsSync(stauntonJs) && statSync(stauntonJs).size > 50000, 'assets/staunton_pieces.js must exist and contain packed 3D piece geometry');
  assert.ok(existsSync(stauntonLic) && readFileSync(stauntonLic, 'utf8').includes('MIT'), 'assets/staunton_LICENSE.txt must exist');
  assert.ok(html.includes("loadScript('assets/staunton_pieces.js')") && html.includes('function decodeStauntonGeo('), '3D builder must load and decode packed MIT Staunton meshes');
  assert.ok(html.includes('var clkX=-5.22,clkHalfZ=0.82') && html.includes('clkBackX=-0.34,clkBotFrontX=0.38,clkTopFrontX=0.14'), 'single-sided chess clock wedge must sit centered on the left side');
  assert.ok(!html.includes('clkBotHalfX'), 'double-sided symmetric clock must be removed');
  assert.ok(html.includes('makeClockFaceMesh(-0.40,0.004,0.496)') && html.includes('makeClockFaceMesh(0.40,0.504,0.996)'), 'chess clock must have front (+X) analog dials with inset UV edges');
  assert.ok(!html.includes('fillText(txt') && html.includes("dlx.fillText('GARDE'"), 'chess clock must be pure mechanical analog with NO digital LCD text box');
  assert.ok(html.includes('new THREE.TorusGeometry(bezelR,0.020,10,32)'), 'clock bezels must use hollow TorusGeometry with no solid disk behind dials');
  assert.ok(html.includes('dlc.width=1024;dlc.height=512') && html.includes('clockTex.generateMipmaps=true') && html.includes('clockTex.minFilter=THREE.LinearMipmapLinearFilter'), 'clockTex must use supersampled 1024x512 trilinear mipmaps to eliminate jagged stair-stepping');
  assert.ok(html.includes('var seatY=-1.52,floorY=-3.562,crestY=1.78'), 'parlor chairs must have stately tall high-back rests');
  assert.ok(html.includes('function makeEspressoTex()') && html.includes('new THREE.LatheGeometry(mugProf,24)') && html.includes('new THREE.TubeGeometry(hCurve'), 'coffee mug must be hollow with curved handle and crema swirl texture');
  assert.ok(html.includes('function makeSteamTex()') && html.includes('var dustPts=new THREE.Points('), 'ambient steam wisps and dust motes must be active for parlor atmosphere');
  assert.ok(html.includes('var warmFill=new THREE.PointLight('), 'balanced warm/cool lighting must include unshadowed warm side fill');
});

test('Round 9 improvements: individual parquet plank maps, live coffee shader, colorful galaxy sky (NO mountains) & luminous 3D Moon, titled mixed-color books without horizontal stacks, live clock', () => {
  assert.ok(html.includes('function makeParquetMaps(') && html.includes('normalMap:pq.normalMap') && html.includes('roughnessMap:pq.roughnessMap'), 'floor must use paired normalMap and per-plank roughnessMap so every board reflects independently');
  assert.ok(html.includes('new THREE.ShaderMaterial({') && html.includes('roomRes.coffeeMat.uniforms.uTime.value=sec'), 'espresso surface must animate via lightweight swirling ShaderMaterial');
  assert.ok(html.includes('function makeMidnightBackdropMat(') && html.includes('function addMidnightWindow(') && html.includes('addMidnightWindow(-1,skyMatN,cloudTexN,6.0,7.5,1.9,true)') && html.includes('addMidnightWindow(1,skyMatS,cloudTexS,5.6,7.0,1.8,false)'), 'windows must render distinct North/South cosmic nebula backdrops with NO mountains and a single Moon on North');
  assert.ok(!html.includes('ridgeFarN') && !html.includes('ridgeNearN'), 'mountain ridge planes must be removed completely');
  assert.ok(html.includes('makeStarField(-1,900)') && html.includes('makeStarField(1,900)') && html.includes('new THREE.Points(sg,starMat)'), 'dense split frustum-culled 3D multi-depth twinkling starfields must render behind both windows');
  assert.ok(html.includes('function makeLunarMaps(') && html.includes('new THREE.SphereGeometry(1.78,36,28)') && html.includes('vec3(0.90,0.96,1.08)'), 'North window Moon must be a luminous silvery ice-blue 3D sphere');
  assert.ok(html.includes('function makeBookSpineAtlas(') && html.includes('function pushTexturedBook(') && html.includes('var BOOK_SPINES=[') && html.includes('var mode=brnd()'), 'bookshelves must render mixed-color titled 3D leather books with empty gaps or varied organic diagonal leaning books instead of horizontal stacks');
  assert.ok(!html.includes('bh1=0.145,bh2=0.145'), 'horizontal book stacks must be removed');
  assert.ok(html.includes('function addParlorChair('), 'two parlor chairs must sit opposite each other at the chess table');
  assert.ok(html.includes('function updateClockVisuals(') && html.includes('plungerW.position.y+=') && html.includes('clockTex.needsUpdate=true') && html.includes('return changed;'), '3D chess clock must dirty-check redraws and animate brass plungers cleanly');
  assert.ok(html.includes('matrixAutoUpdate=false'), 'static room meshes must freeze matrices');
});

test('Round 10 zero-quality-loss optimizations: matte natural wood, real-time drag shadows, selective envMap, FrontSide walls, stencil:false, crisp native DPR, and GPU dust shader', () => {
  assert.ok(!html.includes('MeshLambertMaterial'), 'matte room meshes must use full per-pixel MeshStandardMaterial instead of flat Gouraud Lambert shading');
  assert.ok(!html.includes('scene.environment=envRT.texture') && html.includes('var envTex=envRT.texture') && html.includes('envMap:envTex'), 'PMREM envMap must bind selectively to hero reflective materials only');
  assert.ok(html.includes('roughness:0.80,metalness:0.0'), 'tableMat must be matte natural wood with zero glossy envMap reflection');
  assert.ok(html.includes('var ml=new THREE.MeshStandardMaterial({map:tt0.wl,bumpMap:sharedWoodBump,bumpScale:0.012,roughness:0.72,metalness:0.0})') && html.includes('var md=new THREE.MeshStandardMaterial({map:tt0.wd,bumpMap:sharedWoodBump,bumpScale:0.014,roughness:0.76,metalness:0.0})') && html.includes('var mFrame=new THREE.MeshStandardMaterial({map:tt0.wf,bumpMap:sharedWoodBump,bumpScale:0.016,roughness:0.70,metalness:0.0})'), 'matte chessboard squares and frame must omit wasteful envMap cubemap fetches');
  assert.ok(html.includes('stencil:false'), 'WebGLRenderer must disable unused stencil buffer for mobile TBDR speed');
  assert.ok(!html.includes('emaMs>20.5&&dpr>1.0') && html.includes('Math.min(LOWFX?1.25:1.75,window.devicePixelRatio||1)'), 'crisp native DPR must stay locked without dropping to blurry 1.0 or thrashing setSize');
  assert.ok(html.includes('attribute float aPhase') && html.includes('gl_PointCoord-vec2(0.5)'), 'dust motes must animate on GPU vertex shader with soft round bokeh');
  assert.ok(html.includes('if(zPos>0)g.rotateY(Math.PI)') && html.includes('side:THREE.FrontSide'), 'pierced walls must face inward strictly using FrontSide culling');
  assert.ok(html.includes('function makeRugMaps(') && html.includes('function makeVelvetTex(') && html.includes('function makeFabricBump('), 'rug, cushions, and drapes must use procedural PBR fabric textures');
  assert.ok(html.includes('if(instDirty){T.updateInstances();T.shadowDirty=true;}') && !html.includes('if(!drag3d)T.shadowDirty=true'), 'real-time shadows must update continuously while dragging a piece');
  const skyStart = html.indexOf('function makeMidnightBackdropMat(');
  const skyEnd = html.indexOf('function makeLunarMaps(');
  assert.ok(skyStart > 0 && skyEnd > skyStart && !html.slice(skyStart, skyEnd).includes('pow('), 'midnight sky shader must avoid undefined negative-base pow() calls');
});

test('Round 11 (v86): zero-flicker 3D clock hands, varied organic diagonal books, baked sky RT, no glass overdraw, and felt culling', () => {
  assert.ok(html.includes('function makeDialHands(') && html.includes('function drawStaticDial(') && html.includes('function poseDialHands('), 'clock must separate static dial canvas from physical 3D rotating hands');
  assert.ok(html.includes('if(faceKey!==lastClkKey){') && html.includes("grp.rotation.order='ZYX'"), 'static dial texture must only re-upload on turn/mode flip and hands must use ZYX rotation order');
  assert.ok(html.includes('m1=0.40+brnd()*0.20,m2=0.16+brnd()*0.16') && html.includes('var tinyTilt='), 'diagonal leaning books must vary angles, directions, heights, and pairs naturally');
  assert.ok(html.includes('function bakeSkyRT(') && html.includes('roomRes.skyRTs.forEach'), 'cosmic nebula sky must bake once to a WebGLRenderTarget and dispose on cleanup');
  assert.ok(!html.includes('glassSheenMat'), 'invisible transparent glass overdraw planes must be removed');
  assert.ok(html.includes('if(sl.y>0.015){'), 'hidden green felt base pads must be skipped when pieces rest flush on the board');
});





