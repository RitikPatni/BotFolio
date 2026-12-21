import { ARCHIVE_FILTERS, type ArchiveFilter } from "../archive.ts";
import { formatDisplayDate } from "../date.ts";

/* Pure search logic: no DOM, so scripts/search.test.mjs runs it under node. */
export const MIN_QUERY_LENGTH = 2;
export const DIALOG_LIMIT = 8;
export const DEBOUNCE_MS = 150;

export type Segment = { text: string; hit: boolean };
export type SearchHit = {
  href: string;
  title: Segment[];
  iso: string;
  meta: { date: string; label: string };
  excerpt: Segment[];
};

/* The part of a Pagefind fragment the UI reads. */
export type PagefindFragment = {
  url: string;
  excerpt: string;
  meta: Record<string, string>;
  filters: Record<string, string[]>;
  content?: string;
  locations?: readonly number[];
};

export type PagefindResultRef = {
  words?: readonly number[];
  matchedMetaFields?: readonly string[];
};

/* Pagefind 1.5+ searches automatic image and image_alt metadata; drop hits
   that matched only those with no body words and no title match. */
export const isContentMatch = ({ words, matchedMetaFields }: PagefindResultRef) =>
  (words?.length ?? 0) > 0 || (matchedMetaFields?.includes("title") ?? false);

export const cleanQuery = (value: string | null) => (value ?? "").trim().replace(/\s+/g, " ");
export const isSearchable = (query: string) => [...query].length >= MIN_QUERY_LENGTH;

/* An unknown or missing type searches everything, as on /archive. */
export const parseType = (value: string | null): ArchiveFilter =>
  ARCHIVE_FILTERS.find((filter) => filter === value) ?? "all";

export const parseSearchParams = (params: URLSearchParams) => ({
  query: cleanQuery(params.get("q")),
  type: parseType(params.get("type")),
});

export const searchHref = (query: string, type: ArchiveFilter = "all") => {
  const params = new URLSearchParams();
  if (query) params.set("q", query);
  if (type !== "all") params.set("type", type);
  const qs = params.toString();
  return qs ? `/search?${qs}` : "/search";
};

export const resultCount = (n: number) => `${n} ${n === 1 ? "result" : "results"}`;

