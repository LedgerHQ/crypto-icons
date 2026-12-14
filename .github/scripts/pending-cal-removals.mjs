// Builds the body of the "pending prod CAL removals" tracking issue from the
// TO_BE_REMOVED_WITH_PROD_CAL object of scripts/verify-icons.js.
//
// Usage: node .github/scripts/pending-cal-removals.mjs <output-file>
// Writes the markdown report to <output-file> and, when running in GitHub
// Actions, the number of pending IDs to $GITHUB_OUTPUT as `count`.

import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { TO_BE_REMOVED_WITH_PROD_CAL } = require('../../scripts/verify-icons.js');

const PROD_CAL_URL = 'https://crypto-assets-service.api.ledger.com/v1';
const index = JSON.parse(readFileSync(new URL('../../assets/index.json', import.meta.url), 'utf-8'));

// Same currency/token split as scripts/verify-icons.js, but against the prod
// CAL (default ref) instead of `branch:next`.
async function stillInProd(id) {
  const endpoint = id.includes('/') ? 'tokens' : 'currencies';
  const url = `${PROD_CAL_URL}/${endpoint}?id=${encodeURIComponent(id)}&limit=1&output=id`;
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const json = await res.json();
    return Array.isArray(json) ? json.length > 0 : Object.keys(json).length > 0;
  } catch {
    return null;
  }
}

const statusLabel = (inProd) => (inProd === null ? '❓ unknown' : inProd ? '⏳ still in prod' : '✅ removed from prod');

// DD-MM-YYYY keys, sorted chronologically.
const toSortable = (date) => date.split('-').reverse().join('-');
const dates = Object.keys(TO_BE_REMOVED_WITH_PROD_CAL).sort((a, b) => toSortable(a).localeCompare(toSortable(b)));

const sections = [];
let count = 0;
let readyForCleanup = 0;

for (const date of dates) {
  const ids = Object.keys(TO_BE_REMOVED_WITH_PROD_CAL[date]);
  const statuses = await Promise.all(ids.map(stillInProd));
  count += ids.length;
  readyForCleanup += statuses.filter((s) => s === false).length;

  const rows = ids.map((id, i) => `| \`${id}\` | ${index[id]?.icon ?? 'N/A'} | ${statusLabel(statuses[i])} |`);
  sections.push(
    [
      `### Prod CAL release: ${date} (${ids.length})`,
      ``,
      `| Ledger ID | Icon | Prod CAL |`,
      `| --------- | ---- | -------- |`,
      ...rows,
    ].join('\n')
  );
}

const today = new Date().toISOString().split('T')[0];
const body = [
  `## Pending prod CAL removals`,
  ``,
  `> Generated automatically from \`TO_BE_REMOVED_WITH_PROD_CAL\` in [\`scripts/verify-icons.js\`](https://github.com/LedgerHQ/crypto-icons/blob/main/scripts/verify-icons.js). Last updated: **${today}**.`,
  ``,
  `These ledger IDs have been removed from the CAL \`next\` branch (validated by \`scripts/verify-icons.js\`) but are **still served by the prod CAL**, so they can't be removed from \`assets/_record.json\` / \`assets/index.json\` yet without regressing prod consumers. Their API validation is skipped in CI until the prod CAL release.`,
  ``,
  `**${count}** pending ID(s), **${readyForCleanup}** already removed from prod.`,
  ``,
  ...sections.flatMap((section) => [section, ``]),
  `### Cleanup, after the prod CAL release`,
  ``,
  `- Remove the IDs from \`assets/_record.json\` and regenerate \`assets/index.json\` (\`pnpm generate:index\`)`,
  `- Remove them from \`TO_BE_REMOVED_WITH_PROD_CAL\` in \`scripts/verify-icons.js\` (and the date entry once empty)`,
  ``,
  `This issue is closed automatically once the object is empty.`,
].join('\n');

const outputFile = process.argv[2];
if (!outputFile) throw new Error('Usage: pending-cal-removals.mjs <output-file>');
writeFileSync(outputFile, body);

if (process.env.GITHUB_OUTPUT) {
  appendFileSync(process.env.GITHUB_OUTPUT, `count=${count}\n`);
}
