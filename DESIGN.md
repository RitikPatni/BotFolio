---
name: BotFolio — Ritik Patni
description: Personal site and archive of Ritik Patni (frontend engineer and wildlife/macro photographer), built with Astro, four self-hosted fonts, warm parchment/darkroom-olive tokens, and Direction B motion.
colors:
  # Light theme (default / no-JS fallback) — src/styles/v2-tokens.scss
  color-bg-light: "#f5efe8"
  color-bg-deep-light: "#ede3d8"
  color-bg-mat-light: "#eae0d5"
  color-surface-light: "#fbf7f2"
  color-paper: "#e8dacf"
  color-paper-soft: "#f3eae2"
  color-text-light: "#11150f"
  color-text-muted-light: "#403b2a"
  color-text-subtle-light: "#5c4736"
  color-accent-light: "#6b4226"
  color-accent-strong-light: "#725946"
  color-border-light: "#c4b1a0"
  color-border-strong: "#725946"
  color-border-paper: "#9d7d64"
  # Dark theme (OS prefers-color-scheme: dark or stored rp-theme=dark) — src/styles/v2-tokens.scss
  color-bg-dark: "#11150f"
  color-bg-deep-dark: "#0c100b"
  color-bg-mat-dark: "#050405"
  color-surface-dark: "#1a1f17"
  color-text-dark: "#e8dacf"
  color-text-muted-dark: "#caaa90"
  color-text-subtle-dark: "#b58b66"
  color-accent-dark: "#caaa90"
  color-accent-strong-dark: "#b58b66"
  color-border-dark: "#4a4b37"
  # Sandstone paper ink (shared across themes)
  color-paper-text: "#050405"
  color-paper-body: "#11150f"
  color-paper-muted: "#372b1e"
  color-paper-subtle: "#403b2a"
  # Gallery lightbox (dark room in both themes)
  color-lightbox-bg: "#050405"
  color-lightbox-text: "#f7f4ed"
  color-lightbox-muted: "#d9d3c4"
  # Code blocks (Shiki Night Owl with AA retuned tokens in astro.config.mjs)
  color-code-bg: "#011627"
  color-code-text: "#d6deeb"
  color-code-comment: "#6d8484"
  color-code-keyword: "#c792ea"
  color-code-string: "#ecc48d"
  color-code-fn: "#82aaff"
  color-code-num: "#f78c6c"
  color-code-punct: "#7fdbca"
typography:
  sans: '"Schibsted Grotesk Variable", "Schibsted Grotesk", -apple-system, BlinkMacSystemFont, sans-serif'
  serif: '"EB Garamond", Georgia, "Times New Roman", serif'
  mono: '"IBM Plex Mono", ui-monospace, "SF Mono", SFMono-Regular, Menlo, Consolas, monospace'
  deva: '"Tiro Devanagari Hindi", serif'
radii:
  xs: "2px"
  sm: "4px"
  md: "4px"
  round: "999px"
spacing:
  target: "44px"
  gutter-desktop: "64px"
  gutter-tablet: "32px"
  gutter-mobile: "20px"
  gutter-compact: "16px"
  layout-max-width: "80rem"
  content-max: "60rem"
  header-h-fallback: "70px"
---

# Design System: BotFolio — Ritik Patni

This file documents the shipped design system of `ritikpatni.me` directly from `src/styles/v2-tokens.scss`, the route stylesheets under `src/pages/` and `src/layouts/`, `astro.config.mjs`, and `docs/redesign/`. When this document and the code disagree, the code is what ships.

## Overview

The site uses one shared visual system across engineering, writing, reading, and photography: warm parchment in light mode, darkroom olive-black in dark mode, and shared sandstone paper bands (`#e8dacf`) for editorial highlights, the contact band, and the resume hero.

