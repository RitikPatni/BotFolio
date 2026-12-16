import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

export const RESUME_SOURCE_PATH = "src/content/resume/resume.md";
export const RESUME_PDF_PUBLIC_PATH = "public/ritik-patni-resume.pdf";
export const RESUME_PDF_DIST_PATH = "dist/ritik-patni-resume.pdf";
export const RESUME_LOCK_PATH = "src/data/resume-pdf.lock.json";
export const RESUME_OG_DIST_PATH = "dist/og/resume.png";
export const RESUME_OG_SOURCE_PATH = "src/pages/og/resume.png.ts";
export const DEFAULT_DENYLIST_PATH =
  "/root/.hermes/profiles/donna/data/private/resume-privacy-denylist.txt";

export const RESUME_INPUT_FILES = [
  "src/content/resume/resume.md",
  "src/pages/resume/_resume.scss",
  "src/pages/resume/_resume.print.scss",
  "src/pages/resume/index.astro",
  "src/components/ResumeEntry.astro",
  "src/components/InlineLinks.astro",
  "src/styles/v2-tokens.scss",
  "src/styles/v2-typography.scss",
  "src/styles/field-notes.scss",
  "src/styles/global.scss",
];

export const FONTSOURCE_PACKAGES = [
  "@fontsource-variable/schibsted-grotesk",
  "@fontsource-variable/newsreader",
];

export function sha256Buffer(buffer) {
  return createHash("sha256").update(buffer).digest("hex");
}

export async function sha256File(absPath) {
  const bytes = await readFile(absPath);
  return sha256Buffer(bytes);
}

export async function computeResumeInputsSha256(rootDir = process.cwd()) {
  const hash = createHash("sha256");

  for (const relPath of RESUME_INPUT_FILES) {
    const absPath = join(rootDir, relPath);
    const content = (await readFile(absPath, "utf8")).replace(/\r\n/g, "\n");
    hash.update(`file:${relPath}\n`);
    hash.update(`${Buffer.byteLength(content, "utf8")}\n`);
    hash.update(content);
    hash.update("\n");
  }

  const lockJson = JSON.parse(
    await readFile(join(rootDir, "package-lock.json"), "utf8"),
  );
  for (const pkgName of FONTSOURCE_PACKAGES) {
    const version =
      lockJson.packages?.[`node_modules/${pkgName}`]?.version ?? "unknown";
    hash.update(`font:${pkgName}@${version}\n`);
  }

  return hash.digest("hex");
}

function unquoteYaml(raw) {
  const trimmed = raw.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed
      .slice(1, -1)
      .replace(/\\"/g, '"')
      .replace(/\\'/g, "'")
      .replace(/\\\\/g, "\\");
  }
  return trimmed;
}

export function stripMarkdownLinks(text) {
  return text.replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, "$1");
}

export function extractMarkdownUrls(text) {
  const urls = [];
  for (const match of text.matchAll(/\[[^\]]+\]\((https?:\/\/[^)\s]+)\)/g)) {
    urls.push(match[1]);
  }
  return urls;
}

/**
 * Lightweight, dependency-free reader for src/content/resume/resume.md.
 * Extracts plain-text assertions and URLs for PDF verification.
 */
export async function readResumeSource(rootDir = process.cwd()) {
  const raw = (
    await readFile(join(rootDir, RESUME_SOURCE_PATH), "utf8")
  ).replace(/\r\n/g, "\n");

  const match = raw.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
  if (!match) {
    throw new Error(`Unable to parse frontmatter in ${RESUME_SOURCE_PATH}`);
  }

  const [, frontmatter, bodyRaw] = match;
  const summary = bodyRaw.trim();
  const strings = [summary];
  const urls = [...extractMarkdownUrls(summary)];

  for (const line of frontmatter.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;

    const kv = trimmed.match(/^(?:-\s+)?([a-zA-Z0-9_-]+):\s*(.+)$/);
    if (kv) {
      const [, key, rawVal] = kv;
      const val = unquoteYaml(rawVal);
      if (key === "href") {
        urls.push(val);
      } else if (key !== "start" && key !== "end") {
        strings.push(stripMarkdownLinks(val));
        urls.push(...extractMarkdownUrls(val));
      } else {
        strings.push(val);
      }
      continue;
    }

    const listItem = trimmed.match(/^-\s+(.+)$/);
    if (listItem) {
      const val = unquoteYaml(listItem[1]);
      strings.push(stripMarkdownLinks(val));
      urls.push(...extractMarkdownUrls(val));
    }
  }

  return {
    raw,
    frontmatter,
    summary,
    expectedStrings: strings.filter((s) => s.length > 0),
    expectedUrls: [...new Set(urls)].sort(),
  };
}

