import css from "../../components/search/_dialog.scss?inline";
import { acquireScrollLock, releaseScrollLock } from "../layout/scrollLock.client";
import { loadPagefind, searchSite } from "./pagefind.client.ts";
import { cloneRow, fillSegments } from "./render.client.ts";
import {
  cleanQuery,
  createDelayedLoading,
  DEBOUNCE_MS,
  DIALOG_LIMIT,
  isSearchable,
  moveSelection,
  resultCount,
  searchHref,
  SEARCHING_LABEL,
  type SearchHit,
} from "./search.ts";

/* Static markup, no page or visitor data. type="text": a search input may not
   take role="combobox", and its native Esc clears the field before closing. */
const MARKUP = `
<dialog class="search-dialog" aria-label="Search">
  <form role="search" action="/search">
    <div class="search-field">
      <svg class="search-field__icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true" focusable="false"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>
      <input class="search-field__input" name="q" type="text" role="combobox" placeholder="Search by word or title" aria-label="Search" aria-autocomplete="list" aria-expanded="false" aria-controls="search-options" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="search" autofocus>
      <button class="search-field__clear" type="button" aria-label="Clear search" hidden><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true" focusable="false"><path d="M18 6 6 18M6 6l12 12"/></svg></button>
    </div>
  </form>
  <p class="search-dialog__status visually-hidden" role="status"></p>
  <div class="search-dialog__list" id="search-options" role="listbox" aria-label="Results" hidden></div>
  <div class="search-dialog__foot">
    <span class="search-dialog__hint search-dialog__hint--desktop"><kbd class="search-kbd" aria-label="Up">↑</kbd><kbd class="search-kbd" aria-label="Down">↓</kbd> Navigate</span>
    <span class="search-dialog__hint search-dialog__hint--desktop"><kbd class="search-kbd">Enter</kbd> Open</span>
    <button class="search-dialog__hint search-dialog__close" type="button"><kbd class="search-kbd">Esc</kbd> Close</button>
    <a class="search-dialog__all" href="/search" hidden><span></span> <span aria-hidden="true">→</span></a>
  </div>
</dialog>
<template><a class="search-option" role="option" tabindex="-1" aria-selected="false"><span class="search-option__title"></span><span class="search-option__meta"></span><span class="search-option__excerpt"></span></a></template>`;

/* On document, not in <head>: ClientRouter replaces the head on every page. */
const sheet = new CSSStyleSheet();
sheet.replaceSync(css);
document.adoptedStyleSheets.push(sheet);

const SEARCH_LOCK_ID = "search-dialog";
const MOBILE_NAV_CLOSE_EVENT = "rp:close-mobile-nav";

