import type { ArchiveFilter } from "../archive.ts";
import {
  isContentMatch,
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
let loading: Promise<Pagefind> | undefined;

export const loadPagefind = () =>
  (loading ??= (async () => {
    const pagefind = (await import(/* @vite-ignore */ BUNDLE)) as Pagefind;
    await pagefind.options({ excerptLength: 28 });
    await pagefind.init();
    return pagefind;
  })().catch((error: unknown) => {
    loading = undefined; // the next search tries again
    throw error;
  }));

export const searchSite = async (query: string, type: ArchiveFilter) => {
  const pagefind = await loadPagefind();
  const { results: raw } = await pagefind.search(query, type === "all" ? {} : { filters: { type } });
  const results = raw.filter(isContentMatch);
  return {
    total: results.length,
    /* Each result is one small file: callers ask only for the rows they show. */
    load: (from: number, to: number) =>
      Promise.all(
        results.slice(from, to).map(async (result) => toSearchHit(await result.data(), query)),
      ),
  };
};
