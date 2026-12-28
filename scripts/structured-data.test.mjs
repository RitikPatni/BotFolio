import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { SITE_CONFIG } from "../src/config/site.ts";
import {
  buildBlogPosting,
  buildSiteGraph,
  buildWebPage,
  serializeJsonLd,
} from "../src/utils/structuredData.ts";
import { NOW_PAGE } from "../src/data/now.ts";
import { AI_PAGE } from "../src/data/ai.ts";
import { COLOPHON_PAGE } from "../src/data/colophon.ts";
import { SOCIALS_PAGE, SOCIALS_ROWS, buildSocialsRows } from "../src/data/socials.ts";
import { formatUpdatedDate } from "../src/utils/date.ts";

const SITE = "https://ritikpatni.me";
const PERSON_ID = `${SITE}/#person`;
const WEBSITE_ID = `${SITE}/#website`;

const posting = (overrides = {}) =>
  buildBlogPosting({
    site: new URL(SITE),
    path: "/blog/example",
    image: "/og/blog/example.png?v=abcd1234",
    title: "Example",
    description: "Short description",
    date: new Date("2021-06-03"),
    tags: ["frontend"],
    ...overrides,
  });

test("site graph has exactly the public Person and WebSite fields", () => {
  assert.deepEqual(buildSiteGraph(new URL(SITE)), {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Person",
        "@id": PERSON_ID,
        name: "Ritik Patni",
        url: SITE,
        jobTitle: "Senior Frontend Engineer",
        sameAs: [
          "https://github.com/RitikPatni",
          "https://www.linkedin.com/in/ritikpatni/",
          "https://www.instagram.com/ritikpatni_/",
          "https://cssbattle.dev/player/yJin3lFzHMfkagr5R9DXYf336Jr1",
          "https://www.goodreads.com/user/show/87703289-ritik-patni",
        ],
      },
      {
        "@type": "WebSite",
        "@id": WEBSITE_ID,
        url: SITE,
        name: "Ritik Patni",
        author: { "@id": PERSON_ID },
        inLanguage: "en",
      },
    ],
  });
});

test("no email or phone reaches the output, though the config holds a mailto link", () => {
  assert.ok(SITE_CONFIG.socials.some(({ href }) => href.startsWith("mailto:")));
  SITE_CONFIG.socials.push({ label: "Phone", href: "tel:+910000000000", icon: "x", iconSource: "iconsvg.xyz" });
  try {
    const json = serializeJsonLd([
      buildSiteGraph(SITE),
      posting(),
      buildWebPage({
        site: SITE,
        path: "/now",
        title: NOW_PAGE.title,
        description: NOW_PAGE.lead,
        dateModified: NOW_PAGE.updatedAt,
      }),
      buildWebPage({
        site: SITE,
        path: "/ai",
        title: AI_PAGE.title,
        description: AI_PAGE.lead,
        dateModified: AI_PAGE.updatedAt,
      }),
      buildWebPage({
        site: SITE,
        path: "/colophon",
        title: COLOPHON_PAGE.title,
        description: COLOPHON_PAGE.lead,
        dateModified: COLOPHON_PAGE.updatedAt,
      }),
      buildWebPage({
        site: SITE,
        path: "/socials",
        title: SOCIALS_PAGE.title,
        description: SOCIALS_PAGE.lead,
      }),
    ]);
    assert.doesNotMatch(json, /mailto:|tel:|\+91|[\w.+-]+@[\w-]+\.\w/i);
    assert.doesNotMatch(json, /"(email|telephone|address|contactPoint|birthDate)"/);
  } finally {
    SITE_CONFIG.socials.pop();
  }
});

test("a post without updated uses its publish day for both dates", () => {
  const data = posting();
  assert.equal(data.datePublished, "2021-06-03");
  assert.equal(data.dateModified, "2021-06-03");
});

test("a post with updated sets dateModified, as a UTC calendar day", () => {
  const data = posting({ updated: new Date("2026-12-20T23:30:00-05:00") });
  assert.equal(data.datePublished, "2021-06-03");
  assert.equal(data.dateModified, "2026-12-21");
});

