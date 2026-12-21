import assert from "node:assert/strict";
import test from "node:test";
import {
  buildArchive,
  countByFilter,
  entryCount,
  groupByYear,
} from "../src/utils/archive.ts";

/* Behind UTC, so reading a local year or day instead of the UTC one fails here. */
process.env.TZ = "America/New_York";

const entry = (id, date, { title = id, draft = false, tags = [] } = {}) => ({
  id,
  data: { title, date: new Date(date), draft, tags },
});
const archive = (collections = {}) =>
  buildArchive({ blog: [], newsletter: [], books: [], highlights: [], ...collections });

test("each collection gets its url, label and filter", () => {
  const entries = archive({
    blog: [
      entry("post.md", "2026-06-05", { tags: ["frontend"] }),
      entry("2026-w50", "2026-06-04", { tags: ["reading"] }),
    ],
    newsletter: [entry("issue-1", "2026-06-03")],
    books: [entry("verity", "2026-06-02")],
    highlights: [entry("verity", "2026-06-01")],
  });
  assert.deepEqual(
    entries.map(({ href, label, filter }) => [href, label, filter]),
    [
      ["/blog/post", "Blog", "blog"],
      ["/blog/2026-w50", "Reading list", "blog"],
      ["/newsletter/issue-1", "Newsletter", "newsletter"],
      ["/library/books/verity", "Book", "library"],
      ["/library/highlights/verity", "Highlight", "library"],
    ],
  );
});

test("drafts are left out of every collection", () => {
  const pair = [entry("live", "2026-01-01"), entry("draft", "2026-01-02", { draft: true })];
  const entries = archive({ blog: pair, newsletter: pair, books: pair, highlights: pair });
  assert.equal(entries.length, 4);
  assert.ok(entries.every(({ href }) => href.endsWith("/live")));
});

test("newest UTC day first; the same day reads by title, then book before highlight", () => {
  const entries = archive({
    blog: [entry("old", "2020-01-01"), entry("late", "2021-06-03T23:00:00Z", { title: "B" })],
    books: [
      entry("a", "2021-06-03", { title: "A" }),
      entry("c", "2021-06-03", { title: "C" }),
    ],
    highlights: [entry("c", "2021-06-03", { title: "C" }), entry("new", "2022-01-01")],
  });
  assert.deepEqual(
    entries.map(({ href }) => href),
    [
      "/library/highlights/new",
      "/library/books/a",
      "/blog/late",
      "/library/books/c",
      "/library/highlights/c",
      "/blog/old",
    ],
  );
});

test("years are UTC years, newest first, with a count per filter", () => {
  const years = groupByYear(
    archive({
      blog: [entry("eve", "2021-12-31T23:30:00-05:00"), entry("post", "2021-03-01")],
      books: [entry("book", "2021-02-01")],
    }),
  );
  assert.deepEqual(
    years.map(({ year, counts }) => [year, counts]),
    [
      [2022, { all: 1, blog: 1, newsletter: 0, library: 0 }],
      [2021, { all: 2, blog: 1, newsletter: 0, library: 1 }],
    ],
  );
});

test("an empty archive has no years and zero counts", () => {
  assert.deepEqual(groupByYear(archive()), []);
  assert.deepEqual(countByFilter(archive()), { all: 0, blog: 0, newsletter: 0, library: 0 });
});

test("entry counts are singular only for one", () => {
  assert.deepEqual([0, 1, 2].map(entryCount), ["0 entries", "1 entry", "2 entries"]);
});
