#!/usr/bin/env node
/**
 * Fetch public finished + latest currently_reading books from Readwise Books
 * and publish library-snapshot.json as a single orphan commit on library-data.
 * Node 22 plain stdlib (zero deps). Run in cron under flock -n:
 *   flock -n /run/lock/library-publish.lock node scripts/library-publish.mjs
 */

import { execFile } from "node:child_process";
import { chmod, mkdtemp, open, readFile, rename, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import process from "node:process";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const DEFAULT_API = "https://readwise.io";
const DEFAULT_REMOTE = "https://github.com/notritikpatni/BotFolio.git";
const DEFAULT_BRANCH = "library-data";
const DEFAULT_GIT_TIMEOUT_MS = 30_000;
const CTRL_RE = /[\x00-\x1f\x7f]/;
const ISBN_RE = /^[0-9Xx-]{10,20}$/;
const COVER_HOSTS = new Set([
  "bookwise.com", "www.bookwise.com", "readwise.io", "dfzgmkfntut7m.cloudfront.net",
  "d34adp677peecb.cloudfront.net", "i.gr-assets.com", "m.media-amazon.com",
  "images-na.ssl-images-amazon.com", "covers.openlibrary.org",
]);

const isAllowedCoverUrl = (v) => {
  if (typeof v !== "string" || !v || v.length > 1024 || CTRL_RE.test(v) || v.endsWith("/none-none")) return false;
  try {
    const u = new URL(v);
    return u.protocol === "https:" && !u.username && !u.password && !u.port && COVER_HOSTS.has(u.hostname.toLowerCase());
  } catch { return false; }
};
const normTitle = (v) => String(v || "").toLowerCase().replace(/\s+/g, " ").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const cleanStr = (v, max) => {
  if (typeof v !== "string") return null;
  const s = v.replace(/\s+/g, " ").trim();
  return !s || CTRL_RE.test(s) ? null : s.length > max ? s.slice(0, max).trim() : s;
};
const cleanIso = (v) => { const s = cleanStr(v, 64); return s && Number.isFinite(Date.parse(s)) ? s : null; };
const inRange = (v, lo, hi, int = false) =>
  typeof v === "number" && Number.isFinite(v) && (!int || Number.isInteger(v)) && v >= lo && v <= hi ? v : null;
const parseObtainedAt = (raw) =>
  typeof raw === "number" && Number.isFinite(raw) && raw > 0
    ? raw < 1e12 ? { ms: raw * 1000, fmt: "epoch_sec" } : { ms: raw, fmt: "epoch_ms" }
    : typeof raw === "string" && Number.isFinite(Date.parse(raw)) ? { ms: Date.parse(raw), fmt: "iso" } : { ms: 0, fmt: "iso" };
const formatObtainedAt = (ms, fmt) => (fmt === "epoch_sec" ? Math.floor(ms / 1000) : fmt === "epoch_ms" ? ms : new Date(ms).toISOString());

export const pendingTokenPath = (f) => path.join(path.dirname(f), `.${path.basename(f)}.pending`);

function parseToken(raw, label) {
  let p;
  try { p = JSON.parse(raw); } catch { throw new Error(`${label} is not valid JSON`); }
  if (!p || typeof p !== "object" || Array.isArray(p)) throw new Error(`${label} must be an object`);
  if (typeof p.client_id !== "string" || !p.client_id.trim()) throw new Error(`${label} missing client_id`);
  if (typeof p.refresh_token !== "string" || !p.refresh_token.trim()) throw new Error(`${label} missing refresh_token`);
  if (p.access_token !== undefined && typeof p.access_token !== "string") throw new Error(`${label} invalid access_token`);
  const { ms, fmt } = parseObtainedAt(p.obtained_at);
  return {
    access_token: p.access_token || "", refresh_token: p.refresh_token, client_id: p.client_id,
    ...(typeof p.client_secret === "string" && p.client_secret ? { client_secret: p.client_secret } : {}),
    expires_in: typeof p.expires_in === "number" && Number.isFinite(p.expires_in) && p.expires_in > 0 ? p.expires_in : 0,
    obtained_at: p.obtained_at, obtainedMs: ms, obtainedFormat: fmt,
    scope: typeof p.scope === "string" && p.scope.trim() ? p.scope.trim() : "read",
  };
}

async function writeAndSync(filePath, content) {
  const fh = await open(filePath, "w", 0o600);
  try { if (content) await fh.writeFile(content, "utf8"); await fh.sync(); } finally { await fh.close(); }
  await chmod(filePath, 0o600);
}

export async function readTokenFile(tokenFile, { renameFn = rename } = {}) {
  const pending = pendingTokenPath(tokenFile);
  const pendingRaw = await readFile(pending, "utf8").catch(() => null);
  const mainRaw = await readFile(tokenFile, "utf8").catch(() => null);
  let mainToken = null;
  let mainErr = null;
  if (mainRaw !== null) {
    try { mainToken = parseToken(mainRaw, "READWISE_TOKEN_FILE"); }
    catch (err) { mainErr = err; }
  }
  if (pendingRaw !== null) {
    let recovered = null;
    try {
      const parsed = parseToken(pendingRaw, "Pending token");
      if (parsed.access_token.trim()) recovered = parsed;
    } catch { /* empty preflight file */ }
    if (recovered && (!mainToken || recovered.obtainedMs > mainToken.obtainedMs)) {
      try { await renameFn(pending, tokenFile); }
      catch { throw new Error("Unable to recover pending token file"); }
      return recovered;
    }
    await rm(pending, { force: true }).catch(() => {});
  }
  if (mainToken) return mainToken;
  if (mainErr) throw mainErr;
  throw new Error("Unable to read READWISE_TOKEN_FILE");
}

export async function refreshOAuthToken(tokenFile, token, apiOrigin, { renameFn = rename } = {}) {
  const pending = pendingTokenPath(tokenFile);
  try { await writeAndSync(pending, ""); } catch { throw new Error("Unable to create pending token file before OAuth refresh"); }

  const form = new URLSearchParams({ grant_type: "refresh_token", refresh_token: token.refresh_token, client_id: token.client_id, scope: token.scope || "read" });
  if (token.client_secret) form.set("client_secret", token.client_secret);

  let res;
  try {
    res = await fetch(`${apiOrigin}/o/token/`, {
      method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
      body: form.toString(), redirect: "error", signal: AbortSignal.timeout(20_000),
    });
  } catch { await rm(pending, { force: true }).catch(() => {}); throw new Error("OAuth token endpoint request failed"); }
  if (!res.ok) {
    await res.body?.cancel().catch(() => {}); await rm(pending, { force: true }).catch(() => {});
    throw new Error(`OAuth token refresh failed with HTTP ${res.status}`);
  }
  let body;
  try { body = await res.json(); } catch { await rm(pending, { force: true }).catch(() => {}); throw new Error("OAuth token endpoint returned non-JSON"); }
  if (!body || typeof body !== "object" || typeof body.access_token !== "string" || !body.access_token.trim()) {
    await rm(pending, { force: true }).catch(() => {}); throw new Error("OAuth response missing access_token");
  }

  const nowMs = Date.now();
  const persisted = {
    access_token: body.access_token,
    refresh_token: typeof body.refresh_token === "string" && body.refresh_token.trim() ? body.refresh_token : token.refresh_token,
    client_id: token.client_id,
    ...(token.client_secret ? { client_secret: token.client_secret } : {}),
    expires_in: typeof body.expires_in === "number" && Number.isFinite(body.expires_in) && body.expires_in > 0 ? body.expires_in : token.expires_in || 3600,
    obtained_at: formatObtainedAt(nowMs, token.obtainedFormat),
    scope: typeof body.scope === "string" && body.scope.trim() ? body.scope.trim() : token.scope || "read",
  };
  await writeAndSync(pending, `${JSON.stringify(persisted, null, 2)}\n`);
  try { await renameFn(pending, tokenFile); }
  catch { throw new Error("Unable to rename pending token file (preserved for startup recovery)"); }
  return { ...persisted, obtainedMs: nowMs, obtainedFormat: token.obtainedFormat };
}

function validatePageUrl(rawUrl, origin, isDefault) {
  let u;
  try { u = new URL(rawUrl); } catch { throw new Error("Invalid pagination URL"); }
  if (u.origin !== origin || (isDefault && (u.protocol !== "https:" || u.hostname !== "readwise.io")) || u.username || u.password) {
    throw new Error("Refusing pagination URL outside allowed origin");
  }
  if (!/^\/books\/api\/v1\/books\/?$/.test(u.pathname)) throw new Error("Unexpected pagination path");
  return u.href;
}

async function fetchBooksPage(url, accessToken) {
  try {
    return await fetch(url, { headers: { authorization: `Bearer ${accessToken}`, accept: "application/json" }, redirect: "error", signal: AbortSignal.timeout(30_000) });
  } catch { throw new Error("Readwise Books API request failed"); }
}

async function fetchAllBooks({ tokenFile, token, apiOrigin, isDefault }) {
  const needsRefresh = !token.access_token || !token.expires_in || !token.obtainedMs ||
    Date.now() >= token.obtainedMs + token.expires_in * 1000 - Math.min(300_000, Math.floor((token.expires_in * 1000) / 2));
  let active = needsRefresh ? await refreshOAuthToken(tokenFile, token, apiOrigin) : token;
  let retried = false;
  const all = [];
  const seen = new Set();
  let next = `${apiOrigin}/books/api/v1/books?limit=200`;

  for (let page = 1; next !== null; page += 1) {
    if (page > 100) throw new Error("Exceeded pagination limit");
    const url = validatePageUrl(next, apiOrigin, isDefault);
    if (seen.has(url)) throw new Error("Pagination loop detected");
    seen.add(url);
    let res = await fetchBooksPage(url, active.access_token);
    if (res.status === 401 && !retried) {
      await res.body?.cancel().catch(() => {}); retried = true;
      active = await refreshOAuthToken(tokenFile, active, apiOrigin);
      res = await fetchBooksPage(url, active.access_token);
    }
    if (!res.ok) { await res.body?.cancel().catch(() => {}); throw new Error(`Readwise Books API request failed with HTTP ${res.status}`); }
    let payload;
    try { payload = await res.json(); } catch { throw new Error("Readwise Books API returned invalid JSON"); }
    if (!payload || typeof payload !== "object" || !Array.isArray(payload.results)) throw new Error("API response missing results");
    all.push(...payload.results);
    if (all.length > 10_000) throw new Error("API returned too many records");
    if (payload.next == null) next = null;
    else if (typeof payload.next === "string" && payload.next) next = payload.next;
    else throw new Error("Invalid next cursor");
  }
  return all;
}

function projectBook(raw) {
  if (!raw || typeof raw !== "object") return null;
  const prod = raw.product && typeof raw.product === "object" ? raw.product : null;
  const title = cleanStr(raw.title, 300) ?? cleanStr(prod?.title, 300);
  if (!title) return null;
  const status = raw.status === "currently_reading" ? "currently_reading" : "finished";
  const finished_reading_at = status === "finished" ? cleanIso(raw.finished_reading_at) : null;
  if (status === "finished" && !finished_reading_at) return null;
  const rawIsbn = cleanStr(prod?.isbn, 32);
  return {
    status, title, author: cleanStr(raw.author, 300) ?? cleanStr(prod?.author, 300),
    cover_url: isAllowedCoverUrl(prod?.cover_url) ? prod.cover_url : null,
    started_reading_at: cleanIso(raw.started_reading_at), finished_reading_at,
    progress: inRange(raw.progress, 0, 1),
    pages: inRange(raw.manual_total_pages, 1, 50000, true) ?? inRange(prod?.page_count, 1, 50000, true),
    rating: inRange(raw.rating, 0, 5), format: cleanStr(prod?.format, 64),
    isbn: rawIsbn && ISBN_RE.test(rawIsbn) ? rawIsbn : null,
  };
}

export function buildPublicSnapshot(rawBooks, { exportedDate, minFinished = 10 } = {}) {
  const apiFinished = rawBooks.filter((b) => b && typeof b === "object" && b.status === "finished" && projectBook(b)).length;
  if (apiFinished < minFinished) throw new Error(`Refusing snapshot: ${apiFinished} finished books in API (min ${minFinished})`);
  const pub = rawBooks.filter((b) => b && typeof b === "object" && b.is_private === false);
  const current = pub.filter((b) => b.status === "currently_reading").map(projectBook).filter(Boolean)
    .sort((a, b) => (b.started_reading_at ? Date.parse(b.started_reading_at) : 0) - (a.started_reading_at ? Date.parse(a.started_reading_at) : 0) || a.title.localeCompare(b.title, "en"))[0] ?? null;
  const finished = pub.filter((b) => b.status === "finished").map(projectBook).filter(Boolean)
    .sort((a, b) => Date.parse(b.finished_reading_at) - Date.parse(a.finished_reading_at) || a.title.localeCompare(b.title, "en") || (a.isbn || "").localeCompare(b.isbn || "", "en"));
  if (finished.length > 2000) throw new Error(`Refusing snapshot: ${finished.length} finished books`);
  return { exported: exportedDate || new Date().toISOString().slice(0, 10), books: current ? [current, ...finished] : finished };
}

export function assertSafeTargetRemote(remote) {
  const s = typeof remote === "string" ? remote.trim() : "";
  if (!s || CTRL_RE.test(s) || s.startsWith("-")) throw new Error("Invalid target git remote");
  if (/(?:^|[/:])RitikPatni\/BotFolio(?:\.git)?\/?$/i.test(s)) throw new Error("Refusing to push to RitikPatni/BotFolio");
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) {
    let u;
    try { u = new URL(s); } catch { throw new Error("Invalid target git remote URL"); }
    if (u.username || u.password) throw new Error("Refusing target git remote containing credentials");
    if (/^\/RitikPatni\/BotFolio(?:\.git)?\/?$/i.test(u.pathname)) throw new Error("Refusing to push to RitikPatni/BotFolio");
  } else if (/^[^/]*:[^/@]*@/.test(s)) throw new Error("Refusing target git remote containing credentials");
}

