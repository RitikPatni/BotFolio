import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { join, relative } from "node:path";
import process from "node:process";
import { promisify } from "node:util";
import {
  RESUME_LOCK_PATH,
  RESUME_OG_DIST_PATH,
  RESUME_OG_SOURCE_PATH,
  RESUME_PDF_DIST_PATH,
  RESUME_PDF_PUBLIC_PATH,
  RESUME_SOURCE_PATH,
  checkPrivacyPatterns,
  computeResumeInputsSha256,
  loadPrivacyDenylist,
  scanTargetsWithDenylist,
  sha256File,
} from "./lib/resume-inputs.mjs";

const execFileAsync = promisify(execFile);
const rootDir = process.cwd();
const distDir = join(rootDir, "dist");
const failures = [];

async function walk(directory, predicate) {
  const entries = await readdir(directory, { withFileTypes: true });
  const results = [];
  for (const entry of entries) {
    const fullPath = join(directory, entry.name);
    if (entry.isDirectory()) {
      results.push(...(await walk(fullPath, predicate)));
    } else if (predicate(entry.name)) {
      results.push(fullPath);
    }
  }
  return results;
}

function extractArticleText(html) {
  const mainMatch = html.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i);
  if (!mainMatch || !/<article\b[^>]*class="[^"]*\bresume\b[^"]*"/i.test(mainMatch[1])) {
    return null;
  }
  const inner = mainMatch[1]
    .replace(/<script\b[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[\s\S]*?<\/style>/gi, " ");
  const text = inner
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return { rawInner: inner, visibleText: text };
}

async function tryExtractPdfText(pdfPath) {
  try {
    const { stdout } = await execFileAsync("pdftotext", [pdfPath, "-"]);
    return stdout;
  } catch {
    return null;
  }
}

