import { Resvg } from "@resvg/resvg-js";
import { getCollection } from "astro:content";
import fs from "node:fs";
import path from "node:path";

const FONT_DIR = path.resolve(process.cwd(), "src/assets/og-fonts");
const FONT_FILES = fs
  .readdirSync(FONT_DIR)
  .filter((f) => f.endsWith(".ttf"))
  .map((f) => path.join(FONT_DIR, f));

/* Same Notes card layout (og/notes.png.ts) on Ledger tokens, for /resume. */
const PAPER = "#eeefed"; // --bg
const INK = "#18191a"; // --text
const ACCENT = "#a8401e"; // --accent-start
const ACCENT_DEEP = "#8a3216"; // --accent-end
const MUTED = "#5b5f62"; // --text-dim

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
  const lines = wrapLines(role, 54);
  const roleMarkup = lines
    .map(
      (line, index) =>
        `<text x="64" y="${462 + index * 44}" font-family="Newsreader" font-size="34" fill="${MUTED}">${escapeXml(line)}</text>`,
    )
    .join("\n  ");

  return `<svg width="1200" height="630" xmlns="http://www.w3.org/2000/svg">
  <rect width="1200" height="630" fill="${PAPER}"/>
  <rect x="0" y="0" width="6" height="630" fill="${ACCENT_DEEP}"/>
  <text x="64" y="86" font-family="Newsreader" font-size="30" font-weight="400" fill="${INK}">Ritik Patni</text>
  <text x="1136" y="84" font-family="Newsreader" font-style="italic" font-size="24" fill="${MUTED}" text-anchor="end">Resume</text>
  <line x1="64" y1="112" x2="1136" y2="112" stroke="${INK}" stroke-width="1.5" opacity="0.75"/>
  <text x="60" y="330" font-family="Newsreader" font-size="140" font-weight="400" fill="${INK}" letter-spacing="-3">Resume</text>
  <rect x="64" y="384" width="120" height="5" fill="${ACCENT}"/>
  ${roleMarkup}
  <text x="64" y="606" font-family="Newsreader" font-style="italic" font-size="23" fill="${MUTED}">ritikpatni.me/resume</text>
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