- **Visitor-owned theme.** Theme resolves in `src/layouts/BaseLayout/BaseLayout.astro` before first paint: stored `localStorage` key `rp-theme` (`"light"` or `"dark"`), otherwise `prefers-color-scheme`, otherwise light. No-JS visitors follow OS `prefers-color-scheme: dark` automatically via CSS (`src/styles/v2-tokens.scss`). No route forces a theme.
- **Atomic theme switching.** `baseLayout.client.ts` toggles `html[data-theme-switching]` while swapping `data-theme` so light and dark tokens switch in one paint without mismatched transitions.
- **Libraries where they help.** Third-party libraries are welcome when they improve quality or maintainability (currently PhotoSwipe v5 on `/photography`, Pagefind for static search, Shiki for syntax highlighting, Open Props for base utility scales, and `@resvg/resvg-js` + `sharp` for build-time Open Graph cards).
- **Real content only.** Archive counts on Home, Gallery, Library, Archive, Topics, and Search are computed at build time from the collections and manifests. Captions and EXIF come from real photo metadata.

### Stylesheet Cascade

`src/layouts/BaseLayout/BaseLayout.astro` imports `src/styles/global.scss` before `BaseLayout.scss`. `global.scss` loads styles in this order:

1. `open-props/style`: base utility scales.
2. `src/styles/primitives.scss`: shared surface, stack, button, input, and `.visually-hidden` primitives.
3. `src/styles/v2-tokens.scss`: single source of truth for colour, radius, gutter, container, z-index, font-stack, and type-ramp tokens (plus legacy aliases mapped to the `--color-*` tokens).
4. `src/styles/v2-typography.scss`: base heading/prose typography, metadata font rules, `tabular-nums` on dates, and the metric-matched `EB Garamond Italic Fallback` `@font-face`.
5. `src/styles/page-hero.scss`: shared hero geometry primitives.
6. `src/styles/v2-transitions.scss`: motion tokens and Direction B view-transition rules.
7. `src/styles/field-notes.scss`: shared editorial baseline (heading family/weight/tracking, flat hairline cards, `.card-link` stretched hit area and focus ring).

## Colours

All palette tokens live in `src/styles/v2-tokens.scss` via `@mixin theme-light-colors` and `@mixin theme-dark-colors`.

| Role | Token | Light | Dark |
| --- | --- | --- | --- |
| Page ground | `--color-bg` | `#f5efe8` | `#11150f` |
| Deep ground | `--color-bg-deep` | `#ede3d8` | `#0c100b` |
| Mat ground | `--color-bg-mat` | `#eae0d5` | `#050405` |
| Raised surface | `--color-surface` | `#fbf7f2` | `#1a1f17` |
| Sandstone paper | `--color-paper` | `#e8dacf` | `#e8dacf` |
| Soft sandstone paper | `--color-paper-soft` | `#f3eae2` | `#f3eae2` |
| Primary text | `--color-text` | `#11150f` | `#e8dacf` |
| Muted text | `--color-text-muted` | `#403b2a` | `#caaa90` |
| Subtle text | `--color-text-subtle` | `#5c4736` | `#b58b66` |
| Accent | `--color-accent` | `#6b4226` | `#caaa90` |
| Strong accent | `--color-accent-strong` | `#725946` | `#b58b66` |
| Hairline border | `--color-border` | `#c4b1a0` | `#4a4b37` |
| Strong border | `--color-border-strong` | `#725946` | `#725946` |
| Paper border | `--color-border-paper` | `#9d7d64` | `#9d7d64` |
| Primary button bg / fg | `--color-btn-primary-bg` / `--color-btn-primary-fg` | `#11150f` / `#f5efe8` | `#e8dacf` / `#050405` |
| Primary button hover | `--color-btn-primary-hover` | `#372b1e` | `#caaa90` |
| Press wash | `--color-press-bg` | `#e4d7c8` | `#242a1f` |
| Paper press wash | `--color-press-paper-bg` | `#d9c5b4` | `#d9c5b4` |
| Focus outline | `--color-focus` | `#11150f` | `#e8dacf` |
| Paper focus outline | `--color-focus-paper` | `#050405` | `#11150f` |
| Scrim | `--color-scrim` | `rgba(17, 21, 15, 0.38)` | `rgba(5, 4, 5, 0.68)` |
| Shadows (floating layers) | `--color-shadow-near` / `--color-shadow-far` | `rgba(17, 21, 15, 0.08)` / `0.14` | `rgba(5, 4, 5, 0.28)` / `0.42` |

Sandstone paper bands (`--color-paper`, `#e8dacf`) use dark ink in both themes: `--color-paper-text` (`#050405`), `--color-paper-body` (`#11150f`), `--color-paper-muted` (`#372b1e`), and `--color-paper-subtle` (`#403b2a`).

