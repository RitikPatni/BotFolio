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

async function openFirstTile(page, { rootFontSize = null } = {}) {
  if (rootFontSize) {
    await page.evaluate((size) => {
      document.documentElement.style.fontSize = size;
    }, rootFontSize);
  }
  await page.evaluate(() => {
    const trigger = document.querySelector("[data-gallery-trigger]");
    if (!trigger) throw new Error("Missing gallery trigger");
    trigger.click();
  });
  await page.waitForSelector("[data-gallery-dialog][open]");
  await page.waitForFunction(
    () => !document.querySelector("[data-gallery-dialog]")?.hasAttribute("aria-busy"),
    { timeout: 10000 },
  );
  await page.waitForTimeout(260);
}

async function measureTopbar(page) {
  return page.evaluate(() => {
    const dialog = document.querySelector("[data-gallery-dialog]");
    const topbar = document.querySelector("[data-gallery-topbar]");
    const pager = topbar.querySelector(".photography__lightbox-pager");
    const actions = topbar.querySelector(".photography__lightbox-actions");
    const topbarRect = topbar.getBoundingClientRect();
    const topbarStyle = getComputedStyle(topbar);
    const padRight = parseFloat(topbarStyle.paddingRight);
    const padLeft = parseFloat(topbarStyle.paddingLeft);

    const rectOf = (el) => {
      const r = el.getBoundingClientRect();
      return {
        left: r.left,
        right: r.right,
        top: r.top,
        bottom: r.bottom,
        width: r.width,
        height: r.height,
        cy: r.top + r.height / 2,
      };
    };

    const actionButtons = [...actions.querySelectorAll("button")].filter((btn) => {
      if (btn.hidden) return false;
      const st = getComputedStyle(btn);
      return st.display !== "none" && st.visibility !== "hidden";
    });
    const pagerButtons = [...pager.querySelectorAll("button")].filter((btn) => {
      if (btn.hidden) return false;
      const st = getComputedStyle(btn);
      return st.display !== "none" && st.visibility !== "hidden";
    });
    const counter = topbar.querySelector("[data-gallery-counter]");
    const close = topbar.querySelector("[data-gallery-close]");

    return {
      viewportWidth: window.innerWidth,
      viewportHeight: window.innerHeight,
      dialogOverflowX: dialog.scrollWidth > dialog.clientWidth + 0.5,
      topbarOverflowX: topbar.scrollWidth > topbar.clientWidth + 0.5,
      topbarInnerLeft: topbarRect.left + padLeft,
      topbarInnerRight: topbarRect.right - padRight,
      topbarRect: rectOf(topbar),
      pagerRect: rectOf(pager),
      actionsRect: rectOf(actions),
      counterRect: rectOf(counter),
      closeRect: rectOf(close),
      closeMarginInlineStart: getComputedStyle(close).marginInlineStart,
      pagerButtons: pagerButtons.map((b) => ({
        label: b.getAttribute("aria-label"),
        rect: rectOf(b),
      })),
      actionButtons: actionButtons.map((b) => ({
        label: b.getAttribute("aria-label"),
        rect: rectOf(b),
      })),
    };
  });
}

function rectsOverlap(a, b, tolerance = 0.5) {
  return (
    a.left < b.right - tolerance &&
    a.right > b.left + tolerance &&
    a.top < b.bottom - tolerance &&
    a.bottom > b.top + tolerance
  );
}

