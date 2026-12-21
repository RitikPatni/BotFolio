import type { ArchiveFilter } from "../archive.ts";
import {
  beginSearchScan,
  collectRelevantHits,
  createRetryLoader,
  DIALOG_LIMIT,
  isCurrentScan,
  runScanBatch,
  SCAN_BATCH,
  toSearchHit,
  type PagefindFragment,
  type SearchHit,
  type SearchResultSource,
} from "./search.ts";

type Pagefind = {
  options: (options: { excerptLength: number; noWorker?: boolean }) => Promise<void>;
  init: () => Promise<void>;
  destroy?: () => Promise<void>;
  search: (
    query: string,
    options: { filters?: { type: string } },
  ) => Promise<{ results: SearchResultSource[] }>;
};

/* Written by the pagefind CLI after astro build, so Vite must not resolve it.
   Under astro dev the file is missing and callers show their error state. */
const BUNDLE = "/pagefind/pagefind.js";
const PAGEFIND_ASSET = /(?:^|\/\/[^/]+)\/pagefind\//;

let activeInstance: Pagefind | undefined;
let fetchMonitored = false;
const failedInstances = new WeakSet<Pagefind>();

const isPagefindAsset = (input: RequestInfo | URL) => {
  const raw = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  return PAGEFIND_ASSET.test(raw);
};

/* Pagefind swallows index/filter chunk fetch errors internally and returns
   empty results. Run without the worker and observe /pagefind/ fetches so
   any failed asset puts the UI into its error state and retries cleanly. */
const installFetchMonitor = () => {
  if (fetchMonitored || typeof globalThis.fetch !== "function") return;
  fetchMonitored = true;
  const host = globalThis as { fetch: typeof fetch };
  const originalFetch = host.fetch.bind(globalThis);
  host.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
    if (!isPagefindAsset(input)) return originalFetch(input, init);
    const owner = activeInstance;
    return originalFetch(input, init).then(
      (response) => {
        if (!response.ok && owner) failedInstances.add(owner);
        return response;
      },
      (error: unknown) => {
        if (owner) failedInstances.add(owner);
        throw error;
      },
    );
  }) as typeof fetch;
};

export const loadPagefind = createRetryLoader<Pagefind>(BUNDLE, async (specifier) => {
  installFetchMonitor();
  const pagefind = (await import(/* @vite-ignore */ specifier)) as Pagefind;
  activeInstance = pagefind;
  try {
    await pagefind.options({ excerptLength: 28, noWorker: true });
    await pagefind.init();
  } catch (error) {
    await pagefind.destroy?.().catch(() => {});
    throw error;
  }
  return pagefind;
});

const discardPagefind = (pagefind: Pagefind) => {
  loadPagefind.invalidate(pagefind);
  void pagefind.destroy?.().catch(() => {});
};

export const searchSite = async (query: string, type: ArchiveFilter) => {
  const generation = beginSearchScan();
  const pagefind = await loadPagefind();
  if (!isCurrentScan(generation)) {
    return { total: 0, load: async () => [] };
  }
  let matched: PagefindFragment[];
  let tail: SearchResultSource[];
  try {
    const { results: raw } = await pagefind.search(query, type === "all" ? {} : { filters: { type } });
    if (failedInstances.has(pagefind)) {
      throw new Error("Pagefind asset load failed");
    }
    if (!isCurrentScan(generation)) {
      return { total: 0, load: async () => [] };
    }
    ({ matched, tail } = await collectRelevantHits(raw, query, DIALOG_LIMIT, SCAN_BATCH, generation));
    if (failedInstances.has(pagefind)) {
      throw new Error("Pagefind fragment load failed");
    }
  } catch (error) {
    discardPagefind(pagefind);
    throw error;
  }
  if (!isCurrentScan(generation)) {
    return { total: 0, load: async () => [] };
  }
  const matchedHits = matched.map((fragment) => toSearchHit(fragment, query));
  const total = matchedHits.length + tail.length;
  if (!total) {
    return { total: 0, load: async () => [] };
  }
  return {
    total,
    /* Each result is one small file: callers ask only for the rows they show. */
    load: async (from: number, to: number) => {
      if (!isCurrentScan(generation)) return [];
      const end = Math.min(to, total);
      const hits: SearchHit[] = [];
      const matchedEnd = Math.min(end, matchedHits.length);
      for (let i = from; i < matchedEnd; i += 1) {
        hits.push(matchedHits[i]);
      }
      const tailStart = Math.max(from, matchedHits.length);
      if (tailStart < end) {
        try {
          const tailFragments = await runScanBatch(generation, () =>
            Promise.all(
              tail.slice(tailStart - matchedHits.length, end - matchedHits.length).map((ref) => ref.data()),
            ),
          );
          if (failedInstances.has(pagefind)) {
            throw new Error("Pagefind fragment load failed");
          }
          if (!tailFragments) return [];
          for (const fragment of tailFragments) {
            hits.push(toSearchHit(fragment, query));
          }
        } catch (error) {
          discardPagefind(pagefind);
          throw error;
        }
      }
      return hits;
    },
  };
};
