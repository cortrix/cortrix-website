# cortrix.ai

This repository contains the public source for cortrix.ai, the official website for Cortrix. We welcome issues and pull requests for website content, broken links, accessibility, layout bugs, and documentation clarity.

This repository is public so the community can inspect cortrix.ai and suggest improvements. It is not an open source repository. No reuse license is granted for cortrix.ai, website content, website source files, brand assets, the Cortrix name, Cortrix logos, brand identifiers, or product messaging.

Cortrix product roadmap, security reports, brand usage, and unapproved product claims are handled through the governance and security channels described in this repository.

## Governance

- [Copyright](COPYRIGHT.md)
- [Brand Usage](BRAND_USAGE.md)
- [Notice](NOTICE.md)
- [Contributing](CONTRIBUTING.md)
- [Security Policy](SECURITY.md)
- [Code of Conduct](CODE_OF_CONDUCT.md)

## Local preview

Build the Blog and shared components, then open `index.html` in a browser or serve this directory with any static file server:

```bash
node scripts/build-blog.mjs
node scripts/render-static-components.mjs
python3 scripts/preview.py --port 4190 --bind 127.0.0.1
```

## Shared static header

The canonical site header is maintained in `components/site-header.html`. The renderer writes that template into every `index.html` between the `include:site-header` markers. The generated pages retain complete static navigation markup so search engines, AI crawlers, accessibility tools, and clients without JavaScript can read the same header.

Run the renderer after changing the template:

```bash
node scripts/render-static-components.mjs
```

Verify that every page is synchronized:

```bash
node scripts/render-static-components.mjs --check
```

Vercel runs the Blog generator followed by the shared-component renderer, then serves the repository root as the static output.

## Writing a Blog article

The Blog uses small source files and no third party dependencies or CMS. Add an HTML body fragment under `content/blog/`, then add its metadata to `content/blog/posts.json`. Every entry needs `slug`, `title`, `description`, `topic`, `bodyFile`, and `readMinutes`. Set `kind` to `release` for product updates; omitted `kind` values remain compatible with the existing research notes and are treated as `paper`.

Research notes additionally require `paperTitle`, `paperYear`, `paperUrl`, `paperAuthors`, and `seriesOrder`. Release updates instead require `releaseTag`, `releaseDate`, `releaseUrl`, `evidenceUrl`, `image`, and `imageAlt`; `featured` may select one release for the Latest release section. `releaseDate` records when the software release was published and does not become the Blog article’s `datePublished`.

Published posts must set `publishedAt` to the date they first became publicly available on cortrix.ai, using an ISO date or date-time; `updatedAt` is optional, uses the same format, and cannot precede `publishedAt`. The RSS feed uses `publishedAt` for each item's `pubDate` and the latest publication or update date for the channel's `lastBuildDate`.

The HTML fragment should begin with the article introduction and use `h2` headings for the table of contents. Keep original mechanism diagrams under `/assets/blog/figures/` and reference them with paths starting at the site root. Use a `figure` with `figcaption` whenever an image needs context or attribution.

Generate the Blog index, article pages, RSS feed, sitemap entries, and the Blog section in `llms.txt` before previewing:

```bash
node scripts/build-blog.mjs
node scripts/render-static-components.mjs
```

Check that generated output and the shared header are current:

```bash
node scripts/build-blog.mjs --check
node scripts/render-static-components.mjs --check
```

## Writing a tutorial

The Tutorials column at `/tutorials/` holds pages that were compiled by an agent from a recorded run of Cortrix. It uses the same small-source approach as the Blog, with no third party dependencies. Add an HTML body fragment as `content/tutorials/<slug>.html` (no `h1`; the generator renders the title), then add its metadata to `content/tutorials/pages.json`.

Every entry needs `slug`, `title`, `description` (50 to 200 characters), `type` (`tutorial`, `troubleshooting`, `integration`, `evaluation`, or `concept`), `verifiedVersion` (a release tag such as `v1.0.0-rc.2`, or `main`), `verifiedCommit` (the full 40 character SHA), `verifiedAt`, and `publishedAt`. `updatedAt` is optional and cannot precede `publishedAt`. `related` lists at most three site-internal paths. `evidence` is an optional path to a JSON file under `content/tutorials/`; it is copied to `/tutorials/<slug>/evidence.json` and linked from the page as "See the recorded run".

Page prose is American English. Text in other scripts, such as Chinese, may appear only inside `pre` blocks, because those blocks hold commands and outputs copied from the recorded run; the generator rejects it in headings, paragraphs, lists, tables, `title`, and `description`.

