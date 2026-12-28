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

async function openSearchDialog(page) {
  await page.click("[data-search-open]");
  await page.waitForSelector(".search-dialog[open]");
}

async function installStatusObserver(page) {
  await page.evaluate(() => {
    const status = document.querySelector(".search-dialog[open] .search-dialog__status");
    const log = [];
    window.__statusLog = log;
    const observer = new MutationObserver(() => {
      const text = status.textContent ?? "";
      const visible = !status.classList.contains("visually-hidden") && text.length > 0;
      log.push({ text, visible, t: performance.now() });
    });
    observer.observe(status, {
      childList: true,
      characterData: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["class"],
    });
    window.__statusObserver = observer;
  });
}

async function waitForSearching(page) {
  await page.waitForFunction(
    () => {
      const el = document.querySelector(".search-dialog[open] .search-dialog__status");
      return el?.textContent === "Searching\u2026" && !el.classList.contains("visually-hidden");
    },
    undefined,
    { timeout: 3000 },
  );
}

async function getStatusState(page) {
  return page.evaluate(() => {
    const dialog = document.querySelector(".search-dialog[open]") ?? document.querySelector(".search-dialog");
    const input = dialog?.querySelector(".search-field__input");
    const field = dialog?.querySelector(".search-field");
    const status = dialog?.querySelector(".search-dialog__status");
    const list = dialog?.querySelector(".search-dialog__list");
    const all = dialog?.querySelector(".search-dialog__all");
    const foot = dialog?.querySelector(".search-dialog__foot");
    const rect = (el) => {
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { top: r.top, bottom: r.bottom, height: r.height, width: r.width };
    };
    return {
      dialogOpen: Boolean(dialog?.hasAttribute("open")),
      dialogOverflowX: dialog ? dialog.scrollWidth > dialog.clientWidth + 0.5 : false,
      inputValue: input?.value ?? "",
      text: status?.textContent ?? "",
      visuallyHidden: Boolean(status?.classList.contains("visually-hidden")),
      role: status?.getAttribute("role") ?? null,
      listHidden: Boolean(list?.hidden),
      optionCount: list ? list.querySelectorAll(".search-option").length : 0,
      optionHrefs: list ? [...list.querySelectorAll(".search-option")].map((el) => el.getAttribute("href")) : [],
      allHidden: Boolean(all?.hidden),
      allHref: all?.getAttribute("href") ?? "",
      dialogRect: rect(dialog),
      fieldRect: rect(field),
      statusRect: rect(status),
      listRect: rect(list),
      footRect: rect(foot),
      searchingAnnouncements: (window.__statusLog ?? []).filter((e) => e.text === "Searching\u2026" && e.visible).length,
      allLog: window.__statusLog ?? [],
    };
  });
}

const { chromium } = await loadPlaywright();

