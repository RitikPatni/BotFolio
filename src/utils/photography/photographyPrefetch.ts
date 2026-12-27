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
   so the prefetched srcset candidate matches what PhotoSwipe will display. */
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

export type GalleryPrefetcher = {
  prefetch: (descriptor: LightboxImageDescriptor) => PrefetchedImageRecord | null;
  get: (src: string | undefined) => PrefetchedImageRecord | undefined;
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

    const existing = cache.get(descriptor.src);
    if (existing && !existing.failed) {
      return existing;
    }
    if (existing) {
      cache.delete(descriptor.src);
    }

    const metrics = getViewportMetrics();
    const sizesWidth = estimateLightboxSizesWidth(
      descriptor.width,
      descriptor.height,
      metrics,
    );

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

  const clear = (src: string | undefined) => {
    if (src) cache.delete(src);
  };

  const reset = () => {
    cache.clear();
  };

  return { prefetch, get, clear, reset };
}

export const galleryPrefetcher = createGalleryPrefetcher();

type PointerLikeEvent = Event & {
  isPrimary?: boolean;
  pointerType?: string;
  button?: number;
  pointerId?: number;
  clientX?: number;
  clientY?: number;
};

export type BindPointerPrefetchOptions = {
  root: EventTarget;
  win?: EventTarget;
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

  let cancelPendingTouch: (() => void) | null = null;

  const clearPendingTouch = () => {
    cancelPendingTouch?.();
    cancelPendingTouch = null;
  };

  signal.addEventListener("abort", clearPendingTouch, { once: true });

  root.addEventListener(
    "pointerdown",
    (rawEvent) => {
      const event = rawEvent as PointerLikeEvent;
      if (event.isPrimary === false) return;
      if (isSaveData()) return;

      const trigger = resolveTrigger(event.target);
      if (!trigger) return;

      const descriptor = readDescriptor(trigger);
      if (!descriptor) return;

      clearPendingTouch();

      const startPrefetch = () => {
        if (signal.aborted || isSaveData()) return;
        prefetcher.prefetch(descriptor);
        onWarmViewer?.();
      };

      const pointerType = event.pointerType ?? "mouse";
      if (pointerType === "mouse" || pointerType === "pen") {
        if (typeof event.button === "number" && event.button !== 0) return;
        startPrefetch();
        return;
      }

      if (pointerType !== "touch") return;

      const pointerId = event.pointerId;
      const startX = event.clientX ?? 0;
      const startY = event.clientY ?? 0;

      let timerId: ReturnType<typeof setTimeout> | null = null;

      const onMove = (moveRaw: Event) => {
        const moveEv = moveRaw as PointerLikeEvent;
        if (pointerId !== undefined && moveEv.pointerId !== pointerId) return;
        const dx = (moveEv.clientX ?? startX) - startX;
        const dy = (moveEv.clientY ?? startY) - startY;
        if (Math.hypot(dx, dy) > moveThresholdPx) {
          clearPendingTouch();
        }
      };

      const onCancelOrUp = (endRaw: Event) => {
        const endEv = endRaw as PointerLikeEvent;
        if (pointerId !== undefined && endEv.pointerId !== pointerId) return;
        clearPendingTouch();
      };

      const onScroll = () => {
        clearPendingTouch();
      };

      const cleanup = () => {
        if (timerId !== null) {
          clearTimer(timerId);
          timerId = null;
        }
        win.removeEventListener("pointermove", onMove);
        win.removeEventListener("pointercancel", onCancelOrUp);
        win.removeEventListener("pointerup", onCancelOrUp);
        win.removeEventListener("scroll", onScroll);
      };

      cancelPendingTouch = cleanup;

      win.addEventListener("pointermove", onMove, { passive: true });
      win.addEventListener("pointercancel", onCancelOrUp, { passive: true });
      win.addEventListener("pointerup", onCancelOrUp, { passive: true });
      win.addEventListener("scroll", onScroll, { passive: true });

      timerId = setTimer(() => {
        timerId = null;
        clearPendingTouch();
        startPrefetch();
      }, touchDelayMs);
    },
    { passive: true, signal },
  );
}
