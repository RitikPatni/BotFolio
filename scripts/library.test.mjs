import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import { stripHtmlTags as stripTags } from "./lib/library-snapshot.mjs";

const rootDir = process.cwd();
const distDir = join(rootDir, "dist");
const DISPLAY_DATE_RE = /^\d{2} [A-Z][a-z]{2} \d{4}$/;

async function loadRedirectBookSlugs() {
  const raw = await readFile(join(rootDir, "public/_redirects"), "utf8");
  return [...raw.matchAll(/^\/library\/books\/([^\s]+)\s+\/library\s+301\s*$/gm)].map((m) => m[1]);
}

async function loadLibraryData() {
  const dataPath = join(rootDir, "src/data/library.json");
  assert.ok(existsSync(dataPath), "Expected src/data/library.json");
  const raw = await readFile(dataPath, "utf8");
  return { raw, data: JSON.parse(raw) };
}

test("src/data/library.json matches snapshot finished count, preserves newest-first ordering, has valid currently_reading, and no private/secret fields", async () => {
  const { raw, data } = await loadLibraryData();
  const { istIsoDate } = await import("../src/utils/date.ts");

  assert.ok(Array.isArray(data.books) && data.books.length > 0, "Expected finished books in library.json");
  const snapshotPath = process.env.LIBRARY_SNAPSHOT_PATH;
  if (snapshotPath && existsSync(snapshotPath)) {
    const snapshot = JSON.parse(await readFile(snapshotPath, "utf8"));
    const expectedFinished = (snapshot.books || []).filter((b) => b.status === "finished").length;
    assert.equal(data.books.length, expectedFinished, "library.json finished count must match snapshot");
    const snapCur = (snapshot.books || [])
      .filter((b) => b.status === "currently_reading")
      .sort((a, b) => new Date(b.started_reading_at || 0).getTime() - new Date(a.started_reading_at || 0).getTime())[0];
    if (snapCur) {
      assert.equal(data.currentBook?.title, String(snapCur.title || "").replace(/\s+/g, " ").trim());
      if (typeof snapCur.progress === "number" && Number.isFinite(snapCur.progress)) {
        assert.equal(data.currentBook?.progress, Math.round(snapCur.progress * 100));
      }
    } else {
      assert.equal(data.currentBook, null);
    }
  }

  let prevMs = Infinity;
  const seenSlugs = new Set();
  for (const book of data.books) {
    assert.ok(typeof book.slug === "string" && book.slug.length > 0 && !seenSlugs.has(book.slug), `Invalid/dup slug: ${book.slug}`);
    seenSlugs.add(book.slug);
    assert.ok(typeof book.title === "string" && book.title.length > 0);
    assert.ok(book.language === "english" || book.language === "hindi");
    const ms = Date.parse(book.finishedAt);
    assert.ok(Number.isFinite(ms) && ms <= prevMs, `Out-of-order finishedAt for ${book.slug}`);
    prevMs = ms;
    assert.equal(book.finishedDateIso, istIsoDate(book.finishedAt));
  }

  if (data.currentBook !== null) {
    const cb = data.currentBook;
    assert.ok(typeof cb.slug === "string" && cb.slug.length > 0 && typeof cb.title === "string" && cb.title.length > 0);
    assert.ok(cb.language === "english" || cb.language === "hindi");
    if (cb.startedAt) assert.equal(cb.startedDateIso, istIsoDate(cb.startedAt));
    if (cb.progress !== null) assert.ok(Number.isInteger(cb.progress) && cb.progress >= 0 && cb.progress <= 100);
  }

  const humans = data.books.find((b) => b.slug === "humans");
  if (humans) {
    assert.equal(humans.cover, null);
    assert.equal(humans.thumb, null);
  }

  // Privacy guard: no tokens, emails, private notes, reader ids, or host paths
  assert.doesNotMatch(
    raw,
    /\/root\/|@gmail|readwise_token|access_token|refresh_token|client_id|api_key|private_note|is_private|reader_id|user_id|list_ids/i,
    "library.json must not contain tokens, host paths, emails, or private fields",
  );
});

