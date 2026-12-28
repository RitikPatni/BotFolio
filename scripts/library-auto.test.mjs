import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const rootDir = process.cwd();
const publishScriptPath = path.join(rootDir, "scripts", "library-publish.mjs");
const validateScriptPath = path.join(rootDir, "scripts", "library-validate.mjs");
const workflowPath = path.join(rootDir, ".github", "workflows", "library-refresh.yml");

async function runGit(args, cwd) {
  const { stdout, stderr } = await execFileAsync("git", args, { cwd });
  return { stdout: stdout.trim(), stderr: stderr.trim() };
}

async function createBareRepo(baseDir) {
  const bareDir = path.join(baseDir, "remote.git");
  await runGit(["init", "--bare", "-q", bareDir], baseDir);
  return bareDir;
}

async function startMockReadwise(handler) {
  const server = http.createServer(handler);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  const origin = `http://127.0.0.1:${port}`;
  return {
    origin,
    close: () => new Promise((resolve, reject) => server.close((err) => (err ? reject(err) : resolve()))),
  };
}

function makeApiBook(overrides = {}) {
  return {
    id: 1001,
    title: "Middlemarch",
    subtitle: "A Study of Provincial Life",
    author: "George Eliot",
    status: "finished",
    is_private: false,
    creation_origin: "goodreads",
    progress: 1,
    started_reading_at: "2025-01-02T10:00:00Z",
    finished_reading_at: "2025-02-01T18:30:00Z",
    status_changed_at: "2025-02-01T18:30:00Z",
    rating: 4.5,
    review: "PRIVATE REVIEW TEXT THAT MUST NEVER LEAK",
    note: "PRIVATE NOTE TEXT THAT MUST NEVER LEAK",
    manual_total_pages: null,
    manual_total_seconds: null,
    list_ids: ["01secretlistid"],
    created: "2025-01-01T00:00:00Z",
    updated: "2025-02-02T00:00:00Z",
    product: {
      id: "576523309002996285",
      title: "Middlemarch (Catalog)",
      author: "George Eliot",
      format: "paperback",
      isbn: "9780141439549",
      page_count: 880,
      cover_url: "https://bookwise.com/product/cover/576523309002996285/middlemarch",
      summary: "Catalog summary that must not leak",
    },
    ...overrides,
  };
}

function makeValidSnapshotBook(overrides = {}) {
  return {
    status: "finished",
    title: "Middlemarch",
    author: "George Eliot",
    cover_url: "https://bookwise.com/product/cover/576523309002996285/middlemarch",
    started_reading_at: "2025-01-02T10:00:00Z",
    finished_reading_at: "2025-02-01T18:30:00Z",
    progress: 1,
    pages: 880,
    rating: 4.5,
    format: "paperback",
    isbn: "9780141439549",
    ...overrides,
  };
}

async function runPublish(env) {
  try {
    const res = await execFileAsync(process.execPath, [publishScriptPath], {
      cwd: rootDir,
      env: { ...process.env, ...env },
    });
    return { code: 0, stdout: res.stdout, stderr: res.stderr };
  } catch (err) {
    return {
      code: err.code ?? 1,
      stdout: err.stdout ?? "",
      stderr: err.stderr ?? "",
    };
  }
}

