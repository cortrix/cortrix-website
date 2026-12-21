// Sets the visible "Last updated" date (and the Article dateModified) on the pages
// that carry a data-last-updated marker. Usage: node scripts/set-last-updated.mjs 2026-11-10
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const date = process.argv[2];
if (!/^\d{4}-\d{2}-\d{2}$/.test(date ?? '') || Number.isNaN(Date.parse(date))) {
  console.error('Usage: node scripts/set-last-updated.mjs YYYY-MM-DD');
  process.exit(1);
}
const pages = [
  'semantic-storage/index.html',
  'compare/index.html',
  'benchmark/index.html',
  'compare/semantic-storage-vs-vector-database/index.html',
  'compare/agent-memory-vs-semantic-storage/index.html',
];
for (const page of pages) {
  const file = path.join(root, page);
  const before = await readFile(file, 'utf8');
  const after = before
    .replace(/<time datetime="[^"]*" data-last-updated>[^<]*<\/time>/g, `<time datetime="${date}" data-last-updated>${date}</time>`)
    .replace(/("dateModified": ")[^"]*(")/g, `$1${date}$2`);
  if (after !== before) await writeFile(file, after);
  console.log(`${page}: ${date}`);
}
