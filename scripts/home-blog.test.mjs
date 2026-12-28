import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import { pickFeaturedPost } from "../src/utils/featuredPost.ts";
import { formatDisplayDate } from "../src/utils/date.ts";
import { stripHtmlTags as stripTags } from "./lib/library-snapshot.mjs";

const rootDir = process.cwd();
const distDir = join(rootDir, "dist");

const DISPLAY_DATE_RE = /^\d{2} [A-Z][a-z]{2} \d{4}$/;

test("pickFeaturedPost picks explicit featured: true post over newer posts, else newest", () => {
  const olderFeatured = {
    slug: "older-featured",
    date: new Date("2026-08-07"),
    featured: true,
  };
  const newerRegular = {
    slug: "newer-regular",
    date: new Date("2026-12-14"),
  };
  const oldestRegular = {
    slug: "oldest-regular",
    date: new Date("2021-06-03"),
  };

  assert.equal(
    pickFeaturedPost([newerRegular, olderFeatured, oldestRegular])?.slug,
    "older-featured",
    "When a post has featured: true, it must lead even when newer posts exist",
  );

  assert.equal(
    pickFeaturedPost([oldestRegular, newerRegular])?.slug,
    "newer-regular",
    "When no post has featured: true, the newest post must lead",
  );

  assert.equal(pickFeaturedPost([]), null);
});

test("formatDisplayDate always produces DD Mon YYYY", () => {
  assert.match(formatDisplayDate("2026-08-07"), DISPLAY_DATE_RE);
  assert.equal(formatDisplayDate("2026-08-07"), "07 Aug 2026");
  assert.equal(formatDisplayDate("2026-09-01"), "01 Sep 2026");
  assert.equal(formatDisplayDate("2025-04-18"), "18 Apr 2025");
});

