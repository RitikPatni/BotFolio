import { bindPostTitleGlide } from "./postTitleGlide.client";
import { bindBookCoverGlide } from "./bookCoverGlide.client";
import { acquireScrollLock, releaseScrollLock } from "./scrollLock.client";

const storageKey = "rp-theme";

const readStoredTheme = (): "light" | "dark" | null => {
  try {
    const saved = localStorage.getItem(storageKey);
    return saved === "light" || saved === "dark" ? saved : null;
  } catch {
    return null;
  }
};

/* Mirrors the theme-color metas in BaseLayout.astro (--color-bg in each theme). */
const THEME_COLORS = { light: "#F5EFE8", dark: "#11150F" } as const;

const applyTheme = (theme: "light" | "dark") => {
  document.documentElement.setAttribute("data-theme", theme);
  document
    .querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')
    .forEach((meta) => meta.setAttribute("content", THEME_COLORS[theme]));
  const darkMedia = theme === "dark" ? "all" : "not all";
  document
    .querySelectorAll<HTMLSourceElement>("picture source[data-theme-dark-source]")
    .forEach((source) => source.setAttribute("media", darkMedia));
};

/* Atomic flip: suspend transitions for two frames so surfaces and text swap together. */
const flipTheme = (theme: "light" | "dark") => {
  const root = document.documentElement;
  root.setAttribute("data-theme-switching", "");
  applyTheme(theme);
  getComputedStyle(root).color;
  window.requestAnimationFrame(() =>
    window.requestAnimationFrame(() =>
      root.removeAttribute("data-theme-switching"),
    ),
  );
};

const systemThemeQuery = (): MediaQueryList | null =>
  typeof window.matchMedia === "function"
    ? window.matchMedia("(prefers-color-scheme: dark)")
    : null;

const reducedMotionQuery = (): MediaQueryList | null =>
  typeof window.matchMedia === "function"
    ? window.matchMedia("(prefers-reduced-motion: reduce)")
    : null;

/* Resolution order (mirrors inline pre-paint script in BaseLayout.astro):
   stored choice -> system preference -> light. */
const resolveTheme = (): "light" | "dark" =>
  readStoredTheme() ?? (systemThemeQuery()?.matches ? "dark" : "light");

const applyResolvedTheme = () => {
  applyTheme(resolveTheme());
};

let systemThemeBound = false;
const bindSystemTheme = () => {
  const query = systemThemeQuery();

  if (systemThemeBound || !query) {
    return;
  }

  systemThemeBound = true;
  query.addEventListener("change", (event) => {
    if (readStoredTheme()) {
      return;
    }

    flipTheme(event.matches ? "dark" : "light");
    const toggleButton = document.getElementById("themeToggle");
    if (toggleButton instanceof HTMLButtonElement) {
      syncThemeToggle(toggleButton);
    }
  });
};

const syncThemeToggle = (toggleButton: HTMLButtonElement) => {
  const isLight = document.documentElement.getAttribute("data-theme") === "light";

  toggleButton.setAttribute(
    "aria-label",
    isLight ? "Switch to dark theme" : "Switch to light theme",
  );
  toggleButton.setAttribute(
    "title",
    isLight ? "Switch to dark theme" : "Switch to light theme",
  );
};

const bindThemeToggle = () => {
  const toggleButton = document.getElementById("themeToggle");

  if (!(toggleButton instanceof HTMLButtonElement)) {
    return;
  }

  syncThemeToggle(toggleButton);

  if (toggleButton.dataset.jsBound === "true") {
    return;
  }

  toggleButton.dataset.jsBound = "true";
  toggleButton.addEventListener("click", () => {
    const current =
      document.documentElement.getAttribute("data-theme") === "light"
        ? "light"
        : "dark";
    const next = current === "light" ? "dark" : "light";

    flipTheme(next);
    syncThemeToggle(toggleButton);

    try {
      localStorage.setItem(storageKey, next);
    } catch {
      // Ignore storage write issues; theme still applies for the session.
    }
  });
};

/* Global input modality & motion-instant guard (docs/redesign/motion.md):
   pointer taps/clicks animate; keyboard activation, reduced motion, and
   browser edge-swipe Back/Forward (hasUAVisualTransition) stay instant (0ms). */
let lastInputModality: "pointer" | "keyboard" = "pointer";
let hasUAVisualTransition = false;
let motionHooksBound = false;

const MODIFIER_KEYS = new Set(["Shift", "Control", "Alt", "Meta"]);

