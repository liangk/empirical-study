/**
 * Bundle one piece of code for the browser with three bundlers, minified, and give the size.
 * React and React DOM are left out, so a number is what the library itself adds.
 *
 *   TOOLS  a folder whose node_modules has esbuild, webpack, rollup and its plugins (package.json)
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const TOOLS = path.resolve(process.env.TOOLS);
const tool = (m) => require(require.resolve(m, { paths: [TOOLS] }));
const EXTERNAL = [/^react$/, /^react\//, /^react-dom$/, /^react-dom\//];
const gz = (text) => zlib.gzipSync(text, { level: 9 }).length;
const EXTS = ['.mjs', '.js', '.json', '.jsx', '.ts', '.tsx'];

async function withEsbuild(entry) {
  const r = await tool('esbuild').build({
    entryPoints: [entry], bundle: true, minify: true, platform: 'browser', format: 'esm', write: false, logLevel: 'silent', external: ['react', 'react/*', 'react-dom', 'react-dom/*'],
    loader: { '.css': 'empty', '.svg': 'empty', '.png': 'empty', '.woff': 'empty', '.woff2': 'empty', '.ttf': 'empty', '.eot': 'empty' },
  });
  return Buffer.from(r.outputFiles[0].contents);
}
function withWebpack(entry) {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'wp-'));
  return new Promise((ok, fail) => {
    tool('webpack')({
      mode: 'production', target: 'web', entry, context: path.dirname(entry), devtool: false, performance: false, stats: 'none',
      experiments: { outputModule: true }, output: { path: out, filename: 'o.js', chunkFilename: '[id].chunk.js', library: { type: 'module' } },
      externalsType: 'module', externals: EXTERNAL,
      resolve: { extensions: EXTS, fallback: { crypto: false, fs: false, path: false, stream: false, buffer: false, util: false, http: false, https: false, url: false, zlib: false, os: false, net: false, tls: false, assert: false, child_process: false } },
      module: { rules: [{ test: /\.m?js$/, resolve: { fullySpecified: false } }, { test: /\.(css|svg|png|woff2?|ttf|eot)$/, type: 'asset/source', generator: { emit: false } }] },
    }, (err, stats) => {
      const e = err || (stats.hasErrors() && new Error(stats.toJson({ all: false, errors: true }).errors[0].message.split('\n').slice(0, 2).join(' ')));
      const code = e ? null : fs.readFileSync(path.join(out, 'o.js'));
      fs.rmSync(out, { recursive: true, force: true });
      e ? fail(e) : ok(code);
    });
  });
}
async function withRollup(entry) {
  const d = (m) => { const x = tool(m); return x.default || x; };
  const bundle = await tool('rollup').rollup({
    input: entry, onwarn() {}, external: (id) => EXTERNAL.some((r) => r.test(id)),
    plugins: [
      { name: 'assets', load: (id) => (/\.(css|svg|png|woff2?|ttf|eot)$/.test(id) ? 'export default ""' : null) },
      d('@rollup/plugin-replace')({ 'process.env.NODE_ENV': '"production"', preventAssignment: true }),
      d('@rollup/plugin-node-resolve')({ browser: true, extensions: EXTS, preferBuiltins: false }), d('@rollup/plugin-commonjs')(), d('@rollup/plugin-json')(),
    ],
  });
  const { output } = await bundle.generate({ format: 'es', inlineDynamicImports: true });
  await bundle.close();
  return Buffer.from((await tool('terser').minify(output[0].code, { module: true, compress: { passes: 2 } })).code);
}

/** `code` is bundled as if it stood in `dir`, whose node_modules has the libraries. */
async function sizes(code, dir, bundlers = ['esbuild', 'webpack', 'rollup']) {
  const entry = path.join(dir, `.entry-${process.pid}-${Math.random().toString(36).slice(2)}.mjs`);
  fs.writeFileSync(entry, code);
  const result = {};
  try {
    for (const b of bundlers) {
      try { const buf = await { esbuild: withEsbuild, webpack: withWebpack, rollup: withRollup }[b](entry); result[b] = { raw: buf.length, gzip: gz(buf) }; }
      catch (e) { result[b] = { error: String(e.message || e).split('\n')[0].slice(0, 160) }; }
    }
  } finally { fs.rmSync(entry, { force: true }); }
  return result;
}
module.exports = { sizes, gz };
