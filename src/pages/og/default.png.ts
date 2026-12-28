import {
  COLORS,
  OG_HEIGHT,
  OG_WIDTH,
  cornerBracketsSvg,
  embedVultureSvg,
  renderOgResponse,
} from "./_shared";

/* Approved Doop frame F8 10 OG Default Fallback (1200x630): lighter, larger vulture. */
export async function GET() {
  const vultureW = 348;
  const vultureX = Math.round((OG_WIDTH - vultureW) / 2);
  const vultureY = 104;

  const svg = `<svg width="${OG_WIDTH}" height="${OG_HEIGHT}" viewBox="0 0 ${OG_WIDTH} ${OG_HEIGHT}" xmlns="http://www.w3.org/2000/svg">
  <rect width="${OG_WIDTH}" height="${OG_HEIGHT}" fill="${COLORS.bg}"/>
  <rect x="24" y="24" width="1152" height="582" fill="none" stroke="${COLORS.border}" stroke-width="1"/>
  ${cornerBracketsSvg(COLORS.accentStrong, 2, 24)}
  <line x1="56" y1="216" x2="1144" y2="216" stroke="${COLORS.border}" stroke-width="1"/>
  <text x="64" y="54" font-family="IBM Plex Mono" font-size="15" font-weight="400" letter-spacing="2.1" fill="${COLORS.textSubtle}">RITIKPATNI.ME</text>
  <text x="1136" y="54" font-family="IBM Plex Mono" font-size="14" font-weight="400" fill="${COLORS.textMuted}" text-anchor="end">Field notes</text>
  <rect x="${vultureX - 16}" y="196" width="${vultureW + 32}" height="40" fill="${COLORS.bg}"/>
  ${embedVultureSvg("vulture-default-lightink-red.svg", { x: vultureX, y: vultureY, width: vultureW })}
  <text x="600" y="484" font-family="EB Garamond" font-size="74" font-weight="400" letter-spacing="-1.85" fill="${COLORS.text}" text-anchor="middle">Ritik Patni</text>
  <text x="600" y="520" font-family="Schibsted Grotesk" font-size="21" font-weight="400" fill="${COLORS.textMuted}" text-anchor="middle">frontend developer, field photographer.</text>
  <line x1="64" y1="562" x2="1136" y2="562" stroke="${COLORS.border}" stroke-width="1"/>
  <text x="600" y="590" font-family="IBM Plex Mono" font-size="14" font-weight="400" fill="${COLORS.textSubtle}" text-anchor="middle">ritikpatni.me</text>
</svg>`;

  return renderOgResponse(svg, "public, max-age=31536000, immutable");
}
