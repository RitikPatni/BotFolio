#!/usr/bin/env node
/**
 * Refresh src/data/library.json from a Readwise Books snapshot JSON file.
 * Keeps only public display fields (no keys, tokens, private notes, reader ids,
 * or emails), merges bibliographic metadata from existing finished book markdown
 * files, and optionally downloads + resizes book covers to local WebP assets.
 *
 * Usage:
 *   node scripts/library-refresh.mjs --input <snapshot.json> [--download-covers]
 */

import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import process from "node:process";
import { pathToFileURL } from "node:url";
import {
  MAX_SNAPSHOT_BYTES,
  fetchAllowedCoverBuffer,
  isAllowedCoverUrl,
  validateSnapshotBytes,
} from "./lib/library-snapshot.mjs";

const repoRoot = process.cwd();
const booksDir = path.join(repoRoot, "src", "content", "books");
const outputJsonPath = path.join(repoRoot, "src", "data", "library.json");
const coversDir = path.join(repoRoot, "public", "covers");
const thumbsDir = path.join(coversDir, "thumb");

const DEVANAGARI_RE = /[\u0900-\u097F]/;
const MAX_SLUG_LEN = 100;
const normalizeIsbn = (v) => String(v || "").replace(/-/g, "").trim().toUpperCase();

