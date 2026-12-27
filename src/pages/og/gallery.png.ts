import path from "node:path";
import { photographyGalleryData } from "../../data/photography";
import { photographyCategories } from "../../data/photography/manifest";
import { buildOrderedGallery } from "../../utils/photography/galleryOrder";
import {
  COLORS,
  OG_HEIGHT,
  OG_WIDTH,
  cornerBracketsSvg,
  rasterImageDataUri,
  renderOgResponse,
} from "./_shared";

/* Approved Doop frame F8 09 OG Gallery (1200x630). */
export async function GET() {
  const { sections } = buildOrderedGallery(photographyCategories, photographyGalleryData);
  const totalFrames = sections.reduce((sum, s) => sum + s.entries.length, 0);

  const photoUri = await rasterImageDataUri(
    path.resolve(process.cwd(), "src/assets/photography/birds/kingfisher-takeoff.jpg"),
    {
      width: OG_WIDTH,
      height: 570,
      position: "south",
      format: "jpeg",
      quality: 84,
    },
  );

  const svg = `<svg width="${OG_WIDTH}" height="${OG_HEIGHT}" viewBox="0 0 ${OG_WIDTH} ${OG_HEIGHT}" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <linearGradient id="gallery-scrim" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="${COLORS.lightboxBg}" stop-opacity="0.90"/>
      <stop offset="28%" stop-color="${COLORS.lightboxBg}" stop-opacity="0.72"/>
      <stop offset="48%" stop-color="${COLORS.lightboxBg}" stop-opacity="0.12"/>
      <stop offset="75%" stop-color="${COLORS.lightboxBg}" stop-opacity="0"/>
      <stop offset="100%" stop-color="${COLORS.lightboxBg}" stop-opacity="0.22"/>
    </linearGradient>
  </defs>
  <rect width="${OG_WIDTH}" height="${OG_HEIGHT}" fill="${COLORS.lightboxBg}"/>
  ${photoUri ? `<image href="${photoUri}" x="0" y="0" width="${OG_WIDTH}" height="570"/>` : ""}
  <rect x="0" y="0" width="${OG_WIDTH}" height="570" fill="url(#gallery-scrim)"/>
  <text x="600" y="48" font-family="IBM Plex Mono" font-size="14" font-weight="400" letter-spacing="1.68" fill="${COLORS.accent}" text-anchor="middle">RITIK PATNI / GALLERY</text>
  <text x="600" y="108" font-family="EB Garamond" font-size="62" font-weight="400" letter-spacing="-1.24" fill="${COLORS.lightboxText}" text-anchor="middle">Gallery</text>
  <text x="600" y="138" font-family="Schibsted Grotesk" font-size="17" font-weight="400" fill="${COLORS.paper}" text-anchor="middle">Field notes in frames. Wildlife, birds, and</text>
  <text x="600" y="161" font-family="Schibsted Grotesk" font-size="17" font-weight="400" fill="${COLORS.paper}" text-anchor="middle">macro studies from recent sessions.</text>
  <rect x="0" y="570" width="${OG_WIDTH}" height="60" fill="${COLORS.lightboxBg}"/>
  <line x1="0" y1="570" x2="${OG_WIDTH}" y2="570" stroke="${COLORS.border}" stroke-width="1"/>
  <text x="64" y="600" font-family="IBM Plex Mono" font-size="14" font-weight="400" fill="${COLORS.paper}">ritikpatni.me/photography</text>
  <text x="1136" y="600" font-family="IBM Plex Mono" font-size="14" font-weight="400" fill="${COLORS.accent}" text-anchor="end">${totalFrames} frames</text>
  ${cornerBracketsSvg(COLORS.accent, 1.5, 28)}
</svg>`;

  return renderOgResponse(svg, "public, max-age=86400");
}
