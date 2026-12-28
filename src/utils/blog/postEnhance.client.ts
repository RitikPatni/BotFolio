import { acquireScrollLock, releaseScrollLock } from "../layout/scrollLock.client";

const DIAGRAM_MOBILE_QUERY = "(max-width: 44rem)";
const DIAGRAM_LOCK_ID = "diagram-lightbox";

const getFocusableIn = (container: HTMLElement): HTMLElement[] => {
  const selector = [
    "button:not([disabled]):not([hidden])",
    "a[href]:not([hidden])",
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

let activeTeardown: (() => void) | undefined;
let bound = false;

function initBlogPostEnhance(): (() => void) | undefined {
  const prose = document.querySelector<HTMLElement>(".slug-prose");
  if (!prose) return;

  const controller = new AbortController();
  const { signal } = controller;

  /* Mobile tap-to-zoom for diagrams: enhances each <picture> inside prose with
     a 44px button shown on narrow viewports, opening the shared native <dialog>. */
  const dialog = document.querySelector<HTMLDialogElement>("[data-diagram-lightbox]");
  const dialogImg = dialog?.querySelector<HTMLImageElement>("[data-diagram-lightbox-img]");
  const dialogTitle = dialog?.querySelector<HTMLElement>("[data-diagram-lightbox-title]");
  const dialogBody = dialog?.querySelector<HTMLElement>(".diagram-lightbox__body");
  const closeBtn = dialog?.querySelector<HTMLButtonElement>("[data-diagram-lightbox-close]");
  let activePicture: HTMLPictureElement | null = null;
  let lastTrigger: HTMLElement | null = null;
  let navigating = false;

  const resolveDiagramSrc = (pic: HTMLPictureElement, img: HTMLImageElement): string => {
    const isDark = document.documentElement.getAttribute("data-theme") === "dark";
    const darkSource = pic.querySelector('source[srcset*=".dark."]');
    return isDark
      ? (darkSource?.getAttribute("srcset") || img.getAttribute("src") || img.src)
      : (img.getAttribute("src") || img.src);
  };

  /* Sync diagram <picture><source> with visitor-selected data-theme so light/dark
     toggling switches diagrams immediately instead of waiting on OS color scheme. */
  const pictures = Array.from(prose.querySelectorAll<HTMLPictureElement>("picture"));
  const syncDiagramTheme = () => {
    const isDark = document.documentElement.getAttribute("data-theme") === "dark";
    pictures.forEach((pic) => {
      const darkSource = pic.querySelector('source[srcset*=".dark."]');
      if (darkSource) {
        darkSource.setAttribute("media", isDark ? "all" : "not all");
      }
    });
    if (dialog?.open && activePicture && dialogImg) {
      const activeImg = activePicture.querySelector("img");
      if (activeImg) {
        dialogImg.src = resolveDiagramSrc(activePicture, activeImg);
      }
    }
  };

  if (pictures.length > 0) {
    syncDiagramTheme();
    const themeObserver = new MutationObserver(syncDiagramTheme);
    themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme"],
    });
    signal.addEventListener("abort", () => themeObserver.disconnect(), { once: true });
  }

  const syncBodyScrollable = () => {
    if (!dialog?.open || !dialogBody) return;
    const overflows =
      dialogBody.scrollHeight > dialogBody.clientHeight + 1 ||
      dialogBody.scrollWidth > dialogBody.clientWidth + 1;
    if (overflows) {
      dialogBody.setAttribute("tabindex", "0");
      dialogBody.setAttribute("role", "region");
      dialogBody.setAttribute("aria-label", "Zoomed diagram");
    } else {
      dialogBody.removeAttribute("tabindex");
      dialogBody.removeAttribute("role");
      dialogBody.removeAttribute("aria-label");
    }
  };

  const closeDialog = (options: { navigating?: boolean } = {}) => {
    if (!dialog?.open) return;
    if (options.navigating) navigating = true;
    dialog.close();
  };

  const openDiagram = (pic: HTMLPictureElement, trigger: HTMLElement) => {
    if (!dialog || !dialogImg) return;
    const img = pic.querySelector("img");
    if (!img) return;
    activePicture = pic;
    dialogImg.src = resolveDiagramSrc(pic, img);
    dialogImg.alt = img.alt || "Diagram";
    if (dialogTitle) {
      const shortLabel = (img.alt || "Diagram").split(":")[0].trim();
      dialogTitle.textContent = shortLabel || "Diagram";
    }
    lastTrigger = trigger;
    navigating = false;
    acquireScrollLock(DIAGRAM_LOCK_ID, { root: dialog });
    if (!dialog.open) {
      dialog.showModal();
    }
    closeBtn?.focus({ preventScroll: true });
    if (dialogBody) {
      dialogBody.scrollTop = 0;
      dialogBody.scrollLeft = 0;
    }
    window.requestAnimationFrame(syncBodyScrollable);
  };

  prose.querySelectorAll<HTMLButtonElement>("[data-diagram-zoom-trigger]").forEach((btn) => {
    const pic = btn.closest(".diagram-figure")?.querySelector("picture");
    if (!pic) return;
    btn.hidden = false;
    btn.addEventListener("click", () => openDiagram(pic, btn), { signal });
  });

  if (dialog) {
    dialogImg?.addEventListener("load", syncBodyScrollable, { signal });

    closeBtn?.addEventListener("click", () => closeDialog(), { signal });

    /* A drag that starts inside and ends on the backdrop is not a dismissal. */
    let pressedBackdrop = false;
    dialog.addEventListener(
      "pointerdown",
      (event) => {
        pressedBackdrop = event.target === dialog;
      },
      { signal },
    );
    dialog.addEventListener(
      "click",
      (event) => {
        if (event.target === dialog && pressedBackdrop) {
          closeDialog();
        }
      },
      { signal },
    );

    dialog.addEventListener(
      "keydown",
      (event) => {
        if (!dialog.open || event.key !== "Tab") return;
        const focusable = getFocusableIn(dialog);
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
      },
      { signal },
    );

    dialog.addEventListener(
      "close",
      () => {
        const shouldRestoreScroll = !navigating;
        releaseScrollLock(DIAGRAM_LOCK_ID, { restoreScroll: shouldRestoreScroll });
        if (!navigating && lastTrigger?.isConnected) {
          const triggerStyle = window.getComputedStyle(lastTrigger);
          if (triggerStyle.display !== "none" && triggerStyle.visibility !== "hidden") {
            lastTrigger.focus({ preventScroll: true });
          }
        }
        navigating = false;
        activePicture = null;
        lastTrigger = null;
      },
      { signal },
    );

    window.addEventListener(
      "resize",
      () => {
        if (dialog.open) {
          syncBodyScrollable();
        }
      },
      { passive: true, signal },
    );

    const mobileQuery =
      typeof window.matchMedia === "function"
        ? window.matchMedia(DIAGRAM_MOBILE_QUERY)
        : null;
    mobileQuery?.addEventListener(
      "change",
      (event) => {
        if (!event.matches && dialog.open) {
          closeDialog();
        }
      },
      { signal },
    );

    window.addEventListener(
      "popstate",
      () => {
        if (dialog.open) {
          closeDialog({ navigating: true });
        }
      },
      { signal },
    );

    window.addEventListener(
      "pageshow",
      (event) => {
        if (event.persisted && dialog.open) {
          closeDialog({ navigating: true });
        }
      },
      { signal },
    );
  }

  return () => {
    closeDialog({ navigating: true });
    releaseScrollLock(DIAGRAM_LOCK_ID, { restoreScroll: false });
    controller.abort();
  };
}

export function bindBlogPostEnhance() {
  if (bound) {
    activeTeardown?.();
    activeTeardown = initBlogPostEnhance();
    return;
  }
  bound = true;

  const mount = () => {
    activeTeardown?.();
    activeTeardown = initBlogPostEnhance();
  };

  mount();
  document.addEventListener("astro:page-load", mount);
  document.addEventListener("astro:before-swap", () => {
    activeTeardown?.();
    activeTeardown = undefined;
  });
}