export function normalizeKey(value) {
  return String(value || "")
    .toLowerCase()
    .replace(/^\(book\)\s*/i, "")
    .replace(/\s+/g, " ")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

/* Books whose snapshot title differs in spelling/script from an existing
   finished markdown slug so established URLs never break. */
const SNAPSHOT_TITLE_TO_SLUG = new Map(
  [
    ["fire and blood", "fire-and-blood"],
    ["knight of the seven kingdom pb international edition", "a-knight-of-the-seven-kingdoms"],
    ["दिल्ली दरबार", "delhi-darbar"],
    ["scion of ikshvaku", "scion-of-ishvaku"],
    ["agatha christie mystereous affair style paperback jan 01 1951 christie agatha", "the-mysterious-affair-at-styles"],
    ["the a b c murders a hercule poirot mystery", "the-abc-muders"],
    ["the a b c murders", "the-abc-muders"],
    ["the casebook of sherlock holmes", "the-case-book-of-sherlock-holmes"],
    ["absent in spring", "absent-in-the-spring"],
    ["up 65", "yupi-65"],
    ["up 65 / यूपी 65", "yupi-65"],
    ["valley of fear", "the-valley-of-fear"],
    ["humans: a brief history of how we f*cked it all up", "humans"],
    ["atomic habits: chote badlav, asadharan parinaam", "atomic-habits"],
    ["chaurasi/चौरासी/84", "chaurasi"],
  ].map(([title, slug]) => [normalizeKey(title), slug]),
);

/* Clean display titles for noisy Readwise Books imports. */
const CLEAN_TITLE_OVERRIDES = new Map([
  ["a-knight-of-the-seven-kingdoms", "A Knight of the Seven Kingdoms"],
  ["the-mysterious-affair-at-styles", "The Mysterious Affair at Styles"],
  ["the-abc-muders", "The A.B.C. Murders"],
  ["the-racketeer", "The Racketeer"],
  ["camino-island", "Camino Island"],
  ["lord-edgware-dies", "Lord Edgware Dies"],
  ["man-tiger", "Man Tiger"],
  ["absent-in-the-spring", "Absent in the Spring"],
  ["october-junction", "October Junction"],
  ["musafir-cafe", "Musafir Cafe"],
  ["when-we-believed-in-mermaids", "When We Believed in Mermaids"],
  ["baaghi-ballia", "Baaghi Ballia"],
  ["yupi-65", "UP 65 / यूपी 65"],
  ["dark-horse", "Dark Horse । डार्क हॉर्स"],
  ["bahut-door-kitna-door-hota-hai", "Bahut Door, Kitna Door Hota Hai । बहुत दूर, कितना दूर होता है"],
  ["aako-baako", "Aako Baako । आको-बाको"],
  ["ibnebatuti", "Ibnebatuti । इब्नेबतूती"],
  ["gaban", "Gaban"],
  ["bali-umar", "Bali Umar"],
  ["kulfi-and-cappuccino", "Kulfi and Cappuccino"],
  ["masala-chay", "Masala Chay"],
  ["non-resident-bihari", "Non Resident Bihari"],
  ["sharten-laagoo", "Sharten Laagoo"],
  ["the-fellowship-of-the-ring", "The Fellowship of the Ring"],
  ["murder-on-the-orient-express", "Murder on the Orient Express"],
  ["death-on-the-nile", "Death on the Nile"],
  ["sad-cypress", "Sad Cypress"],
  ["five-little-pigs", "Five Little Pigs"],
  ["the-sign-of-four", "The Sign of Four"],
  ["the-hound-of-the-baskervilles", "The Hound of the Baskervilles"],
  ["a-storm-of-swords", "A Storm of Swords"],
  ["sita-warrior-of-mithila", "Sita: Warrior of Mithila"],
  ["the-adventures-of-sherlock-holmes", "The Adventures of Sherlock Holmes"],
  ["the-return-of-sherlock-holmes", "The Return of Sherlock Holmes"],
  ["a-dance-with-dragons", "A Dance with Dragons"],
  ["de-coding-the-technical-interview-process", "De-Coding the Technical Interview Process"],
]);

/* Confirmed Hindi titles without Devanagari script or "(Hindi)" suffix. */
const HINDI_SLUGS = new Set([
  "tumhari-auqat-kya-hai-piyush-mishra",
  "yaar-papa",
  "nirmala",
  "janata-store",
  "dehaati-ladke",
  "namak-swadanusar",
  "barricade",
  "sharten-laagoo",
  "aughad",
  "baaghi-ballia",
  "delhi-darbar",
  "yupi-65",
  "october-junction",
  "musafir-cafe",
  "kulfi-and-cappuccino",
  "masala-chay",
  "non-resident-bihari",
  "bali-umar",
  "gaban",
  "ibnebatuti",
  "dark-horse",
  "rooh",
  "bahut-door-kitna-door-hota-hai",
  "aako-baako",
  "atomic-habits",
  "chaurasi",
  "10",
  "prem-kabootar",
]);

/* Existing English books that had incorrect language metadata in old Obsidian files. */
const ENGLISH_SLUGS = new Set([
  "raavan-enemy-of-aryavarta",
  "scion-of-ishvaku",
  "sita-warrior-of-mithila",
  "murder-on-the-orient-express",
]);

/* Books whose upstream cover is a placeholder ("Cover to be revealed") so the
   engraved blank-book fallback is rendered instead. */
const BLANK_COVER_SLUGS = new Set([
  "humans",
]);

const NOISE_DESC_PATTERNS = [
  /^Genre::/i,
  /^Author:/i,
  /^👀\s*Next Assessment Date::/i,
  /^Readwise notes for /i,
];

export function slugifyTitle(title) {
  const cleaned = String(title || "")
    .replace(/\s+/g, " ")
    .replace(/\([^)]*\)/g, " ")
    .replace(/\[[^\]]*\]/g, " ")
    .replace(/।.*$/u, "")
    .replace(/\/.*$/u, "")
    .trim();

  const latin = cleaned
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

  if (latin) {
    if (latin.length <= MAX_SLUG_LEN) return latin;
    const h = createHash("sha256").update(latin).digest("hex").slice(0, 8);
    return `${latin.slice(0, MAX_SLUG_LEN - 9).replace(/-+$/g, "")}-${h}`;
  }
  if (cleaned === "प्रेम कबूतर") return "prem-kabootar";
  if (cleaned === "दीवार में एक खिड़की रहती थी") return "deewar-mein-ek-khidki-rehti-thi";
  const seed = (cleaned || String(title || "")).normalize("NFC");
  return `book-${createHash("sha256").update(seed).digest("hex").slice(0, 12)}`;
}

function cleanAuthor(rawAuthor, fallbackAuthor = "") {
  const raw = String(rawAuthor || "").replace(/\s+/g, " ").trim();
  if (!raw || /^Format:/i.test(raw)) {
    return fallbackAuthor || "";
  }
  if (raw === raw.toUpperCase() && /^[A-Z\s.]+$/.test(raw) && fallbackAuthor) {
    return fallbackAuthor;
  }
  // Convert "Last, First" (single author) to "First Last"
  if (/^[^,]+,\s*[^,]+$/.test(raw) && !raw.includes(" and ")) {
    const [last, first] = raw.split(",").map((p) => p.trim());
    if (first && last && !/\s/.test(last)) {
      return `${first} ${last}`;
    }
  }
  return raw;
}

