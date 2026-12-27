import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import { initLikeButtons } from "../src/utils/likeButton.client.ts";

const rootDir = process.cwd();

const MSG_REJECTED =
  "This like was rejected. Your unconfirmed likes were removed. Please try again.";
const MSG_BUSY =
  "The likes service is busy. Unsent likes were removed; try again shortly.";
const MSG_UNCONFIRMED =
  "The server could not confirm this like. Queued likes were stopped; try again when the connection is stable.";

function makeClassList(initial = []) {
  const set = new Set(initial);
  return {
    add(...names) {
      for (const n of names) set.add(n);
    },
    remove(...names) {
      for (const n of names) set.delete(n);
    },
    toggle(name, force) {
      if (force === undefined) {
        if (set.has(name)) {
          set.delete(name);
          return false;
        }
        set.add(name);
        return true;
      }
      if (force) set.add(name);
      else set.delete(name);
      return force;
    },
    contains(name) {
      return set.has(name);
    },
    toArray() {
      return [...set];
    },
  };
}

function createHarness() {
  const storage = new Map();
  const timers = new Map();
  let nextTimerId = 0;
  let nowMs = 1_800_000_000_000;
  const docTarget = new EventTarget();
  const winTarget = new EventTarget();
  const buttonListeners = new Map();
  const pendingRequests = [];
  let failNextNetwork = false;
  let currentButtons = [];

  const makeLikeFixture = (slug, { floating = true } = {}) => {
    const hintClasses = floating
      ? ["floating-like__status", "visually-hidden"]
      : ["visually-hidden"];
    const hint = {
      textContent: "",
      dataset: {},
      classList: makeClassList(hintClasses),
      isConnected: true,
      scrollHeight: 40,
      clientHeight: 40,
      rect: { left: 100, top: 200, right: 280, bottom: 260, width: 180, height: 60 },
      getBoundingClientRect() {
        return this.rect;
      },
    };
    const button = {
      dataset: { likeSlug: slug },
      style: { setProperty() {} },
      classList: makeClassList(floating ? ["floating-like__button"] : []),
      disabled: false,
      isConnected: true,
      offsetWidth: 48,
      parentElement: {
        querySelector(sel) {
          return sel === "[data-like-hint]" ? hint : null;
        },
      },
      querySelector: () => null,
      closest: () => null,
      addEventListener(name, cb) {
        buttonListeners.set(`${slug}:${name}`, cb);
      },
    };
    return { button, hint };
  };

  const prev = {
    fetch: Object.getOwnPropertyDescriptor(globalThis, "fetch"),
    document: Object.getOwnPropertyDescriptor(globalThis, "document"),
    window: Object.getOwnPropertyDescriptor(globalThis, "window"),
    localStorage: Object.getOwnPropertyDescriptor(globalThis, "localStorage"),
    dateNow: Date.now,
  };

  Date.now = () => nowMs;

  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem: (k) => storage.get(k) ?? null,
      setItem: (k, v) => storage.set(k, v),
    },
  });

  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: Object.assign(winTarget, {
      setTimeout(cb, delay) {
        const id = ++nextTimerId;
        timers.set(id, { cb, delay });
        return id;
      },
      clearTimeout(id) {
        timers.delete(id);
      },
    }),
  });

  Object.defineProperty(globalThis, "document", {
    configurable: true,
    value: Object.assign(docTarget, {
      hidden: false,
      querySelector: () => null,
      querySelectorAll: (sel) => (sel === "[data-like-button]" ? currentButtons : []),
    }),
  });

  Object.defineProperty(globalThis, "fetch", {
    configurable: true,
    value: async (url, options = {}) => {
      if (failNextNetwork) {
        failNextNetwork = false;
        throw new Error("offline");
      }
      let resolve;
      const promise = new Promise((r) => {
        resolve = r;
      });
      pendingRequests.push({ url, options, resolve });
      return promise;
    },
  });

  const flush = () => new Promise((r) => setTimeout(r, 0));
  const click = (btn) => buttonListeners.get(`${btn.dataset.likeSlug}:click`)();
  const reply = (req, status, body) =>
    req.resolve({
      ok: status >= 200 && status < 300,
      status,
      json: async () => body,
    });
  const waitForRequests = async (count) => {
    for (let i = 0; i < 20 && pendingRequests.length < count; i += 1) {
      await flush();
    }
    assert.ok(
      pendingRequests.length >= count,
      `expected at least ${count} fetch requests, got ${pendingRequests.length}`,
    );
  };

  const reset = () => {
    docTarget.dispatchEvent(new Event("astro:before-swap"));
    storage.clear();
    timers.clear();
    pendingRequests.length = 0;
    buttonListeners.clear();
    failNextNetwork = false;
    const floating = makeLikeFixture("post-floating", { floating: true });
    const inline = makeLikeFixture("post-inline", { floating: false });
    currentButtons = [floating.button, inline.button];
    return { floating, inline };
  };

  const restore = () => {
    docTarget.dispatchEvent(new Event("astro:before-swap"));
    Date.now = prev.dateNow;
    for (const [key, desc] of Object.entries(prev)) {
      if (key === "dateNow") continue;
      if (desc) Object.defineProperty(globalThis, key, desc);
      else delete globalThis[key];
    }
  };

  return {
    timers,
    docTarget,
    winTarget,
    pendingRequests,
    advanceNow: (ms) => {
      nowMs += ms;
    },
    setFailNextNetwork: (v) => {
      failNextNetwork = v;
    },
    flush,
    click,
    reply,
    waitForRequests,
    reset,
    restore,
  };
}