### Lightbox and Code Blocks

- **Gallery lightbox:** Always dark in both themes (`--color-lightbox-bg: #050405`, `--color-lightbox-text: #f7f4ed`, `--color-lightbox-muted: #d9d3c4`).
- **Code blocks:** Rendered at build time with Shiki using Night Owl on `#011627` (`--color-code-bg`) in both themes, with `wrap: false` for horizontal scrolling (`astro.config.mjs`). Three low-contrast Night Owl tokens are lifted in `AA_TOKEN_COLORS` (`astro.config.mjs`) to clear WCAG AA 4.5:1 on `#011627`: `#637777` -> `#6d8484` (comments, 4.61:1), `#5f7e97` -> `#64849e` (punctuation, 4.66:1), and `#7e57c2` -> `#906fcb` (4.65:1).

## Typography

Four font families are self-hosted via `@fontsource` packages imported in `src/layouts/BaseLayout/BaseLayout.astro`. Zero third-party font CDNs are used (enforced by `scripts/shell.test.mjs`).

| Family | Package | Token | Role |
| --- | --- | --- | --- |
| **Schibsted Grotesk** | `@fontsource-variable/schibsted-grotesk` (wght + italic) | `--font-sans` | Body text, UI controls, navigation, buttons |
| **EB Garamond** | `@fontsource/eb-garamond` (latin 400 + 400 italic) | `--font-serif` | Display statements, `h1`–`h3` headings, editorial quotes and italics |
| **IBM Plex Mono** | `@fontsource/ibm-plex-mono` (latin 400 + 500) | `--font-mono` | Dates, counts, EXIF metadata, eyebrows, keyboard hints, code |
| **Tiro Devanagari Hindi** | `@fontsource/tiro-devanagari-hindi` (devanagari 400) | `--font-deva` | Devanagari book titles, authors, and highlights (`lang="hi"`) |

- **Preloads:** `BaseLayout.astro` preloads `schibsted-grotesk-latin-wght-normal.woff2` and `eb-garamond-latin-400-normal.woff2`; Home and Contact also preload `eb-garamond-latin-400-italic.woff2`.
- **Fallback metric matching:** `src/styles/v2-typography.scss` defines `EB Garamond Italic Fallback` so italic lines keep stable line counts before webfont swap.
- **Type tokens (`src/styles/v2-tokens.scss`):**
  - `--fs-display: clamp(2.3rem, 5.4vw, 4.9rem)`
  - `--fs-display-sm: clamp(2.1rem, 9.6vw, 3rem)`
  - `--fs-h1: clamp(2.5rem, 6vw, 4rem)`
  - `--fs-h2: clamp(1.5rem, 2.4vw, 1.875rem)`
  - `--fs-h3: clamp(1.05rem, 1.8vw, 1.35rem)`
  - `--prose-max-width: 60ch`
- **Figures & Dates:** Root uses `font-variant-numeric: normal`; dates, counters, and metadata set `font-variant-numeric: tabular-nums`. Display dates use `DD Mon YYYY` (`src/utils/date.ts`). Chrome copy avoids `·` middot and `—` em-dash separators (checked by route tests).

## Layout, Shell, and Breakpoints

- **Container:** `.base-layout__container` sets `inline-size: min(100%, var(--layout-max-width))` (`80rem`), centered, with horizontal padding `--gutter`.
- **Responsive gutters (`src/styles/v2-tokens.scss`):**
  - Desktop (`> 64rem`): `64px` (`--spacing-gutter-desktop`)
  - Tablet (`<= 64rem`): `32px` (`--spacing-gutter-tablet`)
  - Mobile (`<= 44rem`): `20px` (`--spacing-gutter-mobile`)
  - Compact (`<= 22.5rem`): `16px` (`--spacing-gutter-compact`)
