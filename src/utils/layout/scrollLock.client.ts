export interface ScrollLockOptions {
  /** Root element of the active overlay; scrollable regions inside it remain scrollable. */
  root?: HTMLElement | null;
  /** Optional selector whose native touch/wheel gestures must pass through untouched (e.g. ".pswp"). */
  allowNativeTouchSelector?: string;
  /** Keep this lock active across bfcache pageshow restores (default: false). */
  preserveOnPageShow?: boolean;
}

export interface ScrollUnlockOptions {
  /** Restore saved scroll position if the viewport drifted while locked (default: true). */
  restoreScroll?: boolean;
}

interface LockEntry {
  root: HTMLElement | null;
  allowNativeTouchSelector: string | null;
  preserveOnPageShow: boolean;
}

interface StyleSnapshot {
  htmlOverflow: string;
  htmlOverscroll: string;
  bodyOverscroll: string;
  bodyPaddingInlineEnd: string;
}

interface ScrollLockEnv {
  doc: Document;
  win: Window;
}

const SCROLL_KEYS = new Set([
  " ",
  "Spacebar",
  "PageUp",
  "PageDown",
  "Home",
  "End",
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
]);

const VERTICAL_KEYS = new Set([" ", "Spacebar", "PageUp", "PageDown", "Home", "End", "ArrowUp", "ArrowDown"]);
const HORIZONTAL_KEYS = new Set(["ArrowLeft", "ArrowRight"]);
const TOUCH_AXIS_THRESHOLD_PX = 6;

const NON_TEXT_INPUT_TYPES = new Set([
  "button",
  "checkbox",
  "color",
  "file",
  "hidden",
  "image",
  "radio",
  "reset",
  "submit",
]);

const isScrollableOverflow = (value: string): boolean =>
  value === "auto" || value === "scroll" || value === "overlay";

const isVisualViewportZoomed = (win: Window): boolean => {
  const viewportScale = win.visualViewport?.scale;
  return typeof viewportScale === "number" && viewportScale > 1.01;
};

const asElement = (target: EventTarget | null): Element | null => {
  if (!target || typeof target !== "object") return null;
  if ("nodeType" in target && (target as Node).nodeType === 3) {
    return (target as Node).parentElement;
  }
  return target as Element;
};

const isEditableElement = (el: Element | null): boolean => {
  if (!el) return false;
  const tag = el.tagName?.toUpperCase();
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  return Boolean((el as HTMLElement).isContentEditable);
};

const isTextInputElement = (el: Element | null): boolean => {
  if (!el) return false;
  const tag = el.tagName?.toUpperCase();
  if (tag === "TEXTAREA") return true;
  if (tag === "INPUT") {
    const type = (
      (typeof el.getAttribute === "function" ? el.getAttribute("type") : null) ??
      (el as HTMLInputElement).type ??
      "text"
    ).toLowerCase();
    return !NON_TEXT_INPUT_TYPES.has(type);
  }
  if ((el as HTMLElement).isContentEditable) return true;
  return (
    typeof el.closest === "function" &&
    Boolean(
      el.closest(
        'textarea, [contenteditable=""], [contenteditable="true"], [contenteditable="plaintext-only"]',
      ),
    )
  );
};

const isButtonLike = (el: Element | null): boolean => {
  if (!el) return false;
  const tag = el.tagName?.toUpperCase();
  if (tag === "BUTTON" || tag === "SUMMARY") return true;
  return typeof el.closest === "function" && Boolean(el.closest("button, summary, [role='button']"));
};

