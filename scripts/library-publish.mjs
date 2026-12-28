#!/usr/bin/env node
/**
 * Fetch public finished + latest currently_reading books from the Readwise Books
 * API using a rotating OAuth token file and publish an explicit-allowlist
 * library-snapshot.json as a single orphan commit on the library-data branch
 * of notritikpatni/BotFolio.
 *
 * Designed for Linux cron with Node 22 plain stdlib (zero external dependencies).
 *
 * Environment:
 *   READWISE_TOKEN_FILE         Required path to OAuth token JSON file (mode 0600)
 *   LIBRARY_PUBLISH_REMOTE      Target git remote (default: https://github.com/notritikpatni/BotFolio.git)
 *   LIBRARY_PUBLISH_BRANCH      Target git branch (default: library-data)
 *   LIBRARY_PUBLISH_DIR         Optional git staging directory (default: temp dir)
 *   LIBRARY_PUBLISH_LOCK_FILE   Optional lock file path (default: <READWISE_TOKEN_FILE>.lock)
 *   LIBRARY_MIN_FINISHED        Minimum plausible finished count (default: 10)
 *   LIBRARY_MAX_FINISHED_DROP   Maximum allowed drop vs existing snapshot (default: 5)
 *   LIBRARY_PUBLISH_API_ORIGIN  Optional API origin override for tests (default: https://readwise.io)
 */

import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { chmod, mkdir, mkdtemp, open, readFile, rename, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import process from "node:process";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

const DEFAULT_API_ORIGIN = "https://readwise.io";
const DEFAULT_REMOTE = "https://github.com/notritikpatni/BotFolio.git";
const DEFAULT_BRANCH = "library-data";
const DEFAULT_MIN_FINISHED = 10;
const DEFAULT_MAX_FINISHED_DROP = 5;
const MAX_BOOKS = 2000;
const MAX_PAGES = 100;
const LOCK_STALE_MS = 30 * 60 * 1000;
const REFRESH_MARGIN_MS = 5 * 60 * 1000;
const CONTROL_CHAR_RE = /[\x00-\x1f\x7f]/;

const ALLOWED_COVER_HOSTS = new Set([
  "bookwise.com",
  "www.bookwise.com",
  "readwise.io",
  "dfzgmkfntut7m.cloudfront.net",
  "d34adp677peecb.cloudfront.net",
  "i.gr-assets.com",
  "m.media-amazon.com",
  "images-na.ssl-images-amazon.com",
  "covers.openlibrary.org",
]);

function isAllowedCoverUrl(value) {
  if (typeof value !== "string" || value.length === 0 || value.length > 1024) {
    return false;
  }
  if (CONTROL_CHAR_RE.test(value) || value.endsWith("/none-none")) {
    return false;
  }
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== "https:") return false;
    if (parsed.username || parsed.password || parsed.port) return false;
    return ALLOWED_COVER_HOSTS.has(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}

function parseObtainedAt(raw) {
  if (typeof raw === "number" && Number.isFinite(raw) && raw > 0) {
    if (raw < 1e12) return { ms: raw * 1000, format: "epoch_sec" };
    return { ms: raw, format: "epoch_ms" };
  }
  if (typeof raw === "string" && raw.trim()) {
    const ms = Date.parse(raw);
    if (Number.isFinite(ms)) return { ms, format: "iso" };
  }
  return { ms: 0, format: "iso" };
}

function formatObtainedAt(nowMs, format) {
  if (format === "epoch_sec") return Math.floor(nowMs / 1000);
  if (format === "epoch_ms") return nowMs;
  return new Date(nowMs).toISOString();
}

function isProcessAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    if (err && err.code === "EPERM") return true;
    return false;
  }
}

