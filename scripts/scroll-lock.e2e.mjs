import assert from "node:assert/strict";
import http from "node:http";
import { existsSync } from "node:fs";
import { readdir, readFile, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { extname, join, resolve } from "node:path";
import test from "node:test";

async function loadPlaywright() {
  if (process.env.PLAYWRIGHT_PATH && existsSync(process.env.PLAYWRIGHT_PATH)) {
    return import(process.env.PLAYWRIGHT_PATH);
  }
  try {
    return await import("playwright");
  } catch {
    const npxDir = join(homedir(), ".npm", "_npx");
    if (existsSync(npxDir)) {
      const entries = await readdir(npxDir);
      for (const entry of entries) {
        const candidate = join(npxDir, entry, "node_modules", "playwright", "index.mjs");
        if (existsSync(candidate)) {
          return import(candidate);
        }
      }
    }
    throw new Error("Playwright not found in node_modules or ~/.npm/_npx");
  }
}

const DIST = resolve(process.cwd(), "dist");
const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
  ".ico": "image/x-icon",
};

function startStaticServer() {
  return new Promise((resolveServer) => {
    const server = http.createServer(async (req, res) => {
      try {
        const url = new URL(req.url ?? "/", "http://127.0.0.1");
        const pathname = decodeURIComponent(url.pathname);
        const filePath = join(DIST, pathname);
        const candidates =
          pathname === "/"
            ? [join(DIST, "index.html")]
            : [filePath, `${filePath}.html`, join(filePath, "index.html")];

        let resolved = null;
        for (const candidate of candidates) {
          try {
            if ((await stat(candidate)).isFile()) {
              resolved = candidate;
              break;
            }
          } catch {
            // Try next candidate
          }
        }
        if (!resolved) {
          res.writeHead(404);
          res.end("Not found");
          return;
        }
        const body = await readFile(resolved);
        res.writeHead(200, {
          "Content-Type": MIME[extname(resolved)] || "application/octet-stream",
        });
        res.end(body);
      } catch (err) {
        res.writeHead(500);
        res.end(String(err));
      }
    });
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      resolveServer({ server, baseUrl: `http://127.0.0.1:${addr.port}` });
    });
  });
}

async function touchDrag(page, x1, y1, x2, y2, steps = 10, options = {}) {
  const client = await page.context().newCDPSession(page);
  await client.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [{ x: Math.round(x1), y: Math.round(y1), id: 1 }],
  });
  if (options.initialDiagonalNudge) {
    // Sub-threshold slightly diagonal first move (3px sideways, 2px vertical)
    const dirY = y2 >= y1 ? 2 : -2;
    await client.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [{ x: Math.round(x1 + 3), y: Math.round(y1 + dirY), id: 1 }],
    });
    await page.waitForTimeout(16);
  }
  for (let i = 1; i <= steps; i += 1) {
    const x = Math.round(x1 + ((x2 - x1) * i) / steps);
    const y = Math.round(y1 + ((y2 - y1) * i) / steps);
    await client.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [{ x, y, id: 1 }],
    });
    await page.waitForTimeout(16);
  }
  await client.send("Input.dispatchTouchEvent", {
    type: "touchEnd",
    touchPoints: [],
  });
  await client.detach();
  await page.waitForTimeout(140);
}

async function clickCenter(page, selector) {
  const box = await page.locator(selector).first().boundingBox();
  assert.ok(box, `Expected visible bounding box for ${selector}`);
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
}

async function scrollToY(page, y) {
  await page.evaluate((top) => window.scrollTo({ top, behavior: "instant" }), y);
  await page.waitForTimeout(40);
}

async function getScrollY(page) {
  return page.evaluate(() => Math.round(window.scrollY));
}

async function assertUnlockedAndCanScroll(page, label) {
  const state = await page.evaluate(() => ({
    htmlOverflow: document.documentElement.style.overflow,
    bodyPosition: document.body.style.position,
    lockedAttr: document.documentElement.hasAttribute("data-scroll-locked"),
  }));
  assert.equal(state.htmlOverflow, "", `${label}: html overflow must be released`);
  assert.equal(state.bodyPosition, "", `${label}: body position must be released`);
  assert.equal(state.lockedAttr, false, `${label}: data-scroll-locked must be cleared`);

  const before = await getScrollY(page);
  const delta = before > 200 ? -150 : 200;
  await page.mouse.move(195, 400);
  await page.mouse.wheel(0, delta);
  await page.waitForTimeout(120);
  const after = await getScrollY(page);
  assert.notEqual(after, before, `${label}: page must scroll freely again after close (stayed at ${before})`);
}

async function assertKeyboardLocked(page, focusSelector, expectedY, label, keys = ["PageDown", "PageUp", "ArrowDown", "ArrowUp", "End", "Home"]) {
  for (const key of keys) {
    await page.focus(focusSelector);
    await page.keyboard.press(key);
    await page.waitForTimeout(80);
    const y = await getScrollY(page);
    assert.equal(y, expectedY, `${label}: key ${key} must not scroll background (expected ${expectedY}, got ${y})`);
  }
}

const { chromium } = await loadPlaywright();