test("keywords follow the tags and are left out when there are none", () => {
  assert.equal("keywords" in posting({ tags: [] }), false);
  assert.deepEqual(posting({ tags: ["ai"] }).keywords, ["ai"]);
  assert.deepEqual(posting({ tags: ["obsidian", "frontend"] }).keywords, ["obsidian", "frontend"]);
});

test("a post's urls are absolute and its author is the site's Person", () => {
  const data = posting();
  assert.equal(data.url, `${SITE}/blog/example`);
  assert.equal(data["@id"], `${SITE}/blog/example#blogposting`);
  assert.deepEqual(data.mainEntityOfPage, { "@type": "WebPage", "@id": data.url });
  assert.equal(data.image, `${SITE}/og/blog/example.png?v=abcd1234`);
  assert.deepEqual(data.author, { "@type": "Person", "@id": PERSON_ID, name: "Ritik Patni", url: SITE });
});

test("serialized text cannot leave the script and parses back unchanged", () => {
  const data = posting({
    title: "</script><script>alert(1)</script> <!-- Q&A \u2028 \u2029 \"quoted\" \\",
    description: "a < b && b > c",
  });
  const json = serializeJsonLd(data);
  assert.doesNotMatch(json, /[<>&\u2028\u2029]/);
  assert.match(json, /\\u003c\/script\\u003e/);
  assert.deepEqual(JSON.parse(json), data);
});

test("buildWebPage produces a schema.org WebPage tied to the site and Person", () => {
  const data = buildWebPage({
    site: new URL(SITE),
    path: "/now",
    title: NOW_PAGE.title,
    description: NOW_PAGE.lead,
    dateModified: NOW_PAGE.updatedAt,
  });
  assert.deepEqual(data, {
    "@context": "https://schema.org",
    "@type": "WebPage",
    "@id": `${SITE}/now#webpage`,
    url: `${SITE}/now`,
    name: "Now",
    description: "What I am focused on right now, from Hyderabad.",
    isPartOf: { "@id": WEBSITE_ID },
    about: { "@id": PERSON_ID },
    author: {
      "@type": "Person",
      "@id": PERSON_ID,
      name: "Ritik Patni",
      url: SITE,
    },
    dateModified: "2026-12-22",
    inLanguage: "en",
  });
});

test("buildWebPage omits dateModified when not provided", () => {
  const data = buildWebPage({
    site: SITE,
    path: "/now",
    title: "Now",
    description: "Short description",
  });
  assert.equal("dateModified" in data, false);
});