- **Radii (`src/styles/v2-tokens.scss`):** `--radius-xs: 2px`, `--radius-sm: 4px`, `--radius-md: 4px`, `--radius-round: 999px`.
- **Touch targets:** Interactive controls use `--spacing-target: 44px` minimum block/inline target sizing.
- **Focus rings:** `:where(a, button, input, select, textarea, [tabindex]):focus-visible` draws `2px solid var(--color-focus)` (or `--color-focus-paper` on paper bands) with `2px` offset (`BaseLayout.scss`).
- **Header (`BaseLayout.astro`, `BaseLayout.scss`, `src/config/site.ts`):**
  - Solid-ground sticky bar (`--color-bg`, `1px` `--color-border` bottom rule, no blur, `--header-h` fallback `70px` measured dynamically by `baseLayout.client.ts`).
  - Left: brand link (`Ritik Patni` -> `/`). Right: 6 primary nav links (`Coding`, `Notes`, `Gallery`, `Library`, `Resume`, `About`), Search trigger (`/search`, `Cmd/Ctrl+K` dialog), theme toggle button (`#themeToggle`), and mobile `Menu`/`Close` toggle at `<= 44rem`.
  - Mobile drawer (`#mobile-nav-panel`) holds the 6 primary links plus a `More pages` section with 9 secondary routes (`Archive`, `Topics`, `Uses`, `Now`, `AI`, `Colophon`, `Contact`, `Socials`, `RSS`). Without JS (`scripting: none`), links wrap inline so all routes stay reachable.
- **Footer (`BaseLayout.astro`):**
  - `footerVariant="full"` (Home, Notes, Blog posts, Library): full-width sandstone paper contact band (heading, `hi@ritikpatni.me` inside `<!--email_off-->` with shared no-JS-hidden `EmailCopyButton`, and social profile list) above the lower site-index bar, credits (`Built with Astro`, copyright year, `Updated DD Mon YYYY`), and optional `/api/pageviews` counter.
  - `footerVariant="compact"` (Coding, Gallery, Resume, About, Contact, listing routes, small pages): lower site-index bar and credits only.

## Routes and Page Patterns

- **Home (`/` — `src/pages/_home/home.astro`):**
  - Hero with statement, dual-theme Red-Headed Vulture line artwork (`/artwork/vulture-dark-red.svg` and `/artwork/vulture-light-red.svg` with pink-red head/neck colouring), real EXIF metadata, and build-time archive counts (notes, frames, books).
  - Contact sheet band with 4 framed plates (2 landscape + 2 portrait) linking to `/photography#<slug>`.
  - Sandstone Latest notes band featuring the explicit `featured: true` post (or newest fallback via `pickFeaturedPost`), 3 recent reading digests, and the Changeable Hawk-Eagle plate illustration.
  - Library band with the currently-reading book plate (`src/data/library.json`) and 5 most recently finished books.
- **Notes (`/blog`) and Posts (`/blog/[...slug]`):**
  - Category filter links (`All`, `Blog`, `Reading lists`, `Newsletter`) backed by `?category=`, with client-side filtering that preserves modified/middle clicks for new tabs and avoids pushing history when clicking the active pill. Featured essay renders under `All` only; remaining entries group by year.
  - Posts render in `.post-reading` / `.post-col` (`41.25rem` / `660px` prose column). At `@media (min-width: 56rem)`, wide blocks (`pre`, `.table-scroll-wrap`, `.diagram-figure`, `> picture`) overhang up to `47.5rem` (`760px`), capped to `min(47.5rem, calc(100vw - 2 * var(--gutter)))` with centered `margin-inline` so enlarged text (e.g. 200% at 1280px) never overflows horizontally.
  - Tables are wrapped in `.table-scroll-wrap` with a mobile `Scroll sideways` cue; diagrams are wrapped in `.diagram-figure` with `data-theme`-synced `<picture>` sources and a mobile tap-to-zoom `<dialog>`.
  - `FloatingLikeButton` (`/api/likes`) sits at the bottom-right corner (`48px` desktop, `52px` mobile) and renders real `--like-progress` heart fill even under reduced motion.
- **Gallery (`/photography`) and Lightbox:**
  - 30 frames grouped into `Birds`, `Wildlife`, and `Macro` (newest first; undated frames last) in a justified contact-sheet grid with corner brackets and EXIF captions.
  - Clicking a tile opens a native `<dialog>` powered by PhotoSwipe v5 (`photoswipe`, loaded only on `/photography`) using lazy `/photography/manifest.json`.
  - Images use responsive WebP candidates (`960w`, `1440w`, `1920w`), pointerdown prefetching (`photographyPrefetch.ts`), and cache-busted responsive retry capped at `1920w` (`photographyRetry.ts`). Original `width`/`height` stay intact for zoom.
