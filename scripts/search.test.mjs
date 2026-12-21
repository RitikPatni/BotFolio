import assert from "node:assert/strict";
import test from "node:test";
import {
  excerptSegments, isContentMatch, isSearchable, moveSelection, parseSearchParams, resultCount,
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