test("formatUpdatedDate formats valid YYYY-MM-DD dates in UTC as 'Updated DD Mon YYYY' and rejects invalid values", () => {
  assert.match(NOW_PAGE.updatedAt, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(formatUpdatedDate(NOW_PAGE.updatedAt), "Updated 22 Dec 2026");
  assert.equal(formatUpdatedDate("2027-01-15"), "Updated 15 Jan 2027");
  assert.throws(() => formatUpdatedDate("2026-12"));
  assert.throws(() => formatUpdatedDate("2026-13-01"));
  assert.throws(() => formatUpdatedDate("2026-02-30"));
  assert.throws(() => formatUpdatedDate("December 2026"));
});

test("/now keeps same-tab links free of noopener noreferrer and consumes shared --font-deva token", () => {
  const nowAstro = readFileSync("src/pages/now/index.astro", "utf8");
  const smallPagesScss = readFileSync("src/styles/_small-pages.scss", "utf8");
  const tokensScss = readFileSync("src/styles/v2-tokens.scss", "utf8");

  assert.doesNotMatch(nowAstro, /rel=["'][^"']*(?:noopener|noreferrer)/);
  assert.match(tokensScss, /--font-deva:/);
  assert.doesNotMatch(smallPagesScss, /--font-deva:/);
  assert.match(smallPagesScss, /var\(--font-deva\)/);
});

test("buildWebPage produces a schema.org WebPage for /ai tied to the site and Person", () => {
  const data = buildWebPage({
    site: new URL(SITE),
    path: "/ai",
    title: AI_PAGE.title,
    description: AI_PAGE.lead,
    dateModified: AI_PAGE.updatedAt,
  });
  assert.deepEqual(data, {
    "@context": "https://schema.org",
    "@type": "WebPage",
    "@id": `${SITE}/ai#webpage`,
    url: `${SITE}/ai`,
    name: "AI",
    description: "How I use AI, and where I stop.",
    isPartOf: { "@id": WEBSITE_ID },
    about: { "@id": PERSON_ID },
    author: {
      "@type": "Person",
      "@id": PERSON_ID,
      name: "Ritik Patni",
      url: SITE,
    },
    dateModified: "2026-12-22",
    inLanguage: "en",
  });
});

test("/ai reuses formatUpdatedDate and stays wired across /about, sitemap, llms.txt, and shared small-page styles", () => {
  const aiAstro = readFileSync("src/pages/ai/index.astro", "utf8");
  const smallPagesScss = readFileSync("src/styles/_small-pages.scss", "utf8");
  const aboutAstro = readFileSync("src/pages/about/index.astro", "utf8");
  const sitemapTs = readFileSync("src/pages/sitemap.xml.ts", "utf8");
  const llmsTxt = readFileSync("public/llms.txt", "utf8");

  assert.match(AI_PAGE.updatedAt, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(formatUpdatedDate(AI_PAGE.updatedAt), "Updated 22 Dec 2026");
  assert.doesNotMatch(JSON.stringify(AI_PAGE), /\u2014/);
  assert.match(aiAstro, /formatUpdatedDate/);
  assert.match(aiAstro, /path="\/ai"/);
  assert.match(smallPagesScss, /max-inline-size:\s*62ch/);
  assert.match(aboutAstro, /href:\s*"\/ai"/);
  assert.match(sitemapTs, /"\/ai"/);
  assert.match(llmsTxt, /https:\/\/ritikpatni\.me\/ai\b/);
});

test("buildWebPage produces a schema.org WebPage for /colophon tied to the site and Person", () => {
  const data = buildWebPage({
    site: new URL(SITE),
    path: "/colophon",
    title: COLOPHON_PAGE.title,
    description: COLOPHON_PAGE.lead,
    dateModified: COLOPHON_PAGE.updatedAt,
  });
  assert.deepEqual(data, {
    "@context": "https://schema.org",
    "@type": "WebPage",
    "@id": `${SITE}/colophon#webpage`,
    url: `${SITE}/colophon`,
    name: "Colophon",
    description: "How this site is made.",
    isPartOf: { "@id": WEBSITE_ID },
    about: { "@id": PERSON_ID },
    author: {
      "@type": "Person",
      "@id": PERSON_ID,
      name: "Ritik Patni",
      url: SITE,
    },
    dateModified: "2026-12-22",
    inLanguage: "en",
  });
});

test("/colophon reuses formatUpdatedDate and stays wired across /about, /ai, sitemap, llms.txt, and shared small-page styles", () => {
  const colophonAstro = readFileSync("src/pages/colophon/index.astro", "utf8");
  const smallPagesScss = readFileSync("src/styles/_small-pages.scss", "utf8");
  const aboutAstro = readFileSync("src/pages/about/index.astro", "utf8");
  const aboutScss = readFileSync("src/pages/about/_about.scss", "utf8");
  const sitemapTs = readFileSync("src/pages/sitemap.xml.ts", "utf8");
  const llmsTxt = readFileSync("public/llms.txt", "utf8");

  assert.match(COLOPHON_PAGE.updatedAt, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(formatUpdatedDate(COLOPHON_PAGE.updatedAt), "Updated 22 Dec 2026");
  assert.doesNotMatch(JSON.stringify(COLOPHON_PAGE), /\u2014/);
  assert.match(colophonAstro, /formatUpdatedDate/);
  assert.match(colophonAstro, /path="\/colophon"/);
  assert.match(smallPagesScss, /max-inline-size:\s*62ch/);
  assert.match(smallPagesScss, /\.sp-inline-link\b/);
  assert.match(aboutAstro, /href:\s*"\/colophon"/);
  assert.match(aboutScss, /\.about-site/);
  assert.match(sitemapTs, /"\/colophon"/);
  assert.match(llmsTxt, /https:\/\/ritikpatni\.me\/colophon\b/);
  assert.ok(
    COLOPHON_PAGE.sections
      .flatMap((section) => section.items)
      .flatMap((item) => (typeof item === "string" ? [] : item))
      .some((segment) => typeof segment !== "string" && segment.type === "link" && segment.href === "/ai" && segment.text === "How I use it"),
  );
});

test("buildWebPage produces a schema.org WebPage for /socials without dateModified", () => {
  const data = buildWebPage({
    site: new URL(SITE),
    path: "/socials",
    title: SOCIALS_PAGE.title,
    description: SOCIALS_PAGE.lead,
  });
  assert.deepEqual(data, {
    "@context": "https://schema.org",
    "@type": "WebPage",
    "@id": `${SITE}/socials#webpage`,
    url: `${SITE}/socials`,
    name: "Socials",
    description: "Where else to find me.",
    isPartOf: { "@id": WEBSITE_ID },
    about: { "@id": PERSON_ID },
    author: {
      "@type": "Person",
      "@id": PERSON_ID,
      name: "Ritik Patni",
      url: SITE,
    },
    inLanguage: "en",
  });
  assert.equal("dateModified" in data, false);
});

test("/socials derives rows from SITE_CONFIG.socials (mapping Goodreads to /library) and stays wired across /about, sitemap, llms.txt, and shared small-page styles", () => {
  const socialsData = readFileSync("src/data/socials.ts", "utf8");
  const socialsAstro = readFileSync("src/pages/socials/index.astro", "utf8");
  const smallPagesScss = readFileSync("src/styles/_small-pages.scss", "utf8");
  const aboutAstro = readFileSync("src/pages/about/index.astro", "utf8");
  const aboutScss = readFileSync("src/pages/about/_about.scss", "utf8");
  const sitemapTs = readFileSync("src/pages/sitemap.xml.ts", "utf8");
  const llmsTxt = readFileSync("public/llms.txt", "utf8");

  assert.equal(SOCIALS_ROWS.length, SITE_CONFIG.socials.length);
  assert.deepEqual(
    SOCIALS_ROWS.map(({ href, icon }) => ({ href, icon })),
    SITE_CONFIG.socials.map(({ href, icon }) => ({
      href: icon === "goodreads" ? "/library" : href,
      icon,
    })),
  );
  assert.equal(SOCIALS_ROWS[0].label, "Email");
  assert.equal(SOCIALS_ROWS[0].detail, SITE_CONFIG.socials[0].label);
  assert.equal(SOCIALS_ROWS[0].isEmail, true);
  assert.equal(SOCIALS_ROWS[0].isInternal, true);
  const libraryRow = SOCIALS_ROWS.find((row) => row.icon === "goodreads");
  assert.ok(libraryRow);
  assert.equal(libraryRow.label, "Library");
  assert.equal(libraryRow.href, "/library");
  assert.equal(libraryRow.isInternal, true);
  assert.doesNotMatch(JSON.stringify({ SOCIALS_PAGE, SOCIALS_ROWS }), /\u2014|readwise|goodreads\.com/i);
  assert.doesNotMatch(socialsData, /https?:\/\/|mailto:/);
  assert.throws(() =>
    buildSocialsRows([
      { label: "Unknown", href: "https://example.com", icon: "unknown", iconSource: "iconsvg.xyz" },
    ]),
  );

  assert.match(socialsAstro, /path="\/socials"/);
  assert.match(socialsAstro, /<!--email_off-->/);
  assert.match(socialsAstro, /<!--\/email_off-->/);
  assert.match(smallPagesScss, /\.sp-row-arrow\b/);
  assert.match(smallPagesScss, /\.sp-inline-link\b/);
  assert.match(aboutAstro, /href:\s*"\/socials"/);
  assert.match(aboutScss, /@container \(max-width:\s*22\.5em\)/);
  assert.match(sitemapTs, /"\/socials"/);
  assert.match(llmsTxt, /https:\/\/ritikpatni\.me\/socials\b/);
});