function assertAllButtonsValid(m, label, { expectedSingleActionsRow = true } = {}) {
  assert.equal(m.dialogOverflowX, false, `${label}: dialog must not overflow horizontally`);
  assert.equal(m.topbarOverflowX, false, `${label}: topbar must not overflow horizontally`);

  const allControls = [...m.pagerButtons, ...m.actionButtons];
  for (const btn of allControls) {
    assert.ok(
      btn.rect.width >= 43.5 && btn.rect.height >= 43.5,
      `${label}: "${btn.label}" tap target must be >= 44px, got ${btn.rect.width.toFixed(1)}x${btn.rect.height.toFixed(1)}`,
    );
    assert.ok(
      btn.rect.left >= -0.5 && btn.rect.right <= m.viewportWidth + 0.5,
      `${label}: "${btn.label}" must fit within viewport width ${m.viewportWidth} (left=${btn.rect.left}, right=${btn.rect.right})`,
    );
  }

  // No overlap between any two controls or counter
  const boxes = [...allControls.map((b) => b.rect), m.counterRect];
  for (let i = 0; i < boxes.length; i += 1) {
    for (let j = i + 1; j < boxes.length; j += 1) {
      assert.equal(
        rectsOverlap(boxes[i], boxes[j]),
        false,
        `${label}: topbar controls ${i} and ${j} must not overlap`,
      );
    }
  }

  // Close button sits at the right end of its row (aligned to topbar inner right edge)
  assert.ok(
    Math.abs(m.closeRect.right - m.topbarInnerRight) <= 1.5,
    `${label}: Close button right edge (${m.closeRect.right.toFixed(1)}) must align with topbar inner right edge (${m.topbarInnerRight.toFixed(1)})`,
  );

  // Visual left-to-right order of action buttons matches DOM order (Close is rightmost)
  for (let i = 1; i < m.actionButtons.length; i += 1) {
    const prev = m.actionButtons[i - 1];
    const curr = m.actionButtons[i];
    if (expectedSingleActionsRow) {
      assert.ok(
        Math.abs(prev.rect.cy - curr.rect.cy) <= 2,
        `${label}: action buttons "${prev.label}" and "${curr.label}" must share one row (cy ${prev.rect.cy.toFixed(1)} vs ${curr.rect.cy.toFixed(1)})`,
      );
      assert.ok(
        prev.rect.right <= curr.rect.left + 0.5,
        `${label}: "${prev.label}" must sit to the left of "${curr.label}"`,
      );
    }
  }
}

const { chromium } = await loadPlaywright();

