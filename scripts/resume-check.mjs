import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { join, relative } from "node:path";
import process from "node:process";
import { promisify } from "node:util";
import {
  RESUME_LOCK_PATH,
  RESUME_OG_DIST_PATH,
  RESUME_PDF_DIST_PATH,
  RESUME_PDF_PUBLIC_PATH,
  computeResumeInputsSha256,
  sha256File,
} from "./lib/resume-inputs.mjs";
import { findResumeGuardViolations } from "../src/utils/resume-guard.ts";

const execFileAsync = promisify(execFile);
const rootDir = process.cwd();
const distDir = join(rootDir, "dist");
const resumeSourcePath =
  process.env.RESUME_SOURCE_PATH ||
  join(rootDir, "src/content/resume/resume.md");
const failures = [];

async function walk(directory, suffix) {
  const entries = await readdir(directory, { withFileTypes: true });
  const results = [];
  for (const entry of entries) {
    const fullPath = join(directory, entry.name);
    if (entry.isDirectory()) results.push(...(await walk(fullPath, suffix)));
    else if (entry.name.endsWith(suffix)) results.push(fullPath);
  }
  return results;
}

async function scanOptionalDenylist(htmlTargets, pdfPath) {
  const denylistPath = process.env.RESUME_PRIVACY_DENYLIST?.trim();
  if (!denylistPath) {
    console.warn(
      "[resume-check] WARNING: RESUME_PRIVACY_DENYLIST is not set; skipping literal denylist scan (expected in CI).",
    );
    return { status: "unset", scannedPdfText: false };
  }

  let content;
  try {
    content = await readFile(denylistPath, "utf8");
  } catch {
    failures.push(
      "RESUME_PRIVACY_DENYLIST is set, but the file is missing or unreadable.",
    );
    return { status: "missing", scannedPdfText: false };
  }

  const entries = content
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((line, idx) => ({ index: idx + 1, value: line.trim().toLowerCase() }))
    .filter((entry) => entry.value.length > 0);

  if (entries.length === 0) {
    failures.push("RESUME_PRIVACY_DENYLIST file is empty.");
    return { status: "empty", scannedPdfText: false };
  }

  const targets = [...htmlTargets];
  let scannedPdfText = false;
  if (existsSync(pdfPath)) {
    try {
      const { stdout } = await execFileAsync("pdftotext", [pdfPath, "-"]);
      scannedPdfText = true;
      targets.push({ name: "PDF text", content: stdout });
    } catch {
      // poppler is optional in browser-free qa:site environments
    }
  }

  for (const target of targets) {
    const haystack = target.content.toLowerCase();
    for (const entry of entries) {
      if (haystack.includes(entry.value)) {
        failures.push(
          `${target.name}: matched privacy denylist entry #${entry.index} (value redacted)`,
        );
      }
    }
  }

  return { status: "loaded", scannedPdfText };
}