test("library-publish: paginates, enforces strict allowlist & privacy, picks latest public currently_reading, pushes single orphan commit, skips no-op, and erases history on privacy change", async () => {
  const tmpDir = await mkdtemp(path.join(os.tmpdir(), "lib-pub-e2e-"));
  const bareDir = await createBareRepo(tmpDir);
  const tokenFile = path.join(tmpDir, "token.json");
  await writeFile(
    tokenFile,
    JSON.stringify({
      access_token: "SUPER_SECRET_ACCESS_TOKEN_111",
      refresh_token: "SUPER_SECRET_REFRESH_TOKEN_222",
      client_id: "client-abc",
      expires_in: 3600,
      obtained_at: new Date().toISOString(),
      scope: "read",
    }),
    { mode: 0o600 },
  );

  let mode = "initial";
  const server = await startMockReadwise((req, res) => {
    const url = new URL(req.url, "http://127.0.0.1");
    assert.equal(req.headers.authorization, "Bearer SUPER_SECRET_ACCESS_TOKEN_111");
    if (url.pathname === "/books/api/v1/books" && !url.searchParams.get("cursor")) {
      const page1 = [
        makeApiBook({
          id: 1,
          title: "Finished One",
          finished_reading_at: "2025-03-01T18:30:00Z",
          manual_total_pages: 312,
        }),
        makeApiBook({
          id: 2,
          title: "Secret Private Finished",
          is_private: true,
          finished_reading_at: "2025-04-01T18:30:00Z",
        }),
        makeApiBook({
          id: 3,
          title: "Want To Read Book",
          status: "want_to_read",
          finished_reading_at: null,
        }),
        makeApiBook({
          id: 4,
          title: "Older Currently Reading",
          status: "currently_reading",
          started_reading_at: "2025-01-10T08:00:00Z",
          finished_reading_at: null,
          progress: 0.25,
        }),
        makeApiBook({
          id: 5,
          title: "Private Newest Currently Reading",
          status: "currently_reading",
          is_private: true,
          started_reading_at: "2026-12-27T08:00:00Z",
          finished_reading_at: null,
          progress: 0.9,
        }),
      ];
      res.writeHead(200, { "content-type": "application/json" });
      res.end(
        JSON.stringify({
          results: page1,
          next: `${server.origin}/books/api/v1/books?limit=200&cursor=page2`,
        }),
      );
      return;
    }

    if (url.pathname === "/books/api/v1/books" && url.searchParams.get("cursor") === "page2") {
      const page2 = [
        makeApiBook({
          id: 6,
          title: "Latest Public Reading",
          author: null,
          status: "currently_reading",
          started_reading_at: "2026-12-20T09:00:00Z",
          finished_reading_at: null,
          progress: 0.62,
          rating: null,
          product: {
            title: "Latest Public Reading",
            author: "Fallback Product Author",
            format: "ebook",
            isbn: "9780000000002",
            page_count: 420,
            cover_url: "https://bookwise.com/product/cover/2/latest",
          },
        }),
        makeApiBook({
          id: 7,
          title: "Finished Two",
          is_private: mode === "make_private",
          finished_reading_at: "2025-02-15T18:30:00Z",
        }),
        makeApiBook({
          id: 8,
          title: "Missing Privacy Flag",
          is_private: null,
          finished_reading_at: "2025-01-15T18:30:00Z",
        }),
      ];
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ results: page2, next: null }));
      return;
    }

    res.writeHead(404);
    res.end();
  });

  try {
    const baseEnv = {
      READWISE_TOKEN_FILE: tokenFile,
      LIBRARY_PUBLISH_REMOTE: bareDir,
      LIBRARY_PUBLISH_BRANCH: "library-data",
      LIBRARY_PUBLISH_API_ORIGIN: server.origin,
      LIBRARY_MIN_FINISHED: "1",
    };

    // Run 1: initial publish
    const r1 = await runPublish(baseEnv);
    assert.equal(r1.code, 0, `Run 1 failed: ${r1.stderr}\n${r1.stdout}`);
    assert.ok(!r1.stdout.includes("SUPER_SECRET"), "stdout must never contain tokens");
    assert.ok(!r1.stderr.includes("SUPER_SECRET"), "stderr must never contain tokens");

    const count1 = await runGit(["rev-list", "--count", "refs/heads/library-data"], bareDir);
    assert.equal(count1.stdout, "1", "library-data branch must have exactly 1 orphan commit");
    const sha1 = (await runGit(["rev-parse", "refs/heads/library-data"], bareDir)).stdout;
    const rawSnap1 = (await runGit(["show", "refs/heads/library-data:library-snapshot.json"], bareDir)).stdout;
    const snap1 = JSON.parse(rawSnap1);

    assert.deepEqual(Object.keys(snap1).sort(), ["books", "exported"]);
    assert.equal(snap1.books.length, 3, "Expected 1 currently_reading + 2 finished public books");
    assert.equal(snap1.books[0].status, "currently_reading");
    assert.equal(snap1.books[0].title, "Latest Public Reading");
    assert.equal(snap1.books[0].author, "Fallback Product Author");
    assert.equal(snap1.books[0].progress, 0.62);
    assert.equal(snap1.books[0].finished_reading_at, null);

    assert.equal(snap1.books[1].title, "Finished One");
    assert.equal(snap1.books[1].pages, 312, "manual_total_pages must override product.page_count");
    assert.equal(snap1.books[2].title, "Finished Two");

    const expectedKeys = [
      "author",
      "cover_url",
      "finished_reading_at",
      "format",
      "isbn",
      "pages",
      "progress",
      "rating",
      "started_reading_at",
      "status",
      "title",
    ];
    for (const book of snap1.books) {
      assert.deepEqual(Object.keys(book).sort(), expectedKeys);
    }
    assert.ok(!rawSnap1.includes("PRIVATE REVIEW"), "review must never appear in snapshot");
    assert.ok(!rawSnap1.includes("PRIVATE NOTE"), "note must never appear in snapshot");
    assert.ok(!rawSnap1.includes("01secretlistid"), "list_ids must never appear in snapshot");
    assert.ok(!rawSnap1.includes("Secret Private Finished"), "private book must be excluded");
    assert.ok(!rawSnap1.includes("Private Newest Currently Reading"), "private currently_reading must be excluded");
    assert.ok(!rawSnap1.includes("Missing Privacy Flag"), "book without is_private===false must be excluded");

    // Run 2: same books on another day -> no push (commit SHA unchanged)
    const r2 = await runPublish({ ...baseEnv, LIBRARY_EXPORTED_DATE: "2099-01-01" });
    assert.equal(r2.code, 0, `Run 2 failed: ${r2.stderr}`);
    const sha2 = (await runGit(["rev-parse", "refs/heads/library-data"], bareDir)).stdout;
    assert.equal(sha2, sha1, "Unchanged books must not create a new commit");

    // Run 3: Finished Two becomes private -> force-pushed single orphan commit, no history
    mode = "make_private";
    const r3 = await runPublish(baseEnv);
    assert.equal(r3.code, 0, `Run 3 failed: ${r3.stderr}`);
    const sha3 = (await runGit(["rev-parse", "refs/heads/library-data"], bareDir)).stdout;
    assert.notEqual(sha3, sha1, "Privacy change must publish a new orphan commit");
    const count3 = (await runGit(["rev-list", "--count", "refs/heads/library-data"], bareDir)).stdout;
    assert.equal(count3, "1", "Branch must remain a single orphan commit with no history");
    const rawSnap3 = (await runGit(["show", "refs/heads/library-data:library-snapshot.json"], bareDir)).stdout;
    assert.ok(!rawSnap3.includes("Finished Two"), "Newly private book must be absent from snapshot");
  } finally {
    await server.close();
    await rm(tmpDir, { recursive: true, force: true });
  }
});

