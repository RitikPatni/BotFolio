---
name: BotFolio — Ritik Patni
description: Personal archive of a frontend engineer and wildlife/macro photographer, set in one Ledger identity (stone greys, one rust accent, Schibsted Grotesk + Newsreader italic)
colors:
  # Light theme (the default) — src/styles/v2-tokens.scss:8-21
  stone: "#eeefed"
  stone-soft: "#f8f8f7"
  stone-deep: "#e2e3e0"
  graphite: "#18191a"
  graphite-muted: "#43474a"
  graphite-dim: "#5b5f62"
  line: "rgba(24, 25, 26, 0.18)"
  rust: "#a8401e"
  rust-deep: "#8a3216"
  rust-wash: "#efc9b8"
  # Dark theme (the reader's system preference or stored choice; no route forces it) — src/styles/v2-tokens.scss:81-94
  slate: "#141516"
  slate-soft: "#1b1d1e"
  slate-deep: "#0d0e0f"
  chalk: "#ebebe8"
  chalk-muted: "#b0b2b1"
  chalk-dim: "#919493"
  line-dark: "rgba(235, 235, 232, 0.12)"
  rust-dark: "#ef8f68"
  rust-dark-end: "#d97650"
  rust-dark-text: "#f4a888"
  rust-dark-wash: "#3a2219"
  # Night Owl code-highlight theme (Shiki, astro.config.mjs) — content styling, never chrome.
  # The comment colour is retuned from Night Owl's #637777 (3.87:1) to the Ledger chalk-dim stone.
  night-owl-bg: "#011627"
  night-owl-text: "#d6deeb"
  night-owl-punct: "#d9f5dd"
  night-owl-punct-dim: "#5f7e97"
  night-owl-comment: "#919493"
  night-owl-slate: "#b2ccd6"
  night-owl-variable: "#d7dbe0"
  night-owl-tag: "#80cbc4"
  night-owl-attr: "#7fdbca"
  night-owl-attr-alt: "#caece6"
  night-owl-function: "#c792ea"
  night-owl-name: "#82aaff"
  night-owl-import: "#c5e378"
  night-owl-string: "#ecc48d"
  night-owl-number: "#f78c6c"
  night-owl-string-alt: "#ffeb95"
  night-owl-title: "#baebe2"
  night-owl-alert: "#ff6363"
  night-owl-accent: "#faf39f"
  # Utility
  scroll-mask-black: "#000"
typography:
  display:
    fontFamily: "Schibsted Grotesk, Helvetica Neue, system-ui, sans-serif"
    fontSize: "clamp(2.3rem, 5.4vw, 4.9rem)"
    fontWeight: 400
    lineHeight: 1.04
    letterSpacing: "-0.022em"
  display-sm:
    fontFamily: "Schibsted Grotesk, Helvetica Neue, system-ui, sans-serif"
    fontSize: "clamp(2.1rem, 9.6vw, 3rem)"
    fontWeight: 400
    lineHeight: 1.04
    letterSpacing: "-0.022em"
  h1:
    fontFamily: "Schibsted Grotesk, Helvetica Neue, system-ui, sans-serif"
    fontSize: "clamp(2.5rem, 6vw, 4rem)"
    fontWeight: 400
    lineHeight: 1.08
    letterSpacing: "-0.02em"
  h2:
    fontFamily: "Schibsted Grotesk, Helvetica Neue, system-ui, sans-serif"
    fontSize: "clamp(1.5rem, 2.4vw, 1.875rem)"
    fontWeight: 400
    lineHeight: 1.08
    letterSpacing: "-0.02em"
  h3:
    fontFamily: "Schibsted Grotesk, Helvetica Neue, system-ui, sans-serif"
    fontSize: "clamp(1.05rem, 1.8vw, 1.35rem)"
    fontWeight: 400
    lineHeight: 1.35
    letterSpacing: "-0.01em"
  body:
    fontFamily: "Schibsted Grotesk, Helvetica Neue, system-ui, sans-serif"
    fontSize: "1rem"
    fontWeight: 400
    lineHeight: 1.65
  prose:
    fontFamily: "Schibsted Grotesk, Helvetica Neue, system-ui, sans-serif"
    fontSize: "1.16rem"
    fontWeight: 400
    lineHeight: 1.65
  lede:
    fontFamily: "Schibsted Grotesk, Helvetica Neue, system-ui, sans-serif"
    fontSize: "1.05rem"
    lineHeight: 1.65
  ledger:
    fontFamily: "Schibsted Grotesk, Helvetica Neue, system-ui, sans-serif"
    fontSize: "1rem"
    fontWeight: 400
  nav:
    fontFamily: "Schibsted Grotesk, Helvetica Neue, system-ui, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 400
  caption-title:
    fontFamily: "Schibsted Grotesk, Helvetica Neue, system-ui, sans-serif"
    fontSize: "0.95rem"
    fontWeight: 500
  meta:
    fontFamily: "Newsreader, Georgia, serif"
    fontStyle: italic
    fontSize: "0.98rem"
    letterSpacing: "0"
  count:
    fontFamily: "Newsreader, Georgia, serif"
    fontStyle: italic
    fontSize: "0.94rem"
    letterSpacing: "0"
  label:
    fontFamily: "Newsreader, Georgia, serif"
    fontStyle: italic
    fontSize: "0.9rem"
    letterSpacing: "0"
  index:
    fontFamily: "Newsreader, Georgia, serif"
    fontStyle: italic
    fontSize: "0.96rem"
    letterSpacing: "0"
  caption:
    fontFamily: "Newsreader, Georgia, serif"
    fontStyle: italic
    fontSize: "0.9rem"
    lineHeight: 1.45
    letterSpacing: "0"
  code:
    fontFamily: "ui-monospace, SF Mono, Menlo, Consolas, monospace"
    fontSize: "0.875rem"
