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

async function scrollToY(page, y) {
  await page.evaluate((top) => window.scrollTo({ top, behavior: "instant" }), y);
  await page.waitForTimeout(40);
}

async function getScrollY(page) {
  return page.evaluate(() => Math.round(window.scrollY));
}

async function openVisibleTile(page) {
  const index = await page.evaluate(() => {
    const triggers = [...document.querySelectorAll("[data-gallery-trigger]")];
    const visible = triggers.find((el) => {
      const r = el.getBoundingClientRect();
      return r.bottom > 140 && r.top < window.innerHeight - 40;
    });
    if (!visible) return -1;
    visible.click();
    return Number(visible.getAttribute("data-gallery-index"));
  });
  assert.ok(index >= 0, "Expected a visible gallery trigger");
  await page.waitForSelector("[data-gallery-dialog][open]");
  await page.waitForFunction(
    () => !document.querySelector("[data-gallery-dialog]")?.hasAttribute("aria-busy"),
    { timeout: 10000 },
  );
  await page.waitForTimeout(300);
  return index;
}

async function getViewerState(page) {
  return page.evaluate(() => {
    const dialog = document.querySelector("[data-gallery-dialog]");
    const shell = document.querySelector("[data-gallery-shell]");
    const metadata = document.querySelector("[data-gallery-metadata]");
    const toggle = document.querySelector("[data-gallery-metadata-toggle]");
    const zoomOut = document.querySelector("[data-gallery-zoom-out]");
    const active = document.activeElement;
    return {
      dialogOpen: Boolean(dialog?.hasAttribute("open")),
      metadataVisibleClass: Boolean(metadata?.classList.contains("is-visible")),
      metadataHidden: Boolean(metadata?.hidden),
      metadataInert: Boolean(metadata?.inert),
      shellMetadataAttr: shell?.getAttribute("data-metadata-visible") ?? null,
      toggleExpanded: toggle?.getAttribute("aria-expanded") ?? null,
      zoomOutDisabled: zoomOut?.getAttribute("aria-disabled") ?? null,
      scrollLocked: document.documentElement.hasAttribute("data-scroll-locked"),
      scrollY: Math.round(window.scrollY),
      activeMatchesMetadataToggle: Boolean(active?.matches("[data-gallery-metadata-toggle]")),
      activeTriggerIndex: active?.matches("[data-gallery-trigger]")
        ? Number(active.getAttribute("data-gallery-index"))
        : null,
      userActivationActive: Boolean(navigator.userActivation?.isActive),
    };
  });
}

async function assertUnlockedAndCanScroll(page, label) {
  const locked = await page.evaluate(() => ({
    htmlOverflow: document.documentElement.style.overflow,
    bodyPosition: document.body.style.position,
    lockedAttr: document.documentElement.hasAttribute("data-scroll-locked"),
  }));
  assert.equal(locked.htmlOverflow, "", `${label}: html overflow must be cleared`);
  assert.equal(locked.bodyPosition, "", `${label}: body position must be cleared`);
  assert.equal(locked.lockedAttr, false, `${label}: data-scroll-locked must be cleared`);

  const before = await getScrollY(page);
  const delta = before > 200 ? -150 : 200;
  await page.mouse.move(195, 400);
  await page.mouse.wheel(0, delta);
  await page.waitForTimeout(120);
  const after = await getScrollY(page);
  assert.notEqual(after, before, `${label}: page must scroll freely after close`);
}

async function touchDrag(page, x1, y1, x2, y2, steps = 8) {
  const client = await page.context().newCDPSession(page);
  await client.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [{ x: Math.round(x1), y: Math.round(y1), id: 1 }],
  });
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
  await page.waitForTimeout(160);
}

const { chromium } = await loadPlaywright();

