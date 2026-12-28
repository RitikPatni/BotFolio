import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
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
    assert.equal(
      data.books.length,
      expectedFinished,
      `Expected library.json finished count (${data.books.length}) to match snapshot (${expectedFinished})`,
    );
    const snapshotCurrent = (snapshot.books || [])
      .filter((b) => b.status === "currently_reading")
      .sort(
        (a, b) =>
          new Date(b.started_reading_at || 0).getTime() -
          new Date(a.started_reading_at || 0).getTime(),
      )[0];
    if (snapshotCurrent) {
      assert.equal(
        data.currentBook?.title,
        String(snapshotCurrent.title || "").replace(/\s+/g, " ").trim(),
        "Current book must be the latest-started currently_reading entry from snapshot",
      );
      if (typeof snapshotCurrent.progress === "number" && Number.isFinite(snapshotCurrent.progress)) {
        assert.equal(data.currentBook?.progress, Math.round(snapshotCurrent.progress * 100));
      }
    } else {
      assert.equal(data.currentBook, null, "Expected null currentBook when snapshot has no currently_reading");
    }
  }

  // Ordering & schema check across all finished books (newest finishedAt first)
  let prevFinishedMs = Infinity;
  const seenSlugs = new Set();
  for (const book of data.books) {
    assert.ok(typeof book.slug === "string" && book.slug.length > 0, "Each finished book must have a slug");
    assert.ok(!seenSlugs.has(book.slug), `Duplicate book slug: ${book.slug}`);
    seenSlugs.add(book.slug);
    assert.ok(typeof book.title === "string" && book.title.length > 0, `Book ${book.slug} missing title`);
    assert.ok(book.language === "english" || book.language === "hindi", `Unexpected language for ${book.slug}`);
    const finishedMs = Date.parse(book.finishedAt);
    assert.ok(Number.isFinite(finishedMs), `Invalid finishedAt for ${book.slug}`);
    assert.ok(
      finishedMs <= prevFinishedMs,
      `Finished books must be sorted newest first (${book.slug} out of order)`,
    );
    prevFinishedMs = finishedMs;
    assert.equal(
      book.finishedDateIso,
      istIsoDate(book.finishedAt),
      `finishedDateIso for ${book.slug} must match IST date`,
    );
  }

  if (data.currentBook !== null) {
    assert.ok(
      typeof data.currentBook.slug === "string" && data.currentBook.slug.length > 0,
      "currentBook must have a non-empty slug",
    );
    assert.ok(
      typeof data.currentBook.title === "string" && data.currentBook.title.length > 0,
      "currentBook must have a non-empty title",
    );
    assert.ok(
      data.currentBook.language === "english" || data.currentBook.language === "hindi",
      "currentBook language must be english or hindi",
    );
    if (data.currentBook.startedAt) {
      assert.equal(
        data.currentBook.startedDateIso,
        istIsoDate(data.currentBook.startedAt),
        "currentBook startedDateIso must match IST date",
      );
    }
    if (data.currentBook.progress !== null) {
      assert.ok(
        Number.isInteger(data.currentBook.progress) &&
          data.currentBook.progress >= 0 &&
          data.currentBook.progress <= 100,
        "currentBook progress must be an integer 0..100 or null",
      );
    }
  }

  const humans = data.books.find((b) => b.slug === "humans");
  if (humans) {
    assert.equal(humans.cover, null, "Humans must use blank-book fallback instead of placeholder cover");
    assert.equal(humans.thumb, null, "Humans thumb must be null when using blank-book fallback");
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
  const bookRowBlocks = [
    ...mainHtml.matchAll(/<article\b[^>]*\bdata-book-row\b[^>]*>([\s\S]*?)<\/article>/gi),
  ];
  assert.equal(
    bookRowBlocks.length,
    expectedCount,
    `Expected ${expectedCount} finished book rows on /library, found ${bookRowBlocks.length}`,
  );
  const renderedSlugs = bookRowBlocks.map((m) => {
    const hrefMatch = m[1].match(/href=["']\/library\/books\/([^"']+)["']/i);
    assert.ok(hrefMatch, "Each book row must link to /library/books/<slug>");
    return hrefMatch[1];
  });
  assert.deepEqual(
    renderedSlugs,
    data.books.map((b) => b.slug),
    "/library must render finished books in the exact newest-first order of library.json",
  );

  // Current book reflects whatever is active in library.json (data-independent)
  if (data.currentBook) {
    assert.ok(mainText.includes("Currently reading"), "/library must label the active book 'Currently reading'");
    assert.ok(
      mainText.includes(data.currentBook.title),
      `/library must display the active currently_reading book (${data.currentBook.title})`,
    );
    if (data.currentBook.author) {
      assert.ok(
        mainText.includes(data.currentBook.author),
        `/library must display the current book author (${data.currentBook.author})`,
      );
    }
    if (data.currentBook.startedAt) {
      assert.ok(
        mainText.includes(formatIstDisplayDate(data.currentBook.startedAt)),
        "/library must show current book start date in IST",
      );
    }
    if (data.currentBook.progress !== null) {
      assert.ok(
        mainText.includes(`${data.currentBook.progress}%`),
        `/library must show current book progress (${data.currentBook.progress}%)`,
      );
    }
  } else if (data.books[0]) {
    assert.ok(
      mainText.includes(data.books[0].title),
      "/library must fall back to showing the most recent finished book when currentBook is null",
    );
  }

  // IST finish dates on newest and oldest finished books
  const newestDate = formatIstDisplayDate(data.books[0].finishedAt);
  const oldestDate = formatIstDisplayDate(data.books.at(-1).finishedAt);
  assert.ok(mainText.includes(newestDate), `Most recent finished book date must format in IST (${newestDate})`);
  assert.ok(mainText.includes(oldestDate), `Oldest finished book date must format in IST (${oldestDate})`);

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

  assert.ok(!mainText.includes("·"), "/library must not contain '·' separators");
  const chromeAndBooksHtml = mainHtml.split('<section class="notes-section"')[0] ?? mainHtml;
  assert.ok(
    !stripTags(chromeAndBooksHtml).includes("—"),
    "/library chrome and book rows must not contain em dashes",
  );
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
  assert.ok(expectedPlateBook, "Expected currentBook or finished book in library.json");
  if (data.currentBook) {
    assert.ok(plateText.includes("Currently reading"), "Home book plate must say 'Currently reading'");
  }
  assert.ok(
    plateText.includes(expectedPlateBook.title),
    `Home book plate must display active book title (${expectedPlateBook.title})`,
  );
  if (expectedPlateBook.author) {
    assert.ok(
      plateText.includes(expectedPlateBook.author),
      `Home book plate must display active book author (${expectedPlateBook.author})`,
    );
  }

  // Books without publishedYear must not show finish year in the Home index meta
  const firstRowMatch = mainHtml.match(/<article\b[^>]*class=["'][^"']*\bhome-library-row\b[^"']*["'][^>]*>([\s\S]*?)<\/article>/i);
  assert.ok(firstRowMatch, "Expected .home-library-row on Home");
  const firstFinished = data.books[0];
  if (firstFinished && !firstFinished.publishedYear) {
    const finishYear = firstFinished.finishedDateIso.slice(0, 4);
    assert.ok(
      !stripTags(firstRowMatch[1]).includes(finishYear),
      `Home book row for '${firstFinished.title}' must omit finish year ${finishYear} when publishedYear is missing`,
    );
  }
});

test("Book pages format finish date in IST, show rating, cover-glide hook, and clean '>' from descriptions", async () => {
  const mermaidsPath = join(distDir, "library/books/when-we-believed-in-mermaids.html");
  assert.ok(existsSync(mermaidsPath), "Expected built book page for When We Believed in Mermaids");
  const mermaidsHtml = await readFile(mermaidsPath, "utf8");
  const mermaidsMain = mermaidsHtml.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i)?.[1] ?? "";
  const mermaidsText = stripTags(mermaidsMain);

  assert.ok(mermaidsText.includes("19 Oct 2021"), "Expected IST finish date 19 Oct 2021");
  assert.ok(mermaidsText.includes("3 out of 5"), "Expected rating '3 out of 5'");
  assert.match(mermaidsMain, /data-book-cover-slug=["']when-we-believed-in-mermaids["']/i);
  assert.ok(!mermaidsText.includes("·"), "Book page must not contain '·'");

  // Hindi title book page
  const hindiPath = join(distDir, "library/books/10.html");
  assert.ok(existsSync(hindiPath), "Expected built book page for 10वीं फेल (/library/books/10)");
  const hindiHtml = await readFile(hindiPath, "utf8");
  assert.ok(hindiHtml.includes("10वीं फेल"), "Expected Hindi title on /library/books/10");
  assert.ok(hindiHtml.includes('lang="hi"'), "Expected lang=\"hi\" on Hindi title");

  // Baaghi Ballia: no stray ">" prefix in description
  const baaghiPath = join(distDir, "library/books/baaghi-ballia.html");
  assert.ok(existsSync(baaghiPath), "Expected built book page for Baaghi Ballia");
  const baaghiMain = (await readFile(baaghiPath, "utf8")).match(/<main\b[^>]*>([\s\S]*?)<\/main>/i)?.[1] ?? "";
  const baaghiText = stripTags(baaghiMain);
  assert.ok(!baaghiText.includes(">पत्थर"), "Book description must not contain stray '>' prefix");
  assert.ok(baaghiText.includes("पत्थर तो हजारों ने मारे थे"), "Expected cleaned Hindi quote on Baaghi Ballia");
});

test("Highlight pages render without nested card and keep real-content highlights (including why-we-sleep)", async () => {
  const baaghiHlPath = join(distDir, "library/highlights/baaghi-ballia-2.html");
  assert.ok(existsSync(baaghiHlPath), "Expected built highlight page baaghi-ballia-2");
  const hlHtml = await readFile(baaghiHlPath, "utf8");
  const hlMain = hlHtml.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i)?.[1] ?? "";
  assert.ok(!hlMain.includes("slug__card"), "Highlight page must not nest quotes inside .slug__card");
  assert.ok(hlMain.includes("5 highlights"), "Highlight page must show accurate count (5 highlights)");

  // Highlight page with real content whose book was unfinished must remain
  const sleepHlPath = join(distDir, "library/highlights/why-we-sleep.html");
  assert.ok(existsSync(sleepHlPath), "Highlight page /library/highlights/why-we-sleep has real body text and must remain");
  const sleepHtml = await readFile(sleepHlPath, "utf8");
  assert.ok(sleepHtml.includes("16 highlights"), "Expected 16 highlights on why-we-sleep");
  assert.ok(
    !sleepHtml.includes("/library/books/why-we-sleep"),
    "why-we-sleep highlight must not link to a removed unfinished book URL",
  );
});

test("Every removed unfinished book URL redirects to /library and is not built as a book page", async () => {
  const redirectsPath = join(distDir, "_redirects");
  assert.ok(existsSync(redirectsPath), "Expected dist/_redirects for Cloudflare Pages redirects");
  const redirects = await readFile(redirectsPath, "utf8");

  for (const slug of REMOVED_UNFINISHED_BOOK_SLUGS) {
    assert.ok(
      !existsSync(join(distDir, "library/books", `${slug}.html`)),
      `Removed unfinished book /library/books/${slug} must not emit an HTML page`,
    );
    const re = new RegExp(`^/library/books/${slug.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s+/library\\s+301\\s*$`, "m");
    assert.match(
      redirects,
      re,
      `dist/_redirects must redirect /library/books/${slug} to /library with 301`,
    );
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
