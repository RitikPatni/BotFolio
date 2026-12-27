import assert from "node:assert/strict";
import test from "node:test";
import {
  collectRelevantHits, createDelayedLoading, createRetryLoader, DIALOG_LIMIT, excerptSegments,
  isContentMatch, isRelevantHit, isSearchable, LOADING_DELAY_MS, moveSelection, parseSearchParams,
  resultCount, scrollRestoreTarget, searchHref, SEARCHING_LABEL, titleSegments, toSearchHit,
} from "../src/utils/search/search.ts";
import { isApplePlatform, isSearchShortcut } from "../src/utils/search/shortcut.ts";

/* Behind UTC, so a local day instead of the UTC one fails here. */
process.env.TZ = "America/New_York";
const parse = (search) => parseSearchParams(new URLSearchParams(search));

test("url parameters: query is trimmed, unknown types search everything", () => {
  assert.deepEqual(parse("?q=%20css%20%20grid%20&type=library"), { query: "css grid", type: "library" });
  assert.deepEqual(parse("?type=books"), { query: "", type: "all" });
  assert.deepEqual(parse(""), { query: "", type: "all" });
});

test("urls round-trip and leave defaults out", () => {
  assert.equal(searchHref("", "all"), "/search");
  assert.equal(searchHref("css grid"), "/search?q=css+grid");
  const href = searchHref("<b>x</b>&type=blog", "newsletter");
  assert.deepEqual(parse(href.slice(7)), { query: "<b>x</b>&type=blog", type: "newsletter" });
});

test("two characters is the minimum, counted as characters", () => {
  assert.deepEqual(["", "a", "🦉", "ai"].map(isSearchable), [false, false, false, true]);
});

test("excerpts become text segments: only Pagefind's own marks count", () => {
  assert.deepEqual(excerptSegments("a &lt;mark&gt;x&lt;/mark&gt; &amp;lt; <mark>w&amp;w</mark> end"), [
    { text: "a <mark>x</mark> &lt; ", hit: false },
    { text: "w&w", hit: true },
    { text: " end", hit: false },
  ]);
});

test("titles mark word starts and treat the query as text, not a pattern", () => {
  assert.deepEqual(titleSegments("On Writing, rewriting", "writing"), [
    { text: "On ", hit: false },
    { text: "Writing", hit: true },
    { text: ", rewriting", hit: false },
  ]);
  assert.deepEqual(titleSegments("C++ (notes)", "(notes c++"), [
    { text: "C++", hit: true },
    { text: " ", hit: false },
    { text: "(notes", hit: true },
    { text: ")", hit: false },
  ]);
  assert.deepEqual(titleSegments("Plain", ".*"), [{ text: "Plain", hit: false }]);
});

test("a fragment becomes a hit: slashless url, UTC date, label from filters", () => {
  const hit = toSearchHit({
    url: "/library/books/verity.html", excerpt: "x", meta: { title: "Verity" },
    filters: { date: ["2021-09-03"], label: ["Book"], type: ["library"] },
  }, "ver");
  assert.equal(hit.href, "/library/books/verity");
  assert.deepEqual(hit.meta, { date: "03 Sep 2021", label: "Book" });
});

test("arrow keys wrap and start from the matching end", () => {
  assert.deepEqual(
    [[-1, 1, 3], [-1, -1, 3], [2, 1, 3], [0, -1, 3], [1, 1, 0]].map((args) => moveSelection(...args)),
    [0, 2, 0, 2, -1],
  );
});

test("result counts are singular only for one", () => {
  assert.deepEqual([0, 1, 2].map(resultCount), ["0 results", "1 result", "2 results"]);
});

test("Cmd+K on Apple, Ctrl+K elsewhere, nothing else", () => {
  const key = (over) => ({ key: "k", metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, ...over });
  assert.ok(isSearchShortcut(key({ metaKey: true }), true));
  assert.ok(isSearchShortcut(key({ ctrlKey: true, key: "K" }), false));
  for (const [over, apple] of [
    [{ ctrlKey: true }, true], [{ metaKey: true }, false], [{}, true], [{}, false],
    [{ metaKey: true, shiftKey: true }, true], [{ ctrlKey: true, altKey: true }, false],
    [{ ctrlKey: true, key: "j" }, false],
  ]) assert.equal(isSearchShortcut(key(over), apple), false);
  assert.deepEqual([
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)",
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64)",
    "Mozilla/5.0 (X11; Linux x86_64)",
  ].map(isApplePlatform), [true, true, false, false]);
});