async function acquireLock(lockPath) {
  const dir = path.dirname(lockPath);
  await mkdir(dir, { recursive: true });

  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const fh = await open(lockPath, "wx", 0o600);
      try {
        await fh.writeFile(
          `${JSON.stringify({ pid: process.pid, startedAt: new Date().toISOString() })}\n`,
          "utf8",
        );
        await fh.sync();
      } finally {
        await fh.close();
      }
      await chmod(lockPath, 0o600);
      return async () => {
        await rm(lockPath, { force: true });
      };
    } catch (err) {
      if (!err || err.code !== "EEXIST") throw err;
      let stale = false;
      try {
        const raw = await readFile(lockPath, "utf8");
        const parsed = JSON.parse(raw);
        const startedMs = Date.parse(parsed.startedAt || "");
        const ageMs = Number.isFinite(startedMs) ? Date.now() - startedMs : Infinity;
        if (!isProcessAlive(parsed.pid) && ageMs >= 0) {
          stale = true;
        } else if (ageMs > LOCK_STALE_MS && !isProcessAlive(parsed.pid)) {
          stale = true;
        }
      } catch {
        // Unreadable lock file: do not assume stale unless second attempt fails
      }
      if (stale && attempt === 0) {
        await rm(lockPath, { force: true });
        continue;
      }
      throw new Error(`Another library-publish run holds lock ${lockPath}`);
    }
  }
  throw new Error(`Unable to acquire lock ${lockPath}`);
}

async function writeTokenFileAtomic(tokenFile, tokenObj) {
  const dir = path.dirname(tokenFile);
  const tmpPath = path.join(
    dir,
    `.${path.basename(tokenFile)}.tmp.${process.pid}.${randomBytes(6).toString("hex")}`,
  );
  const serialized = `${JSON.stringify(tokenObj, null, 2)}\n`;
  let fh = null;
  try {
    fh = await open(tmpPath, "wx", 0o600);
    await fh.writeFile(serialized, "utf8");
    await fh.sync();
    await fh.close();
    fh = null;
    await chmod(tmpPath, 0o600);
    await rename(tmpPath, tokenFile);
  } catch (err) {
    if (fh) {
      try {
        await fh.close();
      } catch {
        // ignore
      }
    }
    await rm(tmpPath, { force: true }).catch(() => {});
    throw err;
  }
}

async function readTokenFile(tokenFile) {
  let raw;
  try {
    raw = await readFile(tokenFile, "utf8");
  } catch {
    throw new Error(`Unable to read READWISE_TOKEN_FILE (${tokenFile})`);
  }
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error("READWISE_TOKEN_FILE is not valid JSON");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("READWISE_TOKEN_FILE must contain a JSON object");
  }
  if (typeof parsed.client_id !== "string" || !parsed.client_id.trim()) {
    throw new Error("Token file missing client_id");
  }
  if (typeof parsed.refresh_token !== "string" || !parsed.refresh_token.trim()) {
    throw new Error("Token file missing refresh_token");
  }
  if (parsed.access_token !== undefined && typeof parsed.access_token !== "string") {
    throw new Error("Token file access_token must be a string");
  }
  const scope = typeof parsed.scope === "string" && parsed.scope.trim() ? parsed.scope.trim() : "read";
  const expiresIn =
    typeof parsed.expires_in === "number" && Number.isFinite(parsed.expires_in) && parsed.expires_in > 0
      ? parsed.expires_in
      : 0;
  const obtained = parseObtainedAt(parsed.obtained_at);

  return {
    access_token: parsed.access_token || "",
    refresh_token: parsed.refresh_token,
    client_id: parsed.client_id,
    ...(typeof parsed.client_secret === "string" && parsed.client_secret
      ? { client_secret: parsed.client_secret }
      : {}),
    expires_in: expiresIn,
    obtained_at: parsed.obtained_at,
    obtainedMs: obtained.ms,
    obtainedFormat: obtained.format,
    scope,
  };
}

function needsProactiveRefresh(token, nowMs = Date.now()) {
  if (!token.access_token) return true;
  if (!token.expires_in || !token.obtainedMs) return true;
  const margin = Math.min(REFRESH_MARGIN_MS, Math.floor((token.expires_in * 1000) / 2));
  return nowMs >= token.obtainedMs + token.expires_in * 1000 - margin;
}

