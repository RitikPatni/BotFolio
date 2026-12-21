type KeyPress = Pick<KeyboardEvent, "metaKey" | "ctrlKey" | "altKey" | "shiftKey"> & {
  key?: string;
};

export const isApplePlatform = (userAgent: string) => /mac|iphone|ipad/i.test(userAgent);

/* Cmd on Apple, Ctrl elsewhere: Ctrl+K on a Mac deletes to the end of the line. */
export const isSearchShortcut = (event: KeyPress, apple: boolean) =>
  event.key?.toLowerCase() === "k" &&
  !event.altKey &&
  !event.shiftKey &&
  (apple ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey);
