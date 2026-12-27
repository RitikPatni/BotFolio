import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import { buildNowReadingItem } from "../src/data/now.ts";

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

const EM_DASH = "\u2014";
const MIDDOT = "\u00b7";
const PHONE_RE = new RegExp(["t", "e", "l:"].join("") + "|\\x2b91|\\b\\d{10}\\b", "i");

const readRoute = async (routeFile) => {
  const fullPath = join(distDir, routeFile);
  assert.ok(existsSync(fullPath), `Expected built dist/${routeFile}`);
  const html = await readFile(fullPath, "utf8");
  const mainHtml = html.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i)?.[1] ?? "";
  const footerHtml = html.match(/<footer\b[^>]*>([\s\S]*?)<\/footer>/i)?.[1] ?? "";
  return { html, mainHtml, footerHtml, mainText: stripTags(mainHtml) };
};

const assertSmallPageBaseline = (route, html, footerHtml, mainText) => {
  assert.equal((html.match(/<main\b/gi) ?? []).length, 1, `${route}: expected one <main>`);
  assert.equal((html.match(/<h1\b/gi) ?? []).length, 1, `${route}: expected one <h1>`);
  assert.ok(
    !footerHtml.includes("band-contact__upper"),
    `${route}: expected compact footer without repeated contact band`,
  );

  for (const tag of html.match(/<img\b[^>]*>/gi) ?? []) {
    assert.match(tag, /\balt=/i, `${route}: <img> missing alt attribute: ${tag}`);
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
        assert.ok(ids.has(id), `${route}: unresolved aria reference "${id}"`);
      }
    }
  }

  assert.ok(!mainText.includes(EM_DASH), `${route}: copy must not contain em dashes`);
  assert.ok(!mainText.includes(MIDDOT), `${route}: copy must not contain middots`);
  assert.doesNotMatch(mainText, /\bopen to work\b/i, `${route}: must not contain 'open to work'`);
  assert.doesNotMatch(html, PHONE_RE, `${route}: must not contain phone numbers`);
  assert.doesNotMatch(html, /doop\.design/i, `${route}: must not reference doop.design`);

  const emails = html.match(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi) ?? [];
  for (const email of emails) {
    assert.equal(email.toLowerCase(), "hi@ritikpatni.me", `${route}: unexpected email ${email}`);
  }
};

