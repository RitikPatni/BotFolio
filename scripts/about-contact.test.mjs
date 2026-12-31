import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";

const rootDir = process.cwd();
const distDir = join(rootDir, "dist");

const stripTags = (html) =>
  html
    .replace(/<script\b[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&rsquo;|&#39;/g, "'")
    .replace(/&ldquo;|&rdquo;|&quot;/g, '"')
    .replace(/&rarr;/g, "→")
    .replace(/&darr;/g, "↓")
    .replace(/&copy;/g, "©")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();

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

const EM_DASH = "\u2014";
const PHONE_RE = new RegExp(["t", "e", "l:"].join("") + "|\\x2b91|\\b\\d{10}\\b", "i");

const assertCopyHygiene = (route, text, rawHtml) => {
  assert.ok(!text.includes(EM_DASH), `${route}: copy must not contain em dashes`);
  assert.ok(!text.includes("\u00b7"), `${route}: copy must not contain middot separators`);
  assert.doesNotMatch(text, /\bopen to work\b/i, `${route}: must not contain 'open to work'`);
  assert.doesNotMatch(rawHtml, PHONE_RE, `${route}: must not contain phone numbers`);
  assert.doesNotMatch(rawHtml, /doop\.design/i, `${route}: must not reference doop.design CDN`);

  const emails = rawHtml.match(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi) ?? [];
  for (const email of emails) {
    assert.equal(
      email.toLowerCase(),
      "hi@ritikpatni.me",
      `${route}: unexpected email address ${email}`,
    );
  }
};

test("/contact is a real indexed page in the sitemap with no redirect", async () => {
  const contactPath = join(distDir, "contact.html");
  assert.ok(existsSync(contactPath), "Expected built dist/contact.html");
  const html = await readFile(contactPath, "utf8");
  const mainHtml = html.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i)?.[1] ?? "";
  const footerHtml = html.match(/<footer\b[^>]*>([\s\S]*?)<\/footer>/i)?.[1] ?? "";
  const mainText = stripTags(mainHtml);

  assert.doesNotMatch(html, /http-equiv=["']refresh["']/i, "/contact must not have meta refresh redirect");
  assert.doesNotMatch(html, /window\.location\.replace/i, "/contact must not redirect via script");
  assert.doesNotMatch(html, /content=["'][^"']*noindex/i, "/contact must not be noindex");
  assert.match(
    html,
    /<link\b[^>]*rel=["']canonical["'][^>]*href=["']https:\/\/ritikpatni\.me\/contact["']/i,
    "/contact canonical must point to https://ritikpatni.me/contact",
  );

  assert.match(mainHtml, /<h1\b[^>]*>\s*Contact\s*<\/h1>/i, "/contact must have h1 Contact");
  assert.match(mainHtml, /<h2\b[^>]*>\s*Profiles\s*<\/h2>/i, "/contact must have h2 Profiles");
  assert.ok(
    mainText.includes("For product work, visual projects, CSS craft, or a quick note."),
    "/contact must include approved lead copy",
  );
  assert.ok(mainHtml.includes("<!--email_off-->"), "/contact must keep <!--email_off--> wrapper");
  assert.ok(mainHtml.includes("<!--/email_off-->"), "/contact must keep <!--/email_off--> wrapper");
  assert.match(mainHtml, /href=["']mailto:hi@ritikpatni\.me["']/i, "/contact must link to mailto:hi@ritikpatni.me");
  assert.match(mainHtml, /data-copy-email=["']hi@ritikpatni\.me["']/i, "/contact must include Copy button");
  assert.match(mainHtml, /href=["']\/about["']/i, "/contact must link to /about");
  assert.ok(
    mainText.includes("Who I am, what I build and what I photograph."),
    "/contact must include approved About row description",
  );

  for (const profile of ["GitHub", "LinkedIn", "Instagram", "CSSBattle", "Goodreads"]) {
    assert.ok(mainText.includes(profile), `/contact missing profile ${profile}`);
  }

  assert.ok(
    !footerHtml.includes("band-contact__upper"),
    "/contact footer must not repeat the contact block",
  );

  const sitemap = await readFile(join(distDir, "sitemap.xml"), "utf8");
  assert.ok(
    sitemap.includes("<loc>https://ritikpatni.me/contact</loc>"),
    "sitemap.xml must include https://ritikpatni.me/contact",
  );

  assertA11yBasics("/contact", html);
  assertCopyHygiene("/contact", mainText, html);
});

test("/about renders approved bio, untouched headshot, 'On this site', and single contact band", async () => {
  const aboutPath = join(distDir, "about.html");
  assert.ok(existsSync(aboutPath), "Expected built dist/about.html");
  const html = await readFile(aboutPath, "utf8");
  const mainHtml = html.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i)?.[1] ?? "";
  const footerHtml = html.match(/<footer\b[^>]*>([\s\S]*?)<\/footer>/i)?.[1] ?? "";
  const mainText = stripTags(mainHtml);

  assert.match(
    mainHtml,
    /<p\b[^>]*class=["'][^"']*\babout-top__eyebrow\b[^"']*["'][^>]*>\s*About\s*<\/p>/i,
    "L17: /about must keep its eyebrow label intact",
  );
  assert.ok(
    mainText.includes(
      "I'm Ritik Patni, a frontend developer who cares about design, accessibility and speed. I also photograph wildlife.",
    ),
    "L18: /about must use 'frontend' in approved lead",
  );
  assert.doesNotMatch(
    mainText,
    /\bfront-end\b/i,
    "L18: /about must not contain hyphenated 'front-end'",
  );
  assert.match(
    html,
    /<meta\b[^>]*name=["']description["'][^>]*content=["']I'm Ritik Patni, a frontend developer who cares about design, accessibility and speed\. I also photograph wildlife\.["']/i,
    "L18: /about meta description must use 'frontend'",
  );
  assert.match(
    html,
    /<meta\b[^>]*property=["']og:description["'][^>]*content=["']I'm Ritik Patni, a frontend developer who cares about design, accessibility and speed\. I also photograph wildlife\.["']/i,
    "L18: /about og:description must use 'frontend'",
  );
  assert.ok(
    mainText.includes(
      "I've built websites and email workflows, started projects from scratch, and kept older systems running while shipping new features. I like making the developer's day easier with tooling and automation.",
    ),
    "/about missing approved bio paragraph 1",
  );
  assert.ok(
    mainText.includes(
      "Away from code, I photograph wildlife and small things up close. This site holds both: what I build and what I see in the field.",
    ),
    "/about missing approved bio paragraph 2",
  );
  assert.ok(!mainText.includes("Current lens"), "/about must not keep old 'Current lens' section");

  assert.match(mainHtml, /<h2\b[^>]*>\s*On this site\s*<\/h2>/i, "/about must have h2 'On this site'");
  for (const [href, label, desc] of [
    ["/resume", "Resume", "Experience, skills and PDF."],
    ["/uses", "Uses", "Hardware, software and camera gear."],
    ["/now", "Now", "What I am focused on right now."],
    ["/ai", "AI", "How I use AI, and where I stop."],
    ["/colophon", "Colophon", "How this site is made."],
    ["/socials", "Socials", "Where else to find me."],
  ]) {
    assert.match(mainHtml, new RegExp(`href=["']${href}["']`, "i"), `/about missing link ${href}`);
    assert.ok(mainText.includes(label), `/about missing label ${label}`);
    assert.ok(mainText.includes(desc), `/about missing description "${desc}"`);
  }

  // Headshot img exists, points to local built asset identical to source file
  const imgMatch = mainHtml.match(/<img\b[^>]*class=["'][^"']*\bheadshot-plate__img\b[^"']*["'][^>]*>/i);
  assert.ok(imgMatch, "/about must render headshot image");
  const srcMatch = imgMatch[0].match(/\bsrc=["']([^"']+)["']/i);
  assert.ok(srcMatch, "Headshot img must have src");
  assert.ok(!/^https?:\/\//i.test(srcMatch[1]), `Headshot src must be local, got ${srcMatch[1]}`);
  const builtHeadshotPath = join(distDir, srcMatch[1].replace(/^\//, ""));
  assert.ok(existsSync(builtHeadshotPath), `Built headshot file missing: ${builtHeadshotPath}`);
  const [sourceBytes, builtBytes] = await Promise.all([
    readFile(join(rootDir, "src/pages/about/_headshot.jpg")),
    readFile(builtHeadshotPath),
  ]);
  assert.ok(sourceBytes.equals(builtBytes), "Built headshot must match source file byte-for-byte");

  // Single contact band with #connect anchor, email_off, Copy button, and compact footer
  assert.match(mainHtml, /\bid=["']connect["']/i, "/about must preserve #connect anchor");
  assert.ok(mainHtml.includes("<!--email_off-->"), "/about must keep <!--email_off--> wrapper");
  assert.ok(mainHtml.includes("<!--/email_off-->"), "/about must keep <!--/email_off--> wrapper");
  assert.match(mainHtml, /data-copy-email=["']hi@ritikpatni\.me["']/i, "/about must include Copy button");
  assert.ok(
    !footerHtml.includes("band-contact__upper"),
    "/about footer must not repeat the contact block",
  );

  assertA11yBasics("/about", html);
  assertCopyHygiene("/about", mainText, html);
});

test("Copy button press scale is gated behind prefers-reduced-motion: no-preference and hidden in print", async () => {
  const astroDir = join(distDir, "_astro");
  const cssFiles = (await readdir(astroDir)).filter((f) => f.endsWith(".css"));
  const allCss = (
    await Promise.all(cssFiles.map((f) => readFile(join(astroDir, f), "utf8")))
  ).join("\n");

  assert.match(
    allCss,
    /@media\s*\(\s*prefers-reduced-motion\s*:\s*no-preference\s*\)\s*\{[^}]*\.email-copy__button:active\{transform:scale\(\.?97\)/,
    "Copy button :active scale must only apply under prefers-reduced-motion: no-preference",
  );
  assert.doesNotMatch(
    allCss,
    /(?:^|\}):root:not\(\[data-input-modality=keyboard\]\)\s*\.email-copy__button:active\{transform:scale/,
    "Copy button :active scale must not sit outside prefers-reduced-motion: no-preference",
  );
  assert.match(
    allCss,
    /@media print\{[^}]*\.email-copy\{display:none/,
    "Copy button must be hidden in print media",
  );

  // Confirm single shared EmailCopyButton component (no second copy of clipboard logic in ConnectBand)
  const connectBandSrc = await readFile(join(rootDir, "src/components/ConnectBand.astro"), "utf8");
  assert.doesNotMatch(
    connectBandSrc,
    /navigator\.clipboard/,
    "ConnectBand.astro must reuse EmailCopyButton instead of duplicating clipboard logic",
  );
});

test("italic fallback uses italic local faces without duplication, mobile rule reserves 16px, and stale .about__card is gone", async () => {
  const astroDir = join(distDir, "_astro");
  const cssFiles = (await readdir(astroDir)).filter((f) => f.endsWith(".css"));
  const allCss = (
    await Promise.all(cssFiles.map((f) => readFile(join(astroDir, f), "utf8")))
  ).join("\n");

  const fallbackFaces = [
    ...allCss.matchAll(/@font-face\{[^}]*font-family:["']?EB Garamond Italic Fallback["']?[^}]*\}/g),
  ];
  assert.equal(fallbackFaces.length, 1, `Expected 1 shared EB Garamond Italic Fallback @font-face, got ${fallbackFaces.length}`);
  assert.match(
    fallbackFaces[0][0],
    /local\(["']?Georgia Italic["']?\)/i,
    "EB Garamond Italic Fallback must reference italic local face so email never flashes upright",
  );
  assert.match(
    allCss,
    /\.connect-band__rule--mobile\{[^}]*block-size:16px/,
    "Mobile contact divider must reserve 16px block-size to match approved frames",
  );
  assert.doesNotMatch(allCss, /\.about__card\b/, "Unused .about__card selector must be removed");
});

const APPROVED_PRONUNCIATION_SHA256 =
  "86b540831a704bd6cddf39ef6074515111f0a074335892597e312991d4967373";

test("/about ships approved Hear my name control with exact unmodified audio asset and no-JS/a11y/print guards", async () => {
  const aboutPath = join(distDir, "about.html");
  const html = await readFile(aboutPath, "utf8");
  const mainHtml = html.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i)?.[1] ?? "";

  // Source audio file matches approved SHA-256 exactly
  const sourceAudioBytes = await readFile(join(rootDir, "src/pages/about/_pronunciation.mp3"));
  const sourceHash = createHash("sha256").update(sourceAudioBytes).digest("hex");
  assert.equal(
    sourceHash,
    APPROVED_PRONUNCIATION_SHA256,
    "src/pages/about/_pronunciation.mp3 must match the approved SHA-256 exactly",
  );

  // Native accessible button hidden pre-JS, placed beside name with polite live status
  const btnMatch = mainHtml.match(/<button\b[^>]*\bdata-name-audio-btn\b[^>]*>[\s\S]*?<\/button>/i);
  assert.ok(btnMatch, "/about must render the native Hear my name button");
  assert.match(btnMatch[0], /\btype=["']button["']/i, "Hear my name button must have type='button'");
  assert.match(btnMatch[0], /\bhidden\b/i, "Hear my name button must be hidden in static HTML for no-JS fallback");
  assert.match(
    btnMatch[0],
    /\baria-label=["']Hear my name: Ritik Patni["']/i,
    "Hear my name button must expose WCAG 2.5.3 Label-in-Name accessible name",
  );
  assert.equal(
    stripTags(btnMatch[0]),
    "Hear my name",
    "Hear my name button visible label must be 'Hear my name'",
  );
  assert.doesNotMatch(btnMatch[0], /\baria-pressed=/i, "Hear my name button must not use aria-pressed");

  // Permanently-mounted polite live region
  assert.match(
    mainHtml,
    /<span\b[^>]*\brole=["']status["'][^>]*\baria-live=["']polite["'][^>]*\baria-atomic=["']true["'][^>]*\bdata-name-audio-status\b/i,
    "/about must mount a polite atomic status live region for pronunciation feedback",
  );

  // Audio element uses preload="none", no autoplay, and points to exact built asset matching SHA-256
  const audioMatch = mainHtml.match(/<audio\b[^>]*\bdata-name-audio-el\b[^>]*>/i);
  assert.ok(audioMatch, "/about must include the pronunciation <audio> element");
  assert.match(audioMatch[0], /\bpreload=["']none["']/i, "Pronunciation <audio> must set preload='none'");
  assert.doesNotMatch(audioMatch[0], /\bautoplay\b/i, "Pronunciation <audio> must never autoplay");
  const audioSrc = audioMatch[0].match(/\bsrc=["']([^"']+)["']/i)?.[1];
  assert.ok(audioSrc && !/^https?:\/\//i.test(audioSrc) && !audioSrc.startsWith("data:"), `Pronunciation audio src must be a local built asset, got ${audioSrc}`);
  const builtAudioPath = join(distDir, audioSrc.replace(/^\//, ""));
  assert.ok(existsSync(builtAudioPath), `Built audio file missing: ${builtAudioPath}`);
  const builtAudioBytes = await readFile(builtAudioPath);
  const builtHash = createHash("sha256").update(builtAudioBytes).digest("hex");
  assert.equal(
    builtHash,
    APPROVED_PRONUNCIATION_SHA256,
    "Built pronunciation audio must match approved SHA-256 byte-for-byte",
  );

  // Ensure no other mp3/reference voice note exists in dist
  const astroFiles = await readdir(join(distDir, "_astro"));
  const mp3Files = astroFiles.filter((f) => f.endsWith(".mp3"));
  assert.equal(mp3Files.length, 1, `Expected exactly 1 built mp3 asset, found ${mp3Files.join(", ")}`);

  // Inline heading text must keep whitespace after "Patni," without relying on tag-boundary replacement
  const h1Match = mainHtml.match(/<h1\b[^>]*\bid=["']about-heading["'][^>]*>([\s\S]*?)<\/h1>/i);
  assert.ok(h1Match, "/about must render <h1 id='about-heading'>");
  const inlineHeadingText = h1Match[1]
    .replace(/<span\b[^>]*\baria-hidden=["']true["'][^>]*>[\s\S]*?<\/span>/gi, "")
    .replace(/<[^>]+>/g, "")
    .replace(/&rsquo;|&#39;/g, "'")
    .replace(/\s+/g, " ")
    .trim();
  assert.equal(
    inlineHeadingText,
    "I'm Ritik Patni, a frontend developer who cares about design, accessibility and speed. I also photograph wildlife.",
    "/about <h1> inline text must preserve the space after 'Patni,' when tags are stripped directly",
  );

  // CSS guards: press scale gated behind prefers-reduced-motion: no-preference, no-JS :has() gating, print hide,
  // non-anchor 200% zoom fallback container guard, and em-based anchor slot stacking container query
  const astroDir = join(distDir, "_astro");
  const cssFiles = (await readdir(astroDir)).filter((f) => f.endsWith(".css"));
  const allCss = (
    await Promise.all(cssFiles.map((f) => readFile(join(astroDir, f), "utf8")))
  ).join("\n");

  assert.match(
    allCss,
    /@media\s*\(\s*prefers-reduced-motion\s*:\s*no-preference\s*\)\s*\{[^}]*\.name-audio__btn:active\{transform:scale\(\.?97\)/,
    "Hear my name :active scale must be gated behind prefers-reduced-motion: no-preference",
  );
  assert.match(
    allCss,
    /@media print\{[^}]*\.name-audio\b/,
    "Hear my name control must be hidden in print media",
  );
  assert.match(
    allCss,
    /\.about-top__lead-group:has\(\.name-audio__btn:not\(\[hidden\]\)\)/,
    "About heading slot must gate on :has(.name-audio__btn:not([hidden])) for no-JS fallback",
  );
  assert.match(
    allCss,
    /@container\s*\(\s*(?:max-width\s*:\s*10\.75em|width\s*<=\s*10\.75em)\s*\)\s*\{[\s\S]*?\.about-top__name-clause\{[^}]*max-inline-size\s*:\s*8ch[\s\S]*?\.about-top__pronounce\{[^}]*inset-block-start\s*:\s*calc\(\s*2\s*\*\s*var\(--about-lead-size\)\s*\*\s*var\(--about-lead-lh\)\s*\+\s*0?\.625rem\s*\)/,
    "Non-anchor fallback must include @container (max-width: 10.75em) 2-line offset guard for 200% text zoom",
  );
  assert.match(
    allCss,
    /@container\s*\(\s*(?:max-width\s*:\s*21em|width\s*<=\s*21em)\s*\)\s*\{[^}]*\.about-top__slot\{[^}]*display\s*:\s*block/,
    "Anchor-positioned slot must stack using @container (max-width: 21em)",
  );
});