async function main() {
  const resumeHtmlPath = join(distDir, "resume.html");
  const publicPdfPath = join(rootDir, RESUME_PDF_PUBLIC_PATH);
  const distPdfPath = join(rootDir, RESUME_PDF_DIST_PATH);
  const lockPath = join(rootDir, RESUME_LOCK_PATH);
  const ogDistPath = join(rootDir, RESUME_OG_DIST_PATH);

  // 1. Hash-lock PDF staleness & integrity check
  if (!existsSync(publicPdfPath)) failures.push(`Missing ${RESUME_PDF_PUBLIC_PATH}`);
  if (!existsSync(distPdfPath)) failures.push(`Missing ${RESUME_PDF_DIST_PATH}`);
  if (!existsSync(lockPath)) failures.push(`Missing ${RESUME_LOCK_PATH}`);

  if (existsSync(publicPdfPath) && existsSync(lockPath)) {
    const lock = JSON.parse(await readFile(lockPath, "utf8"));
    const [inputsSha, pdfSha] = await Promise.all([
      computeResumeInputsSha256(rootDir),
      sha256File(publicPdfPath),
    ]);
    if (lock.inputsSha256 !== inputsSha) {
      failures.push("Resume PDF is stale. Run: npm run build && npm run resume:pdf");
    }
    if (lock.pdfSha256 !== pdfSha) {
      failures.push("Resume PDF hash does not match lock file. Run: npm run build && npm run resume:pdf");
    }
    if (lock.pages !== 1) failures.push(`Resume PDF lock records ${lock.pages} pages, expected 1.`);
    if (existsSync(distPdfPath) && (await sha256File(distPdfPath)) !== pdfSha) {
      failures.push("dist/ritik-patni-resume.pdf differs from public/ritik-patni-resume.pdf.");
    }
  }

  // 2. Built /resume HTML, OG image, sitemap, no nav link, and @page scoping
  if (!existsSync(resumeHtmlPath)) {
    failures.push("Missing dist/resume.html. Run: npm run build");
  } else {
    const html = await readFile(resumeHtmlPath, "utf8");
    if (!/href=["']\/ritik-patni-resume\.pdf["'][^>]*\bdownload\b/i.test(html)) {
      failures.push("dist/resume.html missing Download PDF link with download attribute");
    }
    if (!html.includes("<!--email_off-->")) failures.push("dist/resume.html missing <!--email_off-->");
    if (!html.includes("/og/resume.png")) failures.push("dist/resume.html missing /og/resume.png");

    const expectedTitle = "Ritik Patni, Resume";
    if (!html.includes(`<title>${expectedTitle}</title>`)) {
      failures.push(`dist/resume.html missing <title>${expectedTitle}</title>`);
    }
    if (!new RegExp(`<meta\\b[^>]*property=["']og:title["'][^>]*content=["']${expectedTitle}["']`, "i").test(html)) {
      failures.push(`dist/resume.html missing matching og:title="${expectedTitle}"`);
    }

    const expectedContacts = [
      "https://linkedin.com/in/ritikpatni",
      "https://github.com/RitikPatni",
      "https://ritikpatni.me/blog",
      "mailto:hi@ritikpatni.me",
    ];
    const actualContacts = [...html.matchAll(/<a\b[^>]*class=["'][^"']*\bresume__contact-link\b[^"']*["'][^>]*>/gi)]
      .map((m) => m[0].match(/\bhref=["']([^"']+)["']/i)?.[1] ?? "");
    if (JSON.stringify(actualContacts) !== JSON.stringify(expectedContacts)) {
      failures.push(
        `dist/resume.html contact link order mismatch: got ${JSON.stringify(actualContacts)}, expected ${JSON.stringify(expectedContacts)}`,
      );
    }
  }

  if (!existsSync(ogDistPath)) {
    failures.push(`Missing ${RESUME_OG_DIST_PATH}`);
  } else {
    const og = await readFile(ogDistPath);
    if (og.length < 100 || og[0] !== 0x89 || og[1] !== 0x50 || og[2] !== 0x4e || og[3] !== 0x47) {
      failures.push(`${RESUME_OG_DIST_PATH} is not a valid PNG`);
    }
  }

  const [htmlFiles, cssFiles] = await Promise.all([
    walk(distDir, ".html"),
    walk(distDir, ".css"),
  ]);
  const cssWithAtPage = [];
  for (const cssFile of cssFiles) {
    if (/@page\b/.test(await readFile(cssFile, "utf8"))) {
      cssWithAtPage.push(`/${relative(distDir, cssFile).replaceAll("\\", "/")}`);
    }
  }
  if (cssWithAtPage.length === 0) failures.push("No built stylesheet contains @page rules");

  const htmlTargets = [];
  for (const htmlFile of htmlFiles) {
    const rel = relative(distDir, htmlFile).replaceAll("\\", "/");
    const html = await readFile(htmlFile, "utf8");
    htmlTargets.push({ name: `dist/${rel}`, content: html });
    if (/href=["']\/resume(?:[?#][^"']*)?["']/i.test(html)) {
      failures.push(`dist/${rel}: unexpected nav/internal link to /resume`);
    }
    for (const cssHref of cssWithAtPage) {
      if (html.includes(cssHref) && rel !== "resume.html") {
        failures.push(`@page stylesheet ${cssHref} leaked onto dist/${rel}`);
      }
    }
  }

  const sitemapPath = join(distDir, "sitemap.xml");
  if (!existsSync(sitemapPath) || !(await readFile(sitemapPath, "utf8")).includes("<loc>https://ritikpatni.me/resume</loc>")) {
    failures.push("dist/sitemap.xml is missing https://ritikpatni.me/resume");
  }

  // 3. Raw source scan (including YAML comments) + optional external denylist
  let rawResume = "";
  if (!existsSync(resumeSourcePath)) {
    failures.push("Missing src/content/resume/resume.md");
  } else {
    rawResume = await readFile(resumeSourcePath, "utf8");
    for (const violation of findResumeGuardViolations(rawResume)) {
      failures.push(
        `src/content/resume/resume.md: raw-file guard violation (${violation})`,
      );
    }
    htmlTargets.push({
      name: "src/content/resume/resume.md",
      content: rawResume,
    });
  }

  const denylist = await scanOptionalDenylist(
    htmlTargets,
    existsSync(distPdfPath) ? distPdfPath : publicPdfPath,
  );

  if (failures.length > 0) {
    console.error(JSON.stringify({ ok: false, failures }, null, 2));
    process.exit(1);
  }

  console.log(
    JSON.stringify(
      {
        ok: true,
        checked: "resume hash lock, structure, @page scoping, sitemap, OG, raw-file guard, optional denylist",
        htmlFilesScanned: htmlFiles.length,
        denylistStatus: denylist.status,
        scannedPdfText: denylist.scannedPdfText,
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
