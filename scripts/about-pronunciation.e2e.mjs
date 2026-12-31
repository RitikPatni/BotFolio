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

async function resolveChromiumExecutable(chromium) {
  if (
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH &&
    existsSync(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH)
  ) {
    return process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;
  }
  const defaultPath = chromium.executablePath?.();
  if (defaultPath && existsSync(defaultPath)) {
    return undefined;
  }
  const cacheDirs = [
    join(homedir(), "Library", "Caches", "ms-playwright"),
    join(homedir(), ".cache", "ms-playwright"),
  ];
  for (const cacheDir of cacheDirs) {
    if (!existsSync(cacheDir)) continue;
    const dirs = (await readdir(cacheDir))
      .filter((name) => name.startsWith("chromium-"))
      .sort(
        (a, b) =>
          Number.parseInt(b.split("-").pop() ?? "0", 10) -
          Number.parseInt(a.split("-").pop() ?? "0", 10),
      );
    for (const dir of dirs) {
      for (const candidate of [
        join(cacheDir, dir, "chrome-mac-arm64", "Google Chrome for Testing.app", "Contents", "MacOS", "Google Chrome for Testing"),
        join(cacheDir, dir, "chrome-mac", "Chromium.app", "Contents", "MacOS", "Chromium"),
        join(cacheDir, dir, "chrome-linux64", "chrome"),
        join(cacheDir, dir, "chrome-linux", "chrome"),
      ]) {
        if (existsSync(candidate)) {
          return candidate;
        }
      }
    }
  }
  return undefined;
}

const DIST = resolve(process.cwd(), "dist");
const EXPECTED_HEADING =
  "I'm Ritik Patni, a frontend developer who cares about design, accessibility and speed. I also photograph wildlife.";
const WIDTHS = [320, 355, 390, 768, 1280];
const TEXT_SCALES = [100, 125, 150, 200];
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
  ".mp3": "audio/mpeg",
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

async function disableAnchorSupport(page) {
  await page.route("**/*.css", async (route) => {
    const response = await route.fetch();
    const css = await response.text();
    const patched = css.replace(
      /@supports\s*\(\s*anchor-name\s*:\s*--about-name-slot\s*\)/g,
      "@supports (--disabled-anchor-name: --about-name-slot)",
    );
    await route.fulfill({ response, body: patched });
  });
}

async function waitForFonts(page) {
  await page.evaluate(async () => {
    if (document.fonts?.ready) {
      await document.fonts.ready;
    }
  });
}

async function readAxHeadingAndRegion(context, page) {
  const cdp = await context.newCDPSession(page);
  try {
    const { nodes } = await cdp.send("Accessibility.getFullAXTree");
    const heading = nodes.find(
      (n) =>
        n.role?.value === "heading" &&
        n.properties?.some((p) => p.name === "level" && p.value?.value === 1),
    );
    const region = nodes.find(
      (n) =>
        n.role?.value === "region" &&
        typeof n.name?.value === "string" &&
        n.name.value.startsWith("I'm Ritik Patni,"),
    );
    return {
      headingName: heading?.name?.value ?? null,
      regionName: region?.name?.value ?? null,
    };
  } finally {
    await cdp.detach();
  }
}

async function measurePronunciationLayout(page) {
  return page.evaluate(() => {
    const root = document.querySelector("[data-name-audio]");
    const btn = document.querySelector("[data-name-audio-btn]");
    const label = document.querySelector("[data-name-audio-label]");
    const h1 = document.getElementById("about-heading");
    const aboutTop = document.querySelector(".about-top");
    const btnRect = btn.getBoundingClientRect();

    const textBoxes = [];
    const walker = document.createTreeWalker(aboutTop, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) {
      if (!node.nodeValue || !node.nodeValue.trim()) continue;
      const parent = node.parentElement;
      if (!parent) continue;
      if (parent.closest(".about-top__pronounce") || parent.closest(".visually-hidden")) continue;
      const style = getComputedStyle(parent);
      if (style.display === "none" || style.visibility === "hidden") continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      for (const rect of range.getClientRects()) {
        if (rect.width < 0.5 || rect.height < 0.5) continue;
        textBoxes.push({
          text: node.nodeValue.trim().slice(0, 40),
          inHeading: Boolean(h1.contains(node)),
          left: rect.left,
          right: rect.right,
          top: rect.top,
          bottom: rect.bottom,
        });
      }
    }

    const overlaps = textBoxes.filter(
      (box) =>
        btnRect.left < box.right - 0.5 &&
        btnRect.right > box.left + 0.5 &&
        btnRect.top < box.bottom - 0.5 &&
        btnRect.bottom > box.top + 0.5,
    );

    const restBox = {
      left: btnRect.left,
      top: btnRect.top,
      width: btnRect.width,
      height: btnRect.height,
    };

    // Verify rest -> error state produces 0px box shift
    root.dataset.state = "error";
    label.textContent = "Audio failed";
    const errRect = btn.getBoundingClientRect();
    const errorBox = {
      left: errRect.left,
      top: errRect.top,
      width: errRect.width,
      height: errRect.height,
    };
    root.dataset.state = "rest";
    label.textContent = "Hear my name";

    return {
      overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth,
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
      btnRect: restBox,
      errorBox,
      overlaps,
    };
  });
}

