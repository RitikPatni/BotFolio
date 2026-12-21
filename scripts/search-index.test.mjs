import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";
import { gunzipSync } from "node:zlib";

const PREFIX = "pagefind_dcd";
const fragments = readdirSync("dist/pagefind/fragment").map((file) => {
  const text = gunzipSync(readFileSync(`dist/pagefind/fragment/${file}`)).toString("utf8");
  return JSON.parse(text.slice(text.indexOf(PREFIX) + PREFIX.length));
});
const archived = [
  ...readFileSync("dist/archive.html", "utf8").matchAll(/class="card-link__target" href="([^"]+)"/g),
].map((match) => match[1]);

test("the index holds exactly the entries on /archive", () => {
  assert.ok(archived.length > 0);
  assert.deepEqual(
    fragments.map(({ url }) => url.replace(/\.html$/, "")).sort(),
    [...archived].sort(),
  );
});

test("every page has one type, label and ISO date", () => {
  for (const { url, filters, meta } of fragments) {
    assert.ok(meta.title, url);
    assert.equal(filters.type?.length, 1, url);
    assert.equal(filters.label?.length, 1, url);
    assert.match(filters.date?.[0] ?? "", /^\d{4}-\d{2}-\d{2}$/, url);
  }
});

test("page furniture stays out", () => {
  for (const { url, content } of fragments) {
    assert.doesNotMatch(content, /The heart fill shows your|Built with Astro|View record/, url);
  }
});
