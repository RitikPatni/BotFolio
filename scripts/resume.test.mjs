import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";

const rootDir = process.cwd();
const distDir = join(rootDir, "dist");
const pdfPath = join(rootDir, "public/ritik-patni-resume.pdf");

const stripTags = (html) =>
  html
    .replace(/<script\b[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&rsquo;|&#39;/g, "'")
    .replace(/&ldquo;|&rdquo;|&quot;/g, '"')
    .replace(/&ndash;/g, "–")
    .replace(/&copy;/g, "©")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .replace(/\s+([,.:;])/g, "$1")
    .trim();

const EM_DASH = "\u2014";
const PHONE_RE = new RegExp(["t", "e", "l:"].join("") + "|\\x2b91|\\b\\d{10}\\b", "i");
const PIN_RE = /(?<!\d)[1-9]\d{5}(?!\d)/;
const FAMILY_RE = /\b(?:father(?:'s)? name|mother(?:'s)? name|marital status|date of birth|spouse)\b/i;

const assertA11yBasics = (route, html) => {
  const mainCount = (html.match(/<main\b/gi) ?? []).length;
  assert.equal(mainCount, 1, `${route}: expected exactly one <main>, found ${mainCount}`);

  const h1Count = (html.match(/<h1\b/gi) ?? []).length;
  assert.equal(h1Count, 1, `${route}: expected exactly one <h1>, found ${h1Count}`);

  for (const tag of html.match(/<img\b[^>]*>/gi) ?? []) {
    assert.match(tag, /\balt=/i, `${route}: <img> missing alt attribute: ${tag}`);
  }

  for (const match of html.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/gi)) {
    const attrs = match[1];
    const text = stripTags(match[2]);
    const hasName =
      /\baria-label=/i.test(attrs) ||
      /\baria-labelledby=/i.test(attrs) ||
      text.length > 0;
    assert.ok(hasName, `${route}: button missing accessible name`);
  }

  const ids = new Set();
  for (const match of html.matchAll(/\bid=["']([^"']+)["']/gi)) {
    const id = match[1];
    assert.ok(!ids.has(id), `${route}: duplicate id "${id}"`);
    ids.add(id);
  }

  for (const match of html.matchAll(
    /\baria-(?:labelledby|describedby|controls|owns|flowto|errormessage)=["']([^"']+)["']/gi,
  )) {
    for (const id of match[1].split(/\s+/)) {
      if (id) {
        assert.ok(ids.has(id), `${route}: aria reference "${id}" does not resolve`);
      }
    }
  }
};

const assertCleanCopy = (label, text, raw = text) => {
  assert.ok(!text.includes(EM_DASH), `${label}: must not contain em dashes`);
  assert.ok(!text.includes("\u00b7"), `${label}: must not contain middot separators`);
  assert.doesNotMatch(text, /\bopen to work\b/i, `${label}: must not contain 'open to work'`);
  assert.doesNotMatch(raw, PHONE_RE, `${label}: must not contain phone numbers`);
  assert.doesNotMatch(text, PIN_RE, `${label}: must not contain 6-digit PIN/address`);
  assert.doesNotMatch(text, FAMILY_RE, `${label}: must not contain family details`);
  assert.doesNotMatch(raw, /doop\.design/i, `${label}: must not reference doop.design CDN`);

  const emails = raw.match(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi) ?? [];
  for (const email of emails) {
    assert.equal(
      email.toLowerCase(),
      "hi@ritikpatni.me",
      `${label}: unexpected email address ${email}`,
    );
  }
};

test("/resume renders approved Flow 5 layout, updated copy, email_off wrapper, and compact footer", async () => {
  const resumePath = join(distDir, "resume.html");
  assert.ok(existsSync(resumePath), "Expected built dist/resume.html");
  const html = await readFile(resumePath, "utf8");
  const mainHtml = html.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i)?.[1] ?? "";
  const footerHtml = html.match(/<footer\b[^>]*>([\s\S]*?)<\/footer>/i)?.[1] ?? "";
  const mainText = stripTags(mainHtml);

  // Paper hero band with Resume eyebrow, H1 name, italic serif role, Download PDF icon button
  assert.match(mainHtml, /class=["'][^"']*\bresume__eyebrow\b[^"']*["'][^>]*>\s*Resume\s*</i);
  assert.match(mainHtml, /<h1\b[^>]*class=["'][^"']*\bresume__name\b[^"']*["'][^>]*>\s*Ritik Patni\s*<\/h1>/i);
  assert.ok(
    mainText.includes(
      "Senior Frontend Engineer, React/Next.js, TypeScript, Design Systems, Product UI",
    ),
    "/resume missing approved role line",
  );
  assert.match(
    mainHtml,
    /<a\b[^>]*class=["'][^"']*\bresume__download\b[^"']*["'][^>]*href=["']\/ritik-patni-resume\.pdf["'][^>]*\bdownload\b[^>]*>[\s\S]*?<svg\b[\s\S]*?Download PDF[\s\S]*?<\/a>/i,
    "/resume Download PDF link must include download attribute and SVG icon",
  );

  // Email wrapper preserved and screen-only Copy button present
  assert.ok(mainHtml.includes("<!--email_off-->"), "/resume must preserve <!--email_off-->");
  assert.ok(mainHtml.includes("<!--/email_off-->"), "/resume must preserve <!--/email_off-->");
  assert.match(
    mainHtml,
    /<!--email_off-->[\s\S]*?data-email-copy\b[\s\S]*?<button\b[^>]*data-copy-email=["']hi@ritikpatni\.me["'][^>]*\bhidden\b[^>]*>[\s\S]*?data-copy-status\b[\s\S]*?<!--\/email_off-->/i,
    "/resume must include shared no-JS-hidden EmailCopyButton inside email_off wrapper",
  );

  // All 5 sections with headings-left content wrapper
  for (const [id, heading] of [
    ["resume-summary", "Summary"],
    ["resume-skills", "Skills"],
    ["resume-experience", "Experience"],
    ["resume-earlier", "Earlier experience"],
    ["resume-projects", "Projects"],
  ]) {
    assert.match(
      mainHtml,
      new RegExp(`<h2\\b[^>]*id=["']${id}["'][^>]*>\\s*${heading}\\s*<\\/h2>`, "i"),
      `/resume missing section heading ${heading}`,
    );
  }
  assert.match(
    mainHtml,
    /class=["'][^"']*\bresume__section-content\b[^"']*["']/i,
    "/resume sections must wrap content for headings-left desktop layout",
  );

  // Approved Flow 5 copy edits
  assert.ok(
    mainText.includes(
      "Senior frontend engineer with 8+ years across B2B SaaS, fintech, and real estate",
    ),
    "/resume summary must read '8+ years'",
  );
  assert.ok(
    mainText.includes(
      "noise cleanup helped cut daily unique Sentry issues from 100–200 to 1–2.",
    ),
    "/resume ASBL bullet must use approved 'helped cut' wording",
  );
  assert.ok(
    !mainText.includes("contributed substantially to a drop"),
    "/resume ASBL bullet must not keep old wording",
  );
  assert.ok(
    mainText.includes(
      "Owned the platform's custom rich-text Markdown editor and built event-creation and role-based access flows in React and Next.js.",
    ),
    "/resume Aviyel bullet must use approved wording",
  );
  assert.ok(
    mainText.includes("2018 – 2019, Gurgaon, India"),
    "/resume Brainplay earlier experience must read 'Gurgaon, India'",
  );

  // Compact footer (no repeated contact band)
  assert.ok(
    !footerHtml.includes("band-contact__upper"),
    "/resume footer must use compact variant without repeated contact band",
  );

  assertA11yBasics("/resume", html);
  assertCleanCopy("/resume", mainText, html);
});

test("committed resume PDF is one A4 page with approved updated copy and clean hygiene", () => {
  assert.ok(existsSync(pdfPath), "Expected public/ritik-patni-resume.pdf");

  const infoOut = execFileSync("pdfinfo", [pdfPath], { encoding: "utf8" });
  const pages = Number.parseInt(infoOut.match(/^Pages:\s+(\d+)/m)?.[1] ?? "0", 10);
  assert.equal(pages, 1, `Expected 1 A4 page in resume PDF, got ${pages}`);

  const sizeMatch = infoOut.match(/^Page size:\s+([\d.]+)\s*x\s*([\d.]+)\s*pts(.*)$/m);
  assert.ok(sizeMatch, "Unable to read PDF page size");
  const widthPts = Number.parseFloat(sizeMatch[1]);
  const heightPts = Number.parseFloat(sizeMatch[2]);
  assert.ok(
    Math.abs(widthPts - 595.28) <= 2 && Math.abs(heightPts - 841.89) <= 2,
    `Expected A4 portrait page size, got ${sizeMatch[0]}`,
  );

  const pdfText = execFileSync("pdftotext", [pdfPath, "-"], { encoding: "utf8" }).replace(
    /\s+/g,
    " ",
  );
  assert.ok(
    pdfText.includes(
      "Senior frontend engineer with 8+ years across B2B SaaS, fintech, and real estate",
    ),
    "Resume PDF summary must read '8+ years'",
  );
  assert.ok(
    pdfText.includes("noise cleanup helped cut daily unique Sentry issues from 100–200 to 1–2."),
    "Resume PDF missing approved ASBL 'helped cut' wording",
  );
  assert.ok(
    pdfText.includes(
      "Owned the platform's custom rich-text Markdown editor and built event-creation and role-based access flows in React and Next.js.",
    ),
    "Resume PDF missing approved Aviyel wording",
  );
  assert.ok(
    pdfText.includes("2018 – 2019, Gurgaon, India"),
    "Resume PDF missing 'Gurgaon, India' on earlier experience",
  );
  assertCleanCopy("resume PDF", pdfText);
});

test("/resume CSS gates press transform, defines italic serif fallback, and isolates dark-theme print to white paper", async () => {
  const astroDir = join(distDir, "_astro");
  const cssFiles = (await readdir(astroDir)).filter((f) => f.endsWith(".css"));
  const allCss = (
    await Promise.all(cssFiles.map((f) => readFile(join(astroDir, f), "utf8")))
  ).join("\n");

  assert.doesNotMatch(allCss, /transition\s*:\s*all\b/i, "Built CSS must not use transition: all");
  assert.match(
    allCss,
    /@media\s*\(\s*prefers-reduced-motion\s*:\s*no-preference\s*\)\s*\{[^}]*\.resume__download:active\{transform:scale\(\.?97\)/,
    "Resume download :active scale must be gated behind prefers-reduced-motion: no-preference",
  );
  assert.match(
    allCss,
    /@font-face\{font-family:EB Garamond Italic Fallback;[^}]*font-style:italic/,
    "Built CSS must define italic-matched fallback face for EB Garamond Italic",
  );
  assert.match(
    allCss,
    /\.resume__inline-link--project\{[^}]*display:inline(?:;|})/,
    "Project link must use display:inline so the trailing colon stays attached when wrapped",
  );
  assert.match(
    allCss,
    /@media print\{[^}]*:root\[data-theme\]:has\(\.resume\)[^}]*--color-paper:#fff(?:fff)?/,
    "Print CSS must reset --color-paper to white even when printing from dark theme",
  );

  const designMd = await readFile(join(rootDir, "DESIGN.md"), "utf8");
  assert.doesNotMatch(
    designMd,
    /Resume \(`\/resume`\)[^\n]*58ch/,
    "DESIGN.md Resume section must not document stale 58ch / pre-redesign rules",
  );
});