export function createScrollLockManager(env?: Partial<ScrollLockEnv>) {
  const getDoc = (): Document | null =>
    env?.doc ?? (typeof document !== "undefined" ? document : null);
  const getWin = (): Window | null =>
    env?.win ?? (typeof window !== "undefined" ? window : null);

  const locks = new Map<string, LockEntry>();
  let snapshot: StyleSnapshot | null = null;
  let savedScrollX = 0;
  let savedScrollY = 0;
  let savedViewportWidth = 0;
  let sessionController: AbortController | null = null;
  let hasTouchStart = false;
  let touchStartX = 0;
  let touchStartY = 0;
  let lastTouchX = 0;
  let lastTouchY = 0;
  let lockedTouchAxis: "x" | "y" | null = null;

  const matchesAllowedNativeGesture = (target: Element | null): boolean => {
    if (!target || typeof target.closest !== "function") return false;
    for (const entry of locks.values()) {
      if (entry.allowNativeTouchSelector && target.closest(entry.allowNativeTouchSelector)) {
        return true;
      }
    }
    return false;
  };

  const findActiveRootFor = (target: Element | null): HTMLElement | null => {
    if (!target) return null;
    for (const entry of locks.values()) {
      if (entry.root && entry.root.contains(target)) {
        return entry.root;
      }
    }
    return null;
  };

  const getScrollableAncestors = (
    target: Element | null,
    root: HTMLElement | null,
    win: Window,
  ): HTMLElement[] => {
    if (!target || !root) return [];
    const found: HTMLElement[] = [];
    let current: Element | null = target;

    while (current) {
      const style = win.getComputedStyle(current);
      const htmlEl = current as HTMLElement;
      const canY =
        isScrollableOverflow(style.overflowY) &&
        htmlEl.scrollHeight > htmlEl.clientHeight + 1;
      const canX =
        isScrollableOverflow(style.overflowX) &&
        htmlEl.scrollWidth > htmlEl.clientWidth + 1;

      if (canY || canX) {
        found.push(htmlEl);
      }

      if (current === root) break;
      current = current.parentElement;
    }

    return found;
  };

  const canAncestorsScroll = (
    ancestors: HTMLElement[],
    dx: number,
    dy: number,
    win: Window,
  ): boolean => {
    for (const el of ancestors) {
      const style = win.getComputedStyle(el);
      if (dy !== 0 && isScrollableOverflow(style.overflowY) && el.scrollHeight > el.clientHeight + 1) {
        const atTop = el.scrollTop <= 0;
        const atBottom = el.scrollTop + el.clientHeight >= el.scrollHeight - 1;
        // Positive dy = content scrolling down (wheel deltaY > 0 or finger dragging up)
        if ((dy < 0 && !atTop) || (dy > 0 && !atBottom)) {
          return true;
        }
      }
      if (dx !== 0 && isScrollableOverflow(style.overflowX) && el.scrollWidth > el.clientWidth + 1) {
        const atLeft = el.scrollLeft <= 0;
        const atRight = el.scrollLeft + el.clientWidth >= el.scrollWidth - 1;
        if ((dx < 0 && !atLeft) || (dx > 0 && !atRight)) {
          return true;
        }
      }
    }
    return false;
  };

  const attachListeners = (doc: Document, win: Window) => {
    sessionController?.abort();
    const controller = new AbortController();
    sessionController = controller;
    const { signal } = controller;

    doc.addEventListener(
      "touchstart",
      (event: Event) => {
        const touchEvent = event as TouchEvent;
        if (touchEvent.touches?.length === 1) {
          const touch = touchEvent.touches[0];
          hasTouchStart = true;
          touchStartX = touch.clientX;
          touchStartY = touch.clientY;
          lastTouchX = touch.clientX;
          lastTouchY = touch.clientY;
          lockedTouchAxis = null;
        } else {
          hasTouchStart = false;
          lockedTouchAxis = null;
        }
      },
      { passive: true, capture: true, signal },
    );

    const resetTouchTracking = (event: Event) => {
      const touchEvent = event as TouchEvent;
      if (!touchEvent.touches || touchEvent.touches.length === 0) {
        hasTouchStart = false;
        lockedTouchAxis = null;
      } else if (touchEvent.touches.length === 1) {
        const touch = touchEvent.touches[0];
        hasTouchStart = true;
        touchStartX = touch.clientX;
        touchStartY = touch.clientY;
        lastTouchX = touch.clientX;
        lastTouchY = touch.clientY;
        lockedTouchAxis = null;
      } else {
        hasTouchStart = false;
        lockedTouchAxis = null;
      }
    };

    doc.addEventListener("touchend", resetTouchTracking, {
      passive: true,
      capture: true,
      signal,
    });
    doc.addEventListener("touchcancel", resetTouchTracking, {
      passive: true,
      capture: true,
      signal,
    });

    doc.addEventListener(
      "touchmove",
      (event: Event) => {
        const touchEvent = event as TouchEvent;
        // Never block multi-touch pinch-zoom or panning while zoomed in.
        if (touchEvent.touches && touchEvent.touches.length > 1) {
          lockedTouchAxis = null;
          return;
        }
        if (isVisualViewportZoomed(win)) {
          return;
        }

        const target = asElement(touchEvent.target);
        if (matchesAllowedNativeGesture(target) || isTextInputElement(target)) {
          return;
        }

        const touch = touchEvent.touches?.[0];
        if (!touch) {
          return;
        }

        if (!hasTouchStart) {
          hasTouchStart = true;
          touchStartX = touch.clientX;
          touchStartY = touch.clientY;
          lastTouchX = touch.clientX;
          lastTouchY = touch.clientY;
          lockedTouchAxis = null;
          return;
        }

        const moveX = lastTouchX - touch.clientX;
        const moveY = lastTouchY - touch.clientY;
        lastTouchX = touch.clientX;
        lastTouchY = touch.clientY;

        if (moveX === 0 && moveY === 0) {
          return;
        }

        const root = findActiveRootFor(target);
        const ancestors = getScrollableAncestors(target, root, win);
        if (ancestors.length === 0) {
          touchEvent.preventDefault();
          return;
        }

        const totalX = touchStartX - touch.clientX;
        const totalY = touchStartY - touch.clientY;
        let justLocked = false;

        if (lockedTouchAxis === null) {
          if (Math.hypot(totalX, totalY) < TOUCH_AXIS_THRESHOLD_PX) {
            return;
          }
          lockedTouchAxis = Math.abs(totalY) >= Math.abs(totalX) ? "y" : "x";
          justLocked = true;
        }

        const dx = lockedTouchAxis === "x" ? (justLocked ? totalX : moveX) : 0;
        const dy = lockedTouchAxis === "y" ? (justLocked ? totalY : moveY) : 0;

        if (dx === 0 && dy === 0) {
          return;
        }

        if (!canAncestorsScroll(ancestors, dx, dy, win)) {
          touchEvent.preventDefault();
        }
      },
      { passive: false, capture: true, signal },
    );

    doc.addEventListener(
      "wheel",
      (event: Event) => {
        const wheelEvent = event as WheelEvent;
        // Never block browser Ctrl+wheel zoom, trackpad pinch-to-zoom, or panning while zoomed in.
        if (wheelEvent.ctrlKey || isVisualViewportZoomed(win)) {
          return;
        }

        const target = asElement(wheelEvent.target);
        if (matchesAllowedNativeGesture(target)) {
          return;
        }

        const root = findActiveRootFor(target);
        const ancestors = getScrollableAncestors(target, root, win);
        if (ancestors.length === 0) {
          wheelEvent.preventDefault();
          return;
        }

        if (!canAncestorsScroll(ancestors, wheelEvent.deltaX, wheelEvent.deltaY, win)) {
          wheelEvent.preventDefault();
        }
      },
      { passive: false, capture: true, signal },
    );

    doc.addEventListener(
      "keydown",
      (event: Event) => {
        const keyEvent = event as KeyboardEvent;
        if (
          keyEvent.defaultPrevented ||
          keyEvent.metaKey ||
          keyEvent.ctrlKey ||
          keyEvent.altKey ||
          !SCROLL_KEYS.has(keyEvent.key)
        ) {
          return;
        }

        const target = (keyEvent.target as Element | null) ?? doc.activeElement;
        if (isEditableElement(target)) {
          return;
        }
        if ((keyEvent.key === " " || keyEvent.key === "Spacebar") && isButtonLike(target)) {
          return;
        }

        const root = findActiveRootFor(target);
        const ancestors = getScrollableAncestors(target, root, win);
        if (ancestors.length > 0) {
          const wantsY = VERTICAL_KEYS.has(keyEvent.key);
          const wantsX = HORIZONTAL_KEYS.has(keyEvent.key);
          const hasMatchingAxis = ancestors.some((el) => {
            const style = win.getComputedStyle(el);
            return (
              (wantsY && isScrollableOverflow(style.overflowY) && el.scrollHeight > el.clientHeight + 1) ||
              (wantsX && isScrollableOverflow(style.overflowX) && el.scrollWidth > el.clientWidth + 1)
            );
          });
          if (hasMatchingAxis) {
            return;
          }
        }

        keyEvent.preventDefault();
      },
      { signal },
    );
  };

  const applyLock = (doc: Document, win: Window) => {
    const html = doc.documentElement;
    const body = doc.body;
    if (!html || !body) return;

    savedScrollX = win.scrollX;
    savedScrollY = win.scrollY;
    savedViewportWidth = win.innerWidth;
    snapshot = {
      htmlOverflow: html.style.getPropertyValue("overflow"),
      htmlOverscroll: html.style.getPropertyValue("overscroll-behavior"),
      bodyOverscroll: body.style.getPropertyValue("overscroll-behavior"),
      bodyPaddingInlineEnd: body.style.getPropertyValue("padding-inline-end"),
    };

    const scrollbarWidth = Math.max(0, win.innerWidth - html.clientWidth);
    html.style.overflow = "hidden";
    html.style.overscrollBehavior = "none";
    body.style.overscrollBehavior = "none";
    if (scrollbarWidth > 0) {
      body.style.paddingInlineEnd = `${scrollbarWidth}px`;
    }
    html.setAttribute("data-scroll-locked", "");
    attachListeners(doc, win);
  };

  const restoreStyleProp = (style: CSSStyleDeclaration, prop: string, prev: string) => {
    if (prev) {
      style.setProperty(prop, prev);
    } else {
      style.removeProperty(prop);
    }
  };

  const removeLock = (doc: Document, win: Window, restoreScroll: boolean) => {
    sessionController?.abort();
    sessionController = null;
    hasTouchStart = false;
    lockedTouchAxis = null;

    const html = doc.documentElement;
    const body = doc.body;
    if (html && body && snapshot) {
      restoreStyleProp(html.style, "overflow", snapshot.htmlOverflow);
      restoreStyleProp(html.style, "overscroll-behavior", snapshot.htmlOverscroll);
      restoreStyleProp(body.style, "overscroll-behavior", snapshot.bodyOverscroll);
      restoreStyleProp(body.style, "padding-inline-end", snapshot.bodyPaddingInlineEnd);
      html.removeAttribute("data-scroll-locked");
    } else if (html && body) {
      html.style.removeProperty("overflow");
      html.style.removeProperty("overscroll-behavior");
      body.style.removeProperty("overscroll-behavior");
      body.style.removeProperty("padding-inline-end");
      html.removeAttribute("data-scroll-locked");
    }
    snapshot = null;

    // Never restore a stale pixel scrollY after viewport width changed (e.g. rotation).
    const viewportWidthChanged = win.innerWidth !== savedViewportWidth;
    if (
      restoreScroll &&
      !viewportWidthChanged &&
      (win.scrollX !== savedScrollX || win.scrollY !== savedScrollY)
    ) {
      win.scrollTo({ left: savedScrollX, top: savedScrollY, behavior: "instant" });
    }
  };

  const acquire = (id: string, options: ScrollLockOptions = {}) => {
    const doc = getDoc();
    const win = getWin();
    if (!doc || !win) return;

    const wasEmpty = locks.size === 0;
    locks.set(id, {
      root: options.root ?? null,
      allowNativeTouchSelector: options.allowNativeTouchSelector ?? null,
      preserveOnPageShow: Boolean(options.preserveOnPageShow),
    });

    if (wasEmpty) {
      applyLock(doc, win);
    }
  };

  const release = (id: string, options: ScrollUnlockOptions = {}) => {
    if (!locks.has(id)) return;
    locks.delete(id);

    if (locks.size === 0) {
      const doc = getDoc();
      const win = getWin();
      if (doc && win) {
        removeLock(doc, win, options.restoreScroll !== false);
      }
    }
  };

  const releaseAll = (options: ScrollUnlockOptions = {}) => {
    const hadLocks = locks.size > 0;
    locks.clear();
    if (hadLocks || sessionController) {
      const doc = getDoc();
      const win = getWin();
      if (doc && win) {
        removeLock(doc, win, options.restoreScroll !== false);
      }
    }
  };

  const handlePageShow = () => {
    const hadLocks = locks.size > 0;
    for (const [id, entry] of locks) {
      if (!entry.preserveOnPageShow) {
        locks.delete(id);
      }
    }
    if (locks.size === 0 && (hadLocks || sessionController)) {
      const doc = getDoc();
      const win = getWin();
      if (doc && win) {
        removeLock(doc, win, false);
      }
    }
  };

  const isLocked = () => locks.size > 0;

  return { acquire, release, releaseAll, handlePageShow, isLocked };
}

const sharedLock = createScrollLockManager();

let globalCleanupBound = false;
const ensureGlobalCleanup = () => {
  if (globalCleanupBound || typeof document === "undefined" || typeof window === "undefined") {
    return;
  }
  globalCleanupBound = true;

  document.addEventListener("astro:before-swap", () => {
    sharedLock.releaseAll({ restoreScroll: false });
  });

  window.addEventListener("pageshow", (event) => {
    if (event.persisted) {
      sharedLock.handlePageShow();
    }
  });
};

export const acquireScrollLock = (id: string, options?: ScrollLockOptions) => {
  ensureGlobalCleanup();
  sharedLock.acquire(id, options);
};

export const releaseScrollLock = (id: string, options?: ScrollUnlockOptions) => {
  sharedLock.release(id, options);
};

export const releaseAllScrollLocks = (options?: ScrollUnlockOptions) => {
  sharedLock.releaseAll(options);
};

export const isScrollLocked = () => sharedLock.isLocked();