async function runGit(args, cwd, timeoutMs = DEFAULT_GIT_TIMEOUT_MS) {
  try {
    return (await execFileAsync("git", args, { cwd, timeout: timeoutMs, killSignal: "SIGTERM", env: { ...process.env, GIT_TERMINAL_PROMPT: "0" } })).stdout;
  } catch (err) {
    const sub = args[0] || "git";
    if (err && (err.killed || err.signal === "SIGTERM" || err.code === "ETIMEDOUT")) throw new Error(`git ${sub} timed out after ${timeoutMs}ms`);
    throw new Error(`git ${sub} failed${err && typeof err.code === "number" ? ` (exit ${err.code})` : ""}`);
  }
}

function countMissingFromApi(existingBooks, rawBooks) {
  const pool = rawBooks.filter((r) => r && typeof r === "object").map((r) => {
    const isbn = cleanStr(r.product?.isbn, 32);
    return { isbn: isbn && ISBN_RE.test(isbn) ? isbn : null, t1: normTitle(r.title), t2: normTitle(r.product?.title), used: false };
  });
  let missing = 0;
  for (const b of existingBooks) {
    if (!b || b.status !== "finished") continue;
    const bt = normTitle(b.title);
    let idx = pool.findIndex((p) => !p.used && bt && (p.t1 === bt || p.t2 === bt));
    if (idx === -1 && b.isbn) idx = pool.findIndex((p) => !p.used && p.isbn === b.isbn);
    if (idx !== -1) pool[idx].used = true; else missing += 1;
  }
  return missing;
}