async function refreshOAuthToken(tokenFile, token, apiOrigin) {
  const tokenUrl = `${apiOrigin}/o/token/`;
  const form = new URLSearchParams({
    grant_type: "refresh_token",
    refresh_token: token.refresh_token,
    client_id: token.client_id,
    scope: token.scope || "read",
  });
  if (token.client_secret) {
    form.set("client_secret", token.client_secret);
  }

  let res;
  try {
    res = await fetch(tokenUrl, {
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        accept: "application/json",
      },
      body: form.toString(),
      redirect: "error",
      signal: AbortSignal.timeout(20_000),
    });
  } catch {
    throw new Error("OAuth token endpoint request failed");
  }

  if (!res.ok) {
    // Drain/cancel body without ever reading or logging its contents.
    await res.body?.cancel().catch(() => {});
    throw new Error(`OAuth token refresh failed with HTTP ${res.status}`);
  }

  let body;
  try {
    body = await res.json();
  } catch {
    throw new Error("OAuth token endpoint returned non-JSON response");
  }

  if (!body || typeof body !== "object" || typeof body.access_token !== "string" || !body.access_token.trim()) {
    throw new Error("OAuth token endpoint response missing access_token");
  }

  const nowMs = Date.now();
  const nextExpiresIn =
    typeof body.expires_in === "number" && Number.isFinite(body.expires_in) && body.expires_in > 0
      ? body.expires_in
      : token.expires_in || 3600;
  const nextScope =
    typeof body.scope === "string" && body.scope.trim() ? body.scope.trim() : token.scope || "read";
  const nextRefreshToken =
    typeof body.refresh_token === "string" && body.refresh_token.trim()
      ? body.refresh_token
      : token.refresh_token;

  const persisted = {
    access_token: body.access_token,
    refresh_token: nextRefreshToken,
    client_id: token.client_id,
    ...(token.client_secret ? { client_secret: token.client_secret } : {}),
    expires_in: nextExpiresIn,
    obtained_at: formatObtainedAt(nowMs, token.obtainedFormat),
    scope: nextScope,
  };

  await writeTokenFileAtomic(tokenFile, persisted);

  return {
    ...persisted,
    obtainedMs: nowMs,
    obtainedFormat: token.obtainedFormat,
  };
}

function validateBooksPageUrl(rawUrl, allowedOrigin, isDefaultOrigin) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error("Invalid pagination URL from Readwise Books API");
  }
  if (parsed.origin !== allowedOrigin) {
    throw new Error(`Refusing pagination URL outside allowed origin (${parsed.origin})`);
  }
  if (isDefaultOrigin && (parsed.protocol !== "https:" || parsed.hostname !== "readwise.io")) {
    throw new Error("Refusing pagination URL outside https://readwise.io");
  }
  if (parsed.username || parsed.password) {
    throw new Error("Refusing pagination URL containing credentials");
  }
  if (!/^\/books\/api\/v1\/books\/?$/.test(parsed.pathname)) {
    throw new Error(`Unexpected pagination path: ${parsed.pathname}`);
  }
  return parsed.href;
}

async function fetchAllBooks({ tokenFile, token, apiOrigin, isDefaultOrigin }) {
  let activeToken = token;
  let refreshedOn401 = false;

  if (needsProactiveRefresh(activeToken)) {
    activeToken = await refreshOAuthToken(tokenFile, activeToken, apiOrigin);
  }

  const allBooks = [];
  const seenUrls = new Set();
  let nextUrl = `${apiOrigin}/books/api/v1/books?limit=200`;
  let pageCount = 0;

  while (nextUrl !== null) {
    pageCount += 1;
    if (pageCount > MAX_PAGES) {
      throw new Error(`Exceeded maximum pagination limit (${MAX_PAGES} pages)`);
    }
    const validatedUrl = validateBooksPageUrl(nextUrl, apiOrigin, isDefaultOrigin);
    if (seenUrls.has(validatedUrl)) {
      throw new Error("Pagination loop detected in Readwise Books API response");
    }
    seenUrls.add(validatedUrl);

    let res = await fetch(validatedUrl, {
      method: "GET",
      headers: {
        authorization: `Bearer ${activeToken.access_token}`,
        accept: "application/json",
      },
      redirect: "error",
      signal: AbortSignal.timeout(30_000),
    });

    if (res.status === 401 && !refreshedOn401) {
      await res.body?.cancel().catch(() => {});
      refreshedOn401 = true;
      activeToken = await refreshOAuthToken(tokenFile, activeToken, apiOrigin);
      res = await fetch(validatedUrl, {
        method: "GET",
        headers: {
          authorization: `Bearer ${activeToken.access_token}`,
          accept: "application/json",
        },
        redirect: "error",
        signal: AbortSignal.timeout(30_000),
      });
    }

    if (!res.ok) {
      await res.body?.cancel().catch(() => {});
      throw new Error(`Readwise Books API request failed with HTTP ${res.status}`);
    }

    let payload;
    try {
      payload = await res.json();
    } catch {
      throw new Error("Readwise Books API returned invalid JSON");
    }

    if (!payload || typeof payload !== "object" || !Array.isArray(payload.results)) {
      throw new Error("Readwise Books API response missing results array");
    }
    allBooks.push(...payload.results);
    if (allBooks.length > MAX_BOOKS * 5) {
      throw new Error("Readwise Books API returned implausibly many records");
    }

    if (payload.next === null || payload.next === undefined) {
      nextUrl = null;
    } else if (typeof payload.next === "string" && payload.next.length > 0) {
      nextUrl = payload.next;
    } else {
      throw new Error("Readwise Books API returned invalid next cursor");
    }
  }

  return allBooks;
}

