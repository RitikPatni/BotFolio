import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { chmod, mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const rootDir = process.cwd();
const publishScript = path.join(rootDir, "scripts", "library-publish.mjs");
const TODAY = new Date().toISOString().slice(0, 10);

const runGit = async (args, cwd) => (await execFileAsync("git", args, { cwd })).stdout.trim();
const createBare = async (dir) => {
  const bare = path.join(dir, "remote.git");
  await runGit(["init", "--bare", "-q", bare], dir);
  return bare;
};
const startServer = async (handler) => {
  const server = http.createServer(handler);
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  return {
    origin: `http://127.0.0.1:${server.address().port}`,
    close: () => new Promise((res, rej) => server.close((e) => (e ? rej(e) : res()))),
  };
};
const runPublish = async (env) => {
  try {
    const r = await execFileAsync(process.execPath, [publishScript], { cwd: rootDir, env: { ...process.env, ...env } });
    return { code: 0, stdout: r.stdout, stderr: r.stderr };
  } catch (e) {
    return { code: e.code ?? 1, stdout: e.stdout ?? "", stderr: e.stderr ?? "" };
  }
};
const writeToken = (f, extra = {}) =>
  writeFile(f, JSON.stringify({ access_token: "SEC_ACC_1", refresh_token: "SEC_REF_2", client_id: "cid", expires_in: 3600, obtained_at: new Date().toISOString(), scope: "read", ...extra }), { mode: 0o600 });

const apiBook = (o = {}) => ({
  id: 1, title: "Middlemarch", author: "George Eliot", status: "finished", is_private: false, progress: 1,
  started_reading_at: "2025-01-02T10:00:00Z", finished_reading_at: "2025-02-01T18:30:00Z", rating: 4.5,
  review: "PRIVATE_REVIEW", note: "PRIVATE_NOTE", manual_total_pages: null, list_ids: ["secret_list"],
  product: { title: "Middlemarch", author: "George Eliot", format: "paperback", isbn: null, page_count: 880, cover_url: "https://bookwise.com/product/cover/1/m" },
  ...o,
});
const snapBook = (o = {}) => ({
  status: "finished", title: "Middlemarch", author: "George Eliot", cover_url: "https://bookwise.com/product/cover/1/m",
  started_reading_at: "2025-01-02T10:00:00Z", finished_reading_at: "2025-02-01T18:30:00Z",
  progress: 1, pages: 880, rating: 4.5, format: "paperback", isbn: "9780141439549", ...o,
});

test("library-publish: pagination, allowlist, H1 privacy unpublish vs missing-API guard, M6 weekly republish, H4 no-lock, M8/M9 safe remotes", async () => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), "lib-pub-"));
  const bare = await createBare(tmp);
  const tok = path.join(tmp, "token.json");
  await writeToken(tok);

  let mode = "init";
  const srv = await startServer((req, res) => {
    const u = new URL(req.url, "http://127.0.0.1");
    assert.equal(req.headers.authorization, "Bearer SEC_ACC_1");
    res.writeHead(200, { "content-type": "application/json" });
    if (mode === "off_origin") return res.end(JSON.stringify({ results: [apiBook()], next: "https://evil.example/books/api/v1/books?c=1" }));
    if (mode === "empty") return res.end(JSON.stringify({ results: [], next: null }));
    if (mode === "missing_six") {
      return res.end(JSON.stringify({ results: Array.from({ length: 4 }, (_, i) => apiBook({ id: i + 1, title: `Fin ${i + 1}`, finished_reading_at: `2025-01-0${i + 1}T18:30:00Z` })), next: null }));
    }
    if (!u.searchParams.get("cursor")) {
      return res.end(JSON.stringify({
        results: [
          ...Array.from({ length: 6 }, (_, i) => apiBook({ id: i + 1, title: `Fin ${i + 1}`, is_private: mode === "hide_six", manual_total_pages: i === 0 ? 312 : null, finished_reading_at: `2025-01-0${i + 1}T18:30:00Z` })),
          apiBook({ id: 90, title: "Want", status: "want_to_read", finished_reading_at: null }),
          apiBook({ id: 91, title: "PrivRead", status: "currently_reading", is_private: true, started_reading_at: "2026-12-27T08:00:00Z", finished_reading_at: null }),
        ],
        next: `${srv.origin}/books/api/v1/books?limit=200&cursor=p2`,
      }));
    }
    res.end(JSON.stringify({
      results: [
        ...Array.from({ length: 4 }, (_, i) => apiBook({ id: i + 7, title: `Fin ${i + 7}`, finished_reading_at: `2025-01-${String(i + 7).padStart(2, "0")}T18:30:00Z` })),
        apiBook({ id: 92, title: "NowRead", author: null, status: "currently_reading", started_reading_at: "2026-12-20T09:00:00Z", finished_reading_at: null, progress: 0.62, rating: null, product: { title: "NowRead", author: "ProdAuth", format: "ebook", isbn: "9780000000002", page_count: 420, cover_url: "https://bookwise.com/product/cover/2/x" } }),
        apiBook({ id: 93, title: "NullPriv", is_private: null, finished_reading_at: "2025-01-20T18:30:00Z" }),
      ],
      next: null,
    }));
  });

  try {
    const env = { READWISE_TOKEN_FILE: tok, LIBRARY_PUBLISH_REMOTE: bare, LIBRARY_PUBLISH_BRANCH: "library-data", LIBRARY_PUBLISH_API_ORIGIN: srv.origin, LIBRARY_MIN_FINISHED: "10", LIBRARY_EXPORTED_DATE: "2026-12-01" };

    const r1 = await runPublish(env);
    assert.equal(r1.code, 0, r1.stderr);
    assert.ok(!r1.stdout.includes("SEC_") && !r1.stderr.includes("SEC_"));
    assert.equal(await runGit(["rev-list", "--count", "refs/heads/library-data"], bare), "1");
    const sha1 = await runGit(["rev-parse", "refs/heads/library-data"], bare);
    const raw1 = await runGit(["show", "refs/heads/library-data:library-snapshot.json"], bare);
    const snap1 = JSON.parse(raw1);
    assert.equal(snap1.books.length, 11);
    assert.equal(snap1.books[0].author, "ProdAuth");
    assert.equal(snap1.books.find((b) => b.title === "Fin 1").pages, 312);
    assert.ok(!/PRIVATE_REVIEW|PRIVATE_NOTE|secret_list|PrivRead|NullPriv/.test(raw1));

    // <7d unchanged -> skip; >=7d unchanged -> weekly republish (M6)
    assert.equal((await runPublish({ ...env, LIBRARY_EXPORTED_DATE: "2026-12-04" })).code, 0);
    assert.equal(await runGit(["rev-parse", "refs/heads/library-data"], bare), sha1);
    assert.equal((await runPublish({ ...env, LIBRARY_EXPORTED_DATE: "2026-12-08" })).code, 0);
    const sha3 = await runGit(["rev-parse", "refs/heads/library-data"], bare);
    assert.notEqual(sha3, sha1);

    // H1: 6 missing from API, off-origin, empty -> refused; 6 hidden via is_private -> published
    for (const bad of ["missing_six", "off_origin", "empty"]) {
      mode = bad;
      assert.notEqual((await runPublish(env)).code, 0);
    }
    assert.equal(await runGit(["rev-parse", "refs/heads/library-data"], bare), sha3);

    mode = "hide_six";
    assert.equal((await runPublish({ ...env, LIBRARY_EXPORTED_DATE: "2026-12-09" })).code, 0);
    assert.equal(await runGit(["rev-list", "--count", "refs/heads/library-data"], bare), "1");
    const snapHide = JSON.parse(await runGit(["show", "refs/heads/library-data:library-snapshot.json"], bare));
    assert.equal(snapHide.books.filter((b) => b.status === "finished").length, 4);
    assert.ok(!snapHide.books.some((b) => b.title === "Fin 1"));

    // H4: old .lock file ignored
    await writeFile(`${tok}.lock`, JSON.stringify({ pid: process.pid }), { mode: 0o600 });
    assert.equal((await runPublish({ ...env, LIBRARY_EXPORTED_DATE: "2026-12-09" })).code, 0);

    // M8/M9: reject RitikPatni, credentialed remotes, and raw fetch errors
    for (const badRemote of [
      "https://github.com/RitikPatni/BotFolio.git",
      "https://user:pass@github.com/notritikpatni/BotFolio.git",
      "https://ghp_secret@github.com/notritikpatni/BotFolio.git",
      "user:pass@github.com:notritikpatni/BotFolio.git",
    ]) {
      const rBad = await runPublish({ ...env, LIBRARY_PUBLISH_REMOTE: badRemote });
      assert.notEqual(rBad.code, 0);
      assert.ok(!rBad.stderr.includes("ghp_secret") && !rBad.stderr.includes("user:pass"));
    }
    const rFetch = await runPublish({ ...env, LIBRARY_PUBLISH_API_ORIGIN: "http://127.0.0.1:1" });
    assert.notEqual(rFetch.code, 0);
    assert.equal(rFetch.stderr.trim(), "Readwise Books API request failed");
  } finally {
    await srv.close();
    await rm(tmp, { recursive: true, force: true });
  }
});