const bindMotionModality = () => {
  if (motionHooksBound) return;
  motionHooksBound = true;

  document.addEventListener(
    "pointerdown",
    () => {
      lastInputModality = "pointer";
      document.documentElement.dataset.inputModality = "pointer";
    },
    true,
  );

  document.addEventListener(
    "keydown",
    (event) => {
      if (MODIFIER_KEYS.has(event.key)) return;
      lastInputModality = "keyboard";
      document.documentElement.dataset.inputModality = "keyboard";
    },
    true,
  );

  window.addEventListener("popstate", (event) => {
    const pop = event as PopStateEvent & { hasUAVisualTransition?: boolean };
    hasUAVisualTransition = Boolean(pop.hasUAVisualTransition);
  });

  const shouldSuppressTransition = () =>
    lastInputModality === "keyboard" ||
    hasUAVisualTransition ||
    Boolean(reducedMotionQuery()?.matches);

  document.addEventListener("astro:before-preparation", () => {
    if (shouldSuppressTransition()) {
      document.documentElement.setAttribute("data-motion-instant", "");
    } else {
      document.documentElement.removeAttribute("data-motion-instant");
    }
  });

  document.addEventListener("astro:before-swap", (event) => {
    const instant = shouldSuppressTransition();
    const swapEvent = event as Event & {
      newDocument?: Document;
      viewTransition?: ViewTransition;
    };
    document.documentElement.toggleAttribute("data-motion-instant", instant);
    swapEvent.newDocument?.documentElement.toggleAttribute(
      "data-motion-instant",
      instant,
    );
    if (instant) {
      swapEvent.viewTransition?.skipTransition?.();
    }
    if (swapEvent.newDocument) {
      swapEvent.newDocument.documentElement.dataset.inputModality =
        lastInputModality;
    }
  });

  document.addEventListener("astro:after-swap", () => {
    hasUAVisualTransition = false;
    window.requestAnimationFrame(() => {
      document.documentElement.removeAttribute("data-motion-instant");
    });
  });
};

/* Mobile navigation disclosure panel (<= 44rem): interruptible CSS transition
   (160ms open, 120ms close) on pointer tap; instant (0ms) on keyboard or
   reduced motion. Single AbortController prevents duplicate listeners. */
const MOBILE_NAV_QUERY = "(max-width: 44rem)";
const MOBILE_NAV_LOCK_ID = "mobile-nav";
const MOBILE_NAV_CLOSE_EVENT = "rp:close-mobile-nav";
let navController: AbortController | null = null;
let navSwapHookBound = false;

const getFocusableIn = (container: HTMLElement): HTMLElement[] => {
  const selector = [
    "a[href]:not([hidden])",
    "button:not([disabled]):not([hidden])",
    "input:not([disabled]):not([hidden])",
    "[tabindex]:not([tabindex='-1']):not([hidden])",
  ].join(",");

  return Array.from(container.querySelectorAll<HTMLElement>(selector)).filter(
    (el) => {
      if (el.closest("[hidden], [inert]")) return false;
      const style = window.getComputedStyle(el);
      return style.display !== "none" && style.visibility !== "hidden";
    },
  );
};

const setNavBackgroundInert = (
  header: HTMLElement,
  scrim: HTMLElement | null,
  inert: boolean,
) => {
  const shell = header.closest<HTMLElement>("[data-page-shell]");
  if (!shell) return;
  for (const child of Array.from(shell.children)) {
    if (
      child === header ||
      child === scrim ||
      child.tagName === "DIALOG"
    ) {
      continue;
    }
    const el = child as HTMLElement;
    if (inert) {
      el.setAttribute("inert", "");
      el.dataset.navInert = "true";
    } else if (el.dataset.navInert === "true") {
      el.removeAttribute("inert");
      delete el.dataset.navInert;
    }
  }
};

const setMobileNavOpen = (
  header: HTMLElement,
  toggle: HTMLButtonElement,
  label: HTMLElement | null,
  scrim: HTMLElement | null,
  open: boolean,
  instant = false,
  restoreScroll = true,
) => {
  if (instant) {
    header.setAttribute("data-nav-instant", "");
  } else {
    header.removeAttribute("data-nav-instant");
  }

  if (open) {
    header.setAttribute("data-nav-open", "");
    setNavBackgroundInert(header, scrim, true);
    acquireScrollLock(MOBILE_NAV_LOCK_ID, { root: header });
  } else {
    header.removeAttribute("data-nav-open");
    setNavBackgroundInert(header, scrim, false);
    releaseScrollLock(MOBILE_NAV_LOCK_ID, { restoreScroll });
  }

  toggle.setAttribute("aria-expanded", String(open));

  if (label) {
    label.textContent = open ? "Close" : "Menu";
  }
};

