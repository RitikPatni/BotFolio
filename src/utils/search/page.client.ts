import type { ArchiveFilter } from "../archive.ts";
import { searchSite } from "./pagefind.client.ts";
import { cloneRow, fillSegments } from "./render.client.ts";
import {
  cleanQuery,
  DEBOUNCE_MS,
  isSearchable,
  parseSearchParams,
  parseType,
  resultCount,
  scrollRestoreTarget,
  searchHref,
} from "./search.ts";

const BATCH = 20;
let savedScrollY = 0;

const readHistoryScrollY = () => {
  const y = Number((window.history.state as { scrollY?: unknown } | null)?.scrollY);
  return Number.isFinite(y) && y > 0 ? y : 0;
};

/* The URL is the state. Back and Forward need no popstate listener here: the
   router fetches and swaps the page for every entry that carries its state,
   and init reads the restored URL on astro:page-load. */
const initSearchPage = () => {
  const root = document.querySelector<HTMLElement>("[data-search]");
  if (!root || root.dataset.ready === "true") return;
  root.dataset.ready = "true";

  const find = <T extends Element>(selector: string) => root.querySelector<T>(selector)!;
  const input = find<HTMLInputElement>("[data-search-input]");
  const clear = find<HTMLButtonElement>("[data-search-clear]");
  const status = find<HTMLElement>("[data-search-status]");
  const resultsRegion = find<HTMLElement>("[data-search-results]");
  const list = find<HTMLElement>("[data-search-list]");
  const row = find<HTMLTemplateElement>("[data-search-row]");
  const reloadBtn = root.querySelector<HTMLButtonElement>("[data-search-reload]");
  const pills = [...root.querySelectorAll<HTMLAnchorElement>("[data-search-type]")];
  let { query, type } = parseSearchParams(new URLSearchParams(location.search));
  let timer = 0;
  let latest = 0;
  let restoreY = savedScrollY;
  savedScrollY = 0;

  const restoreSignals = new AbortController();
  const cancelRestore = () => {
    restoreY = 0;
    restoreSignals.abort();
  };
  if (restoreY > 0) {
    for (const event of ["wheel", "touchstart", "keydown", "pointerdown"] as const) {
      window.addEventListener(event, cancelRestore, { once: true, passive: true, signal: restoreSignals.signal });
    }
  }

  const maybeRestoreScroll = (done: boolean) => {
    if (restoreY <= 0) return;
    const maxScroll = document.documentElement.scrollHeight - window.innerHeight;
    const target = scrollRestoreTarget(restoreY, maxScroll, done);
    if (target === null) return;
    restoreY = 0;
    restoreSignals.abort();
    window.scrollTo({ top: target, behavior: "instant" });
  };

  const setState = (state: "empty" | "loading" | "results" | "zero" | "error", message: string) => {
    root.dataset.state = state;
    status.textContent = message;
    if (state === "loading") {
      resultsRegion.setAttribute("aria-busy", "true");
    } else {
      resultsRegion.removeAttribute("aria-busy");
    }
  };

  const run = async () => {
    const ticket = ++latest;
    if (!isSearchable(query)) {
      list.replaceChildren();
      setState("empty", "");
      return;
    }
    if (list.childElementCount === 0) {
      setState("loading", "");
    } else {
      resultsRegion.setAttribute("aria-busy", "true");
    }
    try {
      const found = await searchSite(query, type);
      if (ticket !== latest) return;
      if (!found.total) {
        list.replaceChildren();
        cancelRestore();
        const scope =
          type === "all"
            ? ""
            : ` in ${pills.find((pill) => pill.dataset.searchType === type)?.textContent?.trim()}`;
        setState("zero", `No results for “${query}”${scope}`);
        return;
      }
      /* The first batch replaces the old rows in one go; the rest append below. */
      for (let from = 0; from === 0 || from < found.total; from += BATCH) {
        const hits = await found.load(from, from + BATCH);
        if (ticket !== latest) return;
        const rows = hits.map((hit) => {
          const element = cloneRow(row);
          const time = element.querySelector("time")!;
          time.dateTime = hit.iso;
          time.textContent = hit.meta.date;
          const link = element.querySelector("a")!;
          link.href = hit.href;
          fillSegments(link, hit.title);
          fillSegments(element.querySelector(".listing-note-desc")!, hit.excerpt);
          element.querySelector(".listing-note-meta")!.textContent = hit.meta.label;
          return element;
        });
        if (from > 0) {
          list.append(...rows);
          maybeRestoreScroll(from + BATCH >= found.total);
          continue;
        }
        list.replaceChildren(...rows);
        const scope =
          type === "all"
            ? ""
            : ` in ${pills.find((pill) => pill.dataset.searchType === type)?.textContent?.trim()}`;
        setState("results", `${resultCount(found.total)} for “${query}”${scope}`);
        maybeRestoreScroll(from + BATCH >= found.total);
      }
    } catch {
      if (ticket === latest) {
        list.replaceChildren();
        setState("error", "");
      }
    }
  };

  const syncControls = () => {
    clear.hidden = input.value === "";
    for (const pill of pills) {
      const pillType = parseType(pill.dataset.searchType ?? null);
      const active = pillType === type;
      pill.href = searchHref(query, pillType);
      pill.classList.toggle("is-active", active);
      if (active) pill.setAttribute("aria-current", "page");
      else pill.removeAttribute("aria-current");
    }
  };

  /* Typing rewrites the entry; choosing a type adds one. Both keep the
     router's state object, without which Back would not swap the page. */
  const update = (
    next: { query?: string; type?: ArchiveFilter },
    method: "pushState" | "replaceState",
  ) => {
    cancelRestore();
    restoreSignals.abort();
    query = next.query ?? query;
    type = next.type ?? type;
    window.history[method]({ ...window.history.state }, "", searchHref(query, type));
    syncControls();
    void run();
  };

  const commitInput = () => {
    window.clearTimeout(timer);
    const next = cleanQuery(input.value);
    if (next !== query) update({ query: next }, "replaceState");
  };

  input.addEventListener("input", () => {
    clear.hidden = input.value === "";
    window.clearTimeout(timer);
    timer = window.setTimeout(commitInput, DEBOUNCE_MS);
  });
  find<HTMLFormElement>("form").addEventListener("submit", (event) => {
    event.preventDefault();
    commitInput();
  });
  clear.addEventListener("click", () => {
    input.value = "";
    clear.hidden = true;
    commitInput();
    input.focus();
  });
  reloadBtn?.addEventListener("click", () => {
    window.location.reload();
  });
  for (const pill of pills) {
    pill.addEventListener("click", (event) => {
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      if (pill.hasAttribute("aria-current")) return;
      commitInput();
      update({ type: parseType(pill.dataset.searchType ?? null) }, "pushState");
    });
  }
  /* A pending keystroke must not rewrite the next page's URL. */
  document.addEventListener(
    "astro:before-swap",
    () => {
      window.clearTimeout(timer);
      latest += 1;
      resultsRegion.removeAttribute("aria-busy");
      cancelRestore();
      restoreSignals.abort();
    },
    { once: true },
  );

  input.value = query;
  syncControls();
  void run();
};

/* Now, and after each router visit: init skips a page it already set up. */
export const bindSearchPage = () => {
  savedScrollY = readHistoryScrollY();
  initSearchPage();
  /* Capture saved scrollY synchronously on swap, before scrollend can reset it. */
  document.addEventListener("astro:after-swap", () => {
    savedScrollY = document.querySelector("[data-search]") ? readHistoryScrollY() : 0;
  });
  document.addEventListener("astro:page-load", initSearchPage);
};
