import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import { BLOG_TAGS, BLOG_TAG_META } from "../src/config/tags.ts";
import { insertWordBreaks } from "../src/utils/excerpt.ts";

const rootDir = process.cwd();
const distDir = join(rootDir, "dist");

const stripTags = (html) =>
  html
    .replace(/<script\b[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[\s\S]*?<\/style>/gi, " ")
    .replace(/<wbr\s*\/?>/gi, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&rsquo;/g, "'")
    .replace(/&ldquo;/g, '"')
    .replace(/&rdquo;/g, '"')
    .replace(/&rarr;/g, "→")
    .replace(/&larr;/g, "←")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const DISPLAY_DATE_RE = /^\d{2} [A-Z][a-z]{2} \d{4}$/;

const REMOVED_UNFINISHED_BOOK_SLUGS = [
  "a-dream-of-spring-a-song-of-ice-and-fire-7",
  "a-fine-balance",
  "big-magic",
  "black-box-thinking-why-some-people-never-learn-from-their-mistakes-but-some-do",
  "build-your-dream-network-forging-powerful-relationships-in-a-hyper-connected-world",
  "design-justice-community-led-practices-to-build-the-worlds-we-need",
  "don-t-overthink-it-make-easier-decisions-stop-second-guessing-and-bring-more-joy-to-your-life",
  "elon-musk-tesla-spacex-and-the-quest-for-a-fantastic-future",
  "essentialism-the-disciplined-pursuit-of-less",
  "from-third-world-to-first-the-singapore-story-1965-2000",
  "genghis-khan-and-the-making-of-the-modern-world",
  "house-of-earth-and-blood-crescent-city-1",
  "how-to-break-up-with-your-phone-the-30-day-plan-to-take-back-your-life",
  "leading-business-and-leadership-skills-from-the-iconic-football-manager",
  "make-time-how-to-focus-on-what-matters-every-day",
  "man-s-search-for-meaning",
  "moonwalking-with-einstein-the-art-and-science-of-remembering-everything",
  "outliers-the-story-of-success",
  "quiet",
  "rebecca",
  "weapons-of-math-destruction-how-big-data-increases-inequality-and-threatens-democracy",
  "why-we-sleep-unlocking-the-power-of-sleep-and-dreams",
];

// Spec section 11 row 1: /newsletter -> redirects to /archive?type=newsletter
test("spec §11: /newsletter redirects to /archive?type=newsletter and is excluded from sitemap", async () => {
  const filePath = join(distDir, "newsletter.html");
  assert.ok(existsSync(filePath), "Expected dist/newsletter.html redirect page");
  const html = await readFile(filePath, "utf8");

  assert.match(html, /<meta\b[^>]*name=["']robots["'][^>]*content=["']noindex,\s*follow["']/i);
  assert.match(
    html,
    /<meta\b[^>]*http-equiv=["']refresh["'][^>]*content=["']0;\s*url=\/archive\?type=newsletter["']/i,
  );
  assert.match(html, /window\.location\.replace\(["']\/archive\?type=newsletter["']\)/);
  assert.match(html, /href=["']\/archive\?type=newsletter["']/);

  const sitemap = await readFile(join(distDir, "sitemap.xml"), "utf8");
  assert.doesNotMatch(sitemap, /<loc>https:\/\/ritikpatni\.me\/newsletter<\/loc>/);
});

// Spec section 11 row 2: /newsletter/<issue> -> unchanged URL, restyled
test("spec §11: every published /newsletter/<issue> stays live, restyled, with self-canonical URL", async () => {
  const sourceFiles = (await readdir(join(rootDir, "src/content/newsletter")))
    .filter((file) => file.endsWith(".md"));
  const publishedSlugs = [];
  for (const file of sourceFiles) {
    const raw = await readFile(join(rootDir, "src/content/newsletter", file), "utf8");
    if (!/\bdraft:\s*true\b/i.test(raw)) {
      publishedSlugs.push(file.replace(/\.md$/, ""));
    }
  }
  assert.ok(publishedSlugs.length >= 35, `Expected published newsletter issues, got ${publishedSlugs.length}`);

  for (const slug of publishedSlugs) {
    const outPath = join(distDir, "newsletter", `${slug}.html`);
    assert.ok(existsSync(outPath), `Missing built newsletter issue /newsletter/${slug}`);
  }

  const sampleSlug = publishedSlugs[0];
  const sampleHtml = await readFile(join(distDir, "newsletter", `${sampleSlug}.html`), "utf8");
  assert.match(sampleHtml, /class=["'][^"']*\bpost-reading\b/i, "Newsletter issue should use restyled .post-reading layout");
  assert.match(sampleHtml, /class=["'][^"']*\bslug-prose\b/i, "Newsletter issue should use .slug-prose");
  assert.match(
    sampleHtml,
    new RegExp(`<link\\b[^>]*rel=["']canonical["'][^>]*href=["']https://ritikpatni\\.me/newsletter/${sampleSlug}["']`, "i"),
    "Newsletter issue canonical URL must point to its own /newsletter/<slug> URL",
  );
  assert.match(sampleHtml, /href=["']\/archive\?type=newsletter["']/i, "Newsletter issue should link back to /archive?type=newsletter");
});

// Spec section 11 row 3: /resources -> redirects to /bookmarks
test("spec §11: /resources redirects to /bookmarks and is excluded from sitemap", async () => {
  const filePath = join(distDir, "resources.html");
  assert.ok(existsSync(filePath), "Expected dist/resources.html redirect page");
  const html = await readFile(filePath, "utf8");

  assert.match(html, /<meta\b[^>]*name=["']robots["'][^>]*content=["']noindex,\s*follow["']/i);
  assert.match(
    html,
    /<meta\b[^>]*http-equiv=["']refresh["'][^>]*content=["']0;\s*url=\/bookmarks["']/i,
  );
  assert.match(html, /window\.location\.replace\(["']\/bookmarks["']\)/);
  assert.match(html, /href=["']\/bookmarks["']/);

  const sitemap = await readFile(join(distDir, "sitemap.xml"), "utf8");
  assert.doesNotMatch(sitemap, /<loc>https:\/\/ritikpatni\.me\/resources<\/loc>/);
});

// Spec section 11 row 4: /resources/<entry> -> unchanged URL, restyled
test("spec §11: /resources/koboyo-icons-original remains live and restyled", async () => {
  const outPath = join(distDir, "resources/koboyo-icons-original.html");
  assert.ok(existsSync(outPath), "Expected dist/resources/koboyo-icons-original.html");
  const html = await readFile(outPath, "utf8");
  assert.match(html, /class=["'][^"']*\bpost-reading\b/i, "Resource entry should use restyled .post-reading layout");
  assert.match(html, /class=["'][^"']*\bslug-prose\b/i, "Resource entry should use .slug-prose");
  assert.match(
    html,
    /<link\b[^>]*rel=["']canonical["'][^>]*href=["']https:\/\/ritikpatni\.me\/resources\/koboyo-icons-original["']/i,
  );
  assert.match(html, /href=["']\/bookmarks["']/i, "Resource entry should link back to /bookmarks");
});

// Spec section 11 row 5: /subscribe -> approved Subscribe page (readable feeds page)
test("spec §11: /subscribe renders approved Subscribe page with RSS URL, AT Protocol URI, recent items, and sitemap entry", async () => {
  const outPath = join(distDir, "subscribe.html");
  assert.ok(existsSync(outPath), "Expected dist/subscribe.html");
  const html = await readFile(outPath, "utf8");
  const main = html.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i)?.[1] ?? "";
  const text = stripTags(main);

  assert.ok(text.includes("Subscribe"), "/subscribe must have Subscribe heading");
  assert.ok(text.includes("Two ways to follow new writing. Pick either."), "/subscribe must include approved lead copy");
  assert.ok(text.includes("https://ritikpatni.me/rss.xml"), "/subscribe must display RSS feed URL");
  assert.ok(text.includes("Copy feed URL"), "/subscribe must include Copy feed URL button");
  assert.ok(text.includes("AT Protocol (Standard.site)"), "/subscribe must include AT Protocol section");
  assert.ok(text.includes("at://did:plc:53jkze3ofomdesnodoz5i34y/site.standard.publication/3lwafzkjqm25s"));
  assert.ok(text.includes("Copy AT-URI"), "/subscribe must include Copy AT-URI button");
  assert.ok(text.includes("Recent items in the feed"), "/subscribe must include recent items list");
  assert.match(main, /href=["']\/rss\.xml["']/i);
  assert.match(main, /href=["']\/bookmarks["']/i);
  assert.match(main, /<noscript>[\s\S]*?\[data-copy-btn\][\s\S]*?display:\s*none/i, "/subscribe must hide copy buttons without JS");
  assert.match(main, /data-copy-error\b[^>]*role=["']alert["']/i, "/subscribe must have visible alert element for copy failures");
  assert.doesNotMatch(text, /[·\u2014]/, "/subscribe must not contain middots or em dashes");

  const sitemap = await readFile(join(distDir, "sitemap.xml"), "utf8");
  assert.match(sitemap, /<loc>https:\/\/ritikpatni\.me\/subscribe<\/loc>/);
});

// Spec section 11 row 6: /rss.xml -> unchanged in shape, plain XML, no xml-stylesheet
test("spec §11: /rss.xml is plain RSS 2.0 XML with no xml-stylesheet line", async () => {
  const rssPath = join(distDir, "rss.xml");
  assert.ok(existsSync(rssPath), "Expected dist/rss.xml");
  const xml = await readFile(rssPath, "utf8");

  assert.doesNotMatch(xml, /<\?xml-stylesheet\b/i, "rss.xml must have no xml-stylesheet processing instruction");
  assert.match(xml, /<rss\b[^>]*version=["']2\.0["']/i, "rss.xml must be RSS 2.0");
  assert.match(xml, /<channel>[\s\S]*<title>Ritik Patni<\/title>/i);
  assert.match(xml, /<item>[\s\S]*<link>https:\/\/ritikpatni\.me\/blog\//i);
  assert.match(xml, /<item>[\s\S]*<link>https:\/\/ritikpatni\.me\/newsletter\//i);
});

// Spec section 11 row 7: /contact -> real page in sitemap
test("spec §11: /contact is a real page (no refresh redirect or noindex) and is in sitemap", async () => {
  const contactPath = join(distDir, "contact.html");
  assert.ok(existsSync(contactPath), "Expected dist/contact.html");
  const html = await readFile(contactPath, "utf8");

  assert.doesNotMatch(html, /http-equiv=["']refresh["']/i);
  assert.doesNotMatch(html, /content=["'][^"']*noindex/i);

  const sitemap = await readFile(join(distDir, "sitemap.xml"), "utf8");
  assert.match(sitemap, /<loc>https:\/\/ritikpatni\.me\/contact<\/loc>/);
});

// Spec section 11 row 8: unfinished /library/books/<slug> redirect to /library; real highlights stay
test("spec §11: unfinished book URLs redirect to /library while real-content highlights stay", async () => {
  const redirects = await readFile(join(distDir, "_redirects"), "utf8");
  for (const slug of REMOVED_UNFINISHED_BOOK_SLUGS) {
    assert.ok(!existsSync(join(distDir, "library/books", `${slug}.html`)));
    assert.match(
      redirects,
      new RegExp(`^/library/books/${slug.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s+/library\\s+301\\s*$`, "m"),
    );
  }
  assert.ok(existsSync(join(distDir, "library/highlights/why-we-sleep.html")));
});

// Task 7 requirements: /bookmarks empty state, no Blogroll, /coding Bookmarks link, Archive Newsletter filter
test("Task 7: /bookmarks renders approved empty state with no private bookmark data and no Blogroll anywhere", async () => {
  const bmPath = join(distDir, "bookmarks.html");
  assert.ok(existsSync(bmPath), "Expected dist/bookmarks.html");
  const html = await readFile(bmPath, "utf8");
  const main = html.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i)?.[1] ?? "";
  const text = stripTags(main);

  assert.ok(text.includes("Bookmarks"));
  assert.ok(text.includes("Links worth keeping."));
  assert.ok(text.includes("Nothing shared here yet."));
  assert.ok(!text.includes("0 public bookmarks"), "Approved decision cut the '0 public bookmarks' count");
  assert.match(main, /href=["']\/tags\/reading["']/i);
  assert.match(main, /href=["']\/resources\/koboyo-icons-original["']/i);
  assert.match(main, /href=["']\/subscribe["']/i);
  assert.doesNotMatch(text, /[·\u2014]/);

  // No blogroll route or links
  assert.ok(!existsSync(join(distDir, "blogroll.html")), "Blogroll must not be built");
  assert.ok(!existsSync(join(distDir, "blogroll.opml")), "Blogroll OPML must not be built");

  const sitemap = await readFile(join(distDir, "sitemap.xml"), "utf8");
  assert.match(sitemap, /<loc>https:\/\/ritikpatni\.me\/bookmarks<\/loc>/);
  assert.doesNotMatch(sitemap, /blogroll/i);

  // /coding Elsewhere Bookmarks link now points to /bookmarks
  const codingHtml = await readFile(join(distDir, "coding.html"), "utf8");
  assert.match(codingHtml, /href=["']\/bookmarks["']/i, "/coding must link Bookmarks to /bookmarks");
  assert.doesNotMatch(codingHtml, /href=["']\/resources["']/i, "/coding must no longer link to /resources");
});

test("Task 7: /archive has Newsletter filter, DD Mon YYYY dates, Notes label, and /subscribe link", async () => {
  const archiveHtml = await readFile(join(distDir, "archive.html"), "utf8");
  const main = archiveHtml.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i)?.[1] ?? "";
  const text = stripTags(main);

  assert.ok(text.includes("including the Reading List archive."));
  assert.match(main, /data-archive-filter=["']newsletter["']/i);
  assert.match(main, /href=["']\/archive\?type=newsletter["']/i);
  assert.match(main, /href=["']\/subscribe["']/i);
  assert.ok(text.includes("Notes"), "/archive filter pill must be labelled Notes");
  assert.ok(text.includes("Newsletter"), "/archive filter pill must be labelled Newsletter");

  const times = [...main.matchAll(/<time\b[^>]*>([\s\S]*?)<\/time>/gi)].map((m) => stripTags(m[1]));
  assert.ok(times.length > 50);
  for (const label of times) {
    assert.match(label, DISPLAY_DATE_RE, `Archive date '${label}' must match DD Mon YYYY`);
  }
});

test("Task 7: /tags and /tags/frontend match approved listing layout and DD Mon YYYY dates", async () => {
  const tagsHtml = await readFile(join(distDir, "tags.html"), "utf8");
  const tagsMain = tagsHtml.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i)?.[1] ?? "";
  const tagsText = stripTags(tagsMain);
  assert.ok(tagsText.includes("Notes grouped by topic. A topic gets a page once it holds at least three published notes."));
  assert.match(tagsText, /\b\d+ topics\b/);
  assert.match(tagsText, /\b\d+ published notes\b/);
  assert.match(tagsMain, /href=["']\/archive["']/i);

  const feHtml = await readFile(join(distDir, "tags/frontend.html"), "utf8");
  const feMain = feHtml.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i)?.[1] ?? "";
  const feTimes = [...feMain.matchAll(/<time\b[^>]*>([\s\S]*?)<\/time>/gi)].map((m) => stripTags(m[1]));
  assert.ok(feTimes.length >= 3);
  for (const label of feTimes) {
    assert.match(label, DISPLAY_DATE_RE, `Tag page date '${label}' must match DD Mon YYYY`);
  }
});

test("L20: every topic description in src/config/tags.ts is one plain sentence rendered on /tags and topic pages", async () => {
  const firstWords = new Set();
  const stockPhraseRe = /\b(?:thoughtful|deep dive|genuinely)\b|field notes on everything/i;

  for (const tag of BLOG_TAGS) {
    const desc = BLOG_TAG_META[tag].description;
    assert.equal(desc, desc.trim(), `${tag}: description must not have leading/trailing whitespace`);
    assert.doesNotMatch(desc, /[\r\n]/, `${tag}: description must be a single line`);
    assert.match(desc, /^[A-Z][a-zA-Z0-9, '-]+\.$/, `${tag}: description must be sentence-case prose ending in a single full stop`);
    assert.equal((desc.match(/\./g) ?? []).length, 1, `${tag}: description must have exactly one full stop`);
    assert.doesNotMatch(desc, /[!?]/, `${tag}: description must be one plain sentence without ! or ?`);
    assert.doesNotMatch(desc, /[\u2014\u2013\u00b7]/, `${tag}: description must not contain em/en dashes or middots`);
    assert.doesNotMatch(desc, stockPhraseRe, `${tag}: description must avoid stock phrases`);
    assert.ok(
      desc.length >= 60 && desc.length <= 110,
      `${tag}: description length (${desc.length}) must be within 60-110 chars`,
    );
    firstWords.add(desc.split(/\s+/)[0].toLowerCase());
  }

  assert.ok(
    firstWords.size > 1,
    "Topic descriptions must not all start with the same word",
  );

  const tagsHtml = await readFile(join(distDir, "tags.html"), "utf8");
  for (const tag of BLOG_TAGS) {
    const tagPagePath = join(distDir, "tags", `${tag}.html`);
    if (!existsSync(tagPagePath)) continue;

    const desc = BLOG_TAG_META[tag].description;
    assert.ok(tagsHtml.includes(desc), `/tags must render description for ${tag}`);

    const pageHtml = await readFile(tagPagePath, "utf8");
    const leadMatch = pageHtml.match(/<p\b[^>]*class=["'][^"']*\blisting-lead\b[^"']*["'][^>]*>([\s\S]*?)<\/p>/i);
    assert.equal(stripTags(leadMatch?.[1] ?? ""), desc, `/tags/${tag} lead must match topic description`);

    const metaDesc = pageHtml.match(/<meta\b[^>]*name=["']description["'][^>]*content=["']([^"']+)["']/i)?.[1];
    const ogDesc = pageHtml.match(/<meta\b[^>]*property=["']og:description["'][^>]*content=["']([^"']+)["']/i)?.[1];
    const twDesc = pageHtml.match(/<meta\b[^>]*name=["']twitter:description["'][^>]*content=["']([^"']+)["']/i)?.[1];
    assert.equal(metaDesc, desc, `/tags/${tag} meta description must match topic description`);
    assert.equal(ogDesc, desc, `/tags/${tag} og:description must match topic description`);
    assert.equal(twDesc, desc, `/tags/${tag} twitter:description must match topic description`);
  }
});

test("Task 7: /search has approved lead, loading skeleton, 3-signal error state, and real entry count", async () => {
  const searchHtml = await readFile(join(distDir, "search.html"), "utf8");
  const main = searchHtml.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i)?.[1] ?? "";
  const text = stripTags(main);

  assert.ok(text.includes("Full-text search across notes, reading lists, books, and highlights."));
  assert.ok(text.includes("Search by word or title"));
  assert.ok(text.includes("Search index failed to load"));
  assert.ok(text.includes("Browse by topic"));

  // Entry count on /search matches /archive
  const archiveHtml = await readFile(join(distDir, "archive.html"), "utf8");
  const archiveCount = archiveHtml.match(/(\d+) entries from \d{4} to \d{4}/)?.[1];
  assert.ok(archiveCount, "Expected entry count on /archive");
  assert.ok(
    text.includes(`All ${archiveCount} entries by year`),
    `Expected /search to show 'All ${archiveCount} entries by year' matching /archive`,
  );
});

test("Task 7: public/llms.txt lists /bookmarks and /subscribe", async () => {
  const llms = await readFile(join(rootDir, "public/llms.txt"), "utf8");
  assert.match(llms, /https:\/\/ritikpatni\.me\/bookmarks\b/);
  assert.match(llms, /https:\/\/ritikpatni\.me\/subscribe\b/);
  assert.match(llms, /https:\/\/ritikpatni\.me\/rss\.xml\b/);
  assert.doesNotMatch(llms, /blogroll/i);
});

test("cleanup #11: listing kbd hint is fine-pointer+JS only, AT Protocol gap not doubled, filter pills instant on keyboard, and prose URLs/hashtags/email wrap cleanly", async () => {
  const astroDir = join(distDir, "_astro");
  const cssFiles = (await readdir(astroDir)).filter((f) => f.endsWith(".css"));
  const allCss = (
    await Promise.all(cssFiles.map((f) => readFile(join(astroDir, f), "utf8")))
  ).join("\n");

  assert.match(
    allCss,
    /\.listing-page\s+\.listing-kbd\{[^}]*display:none/,
    ".listing-kbd must be hidden by default (hidden on touch and no-JS)",
  );
  assert.match(
    allCss,
    /@media\s*\(hover:\s*hover\)\s*and\s*\(pointer:\s*fine\)\s*and\s*\(scripting:\s*enabled\)/,
    ".listing-kbd must only show for hover-capable fine pointers with scripting enabled",
  );
  assert.match(
    allCss,
    /\.subscribe-section:not\(\.subscribe-section--first\)/,
    "Mobile subscribe-section padding must not override .subscribe-section--first",
  );
  assert.match(
    allCss,
    /:root\[data-input-modality=keyboard\][^}]*\.listing-filter-pill\{[^}]*transition:none/,
    "Archive filter pills must not animate when activated by keyboard",
  );

  const newsletterHtml = await readFile(
    join(distDir, "newsletter/weekly-notes-14.html"),
    "utf8",
  );
  assert.match(
    newsletterHtml,
    /#Worst<wbr\s*\/?>Work<wbr\s*\/?>Wednesday/,
    "Long CamelCase hashtags in newsletter issues must include <wbr> word boundaries",
  );
  assert.match(
    newsletterHtml,
    /https:\/\/<wbr\s*\/?>twitter\.<wbr\s*\/?>com\/<wbr\s*\/?>/,
    "Raw URLs in newsletter issues must include <wbr> break points",
  );
  assert.match(
    newsletterHtml,
    /<!--email_off-->[\s\S]*hi@<wbr\s*\/?>ritikpatni\.me[\s\S]*<!--\/email_off-->/,
    "Footer email must break cleanly at @ while keeping <!--email_off--> wrapper",
  );
});

test("insertWordBreaks leaves numeric HTML entities and code blocks intact while breaking URLs and CamelCase hashtags", () => {
  assert.equal(
    insertWordBreaks("<p>Use &#x3C;dialog&#x3E; and &#39;quotes&#39; safely.</p>"),
    "<p>Use &#x3C;dialog&#x3E; and &#39;quotes&#39; safely.</p>",
  );
  assert.equal(
    insertWordBreaks("<pre><code>https://example.com/a/b #WorstWorkWednesday</code></pre>"),
    "<pre><code>https://example.com/a/b #WorstWorkWednesday</code></pre>",
  );
  assert.equal(
    insertWordBreaks("<p>#WorstWorkWednesday</p>"),
    "<p>#Worst<wbr />Work<wbr />Wednesday</p>",
  );
});
