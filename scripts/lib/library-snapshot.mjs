/**
 * Strict validation, streaming cover-fetch, and HTML text helpers for library automation.
 */

export const MAX_SNAPSHOT_BYTES = 1024 * 1024;
export const MAX_BOOKS = 2000;
export const MAX_COVER_BYTES = 10 * 1024 * 1024;
export const MAX_SNAPSHOT_AGE_DAYS = 14;
export const ALLOWED_COVER_HOSTS = new Set([
  "bookwise.com", "www.bookwise.com", "readwise.io", "dfzgmkfntut7m.cloudfront.net",
  "d34adp677peecb.cloudfront.net", "i.gr-assets.com", "m.media-amazon.com",
  "images-na.ssl-images-amazon.com", "covers.openlibrary.org",
]);
export const BOOK_EXACT_KEYS = [
  "author", "cover_url", "finished_reading_at", "format", "isbn",
  "pages", "progress", "rating", "started_reading_at", "status", "title",
];

const CTRL_RE = /[\x00-\x1f\x7f]/;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const ISBN_RE = /^[0-9Xx-]{10,20}$/;
const ENTITIES = {
  apos: "'", rsquo: "'", lsquo: "'", quot: '"', ldquo: '"', rdquo: '"',
  lt: "<", gt: ">", rarr: "→", larr: "←", darr: "↓", copy: "©",
  nbsp: " ", mdash: "—", ndash: "–", middot: "·", amp: "&",
};
const isPlain = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const inRange = (v, lo, hi, int = false) =>
  typeof v === "number" && Number.isFinite(v) && (!int || Number.isInteger(v)) && v >= lo && v <= hi;

export function stripHtmlTags(html, { stripWbr = false } = {}) {
  let s = html.replace(/<script\b[\s\S]*?<\/script>/gi, " ").replace(/<style\b[\s\S]*?<\/style>/gi, " ");
  if (stripWbr) s = s.replace(/<wbr\s*\/?>/gi, "");
  return s.replace(/<[^>]+>/g, " ")
    .replace(/&#x([0-9a-f]+);|&#(\d+);|&(apos|rsquo|lsquo|quot|ldquo|rdquo|lt|gt|rarr|larr|darr|copy|nbsp|mdash|ndash|middot|amp);/gi,
      (_, hex, dec, name) => hex ? String.fromCodePoint(parseInt(hex, 16)) : dec ? String.fromCodePoint(parseInt(dec, 10)) : ENTITIES[name.toLowerCase()])
    .replace(/\s+/g, " ").trim();
}

export function isAllowedCoverUrl(value) {
  if (typeof value !== "string" || !value || value.length > 1024 || CTRL_RE.test(value) || value.endsWith("/none-none")) return false;
  try {
    const u = new URL(value);
    return u.protocol === "https:" && !u.username && !u.password && !u.port && ALLOWED_COVER_HOSTS.has(u.hostname.toLowerCase());
  } catch { return false; }
}

function assertIsoDate(value, label) {
  if (typeof value !== "string" || !ISO_DATE_RE.test(value)) throw new Error(`${label} must be YYYY-MM-DD`);
  const [y, m, d] = value.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() + 1 !== m || dt.getUTCDate() !== d) throw new Error(`${label} invalid date`);
}

function assertStr(value, label, maxLen, required = false) {
  if (value === null) { if (required) throw new Error(`${label} is required`); return; }
  if (typeof value !== "string" || (required && !value.trim()) || value.length > maxLen || CTRL_RE.test(value)) {
    throw new Error(`${label} invalid string (max ${maxLen})`);
  }
}

function assertDateTime(value, label, required = false) {
  if (value === null) { if (required) throw new Error(`${label} is required`); return; }
  assertStr(value, label, 64, true);
  if (!Number.isFinite(Date.parse(value))) throw new Error(`${label} invalid ISO datetime`);
}

