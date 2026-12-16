import { execFile } from "node:child_process";
import { accessSync, constants as fsConstants, existsSync, readdirSync } from "node:fs";
import { copyFile, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { homedir, tmpdir } from "node:os";
import { extname, join, normalize, resolve } from "node:path";
import process from "node:process";
import { promisify } from "node:util";
import {
  RESUME_LOCK_PATH,
  RESUME_PDF_PUBLIC_PATH,
  checkPrivacyPatterns,
  computeResumeInputsSha256,
  loadPrivacyDenylist,
  normalizeTextForComparison,
  normalizeUrlForComparison,
  readResumeSource,
  scanTargetsWithDenylist,
  sha256File,
} from "./lib/resume-inputs.mjs";

const execFileAsync = promisify(execFile);
const rootDir = process.cwd();
const distDir = join(rootDir, "dist");
const resumeHtmlPath = join(distDir, "resume.html");
const verifyMode = process.argv.includes("--verify");

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".xml": "application/xml; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".webp": "image/webp",
  ".jpg": "image/jpeg",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".ttf": "font/ttf",
  ".pdf": "application/pdf",
};

function isExecutable(filePath) {
  try {
    accessSync(filePath, fsConstants.X_OK);
    return true;
  } catch {
    return false;
  }
}

async function commandPath(name) {
  try {
    const { stdout } = await execFileAsync("which", [name]);
    const found = stdout.trim().split("\n")[0];
    return found && isExecutable(found) ? found : null;
  } catch {
    return null;
  }
}

async function findChrome() {
  if (process.env.RESUME_CHROME) {
    if (isExecutable(process.env.RESUME_CHROME)) {
      return process.env.RESUME_CHROME;
    }
    throw new Error(
      `RESUME_CHROME is set but not executable: ${process.env.RESUME_CHROME}`,
    );
  }

  for (const candidate of [
    "google-chrome",
    "google-chrome-stable",
    "chromium",
    "chromium-browser",
  ]) {
    const found = await commandPath(candidate);
    if (found) return found;
  }

  const playwrightCache = join(homedir(), ".cache", "ms-playwright");
  if (existsSync(playwrightCache)) {
    const dirs = readdirSync(playwrightCache)
      .filter((name) => name.startsWith("chromium_headless_shell-"))
      .sort((a, b) => {
        const numA = Number.parseInt(a.split("-").pop() ?? "0", 10);
        const numB = Number.parseInt(b.split("-").pop() ?? "0", 10);
        return numB - numA;
      });

    for (const dir of dirs) {
      const base = join(playwrightCache, dir);
      for (const sub of [
        join(base, "chrome-headless-shell-linux64", "chrome-headless-shell"),
        join(base, "chrome-linux", "headless_shell"),
        join(base, "chrome-headless-shell-mac-arm64", "chrome-headless-shell"),
        join(base, "chrome-headless-shell-mac-x64", "chrome-headless-shell"),
      ]) {
        if (isExecutable(sub)) {
          return sub;
        }
      }
    }
  }

  throw new Error(
    "No Chromium binary found. Install google-chrome/chromium, Playwright headless shell, or set RESUME_CHROME.",
  );
}

async function ensurePoppler() {
  for (const bin of ["pdfinfo", "pdffonts", "pdftotext"]) {
    const found = await commandPath(bin);
    if (!found) {
      throw new Error(
        `Missing poppler binary "${bin}". Install poppler-utils and retry.`,
      );
    }
  }
}

function startStaticServer(root) {
  const server = createServer(async (req, res) => {
    try {
      const reqUrl = new URL(req.url || "/", "http://127.0.0.1");
      let pathname = decodeURIComponent(reqUrl.pathname);

      if (pathname === "/resume" || pathname === "/resume/") {
        pathname = "/resume.html";
      } else if (pathname === "/") {
        pathname = "/index.html";
      }

      const safePath = normalize(pathname).replace(/^(\.\.[/\\])+/, "");
      let filePath = resolve(root, `.${safePath}`);
      if (!filePath.startsWith(resolve(root))) {
        res.writeHead(403);
        res.end("Forbidden");
        return;
      }

      if (!existsSync(filePath) && !extname(filePath)) {
        const htmlCandidate = `${filePath}.html`;
        if (existsSync(htmlCandidate)) {
          filePath = htmlCandidate;
        }
      }

      const info = await stat(filePath).catch(() => null);
      if (!info || !info.isFile()) {
        res.writeHead(404);
        res.end("Not found");
        return;
      }

      const data = await readFile(filePath);
      const mime =
        MIME_TYPES[extname(filePath).toLowerCase()] ??
        "application/octet-stream";
      res.writeHead(200, { "Content-Type": mime });
      res.end(data);
    } catch {
      res.writeHead(500);
      res.end("Internal Server Error");
    }
  });

  return new Promise((resolvePromise, rejectPromise) => {
    server.once("error", rejectPromise);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (!address || typeof address === "string") {
        rejectPromise(new Error("Failed to bind local server"));
        return;
      }
      resolvePromise({ server, port: address.port });
    });
  });
}