test("library-publish (M5, H4): pre-POST temp+fsync, pending recovery on rename failure, 401 refresh, and git timeout", async () => {
  const { pendingTokenPath, readTokenFile, refreshOAuthToken } = await import("./library-publish.mjs");
  const tmp = await mkdtemp(path.join(os.tmpdir(), "lib-m5-"));
  const bare = await createBare(tmp);
  const tok = path.join(tmp, "token.json");
  await writeToken(tok, { access_token: "OLD", refresh_token: "OLD_REF", obtained_at: new Date(Date.now() - 3550 * 1000).toISOString() });

  let calls = 0;
  let failTok = false;
  let force401 = false;
  let valid = "";
  const srv = await startServer((req, res) => {
    const u = new URL(req.url, "http://127.0.0.1");
    if (req.method === "POST" && u.pathname === "/o/token/") {
      calls += 1;
      if (failTok) { res.writeHead(400); return res.end(JSON.stringify({ secret: "NO_LEAK_BODY" })); }
      valid = `ACC_${calls}`;
      res.writeHead(200, { "content-type": "application/json" });
      return res.end(JSON.stringify({ access_token: valid, refresh_token: `REF_${calls}`, expires_in: 7200, scope: "read" }));
    }
    if (force401) { force401 = false; res.writeHead(401); return res.end(); }
    if (req.headers.authorization !== `Bearer ${valid}`) { res.writeHead(401); return res.end(); }
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ results: [apiBook()], next: null }));
  });

  try {
    // M5: unwritable dir fails BEFORE refresh POST
    const roDir = path.join(tmp, "ro");
    await mkdir(roDir, { mode: 0o500 });
    await assert.rejects(() => refreshOAuthToken(path.join(roDir, "t.json"), { client_id: "c", refresh_token: "r", access_token: "", expires_in: 0, obtainedMs: 0, obtainedFormat: "iso", scope: "read" }, srv.origin), /pending/i);
    assert.equal(calls, 0);
    await chmod(roDir, 0o700);

    // M5: rename failure preserves pending 0600; startup recovers without extra refresh
    const tokData = await readTokenFile(tok);
    await assert.rejects(() => refreshOAuthToken(tok, tokData, srv.origin, { renameFn: async () => { throw new Error("EPERM"); } }), /preserved/i);
    const pending = pendingTokenPath(tok);
    assert.equal((await stat(pending)).mode & 0o777, 0o600);
    assert.equal(JSON.parse(await readFile(pending, "utf8")).refresh_token, "REF_1");

    // Recovery rename failure must throw and preserve pending
    await assert.rejects(
      () => readTokenFile(tok, { renameFn: async () => { throw new Error("EACCES"); } }),
      /recover/i,
    );
    assert.ok(await stat(pending));

    // Stale or equal pending obtained_at must NOT overwrite main token; pending is deleted
    const mainNow = new Date().toISOString();
    const olderTs = new Date(Date.now() - 60_000).toISOString();
    const staleTok = path.join(tmp, "stale-token.json");
    const stalePending = pendingTokenPath(staleTok);
    await writeToken(staleTok, { access_token: "MAIN_NEW", refresh_token: "MAIN_REF", obtained_at: mainNow });
    await writeToken(stalePending, { access_token: "PEND_OLD", refresh_token: "PEND_REF", obtained_at: olderTs });
    assert.equal((await readTokenFile(staleTok)).access_token, "MAIN_NEW");
    await assert.rejects(() => stat(stalePending));

    await writeToken(stalePending, { access_token: "PEND_EQ", refresh_token: "PEND_REF", obtained_at: mainNow });
    assert.equal((await readTokenFile(staleTok)).access_token, "MAIN_NEW");
    await assert.rejects(() => stat(stalePending));

    const env = { READWISE_TOKEN_FILE: tok, LIBRARY_PUBLISH_REMOTE: bare, LIBRARY_PUBLISH_API_ORIGIN: srv.origin, LIBRARY_MIN_FINISHED: "1" };
    assert.equal((await runPublish(env)).code, 0);
    assert.equal(calls, 1);
    assert.equal(JSON.parse(await readFile(tok, "utf8")).access_token, "ACC_1");

    force401 = true;
    assert.equal((await runPublish(env)).code, 0);
    assert.equal(calls, 2);

    force401 = true;
    failTok = true;
    const rFail = await runPublish(env);
    assert.notEqual(rFail.code, 0);
    assert.ok(!rFail.stderr.includes("NO_LEAK_BODY") && !rFail.stderr.includes("REF_2"));

    // H4: hung git command times out without leaking remote/args
    const fakeBin = path.join(tmp, "bin");
    await mkdir(fakeBin);
    await writeFile(path.join(fakeBin, "git"), "#!/bin/sh\nsleep 5\n", { mode: 0o755 });
    failTok = false;
    const rTo = await runPublish({ ...env, PATH: `${fakeBin}:${process.env.PATH}`, LIBRARY_PUBLISH_REMOTE: path.join(tmp, "secret-remote.git"), LIBRARY_GIT_TIMEOUT_MS: "150" });
    assert.notEqual(rTo.code, 0);
    assert.match(rTo.stderr, /git init timed out after 150ms/);
    assert.ok(!rTo.stderr.includes("secret-remote.git"));
  } finally {
    await srv.close();
    await rm(tmp, { recursive: true, force: true });
  }
});

