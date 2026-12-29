#!/usr/bin/env node
/**
 * Step 1: summarise results/raw/*.json into results/summary-step1.json.
 *
 * Usage: node scripts/summarize.js
 *
 * One repository is counted once: rows with the same URL, or whose URLs turned
 * out to be one repository (same_commit_as), are one, under its main framework
 * (data/primary-framework.tsv, decision 2026-12-29).
 */
const fs = require('fs');
const path = require('path');
const { ROOT, tsv, corpus, rowsOf, frameworkOf, rawFile } = require('./lib');

const pins = tsv('study03-commits.tsv');
const NON_PRODUCT = /(^|\/)(tests?|__tests__|specs?|e2e|cypress|examples?|docs?|scripts|benchmarks?|fixtures|stories|playgrounds?|demos?)\/|\.(test|spec|stories|min)\./i;
const count = (xs, f) => Object.fromEntries(Object.entries(xs.reduce((a, x) => { const k = f(x); a[k] = (a[k] || 0) + 1; return a; }, {})).sort((a, b) => b[1] - a[1]));
const sum = (xs, f) => xs.reduce((a, x) => a + f(x), 0);
const pct = (a, b) => `${a} / ${b} (${(100 * a / b).toFixed(1)}%)`;

const status = new Map(corpus.map((r) => [r.index, r.status]));
const repos = pins.filter((p) => !p.same_commit_as).map((p) => {
  const file = rawFile(p);
  const raw = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null;
  const framework = frameworkOf(p.index);
  const row = rowsOf(p.index).find((r) => r.framework === framework);
  const state = status.get(p.index) !== 'ok' ? status.get(p.index)
    : !raw ? 'gone' : raw.error ? 'error' : raw.pinned ? 'pinned' : raw.empty ? 'empty' : 'not_reproduced';
  return { index: p.index, repo: p.repo, framework, state, raw, files: Number(row.study03_files), published: Number(row.study03_findings) };
});

const withFiles = repos.filter((r) => r.files);
const usable = repos.filter((r) => ['pinned', 'empty'].includes(r.state));
const findings = usable.flatMap((r) => r.raw.old.findings[r.framework].map((f) => ({ ...f, framework: r.framework })));
const fresh = usable.flatMap((r) => r.raw.new.findings.map((f) => ({ ...f, framework: r.framework, repo: r.repo })));
const publishedTotal = sum(corpus, (r) => Number(r.study03_findings));
const distinctTotal = sum(repos, (r) => r.published);
const notUsable = withFiles.filter((r) => !usable.includes(r));
const skipped = usable.map((r) => r.raw.old.skipped);
const vueRepos = usable.filter((r) => r.framework === 'vue');
const vue = (rs) => Object.fromEntries(['files', 'noScript', 'parseFailed', 'langTs', 'langTsParseFailed', 'secondScriptBlock'].map((k) => [k, sum(rs, (r) => r.raw.old.skipped.vue[k])]));
const parseFailed = {};
for (const s of skipped) for (const [k, n] of Object.entries(s.parseFailed)) parseFailed[k] = (parseFailed[k] || 0) + n;
const lost = vueRepos.flatMap((r) => r.raw.old.lostInVue);

const summary = {
  repositories: repos.length, states: count(repos, (r) => r.state),
  rowsChecked: sum(usable, (r) => r.raw.attempts.find((a) => a.commit === r.raw.commit).rows.length),
  pinnedBy: count(usable.filter((r) => r.state === 'pinned' || r.state === 'empty'), (r) => tsv('pin-overrides.tsv').some((o) => o.index === r.index) ? 'override' : r.raw.commit === r.raw.candidate ? 'candidate' : 'other commit in the window'),
  reconciliation: { published: publishedTotal, inRepeatedRows: publishedTotal - distinctTotal, distinct: distinctTotal, inReposNotUsable: sum(notUsable, (r) => r.published), reproduced: findings.length },
  notUsable: notUsable.map(({ index, repo, state, published }) => ({ index, repo, state, published })),
  prevalence: {
    published: '430 / 500 (86.0%)',
    distinct: pct(repos.filter((r) => r.published).length, repos.length),
    usable: pct(usable.filter((r) => r.published).length, usable.length),
    usableByFramework: Object.fromEntries(['react', 'vue', 'angular'].map((f) => { const u = usable.filter((r) => r.framework === f); return [f, pct(u.filter((r) => r.published).length, u.length)]; })),
  },
  study03: {
    files: sum(usable, (r) => r.raw.old.files), findings: findings.length,
    byFramework: count(findings, (f) => f.framework), byType: count(findings, (f) => f.type), bySetup: count(findings, (f) => f.setup.replace(/ ×\d+$/, '')),
    nonProductPaths: findings.filter((f) => NON_PRODUCT.test(f.file)).length,
    reactOutsideUseEffect: findings.filter((f) => f.framework === 'react' && f.type !== 'missing_effect_cleanup').length,
  },
  skippedSilently: { oversize: sum(skipped, (s) => s.oversize), parseFailed, vueFilesInVueRepos: vue(vueRepos), findingsLostInVueFiles: { total: lost.length, byType: count(lost, (f) => f.type) } },
  coreEngineRound0: {
    files: sum(usable, (r) => r.raw.new.files), findings: fresh.length, repositories: new Set(fresh.map((f) => f.repo)).size,
    byRule: count(fresh, (f) => f.rule), byFramework: count(fresh, (f) => f.framework),
    nonProductPaths: fresh.filter((f) => NON_PRODUCT.test(f.file)).length,
    timers: count(fresh.filter((f) => f.rule === 'memory/missing-timer-cleanup'), (f) => f.title.split('(')[0]),
  },
};
fs.writeFileSync(path.join(ROOT, 'results', 'summary-step1.json'), JSON.stringify(summary, null, 2) + '\n');
console.log(JSON.stringify(summary, null, 1));
