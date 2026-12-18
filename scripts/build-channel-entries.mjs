import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(scriptDirectory, '..');
const manifestPath = path.join(projectRoot, 'content', 'channel-entries.json');
const outputDirectory = path.join(projectRoot, 'r');
const indexPath = path.join(projectRoot, 'index.html');
const checkOnly = process.argv.includes('--check');
const siteUrl = 'https://cortrix.ai/';
const beaconPattern = /<!-- Cloudflare Web Analytics -->[\s\S]*?<!-- End Cloudflare Web Analytics -->/;

function escapeHtml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function validate(entries) {
  if (!Array.isArray(entries) || entries.length === 0) {
    throw new Error('channel-entries.json must be a non-empty array');
  }
  const seen = new Set();
  for (const entry of entries) {
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*(?:\/[a-z0-9]+(?:-[a-z0-9]+)*)*$/.test(entry.path ?? '')) {
      throw new Error(`Invalid entry path: ${entry.path}`);
    }
    if (typeof entry.target !== 'string' || !entry.target.startsWith(siteUrl)) {
      throw new Error(`Target for ${entry.path} must start with ${siteUrl}`);
    }
    if (seen.has(entry.path)) {
      throw new Error(`Duplicate entry path: ${entry.path}`);
    }
    seen.add(entry.path);
  }
}

function renderPage(entry, beacon) {
  const target = escapeHtml(entry.target);
  const targetJson = JSON.stringify(entry.target).replaceAll('<', '\\u003c');
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Redirecting to cortrix.ai</title>
  <meta name="robots" content="noindex">
  <link rel="canonical" href="${target}">
  <link rel="stylesheet" href="/styles.css">
  <noscript><meta http-equiv="refresh" content="0; url=${target}"></noscript>
  <style>.entry{min-height:100vh;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;text-align:center;padding:24px}</style>
</head>
<body>
  <main class="entry">
    <p>Taking you to cortrix.ai&hellip;</p>
    <p><a href="${target}">Continue to ${target}</a></p>
  </main>
  ${beacon}
  <script>
    (function () {
      var target = ${targetJson};
      var done = false;
      function go() {
        if (done) { return; }
        done = true;
        location.replace(target);
      }
      function later() { setTimeout(go, 800); }
      var beacon = document.querySelector('script[src*="cloudflareinsights.com/beacon"]');
      if (beacon) {
        beacon.addEventListener('load', later);
        beacon.addEventListener('error', go);
      } else {
        later();
      }
      setTimeout(go, 2500);
    })();
  </script>
</body>
</html>
`;
}

async function findEntryFiles(directory) {
  let entries;
  try {
    entries = await readdir(directory, { withFileTypes: true });
  } catch {
    return [];
  }
  const files = [];
  for (const entry of entries) {
    const entryPath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      files.push(...await findEntryFiles(entryPath));
    } else {
      files.push(entryPath);
    }
  }
  return files;
}

const entries = JSON.parse(await readFile(manifestPath, 'utf8'));
validate(entries);
const home = await readFile(indexPath, 'utf8');
const beaconMatch = home.match(beaconPattern);
if (!beaconMatch) {
  throw new Error('Cloudflare Web Analytics block not found in index.html');
}

const expected = new Map();
for (const entry of entries) {
  expected.set(path.join(outputDirectory, ...entry.path.split('/'), 'index.html'), renderPage(entry, beaconMatch[0]));
}

const problems = [];
for (const [file, content] of expected) {
  let current = null;
  try {
    current = await readFile(file, 'utf8');
  } catch {
    // Missing file.
  }
  if (current !== content) {
    problems.push(path.relative(projectRoot, file));
    if (!checkOnly) {
      await mkdir(path.dirname(file), { recursive: true });
      await writeFile(file, content);
    }
  }
}
for (const file of await findEntryFiles(outputDirectory)) {
  if (!expected.has(file)) {
    problems.push(`${path.relative(projectRoot, file)} (not in manifest)`);
    if (!checkOnly) {
      console.error(`Warning: ${path.relative(projectRoot, file)} is not in the manifest; remove it by hand.`);
    }
  }
}

if (checkOnly && problems.length) {
  console.error(`Channel entry pages are stale or unlisted:\n${problems.join('\n')}`);
  process.exit(1);
}
console.log(checkOnly ? `Channel entry pages are current (${entries.length}).` : `Wrote ${entries.length} channel entry pages (${problems.length} changed).`);
