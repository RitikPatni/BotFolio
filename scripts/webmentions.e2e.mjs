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
const EXPECTED_TARGET = `https://ritikpatni.me${POST_PATH}`;
const VIEWPORTS = [
  { width: 375, height: 812 },
  { width: 768, height: 1024 },
  { width: 1280, height: 800 },
];
const THEMES = ["light", "dark"];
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

function buildStubFeed() {
  const twoDaysAgo = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString();
  return {
    type: "feed",
    name: "Webmentions",
    children: [
      {
        type: "entry",
        "wm-property": "like-of",
        author: { name: "Like One", photo: "https://webmention.io/avatar/like1.png" },
      },
      {
        type: "entry",
        "wm-property": "like-of",
        author: { name: "Like Two" },
      },
      {
        type: "entry",
        "wm-property": "in-reply-to",
        url: "https://alice.example/notes/review-loops",
        published: twoDaysAgo,
        author: {
          name: "Alice Example",
          url: "https://alice.example",
          photo: "https://webmention.io/avatar/alice.png",
        },
        content: {
          html: "<p>Really enjoyed this <strong>quality gate</strong> breakdown &amp; the concrete loop notes.</p>",
        },
      },
      {
        type: "entry",
        "wm-property": "repost-of",
        author: { name: "Reposter One" },
      },
      {
        type: "entry",
        "wm-property": "mention-of",
        author: { name: "Ignored Mention" },
      },
      {
        type: "entry",
        "wm-property": "bookmark-of",
        author: { name: "Ignored Bookmark" },
      },
      {
        type: "entry",
        "wm-property": "rsvp",
        author: { name: "Ignored Rsvp" },
      },
    ],
  };
}

async function setThemeBeforeLoad(page, theme) {
  await page.addInitScript((value) => {
    window.localStorage.setItem("rp-theme", value);
  }, theme);
}

async function assertHeadLinks(page, label) {
  const links = await page.evaluate(() => ({
    webmention: document.querySelector('head link[rel="webmention"]')?.getAttribute("href") ?? null,
    pingback: document.querySelector('head link[rel="pingback"]')?.getAttribute("href") ?? null,
  }));
  assert.equal(
    links.webmention,
    "https://webmention.io/ritikpatni.me/webmention",
    `${label}: missing rel="webmention" head link`,
  );
  assert.equal(
    links.pingback,
    "https://webmention.io/ritikpatni.me/xmlrpc",
    `${label}: missing rel="pingback" head link`,
  );
}

