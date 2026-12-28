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
const POST_PATH = "/blog/building-quality-gated-ai-code-review-loops";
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

function rectsOverlap(a, b, tolerance = 0.5) {
  return (
    a.x < b.x + b.width - tolerance &&
    a.x + a.width > b.x + tolerance &&
    a.y < b.y + b.height - tolerance &&
    a.y + a.height > b.y + tolerance
  );
}

async function openPostAndRevealLikeButton(page, baseUrl, { status = 500, body = {}, rootFontSize = null } = {}) {
  await page.route("**/api/likes", (route) =>
    route.fulfill({
      status,
      contentType: "application/json",
      body: JSON.stringify(body),
    }),
  );
  await page.goto(`${baseUrl}${POST_PATH}`, { waitUntil: "networkidle" });
  if (rootFontSize) {
    await page.evaluate((size) => {
      document.documentElement.style.fontSize = size;
    }, rootFontSize);
  }
  await page.evaluate(() => {
    const prose = document.querySelector(".slug-prose");
    if (prose) prose.scrollIntoView({ behavior: "instant", block: "start" });
    window.scrollBy(0, 120);
  });
  await page.waitForFunction(() => {
    const dock = document.querySelector("[data-floating-like]");
    return Boolean(dock && !dock.hidden);
  });
  await page.evaluate(() => {
    const dock = document.querySelector("[data-floating-like]");
    const button = document.querySelector("[data-like-button]");
    if (dock && button && getComputedStyle(dock).position !== "fixed") {
      button.scrollIntoView({ behavior: "instant", block: "center" });
    }
  });
}

async function assertMessageLayoutAndButtonStability(page, viewport, label, { minFontPx }) {
  const button = page.locator("[data-like-button]");
  const hint = page.locator("[data-like-hint]");

  const beforeBtn = await button.boundingBox();
  assert.ok(beforeBtn, `${label}: like button must be visible before click`);

  await button.click();
  await page.waitForSelector('[data-like-hint][data-like-error-visible="true"]');
  // Wait past entrance and button shake animations to verify resting geometry
  await page.waitForTimeout(300);

  const afterBtn = await button.boundingBox();
  assert.ok(afterBtn, `${label}: like button must remain visible after error`);
  assert.ok(
    Math.abs(afterBtn.x - beforeBtn.x) <= 0.5 &&
      Math.abs(afterBtn.y - beforeBtn.y) <= 0.5 &&
      Math.abs(afterBtn.width - beforeBtn.width) <= 0.5 &&
      Math.abs(afterBtn.height - beforeBtn.height) <= 0.5,
    `${label}: like button must not move (before=${JSON.stringify(beforeBtn)}, after=${JSON.stringify(afterBtn)})`,
  );

  const msgBox = await hint.boundingBox();
  assert.ok(msgBox && msgBox.width > 0 && msgBox.height > 0, `${label}: error message must have non-zero box`);
  assert.ok(
    msgBox.x >= -0.5 &&
      msgBox.y >= -0.5 &&
      msgBox.x + msgBox.width <= viewport.width + 0.5 &&
      msgBox.y + msgBox.height <= viewport.height + 0.5,
    `${label}: error message must stay completely on screen (viewport=${JSON.stringify(viewport)}, msg=${JSON.stringify(msgBox)})`,
  );
  assert.equal(
    rectsOverlap(msgBox, afterBtn),
    false,
    `${label}: error message must not cover the like button (msg=${JSON.stringify(msgBox)}, btn=${JSON.stringify(afterBtn)})`,
  );

  const metrics = await page.evaluate(() => {
    const el = document.querySelector("[data-like-hint]");
    const style = getComputedStyle(el);
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const hit = document.elementFromPoint(cx, cy);
    return {
      fontSizePx: parseFloat(style.fontSize),
      pointerEvents: style.pointerEvents,
      scrollHeight: el.scrollHeight,
      clientHeight: el.clientHeight,
      scrollableAttr: el.dataset.likeErrorScrollable ?? null,
      hitIsHint: Boolean(hit && (hit === el || el.contains(hit))),
      text: el.textContent,
    };
  });

  assert.ok(
    metrics.fontSizePx >= minFontPx - 0.1,
    `${label}: font-size must be >= ${minFontPx}px, got ${metrics.fontSizePx}px`,
  );
  return { beforeBtn, afterBtn, msgBox, metrics };
}

const { chromium } = await loadPlaywright();