async function main() {
  const resumeHtmlPath = join(distDir, "resume.html");
  const publicPdfPath = join(rootDir, RESUME_PDF_PUBLIC_PATH);
  const distPdfPath = join(rootDir, RESUME_PDF_DIST_PATH);
  const lockPath = join(rootDir, RESUME_LOCK_PATH);
  const ogDistPath = join(rootDir, RESUME_OG_DIST_PATH);

  // 1. Lock + PDF staleness and integrity check (browser-free, no poppler needed)
  if (!existsSync(publicPdfPath)) {
    failures.push(
      `Missing committed PDF at ${RESUME_PDF_PUBLIC_PATH}. Run: npm run build && npm run resume:pdf`,
    );
  }
  if (!existsSync(distPdfPath)) {
    failures.push(
      `Missing built PDF at ${RESUME_PDF_DIST_PATH}. Run: npm run build`,
    );
  }
  if (!existsSync(lockPath)) {
    failures.push(
      `Missing lock file at ${RESUME_LOCK_PATH}. Run: npm run build && npm run resume:pdf`,
    );
  }

  if (existsSync(publicPdfPath) && existsSync(lockPath)) {
    const lock = JSON.parse(await readFile(lockPath, "utf8"));
    const currentInputsSha = await computeResumeInputsSha256(rootDir);
    const currentPdfSha = await sha256File(publicPdfPath);

    if (lock.inputsSha256 !== currentInputsSha) {
      failures.push(
        "Resume PDF is stale. Run: npm run build && npm run resume:pdf",
      );
    }
    if (lock.pdfSha256 !== currentPdfSha) {
      failures.push(
        "Resume PDF hash does not match src/data/resume-pdf.lock.json (was it replaced by hand?). Run: npm run build && npm run resume:pdf",
      );
    }
    if (lock.pages !== 1) {
      failures.push(`Resume PDF lock records ${lock.pages} pages, expected 1.`);
    }

    if (existsSync(distPdfPath)) {
      const distPdfSha = await sha256File(distPdfPath);
      if (distPdfSha !== currentPdfSha) {
        failures.push(
          "dist/ritik-patni-resume.pdf differs from public/ritik-patni-resume.pdf. Run: npm run build",
        );
      }
    }
  }

  // 2. Source & built HTML structure + pattern privacy checks
  const resumeSource = await readFile(join(rootDir, RESUME_SOURCE_PATH), "utf8");
  failures.push(...checkPrivacyPatterns(resumeSource, RESUME_SOURCE_PATH));

  if (!existsSync(resumeHtmlPath)) {
    failures.push("Missing dist/resume.html. Run: npm run build");
  } else {
    const resumeHtml = await readFile(resumeHtmlPath, "utf8");
    const extracted = extractArticleText(resumeHtml);
    if (!extracted) {
      failures.push("dist/resume.html is missing <article class=\"resume\">");
    } else {
      failures.push(
        ...checkPrivacyPatterns(extracted.visibleText, "dist/resume.html"),
      );
      if (/href=["']tel:/i.test(extracted.rawInner)) {
        failures.push("dist/resume.html contains a tel: link");
      }
      if (!/href=["']\/ritik-patni-resume\.pdf["'][^>]*\bdownload\b/i.test(extracted.rawInner)) {
        failures.push(
          "dist/resume.html is missing the Download PDF link with download attribute",
        );
      }

      const h2Texts = [...extracted.rawInner.matchAll(/<h2\b[^>]*>([\s\S]*?)<\/h2>/gi)].map(
        (m) => m[1].replace(/<[^>]+>/g, "").trim(),
      );
      const expectedSections = [
        "Summary",
        "Skills",
        "Experience",
        "Earlier experience",
        "Projects",
      ];
      if (JSON.stringify(h2Texts) !== JSON.stringify(expectedSections)) {
        failures.push(
          `dist/resume.html section headings mismatch: got ${JSON.stringify(h2Texts)}, expected ${JSON.stringify(expectedSections)}`,
        );
      }
    }

    if (!resumeHtml.includes("<!--email_off-->")) {
      failures.push("dist/resume.html is missing Cloudflare <!--email_off--> guard");
    }
    if (!resumeHtml.includes("/og/resume.png")) {
      failures.push("dist/resume.html is missing /og/resume.png metadata");
    }
  }

  // 3. OG image exists and is non-empty PNG
  if (!existsSync(ogDistPath)) {
    failures.push(`Missing generated OG image at ${RESUME_OG_DIST_PATH}`);
  } else {
    const ogBytes = await readFile(ogDistPath);
    const isPng =
      ogBytes.length > 100 &&
      ogBytes[0] === 0x89 &&
      ogBytes[1] === 0x50 &&
      ogBytes[2] === 0x4e &&
      ogBytes[3] === 0x47;
    if (!isPng) {
      failures.push(`${RESUME_OG_DIST_PATH} is not a valid PNG image`);
    }
  }

  // 4. Site-wide HTML checks: no nav link to /resume, @page contained to /resume, and denylist scan
  const htmlFiles = await walk(distDir, (name) => name.endsWith(".html"));
  const cssFiles = await walk(distDir, (name) => name.endsWith(".css"));

  const cssWithAtPage = [];
  for (const cssFile of cssFiles) {
    const css = await readFile(cssFile, "utf8");
    if (/@page\b/.test(css)) {
      cssWithAtPage.push(`/${relative(distDir, cssFile).replaceAll("\\", "/")}`);
    }
  }
  if (cssWithAtPage.length === 0) {
    failures.push("No built stylesheet contains @page rules for /resume print layout");
  }

  const htmlTargets = [];
  for (const htmlFile of htmlFiles) {
    const rel = relative(distDir, htmlFile).replaceAll("\\", "/");
    const html = await readFile(htmlFile, "utf8");
    htmlTargets.push({ name: `dist/${rel}`, content: html });

    if (/href=["']\/resume(?:[?#][^"']*)?["']/i.test(html)) {
      failures.push(`dist/${rel}: unexpected internal link to /resume`);
    }

    for (const cssHref of cssWithAtPage) {
      if (html.includes(cssHref) && rel !== "resume.html") {
        failures.push(
          `@page stylesheet ${cssHref} leaked onto non-resume route dist/${rel}`,
        );
      }
    }
  }

  // 5. Sitemap includes /resume
  const sitemapPath = join(distDir, "sitemap.xml");
  if (!existsSync(sitemapPath)) {
    failures.push("Missing dist/sitemap.xml");
  } else {
    const sitemap = await readFile(sitemapPath, "utf8");
    if (!sitemap.includes("<loc>https://ritikpatni.me/resume</loc>")) {
      failures.push("dist/sitemap.xml is missing https://ritikpatni.me/resume");
    }
  }

  // 6. External runtime privacy denylist (HTML, PDF text when poppler exists, OG card)
  const denylist = await loadPrivacyDenylist();
  let denylistStatus = denylist.status;
  let scannedPdfText = false;

  if (denylist.status === "unset") {
    console.warn(
      "[resume-check] WARNING: RESUME_PRIVACY_DENYLIST is not set; skipping literal denylist scan (expected in CI).",
    );
  } else if (denylist.status === "missing") {
    console.warn(
      "[resume-check] WARNING: privacy denylist file not found; skipping literal denylist scan (expected in CI).",
    );
  } else if (denylist.status === "empty") {
    failures.push("Privacy denylist file exists but contains no entries.");
  } else {
    const scanTargets = [...htmlTargets];

    if (existsSync(join(rootDir, RESUME_OG_SOURCE_PATH))) {
      scanTargets.push({
        name: RESUME_OG_SOURCE_PATH,
        content: await readFile(join(rootDir, RESUME_OG_SOURCE_PATH), "utf8"),
      });
    }
    if (existsSync(ogDistPath)) {
      const ogRaw = (await readFile(ogDistPath)).toString("latin1");
      scanTargets.push({ name: RESUME_OG_DIST_PATH, content: ogRaw });
    }
    scanTargets.push({ name: RESUME_SOURCE_PATH, content: resumeSource });

    const pdfToScan = existsSync(distPdfPath) ? distPdfPath : publicPdfPath;
    if (existsSync(pdfToScan)) {
      const pdfText = await tryExtractPdfText(pdfToScan);
      if (pdfText !== null) {
        scannedPdfText = true;
        scanTargets.push({ name: "PDF text", content: pdfText });
      }
    }

    failures.push(...scanTargetsWithDenylist(scanTargets, denylist));
  }

  if (failures.length > 0) {
    console.error(JSON.stringify({ ok: false, failures }, null, 2));
    process.exit(1);
  }

  console.log(
    JSON.stringify(
      {
        ok: true,
        checked: "resume staleness, structure, privacy patterns, @page scoping, sitemap, OG",
        htmlFilesScanned: htmlFiles.length,
        denylistStatus,
        scannedPdfText,
      },
      null,
      2,
    ),
  );
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
