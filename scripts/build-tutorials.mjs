import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(scriptDirectory, '..');
const contentDirectory = path.join(projectRoot, 'content', 'tutorials');
const pagesPath = path.join(contentDirectory, 'pages.json');
const blogPostsPath = path.join(projectRoot, 'content', 'blog', 'posts.json');
const outputDirectory = path.join(projectRoot, 'tutorials');
const headerPath = path.join(projectRoot, 'components', 'site-header.html');
const sitemapPath = path.join(projectRoot, 'sitemap.xml');
const llmsPath = path.join(projectRoot, 'llms.txt');
const checkOnly = process.argv.includes('--check');
const siteUrl = 'https://cortrix.ai';
const startMarker = '<!-- generated:tutorials:start -->';
const endMarker = '<!-- generated:tutorials:end -->';
const pageMarker = '<!-- generated:tutorials-page -->';

const typeLabels = {
  tutorial: 'Tutorial',
  troubleshooting: 'Troubleshooting',
  integration: 'Integration',
  evaluation: 'Evaluation note',
  concept: 'Concept',
};

const introText = 'Each tutorial here was compiled by an agent from a recorded run of Cortrix. The commands and outputs on the page are copied from that run, and the footer names the exact Cortrix commit it was verified against. If something on a page no longer matches what you see, open an issue on the website repository.';
const indexTitle = 'Cortrix Tutorials | Recorded runs of Cortrix';
const indexDescription = 'Tutorials, troubleshooting notes, and integration guides for Cortrix, each compiled from a recorded run and pinned to the exact commit it was verified against.';

const allowedFields = new Set([
  'slug', 'title', 'description', 'type', 'verifiedVersion', 'verifiedCommit',
  'verifiedAt', 'publishedAt', 'updatedAt', 'related', 'evidence',
]);

function escapeHtml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function jsonForHtml(value) {
  return JSON.stringify(value, null, 2).replaceAll('<', '\\u003c');
}

function isIsoDate(value) {
  return typeof value === 'string'
    && /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2}))?$/.test(value)
    && !Number.isNaN(Date.parse(value));
}

const cjkPattern = /[\u3000-\u303f\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\uff00-\uffef]/;

