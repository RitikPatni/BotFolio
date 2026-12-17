import { Resvg } from "@resvg/resvg-js";
import { getCollection } from "astro:content";
import fs from "node:fs";
import path from "node:path";

const FONT_DIR = path.resolve(process.cwd(), "src/assets/og-fonts");
const FONT_FILES = fs
  .readdirSync(FONT_DIR)
  .filter((f) => f.endsWith(".ttf"))
  .map((f) => path.join(FONT_DIR, f));

/* Share card layout matching approved Doop frame UVBkUukQLg on Ledger tokens. */
const PAPER = "#eeefed"; // --bg
const INK = "#18191a"; // --text
const ACCENT = "#a8401e"; // --accent-start
const ACCENT_DEEP = "#8a3216"; // --accent-end
const MUTED = "#5b5f62"; // --text-dim
const RULE = "#76787a";

const escapeXml = (value: string) =>
  value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

function wrapLines(text: string, maxChars: number): string[] {
  const words = text.trim().split(/\s+/);
  const lines: string[] = [];
  let current = "";

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length > maxChars && current) {
      lines.push(current);
      current = word;
    } else {
      current = candidate;
    }
  }

  if (current) lines.push(current);
  return lines.slice(0, 2);
}

function svg(role: string): string {
  const lines = wrapLines(role, 60);
  const roleMarkup = lines
    .map(
      (line, index) =>
        `<text x="64" y="${410 + index * 45}" font-family="Newsreader" font-size="34" font-weight="400" letter-spacing="-0.96" fill="${MUTED}">${escapeXml(line)}</text>`,
    )
    .join("\n  ");

  return `<svg width="1200" height="630" xmlns="http://www.w3.org/2000/svg">
  <rect width="1200" height="630" fill="${PAPER}"/>
  <rect x="0" y="0" width="6" height="630" fill="${ACCENT_DEEP}"/>
  <text x="64" y="80" font-family="Newsreader" font-size="32" font-weight="400" letter-spacing="-1.2" fill="${INK}">Ritik Patni</text>
  <text x="1136" y="80" font-family="Newsreader" font-style="italic" font-size="24" font-weight="400" fill="${MUTED}" text-anchor="end">Resume</text>
  <rect x="64" y="109" width="1072" height="2" fill="${RULE}"/>
  <text x="64" y="276" font-family="Newsreader" font-size="96" font-weight="400" letter-spacing="-2.4" fill="${INK}">Ritik Patni, Resume</text>
  <rect x="64" y="340" width="120" height="4" fill="${ACCENT}"/>
  ${roleMarkup}
  <text x="64" y="574" font-family="Newsreader" font-style="italic" font-size="23" font-weight="400" fill="${MUTED}">ritikpatni.me/resume</text>
</svg>`;
}

export async function GET() {
  const entries = await getCollection("resume");
  const role = entries[0]?.data.role ?? "";
  const png = new Resvg(svg(role), {
    fitTo: { mode: "width", value: 1200 },
    font: {
      loadSystemFonts: false,
      fontFiles: FONT_FILES,
      defaultFontFamily: "Newsreader",
    },
  })
    .render()
    .asPng();
  /* Not immutable: the URL has no version, so role updates must reach caches. */
  return new Response(new Uint8Array(png), {
    headers: {
      "Content-Type": "image/png",
      "Cache-Control": "public, max-age=86400",
    },
  });
}