test("Photo viewer L4: Escape closes details panel first, second Escape closes viewer", async (t) => {
  const { server, baseUrl } = await startStaticServer();
  const browser = await chromium.launch({ headless: true });

  t.after(async () => {
    await browser.close();
    server.close();
  });

  await t.test("1. Desktop and mobile: Escape closes ONLY open details panel and returns focus to toggle; second Escape closes viewer", async () => {
    for (const [label, opts] of [
      ["1280 desktop", { viewport: { width: 1280, height: 800 } }],
      ["390 mobile touch", { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }],
    ]) {
      const ctx = await browser.newContext(opts);
      const page = await ctx.newPage();
      try {
        await page.goto(`${baseUrl}/photography`, { waitUntil: "networkidle" });
        await scrollToY(page, 500);

        for (const [focusLabel, focusSelector] of [
          ["focus inside panel (metadata close button)", "[data-gallery-metadata-close]"],
          ["focus on metadata toggle button", "[data-gallery-metadata-toggle]"],
          ["focus on viewer close button", "[data-gallery-close]"],
        ]) {
          await scrollToY(page, 500);
          const tileIndex = await openVisibleTile(page);

          // Open details panel via toggle click
          await page.click("[data-gallery-metadata-toggle]");
          await page.waitForSelector("[data-gallery-metadata].is-visible");
          await page.waitForTimeout(100);
          await page.focus(focusSelector);

          // First Escape: closes ONLY the details panel, viewer stays open, focus returns to toggle
          await page.keyboard.press("Escape");
          await page.waitForTimeout(150);

          const afterEsc1 = await getViewerState(page);
          assert.equal(afterEsc1.dialogOpen, true, `${label} (${focusLabel}): Escape #1 must keep viewer open`);
          assert.equal(afterEsc1.metadataVisibleClass, false, `${label} (${focusLabel}): Escape #1 must close details panel`);
          assert.equal(afterEsc1.metadataHidden, true, `${label} (${focusLabel}): details panel must be hidden after Escape #1`);
          assert.equal(afterEsc1.metadataInert, true, `${label} (${focusLabel}): details panel must be inert after Escape #1`);
          assert.equal(afterEsc1.shellMetadataAttr, "false", `${label} (${focusLabel}): shell data-metadata-visible must be false`);
          assert.equal(afterEsc1.toggleExpanded, "false", `${label} (${focusLabel}): toggle aria-expanded must be false`);
          assert.equal(
            afterEsc1.activeMatchesMetadataToggle,
            true,
            `${label} (${focusLabel}): focus must return to metadata toggle after Escape #1`,
          );
          assert.equal(afterEsc1.scrollLocked, true, `${label} (${focusLabel}): scroll lock must stay active while viewer is open`);
          assert.equal(afterEsc1.scrollY, 500, `${label} (${focusLabel}): scrollY must stay preserved at 500`);

          // Second Escape: closes the viewer, returns focus to trigger, releases scroll lock
          await page.keyboard.press("Escape");
          await page.waitForTimeout(200);

          const afterEsc2 = await getViewerState(page);
          assert.equal(afterEsc2.dialogOpen, false, `${label} (${focusLabel}): Escape #2 must close viewer`);
          assert.equal(
            afterEsc2.activeTriggerIndex,
            tileIndex,
            `${label} (${focusLabel}): Escape #2 must return focus to photo tile trigger ${tileIndex}`,
          );
          assert.equal(afterEsc2.scrollY, 500, `${label} (${focusLabel}): Escape #2 must preserve scrollY=500`);
          await assertUnlockedAndCanScroll(page, `${label} (${focusLabel}) after Escape #2`);
        }
      } finally {
        await ctx.close();
      }
    }
  });

  await t.test("2. Repeated Escapes & Chrome CloseWatcher without user activation (zoomed + panel open, and deep-link open)", async () => {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await ctx.newPage();
    try {
      // 2a. Real clicks to open -> zoom in -> open details -> 3 consecutive Escapes with NO user activation between them
      await page.goto(`${baseUrl}/photography`, { waitUntil: "networkidle" });
      await scrollToY(page, 500);
      await openVisibleTile(page);

      await page.click("[data-gallery-zoom-in]");
      await page.waitForSelector('[data-gallery-zoom-out][aria-disabled="false"]');
      assert.equal(
        await page.getAttribute("[data-gallery-zoom-out]", "aria-disabled"),
        "false",
        "Photo must be zoomed before opening details panel",
      );

      await page.click("[data-gallery-metadata-toggle]");
      await page.waitForSelector("[data-gallery-metadata].is-visible");
      await page.waitForTimeout(100);

      // Escape #1: closes ONLY the panel, keeps viewer open & zoomed, returns focus to toggle
      await page.keyboard.press("Escape");
      await page.waitForTimeout(150);
      const s1 = await getViewerState(page);
      assert.equal(s1.dialogOpen, true, "Zoomed+panel Escape #1 must keep viewer open");
      assert.equal(s1.metadataVisibleClass, false, "Zoomed+panel Escape #1 must close details panel");
      assert.equal(s1.activeMatchesMetadataToggle, true, "Zoomed+panel Escape #1 must return focus to metadata toggle");
      assert.equal(s1.zoomOutDisabled, "false", "Zoomed+panel Escape #1 must keep photo zoomed");

      // Escape #2 (immediate repeated Escape, no user activation in between): resets zoom to 1x, viewer stays open!
      await page.keyboard.press("Escape");
      await page.waitForTimeout(150);
      const s2 = await getViewerState(page);
      assert.equal(s2.dialogOpen, true, "Zoomed+panel Escape #2 must reset zoom without Chrome CloseWatcher force-closing dialog");
      assert.equal(s2.zoomOutDisabled, "true", "Zoomed+panel Escape #2 must reset zoom to 1x");

      // Escape #3: closes viewer cleanly
      await page.keyboard.press("Escape");
      await page.waitForTimeout(200);
      const s3 = await getViewerState(page);
      assert.equal(s3.dialogOpen, false, "Zoomed+panel Escape #3 must close viewer");
      await assertUnlockedAndCanScroll(page, "after zoomed+panel 3-Escape sequence");

      // 2b. Deep-link open in a fresh page with NO transient user activation at all
      //     (navigator.userActivation.isActive === false): zoom + open details programmatically ->
      //     3 consecutive Escapes must still work reliably!
      const freshCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
      const freshPage = await freshCtx.newPage();
      try {
        const cdp = await freshCtx.newCDPSession(freshPage);
        const evalNoGesture = async (expression) => {
          const res = await cdp.send("Runtime.evaluate", {
            expression,
            returnByValue: true,
            userGesture: false,
          });
          return res.result.value;
        };
        const waitNoGesture = async (predicateExpr, timeoutMs = 10000) => {
          const deadline = Date.now() + timeoutMs;
          while (Date.now() < deadline) {
            if (await evalNoGesture(`Boolean(${predicateExpr})`)) return;
            await freshPage.waitForTimeout(50);
          }
          throw new Error(`Timed out waiting for: ${predicateExpr}`);
        };

        await freshPage.goto(`${baseUrl}/photography#flamingo-flight`, { waitUntil: "networkidle" });
        await waitNoGesture(
          `document.querySelector("[data-gallery-dialog]")?.hasAttribute("open") && !document.querySelector("[data-gallery-dialog]")?.hasAttribute("aria-busy")`,
        );
        await freshPage.waitForTimeout(300);
        await evalNoGesture(`document.querySelector("[data-gallery-zoom-in]")?.click()`);
        await waitNoGesture(
          `document.querySelector("[data-gallery-zoom-out]")?.getAttribute("aria-disabled") === "false"`,
        );
        await evalNoGesture(`document.querySelector("[data-gallery-metadata-toggle]")?.click()`);
        await waitNoGesture(
          `document.querySelector("[data-gallery-metadata]")?.classList.contains("is-visible")`,
        );
        await freshPage.waitForTimeout(150);

        const readNoGesture = () =>
          evalNoGesture(`(() => {
            const dialog = document.querySelector("[data-gallery-dialog]");
            const metadata = document.querySelector("[data-gallery-metadata]");
            const zoomOut = document.querySelector("[data-gallery-zoom-out]");
            const active = document.activeElement;
            return {
              dialogOpen: Boolean(dialog?.hasAttribute("open")),
              metadataVisibleClass: Boolean(metadata?.classList.contains("is-visible")),
              zoomOutDisabled: zoomOut?.getAttribute("aria-disabled") ?? null,
              activeMatchesMetadataToggle: Boolean(active?.matches("[data-gallery-metadata-toggle]")),
              userActivationActive: Boolean(navigator.userActivation?.isActive),
            };
          })()`);

        const preNoActivation = await readNoGesture();
        assert.equal(
          preNoActivation.userActivationActive,
          false,
          "Precondition: userActivation.isActive must be false to exercise Chrome CloseWatcher without activation",
        );
        assert.equal(preNoActivation.zoomOutDisabled, "false", "Precondition: photo must be zoomed");

        // Escape #1 -> closes panel only (no user activation)
        await freshPage.keyboard.press("Escape");
        await freshPage.waitForTimeout(150);
        const n1 = await readNoGesture();
        assert.equal(n1.userActivationActive, false, "Escape #1 must not grant transient user activation");
        assert.equal(n1.dialogOpen, true, "No-activation Escape #1 must keep viewer open");
        assert.equal(n1.metadataVisibleClass, false, "No-activation Escape #1 must close panel");
        assert.equal(n1.activeMatchesMetadataToggle, true, "No-activation Escape #1 must focus metadata toggle");
        assert.equal(n1.zoomOutDisabled, "false", "No-activation Escape #1 must keep zoom");

        // Escape #2 -> resets zoom only (would be force-closed by CloseWatcher if cancel alone handled Escape!)
        await freshPage.keyboard.press("Escape");
        await freshPage.waitForTimeout(150);
        const n2 = await readNoGesture();
        assert.equal(n2.userActivationActive, false, "Escape #2 must still have no transient user activation");
        assert.equal(n2.dialogOpen, true, "No-activation Escape #2 must keep viewer open (not force-closed by CloseWatcher)");
        assert.equal(n2.zoomOutDisabled, "true", "No-activation Escape #2 must reset zoom to 1x");

        // Escape #3 -> closes viewer
        await freshPage.keyboard.press("Escape");
        await freshPage.waitForTimeout(200);
        const n3 = await readNoGesture();
        assert.equal(n3.dialogOpen, false, "No-activation Escape #3 must close viewer");
        await cdp.detach();
      } finally {
        await freshCtx.close();
      }

      // 2c. Re-open details panel multiple times and close with Escape each time
      await page.goto(`${baseUrl}/photography`, { waitUntil: "networkidle" });
      await openVisibleTile(page);
      for (let cycle = 1; cycle <= 3; cycle += 1) {
        await page.click("[data-gallery-metadata-toggle]");
        await page.waitForSelector("[data-gallery-metadata].is-visible");
        await page.keyboard.press("Escape");
        await page.waitForTimeout(120);
        const st = await getViewerState(page);
        assert.equal(st.dialogOpen, true, `Repeat cycle #${cycle}: Escape must keep viewer open`);
        assert.equal(st.metadataVisibleClass, false, `Repeat cycle #${cycle}: Escape must close panel`);
        assert.equal(st.activeMatchesMetadataToggle, true, `Repeat cycle #${cycle}: focus must return to toggle`);
      }
      // Holding Escape down (key repeat) and a follow-up native cancel before keyup
      // must keep the cancel suppressed and leave the viewer open with panel closed.
      await page.click("[data-gallery-metadata-toggle]");
      await page.waitForSelector("[data-gallery-metadata].is-visible");
      await page.keyboard.down("Escape");
      await page.keyboard.down("Escape");
      const followUpCancelPrevented = await page.evaluate(() => {
        const ev = new Event("cancel", { cancelable: true });
        document.querySelector("[data-gallery-dialog]")?.dispatchEvent(ev);
        return ev.defaultPrevented;
      });
      await page.keyboard.up("Escape");
      await page.waitForTimeout(120);
      const afterHold = await getViewerState(page);
      assert.equal(followUpCancelPrevented, true, "Follow-up cancel after handled Escape must be defaultPrevented");
      assert.equal(afterHold.dialogOpen, true, "Held Escape + follow-up cancel must keep viewer open");
      assert.equal(afterHold.metadataVisibleClass, false, "Held Escape must close details panel");
      assert.equal(afterHold.activeMatchesMetadataToggle, true, "Held Escape must return focus to toggle");

      // Native dialog cancel event (e.g. Android system Back, without preceding Escape keydown)
      // must behave as before this branch: old zoom-then-close with NO details-panel step.
      // Case A: zoomed + details panel open -> cancel #1 resets zoom only (keeps panel open), cancel #2 closes viewer.
      await page.click("[data-gallery-zoom-in]");
      await page.waitForSelector('[data-gallery-zoom-out][aria-disabled="false"]');
      await page.click("[data-gallery-metadata-toggle]");
      await page.waitForSelector("[data-gallery-metadata].is-visible");
      await page.evaluate(() => {
        document.querySelector("[data-gallery-dialog]")?.dispatchEvent(new Event("cancel", { cancelable: true }));
      });
      await page.waitForTimeout(150);
      const afterZoomedCancel1 = await getViewerState(page);
      assert.equal(afterZoomedCancel1.dialogOpen, true, "Native cancel while zoomed must keep viewer open");
      assert.equal(afterZoomedCancel1.zoomOutDisabled, "true", "Native cancel while zoomed must reset zoom to 1x");
      assert.equal(
        afterZoomedCancel1.metadataVisibleClass,
        true,
        "Native cancel while zoomed must NOT close details panel (no panel step)",
      );

      await page.evaluate(() => {
        document.querySelector("[data-gallery-dialog]")?.dispatchEvent(new Event("cancel", { cancelable: true }));
      });
      await page.waitForTimeout(200);
      const afterZoomedCancel2 = await getViewerState(page);
      assert.equal(afterZoomedCancel2.dialogOpen, false, "Second native cancel at 1x with panel open must close viewer");
      await assertUnlockedAndCanScroll(page, "after zoomed native cancel sequence");

      // Case B: at 1x + details panel open -> single native cancel closes viewer immediately (no panel step).
      await scrollToY(page, 500);
      await openVisibleTile(page);
      await page.click("[data-gallery-metadata-toggle]");
      await page.waitForSelector("[data-gallery-metadata].is-visible");
      await page.evaluate(() => {
        document.querySelector("[data-gallery-dialog]")?.dispatchEvent(new Event("cancel", { cancelable: true }));
      });
      await page.waitForTimeout(200);
      const afterUnzoomedCancel = await getViewerState(page);
      assert.equal(
        afterUnzoomedCancel.dialogOpen,
        false,
        "Native cancel at 1x with details panel open must close viewer immediately (no panel step)",
      );
      assert.equal(afterUnzoomedCancel.scrollY, 500, "Native cancel must preserve scrollY=500");
      await assertUnlockedAndCanScroll(page, "after unzoomed native cancel with panel open");
    } finally {
      await ctx.close();
    }
  });

  await t.test("3. Escape with panel closed behaves as today (normal and zoomed), and Close/backdrop/swipe/Back/scroll-lock stay intact", async () => {
    // 3a. Desktop: Escape with panel closed (normal & zoomed), Close button, backdrop click, Browser Back
    {
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
      const page = await ctx.newPage();
      try {
        await page.goto(`${baseUrl}/photography`, { waitUntil: "networkidle" });
        await scrollToY(page, 500);

        // Panel closed, 1x -> single Escape closes viewer
        await openVisibleTile(page);
        await page.keyboard.press("Escape");
        await page.waitForTimeout(200);
        assert.equal((await getViewerState(page)).dialogOpen, false, "Panel closed at 1x: single Escape closes viewer");
        assert.equal(await getScrollY(page), 500);
        await assertUnlockedAndCanScroll(page, "desktop panel-closed Escape");

        // Panel closed, zoomed -> Escape #1 resets zoom, Escape #2 closes viewer
        await scrollToY(page, 500);
        await openVisibleTile(page);
        await page.click("[data-gallery-zoom-in]");
        await page.waitForTimeout(250);
        await page.keyboard.press("Escape");
        await page.waitForTimeout(150);
        const z1 = await getViewerState(page);
        assert.equal(z1.dialogOpen, true, "Panel closed while zoomed: Escape #1 keeps viewer open");
        assert.equal(z1.zoomOutDisabled, "true", "Panel closed while zoomed: Escape #1 resets zoom to 1x");
        await page.keyboard.press("Escape");
        await page.waitForTimeout(200);
        assert.equal((await getViewerState(page)).dialogOpen, false, "Panel closed while zoomed: Escape #2 closes viewer");
        await assertUnlockedAndCanScroll(page, "desktop panel-closed zoomed Escape");

        // Close button while panel open -> closes entire viewer cleanly
        await scrollToY(page, 500);
        await openVisibleTile(page);
        await page.click("[data-gallery-metadata-toggle]");
        await page.waitForSelector("[data-gallery-metadata].is-visible");
        await page.click("[data-gallery-close]");
        await page.waitForTimeout(300);
        assert.equal((await getViewerState(page)).dialogOpen, false, "Close button must close viewer even when details panel is open");
        assert.equal(await getScrollY(page), 500);
        await assertUnlockedAndCanScroll(page, "desktop Close button with panel open");

        // Backdrop click closes viewer when panel is closed
        await scrollToY(page, 500);
        await openVisibleTile(page);
        await page.mouse.click(40, 200);
        await page.waitForTimeout(350);
        assert.equal((await getViewerState(page)).dialogOpen, false, "Backdrop click closes viewer");
        assert.equal(await getScrollY(page), 500);
        await assertUnlockedAndCanScroll(page, "desktop backdrop click");

        // Browser Back while panel is open -> closes viewer & releases scroll lock
        await scrollToY(page, 500);
        await openVisibleTile(page);
        await page.click("[data-gallery-metadata-toggle]");
        await page.waitForSelector("[data-gallery-metadata].is-visible");
        await page.goBack();
        await page.waitForTimeout(250);
        assert.equal((await getViewerState(page)).dialogOpen, false, "Browser Back closes viewer");
        assert.equal(await getScrollY(page), 500);
        await assertUnlockedAndCanScroll(page, "desktop browser Back with panel open");
      } finally {
        await ctx.close();
      }
    }

    // 3b. Mobile touch: swipe next slide + vertical drag-to-close still work
    {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
      const page = await ctx.newPage();
      try {
        await page.goto(`${baseUrl}/photography`, { waitUntil: "networkidle" });
        await scrollToY(page, 500);
        await openVisibleTile(page);

        const counterBefore = await page.locator("[data-gallery-counter]").textContent();
        await touchDrag(page, 320, 400, 60, 400, 8);
        await page.waitForTimeout(300);
        const counterAfter = await page.locator("[data-gallery-counter]").textContent();
        assert.notEqual(counterAfter, counterBefore, "Horizontal swipe must still change slide");

        await touchDrag(page, 195, 350, 195, 650, 8);
        await page.waitForTimeout(400);
        assert.equal((await getViewerState(page)).dialogOpen, false, "Vertical drag-to-close must still close viewer");
        assert.equal(await getScrollY(page), 500);
        await assertUnlockedAndCanScroll(page, "mobile vertical drag-to-close");
      } finally {
        await ctx.close();
      }
    }
  });
});