function cleanTitle(rawTitle, slug) {
  if (CLEAN_TITLE_OVERRIDES.has(slug)) {
    return CLEAN_TITLE_OVERRIDES.get(slug);
  }
  return String(rawTitle || "")
    .replace(/\s+/g, " ")
    .replace(/\s*\(Hindi Edition\)\s*$/i, "")
    .replace(/\s*\(Hindi\)\s*$/i, "")
    .trim();
}

export function cleanDescription(raw) {
  const trimmed = String(raw || "").trim();
  if (!trimmed || NOISE_DESC_PATTERNS.some((p) => p.test(trimmed))) {
    return "";
  }
  return trimmed.replace(/^>\s*/, "").trim();
}

function extractInlineNotes(body) {
  const match = String(body || "").match(/^## Notes\s*\n+([\s\S]*)/m);
  if (!match) return [];
  const section = match[1].split(/\n## /)[0].trim();
  return section
    .split(/\n\s*\n/)
    .map((block) => block.replace(/^>\s*/gm, "").replace(/\s+/g, " ").trim())
    .filter(Boolean);
}

function parseFrontmatter(raw) {
  const m = raw.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
  if (!m) return { fm: {}, body: raw };
  const fm = {};
  let currentKey = null;
  for (const line of m[1].split("\n")) {
    const kv = line.match(/^([a-zA-Z0-9_]+):\s*(.*)$/);
    if (kv) {
      currentKey = kv[1];
      let val = kv[2].trim();
      if (val === "[]") {
        fm[currentKey] = [];
      } else if (
        (val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'"))
      ) {
        fm[currentKey] = val.slice(1, -1);
      } else {
        fm[currentKey] = val;
      }
    } else if (currentKey && line.trim().startsWith("- ")) {
      if (!Array.isArray(fm[currentKey])) fm[currentKey] = [];
      fm[currentKey].push(line.trim().slice(2).replace(/^["']|["']$/g, ""));
    }
  }
  return { fm, body: m[2] };
}

function toIstIsoDate(iso) {
  if (!iso) return null;
  const parts = new Intl.DateTimeFormat("en-CA", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    timeZone: "Asia/Kolkata",
  }).formatToParts(new Date(iso));
  const get = (t) => parts.find((p) => p.type === t)?.value;
  return `${get("year")}-${get("month")}-${get("day")}`;
}

function formatLabel(rawFormat) {
  if (!rawFormat) return null;
  const map = {
    paperback: "Paperback",
    hardback: "Hardback",
    ebook: "Ebook",
    audiobook: "Audiobook",
    cd_audio: "Audiobook",
  };
  return map[String(rawFormat).toLowerCase()] ?? null;
}

function inferLanguage(slug, rawTitle, mdLanguage) {
  if (ENGLISH_SLUGS.has(slug)) return "english";
  if (HINDI_SLUGS.has(slug)) return "hindi";
  if (DEVANAGARI_RE.test(rawTitle) || /\(hindi(?:\s+edition)?\)/i.test(rawTitle)) {
    return "hindi";
  }
  if (String(mdLanguage || "").toLowerCase() === "hindi") return "hindi";
  return "english";
}

async function loadExistingMarkdownBooks() {
  if (!existsSync(booksDir)) return [];
  const files = (await readdir(booksDir)).filter((f) => f.endsWith(".md")).sort();
  const records = [];
  for (const file of files) {
    const raw = await readFile(path.join(booksDir, file), "utf8");
    const { fm, body } = parseFrontmatter(raw);
    const cover = body.match(/!\[[^\]]*\]\(([^)]+)\)/)?.[1] ?? "";
    records.push({
      slug: file.replace(/\.md$/, ""),
      title: String(fm.title || ""),
      author: String(fm.author || ""),
      language: String(fm.language || ""),
      genres: Array.isArray(fm.genres) ? fm.genres : [],
      publishedYear: String(fm.published_year || ""),
      publisher: String(fm.publisher || ""),
      isbn13: String(fm.isbn13 || ""),
      isbn10: String(fm.isbn10 || ""),
      openlibraryUrl: String(fm.openlibrary_url || ""),
      description: cleanDescription(fm.description || ""),
      inlineNotes: extractInlineNotes(body),
      cover,
    });
  }
  return records;
}

export function matchExistingLibraryBook(snapBook, existingBooks, usedSlugs = new Set()) {
  if (!Array.isArray(existingBooks) || existingBooks.length === 0) return null;
  const avail = existingBooks.filter((e) => e && e.slug && !usedSlugs.has(e.slug));
  const rawIsbn = normalizeIsbn(snapBook.isbn);
  if (rawIsbn) {
    const byIsbn = avail.find(
      (e) => normalizeIsbn(e.isbn13) === rawIsbn || normalizeIsbn(e.isbn10) === rawIsbn,
    );
    if (byIsbn) return byIsbn;
  }
  if (snapBook.finished_reading_at) {
    const byTs = avail.filter((e) => e.finishedAt === snapBook.finished_reading_at);
    if (byTs.length === 1) return byTs[0];
    if (byTs.length > 1) {
      const key = normalizeKey(snapBook.title);
      const stripped = normalizeKey(
        String(snapBook.title || "").replace(/\([^)]*\)/g, " ").replace(/\[[^\]]*\]/g, " "),
      );
      const alias = SNAPSHOT_TITLE_TO_SLUG.get(key) ?? SNAPSHOT_TITLE_TO_SLUG.get(stripped);
      const slugGuess = slugifyTitle(snapBook.title);
      const exact = byTs.find(
        (e) =>
          (alias && e.slug === alias) ||
          e.slug === slugGuess ||
          normalizeKey(e.title) === key ||
          normalizeKey(e.title) === stripped,
      );
      if (exact) return exact;
    }
  }
  return null;
}

export function findSlugChanges(existingBooks, nextBooks) {
  if (!Array.isArray(existingBooks) || existingBooks.length === 0) return [];
  const nextBySlug = new Map(nextBooks.map((b) => [b.slug, b]));
  const changes = [];
  for (const prev of existingBooks) {
    if (!prev?.slug) continue;
    const p13 = normalizeIsbn(prev.isbn13);
    const p10 = normalizeIsbn(prev.isbn10);
    const sameIsbn = (n) => {
      const n13 = normalizeIsbn(n.isbn13);
      const n10 = normalizeIsbn(n.isbn10);
      return Boolean((p13 && (n13 === p13 || n10 === p13)) || (p10 && (n10 === p10 || n13 === p10)));
    };
    const sameSlug = nextBySlug.get(prev.slug);
    if (sameSlug) {
      if ((p13 || p10) && !sameIsbn(sameSlug)) {
        const moved = nextBooks.find((n) => n.slug !== prev.slug && sameIsbn(n));
        if (moved) changes.push({ from: prev.slug, to: moved.slug });
      }
      continue;
    }
    const byIsbn = (p13 || p10) ? nextBooks.find((n) => sameIsbn(n)) : null;
    if (byIsbn) { changes.push({ from: prev.slug, to: byIsbn.slug }); continue; }
    const byTs = prev.finishedAt
      ? nextBooks.find(
          (n) =>
            n.finishedAt === prev.finishedAt &&
            !existingBooks.some((e) => e.slug === n.slug && e.finishedAt === n.finishedAt),
        )
      : null;
    if (byTs) { changes.push({ from: prev.slug, to: byTs.slug }); continue; }
    const prevKey = normalizeKey(prev.title);
    const byTitle = prevKey
      ? nextBooks.find(
          (n) =>
            normalizeKey(n.title) === prevKey &&
            !existingBooks.some((e) => e.slug === n.slug && normalizeKey(e.title) === prevKey),
        )
      : null;
    if (byTitle) changes.push({ from: prev.slug, to: byTitle.slug });
  }
  return changes;
}

export function matchExistingBook(snapBook, mdBooks) {
  const key = normalizeKey(snapBook.title);
  const strippedSnap = normalizeKey(
    String(snapBook.title || "")
      .replace(/\([^)]*\)/g, " ")
      .replace(/\[[^\]]*\]/g, " "),
  );
  const aliasSlug = SNAPSHOT_TITLE_TO_SLUG.get(key) ?? SNAPSHOT_TITLE_TO_SLUG.get(strippedSnap);
  if (aliasSlug) {
    const hit = mdBooks.find((m) => m.slug === aliasSlug);
    if (hit) return hit;
  }
  if (snapBook.isbn) {
    const byIsbn = mdBooks.find(
      (m) => m.isbn13 === snapBook.isbn || m.isbn10 === snapBook.isbn,
    );
    if (byIsbn) return byIsbn;
  }
  return (
    mdBooks.find((m) => {
      const mk = normalizeKey(m.title);
      return mk === key || mk === strippedSnap;
    }) ?? null
  );
}

