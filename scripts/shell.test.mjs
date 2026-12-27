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
