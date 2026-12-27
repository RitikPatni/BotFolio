import { navigate } from "astro:transitions/client";
import PhotoSwipe, { type Bounds, type SlideData } from "photoswipe";
import photoswipeCss from "photoswipe/style.css?inline";
import { acquireScrollLock, releaseScrollLock } from "../layout/scrollLock.client";
import { createLightboxRenderer } from "./photographyLightbox.render";
import {
  resolveElements,
  type GalleryDialogImage,
} from "./photographyLightbox.types";
import {
  galleryPrefetcher,
  syncAdoptedImageSizes,
} from "./photographyPrefetch";
import {
  buildRetryImageSource,
  type RetryImageSource,
} from "./photographyRetry";

/* Proposed motion timings from docs/redesign/motion.md section 6. */
const EASE_SHEET = "cubic-bezier(0.32, 0.72, 0, 1)";
const OPEN_ZOOM_MS = 200;
const CLOSE_ZOOM_MS = 200;
const ZOOM_ANIM_MS = 220;
const SECONDARY_ZOOM_FACTOR = 2.5;
const MAX_ZOOM_FACTOR = 4;
const ZOOM_STEP_FACTOR = 1.5;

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

/* PhotoSwipe's Opener.close() ignores calls while opener.isOpening is true;
   forcing destroy ensures Back, Escape, and rapid re-open interrupt cleanly. */
const forceDestroyPswp = (instance: PhotoSwipe) => {
  instance.animations.stopAll();
  instance.isDestroying = true;
  instance.opener.isOpening = false;
  instance.opener.isClosing = false;
  instance.opener.isOpen = false;
  instance.opener.isClosed = true;
  instance.destroy();
};