const createDialog = () => {
  const source = document.createElement("template");
  source.innerHTML = MARKUP;
  const find = <T extends Element>(selector: string) => source.content.querySelector<T>(selector)!;
  const dialog = find<HTMLDialogElement>("dialog");
  const input = find<HTMLInputElement>("input");
  const clear = find<HTMLButtonElement>(".search-field__clear");
  const status = find<HTMLElement>('[role="status"]');
  const list = find<HTMLElement>('[role="listbox"]');
  const all = find<HTMLAnchorElement>(".search-dialog__all");
  const row = find<HTMLTemplateElement>("template");
  let options: HTMLAnchorElement[] = [];
  let active = -1;
  let shownQuery = "";
  let shownMessage = "";
  let timer = 0;
  let latest = 0;
  let opener: HTMLElement | null = null;
  let navigating = false;

  const restoreStatus = () => {
    if (options.length > 0) {
      status.textContent = "";
      status.classList.add("visually-hidden");
      return;
    }
    status.textContent = shownMessage;
    status.classList.toggle("visually-hidden", !shownMessage);
  };

  const loading = createDelayedLoading({
    onChange: (isLoading) => {
      if (isLoading) {
        if (!dialog.open || !dialog.isConnected) {
          loading.cancel({ notify: false });
          return;
        }
        status.textContent = SEARCHING_LABEL;
        status.classList.remove("visually-hidden");
      } else {
        restoreStatus();
      }
    },
  });

  const clearStatusImmediately = () => {
    status.textContent = "";
    status.classList.add("visually-hidden");
  };

  const cancelSearch = () => {
    window.clearTimeout(timer);
    timer = 0;
    latest += 1;
    const wasLoading = loading.isVisible();
    loading.cancel({ notify: false });
    if (wasLoading) {
      clearStatusImmediately();
      if (options.length === 0) {
        shownQuery = "";
        shownMessage = "";
      }
    }
  };

  const select = (index: number) => {
    options[active]?.setAttribute("aria-selected", "false");
    active = index;
    const option = options[index];
    if (!option) {
      input.removeAttribute("aria-activedescendant");
      return;
    }
    option.setAttribute("aria-selected", "true");
    option.scrollIntoView({ block: "nearest", behavior: "instant" });
    input.setAttribute("aria-activedescendant", option.id);
  };

  /* The count is spoken only; the footer link already shows it. */
  const show = (hits: SearchHit[], message: string, query = "", total = 0) => {
    loading.cancel({ notify: false });
    select(-1);
    shownQuery = query;
    shownMessage = message;
    options = hits.map((hit, index) => {
      const option = cloneRow(row) as HTMLAnchorElement;
      option.id = `search-option-${index}`;
      option.href = hit.href;
      fillSegments(option.children[0], hit.title);
      option.children[1].textContent = `${hit.meta.date}, ${hit.meta.label}`;
      fillSegments(option.children[2], hit.excerpt);
      return option;
    });
    list.replaceChildren(...options);
    list.scrollTop = 0;
    list.hidden = options.length === 0;
    input.setAttribute("aria-expanded", String(options.length > 0));
    status.textContent = message;
    status.classList.toggle("visually-hidden", options.length > 0 || !message);
    all.hidden = options.length === 0;
    all.href = searchHref(query);
    all.children[0].textContent = `See all ${resultCount(total)}`;
  };

  const run = async () => {
    if (!dialog.open || !dialog.isConnected) return;
    const query = cleanQuery(input.value);
    const ticket = ++latest;
    if (!isSearchable(query)) return show([], "");
    loading.arm(ticket);
    try {
      const found = await searchSite(query, "all");
      const hits = await found.load(0, DIALOG_LIMIT);
      if (ticket !== latest) return;
      if (!dialog.open || !dialog.isConnected || cleanQuery(input.value) !== query) {
        loading.settle(ticket);
        return;
      }
      loading.settle(ticket, { notify: false });
      show(hits, found.total ? resultCount(found.total) : `No results for “${query}”`, query, found.total);
    } catch {
      if (ticket !== latest) return;
      if (!dialog.open || !dialog.isConnected || cleanQuery(input.value) !== query) {
        loading.settle(ticket);
        return;
      }
      loading.settle(ticket, { notify: false });
      show([], "Search could not load. Press Enter to open the search page.");
    }
  };

  const leave = () => {
    cancelSearch();
    navigating = true;
    dialog.close();
  };

  input.addEventListener("input", () => {
    clear.hidden = input.value === "";
    const query = cleanQuery(input.value);
    window.clearTimeout(timer);
    timer = 0;
    latest += 1;
    if (!query) {
      show([], "");
      return;
    }
    if (!isSearchable(query)) {
      const wasLoading = loading.isVisible();
      loading.cancel({ notify: false });
      if (wasLoading) clearStatusImmediately();
      select(-1);
      timer = window.setTimeout(run, DEBOUNCE_MS);
      return;
    }
    if (query === shownQuery) {
      loading.cancel();
      return;
    }
    loading.cancel({ keepVisible: true });
    select(-1);
    timer = window.setTimeout(run, DEBOUNCE_MS);
  });
  input.addEventListener("keydown", (event) => {
    if (event.isComposing) return;
    const isCurrent = cleanQuery(input.value) === shownQuery;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (!isCurrent) return;
      select(moveSelection(active, event.key === "ArrowDown" ? 1 : -1, options.length));
    } else if (event.key === "Enter") {
      const option = isCurrent ? options[active] : undefined;
      if (option) {
        event.preventDefault();
        if (event.metaKey || event.ctrlKey) {
          window.open(option.href, "_blank", "noopener");
        } else {
          option.click();
        }
      } else if (event.metaKey || event.ctrlKey) {
        event.preventDefault();
        const query = cleanQuery(input.value);
        if (query) window.open(searchHref(query), "_blank", "noopener");
      }
    }
  });
  clear.addEventListener("click", () => {
    input.value = "";
    clear.hidden = true;
    window.clearTimeout(timer);
    latest += 1;
    show([], "");
    input.focus();
  });
  find<HTMLElement>("form").addEventListener("submit", (event) => {
    const query = cleanQuery(input.value);
    if (!query) {
      event.preventDefault();
      return;
    }
    input.value = query;
    leave();
  });
  find<HTMLElement>(".search-dialog__close").addEventListener("click", () => {
    cancelSearch();
    dialog.close();
  });

  /* A drag that starts inside and ends on the backdrop is not a dismissal. */
  let pressedBackdrop = false;
  dialog.addEventListener("pointerdown", (event) => {
    pressedBackdrop = event.target === dialog;
  });
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog && pressedBackdrop) {
      cancelSearch();
      return dialog.close();
    }
    const link = event.target instanceof Element && event.target.closest("a");
    if (link && !(event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)) leave();
  });

  /* iOS keeps 100dvh under the keyboard; the visual viewport is what's left. */
  const fitViewport = () =>
    dialog.style.setProperty("--search-viewport", `${window.visualViewport?.height ?? window.innerHeight}px`);
  const onBackOrRestore = () => {
    cancelSearch();
    if (dialog.open) leave();
  };
  const onPageShow = (event: PageTransitionEvent) => {
    if (event.persisted) {
      cancelSearch();
      if (dialog.open) leave();
    }
  };
  const onBeforeSwap = () => {
    cancelSearch();
    if (dialog.open) leave();
  };
  dialog.addEventListener("cancel", cancelSearch);
  dialog.addEventListener("close", () => {
    cancelSearch();
    window.visualViewport?.removeEventListener("resize", fitViewport);
    window.removeEventListener("resize", fitViewport);
    window.removeEventListener("popstate", onBackOrRestore);
    window.removeEventListener("pageshow", onPageShow);
    document.removeEventListener("astro:before-swap", onBeforeSwap);
    const shouldRestoreScroll = !navigating;
    releaseScrollLock(SEARCH_LOCK_ID, { restoreScroll: shouldRestoreScroll });
    if (!navigating && opener?.isConnected) {
      opener.focus({ preventScroll: true });
    }
    navigating = false;
    opener = null;
  });

  return () => {
    opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    navigating = false;
    fitViewport();
    window.visualViewport?.addEventListener("resize", fitViewport);
    window.addEventListener("resize", fitViewport, { passive: true });
    window.addEventListener("popstate", onBackOrRestore);
    window.addEventListener("pageshow", onPageShow);
    document.addEventListener("astro:before-swap", onBeforeSwap);
    if (!dialog.isConnected) document.querySelector("[data-page-shell]")!.append(dialog);
    acquireScrollLock(SEARCH_LOCK_ID, { root: dialog });
    document.dispatchEvent(new CustomEvent(MOBILE_NAV_CLOSE_EVENT));
    dialog.showModal();
    input.select();
    const query = cleanQuery(input.value);
    if (isSearchable(query) && query !== shownQuery) {
      show([], "");
      void run();
    } else {
      /* Warm the index while the visitor types. */
      loadPagefind().catch(() => {});
    }
  };
};

let open: (() => void) | undefined;

/* The dialog leaves with the page's <body>; the next page builds its own. */
document.addEventListener("astro:before-swap", () => {
  releaseScrollLock(SEARCH_LOCK_ID, { restoreScroll: false });
  open = undefined;
});

/* Instant open and close (0ms) per approved spec §6 & motion sheet §5. */
export const openSearchDialog = () => {
  const current = document.querySelector<HTMLDialogElement>(".search-dialog[open]");
  if (current) {
    current.querySelector("input")?.select();
    return;
  }
  open ??= createDialog();
  open();
};
