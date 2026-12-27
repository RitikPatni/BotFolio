import { isoDate, toDate } from "./date.ts";
import { slugOf } from "./slug.ts";

export const ARCHIVE_FILTERS = ["all", "blog", "newsletter", "library"] as const;
export type ArchiveFilter = (typeof ARCHIVE_FILTERS)[number];
export const ARCHIVE_FILTER_LABELS: Record<ArchiveFilter, string> = {
  all: "All",
  blog: "Notes",
  newsletter: "Newsletter",
  library: "Library",
};

/* The part of a collection entry the archive reads, so this file never needs
   astro:content and runs under plain node in scripts/archive.test.mjs. */
export type SourceEntry = {
  id: string;
  data: { title: string; date: Date; draft: boolean; tags: readonly string[] };
};
export type SourceCollection = "blog" | "newsletter" | "books" | "highlights";

export type ArchiveEntry = {
  title: string;
  href: string;
  date: Date;
  filter: Exclude<ArchiveFilter, "all">;
  label: "Blog" | "Reading list" | "Newsletter" | "Book" | "Highlight";
};

const blogLabel = (tags: readonly string[]) =>
  tags.includes("reading") ? "Reading list" : "Blog";

const SOURCES: Record<
  SourceCollection,
  {
    base: string;
    filter: ArchiveEntry["filter"];
    label: (tags: readonly string[]) => ArchiveEntry["label"];
  }
> = {
  blog: { base: "/blog", filter: "blog", label: blogLabel },
  newsletter: { base: "/newsletter", filter: "newsletter", label: () => "Newsletter" },
  books: { base: "/library/books", filter: "library", label: () => "Book" },
  highlights: { base: "/library/highlights", filter: "library", label: () => "Highlight" },
};

/* Newest UTC day first. Import days share one date across dozens of entries, so
   ties read by title, then by label (a book before its highlights). */
const byNewest = (a: ArchiveEntry, b: ArchiveEntry) =>
  isoDate(b.date).localeCompare(isoDate(a.date)) ||
  a.title.localeCompare(b.title, "en") ||
  a.label.localeCompare(b.label, "en");

export const toArchiveEntry = (name: SourceCollection, entry: SourceEntry): ArchiveEntry => {
  const { base, filter, label } = SOURCES[name];
  return {
    title: entry.data.title,
    href: `${base}/${slugOf(entry)}`,
    date: entry.data.date,
    filter,
    label: label(entry.data.tags),
  };
};

export const buildArchive = (
  collections: Record<SourceCollection, readonly SourceEntry[]>,
): ArchiveEntry[] =>
  (Object.keys(SOURCES) as SourceCollection[])
    .flatMap((name) =>
      collections[name]
        .filter(({ data }) => !data.draft)
        .map((entry) => toArchiveEntry(name, entry)),
    )
    .sort(byNewest);

export const countByFilter = (entries: readonly ArchiveEntry[]) =>
  Object.fromEntries(
    ARCHIVE_FILTERS.map((filter) => [
      filter,
      entries.filter((entry) => filter === "all" || entry.filter === filter).length,
    ]),
  ) as Record<ArchiveFilter, number>;

const yearOf = (entry: ArchiveEntry) => toDate(entry.date).getUTCFullYear();

/* Expects buildArchive's order, so years come out newest first. */
export const groupByYear = (entries: readonly ArchiveEntry[]) =>
  [...new Set(entries.map(yearOf))].map((year) => {
    const inYear = entries.filter((entry) => yearOf(entry) === year);
    return { year, entries: inYear, counts: countByFilter(inYear) };
  });

export const entryCount = (n: number) => `${n} ${n === 1 ? "entry" : "entries"}`;
