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
  const docTarget = new EventTarget();
  const winTarget = new EventTarget();
  const buttonListeners = new Map();
  const pendingRequests = [];
  let failNextNetwork = false;

  const makeLikeFixture = (slug, { floating = true } = {}) => {
    const hintClasses = floating
      ? ["floating-like__status", "visually-hidden"]
      : ["visually-hidden"];
    const hint = {
      textContent: "",
      dataset: {},
      classList: makeClassList(hintClasses),
      isConnected: true,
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

  const floating = makeLikeFixture("post-floating", { floating: true });
  const inline = makeLikeFixture("post-inline", { floating: false });
  const buttons = [floating.button, inline.button];

  const prev = {
    fetch: Object.getOwnPropertyDescriptor(globalThis, "fetch"),
    document: Object.getOwnPropertyDescriptor(globalThis, "document"),
    window: Object.getOwnPropertyDescriptor(globalThis, "window"),
    localStorage: Object.getOwnPropertyDescriptor(globalThis, "localStorage"),
  };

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
      querySelectorAll: (sel) => (sel === "[data-like-button]" ? buttons : []),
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

  const restore = () => {
    for (const [key, desc] of Object.entries(prev)) {
      if (desc) Object.defineProperty(globalThis, key, desc);
      else delete globalThis[key];
    }
  };

  return {
    floating,
    inline,
    timers,
    docTarget,
    winTarget,
    pendingRequests,
    setFailNextNetwork: (v) => {
      failNextNetwork = v;
    },
    flush,
    click,
    reply,
    waitForRequests,
    restore,
  };
}

test("like failure reveals exact existing message visibly, auto-dismisses, dismisses on success and Astro navigation without leaking timers", async () => {
  const h = createHarness();
  try {
    await initLikeButtons();

    // 1. 404 on floating like button reveals exact message visibly
    h.click(h.floating.button);
    await h.waitForRequests(1);
    h.reply(h.pendingRequests[0], 404, {});
    await h.flush();

    assert.equal(h.floating.hint.textContent, MSG_REJECTED);
    assert.equal(
      h.floating.hint.classList.contains("visually-hidden"),
      false,
      "failure message must remove visually-hidden so sighted visitors see it",
    );
    assert.equal(
      h.floating.hint.classList.contains("floating-like__status--error"),
      true,
      "floating like button failure must apply floating-like__status--error",
    );
    assert.equal(h.floating.hint.dataset.likeErrorVisible, "true");

    // Must schedule an auto-dismiss timer (a few seconds: 3s-8s)
    const dismissTimers = [...h.timers.entries()].filter(
      ([, t]) => t.delay >= 3000 && t.delay <= 8000,
    );
    assert.equal(
      dismissTimers.length,
      1,
      `expected 1 auto-dismiss timer between 3s and 8s, got ${dismissTimers.length}`,
    );

    // Focus refresh while error is visible must NOT prematurely wipe or leave an empty visible box
    h.winTarget.dispatchEvent(new Event("focus"));
    assert.equal(h.floating.hint.textContent, MSG_REJECTED);
    assert.equal(h.floating.hint.classList.contains("visually-hidden"), false);

    // 2. Firing the auto-dismiss timer hides the message and clears text & timer
    const [firstTimerId, firstTimer] = dismissTimers[0];
    h.timers.delete(firstTimerId);
    firstTimer.cb();
    assert.equal(h.floating.hint.classList.contains("visually-hidden"), true);
    assert.equal(h.floating.hint.classList.contains("floating-like__status--error"), false);
    assert.equal(h.floating.hint.dataset.likeErrorVisible, undefined);
    assert.equal(h.floating.hint.textContent, "");
    assert.equal(h.timers.size, 0, "no leaked timers after auto-dismiss");

    // 3. 429 rate-limit shows exact busy text, then next successful like dismisses immediately and clears timer
    h.click(h.floating.button);
    await h.waitForRequests(2);
    h.reply(h.pendingRequests[1], 429, { error: "rate-limited" });
    await h.flush();
    assert.equal(h.floating.hint.textContent, MSG_BUSY);
    assert.equal(h.floating.hint.classList.contains("visually-hidden"), false);
    assert.equal(h.timers.size, 1);

    h.click(h.floating.button);
    await h.waitForRequests(3);
    h.reply(h.pendingRequests[2], 200, { slug: "post-floating", count: 1 });
    await h.flush();
    assert.equal(h.floating.hint.classList.contains("visually-hidden"), true);
    assert.equal(h.floating.hint.classList.contains("floating-like__status--error"), false);
    assert.equal(h.floating.hint.textContent, "");
    assert.equal(h.timers.size, 0, "successful like must cancel pending dismiss timer");

    // 4. Works for any other (non-floating) like button too, without forcing floating-like positioning class
    h.setFailNextNetwork(true);
    h.click(h.inline.button);
    await h.flush();
    assert.equal(h.inline.hint.textContent, MSG_UNCONFIRMED);
    assert.equal(h.inline.hint.classList.contains("visually-hidden"), false);
    assert.equal(
      h.inline.hint.classList.contains("floating-like__status--error"),
      false,
      "non-floating like button must not get floating-like fixed/absolute class",
    );
    assert.equal(h.inline.hint.dataset.likeErrorVisible, "true");
    assert.equal(h.timers.size, 1);

    // 5. Repeated failure replaces timer rather than leaking a second timer
    h.click(h.inline.button);
    await h.waitForRequests(4);
    h.reply(h.pendingRequests[3], 500, {});
    await h.flush();
    assert.equal(h.inline.hint.textContent, MSG_UNCONFIRMED);
    assert.equal(h.timers.size, 1, "repeated failure must replace existing timer, not leak");

    // 6. Astro navigation (astro:before-swap) dismisses visible failure and clears all timers
    h.docTarget.dispatchEvent(new Event("astro:before-swap"));
    assert.equal(h.inline.hint.classList.contains("visually-hidden"), true);
    assert.equal(h.inline.hint.dataset.likeErrorVisible, undefined);
    assert.equal(h.inline.hint.textContent, "");
    assert.equal(h.timers.size, 0, "astro:before-swap must clear all pending failure timers");

    // 7. Disconnected button (e.g. fetch resolves after navigation) must not schedule a leaked timer
    h.click(h.floating.button);
    await h.waitForRequests(5);
    h.floating.button.isConnected = false;
    h.reply(h.pendingRequests[4], 404, {});
    await h.flush();
    assert.equal(h.timers.size, 0, "disconnected button failure must not schedule a leaked timer");
  } finally {
    h.restore();
  }
});

test("FloatingLikeButton announces failure once (single live region) and _floating-like.scss styles visible error cleanly", async () => {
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

  assert.match(scss, /\.floating-like__status--error\b/, "SCSS must style .floating-like__status--error");
  assert.match(
    scss,
    /\.floating-like__status--error[\s\S]*?position:\s*absolute\b/,
    "visible failure message must be position: absolute for zero layout shift",
  );
  assert.match(
    scss,
    /\.floating-like__status--error[\s\S]*?max-inline-size:\s*min\([\s\S]*?100vw/,
    "visible failure message must clamp max-inline-size to viewport width for 320px and 200% text",
  );
  assert.match(
    scss,
    /@media\s*\(\s*prefers-reduced-motion:\s*reduce\s*\)[\s\S]*?\.floating-like__status--error/,
    "prefers-reduced-motion: reduce must disable animation on .floating-like__status--error",
  );
});