test("image-only metadata hits are dropped; body and title hits are kept", () => {
  assert.deepEqual([
    { words: [], matchedMetaFields: ["image"] },
    { words: [], matchedMetaFields: ["image", "image_alt"] },
    { words: [], matchedMetaFields: ["title"] },
    { words: [], matchedMetaFields: ["image", "title"] },
    { words: [12] },
    { words: [4], matchedMetaFields: ["image"] },
  ].map(isContentMatch), [false, false, true, true, true, true]);
});

test("unknown-word prefix fallbacks are dropped; stems, prefixes and title hits stay", () => {
  const frag = (title, excerpt, content, locations) => ({
    url: "/blog/sample.html",
    excerpt,
    meta: { title },
    filters: { date: ["2024-01-01"], label: ["Post"], type: ["blog"] },
    ...(content ? { content, locations } : {}),
  });
  assert.equal(isRelevantHit(frag("This Is a True Story", "get <mark>a</mark> puppy"), "avatar"), false);
  assert.equal(isRelevantHit(frag("Reading List #18", "mentioned in the <mark>post.</mark>"), "postgres"), false);
  assert.equal(isRelevantHit(frag("Types of USB C", "8 <mark>types</mark> of USB"), "typescript"), false);
  assert.equal(isRelevantHit(frag("Proposal for CSS @when", "<mark>B</mark>"), "biryani"), false);
  assert.equal(isRelevantHit(frag("Weekly Notes #14", "<mark>WorstWorkWednesday</mark>"), "wedding"), false);
  assert.equal(
    isRelevantHit(frag("Proposal for CSS @when", "<mark>CSS</mark> and <mark>a</mark>"), "css avatar"),
    false,
  );
  assert.equal(
    isRelevantHit(frag("Numbers in JS", "you can <mark>write</mark> numbers", "you can write numbers", [2]), "writing"),
    true,
  );
  assert.equal(
    isRelevantHit(frag("Reading List #18", "good <mark>read.</mark>", "good read.", [1]), "reading"),
    true,
  );
  assert.equal(isRelevantHit(frag("Nomophobia", "<mark>Nomophobia</mark>"), "nomophobia"), true);
  assert.equal(isRelevantHit(frag("Verity", ""), "ver"), true);
  assert.equal(isRelevantHit(frag("Weekly Notes #1", ""), "Weekly Notes #1"), true);
  assert.equal(
    isRelevantHit(frag("CSS read-only attribute", "<mark>:read-only</mark>", ":read-only", [0]), "css"),
    true,
  );
  /* Symbols, camelCase, joined hyphen/dot/symbol terms, and stemmer fixes. */
  assert.equal(
    isRelevantHit(frag("Weekly Notes #13", "modern <mark>&lt;img&gt;</mark> element", "modern <img> element", [1]), "img"),
    true,
  );
  assert.equal(
    isRelevantHit(frag("Tweets from Lily", "asked for <mark>$100K,</mark>", "asked for $100K,", [2]), "100k"),
    true,
  );
  assert.equal(
    isRelevantHit(frag("2026 W42", "Edition <mark>№279</mark>", "Edition №279", [1]), "279"),
    true,
  );
  assert.equal(
    isRelevantHit(frag("Weekly Notes #4", "Lite <mark>YouTube</mark> Embed", "Lite YouTube Embed", [1]), "tube"),
    true,
  );
  assert.equal(
    isRelevantHit(frag("A Study in Scarlet", "Publisher: <mark>HarperCollins</mark>", "Publisher: HarperCollins", [1]), "collins"),
    true,
  );
  assert.equal(
    isRelevantHit(frag("Weekly Notes #14", "<mark>WorstWorkWednesday</mark>", "WorstWorkWednesday", [0]), "wednesday"),
    true,
  );
  assert.equal(
    isRelevantHit(frag("Reading List #30", "thank-you <mark>email</mark>", "thank-you email", [1]), "e-mail"),
    true,
  );
  assert.equal(
    isRelevantHit(frag("Node guide", "running <mark>Node.js</mark>", "running Node.js", [1]), "node.js"),
    true,
  );
  assert.equal(
    isRelevantHit(frag("DOM notes", "the DOM <mark>node</mark>", "the DOM node", [2]), "node.js"),
    false,
  );
  assert.equal(
    isRelevantHit(frag("C++ notes", "writing <mark>C++</mark>", "writing C++", [1]), "c++"),
    true,
  );
  assert.equal(
    isRelevantHit(frag("Types of USB C", "USB <mark>C</mark>", "USB C", [1]), "c++"),
    false,
  );
  assert.equal(
    isRelevantHit(frag("Case Book", "not the <mark>case</mark>", "not the case", [2]), "cases"),
    true,
  );
  assert.equal(
    isRelevantHit(frag("Base styles", "the <mark>base</mark> requirement", "the base requirement", [1]), "bases"),
    true,
  );
  assert.equal(
    isRelevantHit(frag("Templater", "<mark>Add</mark> the folder", "Add the folder", [0]), "added"),
    true,
  );
  assert.equal(
    isRelevantHit(frag("CSS tricks", "it is <mark>possible</mark>", "it is possible", [2]), "possibly"),
    true,
  );
  assert.equal(
    isRelevantHit(frag("Accessibility", "<mark>Use</mark> semantic elements", "Use semantic elements", [0]), "usefulness"),
    true,
  );
  assert.equal(
    isRelevantHit(frag("Office", "I <mark>finally</mark> got shelving", "I finally got shelving", [1]), "finalize"),
    true,
  );
});