test("B5: Photo viewer Close button sits at the right end of its row on phones, desktop unchanged", async (t) => {
  const { server, baseUrl } = await startStaticServer();
  const browser = await chromium.launch({ headless: true });

  t.after(async () => {
    await browser.close();
    server.close();
  });

  await t.test("1. Portrait phones (390px and 320px at 100% text): Close sits at right end of row 2, 44px targets, no overlap", async () => {
    for (const [label, viewport] of [
      ["390x844 phone 100%", { width: 390, height: 844 }],
      ["320x568 phone 100%", { width: 320, height: 568 }],
    ]) {
      const ctx = await browser.newContext({ viewport, hasTouch: true, isMobile: true });
      const page = await ctx.newPage();
      try {
        await page.goto(`${baseUrl}/photography`, { waitUntil: "networkidle" });
        await openFirstTile(page);

        const m = await measureTopbar(page);
        assertAllButtonsValid(m, label);

        // On portrait phone, actions sit on row 2 below pager
        assert.ok(
          m.actionsRect.top >= m.pagerRect.bottom - 1,
          `${label}: actions row should sit below pager row`,
        );
        // First action button stays left-aligned with topbar inner left
        assert.ok(
          Math.abs(m.actionButtons[0].rect.left - m.topbarInnerLeft) <= 1.5,
          `${label}: Zoom out should stay aligned to left edge (${m.actionButtons[0].rect.left} vs ${m.topbarInnerLeft})`,
        );
        // Close button is pushed cleanly to the right end of row 2
        const metaBtn = m.actionButtons[m.actionButtons.length - 2];
        const closeBtn = m.actionButtons[m.actionButtons.length - 1];
        assert.equal(closeBtn.label, "Close gallery");
        assert.ok(
          closeBtn.rect.left - metaBtn.rect.right >= 20,
          `${label}: Close should be separated at the right end of row 2 (gap=${(closeBtn.rect.left - metaBtn.rect.right).toFixed(1)}px)`,
        );

        // Also when fullscreen button is hidden (e.g. iOS Safari), Close stays at right end
        await page.evaluate(() => {
          document.querySelector("[data-gallery-fullscreen-toggle]")?.setAttribute("hidden", "");
        });
        const mNoFs = await measureTopbar(page);
        assertAllButtonsValid(mNoFs, `${label} (no fullscreen)`);
      } finally {
        await ctx.close();
      }
    }
  });

  await t.test("2. 320px and 390px phones at 200% text (both short and tall viewports) and 667x375 landscape phone", async () => {
    const cases = [
      { label: "320x568 phone 200% text", viewport: { width: 320, height: 568 }, rootFontSize: "200%", expectSingleRowTopbar: false },
      { label: "320x960 tall phone 200% text", viewport: { width: 320, height: 960 }, rootFontSize: "200%", expectSingleRowTopbar: false },
      { label: "390x844 phone 200% text", viewport: { width: 390, height: 844 }, rootFontSize: "200%", expectSingleRowTopbar: false },
      { label: "667x375 landscape phone 100%", viewport: { width: 667, height: 375 }, rootFontSize: null, expectSingleRowTopbar: true },
    ];

    for (const c of cases) {
      const ctx = await browser.newContext({ viewport: c.viewport, hasTouch: true, isMobile: true });
      const page = await ctx.newPage();
      try {
        await page.goto(`${baseUrl}/photography`, { waitUntil: "networkidle" });
        await openFirstTile(page, { rootFontSize: c.rootFontSize });

        const m = await measureTopbar(page);
        assertAllButtonsValid(m, c.label);

        if (c.expectSingleRowTopbar) {
          assert.ok(
            Math.abs(m.pagerRect.cy - m.actionsRect.cy) <= 2,
            `${c.label}: pager and actions should remain on one row in landscape`,
          );
        }
      } finally {
        await ctx.close();
      }
    }
  });

  await t.test("3. Phone keyboard Tab order follows visual order (Prev, Next, Zoom out, Zoom in, Full screen, Metadata, Close)", async () => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
    const page = await ctx.newPage();
    try {
      await page.goto(`${baseUrl}/photography`, { waitUntil: "networkidle" });
      await openFirstTile(page);

      const initialLabel = await page.evaluate(() => document.activeElement?.getAttribute("aria-label"));
      assert.equal(initialLabel, "Close gallery", "Close button should receive initial focus");

      const expected = [
        "Previous frame",
        "Next frame",
        "Zoom out",
        "Zoom in",
        "Full screen",
        "Show metadata",
        "Close gallery",
      ];
      const visited = [];
      for (let i = 0; i < expected.length; i += 1) {
        await page.keyboard.press("Tab");
        const label = await page.evaluate(() => document.activeElement?.getAttribute("aria-label"));
        visited.push(label);
      }
      assert.deepEqual(visited, expected, "Phone Tab order must follow topbar visual reading order");
    } finally {
      await ctx.close();
    }
  });

  await t.test("4. Desktop (1280x800) and tablet (768x1024) remain unchanged", async () => {
    for (const [label, viewport] of [
      ["1280x800 desktop", { width: 1280, height: 800 }],
      ["768x1024 tablet", { width: 768, height: 1024 }],
    ]) {
      const ctx = await browser.newContext({ viewport });
      const page = await ctx.newPage();
      try {
        await page.goto(`${baseUrl}/photography`, { waitUntil: "networkidle" });
        await openFirstTile(page);

        const m = await measureTopbar(page);
        assertAllButtonsValid(m, label);

        // Desktop keeps actions tightly grouped on the right (no auto-margin gap before Close)
        const zoomIn = m.actionButtons.find((b) => b.label === "Zoom in");
        const fullBtn = m.actionButtons.find((b) => b.label === "Full screen");
        const metaBtn = m.actionButtons.find((b) => b.label === "Show metadata");
        const closeBtn = m.actionButtons.find((b) => b.label === "Close gallery");
        const standardGap = fullBtn.rect.left - zoomIn.rect.right;
        const closeGap = closeBtn.rect.left - metaBtn.rect.right;
        assert.ok(
          Math.abs(closeGap - standardGap) <= 1.5,
          `${label}: desktop Close button gap (${closeGap.toFixed(1)}) must match standard action gap (${standardGap.toFixed(1)})`,
        );
        // Actions container should not stretch full width on desktop
        assert.ok(
          m.actionsRect.width < m.topbarRect.width * 0.6,
          `${label}: desktop actions should remain shrink-wrapped on the right`,
        );
      } finally {
        await ctx.close();
      }
    }
  });
});
