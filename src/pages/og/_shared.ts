import { Resvg } from "@resvg/resvg-js";
import sharp from "sharp";
import fs from "node:fs";
import path from "node:path";

/* Force fontconfig so sharp's PangoCairo honors fontfile on macOS instead of falling back to CoreText. */
process.env.PANGOCAIRO_BACKEND = "fontconfig";

export const OG_WIDTH = 1200;
export const OG_HEIGHT = 630;

export const COLORS = {
  bg: "#11150F",
  paper: "#E8DACF",
  paperSoft: "#F3EAE2",
  text: "#E8DACF",
  textMuted: "#CAAA90",
  textSubtle: "#B58B66",
  accent: "#CAAA90",
  accentStrong: "#B58B66",
  border: "#4A4B37",
  borderStrong: "#725946",
  borderPaper: "#9D7D64",
  paperText: "#050405",
  paperBody: "#11150F",
  paperMuted: "#372B1E",
  paperSubtle: "#403B2A",
  lightboxBg: "#050405",
  lightboxText: "#F7F4ED",
} as const;

export const DEVANAGARI_RE = /[\u0900-\u097F]/;

const FONT_DIR = path.resolve(process.cwd(), "src/assets/og-fonts");
const FONT_FILES = fs
  .readdirSync(FONT_DIR)
  .filter((f) => f.endsWith(".ttf"))
  .map((f) => path.join(FONT_DIR, f));

const TIRO_DEVA_FONT = path.join(FONT_DIR, "TiroDevanagariHindi-Regular.ttf");

export function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function cleanText(value: string | undefined | null): string {
  return (value ?? "").replace(/\s+/g, " ").trim();
}

export function wrapLatinLines(
  text: string,
  fontSize: number,
  maxWidth: number,
  maxLines: number,
  charWidthFactor = 0.48,
): string[] {
  const flat = cleanText(text);
  if (!flat) return [];
  const maxChars = Math.max(8, Math.floor(maxWidth / (fontSize * charWidthFactor)));
  const words = flat.split(" ");
  const lines: string[] = [];
  let current = "";

  for (let i = 0; i < words.length; i += 1) {
    const word = words[i];
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length > maxChars && current) {
      lines.push(current);
      if (lines.length === maxLines) {
        const last = lines[maxLines - 1];
        lines[maxLines - 1] =
          last.length > maxChars - 3
            ? `${last.slice(0, Math.max(1, maxChars - 3)).trimEnd()}...`
            : `${last}...`;
        return lines;
      }
      current = word;
    } else {
      current = candidate;
    }
  }
  if (current) {
    if (lines.length >= maxLines) {
      const last = lines[maxLines - 1];
      lines[maxLines - 1] =
        last.length > maxChars - 3
          ? `${last.slice(0, Math.max(1, maxChars - 3)).trimEnd()}...`
          : `${last}...`;
    } else {
      lines.push(current);
    }
  }
  return lines;
}

/**
 * Render Devanagari text via Pango/HarfBuzz (sharp) because resvg@2.6.2
 * mis-shapes Devanagari spacing vowel marks (aa/ii/o matras).
 */
export async function renderDevaBlock(opts: {
  text: string;
  fontSize: number;
  color: string;
  maxWidth: number;
  maxHeight?: number;
  lineSpacingRatio?: number;
}): Promise<{ dataUri: string; width: number; height: number } | null> {
  const flat = cleanText(opts.text);
  if (!flat) return null;

  const ptSize = Math.max(10, Math.round(opts.fontSize * 0.75 * 10) / 10);
  const spacing = Math.round(opts.fontSize * (opts.lineSpacingRatio ?? 0.28));

  const renderCandidate = async (candidate: string) => {
    const markup = `<span foreground="${opts.color}" font="Tiro Devanagari Hindi ${ptSize}">${escapeXml(candidate)}</span>`;
    return sharp({
      text: {
        text: markup,
        fontfile: TIRO_DEVA_FONT,
        width: Math.max(40, Math.round(opts.maxWidth)),
        rgba: true,
        dpi: 96,
        spacing,
      },
    })
      .png()
      .toBuffer({ resolveWithObject: true });
  };

  let candidate = flat;
  let rendered = await renderCandidate(candidate);

  if (opts.maxHeight && rendered.info.height > opts.maxHeight) {
    const words = flat.split(" ");
    let lo = 1;
    let hi = words.length;
    let best = rendered;
    while (lo <= hi) {
      const mid = Math.floor((lo + hi) / 2);
      const attempt = `${words.slice(0, mid).join(" ")}...`;
      const res = await renderCandidate(attempt);
      if (res.info.height <= opts.maxHeight) {
        best = res;
        lo = mid + 1;
      } else {
        hi = mid - 1;
      }
    }
    rendered = best;
  }

  return {
    dataUri: `data:image/png;base64,${rendered.data.toString("base64")}`,
    width: rendered.info.width,
    height: rendered.info.height,
  };
}

