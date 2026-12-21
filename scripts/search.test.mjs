import assert from "node:assert/strict";
import test from "node:test";
import {
  collectRelevantHits, createRetryLoader, excerptSegments, isContentMatch, isRelevantHit,
  isSearchable, moveSelection, parseSearchParams, PROBE_LIMIT, resultCount, scrollRestoreTarget,
  searchHref, titleSegments, toSearchHit,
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

test("relevance probing keeps checking past the top 8 and keeps counts honest", async () => {
  const makeRef = (title, word) => ({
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
  const noisy = Array.from({ length: 12 }, (_, i) => makeRef(`Highlight ${i}`, "Highlights"));
  const relevant = [makeRef("Reading List 30", "highly"), makeRef("Reading List 34", "highly")];
  const trailingNoise = Array.from({ length: 50 }, (_, i) => makeRef(`Extra ${i}`, "Highlights"));
  const found = await collectRelevantHits([...noisy, ...relevant, ...trailingNoise], "highly");
  assert.equal(found.matched.length, 2);
  assert.equal(found.tail.length, 0);
  assert.ok(PROBE_LIMIT >= 40);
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