const ensurePhotoswipeStyles = () => {
  if (document.head.querySelector("style[data-photoswipe-styles]")) return;
  const style = document.createElement("style");
  style.dataset.photoswipeStyles = "";
  style.textContent = photoswipeCss;
  document.head.prepend(style);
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
    topbarElement,
    captionElement,
    triggers,
    loadingElement,
    errorElement,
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
  } = elements;

  const statusElement = root.querySelector<HTMLElement>("[data-gallery-status]");
  const openStatusElement = root.querySelector<HTMLElement>(
    "[data-gallery-open-status]",
  );
  const zoomInButton = root.querySelector<HTMLButtonElement>("[data-gallery-zoom-in]");
  const zoomOutButton = root.querySelector<HTMLButtonElement>("[data-gallery-zoom-out]");
  const lifecycle = new AbortController();
  const { signal } = lifecycle;

  let pswp: PhotoSwipe | null = null;
  let isClosingAnimated = false;
  let ignoredCloseEvents = 0;
  let focusRetryOnNextError = false;
  let retrySeq = 0;
  const retrySources = new Map<number, RetryImageSource>();

  const state = {
    activeIndex: 0,
    activeTag: null as string | null,
  };
  let lastTrigger: HTMLElement | null = null;
  let ownsHistoryEntry = false;
  let returnToReferrer = false;
  let skipHistoryOnClose = false;
  let pendingBack = false;
  let pendingHashAfterBack: number | null = null;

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

  const clearDragChromeOpacity = () => {
    topbarElement.style.removeProperty("opacity");
    captionElement.style.removeProperty("opacity");
  };

  const syncChromeDragOpacity = (bgOpacity: number) => {
    if (isClosingAnimated) return;
    if (bgOpacity >= 0.999) {
      clearDragChromeOpacity();
      return;
    }
    const chromeOpacity = String(Math.max(0, 1 - (1 - bgOpacity) * 2.5));
    topbarElement.style.opacity = chromeOpacity;
    if (lightboxShell.dataset.uiVisible !== "false") {
      captionElement.style.opacity = chromeOpacity;
    }
  };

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

  const { renderChrome } = createLightboxRenderer({
    images,
    elements,
    state,
    onNavigate: (index) => goTo(index),
  });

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

  const LIGHTBOX_LOCK_ID = "photography-lightbox";
  const MOBILE_NAV_CLOSE_EVENT = "rp:close-mobile-nav";

  const lockScroll = () => {
    acquireScrollLock(LIGHTBOX_LOCK_ID, {
      root: dialog,
      allowNativeTouchSelector: ".pswp",
      preserveOnPageShow: true,
    });
    document.dispatchEvent(new CustomEvent(MOBILE_NAV_CLOSE_EVENT));
  };

  const unlockScroll = (restoreScroll = true) => {
    releaseScrollLock(LIGHTBOX_LOCK_ID, { restoreScroll });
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

  const isMetadataVisible = () => metadataElement.classList.contains("is-visible");

  const setMetadataVisibility = (isVisible: boolean) => {
    const changed = isMetadataVisible() !== isVisible;
    if (!isVisible && metadataElement.contains(document.activeElement)) {
      metadataToggle.focus({ preventScroll: true });
    }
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

    if (changed && pswp && pswp.opener.isOpen && !isClosingAnimated) {
      pswp.updateSize(true);
    }
  };

  /* ─── Thumbnail bounds, padding, zoom, and load state ─────────── */

  const triggerFor = (index: number) =>
    triggers.find((trigger) => Number(trigger.dataset.galleryIndex) === index) ??
    null;

  const thumbRectFor = (trigger: HTMLElement | null): DOMRect | null => {
    if (!trigger) return null;
    const media = trigger.querySelector<HTMLElement>("img, .aperture-frame") ?? trigger;
    const rect = media.getBoundingClientRect();
    return isRectVisible(rect) ? rect : null;
  };

  let chromeCacheKey = "";
  const chromeHeightCache = new Map<number, { topH: number; captionH: number }>();

  const clearChromeHeightCache = () => {
    chromeCacheKey = "";
    chromeHeightCache.clear();
  };

  /* Measure each slide's own topbar and caption height (cached per viewport/font
     size) so neighbour slides sized ahead of time never extend behind a taller
     caption or wrapped topbar hash when swiped into view. */
  const measureChromeForSlide = (
    index: number,
  ): { topH: number; captionH: number } => {
    const vw = lightboxShell.clientWidth || window.innerWidth;
    const vh = lightboxShell.clientHeight || window.innerHeight;
    const rootFontPx =
      Number.parseFloat(window.getComputedStyle(document.documentElement).fontSize) || 16;
    const key = `${vw}x${vh}:${rootFontPx}:${isMetadataVisible() ? 1 : 0}`;
    if (key !== chromeCacheKey) {
      chromeCacheKey = key;
      chromeHeightCache.clear();
    }

    const cached = chromeHeightCache.get(index);
    if (cached) return cached;

    if (index === state.activeIndex) {
      const measured = {
        topH: Math.ceil(topbarElement.getBoundingClientRect().height),
        captionH: Math.ceil(captionElement.getBoundingClientRect().height),
      };
      chromeHeightCache.set(index, measured);
      return measured;
    }

    const image = images[index];
    if (!image) {
      return {
        topH: Math.ceil(topbarElement.getBoundingClientRect().height),
        captionH: Math.ceil(captionElement.getBoundingClientRect().height),
      };
    }

    const makeProbe = (el: HTMLElement) => {
      const clone = el.cloneNode(true) as HTMLElement;
      clone.removeAttribute("id");
      clone.setAttribute("aria-hidden", "true");
      clone.setAttribute("inert", "");
      clone.style.position = "absolute";
      clone.style.insetInline = "0";
      clone.style.insetBlockStart = "0";
      clone.style.visibility = "hidden";
      clone.style.pointerEvents = "none";
      for (const node of clone.querySelectorAll("[id]")) {
        node.removeAttribute("id");
      }
      return clone;
    };

    const topProbe = makeProbe(topbarElement);
    const counterProbe = topProbe.querySelector<HTMLElement>("[data-gallery-counter]");
    const hashProbe = topProbe.querySelector<HTMLElement>("[data-gallery-hash]");
    if (counterProbe) counterProbe.textContent = `${index + 1} / ${images.length}`;
    if (hashProbe) hashProbe.textContent = `#${image.slug}`;

    const captionProbe = makeProbe(captionElement);
    const titleProbe = captionProbe.querySelector<HTMLElement>("[data-gallery-title]");
    const metaProbe = captionProbe.querySelector<HTMLElement>("[data-gallery-caption-meta]");
    if (titleProbe) titleProbe.textContent = image.title;
    if (metaProbe) {
      const parts = [image.dateDisplay || undefined, ...image.exposureParts].filter(
        (part): part is string => Boolean(part),
      );
      metaProbe.replaceChildren(
        ...parts.map((text) => {
          const span = document.createElement("span");
          span.textContent = text;
          return span;
        }),
      );
    }

    lightboxShell.append(topProbe, captionProbe);
    const measured = {
      topH: Math.ceil(topProbe.getBoundingClientRect().height),
      captionH: Math.ceil(captionProbe.getBoundingClientRect().height),
    };
    topProbe.remove();
    captionProbe.remove();

    chromeHeightCache.set(index, measured);
    return measured;
  };

  const computePadding = (index: number) => {
    const vw = lightboxShell.clientWidth || window.innerWidth;
    const vh = lightboxShell.clientHeight || window.innerHeight;
    const { topH, captionH } = measureChromeForSlide(index);
    const isDesktop = window.matchMedia("(min-width: 48rem)").matches;
    const isDockedMeta =
      isMetadataVisible() && window.matchMedia("(min-width: 64rem)").matches;
    const metaW = isDockedMeta ? Math.ceil(metadataElement.getBoundingClientRect().width) : 0;
    const rootFontPx =
      Number.parseFloat(window.getComputedStyle(document.documentElement).fontSize) || 16;
    const isShort = vh <= 28 * rootFontPx;
    const sideX = isDesktop ? 80 : 12;
    const desiredGapY = isShort ? 8 : isDesktop ? 24 : 12;
    const availH = vh - topH - captionH;
    const gapY = availH > desiredGapY * 2 + 48 ? desiredGapY : Math.max(0, Math.floor((availH - 48) / 2));

    return {
      top: Math.max(0, topH + gapY),
      bottom: Math.max(0, captionH + gapY),
      left: Math.min(sideX, Math.max(0, Math.floor((vw - metaW - 48) / 2))),
      right: Math.min(sideX + metaW, Math.max(0, vw - 48)),
    };
  };

  const syncSlideAriaHidden = (instance: PhotoSwipe) => {
    instance.mainScroll.itemHolders.forEach((holder, i) => {
      holder.el.setAttribute("aria-hidden", String(i !== 1));
    });
  };

  const isZoomed = () => {
    const slide = pswp?.currSlide;
    if (!slide) return false;
    return slide.currZoomLevel > slide.zoomLevels.initial * 1.01;
  };

  const syncZoomButtons = () => {
    const slide = pswp?.currSlide;
    if (!slide || slide.content.isError()) {
      zoomOutButton?.setAttribute("aria-disabled", "true");
      zoomInButton?.setAttribute("aria-disabled", "true");
      return;
    }
    const zoomed = slide.currZoomLevel > slide.zoomLevels.initial * 1.01;
    const atMax = slide.currZoomLevel >= slide.zoomLevels.max - 0.01;
    zoomOutButton?.setAttribute("aria-disabled", String(!zoomed));
    zoomInButton?.setAttribute("aria-disabled", String(atMax));
  };

  const zoomBy = (factor: number, options?: { instant?: boolean }) => {
    const slide = pswp?.currSlide;
    if (!pswp || !slide || slide.content.isError()) return;
    const duration =
      options?.instant || prefersReducedMotion() || isKeyboardModality()
        ? 0
        : ZOOM_ANIM_MS;
    const raw = slide.currZoomLevel * factor;
    const dest =
      factor < 1 && raw <= slide.zoomLevels.initial * 1.08
        ? slide.zoomLevels.initial
        : Math.min(slide.zoomLevels.max, Math.max(slide.zoomLevels.initial, raw));
    pswp.zoomTo(dest, pswp.getViewportCenterPoint(), duration);
  };

  const resetZoom = (options?: { instant?: boolean }) => {
    const slide = pswp?.currSlide;
    if (!pswp || !slide) return;
    const duration =
      options?.instant || prefersReducedMotion() || isKeyboardModality()
        ? 0
        : ZOOM_ANIM_MS;
    pswp.zoomTo(slide.zoomLevels.initial, pswp.getViewportCenterPoint(), duration);
  };

  const syncSlideLoadState = () => {
    const slide = pswp?.currSlide;
    if (!slide) return;

    const loadState = slide.content.state;
    const hasPreview = Boolean(slide.data.msrc);

    if (loadState === "error") {
      loadingElement.hidden = true;
      errorElement.hidden = false;
      dialog.removeAttribute("aria-busy");
      if (statusElement) {
        statusElement.textContent =
          "Photograph failed to load. Check your connection and retry, or step to the next frame.";
      }
      if (focusRetryOnNextError && dialog.open && !retryButton.hidden) {
        focusRetryOnNextError = false;
        retryButton.focus({ preventScroll: true });
      }
      syncZoomButtons();
      return;
    }

    if (!errorElement.hidden && errorElement.contains(document.activeElement)) {
      closeButton.focus({ preventScroll: true });
    }
    errorElement.hidden = true;

    if (loadState === "loaded") {
      focusRetryOnNextError = false;
      loadingElement.hidden = true;
      dialog.removeAttribute("aria-busy");
      if (statusElement) {
        statusElement.textContent = "";
      }
      syncZoomButtons();
      return;
    }

    loadingElement.hidden = hasPreview;
    dialog.setAttribute("aria-busy", "true");
    if (statusElement) {
      statusElement.textContent = "Loading image...";
    }
    syncZoomButtons();
  };

  const getSlideData = (index: number): SlideData => {
    const item = images[index];
    const retrySource = retrySources.get(index);
    const trigger = triggerFor(index);
    const thumbImg = trigger?.querySelector<HTMLImageElement>("img");
    const liveThumb =
      thumbImg && thumbImg.complete && thumbImg.naturalWidth > 0
        ? thumbImg.currentSrc || thumbImg.src
        : undefined;

    return {
      src: retrySource ? retrySource.src : item.src,
      srcset: retrySource ? retrySource.srcSet : item.srcSet,
      msrc: liveThumb ?? item.thumbSrc,
      width: item.width,
      height: item.height,
      alt: item.alt,
      thumbCropped: false,
    };
  };

  /* ─── Open / move / close ─────────────────────────────────────── */

  const closeInstant = () => {
    clearDragChromeOpacity();
    dialog.classList.remove("is-closing");
    isClosingAnimated = false;
    const active = pswp;
    pswp = null;
    if (active) {
      forceDestroyPswp(active);
    }
    if (dialog.open) {
      dialog.close();
    }
  };

  const closeWithoutHistory = () => {
    skipHistoryOnClose = true;
    ownsHistoryEntry = false;
    returnToReferrer = false;
    pendingBack = false;
    pendingHashAfterBack = null;
    closeInstant();
  };

  const requestClose = (options: { instant?: boolean } = {}) => {
    if (!dialog.open || isClosingAnimated) return;
    if (!pswp) {
      closeInstant();
      return;
    }

    const shouldInstant =
      Boolean(options.instant) ||
      prefersReducedMotion() ||
      isKeyboardModality() ||
      !pswp.opener.isOpen ||
      isZoomed() ||
      !errorElement.hidden;

    if (shouldInstant) {
      closeInstant();
      return;
    }

    pswp.options.hideAnimationDuration = CLOSE_ZOOM_MS;
    pswp.options.showHideAnimationType = "zoom";
    pswp.close();
  };

  const openIndex = (
    index: number,
    trigger: HTMLElement | null,
    options: { instant?: boolean; history?: "push" | "none" } = {},
  ) => {
    const historyMode = options.history ?? "push";

    if (isClosingAnimated && pswp) {
      const closing = pswp;
      pswp = null;
      isClosingAnimated = false;
      dialog.classList.remove("is-closing");
      clearDragChromeOpacity();
      forceDestroyPswp(closing);
      if (dialog.open) {
        ignoredCloseEvents += 1;
        dialog.close();
      }
    }

    if (dialog.open && pswp) {
      pswp.goTo(index);
      if (historyMode === "push") {
        writeFrameHash(index, "replace");
      }
      return;
    }

    lastTrigger = trigger ?? triggerFor(index);
    const reduced = prefersReducedMotion();
    const shouldInstant =
      Boolean(options.instant) || reduced || isKeyboardModality();

    ensurePhotoswipeStyles();
    clearGalleryLoading(lastTrigger);
    setChromeVisibility(true);
    setMetadataVisibility(false);
    clearDragChromeOpacity();
    loadingElement.hidden = true;
    errorElement.hidden = true;
    renderChrome(index);
    lockScroll();
    dialog.showModal();
    closeButton.focus({ preventScroll: true });
    scheduleCaptionSync();

    let initialized = false;
    const instance = new PhotoSwipe({
      dataSource: images.map((_, i) => getSlideData(i)),
      index,
      appendToEl: lightboxShell,
      getViewportSizeFn: () => ({
        x: lightboxShell.clientWidth || window.innerWidth,
        y: lightboxShell.clientHeight || window.innerHeight,
      }),
      paddingFn: (_viewportSize, _itemData, slideIndex) => computePadding(slideIndex),
      bgOpacity: 1,
      loop: false,
      wheelToZoom: true,
      pinchToClose: true,
      closeOnVerticalDrag: true,
      allowPanToNext: true,
      preload: [1, 1],
      maxWidthToAnimate: 4000,
      initialZoomLevel: "fit",
      secondaryZoomLevel: (zl) => zl.fit * SECONDARY_ZOOM_FACTOR,
      maxZoomLevel: (zl) => zl.fit * MAX_ZOOM_FACTOR,
      easing: EASE_SHEET,
      showHideAnimationType: shouldInstant ? "none" : "zoom",
      showAnimationDuration: shouldInstant ? 0 : OPEN_ZOOM_MS,
      hideAnimationDuration: reduced ? 0 : CLOSE_ZOOM_MS,
      zoomAnimationDuration: reduced ? 0 : ZOOM_ANIM_MS,
      escKey: false,
      arrowKeys: false,
      trapFocus: false,
      returnFocus: false,
      arrowPrev: false,
      arrowNext: false,
      zoom: false,
      close: false,
      counter: false,
      clickToCloseNonZoomable: false,
      imageClickAction: "zoom",
      bgClickAction: () => {
        if (isMetadataVisible()) {
          setMetadataVisibility(false);
        } else {
          requestClose();
        }
      },
      tapAction: (_point, originalEvent) => {
        if (isMetadataVisible()) {
          setMetadataVisibility(false);
          return;
        }
        const onPhoto =
          originalEvent.target instanceof Element &&
          originalEvent.target.classList.contains("pswp__img");
        if (onPhoto || isZoomed()) {
          setChromeVisibility(lightboxShell.dataset.uiVisible === "false");
        } else {
          requestClose();
        }
      },
      doubleTapAction: "zoom",
    });

    instance.on("imageClickAction", (event) => {
      if (isMetadataVisible()) {
        event.preventDefault();
        setMetadataVisibility(false);
      }
    });

    instance.on("doubleTapAction", (event) => {
      if (isMetadataVisible()) {
        event.preventDefault();
        setMetadataVisibility(false);
      }
    });

    instance.addFilter("itemData", (_data, i) => getSlideData(i));
    instance.addFilter("thumbBounds", (_bounds, _data, i) => {
      const rect = thumbRectFor(triggerFor(i));
      if (!rect) return undefined as unknown as Bounds;
      return { x: rect.left, y: rect.top, w: rect.width };
    });
    instance.addFilter("contentErrorElement", () => {
      const empty = document.createElement("span");
      empty.hidden = true;
      return empty;
    });

    /* Reuse any matching prefetched HTMLImageElement directly so the browser
       does not re-fetch the same responsive candidate on open. If the real
       lightbox width exceeds the prefetched estimate, syncAdoptedImageSizes
       raises img.sizes so the photo upgrades cleanly instead of staying soft. */
    instance.on("contentLoad", (event) => {
      const { content } = event;
      if (content.type !== "image" || retrySources.has(content.index)) return;
      const prefetched = galleryPrefetcher.get(content.data.src);
      if (!prefetched || prefetched.img.parentNode) return;
      const vw = lightboxShell.clientWidth || window.innerWidth;
      if (prefetched.viewportWidth !== vw) return;

      event.preventDefault();
      prefetched.adopted = true;
      const img = prefetched.img;
      img.className = "pswp__img";
      img.alt = content.data.alt ?? "";
      content.element = img;
    });

    instance.on("contentLoadImage", (event) => {
      const { content } = event;
      const prefetched = galleryPrefetcher.get(content.data.src);
      if (!prefetched || content.element !== prefetched.img) return;

      event.preventDefault();
      const img = prefetched.img;
      syncAdoptedImageSizes(prefetched, content.displayedImageWidth);

      img.onload = () => {
        if (content.element !== img) return;
        content.onLoaded();
      };
      img.onerror = () => {
        if (content.element !== img) return;
        galleryPrefetcher.clear(content.data.src);
        content.onError();
      };

      if (img.complete) {
        if (img.naturalWidth > 0) {
          content.onLoaded();
        } else {
          galleryPrefetcher.clear(content.data.src);
          content.onError();
        }
        return;
      }

      content.state = "loading";
    });

    /* Under reduced motion, skip horizontal slide springs and snap settle
       immediately so no slide or bounce animation plays. */
    const origMoveIndexBy = instance.mainScroll.moveIndexBy.bind(instance.mainScroll);
    instance.mainScroll.moveIndexBy = (diff, animate, velocityX) =>
      origMoveIndexBy(diff, prefersReducedMotion() ? false : animate, velocityX);

    const origStartSpring = instance.animations.startSpring.bind(instance.animations);
    instance.animations.startSpring = (props) => {
      if (prefersReducedMotion()) {
        props.onUpdate(props.end);
        props.onComplete?.();
        return;
      }
      origStartSpring(props);
    };

    const origApplyBgOpacity = instance.applyBgOpacity.bind(instance);
    instance.applyBgOpacity = (opacity: number) => {
      origApplyBgOpacity(opacity);
      syncChromeDragOpacity(instance.bgOpacity);
    };

    /* Let the lightbox's own keydown handler own ArrowLeft/ArrowRight, Tab trap,
       and Escape so PhotoSwipe does not preventDefault arrows or steal focus on Tab. */
    instance.on("keydown", (event) => {
      event.preventDefault();
    });

    instance.on("verticalDrag", (event) => {
      if (isMetadataVisible() || !errorElement.hidden) {
        event.preventDefault();
      }
    });

    instance.on("change", () => {
      if (pswp !== instance) return;
      renderChrome(instance.currIndex);
      syncSlideAriaHidden(instance);
      captionElement.scrollTop = 0;
      scheduleCaptionSync();
      syncSlideLoadState();
      const cached = chromeHeightCache.get(instance.currIndex);
      const liveTopH = Math.ceil(topbarElement.getBoundingClientRect().height);
      const liveCaptionH = Math.ceil(captionElement.getBoundingClientRect().height);
      if (
        cached &&
        (Math.abs(cached.topH - liveTopH) > 1 || Math.abs(cached.captionH - liveCaptionH) > 1)
      ) {
        chromeHeightCache.set(instance.currIndex, { topH: liveTopH, captionH: liveCaptionH });
        if (instance.opener.isOpen && !isClosingAnimated) {
          instance.updateSize(true);
        }
      }
      if (initialized) {
        writeFrameHash(instance.currIndex, "replace");
      }
    });

    instance.on("afterSetContent", () => {
      if (pswp === instance) syncSlideLoadState();
    });
    instance.on("loadComplete", () => {
      if (pswp === instance) syncSlideLoadState();
    });
    instance.on("loadError", () => {
      if (pswp === instance) syncSlideLoadState();
    });
    instance.on("zoomPanUpdate", () => {
      if (pswp === instance) syncZoomButtons();
    });
    instance.on("openingAnimationEnd", () => {
      if (pswp !== instance) return;
      if (!prefersReducedMotion()) {
        instance.options.showHideAnimationType = "zoom";
        instance.options.hideAnimationDuration = CLOSE_ZOOM_MS;
      }
      syncSlideAriaHidden(instance);
      instance.updateSize(true);
      syncSlideLoadState();
    });

    instance.on("closingAnimationStart", () => {
      if (pswp !== instance) return;
      const animated =
        Boolean(instance.options.hideAnimationDuration) &&
        instance.options.showHideAnimationType !== "none";
      if (animated && !isClosingAnimated && dialog.open) {
        isClosingAnimated = true;
        dialog.classList.add("is-closing");
        clearDragChromeOpacity();
        /* Drop modal inertness immediately so clicks on gallery tiles behind
           pass through while the 200ms close transition completes. */
        ignoredCloseEvents += 1;
        dialog.close();
        dialog.show();
      }
    });

    instance.on("destroy", () => {
      if (pswp !== instance) return;
      pswp = null;
      isClosingAnimated = false;
      dialog.classList.remove("is-closing");
      clearDragChromeOpacity();
      if (dialog.open) {
        dialog.close();
      }
    });

    pswp = instance;
    clearChromeHeightCache();
    instance.init();
    /* Outer <dialog> is the single dialog landmark; avoid nested role="dialog". */
    instance.element?.removeAttribute("role");
    syncSlideAriaHidden(instance);
    initialized = true;
    syncSlideLoadState();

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

  const goTo = (index: number) => {
    if (isClosingAnimated || !pswp || index < 0 || index >= images.length) return;
    pswp.goTo(index);
  };

  const move = (direction: number) => {
    const nextIdx = state.activeIndex + direction;
    if (nextIdx < 0 || nextIdx >= images.length) return;
    goTo(nextIdx);
  };

  /* ─── Controls and events ─────────────────────────────────────── */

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
    (event) => {
      if (zoomInButton.getAttribute("aria-disabled") !== "true") {
        zoomBy(ZOOM_STEP_FACTOR, { instant: event.detail === 0 });
      }
    },
    { signal },
  );
  zoomOutButton?.addEventListener(
    "click",
    (event) => {
      if (zoomOutButton.getAttribute("aria-disabled") !== "true") {
        zoomBy(1 / ZOOM_STEP_FACTOR, { instant: event.detail === 0 });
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
    () => {
      if (previousButton.getAttribute("aria-disabled") === "true") return;
      move(-1);
    },
    { signal },
  );
  nextButton.addEventListener(
    "click",
    () => {
      if (nextButton.getAttribute("aria-disabled") === "true") return;
      move(1);
    },
    { signal },
  );

  retryButton.addEventListener(
    "click",
    () => {
      if (!pswp) return;
      const item = images[state.activeIndex];
      if (!item) return;
      closeButton.focus({ preventScroll: true });
      focusRetryOnNextError = true;
      retrySeq += 1;
      retrySources.set(
        state.activeIndex,
        buildRetryImageSource(item, `${Date.now()}-${retrySeq}`),
      );
      errorElement.hidden = true;
      loadingElement.hidden = false;
      pswp.refreshSlideContent(state.activeIndex);
    },
    { signal },
  );
  errorNextButton.addEventListener(
    "click",
    () => {
      closeButton.focus({ preventScroll: true });
      focusRetryOnNextError = false;
      move(1);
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

  let suppressCancelFromEscape = false;

  /* Escape dismiss order (L4):
     1. Details panel open -> close ONLY the panel and return focus to toggle.
     2. Zoomed -> reset zoom to 1x (0ms).
     3. Otherwise -> close the viewer immediately (0ms). */
  const handleEscapeDismiss = () => {
    if (isMetadataVisible()) {
      setMetadataVisibility(false);
      metadataToggle.focus({ preventScroll: true });
      return;
    }
    if (isZoomed()) {
      resetZoom({ instant: true });
      return;
    }
    closeInstant();
  };

  /* Native <dialog> cancel (e.g. Android system Back): zoomed resets to 1x
     first (0ms); otherwise closes immediately (0ms), with no panel step.
     A cancel that follows a handled Escape keydown stays suppressed. */
  dialog.addEventListener(
    "cancel",
    (event) => {
      event.preventDefault();
      if (suppressCancelFromEscape) return;
      if (isZoomed()) {
        resetZoom({ instant: true });
        return;
      }
      closeInstant();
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
      suppressCancelFromEscape = false;
      if (pswp) {
        const active = pswp;
        pswp = null;
        forceDestroyPswp(active);
      }
      isClosingAnimated = false;
      dialog.classList.remove("is-closing");
      clearDragChromeOpacity();
      clearChromeHeightCache();
      loadingElement.hidden = true;
      errorElement.hidden = true;
      setChromeVisibility(true);
      setMetadataVisibility(false);
      const leavingPage = returnToReferrer;
      const skipHistory = skipHistoryOnClose;
      skipHistoryOnClose = false;
      unlockScroll(!leavingPage && !skipHistory);

      if (isFullscreenActive()) {
        void document.exitFullscreen();
      }

      const focusTarget = triggerFor(state.activeIndex) ?? lastTrigger;
      const steppedBack = skipHistory ? false : clearFrameHash();

      if (leavingPage) return;

      if (steppedBack) {
        window.addEventListener(
          "popstate",
          () =>
            requestAnimationFrame(() => {
              if (!dialog.open) {
                focusTarget?.focus({ preventScroll: true });
              }
            }),
          { once: true, signal },
        );
        return;
      }

      focusTarget?.focus({ preventScroll: true });
    },
    { signal },
  );

  /* Back / forward: interrupt any running animation immediately. */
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
        if (isClosingAnimated || !pswp) {
          openIndex(index, null, { instant: true, history: "none" });
          return;
        }
        if (index === state.activeIndex) {
          return;
        }
        pswp.goTo(index);
        return;
      }

      openIndex(index, null, { instant: true, history: "none" });
    },
    { signal },
  );

  document.addEventListener(
    "fullscreenchange",
    () => {
      updateFullscreenButton();
      clearChromeHeightCache();
      if (pswp && pswp.opener.isOpen) {
        pswp.updateSize(true);
      }
    },
    { signal },
  );

  window.addEventListener(
    "pageshow",
    (event) => {
      if (!event.persisted) return;
      if (dialog.open) {
        if (isClosingAnimated) {
          closeWithoutHistory();
          return;
        }
        // Keep the photo viewer open and locked on bfcache restore without
        // mutating browser history (never call history.back()).
        lockScroll();
        clearChromeHeightCache();
        if (pswp && pswp.opener.isOpen) {
          pswp.updateSize(true);
        }
      } else {
        unlockScroll(false);
      }
    },
    { signal },
  );

  window.addEventListener(
    "resize",
    () => {
      scheduleCaptionSync();
      clearChromeHeightCache();
      if (pswp && pswp.opener.isOpen && !isClosingAnimated) {
        pswp.updateSize(true);
      }
    },
    { passive: true, signal },
  );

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
        const inFocusable = active !== null && focusable.includes(active);

        if (event.shiftKey) {
          if (!inFocusable || active === first) {
            event.preventDefault();
            last.focus();
          }
        } else if (!inFocusable || active === last) {
          event.preventDefault();
          first.focus();
        }
        return;
      }

      if (event.key === "Escape") {
        if (event.shiftKey) return;
        /* Prevent default on Escape keydown so Chrome's CloseWatcher does not
           treat consecutive Escapes (e.g. panel -> zoom -> close) as a
           non-cancelable repeated cancel request. */
        event.preventDefault();
        if (event.repeat) return;
        if (event.isTrusted) {
          suppressCancelFromEscape = true;
        }
        handleEscapeDismiss();
        return;
      }

      if (event.key === "ArrowLeft") {
        event.preventDefault();
        move(-1);
      }

      if (event.key === "ArrowRight") {
        event.preventDefault();
        move(1);
      }

      if (event.key.toLowerCase() === "f" && !fullscreenToggle.hidden) {
        event.preventDefault();
        fullscreenToggle.click();
      }

      if (event.key === "+" || event.key === "=") {
        event.preventDefault();
        zoomBy(ZOOM_STEP_FACTOR, { instant: true });
      }

      if (event.key === "-") {
        event.preventDefault();
        zoomBy(1 / ZOOM_STEP_FACTOR, { instant: true });
      }

      if (event.key === "0") {
        event.preventDefault();
        resetZoom({ instant: true });
      }
    },
    { signal },
  );

  window.addEventListener(
    "keyup",
    (event) => {
      if (event.key === "Escape") {
        suppressCancelFromEscape = false;
      }
    },
    { signal },
  );

  window.addEventListener(
    "blur",
    () => {
      suppressCancelFromEscape = false;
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
    lifecycle.abort();
    ownsHistoryEntry = false;
    returnToReferrer = false;
    closeInstant();
    unlockScroll(false);
    delete root.dataset.galleryReady;
  };

  return { openIndex, openFromHash, destroy };
}
