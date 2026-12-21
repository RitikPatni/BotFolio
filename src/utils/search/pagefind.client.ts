import type { ArchiveFilter } from "../archive.ts";
import {
  createRetryLoader,
  DIALOG_LIMIT,
  isContentMatch,
  isRelevantHit,
  toSearchHit,
  type PagefindFragment,
  type PagefindResultRef,
} from "./search.ts";

type PagefindResult = PagefindResultRef & {
  data: () => Promise<PagefindFragment>;
};

type Pagefind = {
  options: (options: { excerptLength: number }) => Promise<void>;
  init: () => Promise<void>;
  search: (
    query: string,
    options: { filters?: { type: string } },
  ) => Promise<{ results: PagefindResult[] }>;
};

/* Written by the pagefind CLI after astro build, so Vite must not resolve it.
   Under astro dev the file is missing and callers show their error state. */
const BUNDLE = "/pagefind/pagefind.js";

export const loadPagefind = createRetryLoader<Pagefind>(BUNDLE, async (specifier) => {
  const pagefind = (await import(/* @vite-ignore */ specifier)) as Pagefind;
  await pagefind.options({ excerptLength: 28 });
  await pagefind.init();
  return pagefind;
});

export const searchSite = async (query: string, type: ArchiveFilter) => {
  const pagefind = await loadPagefind();
  const { results: raw } = await pagefind.search(query, type === "all" ? {} : { filters: { type } });
  const content = raw.filter(isContentMatch);
  if (!content.length) {
    return { total: 0, load: async () => [] };
  }
  /* Probe the top hits to drop unknown-word prefix fallbacks without fetching
     every fragment on broad queries; callers immediately need these rows too. */
  const head = await Promise.all(content.slice(0, DIALOG_LIMIT).map((result) => result.data()));
  const matchedHead = head.filter((fragment) => isRelevantHit(fragment, query));
  if (!matchedHead.length) {
    return { total: 0, load: async () => [] };
  }
  const tail = content.slice(DIALOG_LIMIT);
  const total = matchedHead.length + tail.length;
  return {
    total,
    /* Each result is one small file: callers ask only for the rows they show. */
    load: (from: number, to: number) => {
      const end = Math.min(to, total);
      const tasks: Promise<PagefindFragment>[] = [];
      for (let i = from; i < end; i += 1) {
        tasks.push(
          i < matchedHead.length
            ? Promise.resolve(matchedHead[i])
            : tail[i - matchedHead.length].data(),
        );
      }
      return Promise.all(tasks.map(async (task) => toSearchHit(await task, query)));
    },
  };
};