test("Home page has approved headline, vulture artwork, featured essay, clean dates, and no middot or em-dash separators", async () => {
  const html = await readFile(join(distDir, "index.html"), "utf8");
  const mainMatch = html.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i);
  assert.ok(mainMatch, "Expected <main> in dist/index.html");
  const mainHtml = mainMatch[1];
  const mainText = stripTags(mainHtml);

  const h1Match = mainHtml.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i);
  assert.ok(h1Match, "Expected <h1> on Home");
  assert.equal(
    stripTags(h1Match[1]),
    "I build thoughtful product surfaces and document nature up close, one frame at a time.",
  );
  assert.match(
    html,
    /<meta\b[^>]*name=["']description["'][^>]*content=["']I build thoughtful product surfaces and document nature up close, one frame at a time\.["']/i,
    "Home meta description must keep 'thoughtful'",
  );
  assert.match(
    html,
    /<meta\b[^>]*property=["']og:description["'][^>]*content=["']I build thoughtful product surfaces and document nature up close, one frame at a time\.["']/i,
    "Home og:description must keep 'thoughtful'",
  );
  const homeOgSrc = await readFile(join(rootDir, "src/pages/og/home.png.ts"), "utf8");
  assert.ok(
    homeOgSrc.includes("I build thoughtful product surfaces"),
    "Home OG card must keep 'thoughtful'",
  );
  assert.ok(
    mainText.includes("building web experiences and sharing field notes"),
    "Home About band must say 'building web experiences and sharing field notes'",
  );
  assert.ok(
    !mainText.includes("building thoughtful web experiences"),
    "Home About band must not say 'building thoughtful web experiences'",
  );

  assert.ok(
    mainHtml.includes("/artwork/vulture-dark-red.svg") &&
      mainHtml.includes("/artwork/vulture-light-red.svg"),
    "Home hero must reference both pink-red vulture artwork SVGs",
  );
  assert.ok(
    !/<link\b[^>]*vulture-(?:light|dark)-red\.svg[^>]*prefers-color-scheme/i.test(html),
    "Home must not preload vulture SVGs via prefers-color-scheme media queries (must respect saved theme)",
  );
  assert.ok(!mainHtml.includes("doop.design"), "Home must never reference external doop.design assets");

  assert.ok(mainText.includes("From the contact sheet"), "Home must include contact sheet section");
  assert.ok(mainText.includes("Open the gallery"), "Home must include 'Open the gallery' CTA");
  assert.ok(mainText.includes("Latest notes"), "Home must include 'Latest notes' section");
  assert.ok(mainText.includes("Featured essay"), "Home must show 'Featured essay' label");
  assert.ok(
    mainText.includes("Building Quality-Gated AI Code Review Loops"),
    "Home must feature the post marked featured: true",
  );
  assert.ok(mainText.includes("All notes"), "Home must include 'All notes' CTA");
  assert.ok(mainText.includes("Library"), "Home must include 'Library' section");
  assert.ok(mainText.includes("Open library"), "Home must include 'Open library' CTA");

  // Plate book must not duplicate as a row in the Home Library index list
  const plateTitleMatch = mainHtml.match(
    /<h3\b[^>]*class=["'][^"']*\bhome-book-plate__title\b[^"']*["'][^>]*>([\s\S]*?)<\/h3>/i,
  );
  const rowTitleMatches = [
    ...mainHtml.matchAll(
      /<h3\b[^>]*class=["'][^"']*\bhome-library-row__title\b[^"']*["'][^>]*>([\s\S]*?)<\/h3>/gi,
    ),
  ].map((m) => stripTags(m[1]));
  assert.ok(plateTitleMatch, "Home Library plate must render a book title");
  assert.equal(rowTitleMatches.length, 5, "Home Library index must render 5 rows");
  assert.ok(
    !rowTitleMatches.includes(stripTags(plateTitleMatch[1])),
    `Home Library plate book '${stripTags(plateTitleMatch[1])}' must not duplicate in the index list`,
  );

  const homeSiteCopyText = stripTags(
    mainHtml
      .replace(/<div\b[^>]*class=["'][^"']*\bhome-book-plate__caption\b[^"']*["'][^>]*>[\s\S]*?<\/div>/gi, " ")
      .replace(/<h3\b[^>]*class=["'][^"']*\bhome-library-row__title\b[^"']*["'][^>]*>[\s\S]*?<\/h3>/gi, " ")
      .replace(/<p\b[^>]*class=["'][^"']*\bhome-library-row__meta\b[^"']*["'][^>]*>[\s\S]*?<\/p>/gi, " "),
  );
  assert.ok(!homeSiteCopyText.includes("·"), "Home site copy must not contain '·' separators");
  assert.ok(!homeSiteCopyText.includes("—"), "Home site copy must not contain em dashes");
  assert.ok(!/2026\s*·\s*Week/i.test(mainText), "Home weekly titles must not use '2026 · Week'");
  assert.match(mainText, /\bWeek 51, 2026\b/, "Home must render weekly titles as 'Week NN, YYYY'");

  // Home hero must not render the full-width horizontal guide line at y=718 above the next section's border
  const guidesSvg =
    mainHtml.match(/<svg\b[^>]*class=["'][^"']*\bhome-hero__guides\b[^"']*["'][^>]*>[\s\S]*?<\/svg>/i)?.[0] ?? "";
  assert.ok(guidesSvg, "Expected home hero guides SVG");
  assert.doesNotMatch(
    guidesSvg,
    /<line\b[^>]*\by1=["']718["'][^>]*\by2=["']718["'][^>]*>/i,
    "Home hero guides SVG must not include horizontal guide line at y=718",
  );
  assert.match(mainHtml, /class=["'][^"']*\bhome-band--gallery\b[^"']*["']/i, "Home must keep gallery section border");
  assert.match(mainHtml, /class=["'][^"']*\bhome-node\b[^"']*["']/i, "Home must keep section border center dot");

  const times = [...mainHtml.matchAll(/<time\b[^>]*>([\s\S]*?)<\/time>/gi)].map((m) =>
    stripTags(m[1]),
  );
  assert.ok(times.length >= 6, `Expected at least 6 formatted dates on Home, found ${times.length}`);
  for (const label of times) {
    assert.match(label, DISPLAY_DATE_RE, `Home date '${label}' must match DD Mon YYYY`);
  }
});

test("Blog list has filters, featured essay under All only, 'Show all notes', clean weekly titles, and DD Mon YYYY dates", async () => {
  const html = await readFile(join(distDir, "blog.html"), "utf8");
  const mainMatch = html.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i);
  assert.ok(mainMatch, "Expected <main> in dist/blog.html");
  const mainHtml = mainMatch[1];
  const mainText = stripTags(mainHtml);

  // Real ?category= links for all four filters
  assert.match(mainHtml, /href=["']\/blog["'][^>]*data-blog-filter=["']all["']|data-blog-filter=["']all["'][^>]*href=["']\/blog["']/i);
  for (const cat of ["blog", "reading", "newsletter"]) {
    assert.match(
      mainHtml,
      new RegExp(`href=["']/blog\\?category=${cat}["']`, "i"),
      `Filter link for ${cat} must be a real ?category=${cat} link`,
    );
  }

  // No second search link inside blog filters (decided 24 Dec 2026)
  const filterBarMatch = mainHtml.match(/<div\b[^>]*class=["'][^"']*\bblog-filters\b[^"']*["'][^>]*>([\s\S]*?)<\/div>/i);
  assert.ok(filterBarMatch, "Expected .blog-filters bar on /blog");
  assert.ok(
    !/href=["']\/search["']/i.test(filterBarMatch[1]),
    "Blog filter bar must not include a second Search link",
  );

  // Featured essay block with data-blog-featured so filters hide it outside All
  assert.match(mainHtml, /data-blog-featured\b/i, "Blog list must mark featured essay with data-blog-featured");
  assert.ok(mainText.includes("Featured essay"), "Blog list must label the featured essay");
  assert.ok(
    mainText.includes("Building Quality-Gated AI Code Review Loops"),
    "Featured essay on /blog must be the post marked featured: true",
  );

  // Empty filter state CTA wording
  assert.ok(mainText.includes("Show all notes"), "Blog empty filter state must include 'Show all notes'");

  // Weekly titles formatted as "Week NN, YYYY" with no "·"
  assert.ok(!/2026\s*·\s*Week/i.test(mainText), "Blog list must not contain '2026 · Week' titles");
  assert.match(mainText, /\bWeek 51, 2026\b/, "Blog list must display 'Week 51, 2026'");
  assert.match(mainText, /\bWeek 46, 2026\b/, "Blog list must display 'Week 46, 2026'");

  // All <time> elements in /blog match DD Mon YYYY
  const times = [...mainHtml.matchAll(/<time\b[^>]*>([\s\S]*?)<\/time>/gi)].map((m) =>
    stripTags(m[1]),
  );
  assert.ok(times.length >= 10, `Expected at least 10 dates on /blog, found ${times.length}`);
  for (const label of times) {
    assert.match(label, DISPLAY_DATE_RE, `Blog list date '${label}' must match DD Mon YYYY`);
  }

  // Title glide hook on list links
  assert.match(
    mainHtml,
    /data-post-title-slug=["']building-quality-gated-ai-code-review-loops["']/i,
    "Blog list links must carry data-post-title-slug for title glide",
  );
});

test("Blog post has 660px prose column, dark sideways-scrolling code, table scroll cue, diagram zoom dialog, 'All notes' link, and title glide hook", async () => {
  const postPath = join(distDir, "blog", "building-quality-gated-ai-code-review-loops.html");
  assert.ok(existsSync(postPath), "Expected built blog post HTML");
  const html = await readFile(postPath, "utf8");
  const mainMatch = html.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i);
  assert.ok(mainMatch, "Expected <main> in post HTML");
  const mainHtml = mainMatch[1];
  const mainText = stripTags(mainHtml);

  assert.match(
    mainHtml,
    /<h1\b[^>]*data-post-title-slug=["']building-quality-gated-ai-code-review-loops["']/i,
    "Post <h1> must carry data-post-title-slug for title glide",
  );

  // Code blocks scroll sideways (no inline pre-wrap from Shiki) and stay dark (#011627)
  const preTags = mainHtml.match(/<pre\b[^>]*>/gi) ?? [];
  assert.ok(preTags.length >= 3, "Expected code blocks in AI review post");
  for (const pre of preTags) {
    assert.ok(!/white-space:\s*pre-wrap/i.test(pre), `Code block must scroll sideways, not pre-wrap: ${pre}`);
    assert.match(pre, /#011627/i, `Code block must use dark Night Owl background: ${pre}`);
  }

  // Table scroll cue present in static markup
  assert.match(mainHtml, /table-scroll-wrap/i, "Post tables must be wrapped in .table-scroll-wrap");
  assert.match(mainHtml, /Scroll sideways/i, "Post tables must include 'Scroll sideways' cue");

  // Diagram zoom dialog & no-JS hidden zoom button with magnifier icon present
  assert.match(mainHtml, /<dialog\b[^>]*data-diagram-lightbox\b/i, "Post must include diagram zoom dialog");
  assert.match(
    mainHtml,
    /<button\b[^>]*data-diagram-zoom-trigger\b[^>]*\bhidden\b[^>]*>[\s\S]*?<svg\b/i,
    "Diagram zoom button must be hidden in static HTML (no-JS safe) and include magnifier SVG",
  );

  // Back link wording
  assert.match(
    mainHtml,
    /<a\b[^>]*href=["']\/blog["'][^>]*>[\s\S]*?All notes[\s\S]*?<\/a>/i,
    "Post footer must include 'All notes' link back to /blog",
  );

  // Dates on post match DD Mon YYYY
  const times = [...mainHtml.matchAll(/<time\b[^>]*>([\s\S]*?)<\/time>/gi)].map((m) =>
    stripTags(m[1]),
  );
  assert.ok(times.length >= 1, "Expected publish date <time> on post");
  for (const label of times) {
    assert.match(label, DISPLAY_DATE_RE, `Post date '${label}' must match DD Mon YYYY`);
  }

  assert.ok(!mainText.includes("·"), "Post chrome must not contain '·' separators");
});

test("M1: floating like heart fill preserves scaleY progress under prefers-reduced-motion: reduce while disabling transitions", async () => {
  const astroDir = join(distDir, "_astro");
  const cssFiles = (await readdir(astroDir)).filter((f) => f.endsWith(".css"));
  const postHtml = await readFile(
    join(distDir, "blog", "building-quality-gated-ai-code-review-loops.html"),
    "utf8",
  );
  const inlineCss = [...postHtml.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)]
    .map((m) => m[1])
    .join("\n");
  const allCss = [
    ...(await Promise.all(cssFiles.map((f) => readFile(join(astroDir, f), "utf8")))),
    inlineCss,
  ].join("\n");

  const reduceBlocks = [
    ...allCss.matchAll(
      /@media\s*\(\s*prefers-reduced-motion\s*:\s*reduce\s*\)\s*\{((?:[^{}]|\{[^{}]*\})*)\}/gi,
    ),
  ].map((m) => m[1]);
  assert.ok(reduceBlocks.length > 0, "Expected reduced-motion media blocks in built CSS");

  const fillRules = [];
  for (const block of reduceBlocks) {
    for (const rule of block.matchAll(/([^{}]+)\{([^{}]+)\}/g)) {
      const selector = rule[1];
      const decls = rule[2];
      if (selector.includes(".floating-like__fill-window")) {
        fillRules.push({ selector: selector.trim(), decls: decls.trim() });
      }
    }
  }

  assert.ok(
    fillRules.length > 0,
    "Expected .floating-like__fill-window rule in @media (prefers-reduced-motion: reduce)",
  );
  for (const rule of fillRules) {
    assert.doesNotMatch(
      rule.decls,
      /\btransform\s*:\s*none\b/i,
      `M1: reduced-motion block must not reset transform on .floating-like__fill-window (${rule.selector} { ${rule.decls} })`,
    );
  }
  assert.ok(
    fillRules.some((rule) => /\btransition\s*:\s*none\b/i.test(rule.decls)),
    "M1: reduced-motion block must keep transition: none on .floating-like__fill-window",
  );
});

test("M4: Blog filter script allows modified/middle clicks and skips history push on active filter", async () => {
  const html = await readFile(join(distDir, "blog.html"), "utf8");
  const scripts = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)].map((m) => m[1]);
  const blogScript = scripts.find((s) => s.includes("data-blog-filter"));
  assert.ok(blogScript, "Expected inline blog filter script in dist/blog.html");

  const filterBlock =
    blogScript.match(
      /filters\.forEach\(\(filter\)\s*=>\s*\{\s*filter\.addEventListener\([\s\S]*?\}\s*\)\s*;/,
    )?.[0] ?? "";
  assert.ok(filterBlock, "Expected filters.forEach click handler block");
  assert.match(filterBlock, /event\.metaKey/, "Blog filter must allow Cmd-click");
  assert.match(filterBlock, /event\.ctrlKey/, "Blog filter must allow Ctrl-click");
  assert.match(filterBlock, /event\.shiftKey/, "Blog filter must allow Shift-click");
  assert.match(filterBlock, /event\.altKey/, "Blog filter must allow Alt-click");
  assert.match(filterBlock, /event\.button\s*!==\s*0/, "Blog filter must allow middle-click");
  assert.match(
    filterBlock,
    /filter\.hasAttribute\(\s*["']aria-current["']\s*\)/,
    "Blog filter must not add history when clicking the active filter",
  );
});

test("B2: Blog post desktop overhang caps inline-size to viewport minus gutters instead of max-inline-size: none", async () => {
  const astroDir = join(distDir, "_astro");
  const cssFiles = (await readdir(astroDir)).filter((f) => f.endsWith(".css"));
  const allCss = (
    await Promise.all(cssFiles.map((f) => readFile(join(astroDir, f), "utf8")))
  ).join("\n");

  const desktopBlocks = [
    ...allCss.matchAll(
      /@media\s*\(\s*(?:min-width\s*:\s*56rem|width\s*>=\s*56rem)\s*\)\s*\{((?:[^{}]|\{[^{}]*\})*)\}/gi,
    ),
  ].map((m) => m[1]);
  const overhangRule = desktopBlocks
    .flatMap((b) => [...b.matchAll(/([^{}]+)\{([^{}]+)\}/g)])
    .find(([, sel]) => sel.includes(".slug-prose pre") && sel.includes(".table-scroll-wrap"));

  assert.ok(overhangRule, "Expected @media (min-width: 56rem) overhang rule for .slug-prose wide blocks");
  const decls = overhangRule[2];
  assert.doesNotMatch(
    decls,
    /\bmax-inline-size\s*:\s*none\b/i,
    `B2: overhang rule must not set max-inline-size: none (${decls})`,
  );
  assert.match(
    decls,
    /100vw[\s\S]*var\(--gutter\)/i,
    `B2: overhang rule must cap width to viewport minus gutters (${decls})`,
  );
});
