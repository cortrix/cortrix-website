import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile, copyFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const release = {
  kind: 'release',
  slug: 'cortrix-rc2-release',
  title: 'Cortrix RC2: better retrieval, Apache 2.0, and practical fixes',
  description: 'Cortrix RC2 improves retrieval, moves project code to Apache 2.0, and tightens ingestion, reranking, and agent integration.',
  topic: 'Product updates',
  bodyFile: 'rc2-release.html',
  readMinutes: 8,
  featured: true,
  releaseTag: 'v1.0.0-rc.2',
  releaseDate: '2026-09-05T10:29:50Z',
  publishedAt: '2026-09-07T04:30:15Z',
  releaseUrl: 'https://github.com/cortrix/cortrix/releases/tag/v1.0.0-rc.2',
  evidenceUrl: 'https://github.com/cortrix/cortrix-benchmarks/releases/tag/cortrix-v1.0.0-rc.2-evidence-v1',
  image: '/assets/blog/rc2/rc2-retrieval.png',
  imageAlt: 'Cross-encoder retrieval scores in two benchmark rounds',
};

const reviewCandidate = {
  kind: 'article',
  visibility: 'review',
  slug: 'review-candidate',
  title: 'Review candidate',
  description: 'A local editorial candidate that must not enter indexable Blog outputs before publication.',
  topic: 'Inside Cortrix',
  bodyFile: 'review-candidate.html',
  readMinutes: 3,
  image: '/assets/blog/research-map.svg',
  imageAlt: 'Abstract review candidate illustration',
  sourceLabel: 'Public scenario',
  sourceUrl: 'https://github.com/cortrix/cortrix-demos',
};

