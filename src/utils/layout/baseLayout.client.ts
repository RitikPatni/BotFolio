const storageKey = "rp-theme";

interface BaseLayoutInitOptions {
  animateReveals?: boolean;
}

const readStoredTheme = (): "light" | "dark" | null => {
  try {
    const saved = localStorage.getItem(storageKey);
    return saved === "light" || saved === "dark" ? saved : null;
  } catch {
    return null;
  }
};

/* Mirrors the theme-color metas in BaseLayout.astro. Those key off the OS
   scheme, so a stored choice that differs from it would tint the browser bar
   the wrong polarity; point both at the theme actually applied. */
const THEME_COLORS = { light: "#eeefed", dark: "#141516" } as const;

const applyTheme = (theme: "light" | "dark") => {
  document.documentElement.setAttribute("data-theme", theme);
  document
    .querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')
    .forEach((meta) => meta.setAttribute("content", THEME_COLORS[theme]));
};

/* Atomic flip: every transition is suspended (BaseLayout.scss
   html[data-theme-switching]) while the new theme's styles are committed, so
   surfaces and text change in the same frame — never bone-on-cream mid-flip. */
const flipTheme = (theme: "light" | "dark") => {
  const root = document.documentElement;
  root.setAttribute("data-theme-switching", "");
  applyTheme(theme);
  getComputedStyle(root).color; // commit the new styles before transitions return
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

/* Resolution order (mirrors the pre-paint script in BaseLayout.astro):
   stored choice → system preference → light. */
const resolveTheme = (): "light" | "dark" =>
  readStoredTheme() ?? (systemThemeQuery()?.matches ? "dark" : "light");

const applyResolvedTheme = () => {
  applyTheme(resolveTheme());
};

/* Until the visitor makes an explicit choice, follow live OS changes; once a
   choice is stored it always wins and system changes are ignored. */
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

/* Mobile navigation disclosure panel (<= 44rem): single AbortController keeps
   triple init on first load and ClientRouter swaps idempotent with zero
   duplicate listeners. */
const MOBILE_NAV_QUERY = "(max-width: 44rem)";
let navController: AbortController | null = null;
let navSwapHookBound = false;

const setMobileNavOpen = (
  header: HTMLElement,
  toggle: HTMLButtonElement,
  label: HTMLElement | null,
  open: boolean,
) => {
  if (open) {
    header.setAttribute("data-nav-open", "");
  } else {
    header.removeAttribute("data-nav-open");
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

  const close = (restoreFocus = false) => {
    if (!isOpen()) {
      return;
    }

    setMobileNavOpen(header, toggle, label, false);

    if (restoreFocus) {
      toggle.focus();
    }
  };

  setMobileNavOpen(header, toggle, label, isOpen());

  toggle.addEventListener(
    "click",
    () => {
      setMobileNavOpen(header, toggle, label, !isOpen());
    },
    { signal },
  );

  panel.addEventListener(
    "click",
    (event) => {
      const target = event.target;
      if (target instanceof Element && target.closest("a")) {
        close(false);
      }
    },
    { signal },
  );

  document.addEventListener(
    "keydown",
    (event) => {
      if (event.key === "Escape" && isOpen()) {
        event.preventDefault();
        close(true);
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
      close(false);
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
        close(false);
      }
    },
    { signal },
  );

  header.addEventListener(
    "focusout",
    (event) => {
      if (!isOpen()) {
        return;
      }

      const next = event.relatedTarget;
      if (next instanceof Node && !header.contains(next)) {
        close(false);
      }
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
        close(false);
      }
    },
    { signal },
  );

  window.addEventListener(
    "pageshow",
    (event) => {
      if (event.persisted) {
        close(false);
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

      if (currentHeader && currentToggle) {
        delete currentHeader.dataset.navBound;
        setMobileNavOpen(currentHeader, currentToggle, currentLabel, false);
      }

      navController?.abort();
      navController = null;
    });
  }
};

const animateReveals = () => {
  /* Field Notes: per-page entry stagger removed — janky on navigation. */
};

/* Single source of truth for --header-h: the SCSS value (BaseLayout.scss
   :root) is a fallback; the rendered header height depends on fonts and
   viewport, so measure it and pin it inline on <html>. Consumers: the root
   scroll-padding (anchor jumps clear the sticky bar) and the home hero's
   first-viewport height. */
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

export function initBaseLayoutClient(options: BaseLayoutInitOptions = {}) {
  const { animateReveals: shouldAnimateReveals = true } = options;
  const shell = document.querySelector<HTMLElement>("[data-page-shell]");

  if (!shell) {
    return;
  }

  applyResolvedTheme();
  bindSystemTheme();
  bindThemeToggle();
  bindMobileNav();
  bindHeaderHeight();

  if (shouldAnimateReveals) {
    animateReveals();
  }
}
