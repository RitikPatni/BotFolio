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
const LONG_POST = "/blog/building-quality-gated-ai-code-review-loops";
const SHORT_POST = "/blog/nomophobia";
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

async function getGeometry(page) {
  return page.evaluate(() => {
    const dock = document.querySelector("[data-floating-like]");
    const button = document.querySelector("[data-like-button]");
    const article = document.querySelector(".slug-prose");
    const postEnd = document.querySelector(".post-end");
    const dockStyle = dock ? getComputedStyle(dock) : null;
    const toBox = (el) => {
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return {
        x: r.left,
        y: r.top,
        width: r.width,
        height: r.height,
        top: r.top,
        bottom: r.bottom,
        left: r.left,
        right: r.right,
      };
    };
    return {
      buttonCount: document.querySelectorAll("[data-like-button]").length,
      dockCount: document.querySelectorAll("[data-floating-like]").length,
      dockHidden: dock ? dock.hidden : null,
      dockPosition: dockStyle ? dockStyle.position : null,
      dockBox: toBox(dock),
      buttonBox: toBox(button),
      articleBox: toBox(article),
      postEndBox: toBox(postEnd),
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
      mine: button?.dataset.likeMine ?? null,
      disabled: button ? button.disabled : null,
    };
  });
}

const { chromium } = await loadPlaywright();

