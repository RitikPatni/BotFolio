import { ARCHIVE_FILTERS, type ArchiveFilter } from "../archive.ts";
import { formatDisplayDate } from "../date.ts";

/* Pure search logic: no DOM, so scripts/search.test.mjs runs it under node. */
export const MIN_QUERY_LENGTH = 2;
export const DIALOG_LIMIT = 8;
export const SCAN_BATCH = 24;
export const DEBOUNCE_MS = 150;
export const LOADING_DELAY_MS = 300;
export const SEARCHING_LABEL = "Searching\u2026";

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

export type SearchResultSource = PagefindResultRef & {
  data: () => Promise<PagefindFragment>;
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
const HAS_SYMBOL = /\p{S}/u;
const VOWEL = /[aeiouy]/;
const STEM_SUFFIXES: readonly [string, string][] = [
  ["ational", "ate"], ["tional", "tion"], ["ization", "ize"], ["ation", "ate"],
  ["fulness", ""], ["ousness", ""], ["iveness", ""], ["biliti", "ble"],
  ["ingly", ""], ["edly", ""], ["ably", ""], ["ibly", ""],
  ["alize", ""], ["ize", ""],
  ["ment", ""], ["ness", ""], ["able", ""], ["ible", ""],
  ["ally", ""], ["ily", "y"], ["ly", ""], ["ier", "y"], ["iest", "y"],
  ["er", ""], ["est", ""], ["al", ""], ["ful", ""], ["less", ""], ["ity", ""], ["ive", ""],
];

const normalizeText = (value: string) =>
  value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

const splitCamel = (value: string) =>
  value
    .replace(/(\p{Ll})(\p{Lu})/gu, "$1 $2")
    .replace(/(\p{Lu})(\p{Lu}\p{Ll})/gu, "$1 $2");

const splitAlphaNum = (value: string) =>
  normalizeText(value)
    .split(/[\s\p{P}\p{S}]+/u)
    .filter((token) => HAS_ALNUM.test(token));

const extractWords = (value: string) => {
  const words = new Set<string>();
  for (const raw of value.split(/[\r\n\s]+/)) {
    if (!raw) continue;
    const normalized = normalizeText(raw);
    const symJoined = normalized.replace(/\p{P}+/gu, "");
    if (HAS_ALNUM.test(symJoined)) words.add(symJoined);
    const alnumJoined = normalized.replace(/[\p{P}\p{S}]+/gu, "");
    if (HAS_ALNUM.test(alnumJoined)) words.add(alnumJoined);
    for (const part of normalized.split(/[\s\p{P}\p{S}]+/u)) {
      if (HAS_ALNUM.test(part)) words.add(part);
    }
    for (const part of splitAlphaNum(splitCamel(raw))) {
      words.add(part);
    }
  }
  return [...words];
};

const parseQueryTokens = (query: string) => {
  const tokens: { joined: string; parts: string[] }[] = [];
  for (const raw of query.split(/[\r\n\s]+/)) {
    if (!raw) continue;
    const normalized = normalizeText(raw);
    const symJoined = normalized.replace(/\p{P}+/gu, "");
    if (!HAS_ALNUM.test(symJoined)) continue;
    if (HAS_SYMBOL.test(symJoined)) {
      tokens.push({ joined: symJoined, parts: [symJoined] });
    } else {
      const parts = normalized.split(/[\s\p{P}\p{S}]+/u).filter((token) => HAS_ALNUM.test(token));
      tokens.push({ joined: symJoined, parts: parts.length ? parts : [symJoined] });
    }
  }
  return tokens;
};

const stemWord = (word: string) => {
  let w = word;
  if (w.length <= 3) return w;
  if (w.endsWith("ies") && w.length > 4) w = `${w.slice(0, -3)}y`;
  else if (w.endsWith("sses")) w = w.slice(0, -2);
  else if (w.endsWith("es") && w.length > 4 && /(?:ch|sh|x|z)es$/.test(w)) w = w.slice(0, -2);
  else if (w.endsWith("s") && !w.endsWith("ss") && !w.endsWith("us") && !w.endsWith("is")) {
    w = w.slice(0, -1);
  }

  const stripInflection = (suffix: string) => {
    const base = w.slice(0, -suffix.length);
    if (base.length < 2 || !VOWEL.test(base)) return;
    w = base;
    if (/(?:at|bl|iz)$/.test(w)) w += "e";
    else if (w.length > 3 && /([^aeiouylsz])\1$/.test(w)) w = w.slice(0, -1);
    else if (w.length <= 4 && /^[^aeiouy]*[aeiouy][^aeiouywx]$/.test(w)) w += "e";
  };

  if (w.endsWith("ing")) stripInflection("ing");
  else if (w.endsWith("ied") && w.length > 4) w = `${w.slice(0, -3)}y`;
  else if (w.endsWith("eed")) {
    if (!w.endsWith("ceed") && VOWEL.test(w.slice(0, -3))) w = w.slice(0, -1);
  } else if (w.endsWith("ed")) stripInflection("ed");

  for (const [suffix, replacement] of STEM_SUFFIXES) {
    if (suffix === "er" && w.endsWith("eer")) continue;
    const stemLen = w.length - suffix.length;
    if (w.endsWith(suffix) && stemLen >= 3 && VOWEL.test(w.slice(0, stemLen))) {
      w = `${w.slice(0, stemLen)}${replacement}`;
      break;
    }
  }
  if (w.endsWith("ion") && w.length >= 6 && /[st]ion$/.test(w) && VOWEL.test(w.slice(0, -3))) {
    w = w.slice(0, -3);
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
  const tokens = parseQueryTokens(query);
  if (!tokens.length) return true;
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
  return tokens.every(
    ({ joined, parts }) =>
      candidates.some((word) => wordMatchesTerm(word, joined)) ||
      (parts.length > 1 &&
        parts.every((part) => candidates.some((word) => wordMatchesTerm(word, part)))),
  );
};

/* Pagefind reuses one cached fragment object per page and overwrites its
   locations and excerpt on every data() call. Assign each search a generation
   token so a superseded scan stops starting new batches, and a new search waits
   for any in-flight batch to settle before calling data(). */
let scanGeneration = 0;
let activeBatch: Promise<void> = Promise.resolve();

export const beginSearchScan = () => ++scanGeneration;
export const isCurrentScan = (generation: number) => generation === scanGeneration;

export const runScanBatch = async <T>(
  generation: number,
  run: () => Promise<T>,
): Promise<T | null> => {
  while (true) {
    const pending = activeBatch;
    await pending;
    if (generation !== scanGeneration) return null;
    if (activeBatch === pending) break;
  }
  const promise = run();
  const settled = promise.then(
    () => {},
    () => {},
  );
  activeBatch = settled;
  const result = await promise;
  if (generation !== scanGeneration) return null;
  return result;
};

/* Probe the top DIALOG_LIMIT hits to drop unknown-word prefix fallbacks
   without fetching extra fragments on clean queries, keeping the dialog to
   8 fetches. When every top hit passes, keep the rest lazy; when any fail,
   scan all remaining hits in larger parallel batches so every relevant page
   is returned with an accurate count. */
export const collectRelevantHits = async (
  results: readonly SearchResultSource[],
  query: string,
  initialBatch = DIALOG_LIMIT,
  scanBatch = SCAN_BATCH,
  generation = beginSearchScan(),
) => {
  const content = results.filter(isContentMatch);
  if (!content.length || !isCurrentScan(generation)) {
    return { matched: [] as PagefindFragment[], tail: [] as SearchResultSource[] };
  }
  const firstEnd = Math.min(content.length, initialBatch);
  const firstBatch = await runScanBatch(generation, () =>
    Promise.all(content.slice(0, firstEnd).map((result) => result.data())),
  );
  if (!firstBatch) {
    return { matched: [] as PagefindFragment[], tail: [] as SearchResultSource[] };
  }
  const matched = firstBatch.filter((fragment) => isRelevantHit(fragment, query));
  if (matched.length === firstBatch.length) {
    return { matched, tail: content.slice(firstEnd) };
  }
  for (let start = firstEnd; start < content.length; start += scanBatch) {
    if (!isCurrentScan(generation)) {
      return { matched: [] as PagefindFragment[], tail: [] as SearchResultSource[] };
    }
    const end = Math.min(start + scanBatch, content.length);
    const batch = await runScanBatch(generation, () =>
      Promise.all(content.slice(start, end).map((result) => result.data())),
    );
    if (!batch) {
      return { matched: [] as PagefindFragment[], tail: [] as SearchResultSource[] };
    }
    for (const fragment of batch) {
      if (isRelevantHit(fragment, query)) matched.push(fragment);
    }
  }
  return { matched, tail: [] as SearchResultSource[] };
};

export type RetryLoader<T> = (() => Promise<T>) & {
  invalidate: (failed?: T) => void;
};

/* Browsers cache rejected dynamic imports by specifier; retry with a new query
   string so a transient network failure recovers without a full page reload.
   Callers can also invalidate a cached instance after a post-load failure. */
export const createRetryLoader = <T>(
  bundle: string,
  load: (specifier: string) => Promise<T>,
): RetryLoader<T> => {
  let pending: Promise<T> | undefined;
  let current: T | undefined;
  let attempt = 0;

  const loader = (() => {
    if (!pending) {
      const promise = load(attempt ? `${bundle}?retry=${attempt}` : bundle).then(
        (value) => {
          if (pending === promise) current = value;
          return value;
        },
        (error: unknown) => {
          if (pending === promise) {
            attempt += 1;
            pending = undefined;
            current = undefined;
          }
          throw error;
        },
      );
      pending = promise;
    }
    return pending;
  }) as RetryLoader<T>;

  loader.invalidate = (failed?: T) => {
    if (failed !== undefined && current !== failed) return;
    if (pending === undefined && current === undefined) return;
    attempt += 1;
    pending = undefined;
    current = undefined;
  };

  return loader;
};

/* Restore saved scrollY once enough rows are rendered (or on the final batch). */
export const scrollRestoreTarget = (savedY: number, maxScroll: number, done: boolean) => {
  if (!Number.isFinite(savedY) || savedY <= 0) return null;
  return maxScroll >= savedY || done ? savedY : null;
};

export type DelayedLoadingOptions = {
  delayMs?: number;
  setTimer?: (callback: () => void, ms: number) => number;
  clearTimer?: (id: number) => void;
  onChange: (visible: boolean) => void;
};

export type DelayedLoading = {
  arm: (ticket: number) => void;
  settle: (ticket: number, options?: { notify?: boolean }) => boolean;
  cancel: (options?: { keepVisible?: boolean; notify?: boolean }) => void;
  isVisible: () => boolean;
};

/* Delay the "Searching…" indicator so fast results never flash it, announce it
   at most once per slow wait, and prevent stale tickets from clearing or
   re-showing it. */
export const createDelayedLoading = ({
  delayMs = LOADING_DELAY_MS,
  setTimer = (callback, ms) => Number(globalThis.setTimeout(callback, ms)),
  clearTimer = (id) => globalThis.clearTimeout(id),
  onChange,
}: DelayedLoadingOptions): DelayedLoading => {
  let delayTimer = 0;
  let armedTicket = 0;
  let visible = false;

  const stopTimer = () => {
    if (!delayTimer) return;
    clearTimer(delayTimer);
    delayTimer = 0;
  };

  return {
    arm(ticket: number) {
      stopTimer();
      armedTicket = ticket;
      if (visible) return;
      delayTimer = setTimer(() => {
        delayTimer = 0;
        if (armedTicket !== ticket || visible) return;
        visible = true;
        onChange(true);
      }, delayMs);
    },
    settle(ticket: number, { notify = true } = {}) {
      if (ticket !== armedTicket) return false;
      stopTimer();
      armedTicket = 0;
      if (visible) {
        visible = false;
        if (notify) onChange(false);
      }
      return true;
    },
    cancel({ keepVisible = false, notify = true } = {}) {
      stopTimer();
      armedTicket = 0;
      if (!keepVisible && visible) {
        visible = false;
        if (notify) onChange(false);
      }
    },
    isVisible: () => visible,
  };
};