async function fixture(run, { paperCount = 1 } = {}) {
  const dir = await mkdtemp(path.join(tmpdir(), 'cortrix-blog-test-'));
  try {
    for (const part of ['scripts', 'components', 'content/blog']) await mkdir(path.join(dir, part), { recursive: true });
    await copyFile(path.join(root, 'scripts/build-blog.mjs'), path.join(dir, 'scripts/build-blog.mjs'));
    await copyFile(path.join(root, 'components/site-header.html'), path.join(dir, 'components/site-header.html'));
    const posts = JSON.parse(await readFile(path.join(root, 'content/blog/posts.json'), 'utf8'))
      .filter(post => (post.kind ?? 'paper') === 'paper')
      .slice(0, paperCount);
    await writeFile(path.join(dir, 'content/blog/posts.json'), JSON.stringify(posts));
    await writeFile(path.join(dir, 'content/blog/topics.json'), '[]');
    for (const [index, post] of posts.entries()) {
      const heading = index === 0 ? '<h2 id="stable-mechanism">Mechanism</h2>' : '<h2>Mechanism</h2>';
      await writeFile(path.join(dir, 'content/blog', post.bodyFile), `<p>Test article.</p>${heading}<p>Explanation.</p>`);
    }
    await writeFile(path.join(dir, 'sitemap.xml'), '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>https://cortrix.ai/</loc></url></urlset>');
    await writeFile(path.join(dir, 'llms.txt'), '# Cortrix\n');
    const build = (...args) => execFileSync(process.execPath, [path.join(dir, 'scripts/build-blog.mjs'), ...args], { encoding: 'utf8', stdio: 'pipe' });
    await run({ dir, posts, build });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

async function addRelease(dir, posts) {
  const withRelease = [...posts, release];
  await writeFile(path.join(dir, 'content/blog/posts.json'), JSON.stringify(withRelease));
  await writeFile(path.join(dir, 'content/blog', release.bodyFile), '<p>Release introduction.</p><h2>What changed</h2><p>Release details.</p>');
  return withRelease;
}

async function addReviewCandidate(dir, posts) {
  const withCandidate = [...posts, reviewCandidate];
  await writeFile(path.join(dir, 'content/blog/posts.json'), JSON.stringify(withCandidate));
  await writeFile(path.join(dir, 'content/blog', reviewCandidate.bodyFile), '<p>Review introduction.</p><h2>Review scope</h2><p>Local-only candidate.</p>');
  return withCandidate;
}

test('build is deterministic and check detects a changed source', async () => {
  await fixture(async ({ dir, posts, build }) => {
    build();
    const target = path.join(dir, 'blog', posts[0].slug, 'index.html');
    const before = await readFile(target, 'utf8');
    assert.match(before, /<h2 id="stable-mechanism">Mechanism<\/h2>/);
    assert.match(before, /href="#stable-mechanism"/);
    build();
    assert.equal(await readFile(target, 'utf8'), before);
    assert.match(build('--check'), /current/);
    await writeFile(path.join(dir, 'content/blog', posts[0].bodyFile), '<p>Revised article.</p><h2>Mechanism</h2>');
    assert.throws(() => build('--check'), /stale/);
    assert.equal(await readFile(target, 'utf8'), before);
  });
});

test('unlisted directories are preserved without partial output changes', async () => {
  await fixture(async ({ dir, build }) => {
    build();
    const index = await readFile(path.join(dir, 'blog/index.html'), 'utf8');
    await mkdir(path.join(dir, 'blog/manual'));
    await writeFile(path.join(dir, 'blog/manual/index.html'), 'Hand authored');
    assert.throws(() => build(), /explicit removal or redirect decision/);
    assert.equal(await readFile(path.join(dir, 'blog/manual/index.html'), 'utf8'), 'Hand authored');
    assert.equal(await readFile(path.join(dir, 'blog/index.html'), 'utf8'), index);
  });
});

test('a metadata slug cannot claim an existing hand authored page', async () => {
  await fixture(async ({ dir, posts, build }) => {
    const folder = path.join(dir, 'blog', posts[0].slug);
    await mkdir(folder, { recursive: true });
    await writeFile(path.join(folder, 'index.html'), 'Hand authored');
    assert.throws(() => build(), /Refusing to overwrite/);
    assert.equal(await readFile(path.join(folder, 'index.html'), 'utf8'), 'Hand authored');
    await assert.rejects(readFile(path.join(dir, 'blog/index.html')), { code: 'ENOENT' });
  });
});

test('release metadata stays separate from the five-note paper series', async () => {
  await fixture(async ({ dir, posts, build }) => {
    const paper = posts[2];
    await addRelease(dir, posts);
    build();

    const index = await readFile(path.join(dir, 'blog/index.html'), 'utf8');
    const releaseArticle = await readFile(path.join(dir, 'blog', release.slug, 'index.html'), 'utf8');
    const paperArticle = await readFile(path.join(dir, 'blog', paper.slug, 'index.html'), 'utf8');
    const rss = await readFile(path.join(dir, 'blog/rss.xml'), 'utf8');

    assert.ok(index.indexOf('id="latest-release"') < index.indexOf('Start here'));
    assert.ok(index.indexOf(`/blog/${release.slug}/`) < index.indexOf(`/blog/${paper.slug}/`));
    assert.ok(rss.indexOf(`/blog/${release.slug}/`) < rss.indexOf(`/blog/${paper.slug}/`));
    assert.match(releaseArticle, /Release update · Product updates/);
    assert.match(releaseArticle, /Released Sept 5, 2026/);
    assert.match(releaseArticle, /"@type": "SoftwareSourceCode"/);
    assert.match(releaseArticle, /Related reading/);
    assert.doesNotMatch(releaseArticle, /Source paper|Research Note 0|Paper published|papers being implemented/);
    assert.match(paperArticle, /"@type": "ScholarlyArticle"/);
    assert.doesNotMatch(paperArticle, /cortrix-rc2-release|Next note[^]*Cortrix RC2/);
    const series = paperArticle.split('<section class="article-series"', 2)[1].split('</section>', 1)[0];
    assert.equal((series.match(/<li/g) ?? []).length, 5);
  }, { paperCount: 5 });
});

test('published posts require publication dates', async () => {
  await fixture(async ({ dir, posts, build }) => {
    delete posts[0].publishedAt;
    await writeFile(path.join(dir, 'content/blog/posts.json'), JSON.stringify(posts));
    assert.throws(() => build(), /publishedAt is required/);
  });
});

test('release entries keep the release date separate from the Blog publication date', async () => {
  await fixture(async ({ dir, posts, build }) => {
    await addRelease(dir, posts);
    build();
    const article = await readFile(path.join(dir, 'blog', release.slug, 'index.html'), 'utf8');
    assert.match(article, /Released Sept 5, 2026/);
    assert.ok(article.includes('<time datetime="2026-09-07T04:30:15Z">Published September 7, 2026</time>'));
    assert.match(article, /"datePublished": "2026-09-07T04:30:15Z"/);
    assert.ok(!article.includes(`"datePublished": "${release.releaseDate}"`));
    const rss = await readFile(path.join(dir, 'blog/rss.xml'), 'utf8');
    assert.match(rss, /<pubDate>Mon, 07 Sep 2026 04:30:15 GMT<\/pubDate>/);
    assert.match(article, new RegExp(release.releaseUrl.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
    assert.match(article, new RegExp(release.evidenceUrl.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  });
});

test('RSS dates cover every item and the latest content event', async () => {
  await fixture(async ({ dir, posts, build }) => {
    posts[0].publishedAt = '2026-09-10T02:59:30Z';
    for (const updatedAt of [undefined, '2026-09-12T10:00:00Z']) {
      posts[0].updatedAt = updatedAt;
      const withRelease = await addRelease(dir, posts);
      build();
      const rss = await readFile(path.join(dir, 'blog/rss.xml'), 'utf8');
      const items = [...rss.matchAll(/<item>([\s\S]*?)<\/item>/g)];
      assert.equal(items.length, withRelease.length);
      for (const [, item] of items) {
        assert.equal((item.match(/<pubDate>/g) ?? []).length, 1);
      }
      const latest = Math.max(...withRelease.map(post => Date.parse(post.updatedAt ?? post.publishedAt)));
      assert.ok(rss.includes(`<lastBuildDate>${new Date(latest).toUTCString()}</lastBuildDate>`));
      const paper = await readFile(path.join(dir, 'blog', posts[0].slug, 'index.html'), 'utf8');
      assert.ok(paper.includes('<time datetime="2026-09-10T02:59:30Z">Published September 10, 2026</time>'));
      if (updatedAt) assert.ok(paper.includes(`<time datetime="${updatedAt}">Updated September 12, 2026</time>`));
    }
  });
});

test('review candidates are generated locally but excluded from public Blog outputs', async () => {
  await fixture(async ({ dir, posts, build }) => {
    await addReviewCandidate(dir, posts);
    build();
    const index = await readFile(path.join(dir, 'blog/index.html'), 'utf8');
    const rss = await readFile(path.join(dir, 'blog/rss.xml'), 'utf8');
    const sitemap = await readFile(path.join(dir, 'sitemap.xml'), 'utf8');
    const article = await readFile(path.join(dir, 'blog', reviewCandidate.slug, 'index.html'), 'utf8');
    assert.doesNotMatch(index, new RegExp(`/blog/${reviewCandidate.slug}/`));
    assert.doesNotMatch(rss, new RegExp(`/blog/${reviewCandidate.slug}/`));
    assert.doesNotMatch(sitemap, new RegExp(`/blog/${reviewCandidate.slug}/`));
    assert.match(article, /noindex, nofollow, noarchive/);
  });
});

test('published articles can describe a non-scenario source accurately', async () => {
  await fixture(async ({ dir, posts, build }) => {
    const article = {
      ...reviewCandidate,
      visibility: 'published',
      publishedAt: '2026-09-21T13:31:51Z',
      slug: 'published-article',
      title: 'Published article',
      bodyFile: 'published-article.html',
      sourceKind: 'Primary source',
      sourceDescription: 'A launch post provides the primary public source.',
    };
    await writeFile(path.join(dir, 'content/blog/posts.json'), JSON.stringify([...posts, article]));
    await writeFile(path.join(dir, 'content/blog', article.bodyFile), '<p>Published introduction.</p><h2>Evidence</h2><p>Public source details.</p>');
    build();

    const page = await readFile(path.join(dir, 'blog', article.slug, 'index.html'), 'utf8');
    const llms = await readFile(path.join(dir, 'llms.txt'), 'utf8');
    assert.match(page, /Primary source/);
    assert.match(page, /A launch post provides the primary public source\./);
    assert.doesNotMatch(page, /synthetic documents|Inside Cortrix · Inside Cortrix/);
    assert.match(llms, /primary source: Public scenario/);
  });
});

test('llms.txt version line is set to the build date and ignored by check', async () => {
  await fixture(async ({ dir, build }) => {
    const llmsPath = path.join(dir, 'llms.txt');
    await writeFile(llmsPath, '# Cortrix\nDocument version: 2020-01-01\nOther: kept\n');
    build();
    const today = new Date().toISOString().slice(0, 10);
    const built = await readFile(llmsPath, 'utf8');
    assert.match(built, new RegExp(`^Document version: ${today}$`, 'm'));
    assert.match(built, /^Other: kept$/m);
    assert.match(build('--check'), /current/);
    await writeFile(llmsPath, built.replace(`Document version: ${today}`, 'Document version: 2020-01-01'));
    assert.match(build('--check'), /current/);
    assert.match(await readFile(llmsPath, 'utf8'), /Document version: 2020-01-01/);
  });
});

async function addTopic(dir, topic) {
  await writeFile(path.join(dir, 'content/blog/topics.json'), JSON.stringify([topic]));
  await writeFile(path.join(dir, 'content/blog', topic.bodyFile), '<h2>About this topic</h2><p>Topic details.</p>');
}

function topicFor(posts, articles) {
  return {
    slug: 'example-topic',
    topic: posts[0].topic,
    title: 'Example topic page',
    description: 'A topic page that groups related articles.',
    listHeading: 'Pick an article',
    bodyFile: 'example-topic.html',
    keptUpToDate: true,
    articles,
  };
}

test('topic pages list articles in the given order and are linked from the Blog', async () => {
  await fixture(async ({ dir, posts, build }) => {
    const own = posts.filter(post => post.topic === posts[0].topic).map(post => post.slug);
    const other = posts.find(post => post.topic !== posts[0].topic);
    const articles = [other.slug, ...own.reverse()];
    await addTopic(dir, topicFor(posts, articles));
    build();

    const read = file => readFile(path.join(dir, file), 'utf8');
    const page = await read('blog/topics/example-topic/index.html');
    const positions = articles.map(slug => page.indexOf(`<h3><a href="/blog/${slug}/">`));
    assert.ok(positions.every((position, index) => position > (positions[index - 1] ?? 0)));
    assert.match(page, /"@type": "CollectionPage"/);
    assert.match(page, /<link rel="canonical" href="https:\/\/cortrix.ai\/blog\/topics\/example-topic\/">/);
    assert.match(page, /Topic details\./);

    const breadcrumb = '<li><a href="/blog/topics/example-topic/">';
    assert.ok((await read(`blog/${posts[0].slug}/index.html`)).includes(breadcrumb));
    assert.ok(!(await read(`blog/${other.slug}/index.html`)).includes(breadcrumb));

    const index = await read('blog/index.html');
    assert.ok(index.indexOf('Kept up to date') < index.indexOf('id="library-title"'));
    for (const file of ['blog/index.html', 'sitemap.xml', 'llms.txt']) assert.match(await read(file), /\/blog\/topics\/example-topic\//);
    assert.doesNotMatch(await read('blog/rss.xml'), /\/blog\/topics\//);
    assert.match(build('--check'), /current/);
  }, { paperCount: 5 });
});

test('topic pages reject articles that are missing, unpublished, or left out', async () => {
  await fixture(async ({ dir, posts, build }) => {
    await addReviewCandidate(dir, posts);
    for (const [articles, expected] of [
      [[], /at least one article/],
      [[posts[0].slug, 'no-such-article'], /unpublished or unknown articles: no-such-article/],
      [[posts[0].slug, reviewCandidate.slug], /unpublished or unknown articles: review-candidate/],
      [[posts.find(post => post.topic !== posts[0].topic).slug], /articles is missing/],
    ]) {
      await addTopic(dir, topicFor(posts, articles));
      assert.throws(() => build(), expected);
    }
    await assert.rejects(readFile(path.join(dir, 'blog/index.html')), { code: 'ENOENT' });
  }, { paperCount: 5 });
});

test('a topic page that is no longer listed needs an explicit decision', async () => {
  await fixture(async ({ dir, posts, build }) => {
    await addTopic(dir, topicFor(posts, [posts[0].slug]));
    build();
    await writeFile(path.join(dir, 'content/blog/topics.json'), '[]');
    assert.throws(() => build(), /explicit removal or redirect decision: topics\/example-topic/);
  });
});