- **Library (`/library`, `/library/books/[...slug]`, `/library/highlights/[...slug]`):**
  - Reads finished books and the latest-started currently-reading book from `src/data/library.json` (formatted in `Asia/Kolkata` IST) plus Readwise highlights from `src/content/highlights/`.
  - Includes reading stats (books per year and English/Hindi split), URL-backed language filters (`All`, `English`, `Hindi`) and `With highlights` toggle, Devanagari typography (`lang="hi"`), and expandable reading notes.
  - Unfinished books removed from the shelf return `301` to `/library` via `public/_redirects`.
- **Coding (`/coding`):**
  - 4 recent engineering notes (excluding reading lists), `Front-End-Web-Development-Resources` project, and 5 Elsewhere links (`GitHub`, `CSSBattle`, `Uses`, `Bookmarks`, `Colophon`).
- **Resume (`/resume`):**
  - Rendered from `src/content/resume/resume.md` (`src/pages/resume/index.astro`, `_resume.scss`) with a full-bleed sandstone hero band (mono eyebrow, EB Garamond H1, italic serif role, `Download PDF` button, and contact links inside `<!--email_off-->` with `EmailCopyButton`) over two-column sections (`15rem` label + `1fr` content, `65ch` prose measure) and the compact footer.
  - Responsive layout uses em-based container queries (`64em`, `44em`, `22.4375em`) so enlarged text stacks cleanly.
  - **Print & PDF (owner rule: strictly one A4 page):** Scoped `src/pages/resume/_resume.print.scss` (`@page` A4 portrait, `44px 52px` margins, `12px` minimum text, forced-light `#ffffff` paper regardless of active dark theme) drives `public/ritik-patni-resume.pdf`, generated via `npm run build && npm run resume:pdf` and verified against `src/data/resume-pdf.lock.json` in `npm run resume:check`.
- **About (`/about`) and Contact (`/contact`):**
  - `/about` pairs an intro, framed headshot plate, bio, `On this site` index, and the shared `ConnectBand`.
  - `/contact` is a real indexable route in `/sitemap.xml` rendering the `Contact` hero and `ConnectBand`.
- **Listing Routes (`src/styles/_listing.scss`):**
  - `/archive` (chronological ledger across blog, newsletter, books, and highlights with `All`, `Notes`, `Newsletter`, `Library` filters and year jump chips), `/tags` and `/tags/[tag]` (topics with at least 3 published notes), `/bookmarks`, `/subscribe` (RSS 2.0 URL + AT Protocol `Standard.site` URI with copy buttons and noscript fallback), and `/search` (Pagefind 1.6.0 full-text search with skeleton loading, error alert, and noscript fallback).
- **Small Pages (`src/styles/_small-pages.scss`):**
  - `/uses`, `/now`, `/ai`, `/colophon`, `/socials`, and `/404` (`noindex, follow`, no canonical, Red-Headed Vulture drawing + 3 doors).
- **Redirects and Machine Endpoints:**
  - `/newsletter` redirects to `/archive?type=newsletter` (`noindex`); `/newsletter/[...slug]` issues stay live and restyled.
  - `/resources` redirects to `/bookmarks` (`noindex`); `/resources/[...slug]` entries stay live and restyled.
  - `/rss.xml` (plain RSS 2.0, no `xml-stylesheet`), `/sitemap.xml`, `/llms.txt`, `/llms-full.txt`, and `public/robots.txt`.
  - Canonical URLs are slashless (`trailingSlash: 'never'`, `build.format: 'file'` in `astro.config.mjs`).

## Icons and Open Graph Images