async function inspectPdf(pdfPath, source, denylist) {
  const [{ stdout: infoOut }, { stdout: fontsOut }, { stdout: urlOut }, { stdout: textOut }] =
    await Promise.all([
      execFileAsync("pdfinfo", [pdfPath]),
      execFileAsync("pdffonts", [pdfPath]),
      execFileAsync("pdfinfo", ["-url", pdfPath]),
      execFileAsync("pdftotext", [pdfPath, "-"]),
    ]);

  const failures = [];

  const pagesMatch = infoOut.match(/^Pages:\s+(\d+)/m);
  const pages = pagesMatch ? Number.parseInt(pagesMatch[1], 10) : 0;
  if (pages !== 1) {
    failures.push(`Expected 1 PDF page, got ${pages}`);
  }

  const sizeMatch = infoOut.match(/^Page size:\s+([\d.]+)\s*x\s*([\d.]+)\s*pts(.*)$/m);
  if (!sizeMatch) {
    failures.push("Unable to read PDF page size from pdfinfo");
  } else {
    const width = Number.parseFloat(sizeMatch[1]);
    const height = Number.parseFloat(sizeMatch[2]);
    const isA4 =
      Math.abs(width - 595.28) <= 2 && Math.abs(height - 841.89) <= 2;
    if (!isA4 && !/\bA4\b/i.test(sizeMatch[3])) {
      failures.push(`Expected A4 page size, got ${sizeMatch[0]}`);
    }
  }

  const fontLines = fontsOut
    .split("\n")
    .slice(2)
    .map((l) => l.trim())
    .filter(Boolean);

  const hasSchibsted = fontLines.some((l) => /schibsted/i.test(l));
  const hasNewsreader = fontLines.some((l) => /newsreader/i.test(l));
  if (!hasSchibsted) {
    failures.push("Embedded font check failed: Schibsted Grotesk missing in pdffonts");
  }
  if (!hasNewsreader) {
    failures.push("Embedded font check failed: Newsreader missing in pdffonts");
  }
  for (const line of fontLines) {
    const cols = line.split(/\s+/);
    const uniCol = cols[cols.length - 3];
    if (uniCol !== "yes") {
      failures.push(`Font missing ToUnicode map (uni != yes): ${line}`);
    }
  }

  const urls = urlOut
    .split("\n")
    .map((line) => line.match(/((?:https?:\/\/|mailto:)\S+)/i)?.[1] ?? "")
    .filter(Boolean)
    .map(normalizeUrlForComparison);
  const uniqueUrls = [...new Set(urls)].sort();

  for (const u of uniqueUrls) {
    if (/127\.0\.0\.1|localhost/i.test(u)) {
      failures.push(`PDF contains local URL: ${u}`);
    }
  }

  for (const expectedUrl of source.expectedUrls) {
    const normalizedExpected = normalizeUrlForComparison(expectedUrl);
    if (!uniqueUrls.includes(normalizedExpected)) {
      failures.push(`PDF missing expected link: ${expectedUrl}`);
    }
  }

  const normalizedPdfText = normalizeTextForComparison(textOut);
  for (const expectedText of source.expectedStrings) {
    const needle = normalizeTextForComparison(expectedText);
    if (needle && !normalizedPdfText.includes(needle)) {
      failures.push(
        `PDF text missing expected source string: "${expectedText.slice(0, 80)}"`,
      );
    }
  }

  failures.push(
    ...checkPrivacyPatterns(textOut, "PDF text", { allowListBullets: true }),
  );
  failures.push(
    ...scanTargetsWithDenylist([{ name: "PDF text", content: textOut }], denylist),
  );

  return {
    pages,
    uniqueUrls,
    normalizedText: normalizedPdfText,
    failures,
  };
}

