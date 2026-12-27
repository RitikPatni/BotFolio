const LIBRARY_VALID_LANGS = new Set(["all", "en", "hi"]);
const LIBRARY_INITIAL_NOTES = 6;

export function readLibraryFilterState(url) {
  const params = url.searchParams;
  const rawLang = params.get("lang") || "all";
  return {
    lang: LIBRARY_VALID_LANGS.has(rawLang) ? rawLang : "all",
    highlights: params.get("highlights") === "1",
    notesAll: params.get("notes") === "all",
  };
}

export function buildLibraryFilterUrl(state, origin) {
  const url = new URL("/library", origin);
  if (state.lang !== "all") url.searchParams.set("lang", state.lang);
  if (state.highlights) url.searchParams.set("highlights", "1");
  if (state.notesAll) url.searchParams.set("notes", "all");
  return url.pathname + url.search;
}

export function syncLibraryFilterOnDocument(doc, url, options = {}) {
  const root = doc.querySelector("[data-library-root]");
  if (!root) return 0;

  const state = readLibraryFilterState(url);
  const rows = [...root.querySelectorAll("[data-book-row]")];
  const yearGroups = [...root.querySelectorAll("[data-book-year]")];
  const emptyBox = root.querySelector("[data-library-empty]");
  const statusEl = root.querySelector("[data-library-status]");
  const langPills = [...root.querySelectorAll("[data-lang-filter]")];
  const hlPill = root.querySelector("[data-highlights-filter]");
  const noteRows = [...root.querySelectorAll("[data-note-row]")];
  const notesToggleWrap = root.querySelector("[data-notes-toggle-wrap]");
  const notesToggleBtn = root.querySelector("[data-notes-toggle]");

  let visibleCount = 0;
  for (const row of rows) {
    const matchesLang =
      state.lang === "all" ||
      (state.lang === "en" && row.dataset.bookLang === "english") ||
      (state.lang === "hi" && row.dataset.bookLang === "hindi");
    const matchesHl =
      !state.highlights || row.dataset.bookHasHighlights === "true";
    const visible = matchesLang && matchesHl;
    row.hidden = !visible;
    if (visible) visibleCount += 1;
  }

  for (const group of yearGroups) {
    const count = group.querySelectorAll("[data-book-row]:not([hidden])").length;
    group.hidden = count === 0;
    const countEl = group.querySelector("[data-year-count]");
    if (countEl) {
      countEl.textContent = `${count} ${count === 1 ? "book" : "books"}`;
    }
  }

  if (emptyBox) emptyBox.hidden = visibleCount > 0;

  for (const pill of langPills) {
    const active = pill.dataset.langFilter === state.lang;
    pill.classList.toggle("is-active", active);
    if (active) pill.setAttribute("aria-current", "true");
    else pill.removeAttribute("aria-current");
    pill.href = buildLibraryFilterUrl(
      { ...state, lang: pill.dataset.langFilter || "all" },
      url.origin,
    );
  }

  if (hlPill) {
    hlPill.classList.toggle("is-active", state.highlights);
    if (state.highlights) hlPill.setAttribute("aria-current", "true");
    else hlPill.removeAttribute("aria-current");
    hlPill.href = buildLibraryFilterUrl(
      { ...state, highlights: !state.highlights },
      url.origin,
    );
  }

  if (noteRows.length > LIBRARY_INITIAL_NOTES) {
    noteRows.forEach((row, index) => {
      row.hidden = !state.notesAll && index >= LIBRARY_INITIAL_NOTES;
    });
    if (notesToggleWrap) notesToggleWrap.hidden = state.notesAll;
    if (notesToggleBtn) {
      notesToggleBtn.href = buildLibraryFilterUrl(
        { ...state, notesAll: true },
        url.origin,
      );
    }
  }

  if (options.announce && statusEl) {
    statusEl.textContent = `Showing ${visibleCount} ${visibleCount === 1 ? "book" : "books"}.`;
  }

  return visibleCount;
}