test("library-snapshot & library-refresh: H1/H2/H3/M6/M7/L contracts", async () => {
  const { validateSnapshotBytes, isAllowedCoverUrl, hasMeaningfulLibraryChange, fetchAllowedCoverBuffer, stripHtmlTags } =
    await import("./lib/library-snapshot.mjs");
  const { slugifyTitle, matchExistingBook, cleanOrphanCovers } = await import("./library-refresh.mjs");

  // H2: entity decoding without double-decode
  assert.equal(stripHtmlTags("<p>Man&#39;s &amp;#39;Search&#x27; &mdash; &middot; &quot;OK&quot;</p>"), `Man's &#39;Search' — · "OK"`);

  // H1 (>50% drop + override), M6 (14-day staleness), schema
  const snapOf = (n, exported = TODAY) => JSON.stringify({ exported, books: Array.from({ length: n }, (_, i) => snapBook({ title: `B${i}`, finished_reading_at: `2025-05-${String((i % 28) + 1).padStart(2, "0")}T18:30:00Z` })) });
  assert.equal(validateSnapshotBytes(snapOf(10), { existingFinishedCount: 20 }).finishedCount, 10);
  assert.throws(() => validateSnapshotBytes(snapOf(9), { existingFinishedCount: 20 }), /half/i);
  assert.equal(validateSnapshotBytes(snapOf(9), { existingFinishedCount: 20, allowLargeDrop: true }).finishedCount, 9);
  assert.throws(() => validateSnapshotBytes(JSON.stringify({ exported: TODAY, books: [] })), /bounds/i);

  const nowMs = Date.parse("2026-12-28T12:00:00Z");
  assert.equal(validateSnapshotBytes(snapOf(2, "2026-12-14"), { nowMs }).finishedCount, 2);
  assert.throws(() => validateSnapshotBytes(snapOf(2, "2026-12-13"), { nowMs }), /15 days old/);
  assert.throws(() => validateSnapshotBytes(JSON.stringify({ exported: TODAY, books: [{ ...snapBook(), note: "x" }] })), /key/i);
  assert.equal(isAllowedCoverUrl("https://bookwise.com/product/cover/1/a"), true);
  assert.equal(isAllowedCoverUrl("https://evil.example/a.jpg"), false);
  assert.equal(isAllowedCoverUrl("https://bookwise.com/none-none"), false);

  // L: progress-only daily cap
  const prev = { exported: "2026-12-27", currentBook: { slug: "a", progress: 40 }, books: [{ slug: "b" }] };
  assert.equal(hasMeaningfulLibraryChange(prev, { ...prev, exported: "2026-12-28" }), false);
  assert.equal(hasMeaningfulLibraryChange(prev, { ...prev, exported: "2026-12-28", currentBook: { slug: "a", progress: 50 } }), true);
  assert.equal(hasMeaningfulLibraryChange({ ...prev, exported: "2026-12-28" }, { ...prev, exported: "2026-12-28", currentBook: { slug: "a", progress: 60 } }), false);
  assert.equal(hasMeaningfulLibraryChange({ ...prev, exported: "2026-12-28" }, { ...prev, exported: "2026-12-28", books: [{ slug: "b" }, { slug: "c" }] }), true);

  // L: streaming cover cap + redirect host check
  const srv = await startServer((req, res) => {
    if (req.url === "/good") { res.writeHead(302, { location: `${srv.origin}/img` }); return res.end(); }
    if (req.url === "/evil") { res.writeHead(302, { location: "https://evil.example/x.jpg" }); return res.end(); }
    if (req.url === "/img") { res.writeHead(200, { "content-type": "image/jpeg" }); return res.end(Buffer.alloc(600, 0x41)); }
    res.writeHead(200, { "content-type": "image/jpeg" });
    for (let i = 0; i < 20; i += 1) res.write(Buffer.alloc(1024, 0x42));
    res.end();
  });
  try {
    const allow = (u) => { try { return new URL(u).origin === srv.origin; } catch { return false; } };
    assert.equal((await fetchAllowedCoverBuffer(`${srv.origin}/good`, { validateUrl: allow })).length, 600);
    await assert.rejects(() => fetchAllowedCoverBuffer(`${srv.origin}/evil`, { validateUrl: allow }), /allowlist/i);
    await assert.rejects(() => fetchAllowedCoverBuffer(`${srv.origin}/stream`, { validateUrl: allow, maxBytes: 4096 }), /max byte size/i);
  } finally {
    await srv.close();
  }

  // H3: Devanagari-only & very long slugs; legacy slugs preserved
  const deva = slugifyTitle("गोदान");
  assert.match(deva, /^book-[a-f0-9]{12}$/);
  assert.equal(deva, slugifyTitle("गोदान"));
  assert.notEqual(deva, slugifyTitle("गुनाहों का देवता"));
  const longSlug = slugifyTitle("A Very Long Book Title With Many Words ".repeat(12));
  assert.match(longSlug, /^[a-z0-9][a-z0-9-]*$/);
  assert.ok(Buffer.byteLength(`${longSlug}.webp`) < 255 && longSlug.length <= 100);
  assert.equal(slugifyTitle("प्रेम कबूतर"), "prem-kabootar");
  assert.equal(slugifyTitle("दीवार में एक खिड़की रहती थी"), "deewar-mein-ek-khidki-rehti-thi");

  // M7: ISBN, exact title, alias map only (no substring false positives)
  const md = [
    { slug: "10", title: "10वीं फेल", isbn13: "", isbn10: "" },
    { slug: "humans", title: "Humans", isbn13: "", isbn10: "" },
    { slug: "fire-and-blood", title: "Fire & Blood", isbn13: "9781524796280", isbn10: "" },
  ];
  assert.equal(matchExistingBook({ title: "A Book About Humans", isbn: null }, md), null);
  assert.equal(matchExistingBook({ title: "100 Years", isbn: null }, md), null);
  assert.equal(matchExistingBook({ title: "Fire and Blood", isbn: null }, md)?.slug, "fire-and-blood");
  assert.equal(matchExistingBook({ title: "Renamed", isbn: "9781524796280" }, md)?.slug, "fire-and-blood");
  assert.equal(matchExistingBook({ title: "Humans: A Brief History of How We F*cked It All Up", isbn: null }, md)?.slug, "humans");

  // H1: orphan cover cleanup
  const tmpCovers = await mkdtemp(path.join(os.tmpdir(), "lib-orphan-"));
  try {
    await writeFile(path.join(tmpCovers, "keep.webp"), "ok");
    await writeFile(path.join(tmpCovers, "removed.webp"), "gone");
    await cleanOrphanCovers(tmpCovers, new Set(["keep.webp"]));
    assert.ok(await stat(path.join(tmpCovers, "keep.webp")));
    await assert.rejects(() => stat(path.join(tmpCovers, "removed.webp")));
  } finally {
    await rm(tmpCovers, { recursive: true, force: true });
  }
});

