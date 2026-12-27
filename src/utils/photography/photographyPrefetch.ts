export const TOUCH_PREFETCH_DELAY_MS = 90;
export const TOUCH_MOVE_THRESHOLD_PX = 10;

export type LightboxImageDescriptor = {
  src: string;
  srcSet: string;
  width: number;
  height: number;
};

export type PrefetchedImageRecord = {
  img: HTMLImageElement;
  sizesWidth: number;
  viewportWidth: number;
  failed: boolean;
  adopted: boolean;
};

export type ViewportMetrics = {
  innerWidth: number;
  innerHeight: number;
  isDesktop: boolean;
  rootFontPx: number;
};

type NavigatorWithConnection = {
  connection?: {
    saveData?: boolean;
  };
};

export function isSaveDataEnabled(
  nav: NavigatorWithConnection | undefined = typeof navigator !== "undefined"
    ? (navigator as NavigatorWithConnection)
    : undefined,
): boolean {
  return Boolean(nav?.connection?.saveData);
}

function readBrowserViewportMetrics(): ViewportMetrics {
  const innerWidth = typeof window !== "undefined" ? window.innerWidth : 390;
  const innerHeight = typeof window !== "undefined" ? window.innerHeight : 844;
  const isDesktop =
    typeof window !== "undefined" && typeof window.matchMedia === "function"
      ? window.matchMedia("(min-width: 48rem)").matches
      : innerWidth >= 768;
  const rootFontPx =
    typeof window !== "undefined" &&
    typeof document !== "undefined" &&
    typeof window.getComputedStyle === "function"
      ? Number.parseFloat(window.getComputedStyle(document.documentElement).fontSize) || 16
      : 16;
  return { innerWidth, innerHeight, isDesktop, rootFontPx };
}

/* Mirrors photographyLightbox.client.ts computePadding + PhotoSwipe ZoomLevel.fit
   so the prefetched srcset candidate usually matches what PhotoSwipe will display.
   If the real lightbox width turns out larger, syncAdoptedImageSizes raises
   img.sizes on adoption so the photo is not left soft. */
export function estimateLightboxSizesWidth(
  width: number,
  height: number,
  metrics: ViewportMetrics = readBrowserViewportMetrics(),
): number {
  const { innerWidth: vw, innerHeight: vh, isDesktop, rootFontPx } = metrics;
  if (!width || !height) return vw;

  const isShort = vh <= 28 * rootFontPx;
  const sideX = isDesktop ? 80 : 12;
  const desiredGapY = isShort ? 8 : isDesktop ? 24 : 12;
  const topH = isShort ? 56 : isDesktop ? 73 : 117;
  const captionH = isShort ? Math.min(72, Math.round(vh * 0.26)) : isDesktop ? 60 : 68;

  const padLeft = Math.min(sideX, Math.max(0, Math.floor((vw - 48) / 2)));
  const padRight = Math.min(sideX, Math.max(0, vw - 48));
  const availHBeforeGap = vh - topH - captionH;
  const gapY =
    availHBeforeGap > desiredGapY * 2 + 48
      ? desiredGapY
      : Math.max(0, Math.floor((availHBeforeGap - 48) / 2));

  const panX = Math.max(48, vw - padLeft - padRight);
  const panY = Math.max(48, vh - Math.max(0, topH + gapY) - Math.max(0, captionH + gapY));
  const fit = Math.min(1, panX / width, panY / height);
  return Math.round(width * fit) || vw;
}

export function readTriggerImageDescriptor(
  trigger: HTMLElement,
): LightboxImageDescriptor | null {
  const src = trigger.dataset.gallerySrc;
  const srcSet = trigger.dataset.gallerySrcset ?? "";
  const width = Number(trigger.dataset.galleryWidth);
  const height = Number(trigger.dataset.galleryHeight);
  if (!src || !Number.isFinite(width) || width <= 0 || !Number.isFinite(height) || height <= 0) {
    return null;
  }
  return { src, srcSet, width, height };
}

