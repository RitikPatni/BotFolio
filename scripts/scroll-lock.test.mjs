import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";

const rootDir = process.cwd();

test("all modal overlays use the single shared scrollLock module (no ad-hoc html overflow locks)", async () => {
  const [baseLayout, searchDialog, galleryLightbox, postEnhance, blogSlug] = await Promise.all([
    readFile(join(rootDir, "src/utils/layout/baseLayout.client.ts"), "utf8"),
    readFile(join(rootDir, "src/utils/search/dialog.client.ts"), "utf8"),
    readFile(join(rootDir, "src/utils/photography/photographyLightbox.client.ts"), "utf8"),
    readFile(join(rootDir, "src/utils/blog/postEnhance.client.ts"), "utf8"),
    readFile(join(rootDir, "src/pages/blog/[...slug].astro"), "utf8"),
  ]);

  for (const [name, source] of [
    ["baseLayout.client.ts", baseLayout],
    ["dialog.client.ts", searchDialog],
    ["photographyLightbox.client.ts", galleryLightbox],
    ["postEnhance.client.ts", postEnhance],
  ]) {
    assert.match(source, /scrollLock\.client/, `${name} must import shared scrollLock.client`);
    assert.match(source, /acquireScrollLock\(/, `${name} must call acquireScrollLock`);
    assert.match(source, /releaseScrollLock\(/, `${name} must call releaseScrollLock`);
    assert.doesNotMatch(
      source,
      /documentElement\.style\.overflow\s*=\s*["']hidden["']/,
      `${name} must not implement its own ad-hoc html overflow lock`,
    );
  }

  assert.match(blogSlug, /postEnhance\.client/, "blog/[...slug].astro must use postEnhance.client");
});

test("shared scrollLock core logic: ref-counted tokens, touch/wheel/keyboard guards, PhotoSwipe pass-through, exact scroll restore", async () => {
  const { createScrollLockManager } = await import("../src/utils/layout/scrollLock.client.ts");

  const makeStyle = () => {
    const map = new Map();
    return {
      get overflow() { return map.get("overflow") ?? ""; },
      set overflow(v) { map.set("overflow", v); },
      get overscrollBehavior() { return map.get("overscroll-behavior") ?? ""; },
      set overscrollBehavior(v) { map.set("overscroll-behavior", v); },
      get paddingInlineEnd() { return map.get("padding-inline-end") ?? ""; },
      set paddingInlineEnd(v) { map.set("padding-inline-end", v); },
      setProperty(k, v) { map.set(k, v); },
      getPropertyValue(k) { return map.get(k) ?? ""; },
      removeProperty(k) { map.delete(k); },
    };
  };

  const attrs = new Set();
  const docTarget = new EventTarget();
  const winTarget = new EventTarget();
  const docEl = {
    style: makeStyle(),
    clientWidth: 1265,
    setAttribute(k) { attrs.add(k); },
    removeAttribute(k) { attrs.delete(k); },
    hasAttribute(k) { return attrs.has(k); },
  };
  const body = { style: makeStyle() };
  let scrollX = 0;
  let scrollY = 500;
  const scrollCalls = [];

  const win = Object.assign(winTarget, {
    innerWidth: 1280,
    scrollTo(opts) {
      scrollCalls.push(opts);
      if (typeof opts === "object") {
        scrollX = opts.left ?? scrollX;
        scrollY = opts.top ?? scrollY;
      }
    },
    getComputedStyle(el) {
      return el._computedStyle ?? { overflowY: "visible", overflowX: "visible" };
    },
  });
  Object.defineProperties(win, {
    scrollX: { get: () => scrollX, configurable: true },
    scrollY: { get: () => scrollY, configurable: true },
  });

  const doc = Object.assign(docTarget, {
    documentElement: docEl,
    body,
    activeElement: null,
  });

  const makeEl = ({
    tagName = "DIV",
    parentElement = null,
    scrollTop = 0,
    scrollHeight = 100,
    clientHeight = 100,
    scrollLeft = 0,
    scrollWidth = 100,
    clientWidth = 100,
    overflowY = "visible",
    overflowX = "visible",
    matchesSelector = () => false,
    isContentEditable = false,
  } = {}) => {
    const el = {
      tagName,
      parentElement,
      scrollTop,
      scrollHeight,
      clientHeight,
      scrollLeft,
      scrollWidth,
      clientWidth,
      isContentEditable,
      _computedStyle: { overflowY, overflowX },
      contains(node) {
        let cur = node;
        while (cur) {
          if (cur === el) return true;
          cur = cur.parentElement;
        }
        return false;
      },
      closest(sel) {
        let cur = el;
        while (cur) {
          if (cur._matchesSelector(sel)) return cur;
          cur = cur.parentElement;
        }
        return null;
      },
      _matchesSelector: matchesSelector,
    };
    return el;
  };

  const lock = createScrollLockManager({ doc, win });
  const overlayA = makeEl();
  const overlayB = makeEl();
  const nonScrollChild = makeEl({ parentElement: overlayA });
  const scrollChild = makeEl({
    parentElement: overlayA,
    overflowY: "auto",
    scrollTop: 40,
    scrollHeight: 400,
    clientHeight: 200,
  });
  const pswpStage = makeEl({
    parentElement: overlayB,
    matchesSelector: (sel) => sel === ".pswp",
  });

  // 1. Acquire lock A: applies html overflow:hidden, overscroll-behavior:none, scrollbar compensation (15px)
  lock.acquire("overlay-a", { root: overlayA });
  assert.equal(lock.isLocked(), true);
  assert.equal(docEl.style.overflow, "hidden");
  assert.equal(docEl.style.overscrollBehavior, "none");
  assert.equal(body.style.overscrollBehavior, "none");
  assert.equal(body.style.paddingInlineEnd, "15px");
  assert.equal(docEl.hasAttribute("data-scroll-locked"), true);

  // 2. Touch drag on non-scrollable element inside overlay is preventDefaulted
  const dispatchTouch = (type, target, clientX, clientY) => {
    const ev = new Event(type, { cancelable: true });
    Object.defineProperty(ev, "target", { value: target });
    ev.touches = [{ clientX, clientY }];
    doc.dispatchEvent(ev);
    return ev;
  };
  dispatchTouch("touchstart", nonScrollChild, 100, 300);
  const moveNonScroll = dispatchTouch("touchmove", nonScrollChild, 100, 200);
  assert.equal(moveNonScroll.defaultPrevented, true, "touchmove on non-scrollable overlay area must preventDefault");

  // 3. Touch drag inside overflowing scrollChild: allowed in middle, prevented past top/bottom boundary
  dispatchTouch("touchstart", scrollChild, 100, 300);
  const moveMid = dispatchTouch("touchmove", scrollChild, 100, 250);
  assert.equal(moveMid.defaultPrevented, false, "touchmove inside scrollable region with room must be allowed");

  scrollChild.scrollTop = 0;
  dispatchTouch("touchstart", scrollChild, 100, 300);
  const movePastTop = dispatchTouch("touchmove", scrollChild, 100, 360);
  assert.equal(movePastTop.defaultPrevented, true, "touchmove pulling down at scrollTop=0 must preventDefault");

  scrollChild.scrollTop = 200; // 200 + 200 === 400 (bottom)
  dispatchTouch("touchstart", scrollChild, 100, 300);
  const movePastBottom = dispatchTouch("touchmove", scrollChild, 100, 240);
  assert.equal(movePastBottom.defaultPrevented, true, "touchmove pushing up at bottom must preventDefault");

  // 4. Overlapping lock B with PhotoSwipe pass-through
  lock.acquire("overlay-b", { root: overlayB, allowNativeTouchSelector: ".pswp" });
  dispatchTouch("touchstart", pswpStage, 100, 300);
  const movePswp = dispatchTouch("touchmove", pswpStage, 100, 450);
  assert.equal(movePswp.defaultPrevented, false, "touchmove inside .pswp must NOT be intercepted");

  // 5. Releasing lock A while lock B is still held keeps lock active
  lock.release("overlay-a");
  assert.equal(lock.isLocked(), true, "releasing one of two locks must keep document locked");
  assert.equal(docEl.style.overflow, "hidden");

  // 6. Simulate scroll drift (e.g. iOS keyboard) -> releasing last lock restores exact scrollY instantaneously
  scrollY = 420;
  lock.release("overlay-b");
  assert.equal(lock.isLocked(), false);
  assert.equal(docEl.style.overflow, "");
  assert.equal(body.style.paddingInlineEnd, "");
  assert.equal(docEl.hasAttribute("data-scroll-locked"), false);
  assert.equal(scrollY, 500, "releasing last lock must restore drifted scrollY to 500");
  assert.deepEqual(scrollCalls.at(-1), { left: 0, top: 500, behavior: "instant" });

  // 7. releaseAll with restoreScroll: false (navigation / astro:before-swap) does not call scrollTo
  scrollY = 300;
  lock.acquire("nav-test", { root: overlayA });
  scrollY = 0;
  const countBefore = scrollCalls.length;
  lock.releaseAll({ restoreScroll: false });
  assert.equal(lock.isLocked(), false);
  assert.equal(scrollCalls.length, countBefore, "releaseAll({ restoreScroll: false }) must not fight navigation scroll");
});

test("overlay CSS touch-action never blocks pinch-zoom (uses pan-y pinch-zoom / pinch-zoom)", async () => {
  const files = [
    "src/layouts/BaseLayout/BaseLayout.scss",
    "src/components/search/_dialog.scss",
    "src/pages/photography/_photography.lightbox.metadata.scss",
    "src/pages/photography/_photography.lightbox.shell.scss",
    "src/pages/blog/_slug.scss",
  ];
  for (const relPath of files) {
    const css = await readFile(join(rootDir, relPath), "utf8");
    assert.doesNotMatch(
      css,
      /touch-action:\s*(?:pan-y|none)\s*;/,
      `${relPath} must allow pinch-zoom (use 'pan-y pinch-zoom' or 'pinch-zoom', not bare 'pan-y' or 'none')`,
    );
  }
});

test("scrollLock never blocks zoom (ctrl+wheel, multi-touch, visualViewport.scale > 1.01), handles touch axis & text inputs, and skips stale scrollY after rotation", async () => {
  const { createScrollLockManager } = await import("../src/utils/layout/scrollLock.client.ts");

  const makeStyle = () => {
    const map = new Map();
    return {
      get overflow() { return map.get("overflow") ?? ""; },
      set overflow(v) { map.set("overflow", v); },
      get overscrollBehavior() { return map.get("overscroll-behavior") ?? ""; },
      set overscrollBehavior(v) { map.set("overscroll-behavior", v); },
      get paddingInlineEnd() { return map.get("padding-inline-end") ?? ""; },
      set paddingInlineEnd(v) { map.set("padding-inline-end", v); },
      setProperty(k, v) { map.set(k, v); },
      getPropertyValue(k) { return map.get(k) ?? ""; },
      removeProperty(k) { map.delete(k); },
    };
  };

  const attrs = new Set();
  const docTarget = new EventTarget();
  const winTarget = new EventTarget();
  const docEl = {
    style: makeStyle(),
    clientWidth: 390,
    setAttribute(k) { attrs.add(k); },
    removeAttribute(k) { attrs.delete(k); },
    hasAttribute(k) { return attrs.has(k); },
  };
  const body = { style: makeStyle() };
  let scrollX = 0;
  let scrollY = 500;
  let innerWidth = 390;
  let viewportScale = 1;
  const scrollCalls = [];

  const win = Object.assign(winTarget, {
    visualViewport: {
      get scale() { return viewportScale; },
    },
    scrollTo(opts) {
      scrollCalls.push(opts);
      if (typeof opts === "object") {
        scrollX = opts.left ?? scrollX;
        scrollY = opts.top ?? scrollY;
      }
    },
    getComputedStyle(el) {
      return el._computedStyle ?? { overflowY: "visible", overflowX: "visible" };
    },
  });
  Object.defineProperties(win, {
    innerWidth: { get: () => innerWidth, set: (v) => { innerWidth = v; }, configurable: true },
    scrollX: { get: () => scrollX, configurable: true },
    scrollY: { get: () => scrollY, configurable: true },
  });

  const doc = Object.assign(docTarget, {
    documentElement: docEl,
    body,
    activeElement: null,
  });

  const makeEl = ({
    tagName = "DIV",
    type = undefined,
    parentElement = null,
    scrollTop = 0,
    scrollHeight = 100,
    clientHeight = 100,
    scrollLeft = 0,
    scrollWidth = 100,
    clientWidth = 100,
    overflowY = "visible",
    overflowX = "visible",
    isContentEditable = false,
  } = {}) => {
    const el = {
      tagName,
      type,
      parentElement,
      scrollTop,
      scrollHeight,
      clientHeight,
      scrollLeft,
      scrollWidth,
      clientWidth,
      isContentEditable,
      _computedStyle: { overflowY, overflowX },
      getAttribute(name) {
        return name === "type" ? (type ?? null) : null;
      },
      contains(node) {
        let cur = node;
        while (cur) {
          if (cur === el) return true;
          cur = cur.parentElement;
        }
        return false;
      },
      closest() { return null; },
    };
    return el;
  };

  const lock = createScrollLockManager({ doc, win });
  const overlay = makeEl();
  const nonScrollChild = makeEl({ parentElement: overlay });
  const textInput = makeEl({ tagName: "INPUT", type: "text", parentElement: overlay });
  const verticalList = makeEl({
    parentElement: overlay,
    overflowY: "auto",
    scrollTop: 50,
    scrollHeight: 500,
    clientHeight: 200,
  });

  const dispatchTouch = (type, target, touches) => {
    const ev = new Event(type, { cancelable: true });
    Object.defineProperty(ev, "target", { value: target });
    ev.touches = touches;
    doc.dispatchEvent(ev);
    return ev;
  };

  const dispatchWheel = (target, { deltaX = 0, deltaY = 0, ctrlKey = false } = {}) => {
    const ev = new Event("wheel", { cancelable: true });
    Object.defineProperty(ev, "target", { value: target });
    ev.deltaX = deltaX;
    ev.deltaY = deltaY;
    ev.ctrlKey = ctrlKey;
    doc.dispatchEvent(ev);
    return ev;
  };

  lock.acquire("test", { root: overlay });

  // 1a. Ctrl+wheel (trackpad pinch-to-zoom / browser zoom) is never blocked
  const ctrlWheel = dispatchWheel(nonScrollChild, { deltaY: -40, ctrlKey: true });
  assert.equal(ctrlWheel.defaultPrevented, false, "ctrlKey wheel zoom must never be prevented");

  // 1b. Multi-touch is never blocked
  const pinchMove = dispatchTouch("touchmove", nonScrollChild, [
    { clientX: 100, clientY: 200 },
    { clientX: 200, clientY: 300 },
  ]);
  assert.equal(pinchMove.defaultPrevented, false, "multi-touch touchmove must never be prevented");

  // 1c. When visualViewport.scale > 1.01, single-finger touch and wheel panning are never blocked;
  // fractional noise <= 1.01 (e.g. 1.005) still stays locked.
  viewportScale = 1.005;
  dispatchTouch("touchstart", nonScrollChild, [{ clientX: 100, clientY: 300 }]);
  const nearOneTouch = dispatchTouch("touchmove", nonScrollChild, [{ clientX: 100, clientY: 220 }]);
  assert.equal(nearOneTouch.defaultPrevented, true, "touchmove at visualViewport.scale <= 1.01 must stay locked");
  const nearOneWheel = dispatchWheel(nonScrollChild, { deltaY: 120, ctrlKey: false });
  assert.equal(nearOneWheel.defaultPrevented, true, "wheel at visualViewport.scale <= 1.01 must stay locked");

  viewportScale = 1.5;
  dispatchTouch("touchstart", nonScrollChild, [{ clientX: 100, clientY: 300 }]);
  const zoomedPan = dispatchTouch("touchmove", nonScrollChild, [{ clientX: 100, clientY: 220 }]);
  assert.equal(zoomedPan.defaultPrevented, false, "touchmove while visualViewport.scale > 1.01 must never be prevented");
  const zoomedWheel = dispatchWheel(nonScrollChild, { deltaY: 120, ctrlKey: false });
  assert.equal(zoomedWheel.defaultPrevented, false, "wheel while visualViewport.scale > 1.01 must never be prevented");
  viewportScale = 1;

  // 2a. Zero movement is ignored (must not preventDefault)
  dispatchTouch("touchstart", verticalList, [{ clientX: 100, clientY: 300 }]);
  const zeroMove = dispatchTouch("touchmove", verticalList, [{ clientX: 100, clientY: 300 }]);
  assert.equal(zeroMove.defaultPrevented, false, "zero-movement touchmove must be ignored");

  // 2b. Slightly diagonal first move below threshold still scrolls vertical list once vertical intent dominates
  dispatchTouch("touchstart", verticalList, [{ clientX: 100, clientY: 300 }]);
  const firstDiag = dispatchTouch("touchmove", verticalList, [{ clientX: 103, clientY: 298 }]);
  assert.equal(firstDiag.defaultPrevented, false, "sub-threshold slightly diagonal first move must not cancel scroll");
  const commitVert = dispatchTouch("touchmove", verticalList, [{ clientX: 104, clientY: 288 }]);
  assert.equal(commitVert.defaultPrevented, false, "vertical move after slight diagonal start must commit y-axis and scroll");
  // Once axis is locked to y, a later horizontal drift step must keep using y-axis (not flip to x and cancel)
  const driftAfterLock = dispatchTouch("touchmove", verticalList, [{ clientX: 112, clientY: 286 }]);
  assert.equal(driftAfterLock.defaultPrevented, false, "horizontal drift after y-axis lock must stay on y-axis");
  dispatchTouch("touchend", verticalList, []);

  // 2c. Text input caret/selection drag is exempt
  dispatchTouch("touchstart", textInput, [{ clientX: 80, clientY: 50 }]);
  const inputDrag = dispatchTouch("touchmove", textInput, [{ clientX: 140, clientY: 50 }]);
  assert.equal(inputDrag.defaultPrevented, false, "touchmove on text input must be exempt for caret/selection drag");
  dispatchTouch("touchend", textInput, []);

  // 4. Rotation (viewport width change while locked) must NOT restore stale pixel scrollY
  scrollY = 320;
  innerWidth = 844;
  const callsBeforeRotateRelease = scrollCalls.length;
  lock.release("test");
  assert.equal(
    scrollCalls.length,
    callsBeforeRotateRelease,
    "releasing lock after viewport width changed (rotation) must not call scrollTo with stale pixel scrollY",
  );
  assert.equal(scrollY, 320, "scrollY must remain at post-rotation position");

  // 3. preserveOnPageShow keeps lock active across bfcache pageshow restore while releasing non-preserved locks
  innerWidth = 390;
  scrollY = 500;
  lock.acquire("menu", { root: overlay });
  lock.acquire("photo", { root: overlay, preserveOnPageShow: true });
  lock.handlePageShow();
  assert.equal(lock.isLocked(), true, "preserveOnPageShow lock must stay active on bfcache pageshow");
  lock.release("photo");
  assert.equal(lock.isLocked(), false, "releasing preserved lock unlocks when non-preserved locks were cleared on pageshow");
});

test("pageshow/bfcache in photographyLightbox does not call history.back() and blog diagrams sync theme inline before deferred module", async () => {
  const [galleryLightbox, blogSlug, baseLayoutAstro, postEnhance] = await Promise.all([
    readFile(join(rootDir, "src/utils/photography/photographyLightbox.client.ts"), "utf8"),
    readFile(join(rootDir, "src/pages/blog/[...slug].astro"), "utf8"),
    readFile(join(rootDir, "src/layouts/BaseLayout/BaseLayout.astro"), "utf8"),
    readFile(join(rootDir, "src/utils/blog/postEnhance.client.ts"), "utf8"),
  ]);

  assert.match(
    galleryLightbox,
    /preserveOnPageShow:\s*true/,
    "photographyLightbox must preserve its scroll lock across bfcache pageshow",
  );
  assert.doesNotMatch(
    galleryLightbox,
    /addEventListener\(\s*["']pageshow["'][\s\S]{0,220}closeInstant\(\)/,
    "photographyLightbox pageshow must not call closeInstant() (which triggers history.back())",
  );
  assert.match(
    blogSlug,
    /<script\s+is:inline\s+data-astro-rerun>[\s\S]*?source\[srcset\*="\.dark\."\]/,
    "blog/[...slug].astro must sync diagram theme synchronously inline before first paint",
  );
  assert.match(
    baseLayoutAstro,
    /source\[srcset\*="\.dark\."\]/,
    "BaseLayout.astro must sync diagram theme sources",
  );
  assert.match(
    baseLayoutAstro,
    /astro:before-swap[\s\S]*?syncDiagramSources\(event\.newDocument/,
    "BaseLayout.astro must sync diagram theme on astro:before-swap to avoid ClientRouter flash",
  );
  assert.doesNotMatch(
    postEnhance,
    /\(isDark\s*&&\s*darkSource\?\.getAttribute\("srcset"\)\)\s*\|\|\s*img\.currentSrc/,
    "openDiagram must not fall back to a stale dark currentSrc when site theme is light",
  );
});