const artworkCache = new Map<string, string>();

export function embedVultureSvg(
  filename: "vulture-dark-red.svg" | "vulture-light-red.svg" | "vulture-default-lightink-red.svg",
  { x, y, width }: { x: number; y: number; width: number },
): string {
  let inner = artworkCache.get(filename);
  if (inner === undefined) {
    const raw = fs.readFileSync(path.resolve(process.cwd(), "public/artwork", filename), "utf8");
    const openEnd = raw.indexOf(">");
    const closeStart = raw.lastIndexOf("</svg>");
    inner = openEnd !== -1 && closeStart !== -1 ? raw.slice(openEnd + 1, closeStart) : "";
    artworkCache.set(filename, inner);
  }
  const height = Math.round((width * 894) / 1000);
  return `<svg x="${x}" y="${y}" width="${width}" height="${height}" viewBox="0 0 1000 894" xmlns="http://www.w3.org/2000/svg">${inner}</svg>`;
}

export function faviconMarkSvg(x: number, y: number, size: number): string {
  return `<svg x="${x}" y="${y}" width="${size}" height="${size}" viewBox="0 0 64 64" xmlns="http://www.w3.org/2000/svg">
  <rect width="64" height="64" rx="10" fill="#11150F"/>
  <g transform="translate(3.84 3.84) scale(0.88)">
    <path fill="#E8DACF" d="M 30.2 8.2 C 33.4 8.0, 36.2 9.4, 37.6 11.4 L 41.8 12.6 C 42.6 13.8, 41.6 16.0, 39.2 16.5 L 37.8 14.8 C 36.6 15.6, 35.6 16.4, 35.2 18.2 L 35.6 22.8 C 41.6 20.4, 48.8 19.6, 56.4 23.6 L 58.0 25.8 C 55.6 34.4, 50.6 42.8, 43.4 48.2 L 38.6 42.2 L 36.8 53.0 L 32.0 55.8 L 27.2 53.0 L 25.4 42.2 L 20.6 48.2 C 13.4 42.8, 8.4 34.4, 6.0 25.8 L 7.6 23.6 C 15.2 19.6, 22.4 20.4, 28.4 22.8 L 28.6 16.2 C 27.6 14.6, 27.2 12.2, 28.2 10.2 C 28.7 9.0, 29.4 8.3, 30.2 8.2 Z"/>
    <path fill="#D9687C" d="M 30.2 8.2 C 33.4 8.0, 36.2 9.4, 37.6 11.4 L 41.8 12.6 C 42.6 13.8, 41.6 16.0, 39.2 16.5 L 37.8 14.8 C 36.6 15.6, 35.6 16.4, 35.2 18.2 L 35.6 22.8 L 28.4 22.8 L 28.6 16.2 C 27.6 14.6, 27.2 12.2, 28.2 10.2 C 28.7 9.0, 29.4 8.3, 30.2 8.2 Z"/>
    <circle fill="#11150F" cx="33.4" cy="12.2" r="1.45"/>
    <path stroke="#11150F" d="M 12.8 30.6 L 21.6 34.2 M 15.8 37.4 L 22.6 39.2 M 51.2 30.6 L 42.4 34.2 M 48.2 37.4 L 41.4 39.2" fill="none" stroke-width="2.2" stroke-linecap="round"/>
    <path stroke="#B58B66" d="M 26.8 25.4 L 32.0 32.2 L 37.2 25.4" fill="none" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/>
  </g>
</svg>`;
}

export function cornerBracketsSvg(color: string, strokeWidth = 1.5, inset = 28): string {
  const len = 30;
  const x1 = inset;
  const y1 = inset;
  const x2 = OG_WIDTH - inset;
  const y2 = OG_HEIGHT - inset;
  return `<path d="M${x1} ${y1 + len} V${y1} H${x1 + len} M${x2 - len} ${y1} H${x2} V${y1 + len} M${x2} ${y2 - len} V${y2} H${x2 - len} M${x1 + len} ${y2} H${x1} V${y2 - len}" fill="none" stroke="${color}" stroke-width="${strokeWidth}" stroke-linecap="square"/>`;
}