const ENTITIES: Record<string, string> = {
  "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'", "&#x27;": "'",
};
const decode = (value: string) =>
  value.replace(/&(?:amp|lt|gt|quot|#39|#x27);/g, (entity) => ENTITIES[entity]);

/* Pagefind escapes the text, then adds <mark>. Split on those tags and decode
   the rest to plain text; the renderer only ever sets textContent. */
export const excerptSegments = (excerpt: string): Segment[] =>
  excerpt
    .split(/(<mark>.*?<\/mark>)/s)
    .filter(Boolean)
    .map((part) =>
      part.startsWith("<mark>")
        ? { text: decode(part.slice(6, -7)), hit: true }
        : { text: decode(part), hit: false },
    );

/* meta.title comes back raw and unmarked: mark words that start with a term. */
export const titleSegments = (title: string, query: string): Segment[] => {
  const terms = cleanQuery(query)
    .split(" ")
    .filter(isSearchable)
    .map((term) => term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  if (!terms.length) return [{ text: title, hit: false }];
  const pattern = new RegExp(`((?<![\\p{L}\\p{N}])(?:${terms.join("|")}))`, "giu");
  return title
    .split(pattern)
    .map((text, index) => ({ text, hit: index % 2 === 1 }))
    .filter(({ text }) => text);
};

export const toSearchHit = (fragment: PagefindFragment, query: string): SearchHit => {
  const iso = fragment.filters.date?.[0] ?? "";
  return {
    /* Pagefind reports the file it read; canonical URLs have no .html. */
    href: fragment.url.replace(/\.html$/, ""),
    title: titleSegments(fragment.meta.title ?? "", query),
    iso,
    meta: { date: iso && formatDisplayDate(iso), label: fragment.filters.label?.[0] ?? "" },
    excerpt: excerptSegments(fragment.excerpt),
  };
};

/* Next highlighted row; -1 is "none", which Enter turns into /search?q=. */
export const moveSelection = (current: number, step: 1 | -1, count: number) => {
  if (count === 0) return -1;
  if (current === -1) return step === 1 ? 0 : count - 1;
  return (current + step + count) % count;
};

const HAS_ALNUM = /[\p{L}\p{N}]/u;
const VOWEL = /[aeiouy]/;
const STEM_SUFFIXES: readonly [string, string][] = [
  ["ational", "ate"], ["tional", "tion"], ["ization", "ize"], ["ation", "ate"],
  ["fulness", "ful"], ["ousness", "ous"], ["iveness", "ive"], ["biliti", "ble"],
  ["ment", ""], ["ness", ""], ["able", ""], ["ible", ""],
  ["ally", ""], ["ily", "y"], ["ly", ""], ["ier", "y"], ["iest", "y"],
  ["er", ""], ["est", ""], ["al", ""], ["ful", ""], ["less", ""], ["ity", ""], ["ive", ""],
];

const normalizeText = (value: string) =>
  value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

const splitTerms = (value: string) =>
  normalizeText(value)
    .split(/[\s\p{P}]+/u)
    .filter((token) => HAS_ALNUM.test(token));

const extractWords = (value: string) => {
  const normalized = normalizeText(value);
  const words = new Set(splitTerms(normalized));
  for (const part of normalized.split(/[\r\n\s]+/)) {
    const stripped = part.replace(/\p{P}+/gu, "");
    if (HAS_ALNUM.test(stripped)) words.add(stripped);
  }
  return [...words];
};

const stemWord = (word: string) => {
  let w = word;
  if (w.length <= 3) return w;
  if (w.endsWith("ies") && w.length > 4) w = `${w.slice(0, -3)}y`;
  else if (w.endsWith("sses")) w = w.slice(0, -2);
  else if (w.endsWith("es") && w.length > 4 && /(?:ch|sh|x|z|s)es$/.test(w)) w = w.slice(0, -2);
  else if (w.endsWith("s") && !w.endsWith("ss") && !w.endsWith("us") && !w.endsWith("is")) {
    w = w.slice(0, -1);
  }

  const stripInflection = (suffix: string) => {
    const base = w.slice(0, -suffix.length);
    if (base.length < 2 || !VOWEL.test(base)) return;
    w = base;
    if (/(?:at|bl|iz)$/.test(w)) w += "e";
    else if (/([^aeiouylsz])\1$/.test(w)) w = w.slice(0, -1);
    else if (w.length <= 4 && /^[^aeiouy]*[aeiouy][^aeiouywx]$/.test(w)) w += "e";
  };

  if (w.endsWith("ing")) stripInflection("ing");
  else if (w.endsWith("ied") && w.length > 4) w = `${w.slice(0, -3)}y`;
  else if (w.endsWith("ed")) stripInflection("ed");

  for (const [suffix, replacement] of STEM_SUFFIXES) {
    const stemLen = w.length - suffix.length;
    if (w.endsWith(suffix) && stemLen >= 3 && VOWEL.test(w.slice(0, stemLen))) {
      w = `${w.slice(0, stemLen)}${replacement}`;
      break;
    }
  }

  if (w.endsWith("e") && w.length > 4) w = w.slice(0, -1);
  if (w.endsWith("y") && w.length > 3 && !VOWEL.test(w[w.length - 2])) {
    w = `${w.slice(0, -1)}i`;
  }
  return w;
};

const wordMatchesTerm = (word: string, term: string) => {
  if (word.startsWith(term)) return true;
  const termStem = stemWord(term);
  return termStem.length >= 2 && stemWord(word) === termStem;
};

/* Pagefind shortens unknown query terms from the right until something matches.
   Drop hits whose matched body and title words only match a shortened prefix,
   while keeping real stems (writing/write), typing prefixes, and title hits. */
export const isRelevantHit = (fragment: PagefindFragment, query: string) => {
  const terms = [...new Set(splitTerms(query))];
  if (!terms.length) return true;
  const sources: string[] = [];
  if (fragment.meta.title) sources.push(fragment.meta.title);
  if (fragment.content && fragment.locations?.length) {
    const parts = fragment.content.includes("\u200B")
      ? fragment.content.split("\u200B")
      : fragment.content.split(/[\r\n\s]+/);
    for (const index of fragment.locations) {
      if (parts[index]) sources.push(parts[index]);
    }
  } else {
    for (const segment of excerptSegments(fragment.excerpt)) {
      if (segment.hit) sources.push(segment.text);
    }
  }
  const candidates = extractWords(sources.join(" "));
  return terms.every((term) => candidates.some((word) => wordMatchesTerm(word, term)));
};

/* Browsers cache rejected dynamic imports by specifier; retry with a new query
   string so a transient network failure recovers without a full page reload. */
export const createRetryLoader = <T>(
  bundle: string,
  load: (specifier: string) => Promise<T>,
) => {
  let pending: Promise<T> | undefined;
  let attempt = 0;
  return () =>
    (pending ??= load(attempt ? `${bundle}?retry=${attempt}` : bundle).catch(
      (error: unknown) => {
        attempt += 1;
        pending = undefined;
        throw error;
      },
    ));
};

/* Restore saved scrollY once enough rows are rendered (or on the final batch). */
export const scrollRestoreTarget = (savedY: number, maxScroll: number, done: boolean) => {
  if (!Number.isFinite(savedY) || savedY <= 0) return null;
  return maxScroll >= savedY || done ? savedY : null;
};