async function main() {
  if (!existsSync(resumeHtmlPath)) {
    console.error("Missing dist/resume.html. Run: npm run build first.");
    process.exit(1);
  }

  await ensurePoppler();
  const chromeBin = await findChrome();
  const source = await readResumeSource(rootDir);
  const denylist = await loadPrivacyDenylist();
  if (denylist.status === "unset") {
    console.warn(
      "[resume-pdf] WARNING: RESUME_PRIVACY_DENYLIST is not set; skipping literal denylist scan (expected in CI).",
    );
  } else if (denylist.status === "missing") {
    console.error(
      "[resume-pdf] RESUME_PRIVACY_DENYLIST is set, but the file is missing or unreadable.",
    );
    process.exit(1);
  } else if (denylist.status === "empty") {
    console.error("[resume-pdf] Privacy denylist file exists but is empty.");
    process.exit(1);
  }

  const tempDir = await mkdtemp(join(tmpdir(), "botfolio-resume-pdf-"));
  const chromeProfile = join(tempDir, "profile");
  const tempPdf = join(tempDir, "resume.pdf");
  const { server, port } = await startStaticServer(distDir);

  try {
    const chromeArgs = [
      "--headless",
      "--disable-gpu",
      "--no-pdf-header-footer",
      `--user-data-dir=${chromeProfile}`,
      "--virtual-time-budget=5000",
      "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1",
      ...(typeof process.getuid === "function" && process.getuid() === 0
        ? ["--no-sandbox"]
        : []),
      `--print-to-pdf=${tempPdf}`,
      `http://127.0.0.1:${port}/resume`,
    ];

    await execFileAsync(chromeBin, chromeArgs, { timeout: 60000 });

    if (!existsSync(tempPdf)) {
      throw new Error("Chromium exited without creating output PDF.");
    }

    const fresh = await inspectPdf(tempPdf, source, denylist);
    if (fresh.failures.length > 0) {
      console.error(
        JSON.stringify(
          { ok: false, mode: verifyMode ? "verify" : "generate", failures: fresh.failures },
          null,
          2,
        ),
      );
      process.exit(1);
    }

    const inputsSha256 = await computeResumeInputsSha256(rootDir);
    const committedPdfPath = join(rootDir, RESUME_PDF_PUBLIC_PATH);
    const lockPath = join(rootDir, RESUME_LOCK_PATH);

    if (verifyMode) {
      const verifyFailures = [];

      if (!existsSync(committedPdfPath)) {
        verifyFailures.push(`Missing committed PDF at ${RESUME_PDF_PUBLIC_PATH}`);
      }
      if (!existsSync(lockPath)) {
        verifyFailures.push(`Missing lock file at ${RESUME_LOCK_PATH}`);
      }

      if (verifyFailures.length === 0) {
        const lock = JSON.parse(await readFile(lockPath, "utf8"));
        const committedPdfSha = await sha256File(committedPdfPath);
        if (lock.inputsSha256 !== inputsSha256) {
          verifyFailures.push(
            "Resume PDF lock inputsSha256 is stale. Run: npm run build && npm run resume:pdf",
          );
        }
        if (lock.pdfSha256 !== committedPdfSha) {
          verifyFailures.push(
            "Committed PDF hash does not match src/data/resume-pdf.lock.json.",
          );
        }

        const committed = await inspectPdf(committedPdfPath, source, denylist);
        verifyFailures.push(...committed.failures);

        if (committed.pages !== fresh.pages) {
          verifyFailures.push(
            `Page count mismatch: committed=${committed.pages}, fresh=${fresh.pages}`,
          );
        }
        if (committed.normalizedText !== fresh.normalizedText) {
          verifyFailures.push(
            "Freshly printed PDF text differs from committed PDF. Run: npm run build && npm run resume:pdf",
          );
        }
        if (
          JSON.stringify(committed.uniqueUrls) !==
          JSON.stringify(fresh.uniqueUrls)
        ) {
          verifyFailures.push(
            "Freshly printed PDF links differ from committed PDF. Run: npm run build && npm run resume:pdf",
          );
        }
      }

      if (verifyFailures.length > 0) {
        console.error(
          JSON.stringify({ ok: false, mode: "verify", failures: verifyFailures }, null, 2),
        );
        process.exit(1);
      }

      console.log(
        JSON.stringify(
          {
            ok: true,
            mode: "verify",
            pages: fresh.pages,
            links: fresh.uniqueUrls.length,
            inputsSha256,
          },
          null,
          2,
        ),
      );
      return;
    }

    await copyFile(tempPdf, committedPdfPath);
    const pdfSha256 = await sha256File(committedPdfPath);
    const lockPayload = {
      inputsSha256,
      pdfSha256,
      pages: fresh.pages,
    };
    await writeFile(lockPath, `${JSON.stringify(lockPayload, null, 2)}\n`, "utf8");

    console.log(
      JSON.stringify(
        {
          ok: true,
          mode: "generate",
          pdf: RESUME_PDF_PUBLIC_PATH,
          lock: RESUME_LOCK_PATH,
          ...lockPayload,
          links: fresh.uniqueUrls.length,
        },
        null,
        2,
      ),
    );
  } finally {
    await new Promise((r) => server.close(r));
    await rm(tempDir, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
