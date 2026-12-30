/** What counts as product code, and the walk of Study 04's profiler.ts. */
const fs = require('fs');
const path = require('path');

const NOT_PRODUCT = /(^|\/)(tests?|__tests__|specs?|__mocks__|fixtures|__fixtures__|examples?|docs?|benchmarks?|scripts|vendor|third_party|e2e|integration-tests|website|playground|test-utils)(\/|$)|\.(test|spec)\.|\.min\./;
const SKIP = new Set(['node_modules', '.git', 'dist', 'build']);
const EXTS = ['.js', '.ts', '.jsx', '.tsx', '.mjs'];
function walk(d, out = []) {
  for (const e of fs.readdirSync(d)) {
    if (SKIP.has(e)) continue;
    const full = path.join(d, e);
    const s = fs.statSync(full, { throwIfNoEntry: false });
    if (!s) continue;
    if (s.isDirectory()) walk(full, out);
    else if (EXTS.includes(path.extname(e))) out.push(full);
  }
  return out;
}
module.exports = { NOT_PRODUCT, walk };