const bindMobileNav = () => {
  navController?.abort();
  navController = null;

  const header = document.querySelector<HTMLElement>(".base-layout__header");
  const toggle = header?.querySelector<HTMLButtonElement>("[data-nav-toggle]");
  const panel = header?.querySelector<HTMLElement>("[data-nav-panel]");
  const scrim = document.querySelector<HTMLElement>("[data-nav-scrim]");

  if (!header || !toggle || !panel) {
    return;
  }

  header.dataset.navBound = "true";
  const label = toggle.querySelector<HTMLElement>("[data-nav-toggle-label]");
  const controller = new AbortController();
  navController = controller;
  const { signal } = controller;

  const isOpen = () => header.hasAttribute("data-nav-open");

  const close = (
    restoreFocus = false,
    instant = false,
    restoreScroll = true,
  ) => {
    if (!isOpen()) {
      return;
    }

    setMobileNavOpen(header, toggle, label, scrim, false, instant, restoreScroll);

    if (restoreFocus && toggle.isConnected) {
      const toggleStyle = window.getComputedStyle(toggle);
      if (toggleStyle.display !== "none" && toggleStyle.visibility !== "hidden") {
        toggle.focus({ preventScroll: true });
      } else {
        const brand = header.querySelector<HTMLElement>(".base-layout__brand");
        brand?.focus({ preventScroll: true });
      }
    }
  };

  setMobileNavOpen(header, toggle, label, scrim, isOpen(), true, false);

  toggle.addEventListener(
    "click",
    (event) => {
      const keyboardTriggered =
        event.detail === 0 || lastInputModality === "keyboard";
      const nextOpen = !isOpen();
      setMobileNavOpen(header, toggle, label, scrim, nextOpen, keyboardTriggered);
    },
    { signal },
  );

  panel.addEventListener(
    "click",
    (event) => {
      const target = event.target;
      if (target instanceof Element && target.closest("a")) {
        close(false, lastInputModality === "keyboard", false);
      }
    },
    { signal },
  );

  document.addEventListener(
    "keydown",
    (event) => {
      if (!isOpen()) {
        return;
      }

      if (event.key === "Escape") {
        event.preventDefault();
        close(true, true);
        return;
      }

      if (event.key === "Tab") {
        const focusable = getFocusableIn(header);
        if (focusable.length === 0) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        const active = document.activeElement as HTMLElement | null;
        const inFocusable = active !== null && focusable.includes(active);

        if (event.shiftKey) {
          if (!inFocusable || active === first) {
            event.preventDefault();
            last.focus({ preventScroll: true });
          }
        } else if (!inFocusable || active === last) {
          event.preventDefault();
          first.focus({ preventScroll: true });
        }
      }
    },
    { signal },
  );

  scrim?.addEventListener(
    "click",
    (event) => {
      if (!isOpen()) {
        return;
      }

      event.preventDefault();
      event.stopPropagation();
      close(true, false);
    },
    { signal },
  );

  document.addEventListener(
    "pointerdown",
    (event) => {
      if (!isOpen()) {
        return;
      }

      const target = event.target;
      if (
        target instanceof Node &&
        !header.contains(target) &&
        (!scrim || !scrim.contains(target))
      ) {
        close(false, false);
      }
    },
    { signal },
  );

  document.addEventListener(
    MOBILE_NAV_CLOSE_EVENT,
    () => {
      close(false, true, false);
    },
    { signal },
  );

  const mobileQuery =
    typeof window.matchMedia === "function"
      ? window.matchMedia(MOBILE_NAV_QUERY)
      : null;

  mobileQuery?.addEventListener(
    "change",
    (event) => {
      if (!event.matches) {
        close(false, true);
      }
    },
    { signal },
  );

  window.addEventListener(
    "popstate",
    () => {
      if (isOpen()) {
        close(true, true, false);
      }
    },
    { signal },
  );

  window.addEventListener(
    "pageshow",
    (event) => {
      if (event.persisted) {
        close(false, true, false);
      }
    },
    { signal },
  );

  if (!navSwapHookBound) {
    navSwapHookBound = true;
    document.addEventListener("astro:before-swap", () => {
      const currentHeader = document.querySelector<HTMLElement>(
        ".base-layout__header",
      );
      const currentToggle =
        currentHeader?.querySelector<HTMLButtonElement>("[data-nav-toggle]");
      const currentLabel =
        currentToggle?.querySelector<HTMLElement>("[data-nav-toggle-label]") ??
        null;
      const currentScrim = document.querySelector<HTMLElement>("[data-nav-scrim]");

      if (currentHeader && currentToggle) {
        delete currentHeader.dataset.navBound;
        setMobileNavOpen(
          currentHeader,
          currentToggle,
          currentLabel,
          currentScrim,
          false,
          true,
          false,
        );
      } else {
        releaseScrollLock(MOBILE_NAV_LOCK_ID, { restoreScroll: false });
      }

      navController?.abort();
      navController = null;
    });
  }
};

let headerHeightObserver: ResizeObserver | null = null;
let observedHeader: HTMLElement | null = null;
const syncHeaderHeight = (header: HTMLElement) => {
  const h = header.offsetHeight;
  if (h > 0) document.documentElement.style.setProperty("--header-h", `${h}px`);
};
const bindHeaderHeight = () => {
  const header = document.querySelector<HTMLElement>(".base-layout__header");
  if (!header) return;
  syncHeaderHeight(header);
  if (typeof ResizeObserver === "undefined" || header === observedHeader) return;
  headerHeightObserver?.disconnect();
  headerHeightObserver = new ResizeObserver(() => syncHeaderHeight(header));
  headerHeightObserver.observe(header);
  observedHeader = header;
};

export function initBaseLayoutClient() {
  const shell = document.querySelector<HTMLElement>("[data-page-shell]");

  if (!shell) {
    return;
  }

  applyResolvedTheme();
  bindSystemTheme();
  bindMotionModality();
  bindPostTitleGlide();
  bindBookCoverGlide();
  bindThemeToggle();
  bindMobileNav();
  bindHeaderHeight();
}
