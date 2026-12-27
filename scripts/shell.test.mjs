import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";

const rootDir = process.cwd();
const distDir = join(rootDir, "dist");

async function walk(directory, suffix) {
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

const stripTags = (html) =>
  html
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&copy;/g, "©")
    .replace(/\s+/g, " ")
    .trim();

test("main navigation has approved 6-item order and brand links Home", async () => {
  const html = await readFile(join(distDir, "index.html"), "utf8");

  const brandMatch = html.match(/<a\b[^>]*class=["'][^"']*\bbase-layout__brand\b[^"']*["'][^>]*>([\s\S]*?)<\/a>/i);
  assert.ok(brandMatch, "Expected brand link in header");
  assert.match(brandMatch[0], /\bhref=["']\/["']/i, "Brand link must link to /");
  assert.equal(stripTags(brandMatch[1]), "Ritik Patni");

  const navListMatch = html.match(/<ul\b[^>]*class=["'][^"']*\bnav-links__list\b[^"']*["'][^>]*>([\s\S]*?)<\/ul>/i);
  assert.ok(navListMatch, "Expected main nav list");

  const items = [...navListMatch[1].matchAll(/<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)].map(
    ([, href, inner]) => ({ href, label: stripTags(inner) }),
  );

  assert.deepEqual(items, [
    { href: "/coding", label: "Coding" },
    { href: "/blog", label: "Notes" },
    { href: "/photography", label: "Gallery" },
    { href: "/library", label: "Library" },
    { href: "/resume", label: "Resume" },
    { href: "/about", label: "About" },
  ]);
});

test("mobile menu panel includes 'More pages' heading and all 9 secondary routes", async () => {
  const html = await readFile(join(distDir, "index.html"), "utf8");
  const panelMatch = html.match(/<nav\b[^>]*id=["']mobile-nav-panel["'][^>]*>([\s\S]*?)<\/nav>/i);
  assert.ok(panelMatch, "Expected #mobile-nav-panel");
  assert.match(panelMatch[1], />\s*More pages\s*</i, "Mobile menu must have heading 'More pages'");

  for (const [href, label] of [
    ["/archive", "Archive"],
    ["/tags", "Topics"],
    ["/uses", "Uses"],
    ["/now", "Now"],
    ["/ai", "AI"],
    ["/colophon", "Colophon"],
    ["/contact", "Contact"],
    ["/socials", "Socials"],
    ["/rss.xml", "RSS"],
  ]) {
    assert.ok(
      new RegExp(`<a\\b[^>]*href=["']${href.replace(".", "\\.")}["'][^>]*>\\s*${label}\\s*</a>`, "i").test(
        panelMatch[1],
      ),
      `Mobile menu missing secondary link ${label} (${href})`,
    );
  }
});

test("skip link and header search trigger with /search fallback exist", async () => {
  const html = await readFile(join(distDir, "index.html"), "utf8");
  assert.match(
    html,
    /<a\b[^>]*class=["'][^"']*\bbase-layout__skip-link\b[^"']*["'][^>]*href=["']#main-content["'][^>]*>\s*Skip to content\s*<\/a>/i,
    "Skip link must point to #main-content",
  );
  assert.match(
    html,
    /<a\b[^>]*href=["']\/search["'][^>]*data-search-open\b/i,
    "Header search control must link to /search with data-search-open",
  );
  assert.ok(existsSync(join(distDir, "search.html")), "/search fallback page must be built");
});

test("footer shows 'Updated DD Mon YYYY', site index links, and no middot separators", async () => {
  const html = await readFile(join(distDir, "index.html"), "utf8");
  const footerMatch = html.match(/<footer\b[^>]*>([\s\S]*?)<\/footer>/i);
  assert.ok(footerMatch, "Expected footer element");

  const footerText = stripTags(footerMatch[1]);
  assert.match(
    footerText,
    /\bUpdated \d{2} [A-Z][a-z]{2} \d{4}\b/,
    `Footer must include 'Updated DD Mon YYYY', got: ${footerText}`,
  );
  assert.ok(!footerText.includes("·"), "Footer copy must not contain '·' separators");
  assert.ok(!footerText.includes("—"), "Footer copy must not contain em dashes");

  const siteIndexMatch = footerMatch[1].match(
    /<nav\b[^>]*aria-label=["']Site index["'][^>]*>([\s\S]*?)<\/nav>/i,
  );
  assert.ok(siteIndexMatch, "Footer must include 'Site index' nav");
  const siteIndexLinks = [...siteIndexMatch[1].matchAll(/<a\b[^>]*href=["']([^"']+)["'][^>]*>/gi)].map(
    ([, href]) => href,
  );
  assert.deepEqual(siteIndexLinks, [
    "/archive",
    "/tags",
    "/uses",
    "/now",
    "/ai",
    "/contact",
    "/socials",
    "/colophon",
    "/rss.xml",
  ]);
});

test("no built HTML contains 'Drawn from my own photographs'", async () => {
  const htmlFiles = await walk(distDir, ".html");
  assert.ok(htmlFiles.length > 0, "Expected built HTML files in dist/");
  for (const file of htmlFiles) {
    const html = await readFile(file, "utf8");
    assert.ok(
      !/drawn from my own photographs/i.test(html),
      `Disallowed line found in ${file}`,
    );
  }
});

test("all four approved fonts are self-hosted with zero external font CDNs", async () => {
  const [htmlFiles, cssFiles] = await Promise.all([
    walk(distDir, ".html"),
    walk(distDir, ".css"),
  ]);

  for (const file of [...htmlFiles, ...cssFiles]) {
    const text = await readFile(file, "utf8");
    assert.ok(
      !/fonts\.googleapis\.com|fonts\.gstatic\.com|doop\.design/i.test(text),
      `External font or design CDN URL found in ${file}`,
    );
  }

  const allCss = (await Promise.all(cssFiles.map((f) => readFile(f, "utf8")))).join("\n");
  for (const familySlug of [
    "eb-garamond",
    "schibsted-grotesk",
    "ibm-plex-mono",
    "tiro-devanagari-hindi",
  ]) {
    assert.ok(
      allCss.toLowerCase().includes(familySlug),
      `Built CSS missing self-hosted font files for ${familySlug}`,
    );
  }

  const woffRefs = [...allCss.matchAll(/url\((["']?)([^)"']+\.woff2)\1\)/gi)].map((m) => m[2]);
  assert.ok(woffRefs.length >= 4, `Expected at least 4 local woff2 references, got ${woffRefs.length}`);
  for (const ref of woffRefs) {
    assert.ok(!/^https?:\/\//i.test(ref), `Font URL must be local: ${ref}`);
    const cleanRef = ref.replace(/^\//, "").split(/[?#]/, 1)[0];
    const resolved = existsSync(join(distDir, cleanRef))
      ? join(distDir, cleanRef)
      : join(distDir, "_astro", cleanRef.replace(/^\.\//, ""));
    assert.ok(existsSync(resolved), `Referenced local font file missing in dist/: ${ref}`);
  }
});

test("coloured vulture assets exist with pink-red colouring", async () => {
  const expected = [
    ["vulture-dark-red.svg", /#d9687c/i],
    ["vulture-light-red.svg", /#b6425a/i],
    ["vulture-default-lightink-red.svg", /#d9687c/i],
  ];
  for (const [name, pattern] of expected) {
    const filePath = join(distDir, "artwork", name);
    assert.ok(existsSync(filePath), `Missing built artwork asset dist/artwork/${name}`);
    const svg = await readFile(filePath, "utf8");
    assert.match(svg, pattern, `${name} must contain approved pink-red colouring`);
  }
});

test("motion CSS has no transition: all and no blanket reduced-motion override", async () => {
  const cssFiles = await walk(distDir, ".css");
  const allCss = (await Promise.all(cssFiles.map((f) => readFile(f, "utf8")))).join("\n");
  assert.ok(!/\btransition\s*:\s*all\b/i.test(allCss), "Built CSS must not contain 'transition: all'");
  assert.ok(
    !/animation-duration\s*:\s*0?\.01ms/i.test(allCss),
    "Built CSS must not contain blanket reduced-motion 0.01ms override",
  );
});

test("no-JS theme follows OS prefers-color-scheme instead of forcing dark", async () => {
  const html = await readFile(join(distDir, "index.html"), "utf8");
  const htmlTag = html.match(/<html\b[^>]*>/i)?.[0] ?? "";
  assert.ok(!/\bdata-theme=/i.test(htmlTag), "<html> should not hard-code data-theme for no-JS visitors");

  const cssFiles = await walk(distDir, ".css");
  const allCss = (await Promise.all(cssFiles.map((f) => readFile(f, "utf8")))).join("\n");
  assert.match(allCss, /prefers-color-scheme\s*:\s*dark/i, "Built CSS must support prefers-color-scheme: dark without JS");
});

test("full footer contact block includes shared screen-only no-JS-hidden email Copy button on Home and Library", async () => {
  for (const routeFile of ["index.html", "library.html"]) {
    const html = await readFile(join(distDir, routeFile), "utf8");
    const footerHtml = html.match(/<footer\b[^>]*>([\s\S]*?)<\/footer>/i)?.[1] ?? "";
    assert.ok(footerHtml.includes("band-contact__upper"), `${routeFile}: expected full footer contact block`);
    assert.ok(footerHtml.includes("<!--email_off-->"), `${routeFile}: footer must keep <!--email_off-->`);
    assert.ok(footerHtml.includes("<!--/email_off-->"), `${routeFile}: footer must keep <!--/email_off-->`);
    assert.match(
      footerHtml,
      /<span\b[^>]*data-email-copy\b[^>]*>[\s\S]*?<button\b[^>]*data-copy-email=["']hi@ritikpatni\.me["'][^>]*\bhidden\b[^>]*>[\s\S]*?<\/button>[\s\S]*?data-copy-status\b/i,
      `${routeFile}: footer must include shared no-JS-hidden EmailCopyButton with status live region`,
    );
  }
});

function collectUngatedActiveScaleRules(css) {
  const violations = [];
  const stack = [];
  let i = 0;

  while (i < css.length) {
    // Skip comments
    if (css[i] === "/" && css[i + 1] === "*") {
      const end = css.indexOf("*/", i + 2);
      i = end === -1 ? css.length : end + 2;
      continue;
    }

    if (css[i] === "}") {
      stack.pop();
      i += 1;
      continue;
    }

    const start = i;
    let inString = null;
    while (i < css.length) {
      const ch = css[i];
      if (inString) {
        if (ch === "\\" && i + 1 < css.length) {
          i += 2;
          continue;
        }
        if (ch === inString) inString = null;
        i += 1;
        continue;
      }
      if (ch === '"' || ch === "'") {
        inString = ch;
        i += 1;
        continue;
      }
      if (ch === "/" && css[i + 1] === "*") {
        const end = css.indexOf("*/", i + 2);
        i = end === -1 ? css.length : end + 2;
        continue;
      }
      if (ch === "{" || ch === ";" || ch === "}") break;
      i += 1;
    }

    const header = css.slice(start, i).trim();
    if (css[i] === ";") {
      i += 1;
      continue;
    }
    if (css[i] !== "{") continue;

    i += 1; // consume '{'
    if (header.startsWith("@")) {
      const isNestedAtRule = /^@(media|supports|layer|container|document|scope)\b/i.test(header);
      if (isNestedAtRule) {
        stack.push(header);
      } else {
        // Skip leaf at-rules (@keyframes, @font-face, @page, etc.)
        let depth = 1;
        while (i < css.length && depth > 0) {
          if (css[i] === "{") depth += 1;
          else if (css[i] === "}") depth -= 1;
          i += 1;
        }
      }
      continue;
    }

    // Style rule block: read declarations until matching '}'
    const bodyStart = i;
    let depth = 1;
    while (i < css.length && depth > 0) {
      if (css[i] === "{") depth += 1;
      else if (css[i] === "}") depth -= 1;
      i += 1;
    }
    const body = css.slice(bodyStart, i - 1);

    if (
      /:active\b/.test(header) &&
      /transform\s*:[^;]*\bscale\(/i.test(body)
    ) {
      const gatedNoPreference = stack.some((at) =>
        /prefers-reduced-motion\s*:\s*no-preference/i.test(at),
      );
      if (!gatedNoPreference) {
        violations.push({ selector: header, body: body.trim(), media: [...stack] });
      }
    }
  }

  return violations;
}

test("M2: all :active press scale transforms are gated behind prefers-reduced-motion: no-preference", async () => {
  const [cssFiles, htmlFiles] = await Promise.all([
    walk(distDir, ".css"),
    walk(distDir, ".html"),
  ]);
  assert.ok(cssFiles.length > 0, "Expected built CSS files in dist/");
  const allViolations = [];
  for (const file of cssFiles) {
    const css = await readFile(file, "utf8");
    for (const v of collectUngatedActiveScaleRules(css)) {
      allViolations.push({ file, ...v });
    }
  }
  const checkedInlineStyles = new Set();
  for (const file of htmlFiles) {
    const html = await readFile(file, "utf8");
    for (const match of html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)) {
      const css = match[1];
      if (checkedInlineStyles.has(css)) continue;
      checkedInlineStyles.add(css);
      for (const v of collectUngatedActiveScaleRules(css)) {
        allViolations.push({ file, ...v });
      }
    }
  }
  assert.deepEqual(
    allViolations,
    [],
    `Found :active press scale rules not gated by @media (prefers-reduced-motion: no-preference): ${JSON.stringify(allViolations, null, 2)}`,
  );
});

test("B1: analytics script restricts tracking to production domains via data-domains", async () => {
  for (const routeFile of ["index.html", "blog.html", "photography.html"]) {
    const html = await readFile(join(distDir, routeFile), "utf8");
    const scriptTag = html.match(
      /<script\b[^>]*src=["']https:\/\/analytics\.ritikpatni\.me\/script\.js["'][^>]*>/i,
    )?.[0];
    assert.ok(scriptTag, `${routeFile}: expected analytics.ritikpatni.me script tag`);
    assert.match(
      scriptTag,
      /\bdata-domains=["']ritikpatni\.me,www\.ritikpatni\.me["']/i,
      `${routeFile}: analytics script must include data-domains="ritikpatni.me,www.ritikpatni.me"`,
    );
  }
});

test("L1, L2, L5, L6: theme color-scheme, no-JS theme toggle hidden, search live region rendered, keyboard scroll auto", async () => {
  const cssFiles = await walk(distDir, ".css");
  const allCss = (await Promise.all(cssFiles.map((f) => readFile(f, "utf8")))).join("\n");

  // L1: color-scheme set beside light and dark theme tokens
  assert.match(
    allCss,
    /:root\[data-theme=dark\][^{]*\{[^}]*color-scheme\s*:\s*dark/i,
    "L1: dark theme tokens must set color-scheme: dark",
  );
  assert.match(
    allCss,
    /:root\[data-theme=light\][^{]*\{[^}]*color-scheme\s*:\s*light/i,
    "L1: light theme tokens must set color-scheme: light",
  );

  // L2: theme toggle hidden when scripting is none
  assert.match(
    allCss,
    /@media\s*\(\s*scripting\s*:\s*none\s*\)\s*\{[^}]*\.base-layout__theme-toggle\s*\{[^}]*display\s*:\s*none/i,
    "L2: #themeToggle (.base-layout__theme-toggle) must be hidden under @media (scripting: none)",
  );

  // L5: search status live region kept rendered while empty (drops margin, not display:none)
  const emptyStatusRule = allCss.match(/\.search__status:empty\s*\{([^}]*)\}/i);
  assert.ok(emptyStatusRule, "L5: expected .search__status:empty rule in built CSS");
  assert.doesNotMatch(
    emptyStatusRule[1],
    /\bdisplay\s*:\s*none\b/i,
    "L5: .search__status:empty must not use display: none",
  );
  assert.match(
    emptyStatusRule[1],
    /\bmargin\s*:\s*0\b/i,
    "L5: .search__status:empty must drop its margin instead of display: none",
  );

  // L6: keyboard input modality disables smooth scrolling
  assert.match(
    allCss,
    /html\[data-input-modality=keyboard\]\s*\{[^}]*scroll-behavior\s*:\s*auto/i,
    "L6: html[data-input-modality=keyboard] must set scroll-behavior: auto",
  );
});

test("L3 & B3: photography grid exposes alt text via aria-describedby and matches sizes + 2x widths to real tile widths", async () => {
  const html = await readFile(join(distDir, "photography.html"), "utf8");
  const tileBtns = [...html.matchAll(/<button\b[^>]*class=["'][^"']*\bshot-btn\b[^"']*["'][^>]*>/gi)];
  assert.equal(tileBtns.length, 30, "Expected 30 gallery tile buttons");

  for (const match of tileBtns) {
    const tag = match[0];
    const slug = tag.match(/\bdata-gallery-slug=["']([^"']+)["']/i)?.[1];
    assert.ok(slug, `Expected data-gallery-slug on ${tag}`);
    const descId = `shot-desc-${slug}`;
    assert.match(
      tag,
      new RegExp(`\\baria-describedby=["'][^"']*\\b${descId}\\b[^"']*["']`, "i"),
      `L3: .shot-btn for ${slug} must reference aria-describedby="${descId}"`,
    );
    assert.match(
      html,
      new RegExp(`<span\\b[^>]*id=["']${descId}["'][^>]*>[^<]+<\\/span>`, "i"),
      `L3: expected non-empty visually-hidden description element #${descId}`,
    );
  }

  // B3: Flamingo in Flight (ar ~1.778) must declare desktop size >= 809px and include >1080w srcset candidate
  const flamingoBlock = html.match(/data-gallery-slug=["']flamingo-flight["'][\s\S]*?<\/button>/i)?.[0] ?? "";
  assert.ok(flamingoBlock, "Expected flamingo-flight tile button markup");
  const sizesAttr = flamingoBlock.match(/\bsizes=["']([^"']+)["']/i)?.[1] ?? "";
  const desktopSizePx = Number(sizesAttr.match(/(\d+)px\s*$/)?.[1] ?? 0);
  assert.ok(
    desktopSizePx >= 809,
    `B3: flamingo-flight desktop sizes (${desktopSizePx}px) must be >= 809px (full sizes="${sizesAttr}")`,
  );

  const srcsetAttr = flamingoBlock.match(/\bsrcset=["']([^"']+)["']/i)?.[1] ?? "";
  const widths = [...srcsetAttr.matchAll(/\s(\d+)w\b/g)].map((m) => Number(m[1]));
  assert.ok(
    widths.some((w) => w > 1080),
    `B3: gallery tile srcset must include a width above 1080w for 2x screens, got [${widths.join(", ")}]`,
  );

  // Portrait tile (On the Trail, ar ~0.662) must declare desktop size >= 311px
  const trailBlock = html.match(/data-gallery-slug=["']leopard-on-the-trail["'][\s\S]*?<\/button>/i)?.[0] ?? "";
  assert.ok(trailBlock, "Expected leopard-on-the-trail tile button markup");
  const trailSizes = trailBlock.match(/\bsizes=["']([^"']+)["']/i)?.[1] ?? "";
  const trailDesktopPx = Number(trailSizes.match(/(\d+)px\s*$/)?.[1] ?? 0);
  assert.ok(
    trailDesktopPx >= 311,
    `B3: portrait tile desktop sizes (${trailDesktopPx}px) must be >= 311px (full sizes="${trailSizes}")`,
  );
});

test("L8: Home hero uses one theme-aware <picture> vulture instead of two eager <img> tags", async () => {
  const html = await readFile(join(distDir, "index.html"), "utf8");
  const stage = html.match(/class=["'][^"']*\bhome-hero__vulture-stage\b[\s\S]*?<div\b[^>]*class=["'][^"']*\bhome-hero__bottom\b/i)?.[0] ?? "";
  assert.ok(stage, "Expected home-hero__vulture-stage section");
  assert.match(
    stage,
    /<picture\b[^>]*>[\s\S]*?<source\b[^>]*srcset=["']\/artwork\/vulture-dark-red\.svg["'][^>]*data-theme-dark-source\b[\s\S]*?<img\b[^>]*src=["']\/artwork\/vulture-light-red\.svg["'][^>]*>[\s\S]*?<\/picture>/i,
    "L8: Home hero vulture must use a single <picture> with a dark <source data-theme-dark-source> and light <img> fallback",
  );
  assert.doesNotMatch(
    stage,
    /home-hero__vulture-svg--(?:dark|light)/,
    "L8: Home hero must not render duplicate --dark and --light vulture <img> elements",
  );
});

test("L9: photography sticky height measurement is not invoked inside syncActiveFromScroll", async () => {
  const src = await readFile(join(rootDir, "src/utils/photography/photographyPage.client.ts"), "utf8");
  const syncBlock = src.match(/const syncActiveFromScroll\s*=\s*\(\)\s*=>\s*\{([\s\S]*?)\n  \};/)?.[1] ?? "";
  assert.ok(syncBlock, "Expected syncActiveFromScroll function in photographyPage.client.ts");
  assert.doesNotMatch(
    syncBlock,
    /\bmeasureStickyHeights\s*\(/,
    "L9: syncActiveFromScroll must not call measureStickyHeights() on every scroll frame",
  );
});

test("L12, L13, L14, L15, L16, and contact.ts:61 cleanup contracts", async () => {
  // L12: dead CSS files deleted and dead selectors absent from built CSS
  assert.equal(existsSync(join(rootDir, "src/styles/patterns.scss")), false, "L12: patterns.scss must be deleted");
  assert.equal(existsSync(join(rootDir, "src/styles/page-hero.scss")), false, "L12: page-hero.scss must be deleted");
  const cssFiles = await walk(distDir, ".css");
  const allCss = (await Promise.all(cssFiles.map((f) => readFile(f, "utf8")))).join("\n");
  for (const dead of [
    /\.page-hero\b/,
    /\.post-card\b/,
    /\.blog-grid\b/,
    /\.primitive-button\b/,
    /\.primitive-input\b/,
    /\.card-link\s*\{/,
  ]) {
    assert.doesNotMatch(allCss, dead, `L12: dead selector ${dead} must not remain in built CSS`);
  }
  assert.match(allCss, /\.visually-hidden\s*\{/, "L12: .visually-hidden must remain in built CSS");

  // L13: unused animateReveals removed
  const [layoutSrc, clientSrc] = await Promise.all([
    readFile(join(rootDir, "src/layouts/BaseLayout/BaseLayout.astro"), "utf8"),
    readFile(join(rootDir, "src/utils/layout/baseLayout.client.ts"), "utf8"),
  ]);
  assert.doesNotMatch(layoutSrc, /\banimateReveals\b/, "L13: BaseLayout.astro must not pass animateReveals");
  assert.doesNotMatch(clientSrc, /\banimateReveals\b/, "L13: baseLayout.client.ts must not declare animateReveals");

  // L14: git log computed once in a shared module, not per-page in BaseLayout.astro
  assert.doesNotMatch(layoutSrc, /\bexecSync\b/, "L14: BaseLayout.astro must not invoke execSync per page");
  const { getSiteUpdatedDate, resetSiteUpdatedCacheForTests } = await import("../src/utils/siteUpdated.ts");
  resetSiteUpdatedCacheForTests();
  let calls = 0;
  const reader = () => {
    calls += 1;
    return "2026-12-27T12:00:00Z";
  };
  const first = getSiteUpdatedDate(reader);
  const second = getSiteUpdatedDate(reader);
  assert.equal(calls, 1, "L14: git log reader must execute only once across repeated calls");
  assert.equal(first.toISOString(), "2026-12-27T12:00:00.000Z");
  assert.equal(second, first);
  resetSiteUpdatedCacheForTests();

  // L15: unused machine-specific scripts removed
  assert.equal(existsSync(join(rootDir, "scripts/check-responsive.mjs")), false, "L15: scripts/check-responsive.mjs must be removed");
  assert.equal(existsSync(join(rootDir, "scripts/_shot.py")), false, "L15: scripts/_shot.py must be removed");

  // L16: broken-image error handler shows alt text fallback and CSS styles it
  assert.match(
    layoutSrc,
    /broken-img-fallback/,
    "L16: BaseLayout.astro error handler must render a .broken-img-fallback element for broken post images",
  );
  assert.match(
    allCss,
    /\.broken-img-fallback\s*\{/,
    "L16: built CSS must style .broken-img-fallback",
  );

  // Approved copy fix: src/data/contact.ts:61 front-end -> frontend
  const contactSrc = await readFile(join(rootDir, "src/data/contact.ts"), "utf8");
  assert.doesNotMatch(contactSrc, /\bfront-end\b/i, "contact.ts must use 'frontend', not 'front-end'");
  assert.match(contactSrc, /frontend problem solving/i, "contact.ts:61 must say 'frontend problem solving'");
});