test("Like error message E2E in Chromium (320px, 200% text, reduced motion, tap-through, hover pause)", async (t) => {
  const { server, baseUrl } = await startStaticServer();
  const browser = await chromium.launch({ headless: true });

  t.after(async () => {
    await browser.close();
    server.close();
  });

  await t.test("1. 320px viewport (100% text): on screen, does not cover button, button does not move, taps pass through when non-scrolling", async () => {
    const viewport = { width: 320, height: 568 };
    const ctx = await browser.newContext({ viewport, hasTouch: true, isMobile: true });
    const page = await ctx.newPage();
    try {
      await openPostAndRevealLikeButton(page, baseUrl);
      const { metrics } = await assertMessageLayoutAndButtonStability(page, viewport, "320px 100%", {
        minFontPx: 14,
      });

      assert.ok(
        metrics.scrollHeight <= metrics.clientHeight + 1,
        `320px 100%: expected non-scrolling message (scrollHeight=${metrics.scrollHeight}, clientHeight=${metrics.clientHeight})`,
      );
      assert.equal(metrics.pointerEvents, "none", "320px 100%: non-scrolling message must have pointer-events: none");
      assert.equal(metrics.scrollableAttr, null, "320px 100%: non-scrolling message must not set scrollable attribute");
      assert.equal(metrics.hitIsHint, false, "320px 100%: taps over non-scrolling message must hit article underneath");
    } finally {
      await ctx.close();
    }
  });

  await t.test("2. 320px viewport at 200% text: on screen, >= 0.875rem (28px), does not cover button, button does not move", async () => {
    const viewport = { width: 320, height: 640 };
    const ctx = await browser.newContext({ viewport, hasTouch: true, isMobile: true });
    const page = await ctx.newPage();
    try {
      await openPostAndRevealLikeButton(page, baseUrl, { rootFontSize: "200%" });

      const { metrics } = await assertMessageLayoutAndButtonStability(page, viewport, "320px 200%", {
        minFontPx: 28,
      });
      const expectedScrollable = metrics.scrollHeight > metrics.clientHeight + 1;
      assert.equal(
        metrics.pointerEvents,
        expectedScrollable ? "auto" : "none",
        "320px 200%: pointer-events must match whether message actually has to scroll",
      );
    } finally {
      await ctx.close();
    }
  });

  await t.test("3. 320px short viewport at 200% text: when message must scroll, stays on screen, does not cover button, enables pointer-events: auto", async () => {
    const viewport = { width: 320, height: 420 };
    const ctx = await browser.newContext({ viewport, hasTouch: true, isMobile: true });
    const page = await ctx.newPage();
    try {
      await openPostAndRevealLikeButton(page, baseUrl, { rootFontSize: "200%" });

      const { metrics } = await assertMessageLayoutAndButtonStability(page, viewport, "320px short 200%", {
        minFontPx: 28,
      });
      assert.ok(
        metrics.scrollHeight > metrics.clientHeight + 1,
        `320px short 200%: expected overflowing scrollable message (scrollHeight=${metrics.scrollHeight}, clientHeight=${metrics.clientHeight})`,
      );
      assert.equal(metrics.pointerEvents, "auto", "scrollable message must enable pointer-events: auto so user can scroll it");
      assert.equal(metrics.scrollableAttr, "true");
      assert.equal(metrics.hitIsHint, true, "scrollable message must receive pointer hits so user can scroll it");
    } finally {
      await ctx.close();
    }
  });

  await t.test("4. prefers-reduced-motion: reduce sets animation: none on error message and button", async () => {
    const viewport = { width: 320, height: 568 };
    const ctx = await browser.newContext({ viewport, reducedMotion: "reduce" });
    const page = await ctx.newPage();
    try {
      await openPostAndRevealLikeButton(page, baseUrl);
      await page.locator("[data-like-button]").click();
      await page.waitForSelector('[data-like-hint][data-like-error-visible="true"]');

      const motion = await page.evaluate(() => {
        const hint = document.querySelector("[data-like-hint]");
        const button = document.querySelector("[data-like-button]");
        return {
          hintAnimationName: getComputedStyle(hint).animationName,
          buttonAnimationName: getComputedStyle(button).animationName,
        };
      });
      assert.equal(motion.hintAnimationName, "none", "reduced motion must set animation-name: none on error message");
      assert.equal(motion.buttonAnimationName, "none", "reduced motion must set animation-name: none on like button");
    } finally {
      await ctx.close();
    }
  });

  await t.test("5. Auto-dismiss ~10s pauses while hovered over non-scrolling message and resumes on leave", async () => {
    const viewport = { width: 1280, height: 720 };
    const ctx = await browser.newContext({ viewport });
    const page = await ctx.newPage();
    try {
      await page.clock.install();
      await openPostAndRevealLikeButton(page, baseUrl);
      await page.locator("[data-like-button]").click();
      await page.waitForSelector('[data-like-hint][data-like-error-visible="true"]');

      const msgBox = await page.locator("[data-like-hint]").boundingBox();
      assert.ok(msgBox, "message box must exist");

      // Move pointer away from message, let 5s pass -> still visible
      await page.mouse.move(10, 10);
      await page.clock.runFor(5000);
      assert.equal(
        await page.locator("[data-like-hint]").getAttribute("data-like-error-visible"),
        "true",
        "message must still be visible after 5s",
      );

      // Hover over the message (even though pointer-events: none!) -> pauses auto-dismiss
      await page.mouse.move(msgBox.x + msgBox.width / 2, msgBox.y + msgBox.height / 2);
      await page.clock.runFor(15000);
      assert.equal(
        await page.locator("[data-like-hint]").getAttribute("data-like-error-visible"),
        "true",
        "message must remain visible while hovered past 10s",
      );

      // Move pointer away -> resumes remaining ~5s
      await page.mouse.move(10, 10);
      await page.clock.runFor(4000);
      assert.equal(
        await page.locator("[data-like-hint]").getAttribute("data-like-error-visible"),
        "true",
        "message must still be visible with remaining time left",
      );

      await page.clock.runFor(1500);
      const dismissed = await page.evaluate(() => {
        const el = document.querySelector("[data-like-hint]");
        return {
          hidden: el.classList.contains("visually-hidden"),
          visibleAttr: el.dataset.likeErrorVisible ?? null,
          text: el.textContent,
        };
      });
      assert.equal(dismissed.hidden, true, "message must auto-dismiss after remaining time elapses");
      assert.equal(dismissed.visibleAttr, null);
      assert.equal(dismissed.text, "");
    } finally {
      await ctx.close();
    }
  });
});
