/**
 * Strict validation and safe cover-fetching helpers for untrusted
 * library-snapshot.json inputs consumed by GitHub Actions and library-refresh.
 */

export const MAX_SNAPSHOT_BYTES = 1024 * 1024; // 1 MiB
export const MAX_BOOKS = 2000;
export const DEFAULT_MAX_FINISHED_DROP = 5;
export const MAX_COVER_BYTES = 10 * 1024 * 1024; // 10 MiB

export const ALLOWED_COVER_HOSTS = new Set([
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

const TOP_LEVEL_ALLOWED_KEYS = new Set(["exported", "books"]);

export const BOOK_EXACT_KEYS = [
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

const CONTROL_CHAR_RE = /[\x00-\x1f\x7f]/;
const ISO_DATE_ONLY_RE = /^\d{4}-\d{2}-\d{2}$/;
const ISBN_RE = /^[0-9Xx-]{10,20}$/;

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function isAllowedCoverUrl(value) {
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

function assertIsoDateOnly(value, label) {
  if (typeof value !== "string" || !ISO_DATE_ONLY_RE.test(value)) {
    throw new Error(`${label} must be a YYYY-MM-DD date string`);
  }
  const [y, m, d] = value.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() + 1 !== m || dt.getUTCDate() !== d) {
    throw new Error(`${label} is not a valid calendar date`);
  }
}

function assertNullableIsoDateTime(value, label, { required = false } = {}) {
  if (value === null) {
    if (required) throw new Error(`${label} is required`);
    return;
  }
  if (typeof value !== "string" || value.length === 0 || value.length > 64) {
    throw new Error(`${label} must be a non-empty ISO datetime string <= 64 chars`);
  }
  if (CONTROL_CHAR_RE.test(value)) {
    throw new Error(`${label} contains control characters`);
  }
  if (!Number.isFinite(Date.parse(value))) {
    throw new Error(`${label} is not a valid ISO datetime`);
  }
}

function assertNullableString(value, label, maxLen, { required = false } = {}) {
  if (value === null) {
    if (required) throw new Error(`${label} is required`);
    return;
  }
  if (typeof value !== "string") {
    throw new Error(`${label} must be a string or null`);
  }
  if (required && value.trim().length === 0) {
    throw new Error(`${label} must be a non-empty string`);
  }
  if (value.length > maxLen) {
    throw new Error(`${label} exceeds max length of ${maxLen}`);
  }
  if (CONTROL_CHAR_RE.test(value)) {
    throw new Error(`${label} contains control characters`);
  }
}

export function validateSnapshotBytes(
  raw,
  {
    existingFinishedCount = null,
    maxFinishedDrop = DEFAULT_MAX_FINISHED_DROP,
    maxBytes = MAX_SNAPSHOT_BYTES,
  } = {},
) {
  const buf = Buffer.isBuffer(raw) ? raw : Buffer.from(String(raw ?? ""), "utf8");
  if (buf.length === 0) {
    throw new Error("Snapshot size must be greater than 0 bytes");
  }
  if (buf.length > maxBytes) {
    throw new Error(`Snapshot exceeds max size limit (${buf.length} > ${maxBytes} bytes)`);
  }
  if (buf.includes(0)) {
    throw new Error("Snapshot contains null bytes");
  }

  let data;
  try {
    data = JSON.parse(buf.toString("utf8"));
  } catch {
    throw new Error("Snapshot is not valid JSON");
  }

  if (!isPlainObject(data)) {
    throw new Error("Snapshot root must be a JSON object");
  }

  const topKeys = Object.keys(data);
  for (const key of topKeys) {
    if (!TOP_LEVEL_ALLOWED_KEYS.has(key)) {
      throw new Error(`Unexpected top-level key: ${key}`);
    }
  }
  if (!("books" in data)) {
    throw new Error("Snapshot missing required key: books");
  }
  if ("exported" in data) {
    assertIsoDateOnly(data.exported, "exported");
  }

  if (!Array.isArray(data.books)) {
    throw new Error("Snapshot books must be an array");
  }
  if (data.books.length === 0 || data.books.length > MAX_BOOKS) {
    throw new Error(`Snapshot books count (${data.books.length}) out of bounds (1..${MAX_BOOKS})`);
  }

  let finishedCount = 0;
  let currentlyReadingCount = 0;

  for (let i = 0; i < data.books.length; i += 1) {
    const book = data.books[i];
    const prefix = `books[${i}]`;
    if (!isPlainObject(book)) {
      throw new Error(`${prefix} must be a JSON object`);
    }

    const keys = Object.keys(book).sort();
    if (
      keys.length !== BOOK_EXACT_KEYS.length ||
      keys.some((k, idx) => k !== BOOK_EXACT_KEYS[idx])
    ) {
      throw new Error(`${prefix} must have exact allowed keys`);
    }

    if (book.status !== "finished" && book.status !== "currently_reading") {
      throw new Error(`${prefix}.status must be 'finished' or 'currently_reading'`);
    }
    if (book.status === "finished") finishedCount += 1;
    if (book.status === "currently_reading") currentlyReadingCount += 1;

    assertNullableString(book.title, `${prefix}.title`, 300, { required: true });
    assertNullableString(book.author, `${prefix}.author`, 300);

    if (book.cover_url !== null && !isAllowedCoverUrl(book.cover_url)) {
      throw new Error(`${prefix}.cover_url is not an https URL on an allowlisted host`);
    }

    assertNullableIsoDateTime(book.started_reading_at, `${prefix}.started_reading_at`);
    if (book.status === "finished") {
      assertNullableIsoDateTime(book.finished_reading_at, `${prefix}.finished_reading_at`, {
        required: true,
      });
    } else if (book.finished_reading_at !== null) {
      throw new Error(`${prefix}.finished_reading_at must be null for currently_reading`);
    }

    if (
      book.progress !== null &&
      (typeof book.progress !== "number" ||
        !Number.isFinite(book.progress) ||
        book.progress < 0 ||
        book.progress > 1)
    ) {
      throw new Error(`${prefix}.progress must be null or a number between 0 and 1`);
    }

    if (
      book.pages !== null &&
      (typeof book.pages !== "number" ||
        !Number.isInteger(book.pages) ||
        book.pages < 1 ||
        book.pages > 50000)
    ) {
      throw new Error(`${prefix}.pages must be null or an integer between 1 and 50000`);
    }

    if (
      book.rating !== null &&
      (typeof book.rating !== "number" ||
        !Number.isFinite(book.rating) ||
        book.rating < 0 ||
        book.rating > 5)
    ) {
      throw new Error(`${prefix}.rating must be null or a number between 0 and 5`);
    }

    assertNullableString(book.format, `${prefix}.format`, 64);

    if (book.isbn !== null) {
      assertNullableString(book.isbn, `${prefix}.isbn`, 32);
      if (!ISBN_RE.test(book.isbn)) {
        throw new Error(`${prefix}.isbn has invalid format`);
      }
    }
  }

  if (currentlyReadingCount > 1) {
    throw new Error(`Snapshot must contain at most 1 currently_reading book (found ${currentlyReadingCount})`);
  }
  if (finishedCount === 0) {
    throw new Error("Snapshot must contain at least 1 finished book");
  }

  if (typeof existingFinishedCount === "number" && Number.isInteger(existingFinishedCount)) {
    const drop = existingFinishedCount - finishedCount;
    if (drop > maxFinishedDrop) {
      throw new Error(
        `Refusing snapshot: finished count dropped by ${drop} (${existingFinishedCount} -> ${finishedCount}, max allowed drop ${maxFinishedDrop})`,
      );
    }
  }

  return {
    snapshot: data,
    finishedCount,
    currentlyReadingCount,
  };
}

export function hasMeaningfulLibraryChange(prevLibrary, nextLibrary) {
  const stripExported = (obj) => {
    if (!isPlainObject(obj)) return obj;
    const { exported: _ignored, ...rest } = obj;
    return rest;
  };
  return JSON.stringify(stripExported(prevLibrary)) !== JSON.stringify(stripExported(nextLibrary));
}

export async function fetchAllowedCoverBuffer(
  initialUrl,
  {
    maxRedirects = 5,
    maxBytes = MAX_COVER_BYTES,
    timeoutMs = 15_000,
    validateUrl = isAllowedCoverUrl,
  } = {},
) {
  let currentUrl = initialUrl;

  for (let hop = 0; hop <= maxRedirects; hop += 1) {
    if (!validateUrl(currentUrl)) {
      throw new Error(`Cover URL blocked by host allowlist: ${currentUrl}`);
    }

    const response = await fetch(currentUrl, {
      redirect: "manual",
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location");
      await response.body?.cancel().catch(() => {});
      if (!location) {
        throw new Error(`Cover redirect missing Location header (HTTP ${response.status})`);
      }
      if (hop === maxRedirects) {
        throw new Error(`Cover download exceeded max redirects (${maxRedirects})`);
      }
      currentUrl = new URL(location, currentUrl).href;
      continue;
    }

    if (!response.ok) {
      await response.body?.cancel().catch(() => {});
      throw new Error(`Cover download failed with HTTP ${response.status}`);
    }

    const contentType = (response.headers.get("content-type") || "").toLowerCase();
    if (!contentType.startsWith("image/") && !contentType.includes("octet-stream")) {
      await response.body?.cancel().catch(() => {});
      throw new Error(`Unexpected cover content-type: ${contentType || "missing"}`);
    }

    const contentLengthHeader = response.headers.get("content-length");
    if (contentLengthHeader) {
      const declaredBytes = Number.parseInt(contentLengthHeader, 10);
      if (Number.isFinite(declaredBytes) && declaredBytes > maxBytes) {
        await response.body?.cancel().catch(() => {});
        throw new Error(`Cover exceeds max byte size (${declaredBytes} > ${maxBytes})`);
      }
    }

    const buffer = Buffer.from(await response.arrayBuffer());
    if (buffer.length < 400 || buffer.length > maxBytes) {
      throw new Error(`Cover byte size out of bounds (${buffer.length})`);
    }
    return buffer;
  }

  throw new Error(`Cover download exceeded max redirects (${maxRedirects})`);
}