export type PrefetchControllerOptions = {
  createImage?: () => HTMLImageElement;
  getViewportMetrics?: () => ViewportMetrics;
  getNavigator?: () => NavigatorWithConnection | undefined;
};

function abortImageElement(img: HTMLImageElement): void {
  img.onload = null;
  img.onerror = null;
  if (typeof img.removeAttribute === "function") {
    img.removeAttribute("src");
    img.removeAttribute("srcset");
  } else {
    img.src = "";
    img.srcset = "";
  }
}

/* When the real lightbox width exceeds the pointerdown estimate, update
   img.sizes on adoption so the browser can upgrade srcset instead of leaving
   the photo soft. Never downgrade an already-larger width. */
export function syncAdoptedImageSizes(
  record: PrefetchedImageRecord,
  displayedImageWidth: number,
): void {
  record.adopted = true;
  const img = record.img;
  const currentLargest =
    Number.parseInt(img.dataset.largestUsedSize ?? "0", 10) || 0;
  const prevLargest = Math.max(currentLargest, record.sizesWidth);
  const realWidth = Number.isFinite(displayedImageWidth)
    ? Math.round(displayedImageWidth)
    : 0;

  if (realWidth > prevLargest) {
    img.sizes = `${realWidth}px`;
    record.sizesWidth = realWidth;
    img.dataset.largestUsedSize = String(realWidth);
    return;
  }

  img.dataset.largestUsedSize = String(prevLargest);
}

export type GalleryPrefetcher = {
  prefetch: (descriptor: LightboxImageDescriptor) => PrefetchedImageRecord | null;
  get: (src: string | undefined) => PrefetchedImageRecord | undefined;
  abort: (
    src: string | undefined,
    expectedRecord?: PrefetchedImageRecord,
  ) => boolean;
  clear: (src: string | undefined) => void;
  reset: () => void;
};

export function createGalleryPrefetcher(
  options: PrefetchControllerOptions = {},
): GalleryPrefetcher {
  const createImage =
    options.createImage ?? (() => new Image());
  const getViewportMetrics =
    options.getViewportMetrics ?? readBrowserViewportMetrics;
  const getNavigator =
    options.getNavigator ??
    (() =>
      typeof navigator !== "undefined"
        ? (navigator as NavigatorWithConnection)
        : undefined);

  const cache = new Map<string, PrefetchedImageRecord>();

  const prefetch = (
    descriptor: LightboxImageDescriptor,
  ): PrefetchedImageRecord | null => {
    if (isSaveDataEnabled(getNavigator())) return null;

    const metrics = getViewportMetrics();
    const sizesWidth = estimateLightboxSizesWidth(
      descriptor.width,
      descriptor.height,
      metrics,
    );

    const existing = cache.get(descriptor.src);
    if (
      existing &&
      !existing.failed &&
      existing.viewportWidth === metrics.innerWidth &&
      existing.sizesWidth >= sizesWidth
    ) {
      return existing;
    }
    if (existing) {
      if (!existing.adopted && !existing.img.parentNode) {
        abortImageElement(existing.img);
      }
      cache.delete(descriptor.src);
    }

    const img = createImage();
    img.decoding = "async";
    /* Define sizes before srcset before src so WebKit/Blink pick the exact candidate. */
    img.sizes = `${sizesWidth}px`;
    if (descriptor.srcSet) {
      img.srcset = descriptor.srcSet;
    }
    img.src = descriptor.src;

    const record: PrefetchedImageRecord = {
      img,
      sizesWidth,
      viewportWidth: metrics.innerWidth,
      failed: false,
      adopted: false,
    };
    cache.set(descriptor.src, record);

    img.addEventListener?.(
      "error",
      () => {
        record.failed = true;
        if (cache.get(descriptor.src) === record) {
          cache.delete(descriptor.src);
        }
      },
      { once: true },
    );

    return record;
  };

  const get = (src: string | undefined): PrefetchedImageRecord | undefined => {
    if (!src) return undefined;
    const record = cache.get(src);
    if (!record || record.failed) return undefined;
    return record;
  };

  const abort = (
    src: string | undefined,
    expectedRecord?: PrefetchedImageRecord,
  ): boolean => {
    if (!src) return false;
    const record = cache.get(src);
    if (!record) return false;
    if (expectedRecord && record !== expectedRecord) return false;
    if (record.adopted || record.img.parentNode) return false;
    abortImageElement(record.img);
    cache.delete(src);
    return true;
  };

  const clear = (src: string | undefined) => {
    if (src) cache.delete(src);
  };

  const reset = () => {
    for (const record of cache.values()) {
      if (!record.adopted && !record.img.parentNode) {
        abortImageElement(record.img);
      } else {
        record.img.onload = null;
        record.img.onerror = null;
      }
    }
    cache.clear();
  };

  return { prefetch, get, abort, clear, reset };
}