async function publishSnapshotToGit(snapshot, rawBooks, { remote, branch, maxMissing, gitTimeoutMs }) {
  assertSafeTargetRemote(remote);
  if (!/^[A-Za-z0-9._/-]+$/.test(branch) || branch.startsWith("-") || branch.includes("..")) throw new Error("Invalid git branch");
  const repoDir = await mkdtemp(path.join(os.tmpdir(), "library-publish-"));
  try {
    await runGit(["init", "-q"], repoDir, gitTimeoutMs);
    await runGit(["config", "user.name", process.env.GIT_AUTHOR_NAME || "library-publish"], repoDir, gitTimeoutMs);
    await runGit(["config", "user.email", process.env.GIT_AUTHOR_EMAIL || "library-publish@users.noreply.github.com"], repoDir, gitTimeoutMs);
    if ((await runGit(["ls-remote", "--heads", remote, branch], repoDir, gitTimeoutMs)).trim()) {
      await runGit(["fetch", "--depth", "1", remote, `refs/heads/${branch}:refs/remotes/origin/${branch}`], repoDir, gitTimeoutMs);
      let existing = null;
      try { existing = JSON.parse(await runGit(["show", `refs/remotes/origin/${branch}:library-snapshot.json`], repoDir, gitTimeoutMs)); } catch { existing = null; }
      if (existing && Array.isArray(existing.books)) {
        const missing = countMissingFromApi(existing.books, rawBooks);
        if (missing > maxMissing) throw new Error(`Refusing publish: ${missing} published books missing from API (max ${maxMissing})`);
        const nextFinished = snapshot.books.filter((b) => b.status === "finished").length;
        if (JSON.stringify(existing.books) === JSON.stringify(snapshot.books)) {
          const age = typeof existing.exported === "string"
            ? Math.floor((Date.parse(`${snapshot.exported}T00:00:00Z`) - Date.parse(`${existing.exported}T00:00:00Z`)) / 86_400_000) : Infinity;
          if (Number.isFinite(age) && age < 7) return { changed: false, finishedCount: nextFinished };
        }
      }
    }
    await runGit(["checkout", "--orphan", branch], repoDir, gitTimeoutMs);
    await writeFile(path.join(repoDir, "library-snapshot.json"), `${JSON.stringify(snapshot, null, 2)}\n`, "utf8");
    await runGit(["add", "library-snapshot.json"], repoDir, gitTimeoutMs);
    await runGit(["commit", "-q", "-m", "Update library snapshot"], repoDir, gitTimeoutMs);
    if ((await runGit(["rev-list", "--count", "HEAD"], repoDir, gitTimeoutMs)).trim() !== "1") throw new Error("Expected single orphan commit");
    await runGit(["push", "--force", remote, `HEAD:refs/heads/${branch}`], repoDir, gitTimeoutMs);
    return { changed: true, finishedCount: snapshot.books.filter((b) => b.status === "finished").length };
  } finally {
    await rm(repoDir, { recursive: true, force: true }).catch(() => {});
  }
}