async function resolveChromiumExecutable(chromium) {
  if (process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH && existsSync(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH)) {
    return process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;
  }
  const defaultPath = chromium.executablePath?.();
  if (defaultPath && existsSync(defaultPath)) {
    return undefined;
  }
  const cacheDir = join(homedir(), ".cache", "ms-playwright");
  if (existsSync(cacheDir)) {
    const dirs = (await readdir(cacheDir))
      .filter((name) => name.startsWith("chromium-"))
      .sort((a, b) => Number.parseInt(b.split("-").pop() ?? "0", 10) - Number.parseInt(a.split("-").pop() ?? "0", 10));
    for (const dir of dirs) {
      for (const candidate of [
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

const { chromium } = await loadPlaywright();

test("Webmentions E2E across 375/768/1280 and light/dark themes", async (t) => {
  const { server, baseUrl } = await startStaticServer();
  t.after(() => server.close());

  const executablePath = await resolveChromiumExecutable(chromium);
  const browser = await chromium.launch({
    headless: true,
    ...(executablePath ? { executablePath } : {}),
  });
  t.after(() => browser.close());

  await t.test("blocked webmention.io shows no errors and no empty block across viewports and themes", async () => {
    for (const viewport of VIEWPORTS) {
      for (const theme of THEMES) {
        const label = `blocked ${viewport.width}x${viewport.height} ${theme}`;
        const ctx = await browser.newContext({ viewport, colorScheme: theme });
        const page = await ctx.newPage();
        const errors = [];
        page.on("pageerror", (err) => errors.push(err.message));
        page.on("console", (msg) => {
          if (msg.type() === "error") {
            const text = msg.text();
            if (!text.includes("ERR_FAILED") && !text.includes("net::ERR_")) {
              errors.push(text);
            }
          }
        });

        try {
          await setThemeBeforeLoad(page, theme);
          await page.route("https://analytics.ritikpatni.me/**", (route) => route.abort());
          await page.route("**/api/likes**", (route) => route.abort());
          await page.route("**/api/pageviews**", (route) => route.abort());
          await page.route("https://webmention.io/**", (route) => route.abort());

          await page.goto(`${baseUrl}${POST_PATH}`, { waitUntil: "networkidle" });
          await assertHeadLinks(page, label);

          const state = await page.evaluate(() => {
            const section = document.querySelector("[data-webmentions]");
            return {
              theme: document.documentElement.getAttribute("data-theme"),
              exists: Boolean(section),
              hidden: section?.hidden ?? null,
              display: section ? getComputedStyle(section).display : null,
            };
          });
          assert.equal(state.theme, theme, `${label}: expected theme ${theme}`);
          assert.equal(state.exists, true, `${label}: webmentions mount should exist`);
          assert.equal(state.hidden, true, `${label}: webmentions must stay hidden when blocked`);
          assert.equal(state.display, "none", `${label}: webmentions must have display: none`);
          assert.deepEqual(errors, [], `${label}: unexpected runtime errors`);
        } finally {
          await ctx.close();
        }
      }
    }
  });

  await t.test("stubbed JSON (2 likes, 1 reply, 1 repost) renders counts and reply across viewports and themes", async () => {
    const stubFeed = buildStubFeed();
    for (const viewport of VIEWPORTS) {
      for (const theme of THEMES) {
        const label = `stubbed ${viewport.width}x${viewport.height} ${theme}`;
        const ctx = await browser.newContext({ viewport, colorScheme: theme });
        const page = await ctx.newPage();
        const errors = [];
        let requestedUrl = null;
        page.on("pageerror", (err) => errors.push(err.message));

        try {
          await setThemeBeforeLoad(page, theme);
          await page.route("https://analytics.ritikpatni.me/**", (route) => route.abort());
          await page.route("**/api/likes**", (route) => route.abort());
          await page.route("**/api/pageviews**", (route) => route.abort());
          await page.route("https://webmention.io/api/mentions.jf2**", (route) => {
            requestedUrl = route.request().url();
            return route.fulfill({
              status: 200,
              contentType: "application/json",
              body: JSON.stringify(stubFeed),
            });
          });

          await page.goto(`${baseUrl}${POST_PATH}`, { waitUntil: "networkidle" });
          await page.waitForSelector("[data-webmentions]:not([hidden])");
          await assertHeadLinks(page, label);

          assert.ok(requestedUrl, `${label}: expected webmention.io API request`);
          const parsedReq = new URL(requestedUrl);
          assert.equal(parsedReq.searchParams.get("target"), EXPECTED_TARGET);
          assert.equal(parsedReq.searchParams.get("per-page"), "50");
          assert.equal(parsedReq.searchParams.get("sort-by"), "published");
          assert.equal(parsedReq.searchParams.get("sort-dir"), "down");

          const details = await page.evaluate(() => {
            const section = document.querySelector("[data-webmentions]");
            const heading = section.querySelector("h2");
            const countsUl = section.querySelector("ul[data-webmentions-counts]");
            const counts = Array.from(countsUl.querySelectorAll("li")).map((li) =>
              li.textContent.replace(/\s+/g, " ").trim(),
            );
            const reply = section.querySelector(".webmentions__reply");
            const authorLink = reply?.querySelector("a.webmentions__author");
            const timeEl = reply?.querySelector("time.webmentions__time");
            const excerptEl = reply?.querySelector(".webmentions__excerpt");
            const imgs = section.querySelectorAll("img").length;

            return {
              theme: document.documentElement.getAttribute("data-theme"),
              labelledBy: section.getAttribute("aria-labelledby"),
              headingId: heading?.id ?? null,
              headingText: heading?.textContent?.trim() ?? null,
              countsAriaLabel: countsUl?.getAttribute("aria-label") ?? null,
              counts,
              authorHref: authorLink?.getAttribute("href") ?? null,
              authorText: authorLink?.textContent?.trim() ?? null,
              authorHeight: authorLink?.getBoundingClientRect().height ?? 0,
              timeDatetime: timeEl?.getAttribute("datetime") ?? null,
              timeText: timeEl?.textContent?.trim() ?? null,
              excerptText: excerptEl?.textContent?.trim() ?? null,
              excerptFontPx: excerptEl ? parseFloat(getComputedStyle(excerptEl).fontSize) : 0,
              countFontPx: countsUl.querySelector("li")
                ? parseFloat(getComputedStyle(countsUl.querySelector("li")).fontSize)
                : 0,
              imgs,
              overflowX: document.documentElement.scrollWidth > window.innerWidth,
            };
          });

          assert.equal(details.theme, theme, `${label}: expected theme ${theme}`);
          assert.equal(details.labelledBy, "webmentions-heading");
          assert.equal(details.headingId, "webmentions-heading");
          assert.equal(details.headingText, "Webmentions");
          assert.ok(details.countsAriaLabel, `${label}: counts <ul> must have aria-label`);
          assert.deepEqual(details.counts, ["2 Likes", "1 Reply", "1 Repost"], `${label}: counts mismatch`);
          assert.equal(details.authorHref, "https://alice.example/notes/review-loops");
          assert.equal(details.authorText, "Alice Example");
          assert.ok(details.authorHeight >= 44, `${label}: author tap target must be >= 44px, got ${details.authorHeight}`);
          assert.ok(details.timeDatetime, `${label}: reply time datetime required`);
          assert.match(details.timeText, /2 days ago/, `${label}: unexpected relative time ${details.timeText}`);
          assert.equal(
            details.excerptText,
            "Really enjoyed this quality gate breakdown & the concrete loop notes.",
          );
          assert.ok(details.excerptFontPx >= 14, `${label}: excerpt font must be >= 14px`);
          assert.ok(details.countFontPx >= 14, `${label}: count font must be >= 14px`);
          assert.equal(details.imgs, 0, `${label}: must not render avatar images`);
          assert.equal(details.overflowX, false, `${label}: unexpected horizontal overflow`);
          assert.deepEqual(errors, [], `${label}: unexpected runtime errors`);
        } finally {
          await ctx.close();
        }
      }
    }
  });

  await t.test("ClientRouter navigation, newest-first reply sorting, plain/HTML excerpts, short author tap target, no-JS, and list page", async () => {
    const longText = "a".repeat(320);
    const now = Date.now();
    const olderPublished = new Date(now - 9 * 24 * 60 * 60 * 1000).toISOString();
    const recentReceived = new Date(now - 10 * 60 * 1000).toISOString();
    const newerPublished = new Date(now - 1 * 24 * 60 * 60 * 1000).toISOString();

    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await ctx.newPage();
    let apiRequests = 0;
    let apiAborted = 0;
    page.on("requestfailed", (req) => {
      if (req.url().startsWith("https://webmention.io/")) {
        apiAborted += 1;
      }
    });

    try {
      await page.route("https://analytics.ritikpatni.me/**", (route) => route.abort());
      await page.route("**/api/likes**", (route) => route.abort());
      await page.route("**/api/pageviews**", (route) => route.abort());
      await page.route("https://webmention.io/api/mentions.jf2**", async (route) => {
        apiRequests += 1;
        await new Promise((r) => setTimeout(r, 60));
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            type: "feed",
            children: [
              {
                type: "entry",
                "wm-property": "in-reply-to",
                url: "https://older.example/post",
                published: olderPublished,
                "wm-received": recentReceived,
                author: { name: "Older Author" },
                content: {
                  html: "<style>.x{color:red}</style><script>window.__xss=1</script><p>First para.</p><p>Second para.</p>",
                },
              },
              {
                type: "entry",
                "wm-property": "in-reply-to",
                url: "https://undated.example/post",
                author: { name: "Undated Author" },
                content: { text: longText },
              },
              {
                type: "entry",
                "wm-property": "in-reply-to",
                url: "https://jo.example/post",
                published: newerPublished,
                author: { name: "Jo" },
                content: { text: "Great use of <ClientRouter /> and <link> tags." },
              },
            ],
          }),
        });
      });

      // Start on /blog (does not mount Webmentions), then click into post via ClientRouter
      await page.goto(`${baseUrl}/blog`, { waitUntil: "networkidle" });
      await assertHeadLinks(page, "/blog list");
      const listHasMount = await page.evaluate(() => Boolean(document.querySelector("[data-webmentions]")));
      assert.equal(listHasMount, false, "/blog list page must not mount webmentions");

      await page.locator(`a[href="${POST_PATH}"]`).first().click();
      await page.waitForURL(`**${POST_PATH}`);
      await page.waitForSelector("[data-webmentions]:not([hidden])");

      assert.equal(apiAborted, 0, "ClientRouter navigation must not abort in-flight webmentions fetch");
      assert.equal(apiRequests, 1, "ClientRouter navigation should issue a single webmentions fetch");

      const multi = await page.evaluate(() => {
        const counts = Array.from(document.querySelectorAll("[data-webmentions-counts] li")).map((li) =>
          li.textContent.replace(/\s+/g, " ").trim(),
        );
        const replies = Array.from(document.querySelectorAll(".webmentions__reply")).map((li) => {
          const author = li.querySelector(".webmentions__author");
          const rect = author.getBoundingClientRect();
          return {
            author: author.textContent.trim(),
            width: rect.width,
            height: rect.height,
            excerpt: li.querySelector(".webmentions__excerpt")?.textContent?.trim() ?? "",
          };
        });
        return { counts, replies, xss: Boolean(window.__xss) };
      });

      assert.deepEqual(multi.counts, ["3 Replies"]);
      assert.equal(multi.xss, false, "script tags inside HTML content must never execute");
      assert.deepEqual(
        multi.replies.map((r) => r.author),
        ["Jo", "Older Author", "Undated Author"],
        "replies must be sorted newest-first with undated entries last",
      );
      assert.equal(multi.replies[0].excerpt, "Great use of <ClientRouter /> and <link> tags.");
      assert.ok(
        multi.replies[0].width >= 44 && multi.replies[0].height >= 44,
        `short author link must meet 44x44 tap target, got ${multi.replies[0].width}x${multi.replies[0].height}`,
      );
      assert.equal(multi.replies[1].excerpt, "First para. Second para.");
      assert.equal(multi.replies[2].excerpt.length, 280);
    } finally {
      await ctx.close();
    }

    // No-JS context: <head> links exist, webmentions hidden
    const noJsCtx = await browser.newContext({
      viewport: { width: 375, height: 812 },
      javaScriptEnabled: false,
    });
    const noJsPage = await noJsCtx.newPage();
    try {
      await noJsPage.goto(`${baseUrl}${POST_PATH}`, { waitUntil: "domcontentloaded" });
      await assertHeadLinks(noJsPage, "no-JS post");
      const hidden = await noJsPage.evaluate(() => document.querySelector("[data-webmentions]")?.hidden ?? null);
      assert.equal(hidden, true, "no-JS post must keep webmentions hidden");
    } finally {
      await noJsCtx.close();
    }
  });
});