- **Favicons (`scripts/generate-favicons.mjs`):** Red-Headed Vulture silhouette with pink-red head/neck: adaptive `favicon.svg` (`#E8DACF` light / `#11150F` dark), `favicon.ico` (16x16 + 32x32), `favicon-16x16.png`, `favicon-32x32.png`, opaque `#11150F` `apple-touch-icon.png` (180x180), `icon-192.png`, `icon-512.png`, `icon-maskable-512.png`, and `site.webmanifest`.
- **Open Graph cards (`src/pages/og/**`):** 1200x630 PNGs (`home`, `default`, `notes`, `resume`, `library`, `gallery`, `blog/[slug]`, `newsletter/[slug]`, `library/[slug]`) rendered at build time using self-hosted TTF fonts in `src/assets/og-fonts/` (verified by `scripts/icons-og.test.mjs`).

## Motion and Reduced Motion

Full motion specification lives in `docs/redesign/motion.md`; implementation lives in `src/styles/v2-transitions.scss` and client scripts under `src/utils/`.

- **Tokens (`src/styles/v2-transitions.scss`):**
  - Easings: `--ease-out` `cubic-bezier(0.22, 1, 0.36, 1)`, `--ease-in-out` `cubic-bezier(0.645, 0.045, 0.355, 1)`, `--ease-sheet` `cubic-bezier(0.32, 0.72, 0, 1)`, `--ease-hover` `ease`.
  - Durations: `--dur-press: 120ms`, `--dur-hover: 150ms`, `--dur-menu-open: 160ms`, `--dur-menu-close: 120ms`.
- **Direction B page transitions (`ClientRouter`):** Header (`site-header`) and footer (`site-footer`) stay planted (`animation: none`); `<main>` (`page-content`) fades out over `120ms` while incoming content fades and glides `8px -> 0` over `200ms` concurrently.
- **Shared-element transitions:**
  - Blog list <-> post title glide (`postTitleGlide.client.ts`): `250ms` open / `200ms` Back via `transform` + `opacity` WAAPI.
  - Library <-> book cover morph (`bookCoverGlide.client.ts`): `450ms` open / `350ms` Back via `transform` + `opacity` WAAPI.
- **Controls and overlays:**
  - Mobile menu: `160ms` open / `120ms` close (`opacity` + `translateY(-6px)`).
  - Search dialog: `0ms` instant open, close, and keyboard selection.
  - Gallery lightbox (PhotoSwipe v5): `200ms` open/close zoom (`--ease-sheet`), instant on keyboard, reduced motion, zoomed state, or error state.
- **Safety rules (guidance and `scripts/shell.test.mjs` checks):**
  - `scripts/shell.test.mjs` checks three CSS rules on built output: no `transition: all`, no blanket `animation-duration: 0.01ms` reduced-motion override, and every `:active` `transform: scale(...)` rule gated inside `@media (prefers-reduced-motion: no-preference)`. The remaining items below are styling guidance, not automated test assertions.
  - Keep motion on compositor-friendly properties (`transform` and `opacity`) alongside explicit colour, `border-color`, and `background-color` state transitions; never use `transition: all`.
  - No blanket `* { animation-duration: 0.01ms !important }`; every animated component declares per-region `@media (prefers-reduced-motion: reduce)`.
  - All `:active` press scale rules (`scale(0.96)`–`scale(0.99)`) are gated inside `@media (prefers-reduced-motion: no-preference)` so reduced motion never scales. Most controls also gate on `:root:not([data-input-modality="keyboard"])`, except the floating like button (`src/pages/blog/_floating-like.scss`) and `.primitive-button` (`src/styles/primitives.scss`), which have only the reduced-motion gate and still scale on keyboard activation.
  - Hover motion is gated to `@media (hover: hover) and (pointer: fine)`.
  - Keyboard navigations and browser edge-swipe Back/Forward (`hasUAVisualTransition`) set `html[data-motion-instant]` so transitions stay `0ms`.

## Performance Budgets

Baseline measurements and methodology live in `docs/redesign/baseline.md` and `scripts/perf-measure.mjs` (mobile Slow 4G, 4x CPU slowdown, cold cache, median of 3 runs):

- **LCP:** `<= 2500 ms`
- **CLS:** `<= 0.1`
- **Weight and JS:** no more than `+10%` over the recorded baseline without owner sign-off.
- **Blocking time (TBT, owner rule, 26 Dec 2026):** passes on the shared measurement host if no more than `+10%` above live when measured back to back in the same session (a new page type compares against the closest existing one); the strict `<= 200 ms` target is checked after launch at the latest (`docs/redesign/baseline.md`).