export async function cleanOrphanCovers(dir, activeFiles) {
  if (!existsSync(dir)) return;
  for (const name of await readdir(dir)) {
    if (name.endsWith(".webp") && !activeFiles.has(name)) {
      await rm(path.join(dir, name), { force: true });
    }
  }
}

async function downloadAndOptimizeCover(slug, candidateUrls, sharp) {
  if (!/^[a-z0-9][a-z0-9-]*$/.test(slug) || Buffer.byteLength(`${slug}.webp`) >= 255) {
    return { cover: null, thumb: null };
  }
  const platePath = path.join(coversDir, `${slug}.webp`);
  const thumbPath = path.join(thumbsDir, `${slug}.webp`);

  if (existsSync(platePath) && existsSync(thumbPath)) {
    return {
      cover: `/covers/${slug}.webp`,
      thumb: `/covers/thumb/${slug}.webp`,
    };
  }

  for (const url of candidateUrls) {
    if (!isAllowedCoverUrl(url)) continue;
    try {
      const buffer = await fetchAllowedCoverBuffer(url);

      await sharp(buffer)
        .resize({ width: 260, withoutEnlargement: true })
        .webp({ quality: 76, effort: 5 })
        .toFile(platePath);

      await sharp(buffer)
        .resize({
          width: 64,
          height: 96,
          fit: "contain",
          background: { r: 0, g: 0, b: 0, alpha: 0 },
        })
        .webp({ quality: 72, effort: 5 })
        .toFile(thumbPath);

      return {
        cover: `/covers/${slug}.webp`,
        thumb: `/covers/thumb/${slug}.webp`,
      };
    } catch {
      // Try next candidate cover URL
    }
  }
  return { cover: null, thumb: null };
}