test("stemmer handles -eed words: keeps need/feed/speed/seed/ceed and stems agreed to agree", () => {
  const frag = (title, word) => ({
    url: "/blog/sample.html",
    excerpt: `<mark>${word}</mark>`,
    meta: { title },
    filters: { date: ["2024-01-01"], label: ["Post"], type: ["blog"] },
    content: word,
    locations: [0],
  });
  assert.equal(isRelevantHit(frag("Custom Domains", "need"), "needed"), true);
  assert.equal(isRelevantHit(frag("Reading List", "needs"), "needed"), true);
  assert.equal(isRelevantHit(frag("Notes", "needing"), "needed"), true);
  assert.equal(isRelevantHit(frag("TIL", "needed"), "need"), true);
  assert.equal(isRelevantHit(frag("RSS", "feed"), "feeds"), true);
  assert.equal(isRelevantHit(frag("RSS", "feeds"), "feed"), true);
  assert.equal(isRelevantHit(frag("Notes", "fed"), "fed"), true);
  assert.equal(isRelevantHit(frag("Notes", "fed"), "feed"), false);
  assert.equal(isRelevantHit(frag("Perf", "speed"), "speeded"), true);
  assert.equal(isRelevantHit(frag("Perf", "speeded"), "speed"), true);
  assert.equal(isRelevantHit(frag("Garden", "seed"), "seeded"), true);
  assert.equal(isRelevantHit(frag("Garden", "seeds"), "seed"), true);
  assert.equal(isRelevantHit(frag("Notes", "agree"), "agreed"), true);
  assert.equal(isRelevantHit(frag("Notes", "agreed"), "agree"), true);
  assert.equal(isRelevantHit(frag("Notes", "agrees"), "agreed"), true);
  assert.equal(isRelevantHit(frag("Notes", "guarantee"), "guaranteed"), true);
  assert.equal(isRelevantHit(frag("Notes", "proceed"), "proceeded"), true);
  assert.equal(isRelevantHit(frag("Notes", "proceeded"), "proceed"), true);
  assert.equal(isRelevantHit(frag("Notes", "succeed"), "succeeded"), true);
});