test("library-publish: refreshes near-expiry token and on 401, writes 0600 atomically, never prints secrets even on token error", async () => {
  const tmpDir = await mkdtemp(path.join(os.tmpdir(), "lib-pub-oauth-"));
  const bareDir = await createBareRepo(tmpDir);
  const tokenFile = path.join(tmpDir, "token.json");
  await writeFile(
    tokenFile,
    JSON.stringify({
      access_token: "EXPIRED_ACCESS_AAA",
      refresh_token: "OLD_REFRESH_BBB",
      client_id: "client-xyz",
      expires_in: 3600,
      obtained_at: new Date(Date.now() - 3550 * 1000).toISOString(),
      scope: "read",
    }),
    { mode: 0o600 },
  );

  let refreshCalls = 0;
  let force401Once = false;
  let failTokenEndpoint = false;
  let currentValidAccess = "FRESH_ACCESS_CCC";

  const server = await startMockReadwise(async (req, res) => {
    const url = new URL(req.url, "http://127.0.0.1");
    if (req.method === "POST" && url.pathname === "/o/token/") {
      refreshCalls += 1;
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const body = new URLSearchParams(Buffer.concat(chunks).toString("utf8"));
      assert.equal(body.get("grant_type"), "refresh_token");
      assert.equal(body.get("client_id"), "client-xyz");

      if (failTokenEndpoint) {
        res.writeHead(400, { "content-type": "application/json" });
        res.end(JSON.stringify({ error: "invalid_grant", secret_leak_canary: "DO_NOT_LOG_THIS_BODY" }));
        return;
      }

      const nextAccess = refreshCalls === 1 ? "FRESH_ACCESS_CCC" : "RETRY_ACCESS_DDD";
      const nextRefresh = refreshCalls === 1 ? "ROTATED_REFRESH_EEE" : "ROTATED_REFRESH_FFF";
      currentValidAccess = nextAccess;
      res.writeHead(200, { "content-type": "application/json" });
      res.end(
        JSON.stringify({
          access_token: nextAccess,
          refresh_token: nextRefresh,
          expires_in: 7200,
          scope: "read",
        }),
      );
      return;
    }

    if (url.pathname === "/books/api/v1/books") {
      if (force401Once) {
        force401Once = false;
        res.writeHead(401, { "content-type": "application/json" });
        res.end(JSON.stringify({ error: "unauthenticated" }));
        return;
      }
      if (req.headers.authorization !== `Bearer ${currentValidAccess}`) {
        res.writeHead(401);
        res.end();
        return;
      }
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ results: [makeApiBook({ title: "OAuth Book" })], next: null }));
      return;
    }

    res.writeHead(404);
    res.end();
  });

  try {
    const baseEnv = {
      READWISE_TOKEN_FILE: tokenFile,
      LIBRARY_PUBLISH_REMOTE: bareDir,
      LIBRARY_PUBLISH_BRANCH: "library-data",
      LIBRARY_PUBLISH_API_ORIGIN: server.origin,
      LIBRARY_MIN_FINISHED: "1",
    };

    // Case 1: proactive near-expiry refresh
    const r1 = await runPublish(baseEnv);
    assert.equal(r1.code, 0, `Near-expiry run failed: ${r1.stderr}`);
    assert.equal(refreshCalls, 1);
    for (const secret of ["EXPIRED_ACCESS_AAA", "OLD_REFRESH_BBB", "FRESH_ACCESS_CCC", "ROTATED_REFRESH_EEE"]) {
      assert.ok(!r1.stdout.includes(secret) && !r1.stderr.includes(secret), `Leaked ${secret}`);
    }
    const mode1 = (await stat(tokenFile)).mode & 0o777;
    assert.equal(mode1, 0o600, "Rotated token file must have mode 0600");
    const rotated1 = JSON.parse(await readFile(tokenFile, "utf8"));
    assert.equal(rotated1.access_token, "FRESH_ACCESS_CCC");
    assert.equal(rotated1.refresh_token, "ROTATED_REFRESH_EEE");

    // Case 2: reactive 401 refresh even when token is not near expiry
    force401Once = true;
    const r2 = await runPublish(baseEnv);
    assert.equal(r2.code, 0, `401 refresh run failed: ${r2.stderr}`);
    assert.equal(refreshCalls, 2);
    const rotated2 = JSON.parse(await readFile(tokenFile, "utf8"));
    assert.equal(rotated2.access_token, "RETRY_ACCESS_DDD");
    assert.equal(rotated2.refresh_token, "ROTATED_REFRESH_FFF");
    assert.equal((await stat(tokenFile)).mode & 0o777, 0o600);

    // Case 3: token endpoint failure must NOT print response body
    force401Once = true;
    failTokenEndpoint = true;
    const r3 = await runPublish(baseEnv);
    assert.notEqual(r3.code, 0, "Failed token refresh must exit non-zero");
    assert.ok(!r3.stdout.includes("DO_NOT_LOG_THIS_BODY"), "Must not print token error body to stdout");
    assert.ok(!r3.stderr.includes("DO_NOT_LOG_THIS_BODY"), "Must not print token error body to stderr");
    assert.ok(!r3.stderr.includes("ROTATED_REFRESH_FFF"), "Must not print refresh token on error");
  } finally {
    await server.close();
    await rm(tmpDir, { recursive: true, force: true });
  }
});