test("Scroll-lock E2E across all overlays in Chromium (touch + desktop)", async (t) => {
  const { server, baseUrl } = await startStaticServer();
  const browser = await chromium.launch({ headless: true });

  t.after(async () => {
    await browser.close();
    server.close();
  });

  await t.test("1. Mobile nav menu (390 touch): locks wheel/touch/keyboard, keeps scroll, traps & returns focus, releases on all close paths", async () => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
    const page = await ctx.newPage();
    await page.goto(`${baseUrl}/`, { waitUntil: "networkidle" });
    await scrollToY(page, 500);

    await clickCenter(page, "[data-nav-toggle]");
    await page.waitForSelector(".base-layout__header[data-nav-open]");
    await page.waitForTimeout(200);
    assert.equal(await getScrollY(page), 500, "opening menu must keep scrollY=500");

    // Wheel over scrim, header bar, and non-overflowing panel
    await page.mouse.move(195, 760);
    await page.mouse.wheel(0, 300);
    await page.waitForTimeout(100);
    assert.equal(await getScrollY(page), 500, "wheel over nav scrim must not scroll background");

    await page.mouse.move(100, 30);
    await page.mouse.wheel(0, 300);
    await page.waitForTimeout(100);
    assert.equal(await getScrollY(page), 500, "wheel over header bar must not scroll background");

    await page.mouse.move(195, 250);
    await page.mouse.wheel(0, 300);
    await page.waitForTimeout(100);
    assert.equal(await getScrollY(page), 500, "wheel over non-overflowing nav panel must not scroll background");

    // Touch drag over scrim and over non-overflowing panel
    await touchDrag(page, 195, 760, 195, 500);
    assert.equal(await getScrollY(page), 500, "touch drag over nav scrim must not scroll background");

    await touchDrag(page, 195, 350, 195, 120);
    assert.equal(await getScrollY(page), 500, "touch drag over non-overflowing nav panel must not scroll background");

    // Keyboard scroll keys from toggle and from nav link (including Space on a link)
    await assertKeyboardLocked(page, "[data-nav-toggle]", 500, "mobile nav toggle");
    await assertKeyboardLocked(page, "#mobile-nav-panel a", 500, "mobile nav link", ["Space", "PageDown", "PageUp", "ArrowDown", "ArrowUp", "End", "Home"]);

    // Focus trap: Tab and Shift+Tab must stay inside .base-layout__header
    await page.focus("[data-nav-toggle]");
    for (let i = 0; i < 25; i += 1) {
      await page.keyboard.press("Tab");
      const ok = await page.evaluate(() => {
        const header = document.querySelector(".base-layout__header");
        return Boolean(header?.hasAttribute("data-nav-open") && header.contains(document.activeElement));
      });
      assert.equal(ok, true, `Tab #${i + 1} must stay trapped inside open mobile nav header`);
    }
    await page.focus(".base-layout__brand");
    await page.keyboard.press("Shift+Tab");
    const wrappedBack = await page.evaluate(() => document.activeElement?.matches("[data-nav-toggle]"));
    assert.equal(wrappedBack, true, "Shift+Tab from first header item must wrap to Close toggle");

    // Close via Escape -> keeps scroll, returns focus to toggle, releases lock
    await page.keyboard.press("Escape");
    await page.waitForTimeout(150);
    assert.equal(await getScrollY(page), 500, "Escape close must preserve scrollY=500");
    assert.equal(
      await page.evaluate(() => document.activeElement?.matches("[data-nav-toggle]")),
      true,
      "Escape must return focus to nav toggle",
    );
    await assertUnlockedAndCanScroll(page, "mobile nav after Escape");

    // Close via Close button
    await scrollToY(page, 500);
    await clickCenter(page, "[data-nav-toggle]");
    await page.waitForSelector(".base-layout__header[data-nav-open]");
    await clickCenter(page, "[data-nav-toggle]");
    await page.waitForTimeout(160);
    assert.equal(await getScrollY(page), 500, "Close button must preserve scrollY=500");
    await assertUnlockedAndCanScroll(page, "mobile nav after Close button");

    // Close via backdrop/scrim click -> returns focus to toggle and unlocks
    await scrollToY(page, 500);
    await clickCenter(page, "[data-nav-toggle]");
    await page.waitForSelector(".base-layout__header[data-nav-open]");
    await page.focus("#mobile-nav-panel a");
    await page.mouse.click(195, 760);
    await page.waitForTimeout(160);
    assert.equal(await getScrollY(page), 500, "scrim click must preserve scrollY=500");
    assert.equal(
      await page.evaluate(() => document.activeElement?.matches("[data-nav-toggle]")),
      true,
      "scrim click must return focus to nav toggle",
    );
    await assertUnlockedAndCanScroll(page, "mobile nav after scrim click");

    // Close via resize past 44rem breakpoint (390 -> 800)
    await scrollToY(page, 500);
    await clickCenter(page, "[data-nav-toggle]");
    await page.waitForSelector(".base-layout__header[data-nav-open]");
    await page.setViewportSize({ width: 800, height: 844 });
    await page.waitForTimeout(150);
    assert.equal(
      await page.evaluate(() => document.querySelector(".base-layout__header")?.hasAttribute("data-nav-open")),
      false,
      "resize past 44rem must close mobile nav",
    );
    await assertUnlockedAndCanScroll(page, "mobile nav after resize past breakpoint");

    // Restore 390 viewport and test browser Back (popstate) and link navigation (Astro view transition)
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(100);
    await page.evaluate(() => document.querySelector(".base-layout__skip-link")?.click());
    await page.waitForTimeout(60);
    await clickCenter(page, "[data-nav-toggle]");
    await page.waitForSelector(".base-layout__header[data-nav-open]");
    await page.waitForTimeout(200);
    await page.focus("#mobile-nav-panel a");
    assert.equal(
      await page.evaluate(() => Boolean(document.querySelector("#mobile-nav-panel")?.contains(document.activeElement))),
      true,
      "focus should be inside mobile nav panel before popstate",
    );
    await page.goBack();
    await page.waitForTimeout(180);
    assert.equal(
      await page.evaluate(() => document.querySelector(".base-layout__header")?.hasAttribute("data-nav-open")),
      false,
      "browser Back must close mobile nav",
    );
    assert.equal(
      await page.evaluate(() => document.activeElement?.matches("[data-nav-toggle]")),
      true,
      "browser Back (popstate) menu close must return focus sensibly to nav toggle",
    );
    await assertUnlockedAndCanScroll(page, "mobile nav after browser Back");

    // Link inside nav panel -> Astro ClientRouter navigation releases lock
    await scrollToY(page, 400);
    await clickCenter(page, "[data-nav-toggle]");
    await page.waitForSelector(".base-layout__header[data-nav-open]");
    await page.click('#mobile-nav-panel a[href="/blog"]');
    await page.waitForURL(/\/blog/);
    await page.waitForTimeout(250);
    await assertUnlockedAndCanScroll(page, "mobile nav after Astro link navigation");

    await ctx.close();
  });

  await t.test("2. Mobile nav menu (short landscape 667x375 & 200% text): inner panel scrolls without moving page behind", async () => {
    for (const [label, vp, scale200] of [
      ["short landscape 667x375", { width: 667, height: 375 }, false],
      ["390x844 at 200% text", { width: 390, height: 844 }, true],
    ]) {
      const ctx = await browser.newContext({ viewport: vp, hasTouch: true, isMobile: true });
      const page = await ctx.newPage();
      await page.goto(`${baseUrl}/`, { waitUntil: "networkidle" });
      if (scale200) {
        await page.addStyleTag({ content: "html { font-size: 200% !important; }" });
        await page.waitForTimeout(50);
      }
      await scrollToY(page, 400);
      await clickCenter(page, "[data-nav-toggle]");
      await page.waitForSelector(".base-layout__header[data-nav-open]");
      await page.waitForTimeout(200);

      const metrics = await page.evaluate(() => {
        const p = document.querySelector("#mobile-nav-panel");
        return { scrollHeight: p.scrollHeight, clientHeight: p.clientHeight };
      });
      assert.ok(metrics.scrollHeight > metrics.clientHeight, `${label}: panel should overflow (${JSON.stringify(metrics)})`);

      // Wheel scroll inside panel
      const box = await page.locator("#mobile-nav-panel").boundingBox();
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.wheel(0, 140);
      await page.waitForTimeout(100);
      const afterWheelPanelTop = await page.evaluate(() => document.querySelector("#mobile-nav-panel").scrollTop);
      assert.ok(afterWheelPanelTop > 0, `${label}: panel must scroll via wheel`);
      assert.equal(await getScrollY(page), 400, `${label}: background must not scroll while wheeling panel`);

      // Reset panel scrollTop to 0 and verify touch drag (with slightly diagonal first move) strictly scrolls the panel
      await page.evaluate(() => {
        document.querySelector("#mobile-nav-panel").scrollTop = 0;
      });
      await touchDrag(
        page,
        box.x + box.width / 2,
        box.y + box.height - 40,
        box.x + box.width / 2,
        box.y + 30,
        10,
        { initialDiagonalNudge: true },
      );
      const afterTouchPanelTop = await page.evaluate(() => document.querySelector("#mobile-nav-panel").scrollTop);
      assert.ok(afterTouchPanelTop > 0, `${label}: panel must scroll via touch drag (got scrollTop=${afterTouchPanelTop})`);
      assert.equal(await getScrollY(page), 400, `${label}: background must not scroll while touch-dragging panel`);

      // Drag further past bottom boundary -> background still stays locked at 400
      await touchDrag(page, box.x + box.width / 2, box.y + box.height - 40, box.x + box.width / 2, box.y + 30);
      await touchDrag(page, box.x + box.width / 2, box.y + box.height - 40, box.x + box.width / 2, box.y + 30);
      assert.equal(await getScrollY(page), 400, `${label}: background must not scroll when touch-dragging past panel bottom`);

      await page.keyboard.press("Escape");
      await page.waitForTimeout(120);
      assert.equal(await getScrollY(page), 400, `${label}: scroll position preserved after close`);
      await ctx.close();
    }
  });

  await t.test("3. Search dialog (390 touch, 1280 desktop, 667x375 short landscape, 200% text): locks background, scrolls results, releases on all paths, handles menu->search overlap", async () => {
    for (const [label, opts] of [
      ["390 touch", { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }],
      ["1280 desktop", { viewport: { width: 1280, height: 800 } }],
    ]) {
      const ctx = await browser.newContext(opts);
      const page = await ctx.newPage();
      await page.goto(`${baseUrl}/`, { waitUntil: "networkidle" });
      await scrollToY(page, 500);

      await clickCenter(page, "[data-search-open]");
      await page.waitForSelector(".search-dialog[open]");

      // Fill query to get many results so .search-dialog__list overflows
      await page.fill(".search-field__input", "css");
      await page.waitForSelector(".search-dialog__list:not([hidden]) .search-option");
      await page.waitForTimeout(150);

      // Background wheel & touch blocked on backdrop
      await page.mouse.move(10, opts.viewport.height - 20);
      await page.mouse.wheel(0, 300);
      await page.waitForTimeout(100);
      assert.equal(await getScrollY(page), 500, `${label}: wheel on search backdrop must not scroll background`);

      if (opts.hasTouch) {
        await touchDrag(page, 10, opts.viewport.height - 40, 10, opts.viewport.height - 300);
        assert.equal(await getScrollY(page), 500, `${label}: touch drag on search backdrop must not scroll background`);

        // Touch scroll inside search results list (including slightly diagonal first move)
        const listBox = await page.locator(".search-dialog__list").boundingBox();
        const listMetrics = await page.evaluate(() => {
          const l = document.querySelector(".search-dialog__list");
          l.scrollTop = 0;
          return { scrollH: l.scrollHeight, clientH: l.clientHeight };
        });
        assert.ok(listMetrics.scrollH > listMetrics.clientH, `${label}: search results list should overflow`);
        await touchDrag(
          page,
          listBox.x + listBox.width / 2,
          listBox.y + listBox.height - 30,
          listBox.x + listBox.width / 2,
          listBox.y + 30,
          10,
          { initialDiagonalNudge: true },
        );
        const searchListTouchTop = await page.evaluate(() => document.querySelector(".search-dialog__list").scrollTop);
        assert.ok(
          searchListTouchTop > 0,
          `${label}: search results list must scroll via touch drag (got scrollTop=${searchListTouchTop})`,
        );
        assert.equal(await getScrollY(page), 500, `${label}: touch-scrolling search results must not move background`);

        // Dragging past bottom boundary of search results must not chain to background
        await page.evaluate(() => {
          const l = document.querySelector(".search-dialog__list");
          l.scrollTop = l.scrollHeight;
        });
        await touchDrag(
          page,
          listBox.x + listBox.width / 2,
          listBox.y + listBox.height - 30,
          listBox.x + listBox.width / 2,
          listBox.y + 30,
        );
        assert.equal(await getScrollY(page), 500, `${label}: overscrolling search results must not scroll background`);

        // Text input caret/selection touch drag is exempt from preventDefault
        const inputDragPrevented = await page.evaluate(() => {
          const input = document.querySelector(".search-field__input");
          const start = new Event("touchstart", { bubbles: true, cancelable: true });
          Object.defineProperty(start, "touches", { value: [{ clientX: 80, clientY: 40 }] });
          input.dispatchEvent(start);
          const move = new Event("touchmove", { bubbles: true, cancelable: true });
          Object.defineProperty(move, "touches", { value: [{ clientX: 150, clientY: 40 }] });
          input.dispatchEvent(move);
          return move.defaultPrevented;
        });
        assert.equal(inputDragPrevented, false, `${label}: touchmove inside search text input must not be prevented`);
      }

      // Keyboard scroll keys from close button
      await assertKeyboardLocked(page, ".search-dialog__close", 500, `${label} search dialog`);

      // Focus returns to opener on Escape
      await page.keyboard.press("Escape");
      await page.waitForTimeout(100);
      assert.equal(await getScrollY(page), 500, `${label}: Escape keeps scrollY=500`);
      assert.equal(
        await page.evaluate(() => document.activeElement?.matches("[data-search-open]")),
        true,
        `${label}: Escape returns focus to search trigger`,
      );
      await assertUnlockedAndCanScroll(page, `${label} search after Escape`);

      // Backdrop click closes & releases lock
      await scrollToY(page, 500);
      await clickCenter(page, "[data-search-open]");
      await page.waitForSelector(".search-dialog[open]");
      await page.mouse.click(5, opts.viewport.height - 10);
      await page.waitForTimeout(100);
      assert.equal(await page.locator(".search-dialog[open]").count(), 0, `${label}: backdrop click closes search`);
      assert.equal(await getScrollY(page), 500, `${label}: backdrop click preserves scrollY`);
      await assertUnlockedAndCanScroll(page, `${label} search after backdrop click`);

      // Close button closes & releases lock
      await scrollToY(page, 500);
      await clickCenter(page, "[data-search-open]");
      await page.waitForSelector(".search-dialog[open]");
      await page.click(".search-dialog__close");
      await page.waitForTimeout(100);
      assert.equal(await getScrollY(page), 500, `${label}: close button preserves scrollY`);
      await assertUnlockedAndCanScroll(page, `${label} search after close button`);

      // Browser Back (popstate) closes & releases lock
      await page.evaluate(() => window.history.pushState({ s: 1 }, "", "#search-back-test"));
      await clickCenter(page, "[data-search-open]");
      await page.waitForSelector(".search-dialog[open]");
      await page.goBack();
      await page.waitForTimeout(150);
      assert.equal(await page.locator(".search-dialog[open]").count(), 0, `${label}: Back closes search dialog`);
      await assertUnlockedAndCanScroll(page, `${label} search after Back`);

      // Link inside search dialog -> Astro view transition releases lock
      await scrollToY(page, 400);
      await clickCenter(page, "[data-search-open]");
      await page.waitForSelector(".search-dialog[open]");
      await page.fill(".search-field__input", "css");
      await page.waitForSelector(".search-dialog__list:not([hidden]) .search-option");
      await page.click(".search-dialog__list .search-option");
      await page.waitForTimeout(350);
      assert.equal(await page.locator(".search-dialog[open]").count(), 0, `${label}: clicking result closes search`);
      await assertUnlockedAndCanScroll(page, `${label} search after link navigation`);

      await ctx.close();
    }

    // Short landscape (667x375) + 200% text: results list still scrolls!
    for (const [label, vp, scale200] of [
      ["search 667x375", { width: 667, height: 375 }, false],
      ["search 390x844 200% text", { width: 390, height: 844 }, true],
    ]) {
      const ctx = await browser.newContext({ viewport: vp, hasTouch: true, isMobile: true });
      const page = await ctx.newPage();
      await page.goto(`${baseUrl}/`, { waitUntil: "networkidle" });
      if (scale200) {
        await page.addStyleTag({ content: "html { font-size: 200% !important; }" });
        await page.waitForTimeout(50);
      }
      await scrollToY(page, 400);
      await clickCenter(page, "[data-search-open]");
      await page.waitForSelector(".search-dialog[open]");
      await page.fill(".search-field__input", "css");
      await page.waitForSelector(".search-dialog__list:not([hidden]) .search-option");
      await page.waitForTimeout(150);

      const listMetrics = await page.evaluate(() => {
        const l = document.querySelector(".search-dialog__list");
        return { scrollH: l.scrollHeight, clientH: l.clientHeight };
      });
      assert.ok(listMetrics.clientH > 40 && listMetrics.scrollH > listMetrics.clientH, `${label}: results list must be scrollable (${JSON.stringify(listMetrics)})`);
      const box = await page.locator(".search-dialog__list").boundingBox();
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.wheel(0, 120);
      await page.waitForTimeout(100);
      assert.ok(
        (await page.evaluate(() => document.querySelector(".search-dialog__list").scrollTop)) > 0,
        `${label}: results list must scroll via wheel`,
      );
      assert.equal(await getScrollY(page), 400, `${label}: background must not scroll`);

      // Also verify touch drag scrolls search results strictly from scrollTop=0
      await page.evaluate(() => {
        document.querySelector(".search-dialog__list").scrollTop = 0;
      });
      await touchDrag(
        page,
        box.x + box.width / 2,
        box.y + box.height - 20,
        box.x + box.width / 2,
        box.y + 16,
        10,
        { initialDiagonalNudge: true },
      );
      assert.ok(
        (await page.evaluate(() => document.querySelector(".search-dialog__list").scrollTop)) > 0,
        `${label}: results list must scroll via touch drag`,
      );
      assert.equal(await getScrollY(page), 400, `${label}: background must not scroll during touch drag`);
      await ctx.close();
    }

    // Overlap: Mobile menu open -> tap Search -> menu closes cleanly, lock stays held, closing Search releases lock cleanly
    {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
      const page = await ctx.newPage();
      await page.goto(`${baseUrl}/`, { waitUntil: "networkidle" });
      await scrollToY(page, 500);
      await clickCenter(page, "[data-nav-toggle]");
      await page.waitForSelector(".base-layout__header[data-nav-open]");
      await clickCenter(page, "[data-search-open]");
      await page.waitForSelector(".search-dialog[open]");
      await page.waitForTimeout(150);
      assert.equal(
        await page.evaluate(() => document.querySelector(".base-layout__header")?.hasAttribute("data-nav-open")),
        false,
        "opening Search while mobile menu is open must close mobile menu",
      );
      assert.equal(
        await page.evaluate(() => document.documentElement.hasAttribute("data-scroll-locked")),
        true,
        "scroll lock must remain active while Search dialog is open",
      );
      await page.keyboard.press("Escape");
      await page.waitForTimeout(120);
      assert.equal(await getScrollY(page), 500, "scrollY preserved after menu->search->close");
      await assertUnlockedAndCanScroll(page, "after menu->search->close");
      await ctx.close();
    }
  });

  await t.test("4. Photography gallery lightbox & metadata panel (390 touch, 1280 desktop, zoomed, error, short landscape, 200% text): locks background, preserves PhotoSwipe gestures", async () => {
    for (const [label, opts] of [
      ["390 touch", { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }],
      ["1280 desktop", { viewport: { width: 1280, height: 800 } }],
    ]) {
      const ctx = await browser.newContext(opts);
      const page = await ctx.newPage();
      await page.goto(`${baseUrl}/photography`, { waitUntil: "networkidle" });
      await scrollToY(page, 500);

      // Click a visible tile in viewport without Playwright auto-scrolling
      const clickedIndex = await page.evaluate(() => {
        const triggers = [...document.querySelectorAll("[data-gallery-trigger]")];
        const visible = triggers.find((el) => {
          const r = el.getBoundingClientRect();
          return r.bottom > 140 && r.top < window.innerHeight - 40;
        });
        if (!visible) return -1;
        visible.click();
        return Number(visible.getAttribute("data-gallery-index"));
      });
      assert.ok(clickedIndex >= 0, `${label}: expected a visible gallery tile at scrollY=500`);
      await page.waitForSelector("[data-gallery-dialog][open]");
      await page.waitForTimeout(350);
      assert.equal(await getScrollY(page), 500, `${label}: opening lightbox preserves scrollY=500`);

      // Wheel & touch on topbar/caption must not scroll background
      await page.mouse.move(120, 24);
      await page.mouse.wheel(0, 300);
      await page.waitForTimeout(100);
      assert.equal(await getScrollY(page), 500, `${label}: wheel on lightbox topbar must not scroll background`);

      if (opts.hasTouch) {
        await touchDrag(page, 120, 24, 120, 120);
        assert.equal(await getScrollY(page), 500, `${label}: touch drag on topbar must not scroll background`);

        // PhotoSwipe horizontal swipe changes slide!
        const counterBefore = await page.locator("[data-gallery-counter]").textContent();
        await touchDrag(page, 320, 400, 60, 400, 8);
        await page.waitForTimeout(300);
        const counterAfter = await page.locator("[data-gallery-counter]").textContent();
        assert.notEqual(counterAfter, counterBefore, `${label}: PhotoSwipe horizontal swipe must still advance slide (${counterBefore} -> ${counterAfter})`);
      }

      // Keyboard scroll keys must not scroll background
      await assertKeyboardLocked(page, "[data-gallery-close]", 500, `${label} gallery lightbox`, ["PageDown", "PageUp", "ArrowDown", "ArrowUp", "End", "Home"]);

      // Zoomed state: zoom in, verify pan works & background stays locked, Escape resets zoom first without closing
      await page.click("[data-gallery-zoom-in]");
      await page.waitForTimeout(300);
      assert.equal(
        await page.getAttribute("[data-gallery-zoom-out]", "aria-disabled"),
        "false",
        `${label}: zoom in must enable zoom-out button`,
      );
      if (opts.hasTouch) {
        await touchDrag(page, 220, 420, 120, 360, 6);
        assert.equal(await getScrollY(page), 500, `${label}: panning zoomed photo must not scroll background`);
      }
      await page.mouse.move(120, 24);
      await page.mouse.wheel(0, 300);
      await page.waitForTimeout(100);
      assert.equal(await getScrollY(page), 500, `${label}: zoomed state must keep background locked`);
      await page.keyboard.press("Escape");
      await page.waitForTimeout(150);
      assert.equal(await page.locator("[data-gallery-dialog][open]").count(), 1, `${label}: Escape while zoomed must reset zoom instead of closing`);
      assert.equal(
        await page.getAttribute("[data-gallery-zoom-out]", "aria-disabled"),
        "true",
        `${label}: Escape while zoomed must reset to 1x`,
      );

      // Metadata panel open: background locked, scrim touch blocked, close returns focus to metadata toggle
      await page.click("[data-gallery-metadata-toggle]");
      await page.waitForSelector("[data-gallery-metadata].is-visible");
      await page.waitForTimeout(150);
      if (opts.hasTouch) {
        await touchDrag(page, 195, 200, 195, 50);
        assert.equal(await getScrollY(page), 500, `${label}: touch drag on metadata sheet must not scroll background`);
      }
      await page.focus("[data-gallery-metadata-close]");
      await page.click("[data-gallery-metadata-close]");
      await page.waitForTimeout(100);
      assert.equal(
        await page.evaluate(() => document.activeElement?.matches("[data-gallery-metadata-toggle]")),
        true,
        `${label}: closing metadata must return focus to metadata toggle`,
      );

      // Focus trap stays inside lightbox dialog
      await page.focus("[data-gallery-close]");
      for (let i = 0; i < 12; i += 1) {
        await page.keyboard.press("Tab");
        const inside = await page.evaluate(() =>
          document.querySelector("[data-gallery-dialog]")?.contains(document.activeElement),
        );
        assert.equal(inside, true, `${label}: Tab #${i + 1} must stay inside gallery lightbox`);
      }

      // Close via Escape -> preserves scrollY=500 and releases lock
      await page.keyboard.press("Escape");
      await page.waitForTimeout(200);
      assert.equal(await page.locator("[data-gallery-dialog][open]").count(), 0, `${label}: Escape closes lightbox`);
      assert.equal(await getScrollY(page), 500, `${label}: closing lightbox preserves scrollY=500`);
      await assertUnlockedAndCanScroll(page, `${label} gallery after Escape`);

      // PhotoSwipe vertical drag to close (touch) -> closes and releases lock!
      if (opts.hasTouch) {
        await scrollToY(page, 500);
        await page.evaluate(() => {
          const t = [...document.querySelectorAll("[data-gallery-trigger]")].find((el) => {
            const r = el.getBoundingClientRect();
            return r.bottom > 140 && r.top < window.innerHeight - 40;
          });
          t?.click();
        });
        await page.waitForSelector("[data-gallery-dialog][open]");
        await page.waitForTimeout(350);
        await touchDrag(page, 195, 350, 195, 650, 8);
        await page.waitForTimeout(400);
        assert.equal(await page.locator("[data-gallery-dialog][open]").count(), 0, `${label}: PhotoSwipe vertical drag-to-close must still close lightbox`);
        assert.equal(await getScrollY(page), 500, `${label}: vertical drag-to-close preserves scrollY=500`);
        await assertUnlockedAndCanScroll(page, `${label} gallery after vertical drag-to-close`);
      }

      // Browser Back closes lightbox & releases lock
      await scrollToY(page, 500);
      await page.evaluate(() => {
        const t = [...document.querySelectorAll("[data-gallery-trigger]")].find((el) => {
          const r = el.getBoundingClientRect();
          return r.bottom > 140 && r.top < window.innerHeight - 40;
        });
        t?.click();
      });
      await page.waitForSelector("[data-gallery-dialog][open]");
      await page.waitForTimeout(350);
      await page.goBack();
      await page.waitForTimeout(250);
      assert.equal(await page.locator("[data-gallery-dialog][open]").count(), 0, `${label}: browser Back closes lightbox`);
      assert.equal(await getScrollY(page), 500, `${label}: browser Back preserves scrollY=500`);
      await assertUnlockedAndCanScroll(page, `${label} gallery after Back`);

      // Backdrop click (empty stage area beside photo) closes lightbox & releases lock
      if (!opts.hasTouch) {
        await scrollToY(page, 500);
        await page.evaluate(() => {
          const t = [...document.querySelectorAll("[data-gallery-trigger]")].find((el) => {
            const r = el.getBoundingClientRect();
            return r.bottom > 140 && r.top < window.innerHeight - 40;
          });
          t?.click();
        });
        await page.waitForSelector("[data-gallery-dialog][open]");
        await page.waitForTimeout(350);
        await page.mouse.click(40, 200);
        await page.waitForTimeout(350);
        assert.equal(await page.locator("[data-gallery-dialog][open]").count(), 0, `${label}: backdrop click closes lightbox`);
        assert.equal(await getScrollY(page), 500, `${label}: backdrop click preserves scrollY=500`);
        await assertUnlockedAndCanScroll(page, `${label} gallery after backdrop click`);
      }

      await ctx.close();
    }

    // Gallery error state + short landscape metadata scrolling
    {
      const ctx = await browser.newContext({ viewport: { width: 667, height: 375 }, hasTouch: true, isMobile: true });
      const page = await ctx.newPage();
      // Abort full-size image loads after initial grid loads to force lightbox error state
      await page.goto(`${baseUrl}/photography`, { waitUntil: "networkidle" });
      await scrollToY(page, 400);
      await page.route("**/_astro/*.webp", (route) => route.abort());

      await page.evaluate(() => {
        document.querySelector("[data-gallery-trigger]")?.click();
      });
      await page.waitForSelector("[data-gallery-dialog][open]");
      await page.waitForSelector("[data-gallery-error]:not([hidden])", { timeout: 5000 });

      // Error state: background locked on wheel & touch & keyboard
      const errBox = await page.locator("[data-gallery-error]").boundingBox();
      await page.mouse.move(errBox.x + errBox.width / 2, errBox.y + errBox.height / 2);
      await page.mouse.wheel(0, 300);
      await page.waitForTimeout(100);
      assert.equal(await getScrollY(page), 400, "gallery error state: wheel must not scroll background");
      await touchDrag(page, errBox.x + errBox.width / 2, errBox.y + errBox.height - 20, errBox.x + errBox.width / 2, errBox.y + 10);
      assert.equal(await getScrollY(page), 400, "gallery error state: touch drag must not scroll background");

      // Open metadata panel on short landscape 667x375 -> verify metadata scrolls internally without scrolling background
      await page.click("[data-gallery-metadata-toggle]");
      await page.waitForSelector("[data-gallery-metadata].is-visible");
      await page.waitForTimeout(150);
      const metaMetrics = await page.evaluate(() => {
        const m = document.querySelector("[data-gallery-metadata]");
        return { scrollH: m.scrollHeight, clientH: m.clientHeight };
      });
      assert.ok(metaMetrics.scrollH > metaMetrics.clientH, `metadata must overflow on 667x375 (${JSON.stringify(metaMetrics)})`);
      const mBox = await page.locator("[data-gallery-metadata]").boundingBox();
      await page.mouse.move(mBox.x + mBox.width / 2, mBox.y + mBox.height / 2);
      await page.mouse.wheel(0, 120);
      await page.waitForTimeout(100);
      assert.ok(
        (await page.evaluate(() => document.querySelector("[data-gallery-metadata]").scrollTop)) > 0,
        "metadata panel must scroll via wheel on 667x375",
      );
      assert.equal(await getScrollY(page), 400, "background must not scroll when scrolling metadata");

      // Close via Close button -> unlocks
      await page.click("[data-gallery-close]");
      await page.waitForTimeout(200);
      assert.equal(await getScrollY(page), 400, "gallery error state close preserves scrollY=400");
      await assertUnlockedAndCanScroll(page, "gallery error state after close");
      await ctx.close();
    }
  });

  await t.test("5. Blog diagram zoom lightbox (390 touch, 667x375, 200% text): locks background, scrolls diagram, traps/returns focus, releases on all paths", async () => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
    const page = await ctx.newPage();
    await page.goto(`${baseUrl}/blog/building-quality-gated-ai-code-review-loops`, { waitUntil: "networkidle" });

    // Non-modal floating like button check: page scrolls freely when present
    await scrollToY(page, 400);
    await page.mouse.move(195, 400);
    await page.mouse.wheel(0, 200);
    await page.waitForTimeout(100);
    assert.ok((await getScrollY(page)) > 400, "non-modal floating like control must not lock page scroll");

    const trigger = page.locator("[data-diagram-zoom-trigger]").first();
    await trigger.scrollIntoViewIfNeeded();
    await page.waitForTimeout(100);
    const yOpen = await getScrollY(page);
    await trigger.click();
    await page.waitForSelector("[data-diagram-lightbox][open]");
    assert.equal(await getScrollY(page), yOpen, "opening diagram lightbox keeps scrollY");

    // Wheel & touch on backdrop must NOT scroll background
    await page.mouse.move(5, 5);
    await page.mouse.wheel(0, 300);
    await page.waitForTimeout(100);
    assert.equal(await getScrollY(page), yOpen, "diagram backdrop wheel must not scroll background");

    await touchDrag(page, 5, 760, 5, 480);
    assert.equal(await getScrollY(page), yOpen, "diagram backdrop touch drag must not scroll background");

    // Keyboard scroll keys on close button must NOT scroll background
    await assertKeyboardLocked(page, "[data-diagram-lightbox-close]", yOpen, "diagram lightbox");

    // Focus stays inside diagram lightbox on Tab
    await page.focus("[data-diagram-lightbox-close]");
    for (let i = 0; i < 6; i += 1) {
      await page.keyboard.press("Tab");
      const inside = await page.evaluate(() =>
        document.querySelector("[data-diagram-lightbox]")?.contains(document.activeElement),
      );
      assert.equal(inside, true, `diagram Tab #${i + 1} must stay inside dialog`);
    }

    // Close via Escape -> keeps scroll, returns focus to trigger, releases lock
    await page.keyboard.press("Escape");
    await page.waitForTimeout(120);
    assert.equal(await getScrollY(page), yOpen, "diagram Escape preserves scrollY");
    assert.equal(
      await page.evaluate(() => document.activeElement?.matches("[data-diagram-zoom-trigger]")),
      true,
      "diagram Escape returns focus to trigger",
    );
    await assertUnlockedAndCanScroll(page, "diagram after Escape");

    // Close via Close button
    await scrollToY(page, yOpen);
    await trigger.click();
    await page.waitForSelector("[data-diagram-lightbox][open]");
    await page.click("[data-diagram-lightbox-close]");
    await page.waitForTimeout(100);
    assert.equal(await getScrollY(page), yOpen, "diagram Close button preserves scrollY");
    await assertUnlockedAndCanScroll(page, "diagram after Close button");

    // Close via backdrop click
    await scrollToY(page, yOpen);
    await trigger.click();
    await page.waitForSelector("[data-diagram-lightbox][open]");
    await page.mouse.click(5, 5);
    await page.waitForTimeout(100);
    assert.equal(await page.locator("[data-diagram-lightbox][open]").count(), 0, "diagram backdrop click closes dialog");
    assert.equal(await getScrollY(page), yOpen, "diagram backdrop click preserves scrollY");
    await assertUnlockedAndCanScroll(page, "diagram after backdrop click");

    // Browser Back closes & unlocks
    await page.evaluate(() => window.history.pushState({ d: 1 }, "", "#diagram-back"));
    await scrollToY(page, yOpen);
    await trigger.click();
    await page.waitForSelector("[data-diagram-lightbox][open]");
    await page.goBack();
    await page.waitForTimeout(150);
    assert.equal(await page.locator("[data-diagram-lightbox][open]").count(), 0, "diagram Back closes dialog");
    await assertUnlockedAndCanScroll(page, "diagram after Back");

    // Resize past 44rem breakpoint closes & unlocks
    await scrollToY(page, yOpen);
    await trigger.click();
    await page.waitForSelector("[data-diagram-lightbox][open]");
    await page.setViewportSize({ width: 800, height: 844 });
    await page.waitForTimeout(150);
    assert.equal(await page.locator("[data-diagram-lightbox][open]").count(), 0, "diagram resize past 44rem closes dialog");
    await assertUnlockedAndCanScroll(page, "diagram after resize past breakpoint");

    // Short landscape 667x375: diagram body scrolls internally without scrolling background
    await page.setViewportSize({ width: 667, height: 375 });
    await page.waitForTimeout(100);
    await trigger.scrollIntoViewIfNeeded();
    const yShort = await getScrollY(page);
    await trigger.click();
    await page.waitForSelector("[data-diagram-lightbox][open]");
    const bodyMetrics = await page.evaluate(() => {
      const b = document.querySelector(".diagram-lightbox__body");
      return { scrollH: b.scrollHeight, clientH: b.clientHeight };
    });
    assert.ok(bodyMetrics.scrollH > bodyMetrics.clientH, `diagram body must overflow on 667x375 (${JSON.stringify(bodyMetrics)})`);
    const bBox = await page.locator(".diagram-lightbox__body").boundingBox();
    await page.mouse.move(bBox.x + bBox.width / 2, bBox.y + bBox.height / 2);
    await page.mouse.wheel(0, 120);
    await page.waitForTimeout(100);
    assert.ok(
      (await page.evaluate(() => document.querySelector(".diagram-lightbox__body").scrollTop)) > 0,
      "diagram body must scroll internally on 667x375",
    );
    assert.equal(await getScrollY(page), yShort, "background must not scroll while scrolling diagram body");

    // 200% text at 390x844: diagram body still scrolls and lock releases on close
    await page.keyboard.press("Escape");
    await page.setViewportSize({ width: 390, height: 844 });
    await page.addStyleTag({ content: "html { font-size: 200% !important; }" });
    await page.waitForTimeout(80);
    await trigger.scrollIntoViewIfNeeded();
    const y200 = await getScrollY(page);
    await trigger.click();
    await page.waitForSelector("[data-diagram-lightbox][open]");
    const body200 = await page.evaluate(() => {
      const b = document.querySelector(".diagram-lightbox__body");
      return { scrollH: b.scrollHeight, clientH: b.clientHeight, scrollW: b.scrollWidth, clientW: b.clientWidth };
    });
    assert.ok(
      body200.scrollH > body200.clientH || body200.scrollW > body200.clientW,
      `diagram body must remain scrollable at 200% text (${JSON.stringify(body200)})`,
    );
    await page.keyboard.press("Escape");
    await page.waitForTimeout(100);
    assert.equal(await getScrollY(page), y200, "diagram 200% text close preserves scrollY");
    await assertUnlockedAndCanScroll(page, "diagram after 200% text close");

    await ctx.close();
  });

  await t.test("6. Zoom is never blocked (computed touch-action, ctrl+wheel, multi-touch, visualViewport.scale > 1.01)", async () => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
    const page = await ctx.newPage();
    await page.goto(`${baseUrl}/`, { waitUntil: "networkidle" });
    await scrollToY(page, 400);

    // Mobile nav: check computed touch-action + ctrl+wheel + multi-touch + zoomed panning
    await clickCenter(page, "[data-nav-toggle]");
    await page.waitForSelector(".base-layout__header[data-nav-open]");
    await page.waitForTimeout(180);

    const navTouchActions = await page.evaluate(() => ({
      panel: window.getComputedStyle(document.querySelector("#mobile-nav-panel")).touchAction,
      scrim: window.getComputedStyle(document.querySelector(".base-layout__nav-scrim")).touchAction,
    }));
    assert.match(navTouchActions.panel, /pinch-zoom/, `nav panel touch-action must allow pinch-zoom (got '${navTouchActions.panel}')`);
    assert.match(navTouchActions.panel, /pan-y/, `nav panel touch-action must allow pan-y (got '${navTouchActions.panel}')`);
    assert.match(navTouchActions.scrim, /pinch-zoom/, `nav scrim touch-action must allow pinch-zoom (got '${navTouchActions.scrim}')`);
    assert.notEqual(navTouchActions.scrim, "none", "nav scrim touch-action must not be none");

    const zoomChecks = await page.evaluate(() => {
      const scrim = document.querySelector(".base-layout__nav-scrim");
      const regularWheel = new WheelEvent("wheel", { deltaY: 120, ctrlKey: false, bubbles: true, cancelable: true });
      scrim.dispatchEvent(regularWheel);

      const ctrlWheel = new WheelEvent("wheel", { deltaY: -60, ctrlKey: true, bubbles: true, cancelable: true });
      scrim.dispatchEvent(ctrlWheel);

      const pinchMove = new Event("touchmove", { bubbles: true, cancelable: true });
      Object.defineProperty(pinchMove, "touches", {
        value: [
          { clientX: 120, clientY: 500 },
          { clientX: 240, clientY: 620 },
        ],
      });
      scrim.dispatchEvent(pinchMove);

      // Simulate visualViewport.scale <= 1.01 (fractional rounding) -> touch and wheel remain locked
      const origVV = window.visualViewport;
      Object.defineProperty(window, "visualViewport", {
        configurable: true,
        value: { scale: 1.005, height: 840, width: 388 },
      });
      const nearOneStart = new Event("touchstart", { bubbles: true, cancelable: true });
      Object.defineProperty(nearOneStart, "touches", { value: [{ clientX: 150, clientY: 600 }] });
      scrim.dispatchEvent(nearOneStart);
      const nearOneMove = new Event("touchmove", { bubbles: true, cancelable: true });
      Object.defineProperty(nearOneMove, "touches", { value: [{ clientX: 150, clientY: 500 }] });
      scrim.dispatchEvent(nearOneMove);
      const nearOneWheel = new WheelEvent("wheel", { deltaY: 120, ctrlKey: false, bubbles: true, cancelable: true });
      scrim.dispatchEvent(nearOneWheel);

      // Simulate visualViewport.scale > 1.01 (pinch-zoomed page) -> single-finger pan and wheel must pass through
      Object.defineProperty(window, "visualViewport", {
        configurable: true,
        value: { scale: 1.8, height: 470, width: 216 },
      });
      const start = new Event("touchstart", { bubbles: true, cancelable: true });
      Object.defineProperty(start, "touches", { value: [{ clientX: 150, clientY: 600 }] });
      scrim.dispatchEvent(start);
      const zoomedMove = new Event("touchmove", { bubbles: true, cancelable: true });
      Object.defineProperty(zoomedMove, "touches", { value: [{ clientX: 150, clientY: 500 }] });
      scrim.dispatchEvent(zoomedMove);
      const zoomedWheel = new WheelEvent("wheel", { deltaY: 120, ctrlKey: false, bubbles: true, cancelable: true });
      scrim.dispatchEvent(zoomedWheel);
      Object.defineProperty(window, "visualViewport", { configurable: true, value: origVV });

      return {
        regularWheelPrevented: regularWheel.defaultPrevented,
        ctrlWheelPrevented: ctrlWheel.defaultPrevented,
        pinchMovePrevented: pinchMove.defaultPrevented,
        nearOneMovePrevented: nearOneMove.defaultPrevented,
        nearOneWheelPrevented: nearOneWheel.defaultPrevented,
        zoomedMovePrevented: zoomedMove.defaultPrevented,
        zoomedWheelPrevented: zoomedWheel.defaultPrevented,
      };
    });
    assert.equal(zoomChecks.regularWheelPrevented, true, "regular wheel on scrim must still be locked");
    assert.equal(zoomChecks.ctrlWheelPrevented, false, "ctrl+wheel zoom on scrim must NEVER be blocked");
    assert.equal(zoomChecks.pinchMovePrevented, false, "multi-touch pinch on scrim must NEVER be blocked");
    assert.equal(zoomChecks.nearOneMovePrevented, true, "single-touch move at visualViewport.scale <= 1.01 must stay locked");
    assert.equal(zoomChecks.nearOneWheelPrevented, true, "wheel at visualViewport.scale <= 1.01 must stay locked");
    assert.equal(zoomChecks.zoomedMovePrevented, false, "single-touch pan when visualViewport.scale > 1.01 must NEVER be blocked");
    assert.equal(zoomChecks.zoomedWheelPrevented, false, "wheel when visualViewport.scale > 1.01 must NEVER be blocked");

    // Real CDP pinch gesture on mobile nav scrim must zoom visualViewport.scale > 1.01 and allow wheel panning
    const cdp = await ctx.newCDPSession(page);
    await cdp.send("Input.synthesizePinchGesture", {
      x: 195,
      y: 650,
      scaleFactor: 1.5,
      relativeSpeed: 400,
    });
    await page.waitForTimeout(250);
    const afterRealPinch = await page.evaluate(() => {
      const scrim = document.querySelector(".base-layout__nav-scrim");
      const wheel = new WheelEvent("wheel", { deltaY: 120, ctrlKey: false, bubbles: true, cancelable: true });
      scrim.dispatchEvent(wheel);
      return {
        scale: window.visualViewport?.scale ?? 1,
        wheelPrevented: wheel.defaultPrevented,
      };
    });
    assert.ok(afterRealPinch.scale > 1.05, `CDP pinch-to-zoom on nav scrim must zoom page (got scale=${afterRealPinch.scale})`);
    assert.equal(afterRealPinch.wheelPrevented, false, "wheel while really pinch-zoomed (visualViewport.scale > 1.01) must NEVER be blocked");
    await cdp.detach();
    await page.close();

    // Fresh page (1x scale) for Search dialog & Photography metadata computed touch-action checks
    const page2 = await ctx.newPage();
    await page2.goto(`${baseUrl}/`, { waitUntil: "networkidle" });
    await clickCenter(page2, "[data-search-open]");
    await page2.waitForSelector(".search-dialog[open]");
    await page2.fill(".search-field__input", "css");
    await page2.waitForSelector(".search-dialog__list:not([hidden]) .search-option");
    const searchListTouchAction = await page2.evaluate(
      () => window.getComputedStyle(document.querySelector(".search-dialog__list")).touchAction,
    );
    assert.match(searchListTouchAction, /pinch-zoom/, `search list touch-action must allow pinch-zoom (got '${searchListTouchAction}')`);
    assert.match(searchListTouchAction, /pan-y/, `search list touch-action must allow pan-y (got '${searchListTouchAction}')`);
    await page2.keyboard.press("Escape");

    // Photography metadata drawer & scrim computed touch-action
    await page2.goto(`${baseUrl}/photography`, { waitUntil: "networkidle" });
    await page2.evaluate(() => document.querySelector("[data-gallery-trigger]")?.click());
    await page2.waitForSelector("[data-gallery-dialog][open]");
    await page2.waitForTimeout(250);
    await page2.click("[data-gallery-metadata-toggle]");
    await page2.waitForSelector("[data-gallery-metadata].is-visible");
    const metaTouchActions = await page2.evaluate(() => ({
      panel: window.getComputedStyle(document.querySelector("[data-gallery-metadata]")).touchAction,
      scrim: window.getComputedStyle(document.querySelector("[data-gallery-metadata-scrim]")).touchAction,
    }));
    assert.match(metaTouchActions.panel, /pinch-zoom/, `photo details touch-action must allow pinch-zoom (got '${metaTouchActions.panel}')`);
    assert.match(metaTouchActions.panel, /pan-y/, `photo details touch-action must allow pan-y (got '${metaTouchActions.panel}')`);
    assert.match(metaTouchActions.scrim, /pinch-zoom/, `photo details scrim touch-action must allow pinch-zoom (got '${metaTouchActions.scrim}')`);
    assert.notEqual(metaTouchActions.scrim, "none", "photo details scrim touch-action must not be none");

    await ctx.close();
  });

  await t.test("7. Rotation (viewport width change while overlay open) must not restore stale pixel scrollY", async () => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
    const page = await ctx.newPage();
    await page.goto(`${baseUrl}/`, { waitUntil: "networkidle" });

    // Scroll near the bottom on portrait 390x844 so rotating to landscape 844x390 shrinks scrollHeight and clamps scrollY
    const portraitTargetY = await page.evaluate(() =>
      Math.max(0, document.documentElement.scrollHeight - window.innerHeight - 40),
    );
    assert.ok(portraitTargetY > 600, `Expected tall portrait page (got targetY=${portraitTargetY})`);
    await scrollToY(page, portraitTargetY);
    const yBeforeOpen = await getScrollY(page);

    await clickCenter(page, "[data-search-open]");
    await page.waitForSelector(".search-dialog[open]");

    // Install scrollTo spy before rotating
    await page.evaluate(() => {
      window.__scrollToCalls = [];
      const orig = window.scrollTo.bind(window);
      window.scrollTo = (...args) => {
        window.__scrollToCalls.push(args);
        return orig(...args);
      };
    });

    // Rotate portrait (390x844) -> landscape (844x390)
    await page.setViewportSize({ width: 844, height: 390 });
    await page.waitForTimeout(150);
    const yAfterRotate = await getScrollY(page);
    assert.notEqual(
      yAfterRotate,
      yBeforeOpen,
      `Expected landscape reflow to shift/clamp scrollY (${yBeforeOpen} -> ${yAfterRotate})`,
    );

    // Close overlay: scrollLock must NOT call scrollTo to restore stale portrait scrollY
    await page.keyboard.press("Escape");
    await page.waitForTimeout(150);
    const scrollToCalls = await page.evaluate(() => window.__scrollToCalls);
    assert.equal(
      scrollToCalls.length,
      0,
      `Closing after rotation must not call window.scrollTo with stale scrollY (calls: ${JSON.stringify(scrollToCalls)})`,
    );
    assert.equal(await getScrollY(page), yAfterRotate, "scrollY must remain at post-rotation position");
    await assertUnlockedAndCanScroll(page, "search after rotation close");

    await ctx.close();
  });

  await t.test("8. pageshow/bfcache on photography lightbox must not call history.back() and keeps viewer open & locked", async () => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
    const page = await ctx.newPage();
    await page.goto(`${baseUrl}/photography`, { waitUntil: "networkidle" });
    await scrollToY(page, 500);

    await page.evaluate(() => {
      const t = [...document.querySelectorAll("[data-gallery-trigger]")].find((el) => {
        const r = el.getBoundingClientRect();
        return r.bottom > 140 && r.top < window.innerHeight - 40;
      });
      t?.click();
    });
    await page.waitForSelector("[data-gallery-dialog][open]");
    await page.waitForTimeout(350);
    const hashBefore = await page.evaluate(() => window.location.hash);
    assert.ok(hashBefore.startsWith("#"), `Expected photo deep-link hash (got '${hashBefore}')`);

    const bfcacheResult = await page.evaluate(() => {
      let backCalls = 0;
      let replaceCalls = 0;
      const origBack = window.history.back.bind(window.history);
      const origReplace = window.history.replaceState.bind(window.history);
      window.history.back = (...args) => {
        backCalls += 1;
        return origBack(...args);
      };
      window.history.replaceState = (...args) => {
        replaceCalls += 1;
        return origReplace(...args);
      };

      window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));

      window.history.back = origBack;
      window.history.replaceState = origReplace;
      return {
        backCalls,
        replaceCalls,
        dialogOpen: Boolean(document.querySelector("[data-gallery-dialog]")?.hasAttribute("open")),
        scrollLocked: document.documentElement.hasAttribute("data-scroll-locked"),
        hashAfter: window.location.hash,
      };
    });

    assert.equal(bfcacheResult.backCalls, 0, "pageshow/bfcache must NEVER call history.back()");
    assert.equal(bfcacheResult.replaceCalls, 0, "pageshow/bfcache must not mutate history via replaceState");
    assert.equal(bfcacheResult.dialogOpen, true, "photo viewer must remain open on bfcache pageshow");
    assert.equal(bfcacheResult.scrollLocked, true, "scroll lock must remain active on bfcache pageshow");
    assert.equal(bfcacheResult.hashAfter, hashBefore, "URL hash must remain untouched");

    // Verify background is still scroll-locked after bfcache pageshow
    await page.mouse.move(120, 24);
    await page.mouse.wheel(0, 300);
    await page.waitForTimeout(100);
    assert.equal(await getScrollY(page), 500, "background must remain locked after bfcache pageshow");

    // Normal close afterwards works and releases lock cleanly
    await page.keyboard.press("Escape");
    await page.waitForTimeout(200);
    assert.equal(await page.locator("[data-gallery-dialog][open]").count(), 0, "Escape closes lightbox after pageshow");
    await assertUnlockedAndCanScroll(page, "gallery after pageshow + Escape");

    await ctx.close();
  });

  await t.test("9. Blog diagram theme uses site theme with no flash (pre-module load + ClientRouter swap)", async () => {
    for (const [label, colorScheme, siteTheme, expectDark] of [
      ["OS dark + site light", "dark", "light", false],
      ["OS light + site dark", "light", "dark", true],
    ]) {
      const ctx = await browser.newContext({
        viewport: { width: 390, height: 844 },
        colorScheme,
      });
      await ctx.addInitScript((theme) => {
        window.localStorage.setItem("rp-theme", theme);
      }, siteTheme);
      const page = await ctx.newPage();

      // Pause deferred module scripts so we verify diagrams ALREADY match site theme BEFORE any ES module executes
      let releaseModules;
      const moduleGate = new Promise((res) => {
        releaseModules = res;
      });
      await page.route("**/_astro/*.js", async (route) => {
        await moduleGate;
        await route.continue();
      });

      await page.goto(`${baseUrl}/blog/building-quality-gated-ai-code-review-loops`, {
        waitUntil: "commit",
      });
      // Wait until the inline post-article script has parsed while all /_astro/*.js modules remain blocked
      await page.waitForFunction(() => Boolean(document.querySelector(".post-end")));

      const preModuleState = await page.evaluate(() => {
        const theme = document.documentElement.getAttribute("data-theme");
        const sources = [...document.querySelectorAll('.slug-prose picture source[srcset*=".dark."]')].map(
          (s) => s.getAttribute("media"),
        );
        return { theme, sources };
      });
      assert.equal(preModuleState.theme, siteTheme, `${label}: data-theme must be '${siteTheme}'`);
      assert.ok(preModuleState.sources.length >= 2, `${label}: expected at least 2 diagram dark sources`);
      for (const media of preModuleState.sources) {
        assert.equal(
          media,
          expectDark ? "all" : "not all",
          `${label}: diagram source media must match site theme BEFORE deferred modules run (got '${media}')`,
        );
      }

      releaseModules();
      await page.waitForLoadState("networkidle");

      const currentSrcs = await page.evaluate(() =>
        [...document.querySelectorAll(".slug-prose picture img")].map((img) => img.currentSrc),
      );
      for (const src of currentSrcs) {
        assert.equal(
          src.includes(".dark."),
          expectDark,
          `${label}: diagram img.currentSrc must match site theme (got '${src}')`,
        );
      }

      // Also verify opening the diagram lightbox uses the site theme SVG
      const trigger = page.locator("[data-diagram-zoom-trigger]").first();
      await trigger.scrollIntoViewIfNeeded();
      await trigger.click();
      await page.waitForSelector("[data-diagram-lightbox][open]");
      const lightboxSrc = await page.evaluate(
        () => document.querySelector("[data-diagram-lightbox-img]")?.getAttribute("src") ?? "",
      );
      assert.equal(
        lightboxSrc.includes(".dark."),
        expectDark,
        `${label}: zoomed diagram lightbox src must match site theme (got '${lightboxSrc}')`,
      );
      await page.keyboard.press("Escape");

      await ctx.close();
    }

    // ClientRouter swap from /blog -> post with OS dark + site light: diagram matches site theme immediately on swap
    {
      const ctx = await browser.newContext({
        viewport: { width: 390, height: 844 },
        colorScheme: "dark",
      });
      await ctx.addInitScript(() => {
        window.localStorage.setItem("rp-theme", "light");
      });
      const page = await ctx.newPage();
      await page.goto(`${baseUrl}/blog`, { waitUntil: "networkidle" });
      await page.evaluate(() => {
        window.__swapDiagramMedia = null;
        document.addEventListener(
          "astro:after-swap",
          () => {
            window.__swapDiagramMedia = [
              ...document.querySelectorAll('.slug-prose picture source[srcset*=".dark."]'),
            ].map((s) => s.getAttribute("media"));
          },
          { once: true },
        );
      });
      await page.click('a[href="/blog/building-quality-gated-ai-code-review-loops"]');
      await page.waitForURL(/building-quality-gated-ai-code-review-loops/);
      await page.waitForTimeout(250);
      const swapMedia = await page.evaluate(() => window.__swapDiagramMedia);
      assert.ok(Array.isArray(swapMedia) && swapMedia.length >= 2, "Expected diagram sources on ClientRouter swap");
      for (const media of swapMedia) {
        assert.equal(media, "not all", `ClientRouter swap must sync diagram media before paint (got '${media}')`);
      }
      await ctx.close();
    }
  });
});
