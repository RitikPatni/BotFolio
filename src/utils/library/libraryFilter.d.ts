export interface LibraryFilterState {
  lang: string;
  highlights: boolean;
  notesAll: boolean;
}

export interface SyncLibraryFilterOptions {
  announce?: boolean;
}

export function readLibraryFilterState(url: URL): LibraryFilterState;
export function buildLibraryFilterUrl(
  state: LibraryFilterState,
  origin: string,
): string;
export function syncLibraryFilterOnDocument(
  doc: Document,
  url: URL,
  options?: SyncLibraryFilterOptions,
): number;