test("library-publish: rejects off-origin next URL, empty results, implausible drop, concurrent lock, and RitikPatni remote", async () => {
  const tmpDir = await mkdtemp(path.join(os.tmpdir(), "lib-pub-guards-"));
  const bareDir = await createBareRepo(tmpDir);
  const tokenFile = path.join(tmpDir, "token.json");
  await writeFile(
    tokenFile,
    JSON.stringify({
      access_token: "VALID_ACCESS",
      refresh_token: "VALID_REFRESH",
      client_id: "client-guard",
      expires_in: 3600,
      obtained_at: new Date().toISOString(),
      scope: "read",
    }),
    { mode: 0o600 },
  );

  let scenario = "seed";
  const server = await startMockReadwise((_req, res) => {
    res.writeHead(200, { "content-type": "application/json" });
    if (scenario === "seed") {
      const books = Array.from({ length: 10 }, (_, i) =>
        makeApiBook({ id: i + 1, title: `Book ${i + 1}`, finished_reading_at: `2025-01-${String(i + 1).padStart(2, "0")}T18:30:00Z` }),
      );
      res.end(JSON.stringify({ results: books, next: null }));
    } else if (scenario === "off_origin_next") {
      res.end(
        JSON.stringify({
          results: [makeApiBook({ title: "Book 1" })],
          next: "https://evil.example/books/api/v1/books?cursor=abc",
        }),
      );
    } else if (scenario === "empty") {
      res.end(JSON.stringify({ results: [], next: null }));
    } else if (scenario === "huge_drop") {
      const books = Array.from({ length: 4 }, (_, i) =>
        makeApiBook({ id: i + 1, title: `Book ${i + 1}`, finished_reading_at: `2025-01-${String(i + 1).padStart(2, "0")}T18:30:00Z` }),
      );
      res.end(JSON.stringify({ results: books, next: null }));
    }
  });

  try {
    const baseEnv = {
      READWISE_TOKEN_FILE: tokenFile,
      LIBRARY_PUBLISH_REMOTE: bareDir,
      LIBRARY_PUBLISH_BRANCH: "library-data",
      LIBRARY_PUBLISH_API_ORIGIN: server.origin,
      LIBRARY_MIN_FINISHED: "1",
    };

    // Seed with 10 finished books
    const seed = await runPublish(baseEnv);
    assert.equal(seed.code, 0, seed.stderr);
    const seedSha = (await runGit(["rev-parse", "refs/heads/library-data"], bareDir)).stdout;

    // 1. Off-origin next URL -> error, nothing published
    scenario = "off_origin_next";
    const rOff = await runPublish(baseEnv);
    assert.notEqual(rOff.code, 0, "Off-origin next URL must fail");
    assert.equal((await runGit(["rev-parse", "refs/heads/library-data"], bareDir)).stdout, seedSha);

    // 2. Empty result -> error, nothing published
    scenario = "empty";
    const rEmpty = await runPublish(baseEnv);
    assert.notEqual(rEmpty.code, 0, "Empty result must fail");
    assert.equal((await runGit(["rev-parse", "refs/heads/library-data"], bareDir)).stdout, seedSha);

    // 3. Implausible drop (> 5 finished books dropped) -> error, nothing published
    scenario = "huge_drop";
    const rDrop = await runPublish(baseEnv);
    assert.notEqual(rDrop.code, 0, "Finished drop > 5 must fail");
    assert.equal((await runGit(["rev-parse", "refs/heads/library-data"], bareDir)).stdout, seedSha);

    // 4. Active lock file -> concurrent run refused
    scenario = "seed";
    const lockFile = `${tokenFile}.lock`;
    await writeFile(lockFile, JSON.stringify({ pid: process.pid, startedAt: new Date().toISOString() }), { mode: 0o600 });
    const rLocked = await runPublish(baseEnv);
    await rm(lockFile, { force: true });
    assert.notEqual(rLocked.code, 0, "Concurrent run while lock is held must exit non-zero");

    // 5. Refuse pushing to RitikPatni/BotFolio
    const rUpstream = await runPublish({
      ...baseEnv,
      LIBRARY_PUBLISH_REMOTE: "https://github.com/RitikPatni/BotFolio.git",
    });
    assert.notEqual(rUpstream.code, 0, "Must refuse pushing to RitikPatni/BotFolio");
  } finally {
    await server.close();
    await rm(tmpDir, { recursive: true, force: true });
  }
});