test("B7: Search dialog delayed Searching… indicator E2E in Chromium", async (t) => {
  const { server, baseUrl } = await startStaticServer();
  const browser = await chromium.launch({ headless: true });

  t.after(async () => {
    await browser.close();
    server.close();
  });

  await t.test("1. Fast results (<300ms) never flash Searching…", async () => {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await ctx.newPage();
    try {
      await page.goto(`${baseUrl}/`, { waitUntil: "networkidle" });
      await openSearchDialog(page);
      await installStatusObserver(page);

      await page.fill(".search-dialog[open] .search-field__input", "css");
      await page.waitForSelector(".search-dialog__list:not([hidden]) .search-option");
      await page.waitForTimeout(400);

      const st = await getStatusState(page);
      assert.equal(st.searchingAnnouncements, 0, "Fast results must never flash Searching…");
      assert.ok(st.optionCount > 0, "Fast query should show results");
      assert.equal(st.visuallyHidden, true, "Result count status stays visually hidden");
    } finally {
      await ctx.close();
    }
  });

  await t.test("2. Slow results (>300ms): shows Searching… once, no extra layout jump, clears on results, no results, and error", async () => {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await ctx.newPage();
    try {
      let mode = "gate";
      let pendingResolvers = [];
      const releasePending = (nextMode = "pass") => {
        mode = nextMode;
        const list = pendingResolvers;
        pendingResolvers = [];
        for (const resolve of list) resolve();
      };

      await page.route("**/pagefind/**", async (route) => {
        const url = route.request().url();
        if (url.includes("/pagefind/fragment/") || url.includes("/pagefind/index/")) {
          if (mode === "gate") {
            await new Promise((resolve) => pendingResolvers.push(resolve));
          } else if (mode === "error") {
            await new Promise((resolve) => pendingResolvers.push(resolve));
            await route.fulfill({ status: 500, body: "boom" });
            return;
          }
        }
        await route.continue();
      });

      await page.goto(`${baseUrl}/`, { waitUntil: "networkidle" });
      await openSearchDialog(page);
      await installStatusObserver(page);

      const beforeSlow = await getStatusState(page);
      await page.fill(".search-dialog[open] .search-field__input", "css");

      // At 220ms (150ms debounce + ~70ms search), must NOT show yet
      await page.waitForTimeout(220);
      const midWait = await getStatusState(page);
      assert.equal(midWait.text, "", "Searching… must not show before ~300ms");

      // Wait for Searching… to appear after ~300ms
      await waitForSearching(page);

      const duringSlow = await getStatusState(page);
      assert.equal(duringSlow.role, "status", "Searching… must be announced via role=status");
      assert.equal(duringSlow.text, "Searching\u2026");
      assert.equal(duringSlow.visuallyHidden, false);
      assert.equal(duringSlow.searchingAnnouncements, 1, "Searching… must be announced once");

      // Layout check: dialog grew by only the status line itself (field unchanged)
      assert.ok(
        Math.abs(duringSlow.fieldRect.top - beforeSlow.fieldRect.top) <= 1 &&
          Math.abs(duringSlow.fieldRect.height - beforeSlow.fieldRect.height) <= 1,
        "Search field must not jump when Searching… appears",
      );
      const dialogGrowth = duringSlow.dialogRect.height - beforeSlow.dialogRect.height;
      assert.ok(
        Math.abs(dialogGrowth - duringSlow.statusRect.height) <= 2,
        `Dialog height change (${dialogGrowth.toFixed(1)}px) must match status line height (${duringSlow.statusRect.height.toFixed(1)}px)`,
      );

      // Release gated fetches -> results arrive, Searching… clears
      releasePending("pass");
      await page.waitForSelector(".search-dialog__list:not([hidden]) .search-option", { timeout: 5000 });
      const afterResults = await getStatusState(page);
      assert.notEqual(afterResults.text, "Searching\u2026");
      assert.equal(afterResults.visuallyHidden, true);
      assert.ok(afterResults.optionCount > 0);

      // Next: slow search over existing results -> list stays intact (no collapse), only status line added, then clears on no-results
      mode = "gate";
      const beforeNoResults = await getStatusState(page);
      await page.fill(".search-dialog[open] .search-field__input", "zzzznotfoundtoken");
      await waitForSearching(page);
      const loadingOverList = await getStatusState(page);
      assert.equal(loadingOverList.optionCount, beforeNoResults.optionCount, "Existing results must stay intact while loading next query");
      assert.equal(loadingOverList.searchingAnnouncements, 2, "Second distinct slow search announces once (total 2)");

      releasePending("pass");
      await page.waitForFunction(
        () => document.querySelector(".search-dialog__status")?.textContent?.startsWith("No results for"),
        undefined,
        { timeout: 5000 },
      );
      const afterZero = await getStatusState(page);
      assert.match(afterZero.text, /^No results for/);
      assert.equal(afterZero.visuallyHidden, false);

      // Next: slow error clears Searching… and shows error message
      mode = "error";
      await page.fill(".search-dialog[open] .search-field__input", "astro");
      await waitForSearching(page);
      releasePending("error");
      await page.waitForFunction(
        () => document.querySelector(".search-dialog__status")?.textContent?.includes("Search could not load"),
        undefined,
        { timeout: 5000 },
      );
      const afterErr = await getStatusState(page);
      assert.match(afterErr.text, /Search could not load/);
    } finally {
      await ctx.close();
    }
  });

  await t.test("3. Cleared on emptied query, dialog close, Astro navigation; stale responses never clear or re-show Searching…", async () => {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await ctx.newPage();
    try {
      let gates = [];
      let shouldGate = true;
      await page.route("**/pagefind/**", async (route) => {
        const url = route.request().url();
        if (shouldGate && (url.includes("/pagefind/fragment/") || url.includes("/pagefind/index/"))) {
          await new Promise((resolve) => gates.push(resolve));
        }
        await route.continue();
      });
      const releaseGates = () => {
        const copy = gates;
        gates = [];
        for (const fn of copy) fn();
      };

      await page.goto(`${baseUrl}/`, { waitUntil: "networkidle" });
      await openSearchDialog(page);
      await installStatusObserver(page);

      // 3a. Stale response while newer query is still loading must NOT clear or re-announce Searching…
      await page.fill(".search-dialog[open] .search-field__input", "css");
      await waitForSearching(page);
      const gatesForFirst = gates.splice(0);

      // Type a second query while first is still pending
      await page.fill(".search-dialog[open] .search-field__input", "blog");
      await page.waitForTimeout(220);
      // Release stale first query's network responses while second query is pending
      for (const fn of gatesForFirst) fn();
      await page.waitForTimeout(150);

      const duringSecond = await getStatusState(page);
      assert.equal(duringSecond.text, "Searching\u2026", "Stale first response must NOT clear Searching… while second query is in flight");
      assert.equal(duringSecond.visuallyHidden, false);
      assert.equal(duringSecond.searchingAnnouncements, 1, "Continuous typing across slow searches must announce Searching… only once");

      // 3b. Emptied query (keyboard) clears Searching… immediately; stale response must not re-show it
      await page.fill(".search-dialog[open] .search-field__input", "");
      const afterEmpty = await getStatusState(page);
      assert.equal(afterEmpty.text, "", "Emptying query must clear Searching… immediately");
      assert.equal(afterEmpty.visuallyHidden, true);
      releaseGates();
      await page.waitForTimeout(400);
      const afterStaleOnEmpty = await getStatusState(page);
      assert.equal(afterStaleOnEmpty.text, "", "Stale response after emptying query must not re-show Searching…");
      assert.equal(afterStaleOnEmpty.visuallyHidden, true);

      // 3c. Clear button clears Searching…
      await page.fill(".search-dialog[open] .search-field__input", "grid");
      await waitForSearching(page);
      await page.click(".search-dialog[open] .search-field__clear");
      const afterClearBtn = await getStatusState(page);
      assert.equal(afterClearBtn.text, "", "Clear button must clear Searching…");
      assert.equal(afterClearBtn.visuallyHidden, true);
      releaseGates();
      await page.waitForTimeout(150);

      // 3d. Dialog close (Escape) clears Searching…; reopening does not show stale Searching… and loads retained query
      await page.fill(".search-dialog[open] .search-field__input", "writing");
      await waitForSearching(page);
      await page.keyboard.press("Escape");
      await page.waitForFunction(() => !document.querySelector(".search-dialog")?.hasAttribute("open"));
      const afterEsc = await getStatusState(page);
      assert.equal(afterEsc.text, "", "Closing dialog must clear Searching…");
      assert.equal(afterEsc.visuallyHidden, true);
      releaseGates();
      await page.waitForTimeout(400);

      await openSearchDialog(page);
      const afterReopen = await getStatusState(page);
      assert.notEqual(afterReopen.text, "Searching\u2026", "Reopening dialog must not display stale Searching…");
      assert.equal(afterReopen.visuallyHidden, true);
      releaseGates();
      await page.waitForFunction(
        () => {
          const dialog = document.querySelector(".search-dialog[open]");
          const all = dialog?.querySelector(".search-dialog__all");
          const options = dialog?.querySelectorAll(".search-dialog__list:not([hidden]) .search-option");
          return Boolean(
            options && options.length > 0 && all && !all.hidden && all.getAttribute("href") === "/search?q=writing",
          );
        },
        undefined,
        { timeout: 5000 },
      );

      // 3e. Real Astro navigation via form submit while Searching… is shown lands cleanly on /search
      await page.fill(".search-dialog[open] .search-field__input", "design");
      await waitForSearching(page);
      shouldGate = false;
      releaseGates();
      await page.keyboard.press("Enter");
      await page.waitForURL(/\/search\?q=design/, { timeout: 5000 });
      await page.waitForTimeout(400);
      assert.equal(await page.locator(".search-dialog[open]").count(), 0, "Search dialog must stay closed after Astro navigation");

      // 3f. Astro astro:before-swap event clears Searching… synchronously
      shouldGate = true;
      await openSearchDialog(page);
      await page.fill(".search-dialog[open] .search-field__input", "photography");
      await waitForSearching(page);
      const beforeSwapCleared = await page.evaluate(() => {
        const dialog = document.querySelector(".search-dialog[open]");
        const status = dialog?.querySelector(".search-dialog__status");
        document.dispatchEvent(new Event("astro:before-swap"));
        return {
          text: status?.textContent ?? "",
          visuallyHidden: Boolean(status?.classList.contains("visually-hidden")),
          dialogOpen: Boolean(dialog?.hasAttribute("open")),
        };
      });
      assert.equal(beforeSwapCleared.text, "", "Astro navigation (astro:before-swap) must clear Searching… synchronously");
      assert.equal(beforeSwapCleared.visuallyHidden, true);
      assert.equal(beforeSwapCleared.dialogOpen, false);
      releaseGates();
    } finally {
      await ctx.close();
    }
  });

  await t.test("4. 320px viewport at 200% text: Searching… fits with zero horizontal overflow", async () => {
    const ctx = await browser.newContext({ viewport: { width: 320, height: 568 }, hasTouch: true, isMobile: true });
    const page = await ctx.newPage();
    try {
      let gates = [];
      await page.route("**/pagefind/**", async (route) => {
        const url = route.request().url();
        if (url.includes("/pagefind/fragment/") || url.includes("/pagefind/index/")) {
          await new Promise((resolve) => gates.push(resolve));
        }
        await route.continue();
      });
      await page.goto(`${baseUrl}/`, { waitUntil: "networkidle" });
      await page.evaluate(() => {
        document.documentElement.style.fontSize = "200%";
      });
      await openSearchDialog(page);
      await page.fill(".search-dialog[open] .search-field__input", "css");
      await waitForSearching(page);

      const st = await getStatusState(page);
      assert.equal(st.text, "Searching\u2026");
      assert.equal(st.visuallyHidden, false);
      assert.equal(st.dialogOverflowX, false, "320px 200% text: dialog must not overflow horizontally");
      for (const fn of gates) fn();
    } finally {
      await ctx.close();
    }
  });

  await t.test("5. Closing mid-search and reopening clears old results and loads results for the retained query (without and with earlier results)", async () => {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await ctx.newPage();
    try {
      let gates = [];
      let shouldGate = true;
      await page.route("**/pagefind/**", async (route) => {
        const url = route.request().url();
        if (shouldGate && (url.includes("/pagefind/fragment/") || url.includes("/pagefind/index/"))) {
          await new Promise((resolve) => gates.push(resolve));
        }
        await route.continue();
      });
      const releaseGates = () => {
        const copy = gates;
        gates = [];
        for (const fn of copy) fn();
      };
      const waitForQueryResults = (expectedHref) =>
        page.waitForFunction(
          (href) => {
            const dialog = document.querySelector(".search-dialog[open]");
            const all = dialog?.querySelector(".search-dialog__all");
            const options = dialog?.querySelectorAll(".search-dialog__list:not([hidden]) .search-option");
            return Boolean(options && options.length > 0 && all && !all.hidden && all.getAttribute("href") === href);
          },
          expectedHref,
          { timeout: 5000 },
        );

      await page.goto(`${baseUrl}/`, { waitUntil: "networkidle" });

      // 5a. Without earlier results: close mid-search, reopen -> results for retained query load
      await openSearchDialog(page);
      await page.fill(".search-dialog[open] .search-field__input", "writing");
      await waitForSearching(page);
      await page.keyboard.press("Escape");
      await page.waitForFunction(() => !document.querySelector(".search-dialog")?.hasAttribute("open"));
      shouldGate = false;
      releaseGates();
      await page.waitForTimeout(150);

      await openSearchDialog(page);
      await waitForQueryResults("/search?q=writing");
      const reopenedNoPrior = await getStatusState(page);
      assert.equal(reopenedNoPrior.inputValue, "writing");
      assert.equal(reopenedNoPrior.listHidden, false);
      assert.ok(reopenedNoPrior.optionCount > 0, "Reopened dialog without earlier results must load retained query");
      assert.equal(reopenedNoPrior.allHidden, false);
      assert.equal(reopenedNoPrior.allHref, "/search?q=writing");

      // 5b. With earlier results: close mid-search (after Searching…), reopen -> old results replaced with retained query results
      await page.fill(".search-dialog[open] .search-field__input", "css");
      await waitForQueryResults("/search?q=css");
      const priorCss = await getStatusState(page);
      assert.ok(priorCss.optionCount > 0);

      shouldGate = true;
      await page.fill(".search-dialog[open] .search-field__input", "photography");
      await waitForSearching(page);
      await page.keyboard.press("Escape");
      await page.waitForFunction(() => !document.querySelector(".search-dialog")?.hasAttribute("open"));
      shouldGate = false;
      releaseGates();
      await page.waitForTimeout(150);

      await openSearchDialog(page);
      await waitForQueryResults("/search?q=photography");
      const reopenedWithPrior = await getStatusState(page);
      assert.equal(reopenedWithPrior.inputValue, "photography");
      assert.equal(reopenedWithPrior.listHidden, false);
      assert.ok(reopenedWithPrior.optionCount > 0, "Reopened dialog with earlier results must load retained query");
      assert.equal(reopenedWithPrior.allHidden, false);
      assert.equal(reopenedWithPrior.allHref, "/search?q=photography");
      assert.notDeepEqual(
        reopenedWithPrior.optionHrefs,
        priorCss.optionHrefs,
        "Reopened dialog must not keep old query results",
      );

      // 5c. With earlier results: close during debounce (before fetch), reopen -> old results cleared immediately before new results load
      await page.fill(".search-dialog[open] .search-field__input", "css");
      await waitForQueryResults("/search?q=css");

      shouldGate = true;
      await page.fill(".search-dialog[open] .search-field__input", "books");
      await page.keyboard.press("Escape");
      await page.waitForFunction(() => !document.querySelector(".search-dialog")?.hasAttribute("open"));

      await openSearchDialog(page);
      const clearedOnReopen = await getStatusState(page);
      assert.equal(clearedOnReopen.inputValue, "books");
      assert.equal(clearedOnReopen.optionCount, 0, "Old results for previous query must be cleared immediately on reopen");
      assert.equal(clearedOnReopen.listHidden, true, "Result list must be hidden immediately on reopen");
      assert.equal(clearedOnReopen.allHidden, true, "Footer 'See all' link for old query must be hidden on reopen");

      await waitForSearching(page);
      shouldGate = false;
      releaseGates();
      await waitForQueryResults("/search?q=books");
      const afterBooks = await getStatusState(page);
      assert.equal(afterBooks.inputValue, "books");
      assert.ok(afterBooks.optionCount > 0);
      assert.equal(afterBooks.allHref, "/search?q=books");
    } finally {
      await ctx.close();
    }
  });
});