function cleanString(value, maxLen) {
  if (typeof value !== "string") return null;
  const cleaned = value.replace(/\s+/g, " ").trim();
  if (!cleaned || CONTROL_CHAR_RE.test(cleaned)) return null;
  return cleaned.length > maxLen ? cleaned.slice(0, maxLen).trim() : cleaned;
}

function cleanIsoDate(value) {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 64 || CONTROL_CHAR_RE.test(trimmed)) return null;
  const ms = Date.parse(trimmed);
  if (!Number.isFinite(ms)) return null;
  return trimmed;
}

function projectBook(raw) {
  const product = raw.product && typeof raw.product === "object" ? raw.product : null;
  const title = cleanString(raw.title, 300) ?? cleanString(product?.title, 300);
  if (!title) return null;

  const status = raw.status === "currently_reading" ? "currently_reading" : "finished";
  const author = cleanString(raw.author, 300) ?? cleanString(product?.author, 300);
  const rawCover = product?.cover_url ?? null;
  const cover_url = isAllowedCoverUrl(rawCover) ? rawCover : null;
  const started_reading_at = cleanIsoDate(raw.started_reading_at);
  const finished_reading_at = status === "finished" ? cleanIsoDate(raw.finished_reading_at) : null;

  if (status === "finished" && !finished_reading_at) {
    return null;
  }

  const progress =
    typeof raw.progress === "number" && Number.isFinite(raw.progress) && raw.progress >= 0 && raw.progress <= 1
      ? raw.progress
      : null;

  const manualPages =
    typeof raw.manual_total_pages === "number" &&
    Number.isInteger(raw.manual_total_pages) &&
    raw.manual_total_pages >= 1 &&
    raw.manual_total_pages <= 50000
      ? raw.manual_total_pages
      : null;
  const productPages =
    typeof product?.page_count === "number" &&
    Number.isInteger(product.page_count) &&
    product.page_count >= 1 &&
    product.page_count <= 50000
      ? product.page_count
      : null;
  const pages = manualPages ?? productPages;

  const rating =
    typeof raw.rating === "number" && Number.isFinite(raw.rating) && raw.rating >= 0 && raw.rating <= 5
      ? raw.rating
      : null;

  const format = cleanString(product?.format, 64);
  const rawIsbn = cleanString(product?.isbn, 32);
  const isbn = rawIsbn && /^[0-9Xx-]{10,20}$/.test(rawIsbn) ? rawIsbn : null;

  return {
    status,
    title,
    author,
    cover_url,
    started_reading_at,
    finished_reading_at,
    progress,
    pages,
    rating,
    format,
    isbn,
  };
}

