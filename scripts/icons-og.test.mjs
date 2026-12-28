import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import process from "node:process";
import test from "node:test";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

const rootDir = process.cwd();
const distDir = join(rootDir, "dist");
const publicDir = join(rootDir, "public");
const ogFontsDir = join(rootDir, "src/assets/og-fonts");
const ogSrcDir = join(rootDir, "src/pages/og");

async function walk(directory, suffix) {
  if (!existsSync(directory)) return [];
  const entries = await readdir(directory, { withFileTypes: true });
  const results = [];
  for (const entry of entries) {
    const fullPath = join(directory, entry.name);
    if (entry.isDirectory()) {
      results.push(...(await walk(fullPath, suffix)));
    } else if (entry.name.endsWith(suffix)) {
      results.push(fullPath);
    }
  }
  return results;
}

function readPngDimensions(buf, label) {
  assert.ok(buf.length >= 24, `${label} is too short to be a PNG`);
  assert.deepEqual(
    [buf[0], buf[1], buf[2], buf[3], buf[4], buf[5], buf[6], buf[7]],
    [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
    `${label} has invalid PNG signature`,
  );
  assert.equal(buf.subarray(12, 16).toString("ascii"), "IHDR", `${label} missing IHDR chunk`);
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

function parseIcoFrames(buf) {
  assert.ok(buf.length >= 6, "favicon.ico too short");
  assert.equal(buf.readUInt16LE(0), 0, "ICO reserved header must be 0");
  assert.equal(buf.readUInt16LE(2), 1, "ICO type must be 1");
  const count = buf.readUInt16LE(4);
  const frames = [];
  for (let i = 0; i < count; i += 1) {
    const off = 6 + i * 16;
    const width = buf[off] === 0 ? 256 : buf[off];
    const height = buf[off + 1] === 0 ? 256 : buf[off + 1];
    const bytesInRes = buf.readUInt32LE(off + 8);
    const imageOffset = buf.readUInt32LE(off + 12);
    assert.ok(
      imageOffset + bytesInRes <= buf.length,
      `ICO frame ${i} out of bounds (${imageOffset} + ${bytesInRes} > ${buf.length})`,
    );
    const payload = buf.subarray(imageOffset, imageOffset + bytesInRes);
    const dims = readPngDimensions(payload, `favicon.ico frame ${i}`);
    assert.equal(dims.width, width);
    assert.equal(dims.height, height);
    frames.push({ width, height });
  }
  return frames;
}

test("site.webmanifest uses dark green #11150F and all manifest icons exist at declared sizes", async () => {
  const manifestPath = join(distDir, "site.webmanifest");
  assert.ok(existsSync(manifestPath), "Missing built dist/site.webmanifest");

  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  assert.equal(manifest.name, "Ritik Patni");
  assert.equal(manifest.short_name, "Ritik Patni");
  assert.equal(manifest.start_url, "/");
  assert.equal(manifest.display, "standalone");
  assert.equal(manifest.theme_color, "#11150F");
  assert.equal(manifest.background_color, "#11150F");
  assert.ok(Array.isArray(manifest.icons) && manifest.icons.length === 3, "Expected 3 manifest icons");

  for (const icon of manifest.icons) {
    assert.ok(icon.src.startsWith("/"), `Manifest icon src must be root-relative: ${icon.src}`);
    const filePath = join(distDir, icon.src.slice(1));
    assert.ok(existsSync(filePath), `Referenced manifest icon missing in dist/: ${icon.src}`);
    const [expectedW, expectedH] = icon.sizes.split("x").map(Number);
    const dims = readPngDimensions(await readFile(filePath), icon.src);
    assert.deepEqual(dims, { width: expectedW, height: expectedH }, `Wrong dimensions for ${icon.src}`);
  }

  assert.ok(
    manifest.icons.some((i) => i.src === "/icon-maskable-512.png" && i.purpose === "maskable"),
    "Manifest must include /icon-maskable-512.png with purpose maskable",
  );
});

test("Favicon A icon suite exists at approved sizes and stale old icon/manifest files are removed", async () => {
  const svgPath = join(distDir, "favicon.svg");
  assert.ok(existsSync(svgPath), "Missing dist/favicon.svg");
  const svg = await readFile(svgPath, "utf8");
  assert.match(svg, /prefers-color-scheme\s*:\s*dark/i, "favicon.svg must adapt to dark/light color scheme");
  assert.match(svg, /#11150F/i, "favicon.svg must use forest-obsidian #11150F");
  assert.match(svg, /#E8DACF/i, "favicon.svg must use sandstone #E8DACF");
  assert.match(svg, /#D9687C/i, "favicon.svg must include dark pink-red vulture head #D9687C");
  assert.match(svg, /#B6425A/i, "favicon.svg must include light pink-red vulture head #B6425A");

  const icoPath = join(distDir, "favicon.ico");
  assert.ok(existsSync(icoPath), "Missing dist/favicon.ico");
  const icoFrames = parseIcoFrames(await readFile(icoPath));
  assert.deepEqual(icoFrames, [
    { width: 16, height: 16 },
    { width: 32, height: 32 },
  ]);

  const expectedPngs = [
    ["favicon-16x16.png", 16, 16],
    ["favicon-32x32.png", 32, 32],
    ["apple-touch-icon.png", 180, 180],
    ["icon-192.png", 192, 192],
    ["icon-512.png", 512, 512],
    ["icon-maskable-512.png", 512, 512],
  ];
  for (const [file, width, height] of expectedPngs) {
    const filePath = join(distDir, file);
    assert.ok(existsSync(filePath), `Missing dist/${file}`);
    const dims = readPngDimensions(await readFile(filePath), file);
    assert.deepEqual(dims, { width, height }, `Unexpected dimensions for ${file}`);
  }

  const staleFiles = [
    "site-light.webmanifest",
    "site-dark.webmanifest",
    "favicon-light.ico",
    "favicon-dark.ico",
    "favicon-light.png",
    "favicon-dark.png",
    "favicon-light-16x16.png",
    "favicon-dark-16x16.png",
    "favicon-light-32x32.png",
    "favicon-dark-32x32.png",
    "apple-touch-icon-light.png",
    "apple-touch-icon-dark.png",
    "android-chrome-light-192x192.png",
    "android-chrome-dark-192x192.png",
    "android-chrome-light-512x512.png",
    "android-chrome-dark-512x512.png",
  ];
  for (const file of staleFiles) {
    assert.ok(!existsSync(join(publicDir, file)), `Stale file still present in public/: ${file}`);
    assert.ok(!existsSync(join(distDir, file)), `Stale file still present in dist/: ${file}`);
  }
});

test("BaseLayout head links approved icons, manifest, theme-color, and route OG cards", async () => {
  const html = await readFile(join(distDir, "index.html"), "utf8");
  assert.match(html, /<link\b[^>]*rel=["']icon["'][^>]*href=["']\/favicon\.svg["'][^>]*type=["']image\/svg\+xml["']/i);
  assert.match(html, /<link\b[^>]*rel=["']icon["'][^>]*href=["']\/favicon\.ico["'][^>]*sizes=["']32x32["']/i);
  assert.match(html, /<link\b[^>]*rel=["']apple-touch-icon["'][^>]*href=["']\/apple-touch-icon\.png["']/i);
  assert.match(html, /<link\b[^>]*rel=["']manifest["'][^>]*href=["']\/site\.webmanifest["']/i);
  assert.match(html, /<meta\b[^>]*name=["']theme-color["'][^>]*content=["']#F5EFE8["'][^>]*media=["']\(prefers-color-scheme:\s*light\)["']/i);
  assert.match(html, /<meta\b[^>]*name=["']theme-color["'][^>]*content=["']#11150F["'][^>]*media=["']\(prefers-color-scheme:\s*dark\)["']/i);
  assert.ok(!/favicon-light|favicon-dark|apple-touch-icon-light|site-light\.webmanifest|site-dark\.webmanifest/i.test(html));

  const firstBookSlug = JSON.parse(await readFile(join(rootDir, "src/data/library.json"), "utf8")).books?.[0]?.slug;
  assert.ok(firstBookSlug, "Expected at least one finished book in src/data/library.json");
  const routeChecks = [
    ["index.html", "/og/home.png"],
    ["library.html", "/og/library.png"],
    ["photography.html", "/og/gallery.png"],
    ["blog.html", "/og/notes.png"],
    ["resume.html", "/og/resume.png"],
    ["about.html", "/og/default.png"],
    [`library/books/${firstBookSlug}.html`, `/og/library/${firstBookSlug}.png`],
    [
      "newsletter/you-are-precisely-as-big-as-what-you-love-and.html",
      "/og/newsletter/you-are-precisely-as-big-as-what-you-love-and.png",
    ],
  ];
  for (const [htmlRel, expectedOgPrefix] of routeChecks) {
    const pageHtml = await readFile(join(distDir, htmlRel), "utf8");
    const ogMatch = pageHtml.match(/<meta\b[^>]*property=["']og:image["'][^>]*content=["']([^"']+)["']/i);
    assert.ok(ogMatch, `${htmlRel} missing og:image`);
    const ogUrl = new URL(ogMatch[1]);
    assert.equal(ogUrl.pathname, expectedOgPrefix, `${htmlRel} expected og:image ${expectedOgPrefix}, got ${ogUrl.pathname}`);
    if (htmlRel === "blog.html") {
      assert.equal(ogUrl.search, "?v=4", "blog.html must bust live /og/notes.png?v=3 cache with ?v=4");
    }
    if (htmlRel === "resume.html") {
      assert.equal(ogUrl.search, "?v=4", "resume.html must bust live /og/resume.png cache with ?v=4");
    }
  }

  const [baseLayoutSrc, resumeOgSrc, bookOgSrc] = await Promise.all([
    readFile(join(rootDir, "src/layouts/BaseLayout/BaseLayout.astro"), "utf8"),
    readFile(join(rootDir, "src/pages/og/resume.png.ts"), "utf8"),
    readFile(join(rootDir, "src/pages/og/library/[slug].png.ts"), "utf8"),
  ]);
  assert.ok(
    !baseLayoutSrc.includes('"/og/notes.png?v=3"'),
    "BaseLayout.astro must not rewrite /og/notes.png?v=3; pass ?v=4 from blog/index.astro",
  );
  assert.ok(
    !resumeOgSrc.includes("the URL has no version"),
    "src/pages/og/resume.png.ts comment must reflect ?v=4 versioning",
  );
  assert.match(
    bookOgSrc,
    /barExtra|devaBarOffset|lastTitleIsDeva/,
    "Library book OG cards must offset the accent bar 16-20px lower under Devanagari titles",
  );
});

test("every referenced icon and every OG route returns a valid 1200x630 PNG", async () => {
  const htmlFiles = await walk(distDir, ".html");
  assert.ok(htmlFiles.length > 0, "Expected built HTML files in dist/");

  const referencedIcons = new Set();
  const referencedOgs = new Set();

  for (const file of htmlFiles) {
    const html = await readFile(file, "utf8");
    for (const match of html.matchAll(/<link\b[^>]*rel=["'](?:icon|apple-touch-icon|manifest)["'][^>]*href=["']([^"']+)["']/gi)) {
      referencedIcons.add(match[1].split(/[?#]/, 1)[0]);
    }
    for (const match of html.matchAll(/<meta\b[^>]*\b(?:property=["']og:image["']|name=["']twitter:image["'])[^>]*content=["']([^"']+)["']/gi)) {
      const url = new URL(match[1]);
      referencedOgs.add(url.pathname);
    }
  }

  for (const iconPath of referencedIcons) {
    assert.ok(existsSync(join(distDir, iconPath.replace(/^\//, ""))), `Referenced head icon/manifest missing: ${iconPath}`);
  }

  assert.ok(referencedOgs.size >= 10, `Expected many referenced OG routes, got ${referencedOgs.size}`);
  for (const ogPath of referencedOgs) {
    const filePath = join(distDir, ogPath.replace(/^\//, ""));
    assert.ok(existsSync(filePath), `Referenced OG image missing in dist/: ${ogPath}`);
    const dims = readPngDimensions(await readFile(filePath), ogPath);
    assert.deepEqual(dims, { width: 1200, height: 630 }, `OG image ${ogPath} must be 1200x630`);
  }

  const allBuiltOgs = await walk(join(distDir, "og"), ".png");
  assert.ok(allBuiltOgs.length >= referencedOgs.size, "Expected built OG PNGs in dist/og/");
  for (const ogFile of allBuiltOgs) {
    const dims = readPngDimensions(await readFile(ogFile), ogFile);
    assert.deepEqual(dims, { width: 1200, height: 630 }, `Built OG file must be 1200x630: ${ogFile}`);
  }
});

test("og-fonts has the 4 approved families with OFL licences and no Newsreader remnants", async () => {
  const entries = await readdir(ogFontsDir);
  assert.ok(!entries.some((f) => /newsreader/i.test(f)), "Newsreader files must be removed from src/assets/og-fonts/");
  for (const expected of [
    "EBGaramond-Regular.ttf",
    "EBGaramond-Medium.ttf",
    "SchibstedGrotesk-Regular.ttf",
    "SchibstedGrotesk-Medium.ttf",
    "SchibstedGrotesk-SemiBold.ttf",
    "IBMPlexMono-Regular.ttf",
    "IBMPlexMono-Medium.ttf",
    "TiroDevanagariHindi-Regular.ttf",
    "OFL-EBGaramond.txt",
    "OFL-SchibstedGrotesk.txt",
    "OFL-IBMPlexMono.txt",
    "OFL-TiroDevanagariHindi.txt",
  ]) {
    assert.ok(entries.includes(expected), `Missing ${expected} in src/assets/og-fonts/`);
  }
});

test("share card source and manifest copy obey privacy and punctuation rules", async () => {
  const ogFiles = await walk(ogSrcDir, ".ts");
  const targets = [
    join(publicDir, "site.webmanifest"),
    ...ogFiles,
  ];
  const phonePattern = new RegExp(`(?:t${"el:"}|\\+${"91"})`, "i");
  for (const file of targets) {
    const content = await readFile(file, "utf8");
    assert.ok(!/open to work/i.test(content), `Forbidden phrase "open to work" in ${file}`);
    assert.ok(!content.includes("\u2014"), `Forbidden em dash in ${file}`);
    assert.ok(!phonePattern.test(content), `Forbidden phone pattern in ${file}`);
  }
});

test("Devanagari OG text renderer loads bundled Tiro font instead of falling back to system sans", async () => {
  const sample = "चौरासी/84 बाग़ी बलिया";
  const tiroScript = `
    import { renderDevaBlock } from "./src/pages/og/_shared.ts";
    const res = await renderDevaBlock({ text: process.argv[1], fontSize: 48, color: "#11150F", maxWidth: 600 });
    process.stdout.write(JSON.stringify(res));
  `;
  const fallbackScript = `
    process.env.PANGOCAIRO_BACKEND = "fontconfig";
    import sharp from "sharp";
    const markup = \`<span foreground="#11150F" font="UnknownMissingTestFont 36">\${process.argv[1]}</span>\`;
    const { data, info } = await sharp({ text: { text: markup, width: 600, rgba: true, dpi: 96, spacing: 13 } })
      .png()
      .toBuffer({ resolveWithObject: true });
    process.stdout.write(JSON.stringify({ width: info.width, height: info.height, dataUri: "data:image/png;base64," + data.toString("base64") }));
  `;

  const cleanEnv = { ...process.env };
  delete cleanEnv.PANGOCAIRO_BACKEND;

  const [tiroOut, fallbackOut] = await Promise.all([
    execFileAsync(process.execPath, ["--input-type=module", "-e", tiroScript, sample], {
      cwd: rootDir,
      env: cleanEnv,
    }),
    execFileAsync(process.execPath, ["--input-type=module", "-e", fallbackScript, sample], {
      cwd: rootDir,
      env: cleanEnv,
    }),
  ]);

  const tiroRes = JSON.parse(tiroOut.stdout);
  const fallbackRes = JSON.parse(fallbackOut.stdout);
  assert.ok(tiroRes && tiroRes.width > 0 && tiroRes.height > 0, "renderDevaBlock returned empty image");
  assert.notEqual(
    tiroRes.dataUri,
    fallbackRes.dataUri,
    "renderDevaBlock matched unknown-font fallback; bundled Tiro fontfile was ignored",
  );
});