function makePointerEvent(type, props = {}) {
  const event = new Event(type);
  Object.assign(event, props);
  return event;
}

test("like failure visibility, 10s auto-dismiss, hover pause, scrollable gating, and Astro cleanup", async (t) => {
  const h = createHarness();
  t.after(() => h.restore());

  await t.test("reveals exact message, schedules ~10s dismiss, survives focus refresh, dismisses on timer/success/navigation", async () => {
    const { floating, inline } = h.reset();
    await initLikeButtons();

    // 1. 404 on floating like button reveals exact message visibly
    h.click(floating.button);
    await h.waitForRequests(1);
    h.reply(h.pendingRequests[0], 404, {});
    await h.flush();

    assert.equal(floating.hint.textContent, MSG_REJECTED);
    assert.equal(
      floating.hint.classList.contains("visually-hidden"),
      false,
      "failure message must remove visually-hidden so sighted visitors see it",
    );
    assert.equal(
      floating.hint.classList.contains("floating-like__status--error"),
      true,
      "floating like button failure must apply floating-like__status--error",
    );
    assert.equal(floating.hint.dataset.likeErrorVisible, "true");
    assert.equal(
      floating.hint.classList.contains("floating-like__status--scrollable"),
      false,
      "non-overflowing message must not enable pointer-events scrollable class",
    );

    // Must schedule an auto-dismiss timer around 10s (8s-12s)
    const dismissTimers = [...h.timers.entries()].filter(
      ([, entry]) => entry.delay >= 8000 && entry.delay <= 12000,
    );
    assert.equal(
      dismissTimers.length,
      1,
      `expected 1 auto-dismiss timer between 8s and 12s, got ${dismissTimers.length}`,
    );

    // Focus refresh while error is visible must NOT prematurely wipe or leave an empty visible box
    h.winTarget.dispatchEvent(new Event("focus"));
    assert.equal(floating.hint.textContent, MSG_REJECTED);
    assert.equal(floating.hint.classList.contains("visually-hidden"), false);

    // 2. Firing the auto-dismiss timer hides the message and clears text & timer
    const [firstTimerId, firstTimer] = dismissTimers[0];
    h.timers.delete(firstTimerId);
    firstTimer.cb();
    assert.equal(floating.hint.classList.contains("visually-hidden"), true);
    assert.equal(floating.hint.classList.contains("floating-like__status--error"), false);
    assert.equal(floating.hint.dataset.likeErrorVisible, undefined);
    assert.equal(floating.hint.textContent, "");
    assert.equal(h.timers.size, 0, "no leaked timers after auto-dismiss");

    // 3. 429 rate-limit shows exact busy text, then next successful like dismisses immediately and clears timer
    h.click(floating.button);
    await h.waitForRequests(2);
    h.reply(h.pendingRequests[1], 429, { error: "rate-limited" });
    await h.flush();
    assert.equal(floating.hint.textContent, MSG_BUSY);
    assert.equal(floating.hint.classList.contains("visually-hidden"), false);
    assert.equal(h.timers.size, 1);

    h.click(floating.button);
    await h.waitForRequests(3);
    h.reply(h.pendingRequests[2], 200, { slug: "post-floating", count: 1 });
    await h.flush();
    assert.equal(floating.hint.classList.contains("visually-hidden"), true);
    assert.equal(floating.hint.classList.contains("floating-like__status--error"), false);
    assert.equal(floating.hint.textContent, "");
    assert.equal(h.timers.size, 0, "successful like must cancel pending dismiss timer");

    // 4. Works for any other (non-floating) like button too, without forcing floating-like positioning class
    h.setFailNextNetwork(true);
    h.click(inline.button);
    await h.flush();
    assert.equal(inline.hint.textContent, MSG_UNCONFIRMED);
    assert.equal(inline.hint.classList.contains("visually-hidden"), false);
    assert.equal(
      inline.hint.classList.contains("floating-like__status--error"),
      false,
      "non-floating like button must not get floating-like fixed/absolute class",
    );
    assert.equal(inline.hint.dataset.likeErrorVisible, "true");
    assert.equal(h.timers.size, 1);

    // 5. Repeated failure replaces timer rather than leaking a second timer
    h.click(inline.button);
    await h.waitForRequests(4);
    h.reply(h.pendingRequests[3], 500, {});
    await h.flush();
    assert.equal(inline.hint.textContent, MSG_UNCONFIRMED);
    assert.equal(h.timers.size, 1, "repeated failure must replace existing timer, not leak");

    // 6. Astro navigation (astro:before-swap) dismisses visible failure and clears all timers
    h.docTarget.dispatchEvent(new Event("astro:before-swap"));
    assert.equal(inline.hint.classList.contains("visually-hidden"), true);
    assert.equal(inline.hint.dataset.likeErrorVisible, undefined);
    assert.equal(inline.hint.textContent, "");
    assert.equal(h.timers.size, 0, "astro:before-swap must clear all pending failure timers");

    // 7. Disconnected button (e.g. fetch resolves after navigation) must not schedule a leaked timer
    h.click(floating.button);
    await h.waitForRequests(5);
    floating.button.isConnected = false;
    h.reply(h.pendingRequests[4], 404, {});
    await h.flush();
    assert.equal(h.timers.size, 0, "disconnected button failure must not schedule a leaked timer");
  });

  await t.test("pauses auto-dismiss on pointermove inside hint rect and resumes on outside, zero-size box, pointerleave, or blur", async () => {
    const { floating } = h.reset();
    await initLikeButtons();

    h.click(floating.button);
    await h.waitForRequests(1);
    h.reply(h.pendingRequests[0], 500, {});
    await h.flush();

    assert.equal(h.timers.size, 1);
    const initialDelay = [...h.timers.values()][0].delay;
    assert.ok(initialDelay >= 8000 && initialDelay <= 12000);

    // 4s elapse, then pointer moves inside message rect -> timer pauses
    h.advanceNow(4000);
    h.docTarget.dispatchEvent(makePointerEvent("pointermove", { pointerType: "mouse", clientX: 150, clientY: 220 }));
    assert.equal(h.timers.size, 0, "pointermove inside hint rect must pause auto-dismiss timer");

    // Focus refresh while paused must not wipe the visible message
    h.winTarget.dispatchEvent(new Event("focus"));
    assert.equal(floating.hint.textContent, MSG_UNCONFIRMED);
    assert.equal(floating.hint.classList.contains("visually-hidden"), false);

    // Time passing while hovered does not consume remaining time
    h.advanceNow(15000);
    assert.equal(h.timers.size, 0);

    // Moving pointer outside resumes with remaining ~6s
    h.docTarget.dispatchEvent(makePointerEvent("pointermove", { pointerType: "mouse", clientX: 10, clientY: 10 }));
    assert.equal(h.timers.size, 1, "pointermove outside hint rect must resume auto-dismiss timer");
    assert.equal([...h.timers.values()][0].delay, initialDelay - 4000, "resumed timer must use remaining duration");

    // Pause again after 2s, then hide dock (zero-size box): pointermove counts as outside and resumes
    h.advanceNow(2000);
    h.docTarget.dispatchEvent(makePointerEvent("pointermove", { pointerType: "mouse", clientX: 150, clientY: 220 }));
    assert.equal(h.timers.size, 0);
    floating.hint.rect = { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 };
    h.advanceNow(5000);
    h.docTarget.dispatchEvent(makePointerEvent("pointermove", { pointerType: "mouse", clientX: 0, clientY: 0 }));
    assert.equal(h.timers.size, 1, "zero-size message box must count as outside and resume timer");
    assert.equal([...h.timers.values()][0].delay, initialDelay - 6000);

    // Restore rect; pause and verify document pointerleave and window blur resume
    floating.hint.rect = { left: 100, top: 200, right: 280, bottom: 260, width: 180, height: 60 };
    h.advanceNow(1000);
    h.docTarget.dispatchEvent(makePointerEvent("pointermove", { pointerType: "mouse", clientX: 150, clientY: 220 }));
    assert.equal(h.timers.size, 0);
    h.advanceNow(10000);
    h.docTarget.dispatchEvent(new Event("pointerleave"));
    assert.equal(h.timers.size, 1, "pointerleave on document must resume dismiss");
    assert.equal([...h.timers.values()][0].delay, initialDelay - 7000);

    h.docTarget.dispatchEvent(makePointerEvent("pointermove", { pointerType: "mouse", clientX: 150, clientY: 220 }));
    assert.equal(h.timers.size, 0);
    h.winTarget.dispatchEvent(new Event("blur"));
    assert.equal(h.timers.size, 1, "window blur must resume dismiss");

    // Touch pointermove inside rect must NOT pause auto-dismiss
    h.docTarget.dispatchEvent(makePointerEvent("pointermove", { pointerType: "touch", clientX: 150, clientY: 220 }));
    assert.equal(h.timers.size, 1, "touch pointermove must not pause dismiss");

    // Firing resumed timer dismisses cleanly
    const [timerId, timer] = [...h.timers.entries()][0];
    h.timers.delete(timerId);
    timer.cb();
    assert.equal(floating.hint.classList.contains("visually-hidden"), true);
    assert.equal(floating.hint.textContent, "");
    assert.equal(h.timers.size, 0);
  });

  await t.test("enables scrollable pointer-events class only when message actually overflows, and updates on resize", async () => {
    const { floating } = h.reset();
    await initLikeButtons();

    floating.hint.scrollHeight = 140;
    floating.hint.clientHeight = 80;
    h.click(floating.button);
    await h.waitForRequests(1);
    h.reply(h.pendingRequests[0], 500, {});
    await h.flush();

    assert.equal(floating.hint.classList.contains("floating-like__status--scrollable"), true);
    assert.equal(floating.hint.dataset.likeErrorScrollable, "true");

    // Resize where it no longer needs to scroll removes scrollable class
    floating.hint.scrollHeight = 80;
    floating.hint.clientHeight = 80;
    h.winTarget.dispatchEvent(new Event("resize"));
    assert.equal(floating.hint.classList.contains("floating-like__status--scrollable"), false);
    assert.equal(floating.hint.dataset.likeErrorScrollable, undefined);

    // Dismiss clears state cleanly
    h.docTarget.dispatchEvent(new Event("astro:before-swap"));
    assert.equal(floating.hint.classList.contains("floating-like__status--scrollable"), false);
    assert.equal(h.timers.size, 0);
  });
});