rounded:
  sm: "4px"
  md: "6px"
  round: "999px"
  card: "0px"
spacing:
  gutter: "clamp(1rem, 3vw, 2rem)"
  layout-padding: "clamp(1rem, 3vw, 1.5rem)"
  layout-max: "75rem"
  content-max: "60rem"
  header-h: "61px"
  row-inset: "1rem"
components:
  nav-link:
    typography: "{typography.nav}"
    textColor: "{colors.graphite-muted}"
    rounded: "{rounded.md}"
  card:
    backgroundColor: "transparent"
    rounded: "{rounded.card}"
  theme-toggle:
    backgroundColor: "{colors.stone-soft}"
    textColor: "{colors.graphite}"
    rounded: "{rounded.round}"
  ledger-link:
    typography: "{typography.ledger}"
    textColor: "{colors.graphite}"
  strip-frame:
    rounded: "{rounded.sm}"
---

# Design System: BotFolio — Ritik Patni

This file is the design law for the shipped site. It is written in the present tense: every rule describes what the site does now, and every authority claim points at the code that enforces it. When this file and the code disagree, the code is what ships. File the gap as a bug in one or the other; don't quietly follow either side.

Claim IDs `C01`–`C36`, gap-pass IDs `G01`–`G26` and true-up IDs `T01`–`T11` come from the Field Notes measurement rounds (`design/docs-round/`). Layout, motion and component-geometry claims carried over unchanged when the Ledger identity landed (#92), because Ledger swapped tokens and fonts only. Colour, contrast and type claims below were re-measured for Ledger in `design/ledger-land/` and `design/impeccable-fix-round/` (`L` IDs). `/design/` is gitignored, so those directories are local evidence, not part of the repository. Re-measure before you trust a number that looks stale.

## Overview

**Creative North Star: "Ledger": an engineer's working ledger that also keeps the photographs.**

There is one identity: stone-grey paper, graphite ink, and one rust accent. A newsprint grotesque (Schibsted Grotesk) carries headings, reading and UI, and an italic serif (Newsreader) carries dates, counts, labels and exposure data, like notes in a field journal. Hierarchy comes from size and the grotesque/italic split, not from a second display face. Engineering and photography share the same surfaces, type and accent.

Ledger replaced the Field Notes identity (cream, moss, Newsreader + Geist) in #92. It changed tokens and fonts only: layout, card chrome, motion and the theme system are unchanged. The earlier dual-persona system stays dissolved. No route renders a persona attribute and the header has no persona switch (`C01`, `C02`).

**Key characteristics**
- Paper first. Light is the designed-first theme and the no-JS fallback. Dark is a neutral slate theme. The theme belongs to the visitor, not the page: a stored toggle choice wins, otherwise the system `prefers-color-scheme` decides, and no route forces a theme (`BaseLayout.astro`; `T08`).
- One accent, rust, in both themes and at both ends of every gradient token.
- Hierarchy comes from the grotesque/italic split and from size, not from colour or weight theatrics.
- Flat: whitespace and top hairlines structure the page. Cards have no boxes, no left rules and no shadows.
- Truth in the details: counts are computed at build time, captions come from real EXIF, and contrast floors are measured.

### Token authority chain

Styles load in exactly this order (`src/styles/global.scss:1-7`, imported by `src/layouts/BaseLayout/BaseLayout.astro:2`):

1. `open-props/style`: stock scales (`--size-*`, `--font-size-*`, `--border-size-*`). These are utility only, and nothing visual is decided here.
2. `primitives.scss`: surface/stack primitives that read the tokens.
3. **`v2-tokens.scss`: the single token authority.** Every colour, radius, layout measure, type-ramp size and font stack is defined here (`:root` light at `:8-77`, dark override at `:81-94`).
4. `v2-typography.scss`: base element sizes (`h2` takes `--fs-h2`, `h3` takes `--fs-h3`) and the italic metadata layer.
5. `page-hero.scss`: the shared page hero (`.page-hero__title` takes `--fs-h1`).
6. `v2-transitions.scss`: motion tokens (`--ease-out`, `--ease-soft`, `--dur-fast/base/slow`) and the reduced-motion collapse.
7. **`field-notes.scss`: the rules layer, and the last word in the cascade.** The filename predates Ledger. It sets heading family, weight and tracking, body leading, hero glow, the standard page-hero padding ramp, the authoritative card chrome and the clickable-card stretch, focus ring and hover.

Rules:
- New colours, sizes and font stacks go into `v2-tokens.scss` only. Component styles consume `var(--token)`. They never hardcode a hex that already has a token.
- **Font tokens carry their own fallbacks.** Write `font-family: var(--font-display)`, never `var(--font-display), Georgia, serif`. An appended fallback adds an undeclared family to the stack (`L03`).
- `field-notes.scss` wins ties. Its `:root h1/h2/h3` selectors (specificity 0,1,1) outrank single-class component rules and the bare element rules in `v2-typography.scss`. To override heading weight or tracking in a component, you need specificity of (0,2,0) or more, as `_home.scss` does deliberately.
- Route stylesheets must not set an `h2` font-size (`v2-typography.scss`).

## Colors

The palette is stone and graphite plus one rust accent, retuned for dark.

| Role | Token | Light | Dark | Source |
|---|---|---|---|---|
| Page ground | `--bg` | `#eeefed` stone | `#141516` slate | `v2-tokens.scss:10`, `:83` |
| Raised surface | `--bg-soft` | `#f8f8f7` | `#1b1d1e` | `:11`, `:84` |
| Deep band | `--bg-deep` | `#e2e3e0` | `#0d0e0f` | `:12`, `:85` |
| Text | `--text` | `#18191a` graphite | `#ebebe8` chalk | `:13`, `:86` |
| Muted text | `--text-muted` | `#43474a` | `#b0b2b1` | `:14`, `:87` |
| Dim text | `--text-dim` | `#5b5f62` | `#919493` | `:15`, `:88` |
| Hairline | `--line` | `rgba(24,25,26,.18)` | `rgba(235,235,232,.12)` | `:16`, `:89` |
| Accent | `--accent-start` | `#a8401e` rust | `#ef8f68` | `:17`, `:90` |
| Accent end | `--accent-end` | `#8a3216` | `#d97650` | `:18`, `:91` |
| Accent text | `--accent-text` | `#8a3216` | `#f4a888` | `:20`, `:93` |
| Accent wash | `--accent-wash` | `#efc9b8` | `#3a2219` | `:19`, `:92` |

`body` paints `--bg` and `--text` (`global.scss`; `C05`, `C06`).

### Text hierarchy and contrast

There are three text tiers plus accent text. Each has a measured floor in both themes (`L01`, `design/impeccable-fix-round/measure-type.json`):

| Tier | Light on `--bg` / `--bg-soft` / `--bg-deep` | Dark on `--bg` / `--bg-soft` / `--bg-deep` | Use |
|---|---|---|---|
| `--text` | 15.26 / 16.57 / 13.66 | 15.31 / 14.17 / 16.18 | headings, body, prose, caption titles |
| `--text-muted` | 8.13 / 8.83 / 7.28 | 8.57 / 7.94 / 9.06 | ledger counts, strip and gallery captions, nav links at rest, page-hero lead |
| `--text-dim` | 5.59 / 6.07 / 5.00 | 5.97 / 5.53 / 6.31 | the italic metadata layer (dates, hero meta, figcaptions), footer copy and social links |
| `--accent-text` | 7.14 / 7.75 / 6.40 | 9.41 / 8.70 / 9.94 | section kickers, gallery index links, accent clauses |

Rules:
- **dim < muted < text, always.** A new grey must fit between two existing tiers or it doesn't ship. Don't use opacity to make a fourth tier.
- **4.5:1 is the floor for any functional text** in both themes. Under Ledger every tier clears it on all three grounds, including `--text-dim` on `--bg-deep` (5.00:1 light), which Field Notes failed.
- Body prose is always `--text`. The muted tiers are for supporting metadata only.

### Accent

Rust is the only accent hue. Every accent token in both themes sits in one rust family.
- `--accent-start` is for strokes and marks: the active nav underline, hover hairlines on the ledger, frames, clickable cards and book covers, focus outlines (via `--accent`), and the theme-toggle hover border.
- `--accent-text` is for accent-coloured text: the accent clause of the home statement, section kickers and gallery index links.
- `--accent-wash` is for the 14% hover wash on clickable cards (`field-notes.scss:127-135`; `T01`).
- The gradient tokens are kept for compatibility only, and both ends are rust, so they read as a flat rust rule. `--gradient-hero` is `none` (`v2-tokens.scss:22-26`).

### Code blocks (Night Owl)

Markdown code renders through Shiki's Night Owl theme on ground `{colors.night-owl-bg}` (#011627), set in the system monospace stack. Night Owl is content styling, like a photograph on the wall. It appears only inside `<pre>`/`<code>` and is exempt from the one-accent rule, but not from the contrast floor. `astro.config.mjs` loads the theme through a `SYNTAX_RETUNE` map that swaps Night Owl's comment grey `#637777` (3.87:1) for the Ledger dark `--text-dim` stone `#919493` (5.99:1) (`L02`). To fix any other token that lands under 4.5:1, add it to that map with a Ledger stone or a same-hue lift. Don't fork the theme.

### Utility

`{colors.scroll-mask-black}` is the mask colour for scroll-fade `mask-image` gradients (`_home.scss`). By convention it never renders as ink.

### Named rules

**The One Accent Rule.** Rust is the only accent hue in both themes. If a second accent hue appears in chrome, one of them is wrong.

**The Whisper Rule.** Gradients are whispers, never banners. `--gradient-hero` is `none`. Page-hero glow is capped at 0.04–0.05 opacity (`field-notes.scss:38-50`). No gradient text and no gradient fills on paper.

**The Paper Rule.** Text never sits on a photograph. Every caption, control and heading sits on `--bg`, `--bg-soft` or `--bg-deep`, so contrast comes from the tokens, never from photo measurements. The one exception is the lightbox, an ink room. Its caption, counter and actions sit on a fixed ink tag (`--lb-tag`) over the 92% ink backdrop, in the bands above and below the photo and never on it. Its colours are fixed lightbox-local values, not theme tokens (`_photography.lightbox.shell.scss`; `T06`).

## Typography

**Fonts loaded:** exactly two families, self-hosted through `@fontsource-variable` packages imported in `BaseLayout.astro`:

| Family | Faces requested | Token | Role |
|---|---|---|---|
| **Schibsted Grotesk** | variable 400–700, italic 400 | `--font-body` = `--font-display` = `--font-sans` (`v2-tokens.scss:70-72`) | headings, the home statement, body, prose, nav, ledger, caption titles |
| **Newsreader** | variable italic (wght + opsz) | `--font-meta`, always with `font-style: italic` (`v2-tokens.scss`) | dates, counts, labels, captions, the gallery index |

Code (`code`, `kbd`, `samp`, `pre`) uses `--font-mono`, the system monospace stack (`ui-monospace`, SF Mono, Menlo, Consolas). Nothing is downloaded for it. `--font-ui` is the body family.

Measured: every heading, body, prose, nav and caption-title role computes `"Schibsted Grotesk", "Helvetica Neue", system-ui, sans-serif`. Every meta, label, caption and index role computes `"Newsreader Variable"` in italic. Mono reads as a stock pattern, so IBM Plex Mono was retired in favour of the italic serif; it, Geist, Fraunces, Fira Code, Archivo, JetBrains Mono, Geist Mono and Switzer must not return. The families named inside the CSS code sample of the "different language fonts" TIL post (Myriad Pro, Mangal) are article text, not site type.

Rules:
- Use only the requested faces. Schibsted is variable 400–700, so a `font-weight: 300` clamps to 400. Declaring it is a bug: write 400.
- Form controls inherit the body family (`global.scss`). `code`, `kbd`, `samp` and `pre` use `--font-mono`.

### Type ramp

Shared type sizes come from this ramp. The ramp tokens live in `v2-tokens.scss:43-47`. Rendered values are given at 1440 / 390 wide.

| Level | Token / value | Rendered | Face | Where |
|---|---|---|---|---|
| Display | `--fs-display` `clamp(2.3rem, 5.4vw, 4.9rem)` | 77.76px at 1440 | Schibsted 400, lh 1.04, −0.022em | home statement |
| Display sm | `--fs-display-sm` `clamp(2.1rem, 9.6vw, 3rem)` | 37.44px at 390 | same | home statement at ≤48rem |
| H1 | `--fs-h1` `clamp(2.5rem, 6vw, 4rem)` | 64 / 40px | Schibsted 400, lh 1.08, −0.02em | every page-hero title |
| **H2** | `--fs-h2` `clamp(1.5rem, 2.4vw, 1.875rem)` | **30 / 24px** | Schibsted 400, lh 1.08 | **every h2 on every route** |
| H3 | `--fs-h3` `clamp(1.05rem, 1.8vw, 1.35rem)` | 21.6px at 1440 | Schibsted 400, −0.01em | base h3 |
| Prose | 1.16rem / 1.65 | 18.56px / 30.6px | Schibsted 400 | `.prose`, `.slug-prose` paragraphs and lists |
| Lede | 1.05rem / 1.65 | 16.8px | Schibsted 400, `--text-muted` | `.page-hero__lead` |
| Body | 1rem / 1.65 | 16px / 26.4px | Schibsted 400 | `body`, `p`, `li` |
| Ledger | 1rem | 16px | Schibsted 400 | home ledger links |
| Caption title | 0.95rem | 15.2px | Schibsted 500 | strip and gallery captions |
| Nav | 0.875rem (0.8125rem at ≤48rem) | 14 / 13px | Schibsted 400 | header links |
| Meta | 0.98rem base, no tracking, sentence case, `--text-dim` | 15.7px | Newsreader italic | metadata layer (`v2-typography.scss`) |
| Count | 0.94rem, no tracking | 15px | Newsreader italic, tabular | ledger counts, section kickers |
| Index | 0.96rem, no tracking, sentence case | 15.4px | Newsreader italic | the gallery section index (`_photography.scss`) |
| Label / caption | **0.9rem** | 14.4px | Newsreader italic | strip label, "Open the gallery →", exposure captions |

### Tracking

The site has no all-caps text and no positive tracking: italic serif labels set solid. Headings track negative (−0.01 to −0.022em).
- **Running text and nav rows get 0.** Body, prose, lede, ledger links and the gallery index never get positive tracking. In particular, they never get 0.05em or more (`L04`).
- Metadata labels (meta, count, label, card badge, kicker) get no tracking either.

Rules:
- **The One H2 Rule.** `h2` has a single size, `--fs-h2`. Route styles must not set an h2 font-size, line-height or weight.
- **The Floor Rule.** Functional text is at least 0.75rem (12px). 0.75rem is a floor, not a default. The italic metadata sits about 20% larger than the old mono (0.86–0.98rem), because the serif's small x-height reads smaller at the same size.
- **The Voice Split.** Schibsted speaks and reads (titles, the statement, prose, nav, links). Newsreader italic records (dates, counts, EXIF, labels). Don't set a date in Schibsted or a heading in the italic serif. Never set Newsreader upright.
- **Case.** Page prose and headings are sentence case, as written in the markup. No rule sets `text-transform: uppercase` on page kickers, labels, dates, badges, tags, or the footer. EXIF keeps its own case, so "f/6.3" stays lowercase (`T06`). Open Graph share cards use uppercase `IBM Plex Mono` section labels (`RITIKPATNI.ME`, `NOTES / NEWSLETTER`, `LIBRARY / HINDI`, `RITIK PATNI / GALLERY`) per the approved Flow 8 frames.
- **Figures.** Ledger turns site-wide tabular figures off, because Schibsted's `tnum` widens punctuation (`field-notes.scss:33-35`). Counts, dates and captions set `font-variant-numeric: tabular-nums` explicitly.
- **Italic** is the second voice. Use it only for the accent clause of the home statement, and never as decoration elsewhere.

### Known deviations (open bugs)

The built site breaks the rules above in these places. Each one is a bug to fix in the code. None of them is a pattern to copy.
- **Off-ramp title sizes.** Card and list h3 titles set their own sizes. Post-card titles render 32 / 24px featured and 24 / 17.6px regular. Journal item titles render 24px, Library item titles 15.2px and the lightbox metadata title 16px. The lightbox caption title is an `h2` sized locally to 1.05rem, which is 16.8px (`_photography.lightbox.shell.scss`; `T06`). It is the one h2 off the ramp.
- **Below the 0.75rem floor.** The lightbox metadata labels (`_photography.lightbox.metadata.scss`; `T05`) and book detail labels (`library/books/_slug.scss`) are declared at 0.72rem.
- **Declared weight 300.** Many route styles still declare `font-weight: 300` (page-hero title and lead, card descriptions, footer copy, newsletter and library text, lightbox text). Schibsted's variable axis clamps it to 400, so nothing renders thin, but the declarations are dead and should read 400.

## Layout

### One content edge

- Header, main and footer share one container: `inline-size: min(100%, var(--layout-max-width))`, centered, inline padding `--gutter` (`BaseLayout.scss:38-44`).
- **`--gutter: clamp(1rem, 3vw, 2rem)` is the one inline inset** (`v2-tokens.scss:44-46`). Nothing inside the container adds its own inline padding. Below 48rem, section padding is zeroed so content uses the container width (`global.scss:81-92`).
- Result: brand, page H1 and footer copy share the same x on every route. That is 152px at 1440 and 16px at 390 (`C26`). A new section that starts anywhere else is a bug.
- `--layout-max-width: 75rem` sets the page measure. `--content-max: 60rem` is the shared hero/section measure (`v2-tokens.scss:41-42`). `--prose-max-width: 60ch` sets reading width.
- No route scrolls horizontally at either width (`C36`).

### Header

- **There is one solid row: brand · nav · theme toggle** (`BaseLayout.astro:206-230`, `BaseLayout.scss:46-64`).
- It is sticky at `top: 0` with a `--bg` ground and a 1px `--line` bottom hairline. There is no transparency, no backdrop blur, no overlay mode and no scroll-aware state.
- It is 61px tall on every route, theme and width when JS is enabled (`C25`); when JS is disabled at `<= 44rem`, the wrapped link row grows the header (97px at 704px, 145px at 390px and 320px). `--header-h` (fallback 61px, measured by ResizeObserver) feeds `scroll-padding-block-start` so anchor jumps clear the bar, and it feeds the home hero height (`BaseLayout.scss:1-10`).
- Nav labels are Home, Journal, Notes, Gallery, Library, Resume, About, from one `NAV_LINKS` list (`src/config/site.ts:14-22`; `C27`). The active link gets `aria-current="page"`, `--text`, a 6% ink wash and a 2px `--accent-start` underline on desktop (`BaseLayout.scss:327-341`), or a 3px `--accent-start` left bar and italic "Current" label inside the mobile dropdown panel.
- At `<= 44rem` (704px, safely above the ~647px 7-link overflow width), the bar shows the brand, a bordered Menu/Close toggle, and the theme toggle; the 7 links live in a full-width `--bg-soft` dropdown panel directly under the bar with a quiet `--bg-deep` scrim below it. When JS is disabled (`scripting: none`), the toggle is hidden and the links wrap to a second row so all routes stay reachable. The page itself never widens.
- The theme toggle is a 2.25rem round button inside the bar (`BaseLayout.scss:91-109`). There is no floating toggle.
- Theme flips are atomic: `html[data-theme-switching]` suspends all transitions for two frames (`BaseLayout.scss:198-205`), so text never shows on the wrong-polarity surface mid-flip.

### Home: the Index hero

Sources: `src/pages/_home/home.astro:26-124` and `src/pages/_home/_home.scss:1-197`.

1. **The sentence is the hero.** An `h1`: "**Ritik Patni** builds thoughtful product surfaces — *and documents nature up close, one frame at a time.*" (`C28`). It is set at `--fs-display` with max 22ch. The name is weight 500 and the second clause is italic in `--accent-text` (`C21`, `C11`).
2. **The ledger is the doors.** A ruled row of links: Notes · *n* posts, Gallery · *n* frames, Library · *n* books, About →. **Every count is computed at build time** from the same data the destination page lists: non-draft blog plus newsletter entries, the gallery manifest length, and non-draft books (`home.astro:26-33`). It currently renders 66 / 39 / 86 (`C29`). Never type a count in by hand.
3. **The contact sheet closes the hero.** A `--bg-deep` band with a top hairline paints edge to edge via `border-image` outset, which adds no page scroll (`_home.scss:84-87`). Inside it:
   - an italic label, "Contact sheet · top frames";
   - a row of the **8 most recent frames by date** (ties keep manifest order; `home.astro:42-50`), at one shared height and natural aspect ratios, 4px radius, all `loading="lazy"`. The height is `clamp(8.5rem, 22svh, 13rem)` (208px cap) on desktop and 11rem (176px) at ≤48rem (`C30`). The row scrolls and scroll-snaps inside the content column and fades at its right edge;
   - **Journal-style captions** under each frame: the frame title in Schibsted Grotesk 0.95rem/500, then one italic exposure line, `aperture · shutter · ISO`, taken from the frame's own EXIF. Missing fields are dropped, and a frame with no EXIF shows only its title (`home.astro:35-40`);
   - **Clicking a frame opens the gallery viewer right on home**, paging through the strip's 8 frames (`#<slug>` in the URL; Close or Back leaves the visitor on home). The visitor only goes to `/photography` by choosing to: the nav, the ledger, or "Open the gallery →". Each frame's href, `/photography#<slug>`, is the fallback for new tabs and no-JS;
   - **"Open the gallery →"**, the closing link under the row on the right, in the italic label style, sentence case.
4. The hero's **minimum** height is `100svh − --header-h` (`_home.scss:11`). It grows with its content: at 1440×900 it measures 922px against an 839px minimum, and at 390×844 it measures 841px against 783px. On both, the bottom of the strip (about 60–80px) falls below the fold (`G15`). Below the hero, "Latest posts" uses the shared section header: an italic rust kicker plus an h2 on the ramp.

### Gallery: the contact sheet

Sources: `src/pages/photography/index.astro`, `_photography.scss:1-223` and the lightbox in `_PhotographyLightbox.astro` with `_photography.lightbox.shell.scss` and `_photography.lightbox.metadata.scss`.

- **Justified rows.** Each frame is `flex: <aspect> 1 calc(<aspect> × --sheet-row-h)`, so every frame in a row shares one height at its natural shape. An `::after` filler stops the last row from stretching (`_photography.scss:80-99`). The row-height basis is `clamp(10rem, 17vw, 15rem)`, or 9rem at ≤48rem.
- Frames are 4px radius on a `--bg-deep` well. Hover shows a 1px `--accent-start` outline at 3px offset (`_photography.scss:105-120`). The frame itself is the lightbox trigger, and there is no separate icon button (`C31`). Each `figure` is a `.card-link`, so keyboard focus draws the 2px `--accent` ring around the whole frame and its caption, not around the button (`field-notes.scss:107-115`; `T09`).
- Captions use the same language as the home strip: a Schibsted title, then an italic exposure line, never uppercased.
- A **ruled italic index** sits at the top: a sentence-case 0.8rem row of rust jump links with build-time counts ("39 frames · Birds 21 · …"). It has no tracking, because it is a nav row, not a label (`L04`). Each category section has a sentence-case h2 on the ramp and an italic meta line.
- `/photography` has no theme of its own. It resolves like every route: stored choice, then system preference, then light (`BaseLayout.astro:51-75`; `T08`, which supersedes `C32`).
- **The lightbox is an ink room** in both themes: a `::backdrop` of rgb(12 12 10 / 0.92) with an 8px blur (`_photography.lightbox.shell.scss:37-42`). A top bar on the right holds the counter chip and 44px round actions on the ink tag. Prev/next become tall edge click-zones on fine pointers (`:173-220`) and join the counter as one ‹ n / 39 › chip in the top bar on touch (`:222-263`). A bottom-left caption tag repeats the contact-sheet language (a Schibsted 1.05rem title over the italic exposure line, never uppercased; `:265-296`). The title is declared 500 but renders 400, because it is an `h2` and `:root h2` in `field-notes.scss` wins. Tapping the photo fades the actions, arrows and caption, but the counter stays (`:308-322`). "Show metadata" slides in a sheet: a 340px `--bg-soft` panel on the right on desktop, and a bottom sheet with 20px top corners at ≤48rem (`_photography.lightbox.metadata.scss:5-33`, `:51-74`; `T04`–`T06`).
- Never crop a frame to fit a grid, and never set text on a frame.

### Other pages

- **Page heroes** share one block: italic meta, an H1 at `--fs-h1`, and a lede in `--text-muted` (`page-hero.scss`). They also share one block rhythm. Landing and listing pages (`/blog`, `/coding`, `/library`, `/photography`, `/about`) use their dedicated redesign layouts or `page-hero--standard` (`field-notes.scss:43-45`; `T10`). `/newsletter` redirects to `/archive?type=newsletter`, `/resources` redirects to `/bookmarks`, listing routes (`/archive`, `/tags`, `/tags/[tag]`, `/bookmarks`, `/subscribe`, `/search`) share `src/styles/_listing.scss`, and small pages (`/now`, `/ai`, `/colophon`, `/socials`, `/uses`, `404`) share `src/styles/_small-pages.scss` with the compact footer. Detail pages (post, newsletter issue, resource entry) use `.post-reading` / `.slug-prose`.
- **Cards and lists** are flat. There is no box, no left rule, no radius and no shadow, only a top hairline and whitespace (`field-notes.scss:56-77`; `C33`). A ruled row always insets its content from its hairline: `border-top: 1px solid var(--line)` with a `padding: <top> 0` shorthand. The inset is 1rem for list rows (`.coding__item`) and 1.5rem for cards and sections. Text never sits flush against a hairline (`L06`).
- **Clickable cards.** Five card families carry `.card-link`: `.post-card` (home), `.blog-card`, `.coding__item`, `.library__item` and `.library__note-item`. Their one title link stretches over the whole card with an inset-0 `::after`, so the whole card is the hit area, while other links inside it stay clickable on top (`field-notes.scss:79-105`). Hover is colour only. The top hairline turns `--accent-start` mixed 55% into `--line`, and a 14% `--accent-wash` tint fills the card. Nothing moves: the card box shifts 0px in both themes (`:117-135`; `T01`). The featured post has no hairline, so it shows only the wash. About cards are not links and have no hover state.
- **Book covers** on the library shelf keep a 1px `--line` border at 4px radius. On card hover the border turns `--accent-start` mixed 45% into `--line`. There is no lift, scale or shadow, and the cover moves 0px (`library/_library.scss:146-159`; `T03`).
- **404.** Unknown URLs return HTTP 404 with `src/pages/404.astro` (`src/styles/_small-pages.scss` + `src/pages/_404.scss`): shared small-page header, a theme-aware framed Red-Headed Vulture drawing (`/artwork/vulture-dark-red.svg` and `/artwork/vulture-light-red.svg`), and three ruled doors (Home, Notes, Gallery). It is `noindex, follow` with no canonical (`BaseLayout.astro:166`; `C34`, `G25`).
- **Icons, manifest and Open Graph share images.** Generated via `scripts/generate-favicons.mjs` into `public/` using Favicon A (bracket-free Red-Headed Vulture silhouette with pink-red head and neck): adaptive `favicon.svg` (`#E8DACF` light / `#11150F` dark ground), `favicon.ico` (16x16 + 32x32), `favicon-16x16.png`, `favicon-32x32.png`, opaque `#11150F` `apple-touch-icon.png` (180x180), `icon-192.png`, `icon-512.png`, `icon-maskable-512.png` (80% safe circle), and unified `site.webmanifest` (`theme_color` and `background_color` `#11150F`). `BaseLayout.astro` links those assets and routes pages to 1200x630 PNG share cards under `src/pages/og/**` (`home`, `default` with lighter/larger centered vulture, `notes`, `resume`, `library`, `gallery`, `blog/[slug]`, `newsletter/[slug]`, `library/[slug]`) rendered with self-hosted `EB Garamond`, `Schibsted Grotesk`, `IBM Plex Mono`, and `Tiro Devanagari Hindi` TTFs in `src/assets/og-fonts/` (verified by `scripts/icons-og.test.mjs`).
- **Resume (`/resume`).** Single-column reverse-chronological layout rendered from `src/content/resume/resume.md` (`src/pages/resume/index.astro`, `_resume.scss`), spanning the full shared container (no 840px cap; rules, download button and dates end on the header's right edge) with no nav link. **Measure exception:** reading blocks (`summary`, entry descriptions, bullet and project `ul`s, and desktop skill items) cap at `58ch` from `48rem` up (an exception to `--prose-max-width`, matching the unhinted comp measure of `~567.3px` where `1ch = 9.781px` in Schibsted Grotesk v1.100; self-hosted and Google Fonts share identical glyph widths, while Linux font hinting rounds `1ch` to `10.000px`, so PDF generation and render checks run with `--font-render-hinting=none`). **Heading exception:** `h1` 52/44/38/34px at weight 400 and `h2` 26/24/22/21px at weight 450 across desktop/tablet/mobile/narrow tiers. **Breakpoint exception:** adds `64rem` and `22.5rem` alongside `48rem` using range syntax (`width < 48rem`), so exactly 768px renders as tablet. **Links:** all five company names are plain bold (`700`) and never underlined; links use `0.09em` underline thickness at `0.22em` offset (`0.3em` hover) and `3px` `:focus-visible` outline offset. **Print:** scoped `src/pages/resume/_resume.print.scss` (`@page` A4 portrait, `44px 52px` margins, `12px` minimum text, forced-light print-theme tokens, one A4 page) drives the committed PDF (`public/ritik-patni-resume.pdf`) generated via `npm run build && npm run resume:pdf` and verified for staleness in `npm run qa:site`.

### URLs

- **Canonical URLs are slashless.** `trailingSlash: 'never'` plus `build.format: 'file'` (`astro.config.mjs:6-11`) emit `/about.html`, which Cloudflare Pages serves at `/about`. `/about/` and `/about.html` 308 to `/about`, and every canonical has no trailing slash (`C35`).
- Internal links are always written slashless (`/blog`, `/about#connect`).
- `/contact` is a `noindex` redirect stub to `/about#connect`, and it is not listed in the sitemap (`src/pages/sitemap.xml.ts:24`; `G26`).

### Breakpoint

The main layout breakpoint is `48rem`. At or below it: the display statement switches to `--fs-display-sm`, nav links tighten, the strip height becomes 176px, the gallery row basis becomes 9rem, and section inline padding is zeroed. The header nav collapses to the Menu toggle and dropdown panel at `44rem` (704px), keeping a safety margin above the measured ~647px 7-link overflow threshold.

## Elevation and depth

The page is flat. Depth comes from tonal layering (`--bg` → `--bg-soft` → `--bg-deep`) and 1px hairlines, not shadows.
- Cards, list items, the header and heroes carry **no shadow**.
- Shadows exist only on layers that genuinely float above the page: the lightbox metadata sheet (`0 20px 60px` at 55% black, `_photography.lightbox.metadata.scss:16`; `0 -16px 50px` as the ≤48rem bottom sheet, `:66`), the gallery loading-status pill (`_photography.scss:176`) and the lightbox action tooltips (`_photography.scss:201`). The rest of the lightbox chrome (counter, actions, caption tag) has no shadow. It reads against the ink backdrop by tone alone (`T04`).
- Book covers on the shelf get no shadow and no lift, only an accent border on hover (`T03`). The book detail page keeps a flat rust offset behind its cover (`library/books/_slug.scss:25`).
- Page-hero glow is capped by the Whisper Rule (0.04–0.05).

## Shapes

- **Radii come from three tokens: 4px `--radius-sm`, 6px `--radius-md`, 999px `--radius-round`** (`v2-tokens.scss:36-38`).
  - 4px: photographs (strip, gallery, covers) and inline code.
  - 6px: nav links and surface primitives (`--surface-radius`).
  - 999px: the theme toggle and pills only, never containers.
- Cards and list rows are **0** (`field-notes.scss:69`).
- Borders are 1px `--line` everywhere. Accent borders appear only as hover and focus states.
- There are no clipped corners and no blob geometry. Photographs keep their native aspect ratio.

## Components

### Theme toggle
A round 2.25rem button in the header bar with a `--bg-soft` ground and a 45% `--text` border, which turns `--accent-start` on hover. `aria-pressed` reflects state. The stored key is `rp-theme`.

### Nav link
Schibsted Grotesk 0.875rem in `--text-muted`, 6px radius, and a 4% `--text` wash on hover. The active link gets `--text`, a 6% wash and a 2px rust underline.

### Ledger link
Schibsted Grotesk 1rem in `--text` with a 1px `--line` underline that turns `--accent-start` on hover, while the label turns `--accent-text`. The count is Newsreader italic 0.94rem in `--text-muted`.

### Contact-sheet frame (home strip and gallery)
A natural-ratio image at 4px radius, with a transparent 1px outline at 3px offset that turns rust on hover. Keyboard focus shows the standard 2px ring. On the home strip it wraps the link, and in the gallery it wraps the whole figure, frame and caption together, through `.card-link` (`T09`). The caption is a Schibsted title plus an italic exposure line in `--text-muted`.

### Section header
A sentence-case Newsreader italic kicker in `--accent-text` (0.94rem, no tracking), then an h2 on the ramp, on the shared left edge.

Kickers belong to sections below the hero only, such as home "Latest posts". **Page heroes have no eyebrow.** A hero is the H1 and its lede, plus `page-hero__meta` on detail pages. The impeccable fix round removed two hero eyebrow chips: the `/uses` "WORKBENCH / FIELD KIT" chip, which also carried a 2px left rule (the side-tab finding), and the 404 "404 · page not found" chip, which repeated the H1. Removal won over restyling because no other listing hero (`/blog`, `/coding`, `/photography`, `/library`) has one. Every listing hero now opens the same way (`L05`).

### Focus
Every link and button shows a 2px `--accent` outline with a `--size-1` offset on `:focus-visible` (`BaseLayout.scss:15-18`). Inside a `.card-link`, the title link drops its own outline and the same ring is drawn around the whole card instead (`field-notes.scss:107-115`; `T02`). On the scrolling library shelf, the ring is inset so it isn't clipped (`library/_library.scss:171-174`).

## Motion

- The tokens are `--ease-out` `cubic-bezier(.22,1,.36,1)`, `--ease-soft` `cubic-bezier(.4,0,.2,1)`, `--dur-fast` 160ms, `--dur-base` 240ms and `--dur-slow` 360ms (`v2-transitions.scss:7-11`).
- Under `prefers-reduced-motion: reduce`, every duration collapses to 0.01ms (`v2-transitions.scss:76-81`), and smooth scrolling is only enabled for `no-preference` (`global.scss:41-45`).
- The mobile nav dropdown panel transitions `opacity`, `transform` (`translateY(-6px)` to `none`), and `visibility` over `--dur-fast` (160ms) `--ease-out` on open and a documented literal `120ms` `--ease-out` on close (asymmetric exit without adding a new duration token to `v2-transitions.scss`). Under `prefers-reduced-motion: reduce`, the mobile nav region disables transitions and translation (`transition: none; transform: none`).
- Interaction motion is mostly colour, border and outline transitions. Cards never move on hover (`T01`). There are three page-level exceptions. `main` plays a one-off `content-rise` entrance on every page load: it fades in from 10px below over `--dur-slow` (`v2-transitions.scss:67-74`; `G18`). The theme toggle presses to `scale(0.92)` (`:62-64`). Lightbox tooltips lift 0.25rem on reveal (`_photography.scss:205-214`). Nothing autoplays, and reduced motion collapses all three (`G19`).
- Inside the lightbox, the photo follows a drag and settles with a 220ms `--ease-out`-shaped transform (`_photography.lightbox.shell.scss:77-79`). The chrome fades over 240ms when the photo is tapped (`:313`), and the metadata sheet slides in over 240ms (`_photography.lightbox.metadata.scss:20-31`). Under reduced motion, all of these compute to a 0.01ms duration (`T07`).

## Do's and don'ts

### Do
- **Do** take every colour, size and font from `v2-tokens.scss`. If something you need is missing, add a token there first.
- **Do** keep the hierarchy dim < muted < text and the 4.6:1 floor in both themes. Re-measure when you touch a grey.
- **Do** use `--accent-text` for rust text and `--accent-start` for rust strokes.
- **Do** start every section on the shared content edge (`--gutter` inside the container).
- **Do** compute every count from the collection or manifest the linked page renders.
- **Do** caption photographs with their real title and EXIF, and drop missing fields.
- **Do** keep functional text at or above 0.75rem, and use tabular figures for data.
- **Do** write internal URLs slashless.

### Don't
- **Don't** reintroduce personas, a persona switch, or a second accent hue.
- **Don't** set an h2 size in a route stylesheet, or a font size off the ramp.
- **Don't** load or reference a family other than Schibsted Grotesk and Newsreader (italic only), or a weight outside the requested faces.
- **Don't** put text on a photograph, crop a frame to fit a grid, or bleed an image to the viewport edge.
- **Don't** make the header transparent, blurred, two-row or scroll-aware.
- **Don't** box, left-rule, round or shadow a card, and don't put a left rule on a label or eyebrow.
- **Don't** put an eyebrow chip above a page-hero H1.
- **Don't** set text in all caps (`text-transform: uppercase` or typed caps) for labels, kickers, eyebrows, dates or tags.
- **Don't** track running text, nav rows or labels.
- **Don't** use a monospace face outside code.
- **Don't** let a gradient exceed a whisper, and never use gradient text.
- **Don't** fabricate content, counts, testimonials or EXIF. The archive is real or it doesn't ship.
