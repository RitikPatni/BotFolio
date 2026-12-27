import { navigate } from "astro:transitions/client";
import { createLightboxRenderer } from "./photographyLightbox.render";
import { createLightboxZoom } from "./photographyLightbox.zoom";
import {
  resolveElements,
  type GalleryDialogImage,
} from "./photographyLightbox.types";

const SWIPE_DISTANCE = 56;
const SWIPE_VELOCITY = 0.45;
const DISMISS_MIN_VELOCITY_PX = 36;
const DISMISS_VELOCITY = 0.55;
const DOUBLE_PRESS_MS = 300;
const DOUBLE_PRESS_RADIUS = 32;
const MAX_CLICK_TRAVEL = 6;

/* Proposed motion timings from docs/redesign/motion.md §6 (not yet owner-approved on phone). */
const EASE_SHEET = "cubic-bezier(0.32, 0.72, 0, 1)";
const EASE_OUT = "cubic-bezier(0.22, 1, 0.36, 1)";
const OPEN_ZOOM_MS = 280;
const CHROME_DELAY_MS = 120;
const CHROME_FADE_MS = 140;
const CLOSE_ZOOM_MS = 200;

export type LightboxController = {
  openIndex: (
    index: number,
    trigger: HTMLElement | null,
    options?: { instant?: boolean; history?: "push" | "none" },
  ) => void;
  openFromHash: () => void;
  destroy: () => void;
};

const prefersReducedMotion = () =>
  typeof window.matchMedia === "function" &&
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

const isKeyboardModality = () =>
  document.documentElement.dataset.inputModality === "keyboard";

const cameFromSitePage = () => {
  const index = (window.history.state as { index?: unknown } | null)?.index;
  return typeof index === "number" && index > 0;
};

const isRectVisible = (rect: DOMRect): boolean =>
  rect.width > 0 &&
  rect.height > 0 &&
  rect.bottom > 0 &&
  rect.top < window.innerHeight &&
  rect.right > 0 &&
  rect.left < window.innerWidth;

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

