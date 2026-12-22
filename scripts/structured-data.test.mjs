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
import { NOW_PAGE, formatNowUpdated } from "../src/data/now.ts";
import { AI_PAGE, formatAiUpdated } from "../src/data/ai.ts";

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

test("formatNowUpdated formats valid YYYY-MM and YYYY-MM-DD dates in UTC and rejects invalid values", () => {
  assert.match(NOW_PAGE.updatedAt, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(formatNowUpdated(NOW_PAGE.updatedAt), "Updated December 2026");
  assert.equal(formatNowUpdated("2026-12"), "Updated December 2026");
  assert.equal(formatNowUpdated("2027-01-15"), "Updated January 2027");
  assert.throws(() => formatNowUpdated("2026-13"));
  assert.throws(() => formatNowUpdated("2026-02-30"));
  assert.throws(() => formatNowUpdated("December 2026"));
});

test("/now keeps same-tab links free of noopener noreferrer and consumes shared --font-devanagari token", () => {
  const nowAstro = readFileSync("src/pages/now/index.astro", "utf8");
  const nowScss = readFileSync("src/pages/now/_now.scss", "utf8");
  const tokensScss = readFileSync("src/styles/v2-tokens.scss", "utf8");

  assert.doesNotMatch(nowAstro, /rel=["'][^"']*(?:noopener|noreferrer)/);
  assert.match(tokensScss, /--font-devanagari:/);
  assert.doesNotMatch(nowScss, /--font-devanagari:/);
  assert.match(nowScss, /var\(--font-devanagari\)/);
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

test("formatAiUpdated formats valid YYYY-MM and YYYY-MM-DD dates in UTC and rejects invalid values", () => {
  assert.match(AI_PAGE.updatedAt, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(formatAiUpdated(AI_PAGE.updatedAt), "Updated December 2026");
  assert.equal(formatAiUpdated("2026-12"), "Updated December 2026");
  assert.equal(formatAiUpdated("2027-01-15"), "Updated January 2027");
  assert.throws(() => formatAiUpdated("2026-13"));
  assert.throws(() => formatAiUpdated("2026-02-30"));
  assert.throws(() => formatAiUpdated("December 2026"));
});

test("/ai stays wired across /about, sitemap, llms.txt, and CSS constraints", () => {
  const aiAstro = readFileSync("src/pages/ai/index.astro", "utf8");
  const aiScss = readFileSync("src/pages/ai/_ai.scss", "utf8");
  const aboutAstro = readFileSync("src/pages/about/index.astro", "utf8");
  const sitemapTs = readFileSync("src/pages/sitemap.xml.ts", "utf8");
  const llmsTxt = readFileSync("public/llms.txt", "utf8");

  assert.doesNotMatch(JSON.stringify(AI_PAGE), /\u2014/);
  assert.match(aiAstro, /path="\/ai"/);
  assert.match(aiScss, /max-inline-size:\s*52ch/);
  assert.match(aboutAstro, /href="\/ai"/);
  assert.match(sitemapTs, /"\/ai"/);
  assert.match(llmsTxt, /https:\/\/ritikpatni\.me\/ai\b/);
});