Each page shows its type and the verified Cortrix version, commit, and date at the top, and repeats them in a fixed footer sentence. Structured data uses `TechArticle`, with `dateModified` set to the later of `verifiedAt` and `updatedAt`. While `pages.json` is an empty array the generator writes no pages, and the sitemap and `llms.txt` sections stay empty. Add the Tutorials item to `components/site-header.html` together with the first page.

```bash
node scripts/build-tutorials.mjs
node scripts/render-static-components.mjs
```

Check that generated output and the shared header are current:

```bash
node scripts/build-tutorials.mjs --check
node scripts/render-static-components.mjs --check
```

The generator stops when a directory under `tutorials/` is no longer listed in `pages.json`. It does not delete unlisted directories.

## Sources, attribution, and reuse

Each research note must identify its source paper, its authors, and a stable publication URL. Write an independent explanation and use original diagrams. Do not assume that a paper available on arXiv permits reuse of its text or figures: check the license of the exact version and any third party material. The [arXiv reuse guide](https://info.arxiv.org/help/license/reuse.html) explains the distinction. Record permission and attribution before adding reused material; the initial five notes do not reproduce paper figures or PDFs.

Each release update must link to its public source release and supporting evidence without presenting release metadata as paper metadata. Keep release updates outside the numbered research series and its previous and next navigation.

The generator stops when a Blog directory is no longer listed in the metadata. Decide explicitly whether an existing article needs removal or a redirect before changing a published URL. It does not delete unlisted directories.

## Search discovery

Use unique titles and descriptions that match visible content, stable canonical URLs, and meaningful internal links. The homepage explains semantic storage, agent storage, context storage, and memory storage as workflow terms without expanding capability claims. Article source citations remain distinct from Blog authorship. RSS and Sitemap entries are generated from the same article metadata. Search indexing and AI citations can only be measured after publication; no ranking outcome is implied.

The preview server and deployment routes exclude authoring fragments and tooling from page access. Local previews send an X-Robots-Tag noindex header; published pages retain their own index policy. Run the site checks with:

```bash
python3 scripts/check-site.py
```

## Privacy policy

The privacy policy lives at `/privacy/` and is linked from every page footer. Any change that alters what the website collects or who receives visitor data must update `/privacy/` and its "Last updated" date in the same pull request. That includes a new analytics or third-party script, an embed, a form, a cookie, local storage, or a new hosting or proxy service.

## Concept guide and reading experience

The /semantic-storage/ page explains the concept independently from the Blog. Keep its definition scoped to this guide and describe current Cortrix capabilities using the product evidence pages. It is linked from the shared navigation, footer, and relevant article text. Architecture follows Semantic Storage in the primary navigation and also remains available from the homepage and footer.

The Blog uses the homepage color tokens. Its five research notes are Scott’s personal interpretations of research, not descriptions of papers being implemented in Cortrix; release updates use a separate description and source treatment. The contents list can be expanded when needed. Images open in a page dialog with a close button and Escape support; article titles and reading links continue to navigate to the article.

## Channel entry pages

Cloudflare Web Analytics records page views but not query strings, so UTM parameters cannot tell channels apart. Each channel instead gets its own path under `/r/`, for example `/r/x/`. A post links to that path; the page loads the same Cloudflare beacon as the homepage, then forwards the visitor to the target. A server-side redirect would not load the beacon, so the pages are real HTML.

Entries are listed in `content/channel-entries.json`. Each entry has a `path` (lowercase letters, digits, and hyphens, with `/` for nesting) and a `target` that must start with `https://cortrix.ai/`. Generate or verify the pages with:

```bash
node scripts/build-channel-entries.mjs
node scripts/build-channel-entries.mjs --check
```

To add a per-article entry, append an object such as `{ "path": "x/contract-review", "target": "https://cortrix.ai/blog/<article-slug>/" }`, run the generator, and commit the new `r/` page. Entries removed from the manifest are reported but their files must be deleted by hand.

Each entry page also copies the card tags of its target page (`description`, `og:*`, and `twitter:*`) so social platforms can build a link card for the entry URL. `og:url` is the entry page's own address, so a click returns to the entry, which then forwards to the target and is counted for the channel. The target is read from the matching `index.html` in this repository; generation fails if that page is missing or lacks `og:title` or `og:image`. When a target page's title, description, or image changes, rerun the generator and commit the updated entry pages; `--check` reports any entry page whose card differs from its target.

The pages carry `noindex`, are disallowed in `robots.txt` for general crawlers (the link preview crawlers `facebookexternalhit`, `Twitterbot`, and `LinkedInBot` are allowed on `/r/` so they can read the card tags), and are left out of the sitemap and `llms.txt`. The site checks skip the `r/` directory. Redirect timing is 800 ms after the beacon script loads, with a 2.5 second fallback; visitors without JavaScript are sent by a meta refresh. Whether Cloudflare records the visit can only be confirmed after deployment, in the Web Analytics dashboard.