test("overlapping scans sharing fragment objects wait for the in-flight batch and discard superseded results", async () => {
  const sharedA = {
    url: "/blog/layout-notes.html",
    excerpt: "",
    meta: { title: "Layout Notes" },
    filters: { date: ["2024-01-01"], label: ["Post"], type: ["blog"] },
    content: "its css guide",
    locations: [],
  };
  const sharedB = {
    url: "/blog/grid-notes.html",
    excerpt: "",
    meta: { title: "Grid Notes" },
    filters: { date: ["2024-01-02"], label: ["Post"], type: ["blog"] },
    content: "its css grid",
    locations: [],
  };
  const makeStatic = (title, word) => ({
    words: [0],
    data: async () => ({
      url: `/${title.toLowerCase().replace(/\s+/g, "-")}.html`,
      excerpt: `<mark>${word}</mark>`,
      meta: { title },
      filters: { date: ["2024-01-01"], label: ["Post"], type: ["blog"] },
      content: word,
      locations: [0],
    }),
  });

  let markBatch2Started;
  const batch2Started = new Promise((resolve) => {
    markBatch2Started = resolve;
  });
  let releaseBatch2;
  const batch2Gate = new Promise((resolve) => {
    releaseBatch2 = resolve;
  });
  let batch3Calls = 0;

  const itsResults = [
    makeStatic("Intro", "its"),
    makeStatic("Noise", "sites"),
    {
      words: [0],
      data: async () => {
        markBatch2Started();
        await batch2Gate;
        sharedA.locations = [0];
        sharedA.excerpt = "<mark>its</mark> css guide";
        return sharedA;
      },
    },
    {
      words: [0],
      data: async () => {
        await batch2Gate;
        sharedB.locations = [0];
        sharedB.excerpt = "<mark>its</mark> css grid";
        return sharedB;
      },
    },
    {
      words: [0],
      data: async () => {
        batch3Calls += 1;
        return sharedA;
      },
    },
  ];

  let cssCalls = 0;
  const cssResults = [
    {
      words: [1],
      data: async () => {
        cssCalls += 1;
        sharedA.locations = [1];
        sharedA.excerpt = "its <mark>css</mark> guide";
        return sharedA;
      },
    },
    {
      words: [1],
      data: async () => {
        cssCalls += 1;
        await new Promise((resolve) => setTimeout(resolve, 25));
        sharedB.locations = [1];
        sharedB.excerpt = "its <mark>css</mark> grid";
        return sharedB;
      },
    },
  ];

  const firstPromise = collectRelevantHits(itsResults, "its", 2, 2);
  await batch2Started;

  const secondPromise = collectRelevantHits(cssResults, "css", 2, 2);
  await new Promise((resolve) => setTimeout(resolve, 10));
  const cssCallsBeforeSettle = cssCalls;

  releaseBatch2();
  const [first, second] = await Promise.all([firstPromise, secondPromise]);

  assert.deepEqual(
    second.matched.map((hit) => hit.meta.title),
    ["Layout Notes", "Grid Notes"],
  );
  assert.equal(cssCallsBeforeSettle, 0);
  assert.equal(batch3Calls, 0);
  assert.deepEqual(first, { matched: [], tail: [] });
});

test("relevance probing scans past position 40 in larger batches while keeping clean queries to 8 fetches", async () => {
  let fetched = 0;
  let inFlight = 0;
  let maxConcurrent = 0;
  const makeRef = (title, word) => ({
    words: [0],
    data: async () => {
      fetched += 1;
      inFlight += 1;
      maxConcurrent = Math.max(maxConcurrent, inFlight);
      await new Promise((resolve) => setTimeout(resolve, 1));
      inFlight -= 1;
      return {
        url: `/${title.toLowerCase().replace(/\s+/g, "-")}.html`,
        excerpt: `<mark>${word}</mark>`,
        meta: { title },
        filters: { date: ["2024-01-01"], label: ["Post"], type: ["blog"] },
        content: word,
        locations: [0],
      };
    },
  });

  /* Clean query: all top DIALOG_LIMIT hits pass, so only 8 fragments are fetched. */
  const cleanHits = Array.from({ length: 50 }, (_, i) => makeRef(`Clean ${i}`, "highly"));
  const clean = await collectRelevantHits(cleanHits, "highly");
  assert.equal(clean.matched.length, DIALOG_LIMIT);
  assert.equal(clean.tail.length, 42);
  assert.equal(fetched, DIALOG_LIMIT);

  /* Mixed query: hits past position 40 (at indices 54 and 85 of 90) are all found. */
  fetched = 0;
  maxConcurrent = 0;
  const results = Array.from({ length: 90 }, (_, i) => {
    if (i === 12 || i === 13 || i === 54 || i === 85) return makeRef(`Hit ${i}`, "highly");
    return makeRef(`Noise ${i}`, "Highlights");
  });
  const found = await collectRelevantHits(results, "highly");
  assert.deepEqual(
    found.matched.map((hit) => hit.meta.title),
    ["Hit 12", "Hit 13", "Hit 54", "Hit 85"],
  );
  assert.equal(found.tail.length, 0);
  assert.equal(fetched, 90);
  assert.ok(maxConcurrent > DIALOG_LIMIT, `expected batch concurrency > ${DIALOG_LIMIT}, got ${maxConcurrent}`);
});

