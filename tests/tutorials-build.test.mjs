import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile, copyFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const commit = 'abcdef0123456789abcdef0123456789abcdef01';
const page = {
  slug: 'first-calls-after-start',
  title: 'The first five calls to make after Cortrix starts',
  description: 'A short walk through the first calls to make against a fresh Cortrix instance, with the recorded output.',
  type: 'tutorial',
  verifiedVersion: 'v1.0.0-rc.2',
  verifiedCommit: commit,
  verifiedAt: '2026-12-28',
  publishedAt: '2026-12-29',
  related: ['/blog/', '/community/'],
  evidence: 'first-calls-after-start.evidence.json',
};
const evidence = '{"schema":"example","steps":[]}\n';
const sitemapSource = '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>https://cortrix.ai/</loc></url></urlset>';

async function fixture(run, { pages = [], body = '<p>Intro.</p><h2>Step one</h2><pre><code>curl http://127.0.0.1:8420/</code></pre>' } = {}) {
  const dir = await mkdtemp(path.join(tmpdir(), 'cortrix-tutorials-test-'));
  try {
    for (const part of ['scripts', 'components', 'content/tutorials']) await mkdir(path.join(dir, part), { recursive: true });
    await copyFile(path.join(root, 'scripts/build-tutorials.mjs'), path.join(dir, 'scripts/build-tutorials.mjs'));
    await copyFile(path.join(root, 'components/site-header.html'), path.join(dir, 'components/site-header.html'));
    await writeFile(path.join(dir, 'content/tutorials/pages.json'), JSON.stringify(pages));
    for (const item of pages) {
      await writeFile(path.join(dir, 'content/tutorials', `${item.slug}.html`), body);
      if (item.evidence) await writeFile(path.join(dir, 'content/tutorials', item.evidence), evidence);
    }
    await writeFile(path.join(dir, 'sitemap.xml'), sitemapSource);
    await writeFile(path.join(dir, 'llms.txt'), '# Cortrix\n');
    const build = (...args) => execFileSync(process.execPath, [path.join(dir, 'scripts/build-tutorials.mjs'), ...args], { encoding: 'utf8', stdio: 'pipe' });
    const setPages = value => writeFile(path.join(dir, 'content/tutorials/pages.json'), JSON.stringify(value));
    await run({ dir, build, setPages });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

test('zero pages generate nothing and leave empty generated sections', async () => {
  await fixture(async ({ dir, build }) => {
    build();
    await assert.rejects(readFile(path.join(dir, 'tutorials/index.html')), { code: 'ENOENT' });
    const sitemap = await readFile(path.join(dir, 'sitemap.xml'), 'utf8');
    const llms = await readFile(path.join(dir, 'llms.txt'), 'utf8');
    assert.match(sitemap, /<!-- generated:tutorials:start -->\s*<!-- generated:tutorials:end -->/);
    assert.doesNotMatch(sitemap, /tutorials\//);
    assert.match(llms, /<!-- generated:tutorials:start -->\n<!-- generated:tutorials:end -->/);
    assert.match(build('--check'), /current for 0 page/);
  });
});

test('one page produces the page, evidence copy, index, sitemap, and llms entries', async () => {
  await fixture(async ({ dir, build }) => {
    build();
    const html = await readFile(path.join(dir, 'tutorials', page.slug, 'index.html'), 'utf8');
    const url = `https://cortrix.ai/tutorials/${page.slug}/`;
    assert.match(html, /<title>The first five calls to make after Cortrix starts \| Cortrix Tutorials<\/title>/);
    assert.match(html, new RegExp(`<link rel="canonical" href="${url}">`));
    assert.match(html, /<!-- include:site-header:start -->/);
    assert.match(html, /Tutorial · Verified against Cortrix v1\.0\.0-rc\.2 \(commit abcdef0\) on 2026-12-28/);
    assert.ok(html.includes('This page was compiled by an agent from a recorded run. Last verified against Cortrix v1.0.0-rc.2 (commit abcdef0) on 2026-12-28.'));
    assert.match(html, /<a href="\/tutorials\/first-calls-after-start\/evidence\.json">See the recorded run/);
    assert.match(html, /<a href="\/blog\/">Blog<\/a>/);
    const ld = JSON.parse(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(html)[1]);
    assert.equal(ld['@type'], 'TechArticle');
    assert.equal(ld.headline, page.title);
    assert.equal(ld.datePublished, '2026-12-29');
    assert.equal(ld.dateModified, '2026-12-28');
    assert.deepEqual(ld.author, { '@type': 'Organization', name: 'Cortrix', url: 'https://cortrix.ai' });
    assert.equal(ld.isBasedOn, `${url}evidence.json`);
    assert.equal(await readFile(path.join(dir, 'tutorials', page.slug, 'evidence.json'), 'utf8'), evidence);

    const index = await readFile(path.join(dir, 'tutorials/index.html'), 'utf8');
    assert.ok(index.includes('Each tutorial here was compiled by an agent from a recorded run of Cortrix.'));
    assert.match(index, new RegExp(`href="/tutorials/${page.slug}/"`));
    const sitemap = await readFile(path.join(dir, 'sitemap.xml'), 'utf8');
    assert.ok(sitemap.includes('<loc>https://cortrix.ai/tutorials/</loc>'));
    assert.ok(sitemap.includes(`<loc>${url}</loc>`));
    const llms = await readFile(path.join(dir, 'llms.txt'), 'utf8');
    assert.ok(llms.includes(`${url}`));
    assert.ok(llms.includes('https://cortrix.ai/tutorials/'));
    assert.match(build('--check'), /current for 1 page/);
  }, { pages: [page] });
});

test('a page without evidence has no recorded run link', async () => {
  const bare = { ...page, evidence: undefined, updatedAt: '2027-01-02' };
  await fixture(async ({ dir, build }) => {
    build();
    const html = await readFile(path.join(dir, 'tutorials', page.slug, 'index.html'), 'utf8');
    assert.doesNotMatch(html, /See the recorded run/);
    assert.doesNotMatch(html, /isBasedOn/);
    assert.match(html, /"dateModified": "2027-01-02"/);
  }, { pages: [bare] });
});

test('invalid entries fail with clear messages', async () => {
  await fixture(async ({ dir, build, setPages }) => {
    const attempt = async (entry, pattern) => {
      await setPages([entry]);
      assert.throws(() => build(), pattern);
    };
    await attempt({ ...page, type: 'blog' }, /\.type must be one of/);
    await attempt({ ...page, verifiedCommit: 'abcdef0' }, /full 40-character/);
    await attempt({ ...page, related: ['/a/', '/b/', '/c/', '/d/'] }, /at most 3/);
    await attempt({ ...page, related: ['https://example.com/'] }, /site-internal/);
    await attempt({ ...page, publishedAt: 'yesterday' }, /ISO date/);
    await attempt({ ...page, extra: 1 }, /not a supported field/);
    await attempt({ ...page, evidence: '../secrets.json' }, /relative path/);
    await attempt({ ...page, slug: 'no-body-file', evidence: undefined }, /missing body file/);
  }, { pages: [page] });
});

test('related pages use the numbered list layout with readable titles', async () => {
  const other = { ...page, slug: 'other-page', title: 'Another recorded run', related: [] };
  const main = { ...page, related: ['/docs/get-started/quickstart/', '/blog/sample-post/', '/tutorials/other-page/'] };
  await fixture(async ({ dir, build }) => {
    await mkdir(path.join(dir, 'content/blog'), { recursive: true });
    await writeFile(path.join(dir, 'content/blog/posts.json'), JSON.stringify([{ slug: 'sample-post', title: 'A sample post & more' }]));
    build();
    const html = await readFile(path.join(dir, 'tutorials', page.slug, 'index.html'), 'utf8');
    assert.ok(html.includes('<ol><li><span>01</span><a href="/docs/get-started/quickstart/">Quickstart</a><small>Docs</small></li>'));
    assert.ok(html.includes('<li><span>02</span><a href="/blog/sample-post/">A sample post &amp; more</a><small>Blog</small></li>'));
    assert.ok(html.includes('<li><span>03</span><a href="/tutorials/other-page/">Another recorded run</a>'));
  }, { pages: [main, other] });
});

test('--check detects a stale output and does not modify it', async () => {
  await fixture(async ({ dir, build }) => {
    build();
    const target = path.join(dir, 'tutorials', page.slug, 'index.html');
    const before = await readFile(target, 'utf8');
    await writeFile(path.join(dir, 'content/tutorials', `${page.slug}.html`), '<p>Revised.</p>');
    assert.throws(() => build('--check'), /stale/);
    assert.equal(await readFile(target, 'utf8'), before);
  }, { pages: [page] });
});

test('unlisted directories are never removed silently', async () => {
  await fixture(async ({ dir, build, setPages }) => {
    build();
    await setPages([]);
    assert.throws(() => build(), /explicit removal or redirect decision/);
    assert.ok((await readFile(path.join(dir, 'tutorials', page.slug, 'index.html'), 'utf8')).length > 0);
  }, { pages: [page] });
});

test('CJK text is accepted only inside pre blocks', async () => {
  const output = '<pre><code>{"title": "\u52b3\u52a8\u5408\u540c"}</code></pre>';
  await fixture(async ({ build }) => {
    assert.match(build(), /Built 1 Tutorials page/);
  }, { pages: [page], body: `<p>Intro.</p>${output}` });
  await fixture(async ({ build }) => {
    assert.throws(() => build(), /CJK text outside a <pre> block/);
  }, { pages: [page], body: '<p>Intro \u5408\u540c.</p>' });
  await fixture(async ({ build }) => {
    assert.throws(() => build(), /title must be English/);
  }, { pages: [{ ...page, title: 'Contract search \u5408\u540c' }] });
});

test('a page with two or more sections gets the contents list and heading ids', async () => {
  const body = '<p>Intro.</p><h2>Step one</h2><p>A.</p><h2>Step <code>two</code></h2><p>B.</p><h2 id="custom">Step three</h2>';
  await fixture(async ({ dir, build }) => {
    build();
    const html = await readFile(path.join(dir, 'tutorials', page.slug, 'index.html'), 'utf8');
    assert.match(html, /<div class="article-layout">\s*<aside class="article-toc" aria-label="On this page">/);
    assert.ok(html.includes('<li><a href="#step-one">Step one</a></li><li><a href="#step-two">Step two</a></li><li><a href="#custom">Step three</a></li>'));
    assert.ok(html.includes('<h2 id="step-one">Step one</h2>'));
    assert.ok(html.includes('<h2 id="step-two">Step <code>two</code></h2>'));
    assert.ok(html.includes('<h2 id="custom">Step three</h2>'));
    assert.doesNotMatch(html, /article-layout-single/);
  }, { pages: [page], body });
});

test('a page with fewer than two sections uses the single-column layout', async () => {
  await fixture(async ({ dir, build }) => {
    build();
    const html = await readFile(path.join(dir, 'tutorials', page.slug, 'index.html'), 'utf8');
    assert.match(html, /<div class="article-layout article-layout-single">\s*<article class="article-body">/);
    assert.doesNotMatch(html, /class="article-toc"/);
  }, { pages: [page] });
});