export async function rasterImageDataUri(
  absPath: string,
  opts: {
    width: number;
    height: number;
    position?: string;
    containWider?: boolean;
    background?: string;
    brightness?: number;
    contrast?: number;
    format?: "jpeg" | "png";
    quality?: number;
  },
): Promise<string | null> {
  if (!fs.existsSync(absPath)) return null;
  let useContain = false;
  if (opts.containWider) {
    const meta = await sharp(absPath).metadata();
    if (meta.width && meta.height) {
      const srcRatio = meta.width / meta.height;
      const dstRatio = opts.width / opts.height;
      if (srcRatio > dstRatio * 1.1) {
        useContain = true;
      }
    }
  }
  let pipeline = sharp(absPath).resize(opts.width, opts.height, {
    fit: useContain ? "contain" : "cover",
    position: opts.position ?? "centre",
    ...(useContain ? { background: opts.background ?? COLORS.paperSoft } : {}),
  });
  if (opts.brightness !== undefined) {
    pipeline = pipeline.modulate({ brightness: opts.brightness });
  }
  if (opts.contrast !== undefined) {
    const a = opts.contrast;
    const b = 128 * (1 - a);
    pipeline = pipeline.linear(a, b);
  }
  const fmt = opts.format ?? "jpeg";
  const buf =
    fmt === "png"
      ? await pipeline.png().toBuffer()
      : await pipeline.jpeg({ quality: opts.quality ?? 84 }).toBuffer();
  return `data:image/${fmt};base64,${buf.toString("base64")}`;
}

export function renderOgResponse(svg: string, cacheControl = "public, max-age=86400"): Response {
  const png = new Resvg(svg, {
    fitTo: { mode: "width", value: OG_WIDTH },
    font: {
      loadSystemFonts: false,
      fontFiles: FONT_FILES,
      defaultFontFamily: "Schibsted Grotesk",
    },
  })
    .render()
    .asPng();
  return new Response(new Uint8Array(png), {
    headers: {
      "Content-Type": "image/png",
      "Cache-Control": cacheControl,
    },
  });
}

/**
 * Shared sandstone paper plate card (Approved Doop frame F8 06) for blog posts,
 * newsletter issues, notes index, and resume share cards.
 */