test("retry loader uses a new specifier after a failed import and caches success", async () => {
  const seen = [];
  const failed = new Set();
  let shouldFail = true;
  const load = createRetryLoader("/pagefind/pagefind.js", async (specifier) => {
    seen.push(specifier);
    if (failed.has(specifier)) throw new Error("cached failure");
    if (shouldFail) {
      shouldFail = false;
      failed.add(specifier);
      throw new Error("network error");
    }
    return { ok: true, specifier };
  });
  await assert.rejects(() => load(), /network error/);
  const instance = await load();
  assert.equal(instance.ok, true);
  assert.equal(instance.specifier, "/pagefind/pagefind.js?retry=1");
  assert.equal(await load(), instance);
  assert.deepEqual(seen, ["/pagefind/pagefind.js", "/pagefind/pagefind.js?retry=1"]);
});

test("retry loader discards a cached instance when post-load init or search fails", async () => {
  const seen = [];
  const load = createRetryLoader("/pagefind/pagefind.js", async (specifier) => {
    seen.push(specifier);
    return { specifier, broken: seen.length === 1 };
  });
  const first = await load();
  assert.equal(first.specifier, "/pagefind/pagefind.js");
  assert.equal(first.broken, true);
  load.invalidate(first);
  /* Duplicate invalidation of the same stale instance must not skip a retry number. */
  load.invalidate(first);
  const second = await load();
  assert.equal(second.specifier, "/pagefind/pagefind.js?retry=1");
  assert.equal(second.broken, false);
  /* Stale invalidation must not discard the recovered instance. */
  load.invalidate(first);
  assert.equal(await load(), second);
  assert.deepEqual(seen, ["/pagefind/pagefind.js", "/pagefind/pagefind.js?retry=1"]);
});

test("scroll restoration waits until enough rows exist or the final batch arrives", () => {
  assert.equal(scrollRestoreTarget(0, 1200, true), null);
  assert.equal(scrollRestoreTarget(Number.NaN, 1200, true), null);
  assert.equal(scrollRestoreTarget(1865, 1100, false), null);
  assert.equal(scrollRestoreTarget(1865, 2200, false), 1865);
  assert.equal(scrollRestoreTarget(900, 900, false), 900);
  assert.equal(scrollRestoreTarget(900, 700, true), 900);
});

test("shortcut check does not throw when key is undefined", () => {
  assert.equal(
    isSearchShortcut({ key: undefined, metaKey: true, ctrlKey: false, altKey: false, shiftKey: false }, true),
    false,
  );
  assert.equal(
    isSearchShortcut({ metaKey: false, ctrlKey: true, altKey: false, shiftKey: false }, false),
    false,
  );
});

test("searchHref works without URLSearchParams.size", () => {
  const desc = Object.getOwnPropertyDescriptor(URLSearchParams.prototype, "size");
  Object.defineProperty(URLSearchParams.prototype, "size", { value: undefined, configurable: true });
  try {
    assert.equal(searchHref("", "all"), "/search");
    assert.equal(searchHref("css grid"), "/search?q=css+grid");
    assert.equal(searchHref("css", "blog"), "/search?q=css&type=blog");
  } finally {
    if (desc) Object.defineProperty(URLSearchParams.prototype, "size", desc);
  }
});