test("library-refresh: preserves existing library.json slugs, genres, description, and fails --strict on slug changes", async () => {
  const refreshScript = path.join(rootDir, "scripts", "library-refresh.mjs");
  const tmp = await mkdtemp(path.join(os.tmpdir(), "lib-slug-keep-"));
  try {
    const dataDir = path.join(tmp, "src", "data");
    await mkdir(dataDir, { recursive: true });
    const existingLib = {
      exported: TODAY,
      currentBook: null,
      books: [
        {
          slug: "when-we-believed-in-mermaids",
          title: "When We Believed in Mermaids",
          author: "Barbara O'Neal",
          finishedAt: "2021-10-18T18:30:00Z",
          finishedDateIso: "2021-10-19",
          rating: 3,
          pages: null,
          format: "Ebook",
          language: "english",
          cover: null,
          thumb: null,
          isbn13: "9781542004510",
          description: "Kept description",
        },
        {
          slug: "the-racketeer",
          title: "The Racketeer",
          author: "John Grisham",
          finishedAt: "2020-05-30T18:30:00Z",
          finishedDateIso: "2020-05-31",
          rating: 3,
          pages: 386,
          format: "Paperback",
          language: "english",
          cover: null,
          thumb: null,
          genres: ["fiction"],
          isbn13: "9781444757200",
        },
        {
          slug: "custom-ts-book",
          title: "Original Title",
          author: "Author A",
          finishedAt: "2020-01-05T18:30:00Z",
          finishedDateIso: "2020-01-06",
          rating: 4,
          pages: 200,
          format: "Paperback",
          language: "english",
          cover: null,
          thumb: null,
          genres: ["history"],
          description: "Preserved via finishedAt",
        },
      ],
    };
    const libPath = path.join(dataDir, "library.json");
    await writeFile(libPath, `${JSON.stringify(existingLib, null, 2)}\n`, "utf8");

    // Snapshot renames titles: ISBN matches 2, exact finishedAt matches 3rd; all keep slug + genres/description
    const snapOkPath = path.join(tmp, "snap-ok.json");
    await writeFile(
      snapOkPath,
      JSON.stringify({
        exported: TODAY,
        books: [
          snapBook({
            title: "When We Believed in Mermaids: A Novel",
            author: "Barbara O'Neal",
            finished_reading_at: "2021-10-18T18:30:00Z",
            isbn: "9781542004510",
          }),
          snapBook({
            title: "The Racketeer [Nov 06, 2012] Grisham, John",
            author: "John Grisham",
            finished_reading_at: "2020-05-30T18:30:00Z",
            isbn: "9781444757200",
          }),
          snapBook({
            title: "Renamed Title Without ISBN",
            author: "Author A",
            finished_reading_at: "2020-01-05T18:30:00Z",
            isbn: null,
          }),
        ],
      }),
      "utf8",
    );

    await execFileAsync(process.execPath, [refreshScript, "--input", snapOkPath, "--strict"], { cwd: tmp });
    const updated = JSON.parse(await readFile(libPath, "utf8"));
    assert.deepEqual(
      updated.books.map((b) => b.slug),
      ["when-we-believed-in-mermaids", "the-racketeer", "custom-ts-book"],
    );
    assert.equal(updated.books[0].description, "Kept description");
    assert.deepEqual(updated.books[1].genres, ["fiction"]);
    assert.deepEqual(updated.books[2].genres, ["history"]);
    assert.equal(updated.books[2].description, "Preserved via finishedAt");

    // Moving finishedAt on an exact-title book still preserves its existing slug across ALL books
    const snapMovedTsPath = path.join(tmp, "snap-moved-ts.json");
    await writeFile(
      snapMovedTsPath,
      JSON.stringify({
        exported: TODAY,
        books: [
          snapBook({
            title: "When We Believed in Mermaids: A Novel",
            author: "Barbara O'Neal",
            finished_reading_at: "2021-10-18T18:30:00Z",
            isbn: "9781542004510",
          }),
          snapBook({
            title: "The Racketeer [Nov 06, 2012] Grisham, John",
            author: "John Grisham",
            finished_reading_at: "2020-05-30T18:30:00Z",
            isbn: "9781444757200",
          }),
          snapBook({
            title: "Renamed Title Without ISBN",
            author: "Author A",
            finished_reading_at: "2020-01-09T18:30:00Z",
            isbn: null,
          }),
        ],
      }),
      "utf8",
    );
    await execFileAsync(process.execPath, [refreshScript, "--input", snapMovedTsPath, "--strict"], { cwd: tmp });
    const afterMovedTs = JSON.parse(await readFile(libPath, "utf8"));
    assert.deepEqual(
      afterMovedTs.books.map((b) => b.slug),
      ["when-we-believed-in-mermaids", "the-racketeer", "custom-ts-book"],
    );

    const { findSlugChanges } = await import("./library-refresh.mjs");
    assert.deepEqual(
      findSlugChanges(
        [{ slug: "custom-ts-book", title: "Renamed Title Without ISBN", author: "Author A", finishedAt: "2020-01-09T18:30:00Z" }],
        [{ slug: "renamed-title-without-isbn", title: "Renamed Title Without ISBN", author: "Author A", finishedAt: "2020-01-09T18:30:00Z" }],
      ),
      [{ from: "custom-ts-book", to: "renamed-title-without-isbn" }],
    );
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});

test("library-refresh: finishedAt fallback guards same-day addition, same-day hide+add, and Hindi/Latin author compatibility", async () => {
  const refreshScript = path.join(rootDir, "scripts", "library-refresh.mjs");
  const { authorsCompatible, findSlugChanges } = await import("./library-refresh.mjs");
  assert.equal(authorsCompatible("विनोद कुमार शुक्ल", "Vinod Kumar Shukla"), true);
  assert.equal(authorsCompatible("नीलोत्पल मृणाल, Nilotpal Mrinal", "Nilotpal Mrinal"), true);
  assert.equal(authorsCompatible("नीलोत्पल मृणाल", "Nilotpal Mrinal"), true);
  assert.equal(authorsCompatible("मानव कौल", "Kaul, Manav"), true);
  assert.equal(authorsCompatible("Abhishek Singh", "Ajay Raj Singh"), false);
  assert.equal(authorsCompatible("Format: Paperback", "Agatha Christie"), false);
  const tmp = await mkdtemp(path.join(os.tmpdir(), "lib-ts-guard-"));
  try {
    const dataDir = path.join(tmp, "src", "data");
    await mkdir(dataDir, { recursive: true });
    const libPath = path.join(dataDir, "library.json");

    // 1. Same-day addition: a new Latin-titled book finished 2024-01-31 must NOT take prem-kabootar's slug/metadata
    const baseExisting = {
      exported: TODAY,
      currentBook: null,
      books: [
        {
          slug: "prem-kabootar",
          title: "प्रेम कबूतर",
          author: "Manav Kaul",
          finishedAt: "2024-01-31T18:30:00Z",
          finishedDateIso: "2024-02-01",
          rating: 4,
          pages: 140,
          format: "Paperback",
          language: "hindi",
          cover: null,
          thumb: null,
          genres: ["hindi-fiction"],
          description: "Prem Kabootar metadata",
        },
        {
          slug: "old-isbn-book",
          title: "Old ISBN Book",
          author: "Manav Kaul",
          finishedAt: "2024-02-10T18:30:00Z",
          finishedDateIso: "2024-02-11",
          rating: 4,
          pages: 180,
          format: "Paperback",
          language: "english",
          cover: null,
          thumb: null,
          isbn13: "9781111111111",
          genres: ["essay"],
          description: "Old ISBN metadata",
        },
        {
          slug: "vinod-book",
          title: "पुराना शीर्षक",
          author: "विनोद कुमार शुक्ल",
          finishedAt: "2024-03-01T18:30:00Z",
          finishedDateIso: "2024-03-02",
          rating: 5,
          pages: 210,
          format: "Paperback",
          language: "hindi",
          cover: null,
          thumb: null,
          genres: ["literature"],
          description: "Vinod metadata",
        },
        {
          slug: "nilotpal-book",
          title: "Old Nilotpal Title",
          author: "Nilotpal Mrinal",
          finishedAt: "2024-03-05T18:30:00Z",
          finishedDateIso: "2024-03-06",
          rating: 4,
          pages: 220,
          format: "Paperback",
          language: "hindi",
          cover: null,
          thumb: null,
          genres: ["satire"],
          description: "Nilotpal metadata",
        },
      ],
    };
    await writeFile(libPath, `${JSON.stringify(baseExisting, null, 2)}\n`, "utf8");

    const snapSameDayAdd = path.join(tmp, "snap-same-day-add.json");
    await writeFile(
      snapSameDayAdd,
      JSON.stringify({
        exported: TODAY,
        books: [
          // Sorts before "प्रेम कबूतर" on same finished_reading_at; even same author must not steal prem-kabootar
          snapBook({
            title: "A Brand New Latin Book",
            author: "Manav Kaul",
            finished_reading_at: "2024-01-31T18:30:00Z",
            isbn: null,
          }),
          snapBook({
            title: "प्रेम कबूतर",
            author: "Kaul, Manav",
            finished_reading_at: "2024-01-31T18:30:00Z",
            isbn: null,
          }),
          snapBook({
            title: "Old ISBN Book",
            author: "Manav Kaul",
            finished_reading_at: "2024-02-10T18:30:00Z",
            isbn: "9781111111111",
          }),
          // Unique unmatched timestamp + Hindi/Latin author spelling should still preserve slug + metadata
          snapBook({
            title: "Renamed Vinod Book",
            author: "Vinod Kumar Shukla",
            finished_reading_at: "2024-03-01T18:30:00Z",
            isbn: null,
          }),
          snapBook({
            title: "Renamed Nilotpal Book",
            author: "नीलोत्पल मृणाल, Nilotpal Mrinal",
            finished_reading_at: "2024-03-05T18:30:00Z",
            isbn: null,
          }),
        ],
      }),
      "utf8",
    );

    await execFileAsync(process.execPath, [refreshScript, "--input", snapSameDayAdd, "--strict"], { cwd: tmp });
    const afterAdd = JSON.parse(await readFile(libPath, "utf8"));
    const prem = afterAdd.books.find((b) => b.title === "प्रेम कबूतर");
    const added = afterAdd.books.find((b) => b.title === "A Brand New Latin Book");
    const vinod = afterAdd.books.find((b) => b.title === "Renamed Vinod Book");
    const nilotpal = afterAdd.books.find((b) => b.title === "Renamed Nilotpal Book");
    assert.equal(prem?.slug, "prem-kabootar");
    assert.deepEqual(prem?.genres, ["hindi-fiction"]);
    assert.equal(prem?.description, "Prem Kabootar metadata");
    assert.equal(added?.slug, "a-brand-new-latin-book");
    assert.equal(added?.genres, undefined);
    assert.equal(added?.description, undefined);
    assert.equal(vinod?.slug, "vinod-book");
    assert.equal(vinod?.description, "Vinod metadata");
    assert.equal(nilotpal?.slug, "nilotpal-book");
    assert.equal(nilotpal?.description, "Nilotpal metadata");

    // 2. Same-day hide+add: hiding a book and adding a different book on the same date must NOT inherit slug/metadata
    //    (tested for both incompatible authors and conflicting ISBNs with same author)
    await writeFile(libPath, `${JSON.stringify(baseExisting, null, 2)}\n`, "utf8");
    const snapHideAdd = path.join(tmp, "snap-hide-add.json");
    await writeFile(
      snapHideAdd,
      JSON.stringify({
        exported: TODAY,
        books: [
          // prem-kabootar hidden; different author book added on 2024-01-31
          snapBook({
            title: "Unrelated Daymate",
            author: "Someone Else",
            finished_reading_at: "2024-01-31T18:30:00Z",
            isbn: null,
          }),
          // old-isbn-book hidden; same-author book with conflicting ISBN added on 2024-02-10
          snapBook({
            title: "Different ISBN Same Author",
            author: "Manav Kaul",
            finished_reading_at: "2024-02-10T18:30:00Z",
            isbn: "9782222222222",
          }),
          // vinod-book hidden; TWO unmatched same-author books added on 2024-03-01 (ambiguous -> neither inherits)
          snapBook({
            title: "Ambiguous One",
            author: "Vinod Kumar Shukla",
            finished_reading_at: "2024-03-01T18:30:00Z",
            isbn: null,
          }),
          snapBook({
            title: "Ambiguous Two",
            author: "Vinod Kumar Shukla",
            finished_reading_at: "2024-03-01T18:30:00Z",
            isbn: null,
          }),
          snapBook({
            title: "Old Nilotpal Title",
            author: "Nilotpal Mrinal",
            finished_reading_at: "2024-03-05T18:30:00Z",
            isbn: null,
          }),
        ],
      }),
      "utf8",
    );

    await execFileAsync(process.execPath, [refreshScript, "--input", snapHideAdd, "--strict"], { cwd: tmp });
    const afterHideAdd = JSON.parse(await readFile(libPath, "utf8"));
    assert.equal(afterHideAdd.books.some((b) => b.slug === "prem-kabootar"), false);
    assert.equal(afterHideAdd.books.some((b) => b.slug === "old-isbn-book"), false);
    assert.equal(afterHideAdd.books.some((b) => b.slug === "vinod-book"), false);

    const daymate = afterHideAdd.books.find((b) => b.title === "Unrelated Daymate");
    assert.equal(daymate?.slug, "unrelated-daymate");
    assert.equal(daymate?.genres, undefined);
    assert.equal(daymate?.description, undefined);

    const diffIsbn = afterHideAdd.books.find((b) => b.title === "Different ISBN Same Author");
    assert.equal(diffIsbn?.slug, "different-isbn-same-author");
    assert.equal(diffIsbn?.genres, undefined);
    assert.equal(diffIsbn?.description, undefined);

    const amb1 = afterHideAdd.books.find((b) => b.title === "Ambiguous One");
    const amb2 = afterHideAdd.books.find((b) => b.title === "Ambiguous Two");
    assert.equal(amb1?.slug, "ambiguous-one");
    assert.equal(amb1?.description, undefined);
    assert.equal(amb2?.slug, "ambiguous-two");
    assert.equal(amb2?.description, undefined);

    // findSlugChanges must not falsely flag same-day hide+add with different author or conflicting ISBN
    assert.deepEqual(
      findSlugChanges(baseExisting.books, afterHideAdd.books),
      [],
    );
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});