export async function main() {
  const tokenFile = process.env.READWISE_TOKEN_FILE?.trim();
  if (!tokenFile) throw new Error("READWISE_TOKEN_FILE is required");
  const remote = process.env.LIBRARY_PUBLISH_REMOTE?.trim() || DEFAULT_REMOTE;
  const branch = process.env.LIBRARY_PUBLISH_BRANCH?.trim() || DEFAULT_BRANCH;
  const apiOrigin = new URL(process.env.LIBRARY_PUBLISH_API_ORIGIN?.trim() || DEFAULT_API).origin;
  const isDefault = !process.env.LIBRARY_PUBLISH_API_ORIGIN?.trim();
  const minFinished = Number.parseInt(process.env.LIBRARY_MIN_FINISHED || "10", 10);
  const maxMissing = Number.parseInt(process.env.LIBRARY_MAX_FINISHED_DROP || "5", 10);
  const gitTimeoutMs = Number.parseInt(process.env.LIBRARY_GIT_TIMEOUT_MS || String(DEFAULT_GIT_TIMEOUT_MS), 10);
  const exportedDate = process.env.LIBRARY_EXPORTED_DATE?.trim() || new Date().toISOString().slice(0, 10);
  if (!Number.isInteger(minFinished) || minFinished < 1) throw new Error("LIBRARY_MIN_FINISHED must be >= 1");
  if (!Number.isInteger(maxMissing) || maxMissing < 0) throw new Error("LIBRARY_MAX_FINISHED_DROP must be >= 0");
  if (!Number.isInteger(gitTimeoutMs) || gitTimeoutMs < 50) throw new Error("LIBRARY_GIT_TIMEOUT_MS must be >= 50");
  assertSafeTargetRemote(remote);
  const token = await readTokenFile(tokenFile);
  const rawBooks = await fetchAllBooks({ tokenFile, token, apiOrigin, isDefault });
  const snapshot = buildPublicSnapshot(rawBooks, { exportedDate, minFinished });
  const result = await publishSnapshotToGit(snapshot, rawBooks, { remote, branch, maxMissing, gitTimeoutMs });
  console.log(JSON.stringify({ ok: true, changed: result.changed, branch, finishedCount: result.finishedCount, hasCurrentBook: snapshot.books.some((b) => b.status === "currently_reading") }));
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((err) => { console.error(err instanceof Error ? err.message : "library-publish failed"); process.exit(1); });
}