export async function buildPaperPlateCardSvg(opts: {
  sectionLabel: string;
  title: string;
  subtitle?: string;
  footerLeft: string;
  showAccentBar?: boolean;
}): Promise<string> {
  const title = cleanText(opts.title) || "Ritik Patni";
  const subtitle = cleanText(opts.subtitle);
  const footerLeft = cleanText(opts.footerLeft) || "ritikpatni.me";
  const sectionLabel = cleanText(opts.sectionLabel).toUpperCase() || "NOTES";

  // Inner plate: x=24..1176 (1152w), y=24..606 (582h); padding 40px 52px -> content x=76..1124, y=64..566
  // Header ends at y=104 (rule at y=104), footer rule at y=518
  // Center area: y=104..518 (height 414, midpoint y=311)
  // Title column: x=300, width=504 (clears archival light vulture at x=820..1182)
  const colX = 300;
  const colW = 504;
  const midY = 311;

  let centerMarkup = "";
  if (DEVANAGARI_RE.test(title)) {
    const titleSize = title.length > 70 ? 34 : title.length > 35 ? 44 : 56;
    const titleBlock = await renderDevaBlock({
      text: title,
      fontSize: titleSize,
      color: COLORS.paperText,
      maxWidth: colW,
      maxHeight: subtitle ? 220 : 340,
    });
    const subLines = subtitle ? wrapLatinLines(subtitle, 20, colW, 3, 0.52) : [];
    const accentH = opts.showAccentBar ? 22 : 0;
    const subH = subLines.length ? subLines.length * 28 + 14 : 0;
    const totalH = (titleBlock?.height ?? 0) + accentH + subH;
    let curY = Math.round(midY - totalH / 2);

    if (titleBlock) {
      centerMarkup += `<image href="${titleBlock.dataUri}" x="${colX}" y="${curY}" width="${titleBlock.width}" height="${titleBlock.height}"/>`;
      curY += titleBlock.height;
    }
    if (opts.showAccentBar) {
      centerMarkup += `<rect x="${colX}" y="${curY + 12}" width="76" height="2" fill="${COLORS.borderStrong}"/>`;
      curY += 22;
    }
    if (subLines.length) {
      curY += 14;
      centerMarkup += subLines
        .map(
          (line, i) =>
            `<text x="${colX}" y="${curY + 20 + i * 28}" font-family="Schibsted Grotesk" font-size="20" font-weight="400" fill="${COLORS.paperMuted}">${escapeXml(line)}</text>`,
        )
        .join("\n  ");
    }
  } else {
    let fontSize = 36;
    if (subtitle) {
      fontSize = title.length > 32 ? 52 : 68;
    } else if (title.length <= 34) {
      fontSize = 54;
    } else if (title.length <= 64) {
      fontSize = 44;
    } else if (title.length <= 100) {
      fontSize = 38;
    } else if (title.length > 155) {
      fontSize = 32;
    }

    const lineHeight = Math.round(fontSize * 1.22);
    const maxLines = subtitle ? 3 : 6;
    const titleLines = wrapLatinLines(title, fontSize, colW, maxLines, 0.47);
    const titleBlockH = titleLines.length * lineHeight;

    let subMarkup = "";
    let subH = 0;
    if (subtitle) {
      if (DEVANAGARI_RE.test(subtitle)) {
        const devaSub = await renderDevaBlock({
          text: subtitle,
          fontSize: 19,
          color: COLORS.paperMuted,
          maxWidth: colW,
          maxHeight: 96,
        });
        if (devaSub) {
          subH = devaSub.height + 16;
          subMarkup = `__DEVA_SUB__`;
          var devaSubData = devaSub;
        }
      } else {
        const subLines = wrapLatinLines(subtitle, 20, colW, 3, 0.52);
        subH = subLines.length * 29 + 14;
        var latinSubLines = subLines;
      }
    }

    const accentH = opts.showAccentBar ? 26 : 0;
    const totalH = titleBlockH + accentH + subH;
    const startY = Math.round(midY - totalH / 2);
    const firstBaseline = startY + Math.round(fontSize * 0.85);

    centerMarkup += titleLines
      .map(
        (line, i) =>
          `<text x="${colX}" y="${firstBaseline + i * lineHeight}" font-family="EB Garamond" font-size="${fontSize}" font-weight="500" letter-spacing="${(-fontSize * 0.015).toFixed(2)}" fill="${COLORS.paperText}">${escapeXml(line)}</text>`,
      )
      .join("\n  ");

    let nextY = startY + titleBlockH;
    if (opts.showAccentBar) {
      centerMarkup += `\n  <rect x="${colX}" y="${nextY + 12}" width="76" height="2" fill="${COLORS.borderStrong}"/>`;
      nextY += 26;
    }
    if (subMarkup === "__DEVA_SUB__" && devaSubData!) {
      centerMarkup += `\n  <image href="${devaSubData.dataUri}" x="${colX}" y="${nextY + 14}" width="${devaSubData.width}" height="${devaSubData.height}"/>`;
    } else if (latinSubLines! && latinSubLines.length) {
      centerMarkup += `\n  ${latinSubLines
        .map(
          (line, i) =>
            `<text x="${colX}" y="${nextY + 34 + i * 29}" font-family="Schibsted Grotesk" font-size="20" font-weight="400" fill="${COLORS.paperMuted}">${escapeXml(line)}</text>`,
        )
        .join("\n  ")}`;
    }
  }

  return `<svg width="${OG_WIDTH}" height="${OG_HEIGHT}" viewBox="0 0 ${OG_WIDTH} ${OG_HEIGHT}" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <clipPath id="paper-plate-clip">
      <rect x="24" y="24" width="1152" height="582" rx="3"/>
    </clipPath>
  </defs>
  <rect width="${OG_WIDTH}" height="${OG_HEIGHT}" fill="${COLORS.bg}"/>
  <rect x="24" y="24" width="1152" height="582" rx="3" fill="${COLORS.paper}" stroke="${COLORS.borderPaper}" stroke-width="1"/>
  <g clip-path="url(#paper-plate-clip)">
    ${embedVultureSvg("vulture-light-red.svg", { x: 820, y: 138, width: 362 })}
  </g>
  <text x="76" y="84" font-family="Schibsted Grotesk" font-size="18" font-weight="600" letter-spacing="-0.18" fill="${COLORS.paperText}">Ritik Patni</text>
  <text x="1124" y="83" font-family="IBM Plex Mono" font-size="15" font-weight="400" letter-spacing="1.5" fill="${COLORS.paperSubtle}" text-anchor="end">${escapeXml(sectionLabel)}</text>
  <line x1="76" y1="104" x2="1124" y2="104" stroke="${COLORS.borderPaper}" stroke-width="1"/>
  ${centerMarkup}
  <line x1="76" y1="518" x2="1124" y2="518" stroke="${COLORS.borderPaper}" stroke-width="1"/>
  <text x="76" y="555" font-family="IBM Plex Mono" font-size="16" font-weight="500" fill="${COLORS.paperMuted}">${escapeXml(footerLeft)}</text>
  <rect x="952" y="532" width="172" height="34" rx="2" fill="${COLORS.paperBody}"/>
  ${faviconMarkSvg(966, 540, 18)}
  <text x="994" y="554" font-family="IBM Plex Mono" font-size="14" font-weight="400" letter-spacing="0.56" fill="${COLORS.paper}">ritikpatni.me</text>
</svg>`;
}