test("B4: Like button at end of post on phones (390, 320, 200% text), floating on desktop/tablet (1280, 768)", async (t) => {
  const { server, baseUrl } = await startStaticServer();
  const browser = await chromium.launch({ headless: true });

  t.after(async () => {
    await browser.close();
    server.close();
  });

  await t.test("1. 390px phone: normal flow at end of post, covers nothing, visible without scrolling past, likes + hold + 10-like cap + error message", async () => {
    const viewport = { width: 390, height: 844 };
    const ctx = await browser.newContext({ viewport, hasTouch: true, isMobile: true });
    const page = await ctx.newPage();
    const posts = [];
    let failMode = false;

    try {
      await page.route("**/api/likes", async (route) => {
        const body = route.request().postDataJSON();
        posts.push(body);
        if (failMode) {
          await route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({}) });
          return;
        }
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ slug: body.slug, count: posts.length }),
        });
      });

      // Short post: visible right on load without scrolling past it
      await page.goto(`${baseUrl}${SHORT_POST}`, { waitUntil: "networkidle" });
      await page.waitForFunction(() => {
        const dock = document.querySelector("[data-floating-like]");
        return Boolean(dock && !dock.hidden);
      });
      const shortGeo = await getGeometry(page);
      assert.equal(shortGeo.buttonCount, 1, "390px short post must have exactly one like button");
      assert.equal(shortGeo.dockHidden, false, "390px short post dock must be visible on load");
      assert.notEqual(shortGeo.dockPosition, "fixed", "390px phone dock must not be position: fixed");
      assert.ok(shortGeo.buttonBox.top >= shortGeo.articleBox.bottom - 1, "390px button must sit after post body");
      assert.ok(shortGeo.buttonBox.bottom <= shortGeo.postEndBox.top + 1, "390px button must sit before post-end nav");
      assert.equal(rectsOverlap(shortGeo.buttonBox, shortGeo.articleBox), false, "390px button must not cover prose");
      assert.equal(rectsOverlap(shortGeo.buttonBox, shortGeo.postEndBox), false, "390px button must not cover post-end nav");
      assert.ok(shortGeo.buttonBox.bottom <= viewport.height, "short post button is visible without scrolling past it");

      // Long post: while scrolled in the middle of prose, button is NOT fixed over text
      await page.goto(`${baseUrl}${LONG_POST}`, { waitUntil: "networkidle" });
      await page.evaluate(() => window.scrollTo(0, 800));
      const midGeo = await getGeometry(page);
      assert.notEqual(midGeo.dockPosition, "fixed", "390px long post dock must not be fixed");
      assert.equal(midGeo.dockHidden, false, "390px long post dock must not be hidden");
      assert.ok(midGeo.buttonBox.top > viewport.height, "390px mid-post button must sit below viewport at end of post, not floating over prose");
      assert.equal(rectsOverlap(midGeo.buttonBox, midGeo.articleBox), false, "390px long post button must never overlap prose");
      assert.ok(midGeo.scrollWidth <= midGeo.clientWidth + 1, "390px must have no horizontal overflow");

      // Scroll all the way to the bottom (past prose into footer): button stays visible
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      await page.waitForTimeout(100);
      const bottomGeo = await getGeometry(page);
      assert.equal(bottomGeo.dockHidden, false, "390px button must stay visible even when prose scrolls out of view");

      // Scroll button cleanly into view and test like click (no double request)
      await page.evaluate(() => {
        const btn = document.querySelector("[data-like-button]");
        btn?.scrollIntoView({ behavior: "instant", block: "center" });
      });
      await page.locator("[data-like-button]").click();
      await page.waitForFunction(() => document.querySelector("[data-like-button]")?.dataset.likeMine === "1");
      assert.equal(posts.length, 1, "single tap must issue exactly one POST");

      // Test hold-to-repeat increments multiple likes
      const btn = page.locator("[data-like-button]");
      const box = await btn.boundingBox();
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down();
      await page.waitForTimeout(850);
      await page.mouse.up();
      await page.waitForFunction(() => Number(document.querySelector("[data-like-button]")?.dataset.likeMine) >= 3);
      await page.waitForTimeout(160); // allow :active press scale transition to settle
      const afterHoldMine = Number(await btn.getAttribute("data-like-mine"));
      assert.ok(afterHoldMine >= 3, `hold-to-repeat must deliver multiple likes, got ${afterHoldMine}`);

      // Test #22 failure message on 390px: visible, on screen, does not cover button, does not shift button
      failMode = true;
      const beforeErrBtn = await btn.boundingBox();
      await btn.click();
      await page.waitForSelector('[data-like-hint][data-like-error-visible="true"]');
      await page.waitForTimeout(250);
      const afterErrBtn = await btn.boundingBox();
      const errBox = await page.locator("[data-like-hint]").boundingBox();
      assert.ok(errBox && errBox.width > 0 && errBox.height > 0, "390px error message must be visible");
      assert.ok(
        errBox.x >= -0.5 && errBox.y >= -0.5 && errBox.x + errBox.width <= viewport.width + 0.5 && errBox.y + errBox.height <= viewport.height + 0.5,
        `390px error message must stay on screen (err=${JSON.stringify(errBox)})`,
      );
      assert.equal(rectsOverlap(errBox, afterErrBtn), false, "390px error message must not cover like button");
      assert.ok(
        Math.abs(afterErrBtn.y - beforeErrBtn.y) <= 0.5,
        `390px error message must not shift button (before=${JSON.stringify(beforeErrBtn)}, after=${JSON.stringify(afterErrBtn)})`,
      );

      // Also verify error stays on screen when scrolled all the way to bottom (button near sticky header)
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      await btn.click();
      await page.waitForSelector('[data-like-hint][data-like-error-visible="true"]');
      await page.waitForTimeout(250);
      const bottomErrBox = await page.locator("[data-like-hint]").boundingBox();
      const bottomBtnBox = await btn.boundingBox();
      const headerBottom = await page.evaluate(
        () => document.querySelector(".base-layout__header")?.getBoundingClientRect().bottom ?? 0,
      );
      assert.ok(
        bottomErrBox.y >= headerBottom - 1 &&
          bottomErrBox.y + bottomErrBox.height <= viewport.height + 0.5,
        `390px bottom-scrolled error must stay below sticky header and on screen (headerBottom=${headerBottom}, err=${JSON.stringify(bottomErrBox)})`,
      );
      assert.equal(rectsOverlap(bottomErrBox, bottomBtnBox), false, "390px bottom-scrolled error must not cover button");

      // Test 10-like limit
      failMode = false;
      const remaining = 10 - Number(await btn.getAttribute("data-like-mine"));
      for (let i = 0; i < remaining; i += 1) {
        await btn.click();
      }
      await page.waitForFunction(() => {
        const el = document.querySelector("[data-like-button]");
        return el?.dataset.likeMine === "10" && el?.disabled === true;
      });
      const limitHint = await page.locator("[data-like-hint]").textContent();
      assert.match(limitHint, /10-like limit/, "10-like limit hint must be preserved on phones");
    } finally {
      await ctx.close();
    }
  });

  await t.test("1b. 390px phone reduced motion preserves heart fill progress and disables animations", async () => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: "reduce" });
    const page = await ctx.newPage();
    try {
      await page.route("**/api/likes", (route) =>
        route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ slug: "nomophobia", count: 1 }) }),
      );
      await page.goto(`${baseUrl}${SHORT_POST}`, { waitUntil: "networkidle" });
      const btn = page.locator("[data-like-button]");
      await btn.click();
      await page.waitForFunction(() => document.querySelector("[data-like-button]")?.dataset.likeMine === "1");
      const motion = await page.evaluate(() => {
        const button = document.querySelector("[data-like-button]");
        const heart = document.querySelector("[data-like-heart]");
        const fill = document.querySelector("[data-like-fill-window]");
        return {
          heartAnim: getComputedStyle(heart).animationName,
          fillTransition: getComputedStyle(fill).transitionDuration,
          progressVar: button.style.getPropertyValue("--like-progress"),
          fillTransform: getComputedStyle(fill).transform,
        };
      });
      assert.equal(motion.heartAnim, "none", "reduced motion must disable heart pop animation");
      assert.equal(motion.fillTransition, "0s", "reduced motion must disable fill transition");
      assert.equal(motion.progressVar, "0.1", "reduced motion must preserve --like-progress");
      assert.notEqual(motion.fillTransform, "none", "reduced motion must preserve scaleY fill transform");
    } finally {
      await ctx.close();
    }
  });

  await t.test("2. 320px phone at 100% and 200% text: normal flow, no overflow, error fits without covering button", async () => {
    for (const [label, viewport, rootFontSize] of [
      ["320px 100%", { width: 320, height: 568 }, null],
      ["320px 200%", { width: 320, height: 640 }, "200%"],
    ]) {
      const ctx = await browser.newContext({ viewport, hasTouch: true, isMobile: true });
      const page = await ctx.newPage();
      try {
        await page.route("**/api/likes", (route) =>
          route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({}) }),
        );
        await page.goto(`${baseUrl}${LONG_POST}`, { waitUntil: "networkidle" });
        if (rootFontSize) {
          await page.evaluate((size) => {
            document.documentElement.style.fontSize = size;
          }, rootFontSize);
        }
        await page.evaluate(() => {
          const btn = document.querySelector("[data-like-button]");
          btn?.scrollIntoView({ behavior: "instant", block: "center" });
        });

        const geo = await getGeometry(page);
        assert.equal(geo.buttonCount, 1, `${label}: exactly one like button`);
        assert.notEqual(geo.dockPosition, "fixed", `${label}: must not be fixed`);
        assert.equal(geo.dockHidden, false, `${label}: must be visible`);
        assert.ok(geo.buttonBox.width >= 44 && geo.buttonBox.height >= 44, `${label}: >= 44px touch target`);
        assert.equal(rectsOverlap(geo.buttonBox, geo.articleBox), false, `${label}: must not cover prose`);
        assert.ok(geo.scrollWidth <= geo.clientWidth + 1, `${label}: no horizontal overflow`);

        const btn = page.locator("[data-like-button]");
        await btn.click();
        await page.waitForSelector('[data-like-hint][data-like-error-visible="true"]');
        await page.waitForTimeout(250);
        const btnBox = await btn.boundingBox();
        const errBox = await page.locator("[data-like-hint]").boundingBox();
        assert.ok(errBox && errBox.width > 0 && errBox.height > 0, `${label}: error visible`);
        assert.ok(
          errBox.x >= -0.5 && errBox.y >= -0.5 && errBox.x + errBox.width <= viewport.width + 0.5 && errBox.y + errBox.height <= viewport.height + 0.5,
          `${label}: error fits on screen (err=${JSON.stringify(errBox)}, vp=${JSON.stringify(viewport)})`,
        );
        assert.equal(rectsOverlap(errBox, btnBox), false, `${label}: error does not cover button`);
      } finally {
        await ctx.close();
      }
    }
  });

  await t.test("3. 1280px desktop and 768px tablet unchanged: floating fixed with same visibility rules", async () => {
    for (const [label, viewport] of [
      ["1280px desktop", { width: 1280, height: 600 }],
      ["768px tablet", { width: 768, height: 600 }],
    ]) {
      const ctx = await browser.newContext({ viewport });
      const page = await ctx.newPage();
      try {
        await page.goto(`${baseUrl}${LONG_POST}`, { waitUntil: "networkidle" });
        await page.evaluate(() => {
          const prose = document.querySelector(".slug-prose");
          prose?.scrollIntoView({ behavior: "instant", block: "start" });
          window.scrollBy(0, 120);
        });
        await page.waitForFunction(() => {
          const dock = document.querySelector("[data-floating-like]");
          return Boolean(dock && !dock.hidden);
        });
        const activeGeo = await getGeometry(page);
        assert.equal(activeGeo.dockPosition, "fixed", `${label}: dock must stay position: fixed`);
        assert.equal(activeGeo.dockHidden, false, `${label}: dock must be visible while prose intersects`);

        // Scroll past article to very bottom so prose leaves viewport -> floating dock hides
        await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
        await page.waitForFunction(() => {
          const dock = document.querySelector("[data-floating-like]");
          return Boolean(dock && dock.hidden);
        });
      } finally {
        await ctx.close();
      }
    }
  });

  await t.test("4. Survives rotation/resize across 44rem breakpoint and Astro ClientRouter navigation with one control state and no double requests", async () => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await ctx.newPage();
    const posts = [];

    try {
      await page.route("**/api/likes", async (route) => {
        const body = route.request().postDataJSON();
        posts.push(body);
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ slug: body.slug, count: posts.length }),
        });
      });

      await page.goto(`${baseUrl}${LONG_POST}`, { waitUntil: "networkidle" });
      await page.evaluate(() => {
        document.querySelector("[data-like-button]")?.scrollIntoView({ behavior: "instant", block: "center" });
      });
      await page.locator("[data-like-button]").click();
      await page.waitForFunction(() => document.querySelector("[data-like-button]")?.dataset.likeMine === "1");
      assert.equal(posts.length, 1);

      // Resize across 44rem (704px) to desktop/landscape (1280x600)
      await page.setViewportSize({ width: 1280, height: 600 });
      await page.evaluate(() => {
        document.querySelector(".slug-prose")?.scrollIntoView({ behavior: "instant", block: "start" });
        window.scrollBy(0, 120);
      });
      await page.waitForFunction(() => {
        const dock = document.querySelector("[data-floating-like]");
        return Boolean(dock && !dock.hidden && getComputedStyle(dock).position === "fixed");
      });
      assert.equal(await page.locator("[data-like-button]").getAttribute("data-like-mine"), "1");

      await page.locator("[data-like-button]").click();
      await page.waitForFunction(() => document.querySelector("[data-like-button]")?.dataset.likeMine === "2");
      assert.equal(posts.length, 2, "must not double-post after phone -> desktop resize");

      // Scroll past prose on desktop so dock hides, then resize back to phone -> dock must appear
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      await page.waitForFunction(() => document.querySelector("[data-floating-like]")?.hidden === true);

      await page.setViewportSize({ width: 390, height: 844 });
      await page.waitForFunction(() => {
        const dock = document.querySelector("[data-floating-like]");
        return Boolean(dock && !dock.hidden && getComputedStyle(dock).position !== "fixed");
      });
      assert.equal(await page.locator("[data-like-button]").getAttribute("data-like-mine"), "2");

      await page.evaluate(() => {
        document.querySelector("[data-like-button]")?.scrollIntoView({ behavior: "instant", block: "center" });
      });
      await page.locator("[data-like-button]").click();
      await page.waitForFunction(() => document.querySelector("[data-like-button]")?.dataset.likeMine === "3");
      assert.equal(posts.length, 3, "must not double-post after desktop -> phone resize");

      // Astro ClientRouter navigation: All notes -> another blog post
      await page.locator("a.all-notes-link").click();
      await page.waitForURL(`${baseUrl}/blog`);
      await page.locator(`a[href="${SHORT_POST}"]`).first().click();
      await page.waitForURL(`${baseUrl}${SHORT_POST}`);
      await page.waitForFunction(() => {
        const dock = document.querySelector("[data-floating-like]");
        return Boolean(dock && !dock.hidden && getComputedStyle(dock).position !== "fixed");
      });

      const navGeo = await getGeometry(page);
      assert.equal(navGeo.buttonCount, 1, "after Astro navigation, exactly one like button");
      assert.equal(navGeo.mine, "0", "new post starts at 0 likes");

      await page.locator("[data-like-button]").click();
      await page.waitForFunction(() => document.querySelector("[data-like-button]")?.dataset.likeMine === "1");
      assert.equal(posts.length, 4, "after Astro navigation, single tap sends exactly one POST");
      assert.equal(posts[3].slug, "nomophobia");
    } finally {
      await ctx.close();
    }
  });
});
