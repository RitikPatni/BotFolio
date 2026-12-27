import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import { initLikeButtons } from "../src/utils/likeButton.client.ts";

const rootDir = process.cwd();
const distDir = join(rootDir, "dist");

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
  };
}

function createResponsiveHarness({ initialPhone = false, articleRect = { top: 0, bottom: 500, left: 0, right: 390 } } = {}) {
  const storage = new Map();
  const docTarget = new EventTarget();
  const winTarget = new EventTarget();
  const buttonListeners = new Map();
  const pendingRequests = [];
  const observers = [];
  const mqlListeners = new Set();
  let phoneMatches = initialPhone;
  let currentArticleRect = { ...articleRect };
  let currentButtons = [];
  let currentArticle = null;

  const prev = {
    fetch: Object.getOwnPropertyDescriptor(globalThis, "fetch"),
    document: Object.getOwnPropertyDescriptor(globalThis, "document"),
    window: Object.getOwnPropertyDescriptor(globalThis, "window"),
    localStorage: Object.getOwnPropertyDescriptor(globalThis, "localStorage"),
    IntersectionObserver: Object.getOwnPropertyDescriptor(globalThis, "IntersectionObserver"),
  };

  class MockIntersectionObserver {
    constructor(callback, options) {
      this.callback = callback;
      this.options = options;
      this.targets = new Set();
      this.disconnected = false;
      observers.push(this);
    }
    observe(el) {
      this.targets.add(el);
    }
    unobserve(el) {
      this.targets.delete(el);
    }
    disconnect() {
      this.disconnected = true;
      this.targets.clear();
    }
    trigger(isIntersecting) {
      if (this.disconnected) return;
      this.callback([{ isIntersecting }]);
    }
  }

  Object.defineProperty(globalThis, "IntersectionObserver", {
    configurable: true,
    value: MockIntersectionObserver,
  });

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
      innerWidth: initialPhone ? 390 : 1280,
      innerHeight: 800,
      IntersectionObserver: MockIntersectionObserver,
      matchMedia(query) {
        assert.equal(query, "(max-width: 44rem)", "Expected phone breakpoint query (max-width: 44rem)");
        return {
          media: query,
          get matches() {
            return phoneMatches;
          },
          addEventListener(type, listener) {
            if (type === "change") mqlListeners.add(listener);
          },
          removeEventListener(type, listener) {
            if (type === "change") mqlListeners.delete(listener);
          },
        };
      },
      setTimeout: (cb, delay) => setTimeout(cb, delay),
      clearTimeout: (id) => clearTimeout(id),
    }),
  });

  Object.defineProperty(globalThis, "document", {
    configurable: true,
    value: Object.assign(docTarget, {
      hidden: false,
      documentElement: { clientWidth: initialPhone ? 390 : 1280, clientHeight: 800 },
      querySelector: (sel) => (sel === ".slug-prose" ? currentArticle : null),
      querySelectorAll: (sel) => (sel === "[data-like-button]" ? currentButtons : []),
    }),
  });

  Object.defineProperty(globalThis, "fetch", {
    configurable: true,
    value: async (url, options = {}) => {
      let resolve;
      const promise = new Promise((r) => {
        resolve = r;
      });
      pendingRequests.push({ url, options, resolve });
      return promise;
    },
  });

  const mountPage = (slug) => {
    const hint = {
      textContent: "",
      dataset: {},
      classList: makeClassList(["floating-like__status", "visually-hidden"]),
      isConnected: true,
      scrollHeight: 40,
      clientHeight: 40,
      getBoundingClientRect: () => ({ left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 }),
    };
    const dock = {
      hidden: true,
      isConnected: true,
      dataset: { likeSlug: slug },
    };
    const button = {
      dataset: { likeSlug: slug },
      style: { setProperty() {} },
      classList: makeClassList(["floating-like__button"]),
      disabled: false,
      isConnected: true,
      offsetWidth: 52,
      parentElement: {
        querySelector: (sel) => (sel === "[data-like-hint]" ? hint : null),
      },
      querySelector: () => null,
      closest: (sel) => (sel === "[data-floating-like]" ? dock : null),
      addEventListener(name, cb) {
        const list = buttonListeners.get(`${slug}:${name}`) ?? [];
        list.push(cb);
        buttonListeners.set(`${slug}:${name}`, list);
      },
    };
    currentArticle = {
      getBoundingClientRect: () => ({ ...currentArticleRect }),
    };
    currentButtons = [button];
    return { dock, button, hint };
  };

  const setPhone = (nextPhone, nextArticleRect = null) => {
    phoneMatches = nextPhone;
    if (nextArticleRect) currentArticleRect = { ...nextArticleRect };
    window.innerWidth = nextPhone ? 390 : 1280;
    document.documentElement.clientWidth = nextPhone ? 390 : 1280;
    for (const listener of [...mqlListeners]) {
      listener({ matches: phoneMatches, media: "(max-width: 44rem)" });
    }
  };

  const click = (btn) => {
    const handlers = buttonListeners.get(`${btn.dataset.likeSlug}:click`) ?? [];
    for (const cb of handlers) cb();
  };

  const reply = (req, status, body) =>
    req.resolve({
      ok: status >= 200 && status < 300,
      status,
      json: async () => body,
    });

  const flush = () => new Promise((r) => setTimeout(r, 0));

  const restore = () => {
    docTarget.dispatchEvent(new Event("astro:before-swap"));
    for (const [key, desc] of Object.entries(prev)) {
      if (desc) Object.defineProperty(globalThis, key, desc);
      else delete globalThis[key];
    }
  };

  return {
    docTarget,
    observers,
    mqlListeners,
    pendingRequests,
    mountPage,
    setPhone,
    click,
    reply,
    flush,
    restore,
  };
}

