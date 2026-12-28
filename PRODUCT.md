# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Primary: Ritik Patni — the site is a personal archive first, holding writing, weekly reading lists, newsletter issues, finished books, reading highlights, and wildlife/macro photography. Secondary: visitors (recruiters, peers, readers) looking for engineering work, resume, writing, or photography.

## Product Purpose

One personal site (`https://ritikpatni.me`) bringing together frontend engineering and wildlife/macro photography without splitting them into separate brands. It archives engineering notes, weekly reading lists, past newsletter issues, a book/highlight library, a resume (HTML + one-page A4 PDF), and a photography gallery.

## Operating Context

- **Stack:** Astro 7 static site (`trailingSlash: 'never'`, `build.format: 'file'`) emitting slashless canonical routes, styled with Sass and Open Props, indexed at build time by Pagefind 1.6.0, with Shiki syntax highlighting and PhotoSwipe v5 on `/photography`.
- **Hosting & Edge Functions:** Deployed to Cloudflare Pages (`public/_headers`, `public/_redirects`) with two Pages Functions:
  - `functions/api/likes.js`: per-post like counter backed by Cloudflare D1 (`migrations/0001_likes.sql`, `migrations/0002_likes_cleanup_indexes.sql`), capping browser tokens at 10 likes per post per 30 days.
  - `functions/api/pageviews.js`: edge-cached lifetime pageview total fetched from self-hosted Umami (`analytics.ritikpatni.me`), silently omitted in the footer on error.
- **Analytics:** Self-hosted Umami (`https://analytics.ritikpatni.me/script.js`), restricted to production hosts via `data-domains="ritikpatni.me,www.ritikpatni.me"` so preview and test hosts are not counted.
- **Syndication & Discovery:** Plain RSS 2.0 (`/rss.xml`), AT Protocol `Standard.site` document records (`scripts/standard-site-publish.mjs`), `/subscribe`, `/sitemap.xml`, `/llms.txt`, `/llms-full.txt`, and `public/robots.txt`.
- **Workflow:** PR-based development from the fork into the target branch; Ritik reviews and merges. Automated QA runs via `npm run qa:site` (`.github/workflows/site-qa.yml`) plus gallery, frontmatter, and cover parity workflows.

## Capabilities and Architecture

- **Navigation:** One sticky header on every route (`Ritik Patni` home link, `Coding`, `Notes`, `Gallery`, `Library`, `Resume`, `About`, Search trigger, theme toggle, and a `Menu` drawer at `<= 44rem` carrying `More pages`: `Archive`, `Topics`, `Uses`, `Now`, `AI`, `Colophon`, `Contact`, `Socials`, `RSS`).
- **Theme:** Visitor-owned light/dark toggle (`rp-theme` in `localStorage`, falling back to OS `prefers-color-scheme`, then light). No route forces a theme.
- **Search:** Static full-text search across published notes, newsletter issues, books, and highlights via `/search` and a global `Cmd/Ctrl+K` `<dialog>`, with a no-JS fallback linking to `/archive` and `/tags`.
- **Gallery (`/photography`):** 30 wildlife, bird, and macro photographs ordered newest first (undated frames last), with a lazy-loaded `/photography/manifest.json`, PhotoSwipe v5 lightbox (isolated to `/photography`), responsive WebP sizes (`960w`/`1440w`/`1920w`), pointerdown prefetching, and `#<slug>` deep links.
- **Library (`/library`):** Finished books and currently-reading book from `src/data/library.json` (dates formatted in `Asia/Kolkata` IST) paired with Readwise highlights (`src/content/highlights/`), language and highlights URL filters, and reading stats. Removed unfinished book URLs redirect `301` to `/library`.
- **Resume (`/resume`):** Single source of truth in `src/content/resume/resume.md` driving both the web page and the committed single-page A4 PDF (`public/ritik-patni-resume.pdf`), hash-locked in `src/data/resume-pdf.lock.json` and checked by `npm run resume:check`.
- **Build-time truth:** Archive counts on Home, Gallery, Library, Archive, Topics, and Search are computed at build time from the live collections and manifests.

## Current Archive Content

Real published content in this repository:

- **Notes (`/blog`):** 70 published entries (32 published blog posts / weekly reading lists, plus 38 published newsletter issues; 12 blog drafts and 4 newsletter drafts excluded from builds).
- **Gallery (`/photography`):** 30 frames (16 Birds, 13 Wildlife, 1 Macro) with real EXIF metadata.
- **Library (`/library`):** 86 finished books and 1 currently-reading book in `src/data/library.json`, plus 56 published highlight entries.
- **Resources & Resume:** 1 archived resource entry (`/resources/koboyo-icons-original`) and 1 resume source (`src/content/resume/resume.md`).

## Owner Rules and Product Principles

1. **Archive truth first.** Real content, counts, dates, and EXIF only; never fabricate metrics, testimonials, or placeholders.
2. **One cohesive system.** Engineering, writing, reading, and photography share the tokens, typography, and shell documented in `DESIGN.md`.
3. **Libraries are welcome where they help.** Use focused, maintainable libraries when they produce a better result than hand-rolled code (such as PhotoSwipe v5 on `/photography` and Pagefind for search) while keeping bundles scoped to the routes that need them.
4. **Resume stays one A4 page.** `public/ritik-patni-resume.pdf` prints forced-light white paper on one A4 page and is guarded against privacy leaks and drift by `npm run resume:check`.
5. **Accessible and respectful of preferences.** WCAG AA contrast (including retuned Shiki Night Owl code tokens), keyboard navigation, semantic landmarks, per-region `prefers-reduced-motion`, and no-JS fallbacks are verified by `npm run qa:site`.
6. **Human merge gate.** Agents open PRs and run verification; Ritik reviews and merges.