const { chromium } = await loadPlaywright();

test("/about pronunciation: Chromium AX tree whitespace and 200% text-zoom layout", async (t) => {
  const { server, baseUrl } = await startStaticServer();
  t.after(() => server.close());

  const executablePath = await resolveChromiumExecutable(chromium);
  const browser = await chromium.launch({
    headless: true,
    ...(executablePath ? { executablePath } : {}),
  });
  t.after(() => browser.close());

  await t.test("1. Chromium AX tree preserves space after 'Patni,' for heading and region across anchor, non-anchor, and no-JS modes", async () => {
    for (const mode of ["anchor", "noAnchor", "noJs"]) {
      const ctx = await browser.newContext({
        viewport: { width: WIDTHS[0], height: 900 },
        javaScriptEnabled: mode !== "noJs",
      });
      const page = await ctx.newPage();
      try {
        await page.route("https://analytics.ritikpatni.me/**", (route) => route.abort());
        if (mode === "noAnchor") {
          await disableAnchorSupport(page);
        }
        for (const width of WIDTHS) {
          const label = `ax ${mode} ${width}px`;
          await page.setViewportSize({ width, height: 900 });
          await page.goto(`${baseUrl}/about`, { waitUntil: "load" });
          await waitForFonts(page);

          const { headingName, regionName } = await readAxHeadingAndRegion(ctx, page);
          assert.equal(headingName, EXPECTED_HEADING, `${label}: heading AX name mismatch`);
          assert.equal(regionName, EXPECTED_HEADING, `${label}: region AX name mismatch`);
        }
      } finally {
        await ctx.close();
      }
    }
  });

  await t.test("2. 100%-200% text zoom has zero overlap, zero horizontal overflow, >=44px target, and 0px state shift (anchor + non-anchor, overlay + classic scrollbars)", async () => {
    for (const mode of ["anchor", "noAnchor"]) {
      for (const classicScrollbar of [false, true]) {
        const ctx = await browser.newContext({
          viewport: { width: WIDTHS[0], height: 900 },
        });
        const page = await ctx.newPage();
        try {
          await page.route("https://analytics.ritikpatni.me/**", (route) => route.abort());
          if (mode === "noAnchor") {
            await disableAnchorSupport(page);
          }
          for (const width of WIDTHS) {
            await page.setViewportSize({ width, height: 900 });
            for (const scale of TEXT_SCALES) {
              const label = `${mode} ${classicScrollbar ? "classic-sb" : "overlay-sb"} ${width}px ${scale}%`;
              await page.goto(`${baseUrl}/about`, { waitUntil: "load" });
              await waitForFonts(page);

              if (classicScrollbar) {
                await page.addStyleTag({
                  content: "html { overflow-y: scroll; } ::-webkit-scrollbar { width: 15px; }",
                });
              }

              await page.evaluate((pct) => {
                document.documentElement.style.fontSize = `${pct}%`;
              }, scale);

              const m = await measurePronunciationLayout(page);
              assert.equal(
                m.overlaps.length,
                0,
                `${label}: button overlapped text: ${JSON.stringify(m.overlaps)}`,
              );
              assert.equal(
                m.overflowX,
                false,
                `${label}: horizontal overflow (scrollWidth=${m.scrollWidth} > clientWidth=${m.clientWidth})`,
              );
              assert.ok(
                m.btnRect.width >= 43.5 && m.btnRect.height >= 43.5,
                `${label}: button target must be >= 44px, got ${m.btnRect.width.toFixed(1)}x${m.btnRect.height.toFixed(1)}`,
              );
              assert.ok(
                Math.abs(m.errorBox.left - m.btnRect.left) <= 0.5 &&
                  Math.abs(m.errorBox.top - m.btnRect.top) <= 0.5 &&
                  Math.abs(m.errorBox.width - m.btnRect.width) <= 0.5 &&
                  Math.abs(m.errorBox.height - m.btnRect.height) <= 0.5,
                `${label}: state shift between rest (${JSON.stringify(m.btnRect)}) and error (${JSON.stringify(m.errorBox)})`,
              );
            }
          }
        } finally {
          await ctx.close();
        }
      }
    }
  });
});