test("library-snapshot validator strictly enforces keys, types, lengths, size, cover host allowlist, and finished-count drop guard", async () => {
  const { validateSnapshotBytes, isAllowedCoverUrl, hasMeaningfulLibraryChange } = await import(
    "./lib/library-snapshot.mjs"
  );

  // Valid snapshot
  const validPayload = JSON.stringify({
    exported: "2026-12-28",
    books: [
      makeValidSnapshotBook({
        status: "currently_reading",
        finished_reading_at: null,
        progress: 0.42,
      }),
      ...Array.from({ length: 10 }, (_, i) =>
        makeValidSnapshotBook({
          title: `Book ${i + 1}`,
          finished_reading_at: `2025-05-${String(i + 1).padStart(2, "0")}T18:30:00Z`,
        }),
      ),
    ],
  });
  const ok = validateSnapshotBytes(validPayload, { existingFinishedCount: 15 });
  assert.equal(ok.finishedCount, 10, "Drop of exactly 5 must be allowed");

  // Drop of 6 refused
  assert.throws(
    () => validateSnapshotBytes(validPayload, { existingFinishedCount: 16 }),
    /drop/i,
    "Drop of more than 5 finished books must be refused",
  );

  // Extra top-level key refused
  assert.throws(
    () => validateSnapshotBytes(JSON.stringify({ exported: "2026-12-28", books: [makeValidSnapshotBook()], extra: 1 })),
    /key/i,
  );

  // Extra book key (private note) refused
  assert.throws(
    () =>
      validateSnapshotBytes(
        JSON.stringify({
          exported: "2026-12-28",
          books: [{ ...makeValidSnapshotBook(), note: "secret" }],
        }),
      ),
    /key/i,
  );

  // Missing book key refused
  const missingKeyBook = makeValidSnapshotBook();
  delete missingKeyBook.isbn;
  assert.throws(
    () => validateSnapshotBytes(JSON.stringify({ exported: "2026-12-28", books: [missingKeyBook] })),
    /key/i,
  );

  // Invalid status / >1 currently_reading / 0 finished
  assert.throws(
    () =>
      validateSnapshotBytes(
        JSON.stringify({
          exported: "2026-12-28",
          books: [makeValidSnapshotBook({ status: "want_to_read" })],
        }),
      ),
    /status/i,
  );
  assert.throws(
    () =>
      validateSnapshotBytes(
        JSON.stringify({
          exported: "2026-12-28",
          books: [
            makeValidSnapshotBook({ status: "currently_reading", finished_reading_at: null }),
            makeValidSnapshotBook({ status: "currently_reading", finished_reading_at: null }),
            makeValidSnapshotBook(),
          ],
        }),
      ),
    /currently_reading/i,
  );

  // String length limit & control char check
  assert.throws(
    () =>
      validateSnapshotBytes(
        JSON.stringify({
          exported: "2026-12-28",
          books: [makeValidSnapshotBook({ title: "A".repeat(301) })],
        }),
      ),
    /title/i,
  );
  assert.throws(
    () =>
      validateSnapshotBytes(
        JSON.stringify({
          exported: "2026-12-28",
          books: [makeValidSnapshotBook({ title: "Bad\u0000Title" })],
        }),
      ),
    /control|null/i,
  );

  // Size limit check
  assert.throws(
    () => validateSnapshotBytes(" ".repeat(1024 * 1024 + 10)),
    /size/i,
  );

  // Cover URL allowlist checks
  assert.equal(isAllowedCoverUrl("https://bookwise.com/product/cover/123/slug"), true);
  assert.equal(isAllowedCoverUrl("https://dfzgmkfntut7m.cloudfront.net/media/cover.jpg"), true);
  assert.equal(isAllowedCoverUrl("https://i.gr-assets.com/images/S/compressed.photo.goodreads.com/books/1.jpg"), true);
  assert.equal(isAllowedCoverUrl("https://m.media-amazon.com/images/S/compressed.photo.goodreads.com/books/1.jpg"), true);
  assert.equal(isAllowedCoverUrl("https://covers.openlibrary.org/b/id/1-L.jpg"), true);
  assert.equal(isAllowedCoverUrl("http://bookwise.com/product/cover/123/slug"), false);
  assert.equal(isAllowedCoverUrl("https://evil.example/cover.jpg"), false);
  assert.equal(isAllowedCoverUrl("https://user:pass@bookwise.com/cover.jpg"), false);
  assert.equal(isAllowedCoverUrl("https://bookwise.com:8443/cover.jpg"), false);
  assert.equal(isAllowedCoverUrl("https://bookwise.com/none-none"), false);

  assert.throws(
    () =>
      validateSnapshotBytes(
        JSON.stringify({
          exported: "2026-12-28",
          books: [makeValidSnapshotBook({ cover_url: "https://evil.example/pwn.jpg" })],
        }),
      ),
    /cover_url/i,
  );

  // Meaningful change check ignores exported date only
  const prev = { exported: "2026-12-26", currentBook: { slug: "a" }, books: [{ slug: "b" }] };
  assert.equal(hasMeaningfulLibraryChange(prev, { ...prev, exported: "2026-12-28" }), false);
  assert.equal(hasMeaningfulLibraryChange(prev, { ...prev, currentBook: { slug: "c" } }), true);
  assert.equal(hasMeaningfulLibraryChange(prev, { ...prev, books: [{ slug: "b" }, { slug: "d" }] }), true);

  // CLI smoke check for scripts/library-validate.mjs
  const tmpDir = await mkdtemp(path.join(os.tmpdir(), "lib-val-cli-"));
  try {
    const snapPath = path.join(tmpDir, "snap.json");
    await writeFile(snapPath, validPayload, "utf8");
    const { stdout } = await execFileAsync(process.execPath, [validateScriptPath, "--input", snapPath], { cwd: rootDir });
    assert.equal(JSON.parse(stdout).ok, true);
  } finally {
    await rm(tmpDir, { recursive: true, force: true });
  }
});