function slugifyHeading(value) {
  return value
    .replace(/<[^>]*>/g, '')
    .replace(/&[a-zA-Z0-9#]+;/g, ' ')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'section';
}

function plainText(value) {
  return value
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

// Gives every h2 a stable id so the page can carry an "On this page" list,
// matching the Blog article layout.
function addHeadingIds(body, slug) {
  const headings = [];
  const usedIds = new Set();
  const html = body.replace(/<h2(?:\s+[^>]*)?>([\s\S]*?)<\/h2>/gi, (match, inner) => {
    const label = plainText(inner);
    if (!label) return match;
    const explicitId = match.match(/\bid=(?:"([^"]*)"|'([^']*)')/i);
    let id = explicitId ? (explicitId[1] ?? explicitId[2]) : slugifyHeading(inner);
    if (explicitId && (!/^[A-Za-z][\w:.-]*$/.test(id) || usedIds.has(id))) {
      throw new Error(`content/tutorials/${slug}.html: heading IDs must be unique and safe: ${id}`);
    }
    let suffix = 2;
    while (usedIds.has(id)) id = `${slugifyHeading(inner)}-${suffix++}`;
    usedIds.add(id);
    headings.push({ id, label });
    const attributes = match.match(/^<h2(\s+[^>]*)?>/i)?.[1] || '';
    const withoutId = attributes.replace(/\s+id=(?:"[^"]*"|'[^']*'|[^\s>]+)/i, '');
    return `<h2${withoutId} id="${id}">${inner}</h2>`;
  });
  return { html, headings };
}

function renderToc(headings) {
  return `<aside class="article-toc" aria-label="On this page"><div><details class="article-contents"><summary>On this page</summary><ol>${headings.map(heading => `<li><a href="#${heading.id}">${escapeHtml(heading.label)}</a></li>`).join('')}</ol></details></div></aside>`;
}

function validatePages(rawPages) {
  if (!Array.isArray(rawPages)) {
    throw new Error('pages.json must contain an array');
  }
  const slugs = new Set();
  const titles = new Set();
  return rawPages.map((raw, index) => {
    const where = `pages.json[${index}]`;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      throw new Error(`${where} must be an object`);
    }
    for (const key of Object.keys(raw)) {
      if (!allowedFields.has(key)) throw new Error(`${where}.${key} is not a supported field`);
    }
    for (const field of ['slug', 'title', 'description', 'type', 'verifiedVersion', 'verifiedCommit', 'verifiedAt', 'publishedAt']) {
      if (typeof raw[field] !== 'string' || raw[field].trim() === '') {
        throw new Error(`${where}.${field} must be a non-empty string`);
      }
    }
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(raw.slug)) {
      throw new Error(`${where}.slug must be a lowercase URL slug`);
    }
    for (const field of ['title', 'description']) {
      if (cjkPattern.test(raw[field])) throw new Error(`${where}.${field} must be English; CJK text is allowed only in code blocks`);
    }
    if (slugs.has(raw.slug)) throw new Error(`Duplicate slug: ${raw.slug}`);
    slugs.add(raw.slug);
    if (titles.has(raw.title)) throw new Error(`Duplicate title: ${raw.title}`);
    titles.add(raw.title);
    if (raw.description.length < 50 || raw.description.length > 200) {
      throw new Error(`${where}.description must be between 50 and 200 characters`);
    }
    if (!Object.hasOwn(typeLabels, raw.type)) {
      throw new Error(`${where}.type must be one of ${Object.keys(typeLabels).join(', ')}`);
    }
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(raw.verifiedVersion)) {
      throw new Error(`${where}.verifiedVersion must be a version tag such as v1.0.0-rc.2, or main`);
    }
    if (!/^[0-9a-f]{40}$/.test(raw.verifiedCommit)) {
      throw new Error(`${where}.verifiedCommit must be a full 40-character lowercase SHA`);
    }
    for (const field of ['verifiedAt', 'publishedAt', 'updatedAt']) {
      if (raw[field] !== undefined && !isIsoDate(raw[field])) {
        throw new Error(`${where}.${field} must be an ISO date or date-time`);
      }
    }
    if (raw.updatedAt !== undefined && Date.parse(raw.updatedAt) < Date.parse(raw.publishedAt)) {
      throw new Error(`${where}.updatedAt cannot precede publishedAt`);
    }
    const related = raw.related ?? [];
    if (!Array.isArray(related) || related.length > 3) {
      throw new Error(`${where}.related must be an array of at most 3 site paths`);
    }
    for (const item of related) {
      if (typeof item !== 'string' || !/^\/(?!\/)[^\s"'<>]*$/.test(item)) {
        throw new Error(`${where}.related entries must be site-internal paths that start with a single slash`);
      }
    }
    if (new Set(related).size !== related.length) {
      throw new Error(`${where}.related must not repeat a path`);
    }
    if (raw.evidence !== undefined) {
      if (typeof raw.evidence !== 'string' || raw.evidence.trim() === ''
          || path.isAbsolute(raw.evidence) || raw.evidence.split(/[\\/]/).includes('..')
          || !raw.evidence.endsWith('.json')) {
        throw new Error(`${where}.evidence must be a relative path to a .json file under content/tutorials/`);
      }
    }
    return { ...raw, related };
  });
}

async function loadSources(pages) {
  return Promise.all(pages.map(async (page, index) => {
    const bodyPath = path.join(contentDirectory, `${page.slug}.html`);
    let body;
    try {
      body = await readFile(bodyPath, 'utf8');
    } catch (error) {
      if (error.code === 'ENOENT') {
        throw new Error(`pages.json[${index}]: missing body file content/tutorials/${page.slug}.html`);
      }
      throw error;
    }
    if (body.trim() === '') throw new Error(`content/tutorials/${page.slug}.html is empty`);
    if (/<h1[\s>]/i.test(body)) {
      throw new Error(`content/tutorials/${page.slug}.html must not contain an h1; the page title is rendered by the generator`);
    }
    // Page prose is English. CJK text may appear only inside <pre> blocks, where it is recorded data
    // (commands and outputs copied from the run), never in headings, paragraphs, lists or tables.
    const prose = body.replace(/<pre\b[\s\S]*?<\/pre>/gi, ' ');
    if (cjkPattern.test(prose)) {
      throw new Error(`content/tutorials/${page.slug}.html has CJK text outside a <pre> block; only recorded commands and outputs may contain it`);
    }
    let evidence = null;
    if (page.evidence) {
      let text;
      try {
        text = await readFile(path.join(contentDirectory, page.evidence), 'utf8');
      } catch (error) {
        if (error.code === 'ENOENT') {
          throw new Error(`pages.json[${index}]: missing evidence file content/tutorials/${page.evidence}`);
        }
        throw error;
      }
      try {
        JSON.parse(text);
      } catch {
        throw new Error(`pages.json[${index}]: evidence file ${page.evidence} is not valid JSON`);
      }
      evidence = text;
    }
    return { ...page, body, evidenceText: evidence };
  }));
}

function renderHeader(header) {
  return `<!-- include:site-header:start -->\n${header.trim()}\n<!-- include:site-header:end -->`;
}

function renderFooter() {
  return `<footer class="blog-footer">
    <div class="container blog-footer-inner">
      <div><a class="blog-footer-brand" href="/">Cortrix</a><p>Tutorials compiled from recorded runs of Cortrix.</p></div>
      <div class="blog-footer-links"><a href="/semantic-storage/">Semantic Storage</a><a href="/blog/">Blog</a><a href="https://github.com/cortrix/cortrix">GitHub</a><a href="/community/">Community</a><a href="/privacy/">Privacy</a></div>
    </div>
  </footer>`;
}

function renderHead({ title, description, url, type, structuredData }) {
  const image = `${siteUrl}/assets/blog/social-card.png`;
  return `
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtml(title)}</title>
  <meta name="description" content="${escapeHtml(description)}">
  <meta name="robots" content="index, follow, max-image-preview:large">
  <link rel="canonical" href="${escapeHtml(url)}">
  <meta property="og:type" content="${type}">
  <meta property="og:title" content="${escapeHtml(title)}">
  <meta property="og:description" content="${escapeHtml(description)}">
  <meta property="og:url" content="${escapeHtml(url)}">
  <meta property="og:site_name" content="Cortrix">
  <meta property="og:image" content="${escapeHtml(image)}">
  <meta property="og:image:alt" content="Cortrix">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="${escapeHtml(title)}">
  <meta name="twitter:description" content="${escapeHtml(description)}">
  <meta name="twitter:image" content="${escapeHtml(image)}">
  <meta name="twitter:image:alt" content="Cortrix">
  <script type="application/ld+json">${jsonForHtml(structuredData)}</script>
  <link rel="icon" type="image/svg+xml" href="/assets/favicon.svg">
  <link rel="stylesheet" href="/styles.css">
  <link rel="stylesheet" href="/assets/blog/blog.css">
  <link rel="stylesheet" href="/assets/blog/image-dialog.css">`;
}

const pageTail = `  <script src="/script.js"></script>
  <!-- Cloudflare Web Analytics --><script type='module' src='https://static.cloudflareinsights.com/beacon.min.js' data-cf-beacon='{"token": "0545af22e4f4479aa9be3ea3d7c750d3"}'></script><!-- End Cloudflare Web Analytics -->
  <script src="/assets/blog/image-dialog.js"></script>
</body>
</html>
`;

function shortCommit(page) {
  return page.verifiedCommit.slice(0, 7);
}

function verifiedPhrase(page) {
  return `Cortrix ${page.verifiedVersion} (commit ${shortCommit(page)}) on ${page.verifiedAt}`;
}

function laterDate(a, b) {
  if (b === undefined) return a;
  return Date.parse(b) > Date.parse(a) ? b : a;
}

async function loadBlogTitles() {
  try {
    const posts = JSON.parse(await readFile(blogPostsPath, 'utf8'));
    return new Map(posts.map(post => [`/blog/${post.slug}/`, post.title]));
  } catch (error) {
    if (error.code === 'ENOENT') return new Map();
    throw error;
  }
}

// Link text is always a readable title, never the raw path: the page's own
// title when this repository has it, otherwise the last path segment in words.
function describeRelated(item, pages, blogTitles) {
  const pathname = item.replace(/[?#].*$/, '');
  const tutorial = pages.find(page => pathname === `/tutorials/${page.slug}/`);
  if (tutorial) return { title: tutorial.title, label: typeLabels[tutorial.type] };
  const segments = pathname.split('/').filter(Boolean);
  const words = (segments.at(-1) ?? 'home').replace(/\.[a-z]+$/, '').replaceAll(/[-_]+/g, ' ');
  const title = blogTitles.get(pathname) ?? words.charAt(0).toUpperCase() + words.slice(1);
  const label = segments.length > 1 ? { docs: 'Docs', blog: 'Blog' }[segments[0]] ?? '' : '';
  return { title, label };
}

function renderRelated(page, pages, blogTitles) {
  if (!page.related.length) return '';
  const items = page.related.map((item, position) => {
    const { title, label } = describeRelated(item, pages, blogTitles);
    return `<li><span>${String(position + 1).padStart(2, '0')}</span><a href="${escapeHtml(item)}">${escapeHtml(title)}</a>${label ? `<small>${escapeHtml(label)}</small>` : ''}</li>`;
  }).join('');
  return `<section class="article-series article-related" aria-labelledby="related-title"><div class="blog-section-heading"><div><p class="blog-kicker">Related</p><h2 id="related-title">Related pages</h2></div></div><ol>${items}</ol></section>`;
}

function renderPage(page, pages, header, blogTitles) {
  const url = `${siteUrl}/tutorials/${page.slug}/`;
  const title = `${page.title} | Cortrix Tutorials`;
  const evidenceUrl = page.evidenceText ? `${url}evidence.json` : null;
  const article = {
    '@type': 'TechArticle',
    headline: page.title,
    description: page.description,
    datePublished: page.publishedAt,
    dateModified: laterDate(page.verifiedAt, page.updatedAt),
    author: { '@type': 'Organization', name: 'Cortrix', url: siteUrl },
    publisher: { '@type': 'Organization', name: 'Cortrix', url: siteUrl },
    url,
    mainEntityOfPage: url,
    inLanguage: 'en',
  };
  if (evidenceUrl) article.isBasedOn = evidenceUrl;
  const structuredData = { '@context': 'https://schema.org', ...article };
  const related = renderRelated(page, pages, blogTitles);
  // Two or more sections get the Blog's two-column layout with a contents list;
  // shorter pages use a single column so the body never lands in the narrow
  // contents column.
  const processed = addHeadingIds(page.body, page.slug);
  const layout = processed.headings.length >= 2
    ? `<div class="article-layout">
        ${renderToc(processed.headings)}
        <article class="article-body">${processed.html}</article>
      </div>`
    : `<div class="article-layout article-layout-single">
        <article class="article-body">${processed.html}</article>
      </div>`;
  const footerSentence = `This page was compiled by an agent from a recorded run. Last verified against ${verifiedPhrase(page)}.`;
  const evidenceLink = evidenceUrl
    ? `<a href="/tutorials/${page.slug}/evidence.json">See the recorded run <span aria-hidden="true">↗</span></a>`
    : '';
  return `<!DOCTYPE html>
${pageMarker}
<html lang="en">
<head>${renderHead({ title, description: page.description, url, type: 'article', structuredData })}
</head>
<body class="blog-page article-page tutorial-page">
  <a class="blog-skip-link" href="#main-content">Skip to content</a>
  ${renderHeader(header)}
  <main id="main-content">
    <div class="article-shell container">
      <nav class="breadcrumbs" aria-label="Breadcrumb"><ol><li><a href="/">Home</a></li><li><a href="/tutorials/">Tutorials</a></li><li aria-current="page">${escapeHtml(typeLabels[page.type])}</li></ol></nav>
      <header class="article-header">
        <h1>${escapeHtml(page.title)}</h1>
        <p class="article-deck">${escapeHtml(page.description)}</p>
        <div class="article-byline"><span>${escapeHtml(typeLabels[page.type])} · Verified against ${escapeHtml(verifiedPhrase(page))}</span></div>
      </header>
      ${layout}
      ${related}
      <div class="article-paper-card"><div><p>${escapeHtml(footerSentence)}</p></div>${evidenceLink}</div>
    </div>
  </main>
  ${renderFooter()}
${pageTail}`;
}

function renderIndex(pages, header) {
  const url = `${siteUrl}/tutorials/`;
  const sorted = [...pages].sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt) || a.slug.localeCompare(b.slug));
  const structuredData = {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    name: 'Cortrix Tutorials',
    description: indexDescription,
    url,
    publisher: { '@type': 'Organization', name: 'Cortrix', url: siteUrl },
    hasPart: sorted.map(page => ({
      '@type': 'TechArticle',
      headline: page.title,
      description: page.description,
      url: `${siteUrl}/tutorials/${page.slug}/`,
    })),
  };
  return `<!DOCTYPE html>
${pageMarker}
<html lang="en">
<head>${renderHead({ title: indexTitle, description: indexDescription, url, type: 'website', structuredData })}
</head>
<body class="blog-page article-page tutorial-page">
  <a class="blog-skip-link" href="#main-content">Skip to content</a>
  ${renderHeader(header)}
  <main id="main-content">
    <div class="article-shell container">
      <nav class="breadcrumbs" aria-label="Breadcrumb"><ol><li><a href="/">Home</a></li><li aria-current="page">Tutorials</li></ol></nav>
      <header class="article-header">
        <h1>Cortrix Tutorials</h1>
        <p class="article-deck">${escapeHtml(introText)}</p>
      </header>
      <section class="article-series" aria-labelledby="all-tutorials"><div class="blog-section-heading"><div><p class="blog-kicker">Newest first</p><h2 id="all-tutorials">All pages</h2></div></div><ol>${sorted.map((page, position) => `<li><span>${String(position + 1).padStart(2, '0')}</span><a href="/tutorials/${page.slug}/">${escapeHtml(page.title)}</a><small>${escapeHtml(typeLabels[page.type])} · verified ${escapeHtml(page.verifiedAt)}</small></li>`).join('')}</ol></section>
    </div>
  </main>
  ${renderFooter()}
${pageTail}`;
}

function replaceGeneratedSection(source, renderedSection, location) {
  const start = source.indexOf(startMarker);
  const end = source.indexOf(endMarker);
  if ((start === -1) !== (end === -1) || (start !== -1 && end < start)) {
    throw new Error(`${location} has invalid Tutorials generated markers`);
  }
  if (start !== -1) {
    return source.slice(0, start) + renderedSection + source.slice(end + endMarker.length);
  }
  if (location === 'sitemap.xml') {
    const closing = source.lastIndexOf('</urlset>');
    if (closing === -1) throw new Error('sitemap.xml is missing </urlset>');
    return `${source.slice(0, closing).trimEnd()}\n${renderedSection}\n</urlset>\n`;
  }
  return `${source.trimEnd()}\n\n${renderedSection}\n`;
}

function renderSitemapSection(pages) {
  if (pages.length === 0) return `${startMarker}\n  ${endMarker}`;
  const urls = [`${siteUrl}/tutorials/`, ...pages.map(page => `${siteUrl}/tutorials/${page.slug}/`)];
  return `${startMarker}\n${urls.map(url => `  <url><loc>${url}</loc></url>`).join('\n')}\n  ${endMarker}`;
}

function renderLlmsSection(pages) {
  if (pages.length === 0) return `${startMarker}\n${endMarker}`;
  const lines = pages.map(page => `- ${typeLabels[page.type]}: ${page.title} — ${siteUrl}/tutorials/${page.slug}/ — verified against Cortrix ${page.verifiedVersion} (commit ${shortCommit(page)}) on ${page.verifiedAt}${page.evidenceText ? ` — recorded run: ${siteUrl}/tutorials/${page.slug}/evidence.json` : ''}`);
  return `${startMarker}
## Tutorials

- Tutorials index: ${siteUrl}/tutorials/
${lines.join('\n')}

Each tutorial was compiled by an agent from a recorded run of Cortrix and names the Cortrix version and commit it was verified against. This metadata does not claim that a page matches any other version.
${endMarker}`;
}

async function writeOrCheck(filePath, content, staleFiles) {
  let current = null;
  try {
    current = await readFile(filePath, 'utf8');
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  if (current === content) return;
  const relative = path.relative(projectRoot, filePath);
  if (checkOnly) {
    staleFiles.push(relative);
    return;
  }
  await mkdir(path.dirname(filePath), { recursive: true });
  await writeFile(filePath, content);
}

const pages = validatePages(JSON.parse(await readFile(pagesPath, 'utf8')));
const header = await readFile(headerPath, 'utf8');
const sources = await loadSources(pages);
const blogTitles = await loadBlogTitles();

const expectedDirectories = new Set(pages.map(page => page.slug));
try {
  const entries = await readdir(outputDirectory, { withFileTypes: true });
  const unexpected = entries.filter(entry => entry.isDirectory() && !expectedDirectories.has(entry.name));
  if (unexpected.length) {
    throw new Error('Unlisted Tutorials directories require an explicit removal or redirect decision: ' + unexpected.map(entry => entry.name).join(', '));
  }
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
}

if (pages.length > 0) {
  for (const file of [
    path.join(outputDirectory, 'index.html'),
    ...pages.map(page => path.join(outputDirectory, page.slug, 'index.html')),
  ]) {
    try {
      const existing = await readFile(file, 'utf8');
      if (!existing.includes(pageMarker)) {
        throw new Error('Refusing to overwrite a page without Tutorials generator ownership: ' + path.relative(projectRoot, file));
      }
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  }
}

const staleFiles = [];

if (sources.length > 0) {
  await writeOrCheck(path.join(outputDirectory, 'index.html'), renderIndex(sources, header), staleFiles);
  for (const page of sources) {
    await writeOrCheck(path.join(outputDirectory, page.slug, 'index.html'), renderPage(page, sources, header, blogTitles), staleFiles);
    if (page.evidenceText) {
      await writeOrCheck(path.join(outputDirectory, page.slug, 'evidence.json'), page.evidenceText, staleFiles);
    }
  }
}

const sitemap = await readFile(sitemapPath, 'utf8');
await writeOrCheck(sitemapPath, replaceGeneratedSection(sitemap, renderSitemapSection(sources), 'sitemap.xml'), staleFiles);
const llms = await readFile(llmsPath, 'utf8');
await writeOrCheck(llmsPath, replaceGeneratedSection(llms, renderLlmsSection(sources), 'llms.txt'), staleFiles);

if (checkOnly && staleFiles.length > 0) {
  console.error(`Tutorials output is stale:\n${staleFiles.map(file => `- ${file}`).join('\n')}`);
  process.exitCode = 1;
} else if (checkOnly) {
  console.log(`Tutorials output is current for ${pages.length} page(s).`);
} else {
  console.log(`Built ${pages.length} Tutorials page(s), the index, sitemap, and llms.txt.`);
}
