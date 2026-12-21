import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile, copyFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const beacon = '<!-- Cloudflare Web Analytics --><script defer src="https://static.cloudflareinsights.com/beacon.min.js"></script><!-- End Cloudflare Web Analytics -->';

function page({ title = 'Home &amp; Co', image = 'https://cortrix.ai/assets/home.png', extra = '' } = {}) {
  return `<!DOCTYPE html><html><head>${beacon}
  <title>x</title>
  <meta name="description" content="Home description">
  <meta property="og:type" content="website">
  <meta property="og:title" content="${title}">
  <meta property="og:description" content="Home description">
  <meta property="og:url" content="https://cortrix.ai/">
  <meta property="og:site_name" content="Cortrix">
  <meta property="og:image" content="${image}">
  <meta property="og:image:alt" content="Alt text">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:site" content="@cortrix">
  <meta name="twitter:title" content="${title}">
  <meta name="twitter:image" content="${image}">
  ${extra}
</head><body></body></html>`;
}

async function fixture(entries, run) {
  const dir = await mkdtemp(path.join(tmpdir(), 'cortrix-entries-test-'));
  try {
    await mkdir(path.join(dir, 'scripts'), { recursive: true });
    await mkdir(path.join(dir, 'content'), { recursive: true });
    await mkdir(path.join(dir, 'blog/post'), { recursive: true });
    await copyFile(path.join(root, 'scripts/build-channel-entries.mjs'), path.join(dir, 'scripts/build-channel-entries.mjs'));
    await writeFile(path.join(dir, 'index.html'), page());
    await writeFile(path.join(dir, 'blog/post/index.html'), page({ title: 'Post &quot;quoted&quot; title', image: 'https://cortrix.ai/assets/post.png' }));
    await writeFile(path.join(dir, 'content/channel-entries.json'), JSON.stringify(entries));
    const build = (...args) => execFileSync(process.execPath, [path.join(dir, 'scripts/build-channel-entries.mjs'), ...args], { encoding: 'utf8', stdio: 'pipe' });
    await run({ dir, build });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

const read = (dir, entry) => readFile(path.join(dir, 'r', entry, 'index.html'), 'utf8');

test('homepage entry carries the homepage card with its own og:url', async () => {
  await fixture([{ path: 'x', target: 'https://cortrix.ai/' }], async ({ dir, build }) => {
    build();
    const html = await read(dir, 'x');
    assert.match(html, /<meta property="og:title" content="Home &amp; Co">/);
    assert.match(html, /<meta property="og:image" content="https:\/\/cortrix.ai\/assets\/home.png">/);
    assert.match(html, /<meta name="twitter:site" content="@cortrix">/);
    assert.match(html, /<meta name="description" content="Home description">/);
    assert.match(html, /<meta property="og:url" content="https:\/\/cortrix.ai\/r\/x\/">/);
    assert.equal(html.match(/og:url/g).length, 1);
    assert.match(html, /<meta name="robots" content="noindex">/);
    assert.match(html, /<link rel="canonical" href="https:\/\/cortrix.ai\/">/);
    assert.match(html, /beacon.min.js/);
    assert.match(build('--check'), /current/);
  });
});

test('article entry carries the article card, with or without a trailing slash', async () => {
  const entries = [
    { path: 'x/post', target: 'https://cortrix.ai/blog/post/' },
    { path: 'li/post', target: 'https://cortrix.ai/blog/post' },
  ];
  await fixture(entries, async ({ dir, build }) => {
    build();
    for (const entry of ['x/post', 'li/post']) {
      const html = await read(dir, entry);
      assert.match(html, /content="https:\/\/cortrix.ai\/assets\/post.png"/);
      assert.match(html, new RegExp(`og:url" content="https://cortrix.ai/r/${entry}/"`));
    }
    assert.match(await read(dir, 'x/post'), /<link rel="canonical" href="https:\/\/cortrix.ai\/blog\/post\/">/);
  });
});

test('existing entities are copied once and are not escaped again', async () => {
  await fixture([{ path: 'x/post', target: 'https://cortrix.ai/blog/post/' }], async ({ dir, build }) => {
    build();
    const html = await read(dir, 'x/post');
    assert.match(html, /og:title" content="Post &quot;quoted&quot; title"/);
    assert.doesNotMatch(html, /&amp;quot;|&amp;amp;/);
  });
});

test('single quoted attribute values with a double quote are made safe', async () => {
  await fixture([{ path: 'x', target: 'https://cortrix.ai/' }], async ({ dir, build }) => {
    await writeFile(path.join(dir, 'index.html'), page({ extra: `<meta property="og:image:width" content='say "hi"'>` }));
    build();
    assert.match(await read(dir, 'x'), /og:image:width" content="say &quot;hi&quot;"/);
  });
});

test('a missing target page fails generation', async () => {
  await fixture([{ path: 'x/gone', target: 'https://cortrix.ai/blog/gone/' }], async ({ build }) => {
    assert.throws(() => build(), /No page found for target/);
    assert.throws(() => build('--check'), /No page found for target/);
  });
});

test('a target without og:title or og:image fails generation', async () => {
  await fixture([{ path: 'x', target: 'https://cortrix.ai/' }], async ({ dir, build }) => {
    await writeFile(path.join(dir, 'index.html'), page().replace(/<meta property="og:image" [^>]*>/, ''));
    assert.throws(() => build(), /missing og:image/);
    await writeFile(path.join(dir, 'index.html'), page().replace(/<meta property="og:title" [^>]*>/, ''));
    assert.throws(() => build(), /missing og:title/);
  });
});

test('check detects an entry page that differs from its target card', async () => {
  await fixture([{ path: 'x/post', target: 'https://cortrix.ai/blog/post/' }], async ({ dir, build }) => {
    build();
    assert.match(build('--check'), /current/);
    await writeFile(path.join(dir, 'blog/post/index.html'), page({ title: 'Retitled', image: 'https://cortrix.ai/assets/new.png' }));
    assert.throws(() => build('--check'), /stale/);
    build();
    assert.match(build('--check'), /current/);
    assert.match(await read(dir, 'x/post'), /og:title" content="Retitled"/);
  });
});