export function validateSnapshotBytes(
  raw,
  { existingFinishedCount = null, allowLargeDrop = false, maxBytes = MAX_SNAPSHOT_BYTES, maxAgeDays = MAX_SNAPSHOT_AGE_DAYS, nowMs = Date.now() } = {},
) {
  const buf = Buffer.isBuffer(raw) ? raw : Buffer.from(String(raw ?? ""), "utf8");
  if (buf.length === 0 || buf.length > maxBytes) throw new Error(`Snapshot size out of bounds (${buf.length} bytes)`);
  if (buf.includes(0)) throw new Error("Snapshot contains null bytes");
  let data;
  try { data = JSON.parse(buf.toString("utf8")); } catch { throw new Error("Snapshot is not valid JSON"); }
  if (!isPlain(data)) throw new Error("Snapshot root must be a JSON object");

  const topKeys = Object.keys(data).sort();
  if (topKeys.length !== 2 || topKeys[0] !== "books" || topKeys[1] !== "exported") throw new Error("Snapshot top-level keys must be exact: exported, books");
  assertIsoDate(data.exported, "exported");
  if (maxAgeDays !== null) {
    const todayMs = Date.parse(`${new Date(nowMs).toISOString().slice(0, 10)}T00:00:00Z`);
    const ageDays = Math.floor((todayMs - Date.parse(`${data.exported}T00:00:00Z`)) / 86_400_000);
    if (ageDays > maxAgeDays) throw new Error(`Snapshot exported (${data.exported}) is ${ageDays} days old (max ${maxAgeDays})`);
  }
  if (!Array.isArray(data.books) || data.books.length === 0 || data.books.length > MAX_BOOKS) throw new Error(`Snapshot books count out of bounds (1..${MAX_BOOKS})`);

  let finishedCount = 0;
  let currentlyReadingCount = 0;
  for (let i = 0; i < data.books.length; i += 1) {
    const b = data.books[i];
    const p = `books[${i}]`;
    if (!isPlain(b)) throw new Error(`${p} must be an object`);
    const keys = Object.keys(b).sort();
    if (keys.length !== BOOK_EXACT_KEYS.length || keys.some((k, idx) => k !== BOOK_EXACT_KEYS[idx])) throw new Error(`${p} must have exact allowed keys`);
    if (b.status === "finished") finishedCount += 1;
    else if (b.status === "currently_reading") currentlyReadingCount += 1;
    else throw new Error(`${p}.status invalid`);
    assertStr(b.title, `${p}.title`, 300, true);
    assertStr(b.author, `${p}.author`, 300);
    if (b.cover_url !== null && !isAllowedCoverUrl(b.cover_url)) throw new Error(`${p}.cover_url blocked by host allowlist`);
    assertDateTime(b.started_reading_at, `${p}.started_reading_at`);
    if (b.status === "finished") assertDateTime(b.finished_reading_at, `${p}.finished_reading_at`, true);
    else if (b.finished_reading_at !== null) throw new Error(`${p}.finished_reading_at must be null`);
    if (b.progress !== null && !inRange(b.progress, 0, 1)) throw new Error(`${p}.progress must be 0..1`);
    if (b.pages !== null && !inRange(b.pages, 1, 50000, true)) throw new Error(`${p}.pages must be integer 1..50000`);
    if (b.rating !== null && !inRange(b.rating, 0, 5)) throw new Error(`${p}.rating must be 0..5`);
    assertStr(b.format, `${p}.format`, 64);
    if (b.isbn !== null) { assertStr(b.isbn, `${p}.isbn`, 32); if (!ISBN_RE.test(b.isbn)) throw new Error(`${p}.isbn invalid`); }
  }

  if (currentlyReadingCount > 1) throw new Error(`At most 1 currently_reading book allowed (found ${currentlyReadingCount})`);
  if (finishedCount === 0) throw new Error("Snapshot must contain at least 1 finished book");
  if (!allowLargeDrop && Number.isInteger(existingFinishedCount) && existingFinishedCount > 0 && finishedCount * 2 < existingFinishedCount) {
    throw new Error(`Refusing snapshot: finished count dropped by more than half (${existingFinishedCount} -> ${finishedCount})`);
  }
  return { snapshot: data, finishedCount, currentlyReadingCount };
}

export function hasMeaningfulLibraryChange(prev, next) {
  const dropExp = (o) => (isPlain(o) ? (({ exported: _, ...r }) => r)(o) : o);
  const dropProg = (o) => {
    const b = dropExp(o);
    return isPlain(b) && isPlain(b.currentBook) ? { ...b, currentBook: (({ progress: _, ...c }) => c)(b.currentBook) } : b;
  };
  if (JSON.stringify(dropExp(prev)) === JSON.stringify(dropExp(next))) return false;
  if (JSON.stringify(dropProg(prev)) !== JSON.stringify(dropProg(next))) return true;
  const pDay = isPlain(prev) && typeof prev.exported === "string" ? prev.exported : "";
  const nDay = isPlain(next) && typeof next.exported === "string" ? next.exported : "";
  return !pDay || !nDay || nDay > pDay;
}

export async function fetchAllowedCoverBuffer(
  initialUrl,
  { maxRedirects = 5, maxBytes = MAX_COVER_BYTES, timeoutMs = 15_000, validateUrl = isAllowedCoverUrl } = {},
) {
  let url = initialUrl;
  for (let hop = 0; hop <= maxRedirects; hop += 1) {
    if (!validateUrl(url)) throw new Error("Cover URL blocked by host allowlist");
    let res;
    try { res = await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(timeoutMs) }); }
    catch { throw new Error("Cover download request failed"); }
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get("location");
      await res.body?.cancel().catch(() => {});
      if (!loc || hop === maxRedirects) throw new Error(`Cover redirect invalid or exceeded (${maxRedirects})`);
      url = new URL(loc, url).href;
      continue;
    }
    if (!res.ok) { await res.body?.cancel().catch(() => {}); throw new Error(`Cover download failed with HTTP ${res.status}`); }
    const ct = (res.headers.get("content-type") || "").toLowerCase();
    if (!ct.startsWith("image/") && !ct.includes("octet-stream")) { await res.body?.cancel().catch(() => {}); throw new Error(`Unexpected cover content-type`); }
    const declared = Number.parseInt(res.headers.get("content-length") || "", 10);
    if (Number.isFinite(declared) && declared > maxBytes) { await res.body?.cancel().catch(() => {}); throw new Error(`Cover exceeds max byte size (${declared} > ${maxBytes})`); }
    if (!res.body) throw new Error("Cover response body missing");
    const chunks = [];
    let total = 0;
    const reader = res.body.getReader();
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > maxBytes) { await reader.cancel().catch(() => {}); throw new Error(`Cover exceeds max byte size (>${maxBytes})`); }
        chunks.push(value);
      }
    } finally { reader.releaseLock(); }
    const buf = Buffer.concat(chunks, total);
    if (buf.length < 400) throw new Error(`Cover byte size out of bounds (${buf.length})`);
    return buf;
  }
  throw new Error(`Cover download exceeded max redirects (${maxRedirects})`);
}
