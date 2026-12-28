import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";

const rootDir = process.cwd();
const distDir = join(rootDir, "dist");

const stripTags = (html) =>
  html
    .replace(/<script\b[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&rsquo;|&#39;/g, "'")
    .replace(/&ldquo;|&rdquo;|&quot;/g, '"')
    .replace(/&rarr;/g, "→")
    .replace(/&darr;/g, "↓")
    .replace(/&copy;/g, "©")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const assertA11yBasics = (route, html) => {
  const mainCount = (html.match(/<main\b/gi) ?? []).length;
  assert.equal(mainCount, 1, `${route}: expected exactly one <main>, found ${mainCount}`);

  const h1Count = (html.match(/<h1\b/gi) ?? []).length;
  assert.equal(h1Count, 1, `${route}: expected exactly one <h1>, found ${h1Count}`);

  for (const tag of html.match(/<img\b[^>]*>/gi) ?? []) {
    assert.match(tag, /\balt=/i, `${route}: <img> missing alt attribute: ${tag}`);
  }

  for (const match of html.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/gi)) {
    const attrs = match[1];
    const text = stripTags(match[2]);
    const hasName =
      /\baria-label=/i.test(attrs) ||
      /\baria-labelledby=/i.test(attrs) ||
      text.length > 0;
    assert.ok(hasName, `${route}: button missing accessible name`);
  }

  const ids = new Set();
  for (const match of html.matchAll(/\bid=["']([^"']+)["']/gi)) {
    const id = match[1];
    assert.ok(!ids.has(id), `${route}: duplicate id "${id}"`);
    ids.add(id);
  }

  for (const match of html.matchAll(
    /\baria-(?:labelledby|describedby|controls|owns|flowto|errormessage)=["']([^"']+)["']/gi,
  )) {
    for (const id of match[1].split(/\s+/)) {
      if (id) {
        assert.ok(ids.has(id), `${route}: aria reference "${id}" does not resolve`);
      }
    }
  }
};

const EM_DASH = "\u2014";
const PHONE_RE = new RegExp(["t", "e", "l:"].join("") + "|\\x2b91|\\b\\d{10}\\b", "i");
const DATE_RE = /^\d{2} [A-Z][a-z]{2} \d{4}$/;

const assertCopyHygiene = (route, text, rawHtml) => {
  assert.ok(!text.includes(EM_DASH), `${route}: copy must not contain em dashes`);
  assert.ok(!text.includes("\u00b7"), `${route}: copy must not contain middot separators`);
  assert.doesNotMatch(text, /\bopen to work\b/i, `${route}: must not contain 'open to work'`);
  assert.doesNotMatch(rawHtml, PHONE_RE, `${route}: must not contain phone numbers`);
  assert.doesNotMatch(rawHtml, /doop\.design/i, `${route}: must not reference doop.design CDN`);

  const emails = rawHtml.match(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi) ?? [];
  for (const email of emails) {
    assert.equal(
      email.toLowerCase(),
      "hi@ritikpatni.me",
      `${route}: unexpected email address ${email}`,
    );
  }
};

const extractSection = (html, id) => {
  const re = new RegExp(
    `<section\\b[^>]*id=["']${id}["'][^>]*>([\\s\\S]*?)<\\/section>`,
    "i",
  );
  return html.match(re)?.[1] ?? "";
};

const extractTileTitles = (sectionHtml) =>
  [...sectionHtml.matchAll(/<h3\b[^>]*class=["'][^"']*tile-title[^"']*["'][^>]*>([\s\S]*?)<\/h3>/gi)].map(
    (m) => stripTags(m[1]),
  );

const extractTileDates = (sectionHtml) =>
  [...sectionHtml.matchAll(/<span\b[^>]*class=["'][^"']*tile-date[^"']*["'][^>]*>([\s\S]*?)<\/span>/gi)].map(
    (m) => stripTags(m[1]),
  );

test("/photography renders newest-first gallery, undated hawk-eagles last in Birds, lazy manifest, lightbox, and Instagram CTA", async () => {
  const photoPath = join(distDir, "photography.html");
  assert.ok(existsSync(photoPath), "Expected built dist/photography.html");
  const html = await readFile(photoPath, "utf8");
  const mainHtml = html.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i)?.[1] ?? "";
  const footerHtml = html.match(/<footer\b[^>]*>([\s\S]*?)<\/footer>/i)?.[1] ?? "";
  const mainText = stripTags(mainHtml);

  assert.match(
    mainHtml,
    /<section\b[^>]*class=["'][^"']*\bgal-hero\b[^"']*["'][^>]*aria-labelledby=["']gallery-heading["'][^>]*>/i,
    "/photography hero must keep aria-labelledby='gallery-heading'",
  );
  assert.doesNotMatch(
    mainHtml,
    /gal-hero__eyebrow/,
    "L17: /photography must drop the small eyebrow label repeating 'Gallery' above the h1",
  );
  const galHeroHtml =
    mainHtml.match(/<section\b[^>]*class=["'][^"']*\bgal-hero\b[^"']*["'][^>]*>([\s\S]*?)<\/section>/i)?.[1] ?? "";
  assert.match(
    galHeroHtml.trim(),
    /^<h1\b[^>]*id=["']gallery-heading["'][^>]*>\s*Gallery\s*<\/h1>/i,
    "L17: /photography hero must start directly with h1#gallery-heading",
  );
  assert.match(mainHtml, /<h1\b[^>]*>\s*Gallery\s*<\/h1>/i, "/photography must have h1 Gallery");
  assert.ok(
    mainText.includes("Field notes in frames. Wildlife, birds, and macro studies from recent sessions."),
    "/photography must include approved lead",
  );
  assert.ok(mainText.includes("30 frames"), "/photography must show 30 frames total");
  assert.ok(mainText.includes("Newest first"), "/photography must label order 'Newest first'");

  // Instagram CTA
  assert.ok(
    mainText.includes("More photos on Instagram"),
    "/photography must include 'More photos on Instagram' CTA",
  );
  assert.match(
    mainHtml,
    /href=["']https:\/\/www\.instagram\.com\/ritikpatni_\/["']/i,
    "/photography Instagram CTA must link to https://www.instagram.com/ritikpatni_/",
  );

  // Compact footer
  assert.ok(
    !footerHtml.includes("band-contact__upper"),
    "/photography footer must use compact variant",
  );

  // Lazy-loaded gallery manifest (not inlined in HTML)
  assert.ok(
    !html.includes('id="photographyGalleryData"'),
    "/photography HTML must not inline full lightbox JSON payload",
  );
  const manifestPath = join(distDir, "photography", "manifest.json");
  assert.ok(existsSync(manifestPath), "Expected built dist/photography/manifest.json");
  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  assert.equal(manifest.length, 30, "manifest.json must contain all 30 frames");

  // Birds order: newest first, three undated hawk-eagle photos last
  const birdsHtml = extractSection(mainHtml, "birds");
  const birdsTitles = extractTileTitles(birdsHtml);
  const birdsDates = extractTileDates(birdsHtml);
  assert.equal(birdsTitles.length, 16, "Birds section must render 16 tiles");
  assert.equal(birdsTitles[0], "Flamingo in Flight", "Birds must lead with Flamingo in Flight (28 Feb 2026)");
  assert.equal(birdsDates.length, 13, "Birds must show 13 dated labels (3 undated hawk-eagles omitted)");
  for (const label of birdsDates) {
    assert.match(label, DATE_RE, `Birds date "${label}" must match DD Mon YYYY`);
  }
  const lastThreeBirds = birdsTitles.slice(-3);
  for (const title of lastThreeBirds) {
    assert.match(
      title,
      /^Changeable Hawk-Eagle:/,
      `Expected undated Changeable Hawk-Eagle photo among last 3 in Birds, got "${title}"`,
    );
  }

  // Verify manifest order matches Birds newest-first with undated last
  const birdsManifest = manifest.filter((item) => item.category === "Birds");
  assert.equal(birdsManifest.length, 16);
  assert.equal(birdsManifest[0].slug, "flamingo-flight");
  for (const item of birdsManifest.slice(-3)) {
    assert.equal(item.date, "", `Expected undated hawk-eagle at end of Birds manifest, got ${item.slug}`);
  }
  for (let i = 1; i < birdsManifest.length - 3; i += 1) {
    assert.ok(
      birdsManifest[i - 1].date >= birdsManifest[i].date,
      `Birds manifest out of newest-first order: ${birdsManifest[i - 1].date} before ${birdsManifest[i].date}`,
    );
  }

  // Wildlife order: newest first
  const wildlifeHtml = extractSection(mainHtml, "wildlife");
  const wildlifeTitles = extractTileTitles(wildlifeHtml);
  const wildlifeDates = extractTileDates(wildlifeHtml);
  assert.equal(wildlifeTitles.length, 13, "Wildlife section must render 13 tiles");
  assert.equal(wildlifeDates.length, 13, "All 13 Wildlife tiles have dates");
  for (const label of wildlifeDates) {
    assert.match(label, DATE_RE, `Wildlife date "${label}" must match DD Mon YYYY`);
  }
  const wildlifeManifest = manifest.filter((item) => item.category === "Wildlife");
  assert.equal(wildlifeManifest[0].date, "2026-10-03");
  for (let i = 1; i < wildlifeManifest.length; i += 1) {
    assert.ok(
      wildlifeManifest[i - 1].date >= wildlifeManifest[i].date,
      `Wildlife manifest out of newest-first order: ${wildlifeManifest[i - 1].date} before ${wildlifeManifest[i].date}`,
    );
  }

  // Macro section
  const macroHtml = extractSection(mainHtml, "macro");
  const macroTitles = extractTileTitles(macroHtml);
  assert.deepEqual(macroTitles, ["Shield Bug on Yellow"]);

  // Lightbox dialog + keyboard controls + autofocus Close + live status not hidden
  assert.match(mainHtml, /<dialog\b[^>]*data-gallery-dialog/i, "Lightbox <dialog> must exist");
  assert.match(mainHtml, /data-gallery-close[^>]*autofocus|autofocus[^>]*data-gallery-close/i, "Lightbox close button must have autofocus");
  assert.match(mainHtml, /data-gallery-prev/i, "Lightbox must have previous button");
  assert.match(mainHtml, /data-gallery-next/i, "Lightbox must have next button");
  assert.match(mainHtml, /data-gallery-metadata-toggle/i, "Lightbox must have metadata toggle");
  assert.ok(!mainHtml.includes("data-tooltip="), "/photography must not leave unused data-tooltip attributes");
  const statusTag = mainHtml.match(/<p\b[^>]*data-gallery-status[^>]*>/i)?.[0] ?? "";
  assert.ok(statusTag && !/(?:^|\s)hidden(?:\s|=|>|\/)/i.test(statusTag), "Lightbox live status element must not carry hidden");

  // Valid HTML5: tile buttons contain phrasing content only (no <div> or <h3> inside <button>)
  for (const match of mainHtml.matchAll(/<button\b[^>]*class=["'][^"']*shot-btn[^"']*["'][^>]*>([\s\S]*?)<\/button>/gi)) {
    assert.doesNotMatch(
      match[1],
      /<(?:div|h[1-6]|section|article|figure|p)\b/i,
      "Gallery tile <button> must contain phrasing content only",
    );
  }

  assertA11yBasics("/photography", html);
  assertCopyHygiene("/photography", mainText, html);
});

test("/coding renders approved headings, 4 engineering notes (no reading logs), 1 project, and 5 Elsewhere links", async () => {
  const codingPath = join(distDir, "coding.html");
  assert.ok(existsSync(codingPath), "Expected built dist/coding.html");
  const html = await readFile(codingPath, "utf8");
  const mainHtml = html.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i)?.[1] ?? "";
  const footerHtml = html.match(/<footer\b[^>]*>([\s\S]*?)<\/footer>/i)?.[1] ?? "";
  const mainText = stripTags(mainHtml);

  assert.match(
    mainHtml,
    /<section\b[^>]*class=["'][^"']*\bcoding-hero\b[^"']*["'][^>]*aria-labelledby=["']coding-heading["'][^>]*>/i,
    "/coding hero must keep aria-labelledby='coding-heading'",
  );
  assert.doesNotMatch(
    mainHtml,
    /coding-hero__eyebrow/,
    "L17: /coding must drop the small eyebrow label repeating 'Coding' above the h1",
  );
  const codingHeroHtml =
    mainHtml.match(/<section\b[^>]*class=["'][^"']*\bcoding-hero\b[^"']*["'][^>]*>([\s\S]*?)<\/section>/i)?.[1] ?? "";
  assert.match(
    codingHeroHtml.trim(),
    /^<h1\b[^>]*id=["']coding-heading["'][^>]*>\s*Coding\s*<\/h1>/i,
    "L17: /coding hero must start directly with h1#coding-heading",
  );
  assert.match(mainHtml, /<h1\b[^>]*>\s*Coding\s*<\/h1>/i, "/coding must have h1 Coding");
  const expectedCodingLead =
    "Notes on frontend work, design systems and keeping web products running.";
  assert.ok(
    mainText.includes(expectedCodingLead),
    "L19: /coding must include approved lead copy",
  );
  assert.ok(
    !mainText.includes("Product-minded"),
    "L19: /coding must replace the old 'Product-minded' lead copy",
  );
  assert.match(
    html,
    /<meta\b[^>]*name=["']description["'][^>]*content=["']Notes on frontend work, design systems and keeping web products running\.["']/i,
    "L19: /coding meta description must match approved lead copy",
  );
  assert.match(
    html,
    /<meta\b[^>]*property=["']og:description["'][^>]*content=["']Notes on frontend work, design systems and keeping web products running\.["']/i,
    "L19: /coding og:description must match approved lead copy",
  );
  assert.match(
    html,
    /<meta\b[^>]*name=["']twitter:description["'][^>]*content=["']Notes on frontend work, design systems and keeping web products running\.["']/i,
    "L19: /coding twitter:description must match approved lead copy",
  );
  assert.match(mainHtml, /<h2\b[^>]*>\s*Writing\s*<\/h2>/i, "/coding must have h2 Writing");
  assert.match(mainHtml, /<h2\b[^>]*>\s*Projects\s*<\/h2>/i, "/coding must have h2 Projects");
  assert.match(mainHtml, /<h2\b[^>]*>\s*Elsewhere\s*<\/h2>/i, "/coding must have h2 Elsewhere");

  // Compact footer
  assert.ok(
    !footerHtml.includes("band-contact__upper"),
    "/coding footer must use compact variant",
  );

  // Writing column: exactly 4 engineering notes, zero reading logs
  const writingSection = mainHtml.match(
    /<section\b[^>]*aria-labelledby=["']col-writing["'][^>]*>([\s\S]*?)<\/section>/i,
  )?.[1] ?? "";
  assert.ok(writingSection, "/coding must have Writing section");
  const noteNames = [...writingSection.matchAll(/class=["'][^"']*entry-name[^"']*["'][^>]*>([\s\S]*?)<\/span>/gi)].map(
    (m) => stripTags(m[1]),
  );
  assert.deepEqual(noteNames, [
    "Building Quality-Gated AI Code Review Loops",
    "Custom Domains with Obsidian Publish",
    "TIL Using different language fonts when one font doesn't contain all the characters",
    "Array Splice Method also alters the original array",
  ]);
  assert.doesNotMatch(writingSection, /\bWeek\s+\d+,\s*\d{4}\b/i, "/coding Writing must not list reading logs");
  assert.ok(
    writingSection.includes("Configuring a custom domain with netlify.toml in the root directory."),
    "/coding must use approved Obsidian Publish summary",
  );
  assert.ok(
    writingSection.includes("Using different font files when one typeface lacks glyphs for a second language."),
    "/coding must use approved TIL fonts summary",
  );
  assert.ok(
    writingSection.includes("Array splice method will alter the actual array; clone it first when you need to keep the original."),
    "/coding must use approved Array Splice summary",
  );
  assert.match(writingSection, /href=["']\/blog["']/i, "Writing footer must link to /blog");
  assert.match(writingSection, /href=["']\/archive\?type=reading-list["']/i, "Writing footer must link to reading list archive");

  // Projects column: only Front-End-Web-Development-Resources
  const projectsSection = mainHtml.match(
    /<section\b[^>]*aria-labelledby=["']col-projects["'][^>]*>([\s\S]*?)<\/section>/i,
  )?.[1] ?? "";
  assert.ok(projectsSection, "/coding must have Projects section");
  const projectNames = [...projectsSection.matchAll(/class=["'][^"']*entry-name[^"']*["'][^>]*>([\s\S]*?)<\/span>/gi)].map(
    (m) => stripTags(m[1]),
  );
  assert.deepEqual(projectNames, ["Front-End-Web-Development-Resources"]);
  assert.ok(
    projectsSection.includes("5.1k+ GitHub stars, 700+ forks, 100+ contributors"),
    "/coding Projects must include approved GitHub stats line",
  );
  assert.match(projectsSection, /href=["']\/resume["']/i, "Projects footer must link to /resume");

  // Elsewhere column: 5 links (GitHub, CSSBattle, Uses, Bookmarks, Colophon)
  const elsewhereSection = mainHtml.match(
    /<section\b[^>]*aria-labelledby=["']col-elsewhere["'][^>]*>([\s\S]*?)<\/section>/i,
  )?.[1] ?? "";
  assert.ok(elsewhereSection, "/coding must have Elsewhere section");
  const elsewhereNames = [...elsewhereSection.matchAll(/class=["'][^"']*entry-name[^"']*["'][^>]*>([\s\S]*?)<\/span>/gi)].map(
    (m) => stripTags(m[1]),
  );
  assert.deepEqual(elsewhereNames, ["GitHub", "CSSBattle", "Uses", "Bookmarks", "Colophon"]);

  assertA11yBasics("/coding", html);
  assertCopyHygiene("/coding", mainText, html);
});

test("Gallery and lightbox press transforms are gated behind prefers-reduced-motion: no-preference and avoid transition: all", async () => {
  const astroDir = join(distDir, "_astro");
  const cssFiles = (await readdir(astroDir)).filter((f) => f.endsWith(".css"));
  const allCss = (
    await Promise.all(cssFiles.map((f) => readFile(join(astroDir, f), "utf8")))
  ).join("\n");

  assert.doesNotMatch(allCss, /transition\s*:\s*all\b/i, "Built CSS must not use transition: all");
  assert.match(
    allCss,
    /@media\s*\(\s*prefers-reduced-motion\s*:\s*no-preference\s*\)\s*\{[^}]*\.shot-btn:active[^{]*\{transform:scale\(\.?99\)/,
    "Gallery tile :active scale must be gated behind prefers-reduced-motion: no-preference",
  );
  assert.match(
    allCss,
    /@media\s*\(\s*prefers-reduced-motion\s*:\s*no-preference\s*\)\s*\{[^}]*\.lb-btn:active[^{]*\{transform:scale\(\.?97\)/,
    "Lightbox button :active scale must be gated behind prefers-reduced-motion: no-preference",
  );
  assert.match(
    allCss,
    /\.photography__lightbox\s+\.pswp\{[^}]*--pswp-bg:var\(--lb-bg\)/,
    "PhotoSwipe root inside lightbox must inherit dark lightbox background token",
  );
  assert.match(
    allCss,
    /\.photography__lightbox-error\{[^}]*max-block-size:calc\(100% - 16px\)[^}]*overflow-y:auto/,
    "Lightbox error panel must cap height to stage and scroll vertically",
  );
  assert.match(
    allCss,
    /\.photography__lightbox-error-title\{[^}]*font-family:var\(--font-mono\)/,
    "Lightbox error heading must use mono font per approved States frame",
  );
  assert.match(
    allCss,
    /\.photography__lightbox-error-btn\{[^}]*font-family:var\(--font-sans\)/,
    "Lightbox error buttons must use sans font per approved States frame",
  );
  assert.match(
    allCss,
    /@container\s*\((?:max-height:\s*28em|height\s*<=\s*28em)\)/,
    "Lightbox shell must include short-height container guard so photo stays visible at 200% text and phone landscape",
  );
  assert.match(
    allCss,
    /\.cat-link\.is-current:after\{[^}]*inset-block-end:max\(2px,\s*50%\s*-\s*\.?85em\)/,
    "Active category underline must track text height via em rather than fixed rem",
  );
  assert.match(
    allCss,
    /\.col-head\s+\.col-title\{[^}]*font-family:var\(--font-mono\)/,
    "Coding section labels must outrank :root h2 with IBM Plex Mono",
  );
  assert.match(
    allCss,
    /\.photography__metadata-head\s+\.photography__metadata-title\{[^}]*font-family:var\(--font-mono\)/,
    "Metadata heading must outrank :root h3 with IBM Plex Mono",
  );
  assert.match(
    allCss,
    /\.photography__lightbox\s+:where\(a,button,\[tabindex\]\):focus-visible/,
    "Lightbox must draw a focus ring on focusable scrollable caption regions",
  );
  assert.doesNotMatch(
    allCss,
    /\.coding-hero__eyebrow\b|\.gal-hero__eyebrow\b/,
    "L17: stale .coding-hero__eyebrow and .gal-hero__eyebrow CSS rules must be removed",
  );
});

test("gallery client clears failed request timers, wires PhotoSwipe with real dimensions, and isolates PhotoSwipe bundle to /photography", async () => {
  const [pageClient, lightboxClient, manifestRaw, homeHtml, blogHtml] = await Promise.all([
    readFile(join(rootDir, "src/utils/photography/photographyPage.client.ts"), "utf8"),
    readFile(join(rootDir, "src/utils/photography/photographyLightbox.client.ts"), "utf8"),
    readFile(join(distDir, "photography", "manifest.json"), "utf8"),
    readFile(join(distDir, "index.html"), "utf8"),
    readFile(join(distDir, "blog.html"), "utf8"),
  ]);

  const manifest = JSON.parse(manifestRaw);
  for (const item of manifest) {
    assert.ok(
      Number.isInteger(item.width) && item.width > 0 && Number.isInteger(item.height) && item.height > 0,
      `manifest item ${item.slug} must provide positive integer build dimensions for PhotoSwipe`,
    );
  }

  assert.match(
    pageClient,
    /delete\s+status\.dataset\.galleryRequest/,
    "Failed gallery load must clear dataset.galleryRequest so BaseLayout timers do not overwrite the error",
  );
  assert.match(
    pageClient,
    /removeAttribute\(["']aria-busy["']\)/,
    "Failed gallery load must clear aria-busy from the clicked trigger",
  );
  assert.match(
    lightboxClient,
    /from\s+["']photoswipe["']/,
    "Lightbox client must use PhotoSwipe as its gesture engine",
  );
  assert.match(
    lightboxClient,
    /closeOnVerticalDrag:\s*true/,
    "PhotoSwipe must enable vertical swipe-down dismiss",
  );
  assert.match(
    lightboxClient,
    /pinchToClose:\s*true/,
    "PhotoSwipe must enable pinch-to-close",
  );
  assert.match(
    lightboxClient,
    /showHideAnimationType:\s*shouldInstant\s*\?\s*["']none["']\s*:\s*["']zoom["']/,
    "PhotoSwipe must disable open/close zoom under reduced motion and keyboard activation",
  );
  assert.match(
    lightboxClient,
    /paddingFn:\s*\([^)]*slideIndex\)\s*=>\s*computePadding\(slideIndex\)/,
    "PhotoSwipe must compute topbar and caption padding per slide index",
  );
  assert.match(
    lightboxClient,
    /instance\.options\.showHideAnimationType\s*=\s*["']zoom["']/,
    "PhotoSwipe must restore zoom close animation after an instant open when motion is allowed",
  );
  assert.match(
    lightboxClient,
    /holder\.el\.setAttribute\(["']aria-hidden["'],\s*String\(i\s*!==\s*1\)\)/,
    "Off-screen PhotoSwipe slides must stay aria-hidden for screen readers",
  );
  assert.match(
    lightboxClient,
    /focusable\.includes\(active\)/,
    "Tab trap must handle focus landing on non-focusable dialog containers such as .pswp",
  );
  assert.match(
    lightboxClient,
    /captionElement\.scrollHeight\s*>\s*captionElement\.clientHeight/,
    "Lightbox must toggle tabindex on overflowing captions so keyboard users can scroll them",
  );
  assert.match(
    lightboxClient,
    /event\.target\s*===\s*captionElement/,
    "Focusing a hidden overflowing caption must restore lightbox chrome visibility",
  );
  assert.doesNotMatch(
    homeHtml,
    /photoswipe/i,
    "Home page HTML must not load PhotoSwipe assets",
  );
  assert.doesNotMatch(
    blogHtml,
    /photoswipe/i,
    "Blog page HTML must not load PhotoSwipe assets",
  );
  assert.match(
    lightboxClient,
    /const\s+OPEN_ZOOM_MS\s*=\s*200\b/,
    "Lightbox open zoom duration must be 200ms",
  );
  assert.match(
    lightboxClient,
    /contentLoadImage/,
    "Lightbox must adopt prefetched image element to avoid duplicate fetches",
  );
  assert.match(
    lightboxClient,
    /syncAdoptedImageSizes/,
    "Lightbox must sync img.sizes when real lightbox width exceeds prefetched estimate",
  );
  assert.match(
    pageClient,
    /import\s*\{[^}]*\bgalleryPrefetcher\b[^}]*\}\s*from\s*["']\.\/photographyPrefetch["']/,
    "photographyPage.client.ts must import galleryPrefetcher",
  );
  assert.match(
    pageClient,
    /astro:before-swap[\s\S]*?galleryPrefetcher\.reset\(\)/,
    "Gallery page must release prefetch cache on astro:before-swap",
  );
  assert.match(
    lightboxClient,
    /syncAdoptedImageSizes\([\s\S]*?img\.onerror\s*=[\s\S]*?if\s*\(\s*img\.complete\s*\)/,
    "Lightbox must wire img.onerror before the img.complete early return so failures after raising sizes reach the viewer error state",
  );
  assert.doesNotMatch(
    lightboxClient,
    /srcset\s*:\s*retrySrc\s*\?\s*["']["']\s*:/,
    "M3: Lightbox retry must not clear srcset and fall back to the full-size original src",
  );
  assert.match(
    lightboxClient,
    /buildRetryImageSource\(/,
    "M3: Lightbox retry must build cache-busted responsive retry sources via buildRetryImageSource",
  );
  assert.match(
    lightboxClient,
    /const\s+handleEscapeDismiss\s*=\s*\(\)\s*=>\s*\{\s*if\s*\(\s*isMetadataVisible\(\)\s*\)\s*\{\s*setMetadataVisibility\(false\);\s*metadataToggle\.focus\(\{\s*preventScroll:\s*true\s*\}\);/,
    "L4: Escape must close open metadata panel first and return focus to metadataToggle",
  );
  assert.match(
    lightboxClient,
    /if\s*\(\s*event\.key\s*===\s*["']Escape["']\s*\)[\s\S]*?event\.preventDefault\(\);[\s\S]*?suppressCancelFromEscape\s*=\s*true;[\s\S]*?handleEscapeDismiss\(\);/,
    "L4: Escape keydown must call preventDefault(), suppress follow-up cancel, and invoke handleEscapeDismiss()",
  );
  const cancelListenerMatch = lightboxClient.match(
    /dialog\.addEventListener\(\s*["']cancel["']\s*,([\s\S]*?)\{\s*signal\s*\}\s*,?\s*\);/,
  );
  assert.ok(cancelListenerMatch, "Lightbox must register a native dialog cancel listener");
  assert.match(
    cancelListenerMatch[1],
    /event\.preventDefault\(\);[\s\S]*?if\s*\(\s*suppressCancelFromEscape\s*\)\s*return;[\s\S]*?if\s*\(\s*isZoomed\(\)\s*\)\s*\{\s*resetZoom\(\{\s*instant:\s*true\s*\}\);\s*return;\s*\}[\s\S]*?closeInstant\(\);/,
    "Native dialog cancel must suppress follow-up cancel from Escape and otherwise use pre-L4 zoom-then-close",
  );
  assert.doesNotMatch(
    cancelListenerMatch[1],
    /isMetadataVisible|setMetadataVisibility|handleEscapeDismiss/,
    "Native dialog cancel must not add a metadata panel dismiss step",
  );

  const motionDoc = await readFile(join(rootDir, "docs/redesign/motion.md"), "utf8");
  const galleryMotionSection =
    motionDoc.match(/### 6\. Gallery tile to lightbox[\s\S]*?(?=\n### |\n## |$)/)?.[0] ?? "";
  assert.match(
    galleryMotionSection,
    /Open:\s*`200ms`\s+zoom/,
    "motion.md must document 200ms lightbox open zoom",
  );
  assert.doesNotMatch(
    galleryMotionSection,
    /280ms/,
    "motion.md must not leave stale 280ms gallery open zoom references",
  );
  assert.match(
    motionDoc,
    /L7[\s\S]*?like button[\s\S]*?240ms[\s\S]*?280ms/i,
    "L7: motion.md must record the floating like button tap animation (240ms pop / 280ms complete) as an approved exception to the duration limit",
  );
  assert.match(
    motionDoc,
    /180ms/,
    "L7: motion.md must include the floating like button 180ms fill progress duration from _floating-like.scss",
  );

  // Every gallery trigger in photography.html must expose exact lightbox image attributes matching manifest.json
  const photoHtml = await readFile(join(distDir, "photography.html"), "utf8");
  const triggerMatches = [...photoHtml.matchAll(/<button\b([^>]*data-gallery-trigger[^>]*)>/gi)];
  assert.equal(triggerMatches.length, manifest.length, "Expected one gallery trigger per manifest item");
  const attr = (tag, name) => {
    const m = tag.match(new RegExp(`\\b${name}=["']([^"']*)["']`, "i"));
    return m ? m[1].replace(/&amp;/g, "&") : null;
  };
  for (const match of triggerMatches) {
    const attrs = match[1];
    const index = Number(attr(attrs, "data-gallery-index"));
    const item = manifest[index];
    assert.ok(item, `Missing manifest item for trigger index ${index}`);
    assert.equal(attr(attrs, "data-gallery-src"), item.src, `Trigger ${index} src must match manifest`);
    assert.equal(attr(attrs, "data-gallery-srcset"), item.srcSet, `Trigger ${index} srcset must match manifest`);
    assert.equal(Number(attr(attrs, "data-gallery-width")), item.width, `Trigger ${index} width must match manifest`);
    assert.equal(Number(attr(attrs, "data-gallery-height")), item.height, `Trigger ${index} height must match manifest`);
  }
});

test("gallery pointer prefetch fires on press, cancels on scroll gestures, deduplicates requests, and respects Save-Data", async (t) => {
  const {
    TOUCH_PREFETCH_DELAY_MS,
    TOUCH_MOVE_THRESHOLD_PX,
    bindGalleryPointerPrefetch,
    createGalleryPrefetcher,
    estimateLightboxSizesWidth,
    syncAdoptedImageSizes,
  } = await import("../src/utils/photography/photographyPrefetch.ts");

  assert.ok(
    TOUCH_PREFETCH_DELAY_MS >= 80 && TOUCH_PREFETCH_DELAY_MS <= 100,
    `Expected touch delay in 80-100ms, got ${TOUCH_PREFETCH_DELAY_MS}`,
  );
  assert.equal(TOUCH_MOVE_THRESHOLD_PX, 10);

  const sampleA = {
    src: "/_astro/flamingo-flight_full.webp",
    srcSet:
      "/_astro/flamingo-flight_960.webp 960w, /_astro/flamingo-flight_1440.webp 1440w, /_astro/flamingo-flight_1920.webp 1920w",
    width: 5764,
    height: 3242,
  };
  const sampleB = {
    src: "/_astro/kingfisher_full.webp",
    srcSet:
      "/_astro/kingfisher_960.webp 960w, /_astro/kingfisher_1440.webp 1440w, /_astro/kingfisher_1920.webp 1920w",
    width: 2752,
    height: 4128,
  };

  // Fake image factory that records property assignment order
  const makeHarness = ({ saveData = false } = {}) => {
    const createdImages = [];
    const createImage = () => {
      const order = [];
      const listeners = new Map();
      const img = {
        dataset: {},
        decoding: "",
        complete: false,
        naturalWidth: 0,
        parentNode: null,
        onload: null,
        onerror: null,
        _sizes: "",
        _srcset: "",
        _src: "",
        get sizes() {
          return this._sizes;
        },
        set sizes(v) {
          order.push("sizes");
          this._sizes = v;
        },
        get srcset() {
          return this._srcset;
        },
        set srcset(v) {
          order.push("srcset");
          this._srcset = v;
        },
        get src() {
          return this._src;
        },
        set src(v) {
          order.push("src");
          this._src = v;
        },
        removeAttribute(name) {
          if (name === "srcset") this._srcset = "";
          if (name === "src") this._src = "";
          order.push(`remove:${name}`);
        },
        addEventListener(type, fn) {
          listeners.set(type, fn);
        },
        emit(type) {
          listeners.get(type)?.();
        },
        _order: order,
      };
      createdImages.push(img);
      return img;
    };

    const metrics = {
      innerWidth: 390,
      innerHeight: 844,
      isDesktop: false,
      rootFontPx: 16,
    };

    const prefetcher = createGalleryPrefetcher({
      createImage,
      getViewportMetrics: () => metrics,
      getNavigator: () => ({ connection: { saveData } }),
    });

    const root = new EventTarget();
    const win = new EventTarget();
    const doc = new EventTarget();
    const controller = new AbortController();
    let warmCount = 0;

    // Fake timers for deterministic delay testing
    let nextTimerId = 1;
    const timers = new Map();
    const setTimer = (fn, ms) => {
      const id = nextTimerId++;
      timers.set(id, { fn, ms });
      return id;
    };
    const clearTimer = (id) => {
      timers.delete(id);
    };
    const flushTimers = () => {
      for (const [id, entry] of [...timers.entries()]) {
        timers.delete(id);
        entry.fn();
      }
    };

    const triggerMap = new Map();
    const makeTrigger = (descriptor) => {
      const target = { __descriptor: descriptor };
      triggerMap.set(target, target);
      return target;
    };

    bindGalleryPointerPrefetch({
      root,
      win,
      doc,
      signal: controller.signal,
      resolveTrigger: (target) => triggerMap.get(target) ?? null,
      readDescriptor: (trigger) => trigger.__descriptor ?? null,
      prefetcher,
      onWarmViewer: () => {
        warmCount += 1;
      },
      isSaveData: () => saveData,
      setTimer,
      clearTimer,
    });

    const dispatch = (emitter, type, props) => {
      const { target, ...rest } = props;
      const ev = new Event(type);
      Object.assign(ev, rest);
      if (target !== undefined) {
        Object.defineProperty(ev, "target", { value: target, configurable: true });
      }
      emitter.dispatchEvent(ev);
    };

    return {
      createdImages,
      prefetcher,
      root,
      win,
      doc,
      controller,
      makeTrigger,
      dispatch,
      timers,
      flushTimers,
      getWarmCount: () => warmCount,
      metrics,
    };
  };

  // 1. Mouse pointerdown starts immediately with sizes -> srcset -> src order, and deduplicates repeat presses
  {
    const h = makeHarness();
    const triggerA = h.makeTrigger(sampleA);
    h.dispatch(h.root, "pointerdown", {
      target: triggerA,
      isPrimary: true,
      pointerType: "mouse",
      button: 0,
      pointerId: 1,
      clientX: 100,
      clientY: 200,
    });
    assert.equal(h.createdImages.length, 1, "Mouse pointerdown must prefetch immediately");
    assert.equal(h.getWarmCount(), 1, "Mouse pointerdown must warm viewer code");
    assert.deepEqual(
      h.createdImages[0]._order,
      ["sizes", "srcset", "src"],
      "Must assign sizes before srcset before src so browser picks exact responsive candidate",
    );
    const expectedWidth = estimateLightboxSizesWidth(sampleA.width, sampleA.height, h.metrics);
    assert.equal(h.createdImages[0].sizes, `${expectedWidth}px`);
    assert.equal(h.createdImages[0].srcset, sampleA.srcSet);
    assert.equal(h.createdImages[0].src, sampleA.src);
    assert.equal(h.prefetcher.get(sampleA.src)?.img, h.createdImages[0]);

    // Repeat pointerdown on same photo must not trigger a second image request
    h.dispatch(h.root, "pointerdown", {
      target: triggerA,
      isPrimary: true,
      pointerType: "mouse",
      button: 0,
      pointerId: 2,
      clientX: 100,
      clientY: 200,
    });
    assert.equal(h.createdImages.length, 1, "Second pointerdown on same photo must not duplicate request");

    // Non-primary mouse button (right-click) must not prefetch
    const triggerB = h.makeTrigger(sampleB);
    h.dispatch(h.root, "pointerdown", {
      target: triggerB,
      isPrimary: true,
      pointerType: "mouse",
      button: 2,
      pointerId: 3,
      clientX: 100,
      clientY: 200,
    });
    assert.equal(h.createdImages.length, 1, "Right-click must not trigger prefetch");

    // Error evicts failed prefetch so a later retry/press can fetch again
    h.createdImages[0].emit("error");
    assert.equal(h.prefetcher.get(sampleA.src), undefined, "Failed prefetch must be evicted");
    h.controller.abort();
  }

  // 2. Touch pointerdown waits 80-100ms, tolerates <=10px jitter, then prefetches
  {
    const h = makeHarness();
    const triggerA = h.makeTrigger(sampleA);
    h.dispatch(h.root, "pointerdown", {
      target: triggerA,
      isPrimary: true,
      pointerType: "touch",
      button: 0,
      pointerId: 10,
      clientX: 150,
      clientY: 300,
    });
    assert.equal(h.createdImages.length, 0, "Touch pointerdown must wait before prefetching");
    assert.equal(h.getWarmCount(), 0, "Touch pointerdown must not warm viewer before delay");
    assert.equal(h.timers.size, 1);

    // Small jitter (6px) must NOT cancel prefetch
    h.dispatch(h.win, "pointermove", { pointerId: 10, clientX: 154, clientY: 304 });
    assert.equal(h.timers.size, 1, "Small movement <=10px must keep touch prefetch scheduled");

    h.flushTimers();
    assert.equal(h.createdImages.length, 1, "Stationary touch hold must prefetch after delay");
    assert.equal(h.getWarmCount(), 1, "Stationary touch hold must warm viewer after delay");
    h.controller.abort();
  }

  // 3. Touch scroll gestures (>10px move, pointercancel, quick pointerup, scroll) cancel prefetch cleanly
  for (const cancelScenario of ["move", "pointercancel", "pointerup", "scroll"]) {
    const h = makeHarness();
    const triggerA = h.makeTrigger(sampleA);
    h.dispatch(h.root, "pointerdown", {
      target: triggerA,
      isPrimary: true,
      pointerType: "touch",
      button: 0,
      pointerId: 20,
      clientX: 150,
      clientY: 300,
    });
    assert.equal(h.timers.size, 1);

    if (cancelScenario === "move") {
      h.dispatch(h.win, "pointermove", { pointerId: 20, clientX: 150, clientY: 315 });
    } else if (cancelScenario === "pointercancel") {
      h.dispatch(h.win, "pointercancel", { pointerId: 20 });
    } else if (cancelScenario === "pointerup") {
      h.dispatch(h.win, "pointerup", { pointerId: 20 });
    } else {
      h.dispatch(h.win, "scroll", {});
    }

    assert.equal(h.timers.size, 0, `Touch ${cancelScenario} must cancel pending prefetch timer`);
    h.flushTimers();
    assert.equal(h.createdImages.length, 0, `Touch ${cancelScenario} must not prefetch image`);
    assert.equal(h.getWarmCount(), 0, `Touch ${cancelScenario} must not warm viewer`);
    h.controller.abort();
  }

  // 4. Save-Data suppresses both mouse and touch prefetching completely
  {
    const h = makeHarness({ saveData: true });
    const triggerA = h.makeTrigger(sampleA);
    h.dispatch(h.root, "pointerdown", {
      target: triggerA,
      isPrimary: true,
      pointerType: "mouse",
      button: 0,
      pointerId: 30,
      clientX: 100,
      clientY: 200,
    });
    h.dispatch(h.root, "pointerdown", {
      target: triggerA,
      isPrimary: true,
      pointerType: "touch",
      button: 0,
      pointerId: 31,
      clientX: 100,
      clientY: 200,
    });
    h.flushTimers();
    assert.equal(h.createdImages.length, 0, "Save-Data must prevent image prefetch");
    assert.equal(h.getWarmCount(), 0, "Save-Data must prevent viewer pre-warm");
    assert.equal(h.prefetcher.prefetch(sampleA), null, "Direct prefetch must respect Save-Data");
    h.controller.abort();
  }

  // 5. After the 90ms touch timer fires, keep watching until pointerup: scroll, pointercancel, or >10px move
  //    aborts the not-yet-adopted image and evicts it so a later tap works cleanly; normal pointerup preserves it.
  await t.test("post-90ms touch scroll/pointercancel/>10px move aborts and evicts unadopted image", () => {
    for (const postFireCancel of ["scroll", "pointercancel", "move"]) {
      const h = makeHarness();
      const triggerA = h.makeTrigger(sampleA);
      h.dispatch(h.root, "pointerdown", {
        target: triggerA,
        isPrimary: true,
        pointerType: "touch",
        button: 0,
        pointerId: 40,
        clientX: 150,
        clientY: 300,
      });
      h.flushTimers();
      assert.equal(h.createdImages.length, 1, "Timer firing starts prefetch");
      const firstImg = h.createdImages[0];
      assert.equal(h.prefetcher.get(sampleA.src)?.img, firstImg);

      if (postFireCancel === "scroll") {
        h.dispatch(h.win, "scroll", {});
      } else if (postFireCancel === "pointercancel") {
        h.dispatch(h.win, "pointercancel", { pointerId: 40 });
      } else {
        h.dispatch(h.win, "pointermove", { pointerId: 40, clientX: 150, clientY: 315 });
      }

      assert.equal(firstImg.src, "", `Post-90ms ${postFireCancel} must abort unadopted image src`);
      assert.equal(firstImg.srcset, "", `Post-90ms ${postFireCancel} must abort unadopted image srcset`);
      assert.deepEqual(
        firstImg._order.slice(-2),
        ["remove:src", "remove:srcset"],
        `Post-90ms ${postFireCancel} must remove src before srcset when aborting`,
      );
      assert.equal(
        h.prefetcher.get(sampleA.src),
        undefined,
        `Post-90ms ${postFireCancel} must evict aborted image from cache`,
      );

      // A later tap on the same photo must prefetch a fresh Image cleanly
      h.dispatch(h.root, "pointerdown", {
        target: triggerA,
        isPrimary: true,
        pointerType: "touch",
        button: 0,
        pointerId: 41,
        clientX: 150,
        clientY: 300,
      });
      h.flushTimers();
      assert.equal(h.createdImages.length, 2, `Later tap after post-90ms ${postFireCancel} must create a fresh Image`);
      assert.equal(h.createdImages[1].src, sampleA.src);
      assert.equal(h.prefetcher.get(sampleA.src)?.img, h.createdImages[1]);

      // Normal release (pointerup) stops watching without aborting, so subsequent scroll leaves it intact
      h.dispatch(h.win, "pointerup", { pointerId: 41 });
      h.dispatch(h.win, "scroll", {});
      assert.equal(h.createdImages[1].src, sampleA.src, "Normal pointerup must preserve prefetched image");
      assert.equal(h.prefetcher.get(sampleA.src)?.img, h.createdImages[1]);
      h.controller.abort();
    }

    // Tap (press, release), then touch and scroll on the same tile: the first image survives
    {
      const h = makeHarness();
      const triggerA = h.makeTrigger(sampleA);
      // First tap: press, hold past 90ms so image is prefetched, then release
      h.dispatch(h.root, "pointerdown", {
        target: triggerA,
        isPrimary: true,
        pointerType: "touch",
        button: 0,
        pointerId: 42,
        clientX: 150,
        clientY: 300,
      });
      h.flushTimers();
      assert.equal(h.createdImages.length, 1);
      const firstImg = h.createdImages[0];
      const firstRecord = h.prefetcher.get(sampleA.src);
      assert.equal(firstRecord?.img, firstImg);
      h.dispatch(h.win, "pointerup", { pointerId: 42 });

      // Second touch on the same tile, holds past 90ms (reusing cached record), then scrolls
      h.dispatch(h.root, "pointerdown", {
        target: triggerA,
        isPrimary: true,
        pointerType: "touch",
        button: 0,
        pointerId: 43,
        clientX: 150,
        clientY: 300,
      });
      h.flushTimers();
      assert.equal(h.createdImages.length, 1, "Second touch on same tile must reuse cached prefetch");
      h.dispatch(h.win, "scroll", {});
      assert.equal(firstImg.src, sampleA.src, "Touch scroll must not abort a cached image created by an earlier tap");
      assert.equal(firstImg.srcset, sampleA.srcSet, "Touch scroll must preserve earlier tap's srcset");
      assert.equal(h.prefetcher.get(sampleA.src), firstRecord, "Earlier tap's cached record must survive");
      h.controller.abort();
    }

    // Abort fallback (without removeAttribute) must also clear src before srcset
    {
      const order = [];
      const prefetcher = createGalleryPrefetcher({
        createImage: () => ({
          dataset: {},
          decoding: "",
          parentNode: null,
          onload: null,
          onerror: null,
          _sizes: "",
          _srcset: "",
          _src: "",
          get sizes() {
            return this._sizes;
          },
          set sizes(v) {
            this._sizes = v;
          },
          get srcset() {
            return this._srcset;
          },
          set srcset(v) {
            order.push(v === "" ? "clear:srcset" : "set:srcset");
            this._srcset = v;
          },
          get src() {
            return this._src;
          },
          set src(v) {
            order.push(v === "" ? "clear:src" : "set:src");
            this._src = v;
          },
        }),
        getViewportMetrics: () => ({
          innerWidth: 390,
          innerHeight: 844,
          isDesktop: false,
          rootFontPx: 16,
        }),
        getNavigator: () => ({ connection: { saveData: false } }),
      });
      const rec = prefetcher.prefetch(sampleA);
      assert.ok(rec);
      assert.equal(prefetcher.abort(sampleA.src, rec), true);
      assert.deepEqual(
        order.slice(-2),
        ["clear:src", "clear:srcset"],
        "Fallback abort without removeAttribute must clear src before srcset",
      );
    }

    // A record flagged adopted (flag itself, with parentNode still null) is never aborted
    {
      const h = makeHarness();
      const triggerA = h.makeTrigger(sampleA);
      h.dispatch(h.root, "pointerdown", {
        target: triggerA,
        isPrimary: true,
        pointerType: "touch",
        button: 0,
        pointerId: 45,
        clientX: 150,
        clientY: 300,
      });
      h.flushTimers();
      const record = h.prefetcher.get(sampleA.src);
      assert.ok(record);
      assert.equal(record.img.parentNode, null, "Test must verify adopted flag itself, not parentNode");
      record.adopted = true;
      record.img.onload = () => {};
      record.img.onerror = () => {};

      // Post-90ms scroll must not abort an adopted record
      h.dispatch(h.win, "scroll", {});
      assert.equal(record.img.src, sampleA.src, "Adopted record must not be aborted on scroll");
      assert.equal(record.img.srcset, sampleA.srcSet, "Adopted record srcset must stay intact on scroll");
      assert.equal(h.prefetcher.get(sampleA.src), record, "Adopted record must stay cached on scroll");

      // Direct abort() must refuse an adopted record
      assert.equal(h.prefetcher.abort(sampleA.src, record), false, "abort() must return false for adopted record");
      assert.equal(record.img.src, sampleA.src, "Direct abort() must not clear adopted image src");
      assert.equal(record.img.srcset, sampleA.srcSet, "Direct abort() must not clear adopted image srcset");

      // Stale-width replacement must not abort an adopted record
      h.metrics.innerWidth = 1280;
      h.metrics.innerHeight = 900;
      h.metrics.isDesktop = true;
      const replacement = h.prefetcher.prefetch(sampleA);
      assert.ok(replacement && replacement !== record);
      assert.equal(record.img.src, sampleA.src, "Replacing stale-width entry must not abort adopted image src");
      assert.equal(record.img.srcset, sampleA.srcSet, "Replacing stale-width entry must not abort adopted image srcset");

      // astro:before-swap / reset() must not abort an adopted record either
      replacement.adopted = true;
      assert.equal(replacement.img.parentNode, null);
      h.dispatch(h.doc, "astro:before-swap", {});
      assert.equal(replacement.img.src, sampleA.src, "reset() must not abort adopted image src");
      assert.equal(replacement.img.srcset, sampleA.srcSet, "reset() must not abort adopted image srcset");
      h.controller.abort();
    }
  });

  // 6. Second (non-primary) pointer cancels pending touch prefetch; Ctrl-click (macOS) does not prefetch; pen is treated like touch
  await t.test("second pointer cancels pending touch, Ctrl-click does not prefetch, pen is treated like touch", () => {
    // 6a. Second (non-primary) pointer on root or win cancels pending touch prefetch
    for (const targetEmitter of ["root", "win"]) {
      const h = makeHarness();
      const triggerA = h.makeTrigger(sampleA);
      h.dispatch(h.root, "pointerdown", {
        target: triggerA,
        isPrimary: true,
        pointerType: "touch",
        button: 0,
        pointerId: 50,
        clientX: 150,
        clientY: 300,
      });
      assert.equal(h.timers.size, 1);
      h.dispatch(targetEmitter === "root" ? h.root : h.win, "pointerdown", {
        target: triggerA,
        isPrimary: false,
        pointerType: "touch",
        button: 0,
        pointerId: 51,
        clientX: 220,
        clientY: 320,
      });
      assert.equal(h.timers.size, 0, `Second pointer on ${targetEmitter} must cancel pending touch timer`);
      h.flushTimers();
      assert.equal(h.createdImages.length, 0, `Second pointer on ${targetEmitter} must prevent image prefetch`);
      assert.equal(h.getWarmCount(), 0, `Second pointer on ${targetEmitter} must prevent viewer warm`);
      h.controller.abort();
    }

    // 6b. macOS Ctrl-click (primary button + ctrlKey) must NOT prefetch
    {
      const h = makeHarness();
      const triggerA = h.makeTrigger(sampleA);
      h.dispatch(h.root, "pointerdown", {
        target: triggerA,
        isPrimary: true,
        pointerType: "mouse",
        button: 0,
        ctrlKey: true,
        pointerId: 60,
        clientX: 100,
        clientY: 200,
      });
      assert.equal(h.createdImages.length, 0, "Ctrl-click must not prefetch image");
      assert.equal(h.getWarmCount(), 0, "Ctrl-click must not warm viewer");
      h.controller.abort();
    }

    // 6c. Pen is treated like touch (waits 90ms, cancels on scroll/move, aborts post-90ms scroll)
    {
      const h = makeHarness();
      const triggerA = h.makeTrigger(sampleA);
      h.dispatch(h.root, "pointerdown", {
        target: triggerA,
        isPrimary: true,
        pointerType: "pen",
        button: 0,
        pointerId: 70,
        clientX: 150,
        clientY: 300,
      });
      assert.equal(h.createdImages.length, 0, "Pen pointerdown must wait like touch before prefetching");
      assert.equal(h.getWarmCount(), 0, "Pen pointerdown must not warm viewer immediately");
      assert.equal(h.timers.size, 1, "Pen pointerdown must schedule touch delay timer");

      // Moving >10px before delay cancels pen prefetch
      h.dispatch(h.win, "pointermove", { pointerId: 70, clientX: 150, clientY: 320 });
      assert.equal(h.timers.size, 0, "Pen drag >10px must cancel pending prefetch");
      h.flushTimers();
      assert.equal(h.createdImages.length, 0, "Cancelled pen drag must not prefetch");

      // Stationary pen hold prefetches after delay, and post-delay scroll aborts unadopted image
      h.dispatch(h.root, "pointerdown", {
        target: triggerA,
        isPrimary: true,
        pointerType: "pen",
        button: 0,
        pointerId: 71,
        clientX: 150,
        clientY: 300,
      });
      h.flushTimers();
      assert.equal(h.createdImages.length, 1, "Stationary pen hold must prefetch after delay");
      h.dispatch(h.win, "scroll", {});
      assert.equal(h.createdImages[0].src, "", "Post-delay pen scroll must abort unadopted image");
      assert.equal(h.prefetcher.get(sampleA.src), undefined, "Post-delay pen scroll must evict cache entry");
      h.controller.abort();
    }

    // 6d. A second primary pointer (pen held past 90ms, then touch) must cancel with cancelPendingTouch(), not just clearWatch()
    {
      const h = makeHarness();
      const triggerA = h.makeTrigger(sampleA);
      const triggerB = h.makeTrigger(sampleB);
      h.dispatch(h.root, "pointerdown", {
        target: triggerA,
        isPrimary: true,
        pointerType: "pen",
        button: 0,
        pointerId: 80,
        clientX: 150,
        clientY: 300,
      });
      h.flushTimers();
      assert.equal(h.createdImages.length, 1);
      const penImg = h.createdImages[0];
      assert.equal(h.prefetcher.get(sampleA.src)?.img, penImg);

      // Pen is still held (no pointerup); a second primary pointer (touch) arrives on root
      h.dispatch(h.root, "pointerdown", {
        target: triggerB,
        isPrimary: true,
        pointerType: "touch",
        button: 0,
        pointerId: 81,
        clientX: 220,
        clientY: 320,
      });
      assert.equal(
        penImg.src,
        "",
        "Second primary pointer (touch while pen held) must abort the pen's unadopted image via cancelPendingTouch()",
      );
      assert.equal(
        penImg.srcset,
        "",
        "Second primary pointer (touch while pen held) must clear the pen's unadopted srcset",
      );
      assert.equal(
        h.prefetcher.get(sampleA.src),
        undefined,
        "Second primary pointer (touch while pen held) must evict the pen's cache entry",
      );
      h.controller.abort();
    }
  });

  // 7. When real lightbox width is larger than prefetched estimate, syncAdoptedImageSizes updates img.sizes
  await t.test("syncAdoptedImageSizes updates img.sizes when real lightbox width exceeds estimate", () => {
    const h = makeHarness();
    const record = h.prefetcher.prefetch(sampleA);
    assert.ok(record);
    const estimatedWidth = record.sizesWidth;
    assert.equal(record.img.sizes, `${estimatedWidth}px`);

    // Smaller or equal real width must not downgrade img.sizes
    syncAdoptedImageSizes(record, estimatedWidth - 20);
    assert.equal(record.img.sizes, `${estimatedWidth}px`, "Must not downgrade img.sizes when real width is smaller");
    assert.equal(record.img.dataset.largestUsedSize, String(estimatedWidth));

    // Larger real width must update img.sizes and largestUsedSize so the photo is not left soft
    const realWidth = estimatedWidth + 180;
    syncAdoptedImageSizes(record, realWidth);
    assert.equal(record.img.sizes, `${realWidth}px`, "Must update img.sizes when real lightbox width exceeds estimate");
    assert.equal(record.sizesWidth, realWidth);
    assert.equal(record.img.dataset.largestUsedSize, String(realWidth));
    h.controller.abort();
  });

  // 8. Release prefetch cache on astro:before-swap, and do not let a stale-width entry block a new prefetch
  await t.test("astro:before-swap releases cache and stale-width entry does not block a new prefetch", () => {
    const h = makeHarness();
    const firstRecord = h.prefetcher.prefetch(sampleA);
    assert.ok(firstRecord);
    assert.equal(firstRecord.viewportWidth, 390);
    assert.equal(h.createdImages.length, 1);

    // Viewport width changes (e.g., rotation / desktop resize): stale-width entry must NOT block a new prefetch
    h.metrics.innerWidth = 1280;
    h.metrics.innerHeight = 900;
    h.metrics.isDesktop = true;
    const secondRecord = h.prefetcher.prefetch(sampleA);
    assert.ok(secondRecord);
    assert.notEqual(secondRecord, firstRecord, "Stale-width entry must not block a new prefetch");
    assert.equal(h.createdImages.length, 2, "Must create a new Image for the new viewport width");
    assert.equal(secondRecord.viewportWidth, 1280);
    assert.equal(firstRecord.img.src, "", "Stale unadopted image should be aborted when replaced");
    assert.equal(h.prefetcher.get(sampleA.src), secondRecord);

    // astro:before-swap releases the prefetch cache and aborts unadopted images
    h.dispatch(h.doc, "astro:before-swap", {});
    assert.equal(h.prefetcher.get(sampleA.src), undefined, "astro:before-swap must clear prefetch cache");
    assert.equal(secondRecord.img.src, "", "astro:before-swap must abort unadopted prefetched images");
    h.controller.abort();
  });
});

test("M3: buildRetryImageSource cache-busts responsive srcset and caps fallback src at 1920w without mutating dimensions", async () => {
  const { buildRetryImageSource } = await import("../src/utils/photography/photographyRetry.ts");
  const item = {
    src: "/_astro/flamingo-flight_original.webp",
    srcSet:
      "/_astro/flamingo-flight_960.webp 960w, /_astro/flamingo-flight_1440.webp 1440w, /_astro/flamingo-flight_1920.webp 1920w",
    width: 5764,
    height: 3242,
  };

  const result = buildRetryImageSource(item, "1700000000-1");
  assert.equal(
    result.srcSet,
    "/_astro/flamingo-flight_960.webp?retry=1700000000-1 960w, /_astro/flamingo-flight_1440.webp?retry=1700000000-1 1440w, /_astro/flamingo-flight_1920.webp?retry=1700000000-1 1920w",
  );
  assert.equal(result.src, "/_astro/flamingo-flight_1920.webp?retry=1700000000-1");
  assert.notEqual(
    result.src.split("?")[0],
    item.src,
    "Retry fallback src must not use the full-resolution original file when responsive sizes exist",
  );
  assert.equal(item.width, 5764, "Item width must remain unchanged for PhotoSwipe zoom");
  assert.equal(item.height, 3242, "Item height must remain unchanged for PhotoSwipe zoom");

  // Respects existing query strings and caps fallback src to <= 1920w even if a larger descriptor existed
  const withQuery = buildRetryImageSource(
    {
      src: "/_astro/photo_orig.webp?v=1",
      srcSet: "/_astro/photo_960.webp?v=1 960w, /_astro/photo_1920.webp?v=1 1920w, /_astro/photo_3840.webp?v=1 3840w",
    },
    "42",
  );
  assert.equal(withQuery.src, "/_astro/photo_1920.webp?v=1&retry=42");
  assert.equal(
    withQuery.srcSet,
    "/_astro/photo_960.webp?v=1&retry=42 960w, /_astro/photo_1920.webp?v=1&retry=42 1920w",
  );

  // Empty srcSet falls back cleanly to cache-busted item.src
  const noSrcSet = buildRetryImageSource({ src: "/_astro/small.webp", srcSet: "" }, "99");
  assert.equal(noSrcSet.src, "/_astro/small.webp?retry=99");
  assert.equal(noSrcSet.srcSet, "");
});