export const galleryPrefetcher = createGalleryPrefetcher();

type PointerLikeEvent = Event & {
  isPrimary?: boolean;
  pointerType?: string;
  button?: number;
  ctrlKey?: boolean;
  pointerId?: number;
  clientX?: number;
  clientY?: number;
};

export type BindPointerPrefetchOptions = {
  root: EventTarget;
  win?: EventTarget;
  doc?: EventTarget | null;
  signal: AbortSignal;
  resolveTrigger: (target: EventTarget | null) => HTMLElement | null;
  readDescriptor?: (trigger: HTMLElement) => LightboxImageDescriptor | null;
  prefetcher?: GalleryPrefetcher;
  onWarmViewer?: () => void;
  isSaveData?: () => boolean;
  touchDelayMs?: number;
  moveThresholdPx?: number;
  setTimer?: (fn: () => void, ms: number) => ReturnType<typeof setTimeout>;
  clearTimer?: (id: ReturnType<typeof setTimeout>) => void;
};

export function bindGalleryPointerPrefetch(
  options: BindPointerPrefetchOptions,
): void {
  const {
    root,
    win = typeof window !== "undefined" ? window : root,
    doc = typeof document !== "undefined" ? document : null,
    signal,
    resolveTrigger,
    readDescriptor = readTriggerImageDescriptor,
    prefetcher = galleryPrefetcher,
    onWarmViewer,
    isSaveData = isSaveDataEnabled,
    touchDelayMs = TOUCH_PREFETCH_DELAY_MS,
    moveThresholdPx = TOUCH_MOVE_THRESHOLD_PX,
    setTimer = (fn, ms) => globalThis.setTimeout(fn, ms),
    clearTimer = (id) => globalThis.clearTimeout(id),
  } = options;

  let stopWatchingTouch: (() => void) | null = null;
  let cancelActiveTouch: (() => void) | null = null;

  const clearWatch = () => {
    stopWatchingTouch?.();
    stopWatchingTouch = null;
    cancelActiveTouch = null;
  };

  const cancelPendingTouch = () => {
    cancelActiveTouch?.();
    stopWatchingTouch = null;
    cancelActiveTouch = null;
  };

  signal.addEventListener("abort", cancelPendingTouch, { once: true });

  if (doc) {
    doc.addEventListener(
      "astro:before-swap",
      () => {
        cancelPendingTouch();
        prefetcher.reset();
      },
      { signal },
    );
  }

  root.addEventListener(
    "pointerdown",
    (rawEvent) => {
      const event = rawEvent as PointerLikeEvent;
      cancelPendingTouch();
      if (event.isPrimary === false) {
        return;
      }
      if (isSaveData()) return;

      const trigger = resolveTrigger(event.target);
      if (!trigger) return;

      const descriptor = readDescriptor(trigger);
      if (!descriptor) return;

      const pointerType = event.pointerType ?? "mouse";
      if (pointerType === "mouse") {
        if ((typeof event.button === "number" && event.button !== 0) || event.ctrlKey) {
          return;
        }
        if (signal.aborted || isSaveData()) return;
        prefetcher.prefetch(descriptor);
        onWarmViewer?.();
        return;
      }

      /* Treat pen like touch: wait 90ms before prefetching and keep watching
         until release so scroll/drag gestures do not leave a stale prefetch. */
      if (pointerType !== "touch" && pointerType !== "pen") return;
      if ((typeof event.button === "number" && event.button !== 0) || event.ctrlKey) {
        return;
      }

      const pointerId = event.pointerId;
      const startX = event.clientX ?? 0;
      const startY = event.clientY ?? 0;

      let timerId: ReturnType<typeof setTimeout> | null = null;
      let startedRecord: PrefetchedImageRecord | null = null;

      const onMove = (moveRaw: Event) => {
        const moveEv = moveRaw as PointerLikeEvent;
        if (pointerId !== undefined && moveEv.pointerId !== pointerId) return;
        const dx = (moveEv.clientX ?? startX) - startX;
        const dy = (moveEv.clientY ?? startY) - startY;
        if (Math.hypot(dx, dy) > moveThresholdPx) {
          cancelPendingTouch();
        }
      };

      const onCancel = (cancelRaw: Event) => {
        const cancelEv = cancelRaw as PointerLikeEvent;
        if (pointerId !== undefined && cancelEv.pointerId !== pointerId) return;
        cancelPendingTouch();
      };

      const onUp = (upRaw: Event) => {
        const upEv = upRaw as PointerLikeEvent;
        if (pointerId !== undefined && upEv.pointerId !== pointerId) return;
        clearWatch();
      };

      const onScroll = () => {
        cancelPendingTouch();
      };

      const onSecondPointerDown = (downRaw: Event) => {
        if (downRaw === rawEvent) return;
        const downEv = downRaw as PointerLikeEvent;
        if (
          downEv.isPrimary === false ||
          (pointerId !== undefined &&
            downEv.pointerId !== undefined &&
            downEv.pointerId !== pointerId)
        ) {
          cancelPendingTouch();
        }
      };

      const stopWatching = () => {
        if (timerId !== null) {
          clearTimer(timerId);
          timerId = null;
        }
        win.removeEventListener("pointermove", onMove);
        win.removeEventListener("pointercancel", onCancel);
        win.removeEventListener("pointerup", onUp);
        win.removeEventListener("scroll", onScroll);
        win.removeEventListener("pointerdown", onSecondPointerDown);
      };

      /* After the 90ms timer fires, keep watching until pointerup. On scroll,
         pointercancel, >10px movement, or a second pointer, abort the
         not-yet-adopted image and evict it so a later tap works cleanly.
         Note: an HTTP request already sent for a rest-then-scroll cannot be
         recalled, though aborting stops remaining transfer and clears cache. */
      const cancelAndAbort = () => {
        stopWatching();
        if (startedRecord) {
          const record = startedRecord;
          startedRecord = null;
          prefetcher.abort(descriptor.src, record);
        }
      };

      stopWatchingTouch = stopWatching;
      cancelActiveTouch = cancelAndAbort;

      win.addEventListener("pointermove", onMove, { passive: true });
      win.addEventListener("pointercancel", onCancel, { passive: true });
      win.addEventListener("pointerup", onUp, { passive: true });
      win.addEventListener("scroll", onScroll, { passive: true });
      win.addEventListener("pointerdown", onSecondPointerDown, { passive: true });

      timerId = setTimer(() => {
        timerId = null;
        if (signal.aborted || isSaveData()) {
          clearWatch();
          return;
        }
        const before = prefetcher.get(descriptor.src);
        const record = prefetcher.prefetch(descriptor);
        startedRecord = record !== before ? record : null;
        onWarmViewer?.();
      }, touchDelayMs);
    },
    { passive: true, signal },
  );
}