async function main() {
  const args = process.argv.slice(2);
  const inputIdx = args.indexOf("--input");
  const inputPath =
    (inputIdx !== -1 ? args[inputIdx + 1] : null) ||
    process.env.LIBRARY_SNAPSHOT_PATH;
  const downloadCovers = args.includes("--download-covers");
  const strict = args.includes("--strict");
  const allowLargeDrop = args.includes("--allow-large-drop");

  if (!inputPath) {
    console.error(
      "Usage: node scripts/library-refresh.mjs --input <snapshot.json> [--download-covers] [--strict] [--allow-large-drop]",
    );
    process.exit(1);
  }

  let existingBooks = [];
  if (existsSync(outputJsonPath)) {
    const existing = JSON.parse(await readFile(outputJsonPath, "utf8"));
    if (Array.isArray(existing.books)) {
      existingBooks = existing.books;
    }
  }

  let snapshot;
  if (strict) {
    const fileStat = await stat(inputPath);
    if (fileStat.size > MAX_SNAPSHOT_BYTES) {
      throw new Error(`Snapshot exceeds max size (${fileStat.size} > ${MAX_SNAPSHOT_BYTES} bytes)`);
    }
    const existingFinishedCount = existingBooks.length > 0 ? existingBooks.length : null;
    const rawBuf = await readFile(inputPath);
    snapshot = validateSnapshotBytes(rawBuf, { existingFinishedCount, allowLargeDrop }).snapshot;
  } else {
    snapshot = JSON.parse(await readFile(inputPath, "utf8"));
  }
  const mdBooks = await loadExistingMarkdownBooks();

  let sharp = null;
  if (downloadCovers) {
    sharp = (await import("sharp")).default;
    await mkdir(thumbsDir, { recursive: true });
  }

  // Pick the most recently started currently_reading entry (older ones are stale).
  const currentlyReading = (snapshot.books || [])
    .filter((b) => b.status === "currently_reading")
    .sort(
      (a, b) =>
        new Date(b.started_reading_at || 0).getTime() -
        new Date(a.started_reading_at || 0).getTime(),
    );

  let currentBook = null;
  if (currentlyReading.length > 0) {
    const raw = currentlyReading[0];
    const slug = slugifyTitle(raw.title);
    let coverPaths = {
      cover: existsSync(path.join(coversDir, `${slug}.webp`))
        ? `/covers/${slug}.webp`
        : null,
      thumb: existsSync(path.join(thumbsDir, `${slug}.webp`))
        ? `/covers/thumb/${slug}.webp`
        : null,
    };
    if (downloadCovers) {
      coverPaths = await downloadAndOptimizeCover(slug, [raw.cover_url], sharp);
    }
    currentBook = {
      slug,
      title: String(raw.title || "").replace(/\s+/g, " ").trim(),
      author: cleanAuthor(raw.author),
      startedAt: raw.started_reading_at || null,
      startedDateIso: toIstIsoDate(raw.started_reading_at),
      progress:
        typeof raw.progress === "number" && Number.isFinite(raw.progress)
          ? Math.round(raw.progress * 100)
          : null,
      pages: typeof raw.pages === "number" ? raw.pages : null,
      format: formatLabel(raw.format),
      language: inferLanguage(slug, raw.title, ""),
      cover: coverPaths.cover,
    };
  }

  const finishedRaw = (snapshot.books || [])
    .filter((b) => b.status === "finished")
    .sort(
      (a, b) =>
        new Date(b.finished_reading_at || 0).getTime() -
          new Date(a.finished_reading_at || 0).getTime() ||
        String(a.title || "").localeCompare(String(b.title || ""), "en"),
    );

  const existingMatches = new Map();
  const usedExistingSlugs = new Set();
  for (let i = 0; i < finishedRaw.length; i += 1) {
    const rawIsbn = normalizeIsbn(finishedRaw[i].isbn);
    if (!rawIsbn) continue;
    const hit = existingBooks.find(
      (e) =>
        e?.slug &&
        !usedExistingSlugs.has(e.slug) &&
        (normalizeIsbn(e.isbn13) === rawIsbn || normalizeIsbn(e.isbn10) === rawIsbn),
    );
    if (hit) {
      existingMatches.set(i, hit);
      usedExistingSlugs.add(hit.slug);
    }
  }
  for (let pass = 0; pass < 2; pass += 1) {
    for (let i = 0; i < finishedRaw.length; i += 1) {
      if (existingMatches.has(i)) continue;
      const hit = matchExistingLibraryBook(finishedRaw[i], existingBooks, usedExistingSlugs);
      if (hit) {
        existingMatches.set(i, hit);
        usedExistingSlugs.add(hit.slug);
      }
    }
  }

  const reservedExistingSlugs = new Set(usedExistingSlugs);
  const usedSlugs = new Set();
  const matchedMdSlugs = new Set();
  const books = [];

  for (let i = 0; i < finishedRaw.length; i += 1) {
    const raw = finishedRaw[i];
    const existing = existingMatches.get(i) ?? null;
    const md =
      (existing && mdBooks.find((m) => m.slug === existing.slug)) ||
      matchExistingBook(raw, mdBooks);
    let slug = existing?.slug || md?.slug || slugifyTitle(raw.title);
    const taken = (candidate) =>
      usedSlugs.has(candidate) ||
      (candidate !== existing?.slug && reservedExistingSlugs.has(candidate));
    if (taken(slug)) {
      let n = 2;
      while (taken(`${slug}-${n}`)) n += 1;
      slug = `${slug}-${n}`;
    }
    usedSlugs.add(slug);
    if (md) matchedMdSlugs.add(md.slug);

    const title = cleanTitle(raw.title, slug);
    const author = cleanAuthor(raw.author, md?.author || existing?.author || "");
    const language = inferLanguage(slug, raw.title, md?.language || existing?.language || "");

    let coverPaths = { cover: null, thumb: null };
    if (!BLANK_COVER_SLUGS.has(slug)) {
      const candidateCoverUrls = [];
      // Prefer existing Goodreads/Amazon cover when bookwise URL is absent or broken,
      // and check bookwise URL first when present (valid, higher quality).
      if (isAllowedCoverUrl(raw.cover_url)) candidateCoverUrls.push(raw.cover_url);
      if (md && isAllowedCoverUrl(md.cover)) candidateCoverUrls.push(md.cover);

      coverPaths = {
        cover: existsSync(path.join(coversDir, `${slug}.webp`))
          ? `/covers/${slug}.webp`
          : null,
        thumb: existsSync(path.join(thumbsDir, `${slug}.webp`))
          ? `/covers/thumb/${slug}.webp`
          : null,
      };
      if (downloadCovers && candidateCoverUrls.length > 0) {
        coverPaths = await downloadAndOptimizeCover(slug, candidateCoverUrls, sharp);
      }
    }

    const isbn13 =
      (raw.isbn && String(raw.isbn).length === 13 ? String(raw.isbn) : "") ||
      md?.isbn13 ||
      existing?.isbn13 ||
      "";
    const isbn10 =
      (raw.isbn && String(raw.isbn).length === 10 ? String(raw.isbn) : "") ||
      md?.isbn10 ||
      existing?.isbn10 ||
      "";

    const record = {
      slug,
      title,
      author,
      finishedAt: raw.finished_reading_at,
      finishedDateIso: toIstIsoDate(raw.finished_reading_at),
      rating: typeof raw.rating === "number" ? Math.round(raw.rating) : null,
      pages: typeof raw.pages === "number" && raw.pages > 10 ? raw.pages : null,
      format: formatLabel(raw.format),
      language,
      cover: coverPaths.cover,
      thumb: coverPaths.thumb,
    };

    const genres = existing?.genres?.length ? existing.genres : md?.genres;
    const publishedYear = md?.publishedYear || existing?.publishedYear || "";
    const publisher = md?.publisher || existing?.publisher || "";
    const openlibraryUrl = md?.openlibraryUrl || existing?.openlibraryUrl || "";
    const description = existing?.description
      ? cleanDescription(existing.description)
      : md?.description || "";
    const inlineNotes = md?.inlineNotes?.length ? md.inlineNotes : existing?.inlineNotes;

    if (genres?.length) record.genres = genres;
    if (publishedYear) record.publishedYear = publishedYear;
    if (publisher) record.publisher = publisher;
    if (isbn13) record.isbn13 = isbn13;
    if (isbn10) record.isbn10 = isbn10;
    if (openlibraryUrl) record.openlibraryUrl = openlibraryUrl;
    if (description) record.description = description;
    if (inlineNotes?.length) record.inlineNotes = inlineNotes;

    books.push(record);
  }

  if (strict) {
    const slugChanges = findSlugChanges(existingBooks, books);
    if (slugChanges.length > 0) {
      const detail = slugChanges.map((c) => `${c.from} -> ${c.to}`).join(", ");
      throw new Error(`Refusing refresh: still-present book slug(s) would change: ${detail}`);
    }
  }

  const removedBookSlugs = mdBooks
    .filter((m) => !matchedMdSlugs.has(m.slug))
    .map((m) => m.slug)
    .sort();

  const output = {
    exported: snapshot.exported || new Date().toISOString().slice(0, 10),
    currentBook,
    books,
  };

  await writeFile(outputJsonPath, `${JSON.stringify(output, null, 2)}\n`, "utf8");

  const activeCovers = new Set([
    ...(currentBook?.cover ? [path.basename(currentBook.cover)] : []),
    ...books.filter((b) => b.cover).map((b) => path.basename(b.cover)),
  ]);
  const activeThumbs = new Set([
    ...(currentBook?.cover ? [path.basename(currentBook.cover)] : []),
    ...books.filter((b) => b.thumb).map((b) => path.basename(b.thumb)),
  ]);
  await cleanOrphanCovers(coversDir, activeCovers);
  await cleanOrphanCovers(thumbsDir, activeThumbs);

  const withCovers = books.filter((b) => b.cover).length;
  const englishCount = books.filter((b) => b.language === "english").length;
  const hindiCount = books.filter((b) => b.language === "hindi").length;
  console.log(
    JSON.stringify(
      {
        ok: true,
        exported: output.exported,
        currentBook: currentBook?.title,
        finishedCount: books.length,
        englishCount,
        hindiCount,
        withCovers,
        withoutCovers: books.length - withCovers,
        removedMdCount: removedBookSlugs.length,
        removedBookSlugs,
      },
      null,
      2,
    ),
  );
}

const isEntrypoint =
  process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isEntrypoint) {
  main().catch((err) => {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  });
}