test("IST finish date formatting avoids UTC day-early shift", async () => {
  const { formatIstDisplayDate, istIsoDate } = await import("../src/utils/date.ts");
  assert.equal(formatIstDisplayDate("2024-04-30T18:30:00Z"), "01 May 2024");
  assert.equal(formatIstDisplayDate("2024-05-01T18:30:00Z"), "02 May 2024");
  assert.equal(formatIstDisplayDate("2018-10-13T18:30:00Z"), "14 Oct 2018");
  assert.equal(formatIstDisplayDate("2023-12-30T18:30:00Z"), "31 Dec 2023");
  assert.equal(istIsoDate("2024-05-01T18:30:00Z"), "2024-05-02");
});

test("/library lists all finished books from library data in newest-first order, shows active currently-reading book, IST dates, URL filters, and no stray separators", async () => {
  const { data } = await loadLibraryData();
  const { formatIstDisplayDate } = await import("../src/utils/date.ts");
  const expectedCount = data.books.length;
  const html = await readFile(join(distDir, "library.html"), "utf8");
  const mainMatch = html.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i);
  assert.ok(mainMatch, "Expected <main> in dist/library.html");
  const mainHtml = mainMatch[1];
  const mainText = stripTags(mainHtml);

  // Listed finished count and order match library data (newest finished first)
  const bookRowBlocks = [...mainHtml.matchAll(/<article\b[^>]*\bdata-book-row\b[^>]*>([\s\S]*?)<\/article>/gi)];
  assert.equal(bookRowBlocks.length, expectedCount);
  const renderedSlugs = bookRowBlocks.map((m) => m[1].match(/href=["']\/library\/books\/([^"']+)["']/i)?.[1]);
  assert.deepEqual(renderedSlugs, data.books.map((b) => b.slug));

  if (data.currentBook) {
    const cb = data.currentBook;
    assert.ok(mainText.includes("Currently reading") && mainText.includes(cb.title));
    if (cb.author) assert.ok(mainText.includes(cb.author));
    if (cb.startedAt) assert.ok(mainText.includes(formatIstDisplayDate(cb.startedAt)));
    if (cb.progress !== null) assert.ok(mainText.includes(`${cb.progress}%`));
  } else if (data.books[0]) {
    assert.ok(mainText.includes(data.books[0].title));
  }

  assert.ok(mainText.includes(formatIstDisplayDate(data.books[0].finishedAt)));
  assert.ok(mainText.includes(formatIstDisplayDate(data.books.at(-1).finishedAt)));

  // URL-backed filters for Language and Highlights
  assert.match(mainHtml, /href=["']\/library\?lang=en["']/i, "Missing /library?lang=en filter link");
  assert.match(mainHtml, /href=["']\/library\?lang=hi["']/i, "Missing /library?lang=hi filter link");
  assert.match(mainHtml, /href=["']\/library\?highlights=1["']/i, "Missing /library?highlights=1 filter link");

  // All <time> elements match DD Mon YYYY
  const times = [...mainHtml.matchAll(/<time\b[^>]*>([\s\S]*?)<\/time>/gi)].map((m) => stripTags(m[1]));
  assert.ok(
    times.length >= expectedCount,
    `Expected at least ${expectedCount} formatted dates on /library, found ${times.length}`,
  );
  for (const label of times) {
    assert.match(label, DISPLAY_DATE_RE, `Library date '${label}' must match DD Mon YYYY`);
  }

  const siteCopyHtml = (mainHtml.split('<section class="notes-section"')[0] ?? mainHtml)
    .replace(/<div\b[^>]*class=["'][^"']*\bbook-plate__cover-fallback\b[^"']*["'][^>]*>[\s\S]*?(?=<span\b[^>]*class=["'][^"']*\bbook-plate__cover-hinge\b)/gi, " ")
    .replace(/<div\b[^>]*class=["'][^"']*\bbook-plate__caption\b[^"']*["'][^>]*>[\s\S]*?<\/div>/gi, " ")
    .replace(/<h2\b[^>]*id=["']recent-heading["'][^>]*>[\s\S]*?<\/h2>/gi, " ")
    .replace(/<p\b[^>]*class=["'][^"']*\brecent-author\b[^"']*["'][^>]*>[\s\S]*?<\/p>/gi, " ")
    .replace(/<div\b[^>]*class=["'][^"']*\bfact-row\b[^"']*["'][^>]*>\s*<dt\b[^>]*>Author<\/dt>[\s\S]*?<\/div>/gi, " ")
    .replace(/<h3\b[^>]*class=["'][^"']*\bbook-row-title\b[^"']*["'][^>]*>[\s\S]*?<\/h3>/gi, " ")
    .replace(/<p\b[^>]*class=["'][^"']*\bbook-row-meta\b[^"']*["'][^>]*>[\s\S]*?<\/p>/gi, " ");
  const siteCopyText = stripTags(siteCopyHtml);
  assert.ok(!siteCopyText.includes("·"), "/library site copy must not contain '·' separators");
  assert.ok(!siteCopyText.includes("—"), "/library site copy must not contain em dashes");
});

test("Home Library plate uses the real currently-reading book from Library data", async () => {
  const { data } = await loadLibraryData();
  const html = await readFile(join(distDir, "index.html"), "utf8");
  const mainMatch = html.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i);
  assert.ok(mainMatch, "Expected <main> in dist/index.html");
  const mainHtml = mainMatch[1];

  const plateMatch = mainHtml.match(/<article\b[^>]*class=["'][^"']*\bhome-book-plate\b[^"']*["'][^>]*>([\s\S]*?)<\/article>/i);
  assert.ok(plateMatch, "Expected .home-book-plate on Home");
  const plateText = stripTags(plateMatch[1]);
  const expectedPlateBook = data.currentBook ?? data.books[0];
  assert.ok(expectedPlateBook);
  if (data.currentBook) assert.ok(plateText.includes("Currently reading"));
  assert.ok(plateText.includes(expectedPlateBook.title));
  if (expectedPlateBook.author) assert.ok(plateText.includes(expectedPlateBook.author));

  const firstRowMatch = mainHtml.match(/<article\b[^>]*class=["'][^"']*\bhome-library-row\b[^"']*["'][^>]*>([\s\S]*?)<\/article>/i);
  assert.ok(firstRowMatch, "Expected .home-library-row on Home");
  if (data.books[0] && !data.books[0].publishedYear) {
    assert.ok(!stripTags(firstRowMatch[1]).includes(data.books[0].finishedDateIso.slice(0, 4)));
  }
});

test("Book pages format finish date in IST, show rating, cover-glide hook, Devanagari lang, and clean '>' from descriptions", async () => {
  const { data } = await loadLibraryData();
  const { formatIstDisplayDate } = await import("../src/utils/date.ts");
  const { cleanDescription } = await import("./library-refresh.mjs");

  assert.equal(cleanDescription(">quoted line"), "quoted line");
  assert.equal(cleanDescription("Genre:: fiction"), "");

  const ratedBook = data.books.find((b) => b.rating !== null) ?? data.books[0];
  assert.ok(ratedBook, "Expected at least one finished book");
  const bookPath = join(distDir, "library/books", `${ratedBook.slug}.html`);
  assert.ok(existsSync(bookPath), `Expected built book page for ${ratedBook.slug}`);
  const bookMain = (await readFile(bookPath, "utf8")).match(/<main\b[^>]*>([\s\S]*?)<\/main>/i)?.[1] ?? "";
  const bookText = stripTags(bookMain);

  assert.ok(bookText.includes(formatIstDisplayDate(ratedBook.finishedAt)), `Expected IST finish date for ${ratedBook.slug}`);
  if (ratedBook.rating !== null) {
    assert.ok(bookText.includes(`${ratedBook.rating} out of 5`), `Expected rating '${ratedBook.rating} out of 5'`);
  }
  assert.match(bookMain, new RegExp(`data-book-cover-slug=["']${ratedBook.slug.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}["']`, "i"));

  const bookChromeHtml = (bookMain.split('<section class="hl-section"')[0] ?? bookMain)
    .replace(/<div\b[^>]*class=["'][^"']*\bbook-plate__cover-fallback\b[^"']*["'][^>]*>[\s\S]*?(?=<span\b[^>]*class=["'][^"']*\bbook-plate__cover-hinge\b)/gi, " ")
    .replace(/<h1\b[^>]*>[\s\S]*?<\/h1>/gi, " ")
    .replace(/<p\b[^>]*class=["'][^"']*\bbook-author\b[^"']*["'][^>]*>[\s\S]*?<\/p>/gi, " ")
    .replace(/<blockquote\b[^>]*class=["'][^"']*\bbook-quote-lead\b[^"']*["'][^>]*>[\s\S]*?<\/blockquote>/gi, " ")
    .replace(/<div\b[^>]*class=["'][^"']*\bfact-row\b[^"']*["'][^>]*>\s*<dt\b[^>]*>(?:Author|Publisher|Genres)<\/dt>[\s\S]*?<\/div>/gi, " ");
  assert.ok(!stripTags(bookChromeHtml).includes("·"), "Book page chrome must not contain '·'");
  assert.ok(!stripTags(bookChromeHtml).includes("—"), "Book page chrome must not contain em dashes");

  const devaBook = data.books.find((b) => /[\u0900-\u097F]/.test(b.title));
  if (devaBook) {
    const devaHtml = await readFile(join(distDir, "library/books", `${devaBook.slug}.html`), "utf8");
    assert.ok(stripTags(devaHtml).includes(devaBook.title), `Expected Devanagari title on /library/books/${devaBook.slug}`);
    assert.ok(devaHtml.includes('lang="hi"'), `Expected lang="hi" on /library/books/${devaBook.slug}`);
  }

  const descBook = data.books.find((b) => b.description);
  if (descBook) {
    const descMain = (await readFile(join(distDir, "library/books", `${descBook.slug}.html`), "utf8"))
      .match(/<main\b[^>]*>([\s\S]*?)<\/main>/i)?.[1] ?? "";
    const leadQuote = descMain.match(/<blockquote\b[^>]*class=["'][^"']*\bbook-quote-lead\b[^"']*["'][^>]*>([\s\S]*?)<\/blockquote>/i)?.[1] ?? "";
    assert.ok(!stripTags(leadQuote).startsWith(">"), "Book description must not contain stray '>' prefix");
  }
});

function assertHighlightBookLinksFinished(html, finishedSlugs, label) {
  for (const m of html.matchAll(/href=["']\/library\/books\/([^"'#?]+)["']/gi)) {
    const slug = m[1].replace(/\/+$/, "");
    assert.ok(finishedSlugs.has(slug), `${label} links to non-finished book /library/books/${slug}`);
  }
}

test("Highlight pages render without nested card and keep real-content highlights (including why-we-sleep)", async () => {
  const { data } = await loadLibraryData();
  const finishedSlugs = new Set(data.books.map((b) => b.slug));

  const longSleepSlug = "why-we-sleep-unlocking-the-power-of-sleep-and-dreams";
  const sampleLinkHtml = `<a href="/library/books/${longSleepSlug}">Book: Why We Sleep</a>`;
  assertHighlightBookLinksFinished(sampleLinkHtml, new Set([longSleepSlug]), "long-slug sample");
  assert.throws(
    () => assertHighlightBookLinksFinished(sampleLinkHtml, new Set(["other-book"]), "long-slug sample"),
    /non-finished book/i,
  );

  const baaghiHlPath = join(distDir, "library/highlights/baaghi-ballia-2.html");
  if (existsSync(baaghiHlPath)) {
    const hlHtml = await readFile(baaghiHlPath, "utf8");
    const hlMain = hlHtml.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i)?.[1] ?? "";
    assert.ok(!hlMain.includes("slug__card"), "Highlight page must not nest quotes inside .slug__card");
    assert.ok(hlMain.includes("5 highlights"), "Highlight page must show accurate count (5 highlights)");
    assertHighlightBookLinksFinished(hlHtml, finishedSlugs, "baaghi-ballia-2");
  }

  const sleepHlPath = join(distDir, "library/highlights/why-we-sleep.html");
  assert.ok(existsSync(sleepHlPath), "Highlight page /library/highlights/why-we-sleep has real body text and must remain");
  const sleepHtml = await readFile(sleepHlPath, "utf8");
  assert.ok(sleepHtml.includes("16 highlights"), "Expected 16 highlights on why-we-sleep");
  assertHighlightBookLinksFinished(sleepHtml, finishedSlugs, "why-we-sleep");
});

test("Unfinished book redirects in _redirects stay data-driven against finished books in library.json", async () => {
  const { data } = await loadLibraryData();
  const finishedSlugs = new Set(data.books.map((b) => b.slug));
  const redirectSlugs = await loadRedirectBookSlugs();
  assert.ok(redirectSlugs.length > 0);
  const redirects = await readFile(join(distDir, "_redirects"), "utf8");

  for (const slug of redirectSlugs) {
    const re = new RegExp(`^/library/books/${slug.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s+/library\\s+301\\s*$`, "m");
    const pageExists = existsSync(join(distDir, "library/books", `${slug}.html`));
    assert.equal(pageExists, finishedSlugs.has(slug), `Mismatch page state for ${slug}`);
    if (finishedSlugs.has(slug)) assert.doesNotMatch(redirects, re);
    else assert.match(redirects, re);
  }
});

test("M4: Library language pills ignore clicks when active and allow modified/middle clicks; highlights pill stays toggleable", async () => {
  const html = await readFile(join(distDir, "library.html"), "utf8");
  const scripts = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)].map((m) => m[1]);
  const libScript = scripts.find((s) => s.includes("data-lang-filter"));
  assert.ok(libScript, "Expected inline library filter script in dist/library.html");

  const langBlock =
    libScript.match(
      /for\s*\(\s*const\s+pill\s+of\s+langPills\s*\)\s*\{\s*pill\.addEventListener\([\s\S]*?(?=hlPill\?\.addEventListener)/,
    )?.[0] ?? "";
  assert.ok(langBlock, "Expected langPills click handler block");
  assert.match(
    langBlock,
    /event\.button\s*!==\s*0/,
    "Library language pills must ignore non-primary (middle) clicks",
  );
  assert.match(
    langBlock,
    /pill\.hasAttribute\(\s*["']aria-current["']\s*\)/,
    "Library language pills must not push history when clicking the already-active pill",
  );

  const hlBlock = libScript.match(/hlPill\?\.addEventListener\([\s\S]*?\}\s*,\s*\{/)?.[0] ?? "";
  assert.ok(hlBlock, "Expected hlPill click handler block");
  assert.doesNotMatch(
    hlBlock,
    /hasAttribute\(\s*["']aria-current["']\s*\)/,
    "Highlights filter pill is a toggle and must still turn off when active",
  );
});

test("L11: Library filter logic is shared between library/index.astro and bookCoverGlide.client.ts", async () => {
  const { readLibraryFilterState, buildLibraryFilterUrl } = await import(
    "../src/utils/library/libraryFilter.js"
  );
  assert.deepEqual(
    readLibraryFilterState(new URL("https://ritikpatni.me/library?lang=hi&highlights=1&notes=all")),
    { lang: "hi", highlights: true, notesAll: true },
  );
  assert.deepEqual(
    readLibraryFilterState(new URL("https://ritikpatni.me/library?lang=invalid")),
    { lang: "all", highlights: false, notesAll: false },
  );
  assert.equal(
    buildLibraryFilterUrl({ lang: "en", highlights: true, notesAll: false }, "https://ritikpatni.me"),
    "/library?lang=en&highlights=1",
  );

  const [glideSrc, libraryPageSrc] = await Promise.all([
    readFile(join(rootDir, "src/utils/layout/bookCoverGlide.client.ts"), "utf8"),
    readFile(join(rootDir, "src/pages/library/index.astro"), "utf8"),
  ]);
  assert.match(
    glideSrc,
    /from\s+["']\.\.\/library\/libraryFilter(?:\.js)?["']/,
    "L11: bookCoverGlide.client.ts must import shared libraryFilter helper",
  );
  assert.match(
    libraryPageSrc,
    /library\/libraryFilter\.js\?raw/,
    "L11: library/index.astro must inline the shared libraryFilter helper instead of duplicating it",
  );
});

test("B6: .book-thumb-link extends its horizontal tap target to 44px via a pseudo-element", async () => {
  const libScss = await readFile(join(rootDir, "src/pages/library/_library.scss"), "utf8");
  const thumbRule = libScss.match(/\.book-thumb-link\s*\{([\s\S]*?)\n\}/)?.[1] ?? "";
  assert.ok(thumbRule, "Expected .book-thumb-link rule in _library.scss");
  assert.match(thumbRule, /\bposition\s*:\s*relative\b/, "B6: .book-thumb-link must be position: relative");
  assert.match(
    thumbRule,
    /&::after\s*\{[\s\S]*?inset-inline\s*:\s*-6px/,
    "B6: .book-thumb-link::after must extend tap target horizontally by -6px (32 + 12 = 44px)",
  );
});