test("cover download helper checks allowlisted hosts on initial request and every redirect hop", async () => {
  const { fetchAllowedCoverBuffer } = await import("./lib/library-snapshot.mjs");

  const validImageBytes = Buffer.alloc(600, 0x41);
  const server = await startMockReadwise((req, res) => {
    if (req.url === "/good-redirect") {
      res.writeHead(302, { location: `${server.origin}/image.jpg` });
      res.end();
      return;
    }
    if (req.url === "/evil-redirect") {
      res.writeHead(302, { location: "https://evil.example/steal.jpg" });
      res.end();
      return;
    }
    if (req.url === "/loop") {
      res.writeHead(302, { location: `${server.origin}/loop` });
      res.end();
      return;
    }
    if (req.url === "/image.jpg") {
      res.writeHead(200, { "content-type": "image/jpeg" });
      res.end(validImageBytes);
      return;
    }
    res.writeHead(404);
    res.end();
  });

  try {
    // Allow 127.0.0.1 only for this unit test via explicit validator override
    const testValidator = (u) => {
      try {
        const parsed = new URL(u);
        return parsed.origin === server.origin;
      } catch {
        return false;
      }
    };

    const buf = await fetchAllowedCoverBuffer(`${server.origin}/good-redirect`, {
      validateUrl: testValidator,
    });
    assert.equal(buf.length, 600);

    await assert.rejects(
      () => fetchAllowedCoverBuffer(`${server.origin}/evil-redirect`, { validateUrl: testValidator }),
      /allowlist|redirect|host/i,
      "Redirect to non-allowlisted host must be rejected",
    );

    await assert.rejects(
      () => fetchAllowedCoverBuffer(`${server.origin}/loop`, { validateUrl: testValidator, maxRedirects: 3 }),
      /redirect/i,
      "Redirect loop must be rejected",
    );

    await assert.rejects(
      () => fetchAllowedCoverBuffer("https://evil.example/direct.jpg"),
      /allowlist|host/i,
      "Non-allowlisted initial URL must be rejected under default validator",
    );
  } finally {
    await server.close();
  }
});