export function normalizeTextForComparison(text) {
  return text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\s\u00ad-]+/g, "");
}

export function normalizeUrlForComparison(url) {
  try {
    return new URL(url.trim()).toString();
  } catch {
    return url.trim();
  }
}

const COMMON_PRIVACY_PATTERNS = [
  { name: "tel: URI", re: /tel:/i },
  { name: "+91 country code", re: /\+91\b/ },
  {
    name: "10-digit Indian mobile number",
    re: /(?<!\d)[6-9]\d{4}[\s-]?\d{5}(?!\d)/,
  },
  { name: "6-digit PIN code", re: /(?<!\d)[1-9]\d{5}(?!\d)/ },
  { name: "middle dot", re: /·/ },
  {
    name: "month-level date",
    re: /\b(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t|tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\.?\s+(?:19|20)\d{2}\b/i,
  },
  { name: "em dash", re: /—/ },
  {
    name: "banned availability or compensation phrase",
    re: /\b(?:open to remote|hybrid roles|notice period|relocat\w*|compensation|ctc)\b/i,
  },
];

export function checkPrivacyPatterns(
  text,
  targetLabel,
  { allowListBullets = false } = {},
) {
  const issues = [];
  for (const { name, re } of COMMON_PRIVACY_PATTERNS) {
    if (re.test(text)) {
      issues.push(`${targetLabel}: disallowed pattern matched (${name})`);
    }
  }
  if (!allowListBullets && /•/.test(text)) {
    issues.push(`${targetLabel}: disallowed bullet glyph (•) found`);
  }
  return issues;
}

export function resolveDenylistPath() {
  return (
    process.env.RESUME_PRIVACY_DENYLIST ||
    process.env.RESUME_PRIVATE_STRINGS ||
    DEFAULT_DENYLIST_PATH
  );
}

/**
 * Loads the external privacy denylist without ever logging or returning raw
 * values in error messages.
 */
export async function loadPrivacyDenylist() {
  const filePath = resolveDenylistPath();
  if (!existsSync(filePath)) {
    return { status: "missing", path: filePath, entries: [] };
  }

  let content;
  try {
    content = await readFile(filePath, "utf8");
  } catch (error) {
    if (error && (error.code === "ENOENT" || error.code === "EACCES")) {
      return { status: "missing", path: filePath, entries: [] };
    }
    throw error;
  }

  const lines = content.replace(/\r\n/g, "\n").split("\n");
  const entries = [];
  for (let i = 0; i < lines.length; i += 1) {
    const trimmed = lines[i].trim();
    if (!trimmed) continue;
    entries.push({ index: i + 1, value: trimmed.toLowerCase() });
  }

  return {
    status: entries.length > 0 ? "loaded" : "empty",
    path: filePath,
    entries,
  };
}

/**
 * Scans targets against the denylist. Never includes matched values in errors.
 */
export function scanTargetsWithDenylist(targets, denylist) {
  const issues = [];
  if (denylist.status !== "loaded") {
    return issues;
  }

  for (const target of targets) {
    const haystack = target.content.toLowerCase();
    for (const entry of denylist.entries) {
      if (haystack.includes(entry.value)) {
        issues.push(
          `${target.name}: matched privacy denylist entry #${entry.index} (value redacted)`,
        );
      }
    }
  }

  return issues;
}
