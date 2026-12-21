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
  return params.size ? `/search?${params}` : "/search";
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
