// Deeper perft suite (CI runs on native Node/V8).
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
const root = dirname(dirname(fileURLToPath(import.meta.url)));
const html = readFileSync(join(root, 'index.html'), 'utf8');
const a = html.indexOf('/*__ENGINE_START__*/'), b = html.indexOf('/*__ENGINE_END__*/');
const E = new Function(html.slice(a + 20, b) + '\nreturn {initialState,legalMoves,doMove,undoMove,hashInit};')();
function fromFen(fen){const p=fen.split(/\s+/);const board=new Array(64).fill(null);p[0].split('/').forEach((row,r)=>{let c=0;for(const ch of row){if(ch>='1'&&ch<='8')c+=+ch;else{board[r*8+c]=ch;c++}}});const cast=p[2]||'-';const st={board,turn:p[1]||'w',castle:{K:cast.includes('K'),Q:cast.includes('Q'),k:cast.includes('k'),q:cast.includes('q')},ep:-1,half:p[4]?+p[4]:0,full:p[5]?+p[5]:1,z1:0,z2:0};if(p[3]&&p[3]!=='-')st.ep=(8-+p[3][1])*8+'abcdefgh'.indexOf(p[3][0]);E.hashInit(st);return st}
function perft(st,d){if(d===0)return 1;let t=0;for(const m of E.legalMoves(st)){const u=E.doMove(st,m);t+=perft(st,d-1);E.undoMove(st,u)}return t}
const cases=[['initial',null,5,4865609],['kiwipete','r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1',4,4085603],['pos3','8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1',5,674624],['pos4','r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1',4,422333],['pos5','rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8',4,2103487],['pos6','r4rk1/1pp1qppp/p1np1n2/2b1p1B1/2B1P1b1/P1NP1N2/1PP1QPPP/R4RK1 w - - 0 10',4,3894594]];
let fail=0;for(const [name,fen,d,exp] of cases){const st=fen?fromFen(fen):E.initialState();const got=perft(st,d);const ok=got===exp;console.log((ok?'OK  ':'FAIL ')+name+' d'+d+': '+got+' (expected '+exp+')');if(!ok)fail++}
if(fail){console.error(fail+' deep perft case(s) failed');process.exit(1)}console.log('All deep perft tests passed');