export function buildPublicSnapshot(rawBooks, { exportedDate, minFinished = DEFAULT_MIN_FINISHED } = {}) {
  const publicBooks = rawBooks.filter(
    (b) => b && typeof b === "object" && b.is_private === false,
  );

  const currentlyReadingCandidates = publicBooks
    .filter((b) => b.status === "currently_reading")
    .map(projectBook)
    .filter(Boolean)
    .sort((a, b) => {
      const timeDiff =
        (b.started_reading_at ? Date.parse(b.started_reading_at) : 0) -
        (a.started_reading_at ? Date.parse(a.started_reading_at) : 0);
      if (timeDiff !== 0) return timeDiff;
      return a.title.localeCompare(b.title, "en");
    });

  const latestCurrent = currentlyReadingCandidates.length > 0 ? currentlyReadingCandidates[0] : null;

  const finishedBooks = publicBooks
    .filter((b) => b.status === "finished")
    .map(projectBook)
    .filter(Boolean)
    .sort((a, b) => {
      const timeDiff = Date.parse(b.finished_reading_at) - Date.parse(a.finished_reading_at);
      if (timeDiff !== 0) return timeDiff;
      const titleDiff = a.title.localeCompare(b.title, "en");
      if (titleDiff !== 0) return titleDiff;
      return (a.isbn || "").localeCompare(b.isbn || "", "en");
    });

  if (finishedBooks.length < minFinished) {
    throw new Error(
      `Refusing to publish implausible snapshot: ${finishedBooks.length} finished books (minimum ${minFinished})`,
    );
  }
  if (finishedBooks.length > MAX_BOOKS) {
    throw new Error(`Refusing to publish implausible snapshot: ${finishedBooks.length} finished books`);
  }

  const books = latestCurrent ? [latestCurrent, ...finishedBooks] : finishedBooks;
  const exported = exportedDate || new Date().toISOString().slice(0, 10);

  return {
    exported,
    books,
  };
}

function assertSafeTargetRemote(remote) {
  if (typeof remote !== "string" || !remote.trim()) {
    throw new Error("Target git remote is required");
  }
  if (/(?:^|[/:])RitikPatni\/BotFolio(?:\.git)?\/?$/i.test(remote.trim())) {
    throw new Error("Refusing to push library-data to RitikPatni/BotFolio");
  }
}

async function runGit(args, cwd) {
  const { stdout } = await execFileAsync("git", args, {
    cwd,
    env: {
      ...process.env,
      GIT_TERMINAL_PROMPT: "0",
    },
  });
  return stdout;
}

async function publishSnapshotToGit(snapshot, { remote, branch, workDir, maxFinishedDrop }) {
  assertSafeTargetRemote(remote);

  let tempDir = null;
  const repoDir = workDir
    ? (await mkdir(workDir, { recursive: true }), workDir)
    : (tempDir = await mkdtemp(path.join(os.tmpdir(), "library-publish-")));

  try {
    // Clean any existing files in repoDir if reusing a custom directory
    if (!tempDir) {
      await rm(path.join(repoDir, ".git"), { recursive: true, force: true });
      await rm(path.join(repoDir, "library-snapshot.json"), { force: true });
    }

    await runGit(["init", "-q"], repoDir);
    await runGit(["config", "user.name", process.env.GIT_AUTHOR_NAME || "library-publish"], repoDir);
    await runGit(
      ["config", "user.email", process.env.GIT_AUTHOR_EMAIL || "library-publish@users.noreply.github.com"],
      repoDir,
    );

    const lsOut = (await runGit(["ls-remote", "--heads", remote, branch], repoDir)).trim();
    if (lsOut) {
      await runGit(
        ["fetch", "--depth", "1", remote, `refs/heads/${branch}:refs/remotes/origin/${branch}`],
        repoDir,
      );
      let existingRaw = null;
      try {
        existingRaw = await runGit(["show", `refs/remotes/origin/${branch}:library-snapshot.json`], repoDir);
      } catch {
        existingRaw = null;
      }

      if (existingRaw !== null) {
        let existing = null;
        try {
          existing = JSON.parse(existingRaw);
        } catch {
          existing = null;
        }

        if (existing && Array.isArray(existing.books)) {
          const existingFinished = existing.books.filter((b) => b && b.status === "finished").length;
          const nextFinished = snapshot.books.filter((b) => b.status === "finished").length;
          if (existingFinished - nextFinished > maxFinishedDrop) {
            throw new Error(
              `Refusing to publish: finished count dropped from ${existingFinished} to ${nextFinished} (max drop ${maxFinishedDrop})`,
            );
          }
          if (JSON.stringify(existing.books) === JSON.stringify(snapshot.books)) {
            return { changed: false, finishedCount: nextFinished };
          }
        }
      }
    }

    await runGit(["checkout", "--orphan", branch], repoDir);
    const snapshotPath = path.join(repoDir, "library-snapshot.json");
    await writeFile(snapshotPath, `${JSON.stringify(snapshot, null, 2)}\n`, "utf8");
    await runGit(["add", "library-snapshot.json"], repoDir);
    await runGit(["commit", "-q", "-m", "Update library snapshot"], repoDir);

    const commitCount = (await runGit(["rev-list", "--count", "HEAD"], repoDir)).trim();
    if (commitCount !== "1") {
      throw new Error(`Expected single orphan commit, found ${commitCount}`);
    }

    await runGit(["push", "--force", remote, `HEAD:refs/heads/${branch}`], repoDir);
    const finishedCount = snapshot.books.filter((b) => b.status === "finished").length;
    return { changed: true, finishedCount };
  } finally {
    if (tempDir) {
      await rm(tempDir, { recursive: true, force: true }).catch(() => {});
    }
  }
}