test(".github/workflows/library-refresh.yml satisfies security, scheduling, validation, QA, and no-op contracts", async () => {
  const yml = await readFile(workflowPath, "utf8");
  assert.match(yml, /\bschedule:\s*\n\s*-\s*cron:/, "Workflow must have hourly cron schedule");
  assert.match(yml, /\bworkflow_dispatch:/, "Workflow must allow workflow_dispatch");
  assert.match(yml, /permissions:\s*\n\s*contents:\s*write/, "Workflow must set permissions: contents: write");
  assert.doesNotMatch(yml, /write-all|id-token:\s*write|packages:\s*write|actions:\s*write/, "Workflow must only request contents: write");
  assert.match(yml, /concurrency:\s*\n\s*group:/, "Workflow must define a concurrency group");
  assert.ok(
    yml.includes("https://raw.githubusercontent.com/notritikpatni/BotFolio/library-data/library-snapshot.json"),
    "Workflow must download from notritikpatni/BotFolio library-data branch",
  );
  assert.match(yml, /404/, "Workflow must handle missing branch/file (404) as clean no-op");
  assert.match(yml, /library-validate\.mjs/, "Workflow must strictly validate snapshot before refresh");
  assert.match(yml, /library-refresh\.mjs[\s\S]*--download-covers/, "Workflow must run library-refresh.mjs --download-covers");
  assert.match(yml, /hasMeaningfulLibraryChange/, "Workflow must only commit if something other than exported changed");
  const qaIdx = yml.indexOf("npm run qa:site");
  const pushIdx = yml.indexOf("git push");
  assert.ok(qaIdx > 0 && pushIdx > qaIdx, "Workflow must run npm run qa:site BEFORE git push");
});