test("B4: phone dock stays visible without scrolling, desktop follows IntersectionObserver, survives breakpoint resize and Astro swap", async (t) => {
  const h = createResponsiveHarness({
    initialPhone: true,
    articleRect: { top: -1200, bottom: -200, left: 0, right: 390 },
  });
  t.after(() => h.restore());

  const { dock, button } = h.mountPage("post-a");
  await initLikeButtons();

  // On phone, dock must be visible immediately even before IntersectionObserver reports true
  assert.equal(dock.hidden, false, "phone dock must be visible immediately without scrolling into prose");
  assert.equal(h.observers.length, 1, "IntersectionObserver should still track article for breakpoint changes");

  // Even when article scrolls completely out of view on phone, dock stays visible
  h.observers[0].trigger(false);
  assert.equal(dock.hidden, false, "phone dock must remain visible when scrolled past prose");

  // Like once on phone
  h.click(button);
  await h.flush();
  assert.equal(h.pendingRequests.length, 1, "single click must send exactly one POST");
  h.reply(h.pendingRequests[0], 200, { slug: "post-a", count: 1 });
  await h.flush();
  assert.equal(button.dataset.likeMine, "1");

  // Rotate/resize phone -> desktop while scrolled past article: desktop rule hides dock
  h.setPhone(false, { top: -1200, bottom: -200, left: 0, right: 660 });
  assert.equal(dock.hidden, true, "crossing to desktop while past article must hide floating dock");
  assert.equal(button.dataset.likeMine, "1", "like state must survive breakpoint crossing");

  // Scroll back into article on desktop: dock appears
  h.observers[0].trigger(true);
  assert.equal(dock.hidden, false, "desktop dock must show when article intersects");

  // Scroll away from article on desktop -> dock hides, then resize back to phone -> dock shows
  h.observers[0].trigger(false);
  assert.equal(dock.hidden, true, "desktop dock must hide when article leaves viewport");
  h.setPhone(true);
  assert.equal(dock.hidden, false, "crossing back to phone must immediately show in-flow dock");

  // Click again after resize crossings: still single POST, count advances to 2
  h.click(button);
  await h.flush();
  assert.equal(h.pendingRequests.length, 2, "must not send double requests after breakpoint crossings");
  h.reply(h.pendingRequests[1], 200, { slug: "post-a", count: 2 });
  await h.flush();
  assert.equal(button.dataset.likeMine, "2");

  // Astro navigation cleans up observer and matchMedia listeners before swapping
  const firstObserver = h.observers[0];
  h.docTarget.dispatchEvent(new Event("astro:before-swap"));
  assert.equal(firstObserver.disconnected, true, "astro:before-swap must disconnect IntersectionObserver");
  assert.equal(h.mqlListeners.size, 0, "astro:before-swap must remove matchMedia change listener");

  // Next post initializes cleanly on phone
  const next = h.mountPage("post-b");
  await initLikeButtons();
  assert.equal(next.dock.hidden, false, "new post on phone must show dock immediately");
  h.click(next.button);
  await h.flush();
  assert.equal(h.pendingRequests.length, 3, "new post click must send exactly one POST");
  h.reply(h.pendingRequests[2], 200, { slug: "post-b", count: 1 });
  await h.flush();
  assert.equal(next.button.dataset.likeMine, "1");
});

test("B4: built blog post places single FloatingLikeButton at end of post body inside .post-col and moves it to normal flow at <= 44rem", async () => {
  const [postHtml, scss] = await Promise.all([
    readFile(join(distDir, "blog", "building-quality-gated-ai-code-review-loops.html"), "utf8"),
    readFile(join(rootDir, "src/pages/blog/_floating-like.scss"), "utf8"),
  ]);

  const likeButtons = postHtml.match(/data-like-button\b/g) ?? [];
  const likeDocks = postHtml.match(/data-floating-like\b/g) ?? [];
  assert.equal(likeButtons.length, 1, "post must render exactly one like button");
  assert.equal(likeDocks.length, 1, "post must render exactly one floating-like container");

  const colStart = postHtml.indexOf('class="post-col"');
  const articleEnd = postHtml.indexOf("</article>");
  const likeDockIdx = postHtml.indexOf("data-floating-like");
  const postEndIdx = postHtml.indexOf('class="post-end"');
  assert.ok(colStart !== -1 && articleEnd !== -1 && likeDockIdx !== -1 && postEndIdx !== -1);
  assert.ok(
    colStart < articleEnd && articleEnd < likeDockIdx && likeDockIdx < postEndIdx,
    "FloatingLikeButton must sit inside .post-col between </article> and <nav class=\"post-end\">",
  );

  // _floating-like.scss must include @media (max-width: 44rem) switching .floating-like out of fixed positioning
  const phoneBlocks = [
    ...scss.matchAll(/@media\s*\(\s*max-width\s*:\s*44rem\s*\)\s*\{((?:[^{}]|\{[^{}]*\})*)\}/g),
  ].map((m) => m[1]);
  assert.ok(phoneBlocks.length > 0, "_floating-like.scss must define @media (max-width: 44rem) phone rules");

  const phoneDockRules = phoneBlocks
    .flatMap((block) => [...block.matchAll(/([^{}]+)\{([^{}]*)\}/g)])
    .filter(([, sel]) => sel.trim() === ".floating-like")
    .map(([, , decls]) => decls);
  assert.ok(phoneDockRules.length > 0, "@media (max-width: 44rem) must style .floating-like");
  assert.ok(
    phoneDockRules.some((decls) => /\bposition\s*:\s*(?:relative|static)\s*;/.test(decls)),
    "@media (max-width: 44rem) must take .floating-like out of position: fixed into normal flow",
  );
});
