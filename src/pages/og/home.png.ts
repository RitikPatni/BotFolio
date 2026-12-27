import path from "node:path";
import {
  COLORS,
  OG_HEIGHT,
  OG_WIDTH,
  cornerBracketsSvg,
  embedVultureSvg,
  faviconMarkSvg,
  rasterImageDataUri,
  renderOgResponse,
} from "./_shared";

/* Approved Doop frame F8 05 OG Home (1200x630). */
export async function GET() {
  const heroBgUri = await rasterImageDataUri(
    path.resolve(process.cwd(), "src/assets/vulture-hero-strip.jpg"),
    {
      width: OG_WIDTH,
      height: OG_HEIGHT,
      position: "center",
      brightness: 0.72,
      contrast: 1.06,
      format: "jpeg",
      quality: 80,
    },
  );

  const svg = `<svg width="${OG_WIDTH}" height="${OG_HEIGHT}" viewBox="0 0 ${OG_WIDTH} ${OG_HEIGHT}" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <linearGradient id="home-hgrad" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="${COLORS.bg}" stop-opacity="0.94"/>
      <stop offset="48%" stop-color="${COLORS.bg}" stop-opacity="0.95"/>
      <stop offset="100%" stop-color="${COLORS.bg}" stop-opacity="0.56"/>
    </linearGradient>
    <linearGradient id="home-bgrad" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="${COLORS.bg}" stop-opacity="0"/>
      <stop offset="55%" stop-color="${COLORS.bg}" stop-opacity="0.94"/>
      <stop offset="100%" stop-color="${COLORS.bg}" stop-opacity="0.98"/>
    </linearGradient>
  </defs>
  <rect width="${OG_WIDTH}" height="${OG_HEIGHT}" fill="${COLORS.bg}"/>
  ${heroBgUri ? `<image href="${heroBgUri}" x="0" y="0" width="${OG_WIDTH}" height="${OG_HEIGHT}" opacity="0.18"/>` : ""}
  <rect width="${OG_WIDTH}" height="${OG_HEIGHT}" fill="url(#home-hgrad)"/>
  <rect x="0" y="498" width="${OG_WIDTH}" height="132" fill="url(#home-bgrad)"/>
  ${embedVultureSvg("vulture-dark-red.svg", { x: 644, y: 54, width: 572 })}
  ${cornerBracketsSvg(COLORS.accentStrong, 1.5, 28)}
  ${faviconMarkSvg(64, 52, 18)}
  <text x="94" y="66" font-family="IBM Plex Mono" font-size="15" font-weight="400" letter-spacing="1.8" fill="${COLORS.textMuted}">RITIKPATNI.ME</text>
  <text x="302" y="294" font-family="EB Garamond" font-size="84" font-weight="400" letter-spacing="-2.1" fill="${COLORS.text}">Ritik Patni</text>
  <rect x="302" y="320" width="76" height="2" fill="${COLORS.accentStrong}"/>
  <text x="302" y="358" font-family="Schibsted Grotesk" font-size="18" font-weight="400" fill="${COLORS.textMuted}">I build thoughtful product surfaces and</text>
  <text x="302" y="384" font-family="Schibsted Grotesk" font-size="18" font-weight="400" fill="${COLORS.textMuted}">document nature up close, one frame at a time.</text>
  <line x1="64" y1="542" x2="684" y2="542" stroke="${COLORS.border}" stroke-width="1"/>
  <text x="64" y="574" font-family="IBM Plex Mono" font-size="15" font-weight="400" fill="${COLORS.text}">Coding</text>
  <text x="142" y="574" font-family="IBM Plex Mono" font-size="15" font-weight="400" fill="${COLORS.textMuted}">Notes</text>
  <text x="212" y="574" font-family="IBM Plex Mono" font-size="15" font-weight="400" fill="${COLORS.textMuted}">Gallery</text>
  <text x="300" y="574" font-family="IBM Plex Mono" font-size="15" font-weight="400" fill="${COLORS.textMuted}">Library</text>
  <text x="684" y="574" font-family="IBM Plex Mono" font-size="14" font-weight="400" fill="${COLORS.textMuted}" text-anchor="end">Red-Headed Vulture</text>
</svg>`;

  return renderOgResponse(svg, "public, max-age=31536000, immutable");
}
