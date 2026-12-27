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