test("B7: delayed search loading indicator waits ~300ms, announces once, ignores stale tickets, and clears cleanly", () => {
  assert.equal(LOADING_DELAY_MS, 300);
  assert.equal(SEARCHING_LABEL, "Searching\u2026");

  const makeClock = () => {
    let now = 0;
    let nextId = 1;
    const timers = new Map();
    return {
      setTimer: (fn, ms) => {
        const id = nextId++;
        timers.set(id, { fn, due: now + ms });
        return id;
      },
      clearTimer: (id) => {
        timers.delete(id);
      },
      advance: (ms) => {
        now += ms;
        for (const [id, entry] of [...timers.entries()]) {
          if (entry.due <= now) {
            timers.delete(id);
            entry.fn();
          }
        }
      },
      pendingCount: () => timers.size,
    };
  };

  // 1. Fast result (< 300ms): never flashes
  {
    const clock = makeClock();
    const events = [];
    const loading = createDelayedLoading({
      setTimer: clock.setTimer,
      clearTimer: clock.clearTimer,
      onChange: (visible) => events.push(visible),
    });
    loading.arm(1);
    clock.advance(299);
    assert.equal(loading.isVisible(), false);
    assert.equal(loading.settle(1), true);
    clock.advance(500);
    assert.deepEqual(events, []);
    assert.equal(loading.isVisible(), false);
    assert.equal(clock.pendingCount(), 0);
  }

  // 2. Slow result (>= 300ms): shows once, settles cleanly, stale ticket cannot clear or re-show
  {
    const clock = makeClock();
    const events = [];
    const loading = createDelayedLoading({
      setTimer: clock.setTimer,
      clearTimer: clock.clearTimer,
      onChange: (visible) => events.push(visible),
    });
    loading.arm(1);
    clock.advance(300);
    assert.equal(loading.isVisible(), true);
    assert.deepEqual(events, [true]);

    // User types a follow-up query while loading is visible: keep visible, do not re-announce
    loading.cancel({ keepVisible: true });
    // Stale ticket 1 arrives during debounce: must not clear
    assert.equal(loading.settle(1), false);
    assert.equal(loading.isVisible(), true);
    assert.deepEqual(events, [true]);

    // Ticket 2 arms while already visible: still announced only once
    loading.arm(2);
    clock.advance(400);
    assert.deepEqual(events, [true]);
    assert.equal(loading.isVisible(), true);

    // Stale ticket 1 arrives while ticket 2 is in-flight: must not clear
    assert.equal(loading.settle(1), false);
    assert.equal(loading.isVisible(), true);

    // Ticket 2 settles: clears once
    assert.equal(loading.settle(2), true);
    assert.equal(loading.isVisible(), false);
    assert.deepEqual(events, [true, false]);

    // Stale ticket 1 settling later cannot re-show or re-notify
    assert.equal(loading.settle(1), false);
    clock.advance(500);
    assert.deepEqual(events, [true, false]);
  }

  // 3. Superseded slow ticket before 300ms cannot fire later after a fast ticket finishes
  {
    const clock = makeClock();
    const events = [];
    const loading = createDelayedLoading({
      setTimer: clock.setTimer,
      clearTimer: clock.clearTimer,
      onChange: (visible) => events.push(visible),
    });
    loading.arm(1);
    clock.advance(150);
    loading.cancel({ keepVisible: true });
    loading.arm(2);
    clock.advance(50);
    assert.equal(loading.settle(2), true);
    clock.advance(500);
    assert.deepEqual(events, []);
    assert.equal(loading.isVisible(), false);
  }

  // 4. Explicit cancel (emptied query, dialog close, Astro navigation) clears immediately
  {
    const clock = makeClock();
    const events = [];
    const loading = createDelayedLoading({
      setTimer: clock.setTimer,
      clearTimer: clock.clearTimer,
      onChange: (visible) => events.push(visible),
    });
    loading.arm(1);
    clock.advance(300);
    assert.equal(loading.isVisible(), true);
    loading.cancel();
    assert.equal(loading.isVisible(), false);
    assert.deepEqual(events, [true, false]);
    // Stale ticket 1 settling after cancel does nothing
    assert.equal(loading.settle(1), false);
    clock.advance(500);
    assert.deepEqual(events, [true, false]);
  }
});