export async function main() {
  const tokenFile = process.env.READWISE_TOKEN_FILE?.trim();
  if (!tokenFile) {
    throw new Error("READWISE_TOKEN_FILE environment variable is required");
  }

  const remote = process.env.LIBRARY_PUBLISH_REMOTE?.trim() || DEFAULT_REMOTE;
  const branch = process.env.LIBRARY_PUBLISH_BRANCH?.trim() || DEFAULT_BRANCH;
  const workDir = process.env.LIBRARY_PUBLISH_DIR?.trim() || "";
  const lockPath = process.env.LIBRARY_PUBLISH_LOCK_FILE?.trim() || `${tokenFile}.lock`;
  const apiOriginRaw = process.env.LIBRARY_PUBLISH_API_ORIGIN?.trim() || DEFAULT_API_ORIGIN;
  const apiOrigin = new URL(apiOriginRaw).origin;
  const isDefaultOrigin = !process.env.LIBRARY_PUBLISH_API_ORIGIN?.trim();

  const minFinished = Number.parseInt(process.env.LIBRARY_MIN_FINISHED || String(DEFAULT_MIN_FINISHED), 10);
  const maxFinishedDrop = Number.parseInt(
    process.env.LIBRARY_MAX_FINISHED_DROP || String(DEFAULT_MAX_FINISHED_DROP),
    10,
  );
  const exportedDate = process.env.LIBRARY_EXPORTED_DATE?.trim() || new Date().toISOString().slice(0, 10);

  if (!Number.isInteger(minFinished) || minFinished < 1) {
    throw new Error("LIBRARY_MIN_FINISHED must be a positive integer");
  }
  if (!Number.isInteger(maxFinishedDrop) || maxFinishedDrop < 0) {
    throw new Error("LIBRARY_MAX_FINISHED_DROP must be a non-negative integer");
  }

  assertSafeTargetRemote(remote);

  const releaseLock = await acquireLock(lockPath);
  try {
    const token = await readTokenFile(tokenFile);
    const rawBooks = await fetchAllBooks({
      tokenFile,
      token,
      apiOrigin,
      isDefaultOrigin,
    });
    const snapshot = buildPublicSnapshot(rawBooks, {
      exportedDate,
      minFinished,
    });
    const result = await publishSnapshotToGit(snapshot, {
      remote,
      branch,
      workDir,
      maxFinishedDrop,
    });
    console.log(
      JSON.stringify({
        ok: true,
        changed: result.changed,
        branch,
        finishedCount: result.finishedCount,
        hasCurrentBook: snapshot.books.some((b) => b.status === "currently_reading"),
      }),
    );
  } finally {
    await releaseLock();
  }
}

const isEntrypoint =
  process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isEntrypoint) {
  main().catch((err) => {
    // Print only the high-level error message (never token values or response bodies).
    console.error(err instanceof Error ? err.message : "library-publish failed");
    process.exit(1);
  });
}