export function initPhotographyLightbox(
  root: HTMLElement,
  images: GalleryDialogImage[],
): LightboxController | undefined {
  if (images.length === 0) return;

  const elements = resolveElements(root);
  if (!elements) return;

  const {
    dialog,
    lightboxShell,
    backdropElement,
    topbarElement,
    captionElement,
    triggers,
    metadataElement,
    metadataToggle,
    metadataCloseButton,
    metadataScrim,
    fullscreenToggle,
    closeButton,
    previousButton,
    nextButton,
    retryButton,
    errorNextButton,
    frameElement,
    imageElement,
    placeholderElement,
  } = elements;

  const statusElement = root.querySelector<HTMLElement>("[data-gallery-status]");
  const openStatusElement = root.querySelector<HTMLElement>(
    "[data-gallery-open-status]",
  );
  const stageElement = root.querySelector<HTMLElement>("[data-gallery-stage]");
  const zoomInButton = root.querySelector<HTMLButtonElement>("[data-gallery-zoom-in]");
  const zoomOutButton = root.querySelector<HTMLButtonElement>("[data-gallery-zoom-out]");
  const lifecycle = new AbortController();
  const { signal } = lifecycle;

  const zoom = stageElement
    ? createLightboxZoom({
        frame: frameElement,
        stage: stageElement,
        image: imageElement,
        zoomInButton,
        zoomOutButton,
        signal,
      })
    : null;

  /* ─── Active WAAPI animation registry (for instant interruption) ─── */
  let activeAnimations: Animation[] = [];
  let closeSafetyTimer: number | undefined;
  let isClosingAnimated = false;
  /* Count of internal dialog.close() calls (modal->non-modal exit handoff or
     re-open interrupt) whose queued async "close" events must be ignored. */
  let ignoredCloseEvents = 0;
  let animGeneration = 0;

  const clearCloseTimer = () => {
    if (closeSafetyTimer !== undefined) {
      window.clearTimeout(closeSafetyTimer);
      closeSafetyTimer = undefined;
    }
  };

  const cancelRunningAnimations = (options?: { reopening?: boolean }) => {
    const wasClosing = isClosingAnimated;
    animGeneration += 1;
    clearCloseTimer();
    const running = activeAnimations;
    activeAnimations = [];
    for (const anim of running) {
      try {
        anim.cancel();
      } catch {
        // Ignore already-finished animations.
      }
    }
    dialog.classList.remove("is-closing");
    isClosingAnimated = false;
    /* Never leave a non-modal dialog open after cancelling a close animation. */
    if (wasClosing && dialog.open && !options?.reopening) {
      dialog.close();
    }
  };

  const trackAnimation = (anim: Animation) => {
    activeAnimations.push(anim);
    const cleanup = () => {
      activeAnimations = activeAnimations.filter((item) => item !== anim);
    };
    anim.addEventListener("finish", cleanup, { once: true });
    anim.addEventListener("cancel", cleanup, { once: true });
    return anim;
  };

  const clearGalleryLoading = (trigger: HTMLElement | null) => {
    trigger?.removeAttribute("aria-busy");
    dialog.removeAttribute("aria-busy");
    if (statusElement) {
      statusElement.textContent = "";
    }
    if (openStatusElement) {
      delete openStatusElement.dataset.galleryRequest;
      openStatusElement.hidden = true;
      openStatusElement.textContent = "";
    }
  };

  let focusRetryOnNextError = false;

  const setGalleryImageState = (imageState: "loading" | "loaded" | "error") => {
    imageElement.dataset.imageState = imageState;

    if (imageState === "loading") {
      dialog.setAttribute("aria-busy", "true");
      if (statusElement) {
        statusElement.textContent = "Loading image...";
      }
      return;
    }

    dialog.removeAttribute("aria-busy");
    if (imageState === "loaded") {
      focusRetryOnNextError = false;
    } else if (focusRetryOnNextError) {
      focusRetryOnNextError = false;
      if (dialog.open && !retryButton.hidden) {
        retryButton.focus({ preventScroll: true });
      }
    }
    if (!statusElement) return;
    statusElement.textContent =
      imageState === "error"
        ? "Photograph failed to load. Check your connection and retry, or step to the next frame."
        : "";
  };

  const state = {
    activeIndex: 0,
    activeTag: null as string | null,
  };
  let lastTrigger: HTMLElement | null = null;
  let ownsHistoryEntry = false;
  let returnToReferrer = false;
  /* Track async history.back() from close so a tile tap before popstate arrives
     is not closed again and pushes its hash once the back step settles. */
  let pendingBack = false;
  let pendingHashAfterBack: number | null = null;

  const { renderImage: renderFrame } = createLightboxRenderer({
    images,
    elements,
    state,
    onImageState: setGalleryImageState,
    onNavigate: (index, opts) => goTo(index, opts),
  });

  const syncCaptionScrollable = () => {
    if (!dialog.open) return;
    const overflows = captionElement.scrollHeight > captionElement.clientHeight + 1;
    if (overflows) {
      captionElement.setAttribute("tabindex", "0");
      captionElement.setAttribute("role", "region");
      captionElement.setAttribute("aria-label", "Photograph caption");
    } else {
      captionElement.removeAttribute("tabindex");
      captionElement.removeAttribute("role");
      captionElement.removeAttribute("aria-label");
    }
  };

  const scheduleCaptionSync = () => {
    window.requestAnimationFrame(() => {
      if (!signal.aborted && dialog.open) {
        syncCaptionScrollable();
      }
    });
  };

  const renderImage = (
    index: number,
    options?: { instant?: boolean; forceReload?: boolean; previewSrc?: string },
  ) => {
    zoom?.reset();
    captionElement.scrollTop = 0;
    renderFrame(index, options);
    scheduleCaptionSync();
  };

  /* ─── Deep links: #<slug> ──────────────────────────────────────── */

  const slugIndex = new Map(images.map((image) => [image.slug, image.index]));

  const indexFromHash = () => {
    let slug: string;
    try {
      slug = decodeURIComponent(window.location.hash.slice(1));
    } catch {
      return undefined;
    }
    return slug ? slugIndex.get(slug) : undefined;
  };

  const frameHash = (index: number) => `#${images[index].slug}`;

  const writeFrameHash = (index: number, historyMode: "push" | "replace") => {
    if (pendingBack) {
      pendingHashAfterBack = index;
      return;
    }
    if (window.location.hash === frameHash(index)) return;
    if (historyMode === "replace") {
      window.history.replaceState(
        window.history.state,
        "",
        window.location.pathname + window.location.search + frameHash(index),
      );
      return;
    }
    void navigate(frameHash(index), { history: historyMode });
  };

  const clearFrameHash = (): boolean => {
    if (returnToReferrer) {
      returnToReferrer = false;
      ownsHistoryEntry = false;
      pendingBack = false;
      pendingHashAfterBack = null;
      window.history.back();
      return true;
    }

    if (pendingBack) {
      pendingHashAfterBack = null;
      ownsHistoryEntry = false;
      return false;
    }

    if (indexFromHash() === undefined) {
      ownsHistoryEntry = false;
      return false;
    }

    if (ownsHistoryEntry) {
      ownsHistoryEntry = false;
      pendingBack = true;
      pendingHashAfterBack = null;
      window.history.back();
      return true;
    }

    window.history.replaceState(
      window.history.state,
      "",
      window.location.pathname + window.location.search,
    );
    return false;
  };

  /* ─── Scroll lock ──────────────────────────────────────────────── */

  const lockScroll = () => {
    const html = document.documentElement;
    const scrollbarWidth = window.innerWidth - html.clientWidth;
    html.style.overflow = "hidden";
    html.style.overscrollBehaviorY = "none";
    if (scrollbarWidth > 0) {
      document.body.style.paddingInlineEnd = `${scrollbarWidth}px`;
    }
  };

  const unlockScroll = () => {
    document.documentElement.style.removeProperty("overflow");
    document.documentElement.style.removeProperty("overscroll-behavior-y");
    document.body.style.removeProperty("padding-inline-end");
  };

  /* ─── Chrome + metadata drawer ─────────────────────────────────── */

  const isFullscreenActive = () => document.fullscreenElement === lightboxShell;

  const setChromeVisibility = (isVisible: boolean) => {
    lightboxShell.dataset.uiVisible = String(isVisible);
  };

  const updateFullscreenButton = () => {
    const isFullscreen = isFullscreenActive();
    const label = isFullscreen ? "Exit full screen" : "Full screen";
    fullscreenToggle.setAttribute("aria-label", label);
    fullscreenToggle.title = label;
  };

  const setMetadataVisibility = (isVisible: boolean) => {
    metadataElement.hidden = !isVisible;
    metadataElement.inert = !isVisible;
    metadataElement.classList.toggle("is-visible", isVisible);
    metadataScrim.classList.toggle("is-visible", isVisible);
    lightboxShell.dataset.metadataVisible = String(isVisible);
    metadataToggle.setAttribute("aria-expanded", String(isVisible));
    const label = isVisible ? "Hide metadata" : "Show metadata";
    metadataToggle.setAttribute("aria-label", label);
    metadataToggle.title = label;

    if (isVisible) {
      setChromeVisibility(true);
    }
  };

  const isMetadataVisible = () => metadataElement.classList.contains("is-visible");

  /* ─── FLIP helpers (transform + opacity only) ─────────────────── */

  const triggerFor = (index: number) =>
    triggers.find((trigger) => Number(trigger.dataset.galleryIndex) === index) ??
    null;

  const thumbRectFor = (trigger: HTMLElement | null): DOMRect | null => {
    if (!trigger) return null;
    const media = trigger.querySelector<HTMLElement>("img, .aperture-frame") ?? trigger;
    const rect = media.getBoundingClientRect();
    return isRectVisible(rect) ? rect : null;
  };

  /* Compute the image's exact resting box inside the stage from stage geometry
     and natural aspect ratio so FLIP math never divides by an unloaded 2px box. */
  const computeRestingRect = (index: number): DOMRect | null => {
    const item = images[index];
    if (!item || !stageElement) return null;
    const sr = stageElement.getBoundingClientRect();
    const cs = window.getComputedStyle(stageElement);
    const padL = parseFloat(cs.paddingLeft) || 0;
    const padR = parseFloat(cs.paddingRight) || 0;
    const padT = parseFloat(cs.paddingTop) || 0;
    const padB = parseFloat(cs.paddingBottom) || 0;
    const availW = Math.max(0, sr.width - padL - padR);
    const availH = Math.max(0, sr.height - padT - padB);
    if (availW <= 0 || availH <= 0) return null;

    const ar = item.width / item.height;
    const fitH = Math.min(availH, availW / ar, item.height);
    const fitW = fitH * ar;
    const left = sr.left + padL + (availW - fitW) / 2;
    const top = sr.top + padT + (availH - fitH) / 2;
    return new DOMRect(left, top, fitW, fitH);
  };

  const animateOpenFrom = (sourceRect: DOMRect, index: number) => {
    if (typeof imageElement.animate !== "function") return;

    const targetRect = computeRestingRect(index);
    if (!targetRect || targetRect.width <= 0 || targetRect.height <= 0) return;

    const dx =
      sourceRect.left +
      sourceRect.width / 2 -
      (targetRect.left + targetRect.width / 2);
    const dy =
      sourceRect.top +
      sourceRect.height / 2 -
      (targetRect.top + targetRect.height / 2);
    const scale = Math.min(
      1.5,
      Math.max(
        0.1,
        Math.min(sourceRect.width / targetRect.width, sourceRect.height / targetRect.height),
      ),
    );

    const targets = [imageElement, placeholderElement];
    for (const el of targets) {
      trackAnimation(
        el.animate(
          [
            { transform: `translate3d(${dx}px, ${dy}px, 0) scale(${scale})` },
            { transform: "translate3d(0, 0, 0) scale(1)" },
          ],
          { duration: OPEN_ZOOM_MS, easing: EASE_SHEET },
        ),
      );
    }

    trackAnimation(
      backdropElement.animate([{ opacity: 0 }, { opacity: 1 }], {
        duration: OPEN_ZOOM_MS,
        easing: EASE_SHEET,
      }),
    );

    for (const chromeEl of [topbarElement, captionElement]) {
      trackAnimation(
        chromeEl.animate([{ opacity: 0 }, { opacity: 1 }], {
          duration: CHROME_FADE_MS,
          delay: CHROME_DELAY_MS,
          easing: EASE_OUT,
          fill: "backwards",
        }),
      );
    }
  };

  const clearDragStyles = () => {
    imageElement.classList.remove("is-dragging");
    placeholderElement.classList.remove("is-dragging");
    imageElement.style.removeProperty("transform");
    imageElement.style.removeProperty("opacity");
    placeholderElement.style.removeProperty("transform");
    placeholderElement.style.removeProperty("opacity");
    backdropElement.style.removeProperty("opacity");
    topbarElement.style.removeProperty("opacity");
    captionElement.style.removeProperty("opacity");
  };

  const closeInstant = () => {
    clearDragStyles();
    cancelRunningAnimations();
    if (dialog.open) {
      dialog.close();
    }
  };

  const requestClose = (
    options: { instant?: boolean; fromSwipeDown?: boolean } = {},
  ) => {
    if (!dialog.open || isClosingAnimated) return;

    const fromSwipe = Boolean(options.fromSwipeDown);
    const shouldInstant =
      Boolean(options.instant) ||
      prefersReducedMotion() ||
      (!fromSwipe && isKeyboardModality()) ||
      Boolean(zoom?.isZoomed()) ||
      imageElement.dataset.imageState === "error" ||
      typeof imageElement.animate !== "function";

    if (shouldInstant) {
      closeInstant();
      return;
    }

    const activeTrigger = triggerFor(state.activeIndex);
    const destRect = thumbRectFor(activeTrigger);
    if (!destRect && !fromSwipe) {
      /* Off-screen source tile: instant close fallback (docs/redesign/motion.md §6). */
      closeInstant();
      return;
    }

    /* Measure CURRENT visual position (even mid-open, mid-swipe, or while placeholder
       is showing) before clearing inline drag styles. */
    const imageLoaded = imageElement.dataset.imageState === "loaded";
    const activeVisual = imageLoaded ? imageElement : placeholderElement;
    const chromeWasHidden = lightboxShell.dataset.uiVisible === "false";
    const currentRect = activeVisual.getBoundingClientRect();
    const startPhotoOpacity = fromSwipe
      ? Number.parseFloat(activeVisual.style.opacity || "1")
      : 1;
    const startBackdropOpacity = fromSwipe
      ? Number.parseFloat(backdropElement.style.opacity || "1")
      : 1;
    const startChromeOpacity = fromSwipe
      ? Number.parseFloat(topbarElement.style.opacity || "1")
      : 1;
    const draggedDy = fromSwipe ? dismissDy : 0;

    dismissActive = false;
    dismissDy = 0;
    dragAxis = null;
    clearDragStyles();
    cancelRunningAnimations();

    const restingRect =
      activeVisual.getBoundingClientRect().width > 0
        ? activeVisual.getBoundingClientRect()
        : computeRestingRect(state.activeIndex);
    if (!restingRect || restingRect.width <= 0 || restingRect.height <= 0) {
      closeInstant();
      return;
    }

    isClosingAnimated = true;
    dialog.classList.add("is-closing");
    const gen = animGeneration;

    /* Drop modal inertness immediately so clicks on tiles behind go through
       while the 200ms exit animation finishes. dialog.close() dispatches its
       "close" event asynchronously, so increment ignoredCloseEvents to be
       consumed inside the close handler. */
    ignoredCloseEvents += 1;
    dialog.close();
    dialog.show();

    const startDx =
      currentRect.left +
      currentRect.width / 2 -
      (restingRect.left + restingRect.width / 2);
    const startDy =
      currentRect.top +
      currentRect.height / 2 -
      (restingRect.top + restingRect.height / 2);
    const startScale = Math.max(
      0.1,
      Math.min(
        currentRect.width / restingRect.width,
        currentRect.height / restingRect.height,
      ),
    );

    const visualKeyframes: Keyframe[] = destRect
      ? [
          {
            transform: `translate3d(${startDx}px, ${startDy}px, 0) scale(${startScale})`,
            ...(fromSwipe ? { opacity: startPhotoOpacity } : {}),
          },
          {
            transform: `translate3d(${
              destRect.left +
              destRect.width / 2 -
              (restingRect.left + restingRect.width / 2)
            }px, ${
              destRect.top +
              destRect.height / 2 -
              (restingRect.top + restingRect.height / 2)
            }px, 0) scale(${Math.max(
              0.1,
              Math.min(
                destRect.width / restingRect.width,
                destRect.height / restingRect.height,
              ),
            )})`,
            ...(fromSwipe ? { opacity: 0 } : {}),
          },
        ]
      : [
          {
            transform: `translate3d(0, ${draggedDy}px, 0)`,
            opacity: startPhotoOpacity,
          },
          {
            transform: `translate3d(0, ${draggedDy + 120}px, 0)`,
            opacity: 0,
          },
        ];

    /* Only animate the currently visible bitmap so an unloaded .is-swapping
       imageElement never flashes the previous photo during close. */
    const visualTargets = imageLoaded ? [imageElement] : [placeholderElement];
    const visualAnims = visualTargets.map((el) =>
      trackAnimation(
        el.animate(visualKeyframes, {
          duration: CLOSE_ZOOM_MS,
          easing: EASE_SHEET,
          fill: "forwards",
        }),
      ),
    );
    const imgAnim = visualAnims[0];

    const backdropAnim = trackAnimation(
      backdropElement.animate([{ opacity: startBackdropOpacity }, { opacity: 0 }], {
        duration: CLOSE_ZOOM_MS,
        easing: EASE_SHEET,
        fill: "forwards",
      }),
    );

    /* Skip caption animation when chrome is already hidden so caption never flashes. */
    const chromeTargets = chromeWasHidden
      ? [topbarElement]
      : [topbarElement, captionElement];
    const chromeAnims = chromeTargets.map((chromeEl) =>
      trackAnimation(
        chromeEl.animate([{ opacity: startChromeOpacity }, { opacity: 0 }], {
          duration: 100,
          easing: EASE_OUT,
          fill: "forwards",
        }),
      ),
    );

    const finalizeClose = () => {
      if (gen !== animGeneration) return;
      clearCloseTimer();
      isClosingAnimated = false;
      dialog.classList.remove("is-closing");
      if (dialog.open) {
        dialog.close();
      }
      /* Release fill:forwards effects after dialog is hidden so the next open starts clean. */
      for (const anim of [...visualAnims, backdropAnim, ...chromeAnims]) {
        try {
          anim.cancel();
        } catch {
          // Ignore already-cancelled animations.
        }
      }
    };

    /* Safety timer starts once the animation is ready, not before. */
    void imgAnim.ready
      .then(() => {
        if (gen !== animGeneration) return;
        closeSafetyTimer = window.setTimeout(finalizeClose, CLOSE_ZOOM_MS + 120);
      })
      .catch(() => {
        finalizeClose();
      });

    /* Wait for the DOM "finish" events on all 200ms animations so none are
       cancelled prematurely before finishing. */
    const awaitedAnims = [...visualAnims, backdropAnim];
    let remaining = awaitedAnims.length;
    const onAnimFinish = () => {
      remaining -= 1;
      if (remaining <= 0) {
        finalizeClose();
      }
    };
    for (const anim of awaitedAnims) {
      anim.addEventListener("finish", onAnimFinish, { once: true });
    }
  };

  /* ─── Open / move / close ─────────────────────────────────────── */

  const openIndex = (
    index: number,
    trigger: HTMLElement | null,
    options: { instant?: boolean; history?: "push" | "none" } = {},
  ) => {
    const historyMode = options.history ?? "push";

    /* Interrupt any running open/close animation cleanly before applying state. */
    if (isClosingAnimated) {
      cancelRunningAnimations({ reopening: true });
      if (dialog.open) {
        ignoredCloseEvents += 1;
        dialog.close();
      }
    } else if (activeAnimations.length > 0) {
      cancelRunningAnimations();
    }

    if (dialog.open) {
      renderImage(index, { instant: options.instant });
      if (historyMode === "push") {
        writeFrameHash(index, "replace");
      }
      return;
    }

    lastTrigger = trigger ?? triggerFor(index);
    const shouldInstant =
      Boolean(options.instant) || prefersReducedMotion() || isKeyboardModality();
    const sourceRect = shouldInstant ? null : thumbRectFor(lastTrigger);

    const sourceImg = lastTrigger?.querySelector<HTMLImageElement>("img");
    const previewSrc =
      sourceImg && sourceImg.complete && sourceImg.naturalWidth > 0
        ? sourceImg.currentSrc || sourceImg.src
        : undefined;

    clearGalleryLoading(lastTrigger);
    renderImage(index, { instant: shouldInstant, previewSrc });
    setChromeVisibility(true);
    setMetadataVisibility(false);
    lockScroll();
    dialog.showModal();
    closeButton.focus({ preventScroll: true });
    scheduleCaptionSync();

    if (sourceRect) {
      animateOpenFrom(sourceRect, index);
    }

    if (historyMode === "push") {
      if (pendingBack) {
        pendingHashAfterBack = index;
      } else if (ownsHistoryEntry) {
        writeFrameHash(index, "replace");
      } else {
        ownsHistoryEntry = true;
        writeFrameHash(index, "push");
      }
    }
  };

  const goTo = (index: number, options?: { instant?: boolean }) => {
    if (isClosingAnimated || index < 0 || index >= images.length) return;
    cancelRunningAnimations();
    renderImage(index, { instant: options?.instant });
    writeFrameHash(index, "replace");
  };

  const move = (direction: number, options?: { instant?: boolean }) => {
    const nextIdx = state.activeIndex + direction;
    if (nextIdx < 0 || nextIdx >= images.length) return;
    goTo(nextIdx, options);
  };

  metadataToggle.addEventListener(
    "click",
    () => setMetadataVisibility(!isMetadataVisible()),
    { signal },
  );
  metadataCloseButton.addEventListener(
    "click",
    () => {
      setMetadataVisibility(false);
      metadataToggle.focus();
    },
    { signal },
  );
  metadataScrim.addEventListener(
    "click",
    () => setMetadataVisibility(false),
    { signal },
  );

  fullscreenToggle.hidden = !document.fullscreenEnabled;
  fullscreenToggle.addEventListener(
    "click",
    async () => {
      if (isFullscreenActive()) {
        await document.exitFullscreen();
        return;
      }
      await lightboxShell.requestFullscreen?.();
    },
    { signal },
  );

  zoomInButton?.addEventListener(
    "click",
    () => {
      if (zoomInButton.getAttribute("aria-disabled") !== "true") {
        zoom?.zoomIn();
      }
    },
    { signal },
  );
  zoomOutButton?.addEventListener(
    "click",
    () => {
      if (zoomOutButton.getAttribute("aria-disabled") !== "true") {
        zoom?.zoomOut();
      }
    },
    { signal },
  );

  closeButton.addEventListener(
    "click",
    (event) => requestClose({ instant: event.detail === 0 }),
    { signal },
  );
  previousButton.addEventListener(
    "click",
    (event) => {
      if (previousButton.getAttribute("aria-disabled") === "true") return;
      move(-1, { instant: event.detail === 0 });
    },
    { signal },
  );
  nextButton.addEventListener(
    "click",
    (event) => {
      if (nextButton.getAttribute("aria-disabled") === "true") return;
      move(1, { instant: event.detail === 0 });
    },
    { signal },
  );

  retryButton.addEventListener(
    "click",
    () => {
      closeButton.focus({ preventScroll: true });
      focusRetryOnNextError = true;
      renderImage(state.activeIndex, { instant: true, forceReload: true });
    },
    { signal },
  );
  errorNextButton.addEventListener(
    "click",
    () => {
      closeButton.focus({ preventScroll: true });
      focusRetryOnNextError = false;
      move(1, { instant: true });
    },
    { signal },
  );

  lightboxShell.addEventListener(
    "focusin",
    (event) => {
      if (
        !isClosingAnimated &&
        lightboxShell.dataset.uiVisible === "false" &&
        (event.target instanceof HTMLButtonElement ||
          event.target === captionElement)
      ) {
        setChromeVisibility(true);
      }
    },
    { signal },
  );

  /* ─── Touch swipe (horizontal paging + vertical swipe-down close) ─── */

  let touchStartX = 0;
  let touchStartY = 0;
  let touchStartTime = 0;
  let dragAxis: "x" | "y" | "up" | null = null;
  let dismissActive = false;
  let dismissDy = 0;
  let touchInScrollableError = false;
  let prevDragDy = 0;
  let prevDragTime = 0;
  let lastDragDy = 0;
  let lastDragTime = 0;
  let suppressClickUntil = 0;
  let multiTouch = false;

  const resetDrag = () => {
    clearDragStyles();
    dragAxis = null;
    dismissActive = false;
    dismissDy = 0;
  };

  const snapBackDismiss = () => {
    if (!dismissActive) {
      resetDrag();
      return;
    }
    const imageLoaded = imageElement.dataset.imageState === "loaded";
    const activeVisual = imageLoaded ? imageElement : placeholderElement;
    const photoTransform = activeVisual.style.transform || "translate3d(0, 0, 0)";
    const photoOpacity = Number.parseFloat(activeVisual.style.opacity || "1");
    const backdropOpacity = Number.parseFloat(backdropElement.style.opacity || "1");
    const chromeOpacity = Number.parseFloat(topbarElement.style.opacity || "1");
    const chromeWasHidden = lightboxShell.dataset.uiVisible === "false";

    resetDrag();

    if (prefersReducedMotion() || typeof imageElement.animate !== "function") {
      return;
    }

    trackAnimation(
      activeVisual.animate(
        [
          { transform: photoTransform, opacity: photoOpacity },
          { transform: "translate3d(0, 0, 0)", opacity: 1 },
        ],
        { duration: CLOSE_ZOOM_MS, easing: EASE_SHEET },
      ),
    );

    trackAnimation(
      backdropElement.animate([{ opacity: backdropOpacity }, { opacity: 1 }], {
        duration: CLOSE_ZOOM_MS,
        easing: EASE_SHEET,
      }),
    );

    const chromeTargets = chromeWasHidden
      ? [topbarElement]
      : [topbarElement, captionElement];
    for (const chromeEl of chromeTargets) {
      trackAnimation(
        chromeEl.animate([{ opacity: chromeOpacity }, { opacity: 1 }], {
          duration: CLOSE_ZOOM_MS,
          easing: EASE_SHEET,
        }),
      );
    }
  };

  frameElement.addEventListener(
    "touchstart",
    (event) => {
      if (event.touches.length !== 1) {
        multiTouch = true;
        if (dismissActive) snapBackDismiss();
        else resetDrag();
        return;
      }
      if (isClosingAnimated) return;
      touchInScrollableError =
        !elements.errorElement.hidden &&
        event.target instanceof Node &&
        elements.errorElement.contains(event.target) &&
        (elements.errorElement.scrollHeight > elements.errorElement.clientHeight + 1 ||
          elements.errorElement.scrollTop > 0);
      touchStartX = event.touches[0].clientX;
      touchStartY = event.touches[0].clientY;
      touchStartTime = event.timeStamp;
      prevDragDy = 0;
      prevDragTime = event.timeStamp;
      lastDragDy = 0;
      lastDragTime = event.timeStamp;
      dragAxis = null;
      dismissActive = false;
      dismissDy = 0;
    },
    { passive: true, signal },
  );

  frameElement.addEventListener(
    "touchmove",
    (event) => {
      if (
        event.touches.length !== 1 ||
        multiTouch ||
        zoom?.isZoomed() ||
        isClosingAnimated
      ) {
        if (dismissActive) snapBackDismiss();
        return;
      }
      const dx = event.touches[0].clientX - touchStartX;
      const dy = event.touches[0].clientY - touchStartY;

      if (dragAxis === null && Math.hypot(dx, dy) > 8) {
        if (Math.abs(dx) >= Math.abs(dy)) {
          dragAxis = "x";
        } else if (dy > 0 && !isMetadataVisible() && !touchInScrollableError) {
          dragAxis = "y";
        } else {
          dragAxis = "up";
        }
      }

      if (
        dragAxis === "x" &&
        images.length > 1 &&
        elements.errorElement.hidden
      ) {
        cancelRunningAnimations();
        imageElement.classList.add("is-dragging");
        imageElement.style.transform = `translate3d(${dx}px, 0, 0)`;
        return;
      }

      if (dragAxis === "y") {
        if (isMetadataVisible() || touchInScrollableError) {
          if (dismissActive) snapBackDismiss();
          return;
        }
        event.preventDefault();
        const clampedDy = Math.max(0, dy);
        prevDragDy = lastDragDy;
        prevDragTime = lastDragTime;
        lastDragDy = clampedDy;
        lastDragTime = event.timeStamp;
        dismissActive = true;
        dismissDy = clampedDy;

        if (!prefersReducedMotion()) {
          cancelRunningAnimations();
          const progress = Math.min(
            1,
            clampedDy / Math.max(180, window.innerHeight * 0.45),
          );
          const photoTransform = `translate3d(0, ${clampedDy}px, 0)`;
          const photoOpacity = String(Math.max(0.45, 1 - progress * 0.45));
          const backdropOpacity = String(Math.max(0.12, 1 - progress * 0.88));
          const chromeOpacity = String(Math.max(0, 1 - progress * 2.5));

          const activeVisual =
            imageElement.dataset.imageState === "loaded"
              ? imageElement
              : placeholderElement;
          activeVisual.classList.add("is-dragging");
          activeVisual.style.transform = photoTransform;
          activeVisual.style.opacity = photoOpacity;
          backdropElement.style.opacity = backdropOpacity;
          topbarElement.style.opacity = chromeOpacity;
          if (lightboxShell.dataset.uiVisible !== "false") {
            captionElement.style.opacity = chromeOpacity;
          }
        }
      }
    },
    { passive: false, signal },
  );

  frameElement.addEventListener(
    "touchend",
    (event) => {
      const wasHoriz = dragAxis === "x" && !multiTouch;
      const wasDismiss = dragAxis === "y" && dismissActive && !multiTouch;
      if (event.touches.length === 0) {
        multiTouch = false;
        touchInScrollableError = false;
      }

      if (wasDismiss) {
        suppressClickUntil = event.timeStamp + 400;
        const clampedDy = Math.max(
          0,
          event.changedTouches[0].clientY - touchStartY,
        );
        dismissDy = clampedDy;
        const avgVel = clampedDy / Math.max(1, event.timeStamp - touchStartTime);
        const recentVel = Math.max(
          0,
          (clampedDy - prevDragDy) / Math.max(1, event.timeStamp - prevDragTime),
        );
        const velocity = Math.max(avgVel, recentVel);
        const threshold = Math.min(120, Math.max(80, window.innerHeight * 0.14));

        if (
          clampedDy >= threshold ||
          (clampedDy >= DISMISS_MIN_VELOCITY_PX && velocity >= DISMISS_VELOCITY)
        ) {
          requestClose({ fromSwipeDown: true });
        } else {
          snapBackDismiss();
        }
        return;
      }

      const dx = event.changedTouches[0].clientX - touchStartX;
      const velocity =
        Math.abs(dx) / Math.max(1, event.timeStamp - touchStartTime);
      resetDrag();

      if (!wasHoriz) return;

      suppressClickUntil = event.timeStamp + 400;
      if (Math.abs(dx) > SWIPE_DISTANCE || velocity > SWIPE_VELOCITY) {
        move(dx > 0 ? -1 : 1, { instant: true });
      }
    },
    { passive: true, signal },
  );

  frameElement.addEventListener(
    "touchcancel",
    (event) => {
      if (event.touches.length === 0) {
        multiTouch = false;
        touchInScrollableError = false;
      }
      if (dismissActive) snapBackDismiss();
      else resetDrag();
    },
    { passive: true, signal },
  );

  frameElement.addEventListener(
    "pointercancel",
    () => {
      if (dismissActive) snapBackDismiss();
      else if (dragAxis === "x") resetDrag();
    },
    { passive: true, signal },
  );

  /* ─── Clicks: photo toggles chrome, double press zooms, bare backdrop closes ─── */

  let pressX = 0;
  let pressY = 0;
  let lastPress: { time: number; x: number; y: number } | null = null;
  let pendingChromeToggle: number | undefined;

  const cancelChromeToggle = () => {
    window.clearTimeout(pendingChromeToggle);
    pendingChromeToggle = undefined;
  };

  frameElement.addEventListener(
    "pointerdown",
    (event) => {
      pressX = event.clientX;
      pressY = event.clientY;
    },
    { capture: true, signal },
  );

  lightboxShell.addEventListener(
    "click",
    (event) => {
      const target = event.target;
      if (!(target instanceof Element) || event.timeStamp < suppressClickUntil) {
        return;
      }

      if (isMetadataVisible()) {
        const path = event.composedPath();
        if (!path.includes(metadataElement) && !path.includes(metadataToggle)) {
          setMetadataVisibility(false);
        }
        return;
      }

      const onPhoto = target === imageElement;
      const onBackdrop =
        target === stageElement ||
        target === frameElement ||
        target === lightboxShell ||
        target === backdropElement;

      if (!onPhoto && !onBackdrop) return;

      if (
        Math.hypot(event.clientX - pressX, event.clientY - pressY) >
        MAX_CLICK_TRAVEL
      ) {
        lastPress = null;
        return;
      }

      const isDoublePress =
        lastPress !== null &&
        event.timeStamp - lastPress.time < DOUBLE_PRESS_MS &&
        Math.hypot(event.clientX - lastPress.x, event.clientY - lastPress.y) <
          DOUBLE_PRESS_RADIUS;

      if (isDoublePress && zoom) {
        lastPress = null;
        cancelChromeToggle();
        zoom.toggleAt(event);
        return;
      }

      lastPress = { time: event.timeStamp, x: event.clientX, y: event.clientY };

      if (onPhoto || zoom?.isZoomed()) {
        cancelChromeToggle();
        pendingChromeToggle = window.setTimeout(() => {
          pendingChromeToggle = undefined;
          setChromeVisibility(lightboxShell.dataset.uiVisible === "false");
        }, zoom ? DOUBLE_PRESS_MS : 0);
        return;
      }

      requestClose({ instant: false });
    },
    { signal },
  );

  /* Esc while zoomed steps back to 1x first; otherwise closes instantly (0ms). */
  dialog.addEventListener(
    "cancel",
    (event) => {
      if (zoom?.isZoomed()) {
        event.preventDefault();
        zoom.reset({ animate: !prefersReducedMotion() });
        return;
      }
      cancelRunningAnimations();
    },
    { signal },
  );

  dialog.addEventListener(
    "close",
    () => {
      if (ignoredCloseEvents > 0) {
        ignoredCloseEvents -= 1;
        return;
      }
      cancelRunningAnimations();
      resetDrag();
      cancelChromeToggle();
      lastPress = null;
      zoom?.reset();
      setChromeVisibility(true);
      setMetadataVisibility(false);
      imageElement.removeAttribute("data-image-state");
      unlockScroll();

      if (isFullscreenActive()) {
        void document.exitFullscreen();
      }

      const leavingPage = returnToReferrer;
      const focusTarget = triggerFor(state.activeIndex) ?? lastTrigger;
      const steppedBack = clearFrameHash();

      if (leavingPage) return;

      if (steppedBack) {
        window.addEventListener(
          "popstate",
          () =>
            requestAnimationFrame(() => {
              if (!dialog.open) {
                focusTarget?.focus();
              }
            }),
          { once: true, signal },
        );
        return;
      }

      focusTarget?.focus();
    },
    { signal },
  );

  /* Back / forward: cancel any running animation immediately so there is no blank frame or restart. */
  window.addEventListener(
    "popstate",
    () => {
      returnToReferrer = false;

      if (pendingBack) {
        pendingBack = false;
        const deferredIndex = pendingHashAfterBack;
        pendingHashAfterBack = null;
        if (dialog.open) {
          ownsHistoryEntry = true;
          writeFrameHash(deferredIndex ?? state.activeIndex, "push");
          return;
        }
      }

      const index = indexFromHash();

      if (index === undefined) {
        ownsHistoryEntry = false;
        closeInstant();
        return;
      }

      ownsHistoryEntry = window.history.state !== null;

      if (dialog.open) {
        if (isClosingAnimated) {
          openIndex(index, null, { instant: true, history: "none" });
          return;
        }
        /* Ignore popstate fired by Astro's navigate() for our own active frame
           hash push so the open FLIP animation is never cancelled. */
        if (index === state.activeIndex) {
          return;
        }
        cancelRunningAnimations();
        renderImage(index, { instant: true });
        return;
      }

      openIndex(index, null, { instant: true, history: "none" });
    },
    { signal },
  );

  document.addEventListener("fullscreenchange", updateFullscreenButton, { signal });
  window.addEventListener("resize", scheduleCaptionSync, { passive: true, signal });

  /* Keyboard shortcuts + explicit Tab focus trap inside <dialog>. */
  window.addEventListener(
    "keydown",
    (event) => {
      if (
        !dialog.open ||
        event.defaultPrevented ||
        event.metaKey ||
        event.ctrlKey ||
        event.altKey
      ) {
        return;
      }

      if (isClosingAnimated) {
        if (event.key === "Escape") {
          event.preventDefault();
          closeInstant();
        }
        return;
      }

      if (event.key === "Tab") {
        const focusable = getFocusableIn(dialog);
        if (focusable.length === 0) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        const active = document.activeElement as HTMLElement | null;

        if (event.shiftKey) {
          if (!active || active === first || !dialog.contains(active)) {
            event.preventDefault();
            last.focus();
          }
        } else if (!active || active === last || !dialog.contains(active)) {
          event.preventDefault();
          first.focus();
        }
        return;
      }

      if (event.key === "Escape") {
        return;
      }

      if (event.key === "ArrowLeft") {
        event.preventDefault();
        move(-1, { instant: true });
      }

      if (event.key === "ArrowRight") {
        event.preventDefault();
        move(1, { instant: true });
      }

      if (event.key.toLowerCase() === "f" && !fullscreenToggle.hidden) {
        event.preventDefault();
        fullscreenToggle.click();
      }

      if (zoom && (event.key === "+" || event.key === "=")) {
        event.preventDefault();
        zoom.zoomIn();
      }

      if (zoom && event.key === "-") {
        event.preventDefault();
        zoom.zoomOut();
      }

      if (zoom && event.key === "0") {
        event.preventDefault();
        zoom.reset({ animate: !prefersReducedMotion() });
      }
    },
    { signal },
  );

  updateFullscreenButton();
  setMetadataVisibility(false);
  root.dataset.galleryReady = "true";

  const openFromHash = () => {
    const initialIndex = indexFromHash();
    if (initialIndex === undefined) return;
    if (cameFromSitePage()) {
      returnToReferrer = true;
      openIndex(initialIndex, null, { instant: true, history: "none" });
    } else {
      window.history.replaceState(
        window.history.state,
        "",
        window.location.pathname + window.location.search,
      );
      openIndex(initialIndex, null, { instant: true, history: "push" });
    }
  };

  const destroy = () => {
    pendingBack = false;
    pendingHashAfterBack = null;
    focusRetryOnNextError = false;
    cancelRunningAnimations();
    cancelChromeToggle();
    lifecycle.abort();
    zoom?.destroy();
    if (dialog.open) {
      ownsHistoryEntry = false;
      returnToReferrer = false;
      dialog.close();
    }
    unlockScroll();
    delete root.dataset.galleryReady;
  };

  return { openIndex, openFromHash, destroy };
}