test("FloatingLikeButton announces failure once (single live region) and _floating-like.scss enforces strict error rules", async () => {
  const [component, scss] = await Promise.all([
    readFile(join(rootDir, "src/components/FloatingLikeButton.astro"), "utf8"),
    readFile(join(rootDir, "src/pages/blog/_floating-like.scss"), "utf8"),
  ]);

  const liveMatches = component.match(/aria-live\s*=/g) ?? [];
  assert.equal(liveMatches.length, 1, "FloatingLikeButton must keep exactly one aria-live region");
  assert.doesNotMatch(
    component,
    /role\s*=\s*["'](?:alert|status)["']/,
    "FloatingLikeButton must not add a duplicate alert/status live region",
  );
  assert.ok(
    component.includes('class="floating-like__status visually-hidden"'),
    "FloatingLikeButton must keep initial visually-hidden status element",
  );

  // Strict single-block extraction (never crosses braces)
  const errorBlockMatch = scss.match(/(?:^|\n)\.floating-like__status--error\s*\{([^{}]*)\}/);
  assert.ok(errorBlockMatch, "SCSS must define a .floating-like__status--error rule block");
  const errorDecls = errorBlockMatch[1];
  assert.match(errorDecls, /\bposition\s*:\s*absolute\s*;/, "error message must be position: absolute");
  assert.match(errorDecls, /\bpointer-events\s*:\s*none\s*;/, "non-scrolling error message must not block taps underneath");

  const fontSizeMatch = errorDecls.match(/\bfont-size\s*:\s*([0-9.]+)rem\s*;/);
  assert.ok(fontSizeMatch, "error message must declare font-size in rem");
  assert.ok(
    Number(fontSizeMatch[1]) >= 0.875,
    `error message font-size must be at least 0.875rem, got ${fontSizeMatch[1]}rem`,
  );

  const scrollableBlockMatch = scss.match(
    /(?:^|\n)\.floating-like__status--error\.floating-like__status--scrollable\s*\{([^{}]*)\}/,
  );
  assert.ok(scrollableBlockMatch, "SCSS must define .floating-like__status--error.floating-like__status--scrollable");
  assert.match(
    scrollableBlockMatch[1],
    /\bpointer-events\s*:\s*auto\s*;/,
    "scrollable error message must re-enable pointer-events: auto",
  );

  const reduceBlocks = [
    ...scss.matchAll(/@media\s*\(\s*prefers-reduced-motion\s*:\s*reduce\s*\)\s*\{((?:[^{}]|\{[^{}]*\})*)\}/g),
  ].map((m) => m[1]);
  assert.ok(reduceBlocks.length > 0, "SCSS must include a prefers-reduced-motion: reduce block");

  const reducedErrorRules = [];
  for (const block of reduceBlocks) {
    for (const rule of block.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      const selectors = rule[1].split(",").map((s) => s.trim());
      if (selectors.includes(".floating-like__status--error")) {
        reducedErrorRules.push(rule[2]);
      }
    }
  }
  assert.ok(
    reducedErrorRules.some((decls) => /\banimation\s*:\s*none\s*;/.test(decls)),
    "prefers-reduced-motion: reduce must explicitly set animation: none on .floating-like__status--error",
  );
});
