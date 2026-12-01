// Syntax-check the ENTIRE game script (not just the engine segment) so that a
// stray syntax error anywhere in index.html fails CI instead of shipping a dead app.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const html = readFileSync(join(root, 'index.html'), 'utf8');
const m = html.match(/<script id="gameScript">([\s\S]*?)<\/script>/);
if (!m) { console.error('gameScript block not found'); process.exit(1); }
try {
  new Function(m[1]); // parse only, does not execute
  console.log('OK full gameScript parses (' + m[1].length + ' chars)');
} catch (e) {
  console.error('FAIL gameScript syntax error: ' + e.message);
  process.exit(1);
}
