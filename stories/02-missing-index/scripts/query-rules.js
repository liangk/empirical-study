#!/usr/bin/env node
/**
 * Stage 4: the index findings of core-engine, for each checkout in a list.
 *
 *   CORE_ENGINE=<dist/index.js> node scripts/query-rules.js <folder of checkouts> <file with their names> <out.json>
 *
 * Tuning: the 51 applications of the loops story. Held out: the 52 of the caching story (`in` in its
 * data/new-apps.tsv). The sort rule is experimental, so the category is named. Prints the findings per rule.
 */
const fs = require('fs');
const path = require('path');
const { RuleRegistry, analyzeDirectory, getAllRules } = require(path.resolve(process.env.CORE_ENGINE));
const [root, list, out] = process.argv.slice(2);
const registry = new RuleRegistry();
registry.registerAll(getAllRules());
const findings = [];
for (const name of fs.readFileSync(list, 'utf8').trim().split('\n')) {
  const { issues, metrics } = analyzeDirectory({ targetPath: path.join(root, name), categories: ['index'] }, registry);
  if (!metrics || !metrics['index.models']) continue;
  const byRule = {};
  for (const i of issues) {
    byRule[i.rule] = (byRule[i.rule] || 0) + 1;
    findings.push({ repo: name.replace('__', '/'), rule: i.rule, file: i.file, line: i.line, title: i.title });
  }
  console.log(name, byRule, `${metrics['index.querySitesExamined']} queries`);
}
fs.writeFileSync(out, `${JSON.stringify(findings, null, 1)}\n`);