test("/now renders approved copy, shared date format, current Readwise book, and compact footer", async () => {
  const { html, mainHtml, footerHtml, mainText } = await readRoute("now.html");
  assertSmallPageBaseline("/now", html, footerHtml, mainText);

  assert.match(mainHtml, /<h1\b[^>]*>\s*Now\s*<\/h1>/i);
  assert.ok(
    mainText.includes("Redesigned this site, with a new library of the books I've read."),
    "/now must contain the approved Now line",
  );
  assert.ok(
    mainText.includes("where automation saves time and where human judgment has to stay in the loop."),
    "/now must drop 'genuinely' from 'genuinely saves time'",
  );
  assert.ok(
    !mainText.includes("genuinely saves time"),
    "/now must not contain 'genuinely saves time'",
  );
  assert.match(
    mainHtml,
    /<time\b[^>]*datetime=["']\d{4}-\d{2}-\d{2}["'][^>]*>Updated \d{2} [A-Z][a-z]{2} \d{4}<\/time>/,
    "/now must format updated date with the shared DD Mon YYYY helper",
  );
  assert.ok(
    !mainText.includes("Updated December 2026"),
    "/now must not use the old Month YYYY format",
  );

  const librarySnapshot = JSON.parse(
    await readFile(join(rootDir, "src/data/library.json"), "utf8"),
  );
  const currentBook = librarySnapshot.currentBook;
  const displayedBook = currentBook ?? librarySnapshot.books?.[0] ?? null;
  assert.ok(displayedBook, "Expected currentBook or finished book in library snapshot");
  assert.ok(
    mainText.includes(displayedBook.title),
    `/now reading section must reflect current or recent book: ${displayedBook.title}`,
  );
  if (/[\u0900-\u097F]/.test(displayedBook.title)) {
    assert.match(mainHtml, /<cite\b[^>]*class=["'][^"']*\bsp-cite-deva\b[^"']*["'][^>]*lang=["']hi["']/i);
  } else {
    assert.match(mainHtml, /<cite\b[^>]*class=["'][^"']*\bsp-cite-latin\b[^"']*["']/i);
  }
  assert.match(mainHtml, /href=["']https:\/\/nownownow\.com\/about["']/i);
  assert.doesNotMatch(mainHtml, /rel=["'][^"']*(?:noopener|noreferrer)/i);
});

test("buildNowReadingItem handles null currentBook with recent-book fallback and Latin-script titles", () => {
  const recentFinished = {
    slug: "the-white-tiger",
    title: "The White Tiger",
    author: "Aravind Adiga",
    finishedAt: "2026-10-12T10:00:00.000Z",
    finishedDateIso: "2026-10-12",
    rating: 4,
    pages: 320,
    format: "paperback",
    language: "english",
    cover: null,
    thumb: null,
  };

  const whenNull = buildNowReadingItem(null, recentFinished);
  assert.ok(Array.isArray(whenNull), "null currentBook with recent finished book must return segments");
  assert.equal(whenNull[0], "Recently finished ", "null currentBook must say 'Recently finished ', never 'Currently reading '");
  assert.deepEqual(whenNull[1], {
    type: "cite",
    text: "The White Tiger",
    script: "latin",
  });
  assert.ok(
    !whenNull.some((s) => typeof s === "object" && s.script === "devanagari"),
    "Latin-script title must not use devanagari script",
  );

  assert.equal(
    buildNowReadingItem(null, null),
    null,
    "null currentBook with no recent finished book must return null",
  );

  const latinCurrent = {
    slug: "project-hail-mary",
    title: "Project Hail Mary",
    author: "Andy Weir",
    startedAt: null,
    startedDateIso: null,
    progress: 50,
    pages: 496,
    format: "kindle",
    language: "english",
    cover: null,
  };
  const whenLatin = buildNowReadingItem(latinCurrent, recentFinished);
  assert.ok(Array.isArray(whenLatin));
  assert.equal(whenLatin[0], "Currently reading ");
  assert.deepEqual(whenLatin[1], {
    type: "cite",
    text: "Project Hail Mary",
    script: "latin",
  });
  assert.equal(whenLatin[2], " by Andy Weir.");
});

test("/ai renders approved sections, shared date format, and compact footer", async () => {
  const { html, mainHtml, footerHtml, mainText } = await readRoute("ai.html");
  assertSmallPageBaseline("/ai", html, footerHtml, mainText);

  assert.match(mainHtml, /<h1\b[^>]*>\s*AI\s*<\/h1>/i);
  assert.ok(mainText.includes("How I use AI, and where I stop."));
  assert.match(
    mainHtml,
    /<time\b[^>]*datetime=["']\d{4}-\d{2}-\d{2}["'][^>]*>Updated \d{2} [A-Z][a-z]{2} \d{4}<\/time>/,
  );
  assert.ok(mainText.includes("What it does for me"));
  assert.ok(mainText.includes("What stays mine"));
  assert.ok(mainText.includes("The photographs are mine. I do not publish AI-generated images as photography."));
});

test("/colophon lists all four locally served fonts, shared date format, and compact footer", async () => {
  const { html, mainHtml, footerHtml, mainText } = await readRoute("colophon.html");
  assertSmallPageBaseline("/colophon", html, footerHtml, mainText);

  assert.match(mainHtml, /<h1\b[^>]*>\s*Colophon\s*<\/h1>/i);
  assert.match(
    mainHtml,
    /<time\b[^>]*datetime=["']\d{4}-\d{2}-\d{2}["'][^>]*>Updated \d{2} [A-Z][a-z]{2} \d{4}<\/time>/,
  );
  assert.ok(
    mainText.includes(
      "EB Garamond (headings), Schibsted Grotesk (body), IBM Plex Mono (dates, details), and Tiro Devanagari Hindi (Hindi), served from this site.",
    ),
    "/colophon must list the four approved self-hosted fonts",
  );
  assert.match(mainHtml, /<a\b[^>]*href=["']\/ai["'][^>]*>How I use it<\/a>/i);

  // Confirm all four fonts really are served locally from dist/ before claiming "served from this site".
  const astroDir = join(distDir, "_astro");
  const cssFiles = (await readdir(astroDir)).filter((f) => f.endsWith(".css"));
  const allCss = (await Promise.all(cssFiles.map((f) => readFile(join(astroDir, f), "utf8")))).join("\n");
  for (const family of ["eb-garamond", "schibsted-grotesk", "ibm-plex-mono", "tiro-devanagari-hindi"]) {
    assert.ok(allCss.toLowerCase().includes(family), `Local self-hosted font missing for ${family}`);
  }
});

test("/socials replaces Goodreads with /library, keeps email_off, and uses right arrow for Email and Library", async () => {
  const { html, mainHtml, footerHtml, mainText } = await readRoute("socials.html");
  assertSmallPageBaseline("/socials", html, footerHtml, mainText);

  assert.match(mainHtml, /<h1\b[^>]*>\s*Socials\s*<\/h1>/i);
  assert.ok(mainHtml.includes("<!--email_off-->"), "/socials must preserve <!--email_off-->");
  assert.ok(mainHtml.includes("<!--/email_off-->"), "/socials must preserve <!--/email_off-->");
  assert.doesNotMatch(mainHtml, /goodreads/i, "/socials must replace Goodreads with /library");

  assert.match(mainHtml, /href=["']mailto:hi@ritikpatni\.me["']/i);
  assert.match(mainHtml, /href=["']\/library["']/i, "/socials must link to /library");
  assert.ok(mainText.includes("Library"), "/socials must display Library");
  assert.ok(mainText.includes("What I am reading."), "/socials must keep Library description");
  assert.match(mainHtml, /href=["']\/contact["']/i);

  // Check Email and Library use right-arrow path (M5 12h14) and no noopener rel
  const emailRow = mainHtml.match(/<a\b[^>]*href=["']mailto:hi@ritikpatni\.me["'][^>]*>[\s\S]*?<\/a>/i)?.[0] ?? "";
  assert.match(emailRow, /M5 12h14/, "Email row must use plain right arrow");
  assert.doesNotMatch(emailRow, /\brel=/i, "Email row must not set rel");
  assert.doesNotMatch(emailRow, /<button\b/i, "Email Copy button must not be nested inside the mailto link");
  assert.match(
    mainHtml,
    /<!--email_off-->[\s\S]*?<a\b[^>]*href=["']mailto:hi@ritikpatni\.me["'][^>]*>[\s\S]*?<\/a>[\s\S]*?data-email-copy\b[\s\S]*?<button\b[^>]*data-copy-email=["']hi@ritikpatni\.me["'][^>]*\bhidden\b[^>]*>[\s\S]*?data-copy-status\b[\s\S]*?<!--\/email_off-->/i,
    "/socials must include shared no-JS-hidden EmailCopyButton as a sibling of the Email link inside email_off",
  );

  const libraryRow = mainHtml.match(/<a\b[^>]*href=["']\/library["'][^>]*>[\s\S]*?<\/a>/i)?.[0] ?? "";
  assert.match(libraryRow, /M5 12h14/, "Library row must use plain right arrow");
  assert.doesNotMatch(libraryRow, /\brel=/i, "Library row must not set rel");

  const githubRow = mainHtml.match(/<a\b[^>]*href=["']https:\/\/github\.com\/RitikPatni["'][^>]*>[\s\S]*?<\/a>/i)?.[0] ?? "";
  assert.match(githubRow, /M7 17\s*L?\s*17 7/i, "External rows must use diagonal external arrow");
  assert.match(githubRow, /rel=["']me noopener noreferrer["']/i);
});

test("/uses drops small subgroup badges, puts MonoLisa under Font, keeps Hyper, and uses shared layout", async () => {
  const { html, mainHtml, footerHtml, mainText } = await readRoute("uses.html");
  assertSmallPageBaseline("/uses", html, footerHtml, mainText);

  assert.match(mainHtml, /<h1\b[^>]*>\s*Uses\s*<\/h1>/i);
  assert.doesNotMatch(mainHtml, /uses-card__badge|uses-section__index|sp-subgroup-badge/, "/uses must drop small subgroup badges");
  assert.match(mainHtml, /<h3\b[^>]*>\s*Font\s*<\/h3>/i, "/uses must have a dedicated Font subgroup");
  assert.ok(mainText.includes("MonoLisa"), "/uses must list MonoLisa");
  assert.ok(mainText.includes("Hyper"), "/uses must keep Hyper");
  assert.ok(mainText.includes("This page evolves as my setup changes."));

  // Verify MonoLisa sits inside the Font subgroup, not Daily drivers
  const fontSubgroup =
    mainHtml.match(/<article\b[^>]*>[\s\S]*?<h3\b[^>]*>\s*Font\s*<\/h3>[\s\S]*?<\/article>/i)?.[0] ?? "";
  assert.ok(fontSubgroup.includes("MonoLisa"), "MonoLisa must be inside the Font subgroup");

  const dailySubgroup =
    mainHtml.match(/<article\b[^>]*>[\s\S]*?<h3\b[^>]*>\s*Daily drivers\s*<\/h3>[\s\S]*?<\/article>/i)?.[0] ?? "";
  assert.ok(dailySubgroup.includes("Hyper"), "Hyper must remain in Daily drivers");
  assert.ok(!dailySubgroup.includes("MonoLisa"), "MonoLisa must not remain in Daily drivers");
});

test("/404 is noindex, renders dark and light red-headed vulture SVGs, and provides three ruled doors", async () => {
  const { html, mainHtml, footerHtml, mainText } = await readRoute("404.html");
  assertSmallPageBaseline("/404", html, footerHtml, mainText);

  assert.match(html, /<meta\b[^>]*name=["']robots["'][^>]*content=["']noindex, follow["']/i);
  assert.doesNotMatch(html, /<link\b[^>]*rel=["']canonical["']/i);
  assert.match(mainHtml, /<h1\b[^>]*>\s*Page not found\s*<\/h1>/i);
  assert.ok(mainText.includes("Nothing lives at this address. It may have moved, or the link had a typo."));

  assert.match(mainHtml, /src=["']\/artwork\/vulture-dark-red\.svg["']/i);
  assert.match(mainHtml, /src=["']\/artwork\/vulture-light-red\.svg["']/i);
  assert.ok(existsSync(join(distDir, "artwork/vulture-dark-red.svg")));
  assert.ok(existsSync(join(distDir, "artwork/vulture-light-red.svg")));

  for (const [href, name, detail] of [
    ["/", "Home", "Start over"],
    ["/blog", "Notes", "Posts and newsletter"],
    ["/photography", "Gallery", "Wildlife photography"],
  ]) {
    const escaped = href.replace("/", "\\/");
    assert.match(mainHtml, new RegExp(`href=["']${escaped}["']`, "i"), `/404 missing ${href}`);
    assert.ok(mainText.includes(name), `/404 missing ${name}`);
    assert.ok(mainText.includes(detail), `/404 missing ${detail}`);
  }
});

test("shared date helper is consolidated in src/utils/date.ts and motion/theme rules are clean", async () => {
  const [dateTs, nowTs, aiTs] = await Promise.all([
    readFile(join(rootDir, "src/utils/date.ts"), "utf8"),
    readFile(join(rootDir, "src/data/now.ts"), "utf8"),
    readFile(join(rootDir, "src/data/ai.ts"), "utf8"),
  ]);

  assert.match(dateTs, /export\s+(?:const|function)\s+formatUpdatedDate\b/);
  assert.doesNotMatch(nowTs, /function\s+formatNowUpdated\b/);
  assert.doesNotMatch(aiTs, /function\s+formatAiUpdated\b/);

  const astroDir = join(distDir, "_astro");
  const cssFiles = (await readdir(astroDir)).filter((f) => f.endsWith(".css"));
  const notFoundHtml = await readFile(join(distDir, "404.html"), "utf8");
  const inlineStyles = [...notFoundHtml.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)]
    .map((m) => m[1])
    .join("\n");
  const allCss = [
    ...(await Promise.all(cssFiles.map((f) => readFile(join(astroDir, f), "utf8")))),
    inlineStyles,
  ].join("\n");

  // 404 vulture follows OS theme without JS
  assert.match(allCss, /sp-drawing-img--dark/);
  assert.match(allCss, /sp-drawing-img--light/);
  assert.match(allCss, /prefers-color-scheme\s*:\s*dark[\s\S]*sp-drawing-img--dark/);

  // Cleanup #12: 404 bottom padding at desktop/tablet, stale selectors/alias/mixin removed
  assert.match(
    allCss,
    /\.sp-section--not-found:last-child\{[^}]*padding-block-end:2rem/,
    "404 section must keep 2rem bottom padding above footer on desktop/tablet",
  );
  assert.doesNotMatch(allCss, /\.uses-card\b|\.uses-item\b/, "Unused .uses-card/.uses-item selectors must be removed");
  assert.doesNotMatch(allCss, /--font-devanagari\s*:/, "Orphaned --font-devanagari alias must be removed");
  assert.ok(!existsSync(join(rootDir, "src/styles/_hit-target.scss")), "Orphaned _hit-target.scss mixin must be deleted");

  // Legacy per-page stylesheets replaced by shared _small-pages.scss are removed
  for (const legacy of [
    "src/pages/now/_now.scss",
    "src/pages/ai/_ai.scss",
    "src/pages/colophon/_colophon.scss",
    "src/pages/socials/_socials.scss",
    "src/pages/uses/_uses.scss",
  ]) {
    assert.ok(!existsSync(join(rootDir, legacy)), `Stale stylesheet should be removed: ${legacy}`);
  }
});
