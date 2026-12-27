import path from "node:path";
import {
  getCurrentBook,
  getFinishedBooks,
} from "../../utils/library";
import { formatIstDisplayDate, istYear } from "../../utils/date";
import {
  COLORS,
  DEVANAGARI_RE,
  OG_HEIGHT,
  OG_WIDTH,
  cleanText,
  cornerBracketsSvg,
  escapeXml,
  rasterImageDataUri,
  renderDevaBlock,
  renderOgResponse,
} from "./_shared";

/* Approved Doop frame F8 08 OG Library (1200x630). */
export async function GET() {
  const finishedBooks = getFinishedBooks();
  const currentBook = getCurrentBook();
  const totalFinished = finishedBooks.length;
  const years = finishedBooks.map((b) => istYear(b.finishedAt)).filter(Boolean);
  const minYear = years.length ? Math.min(...years) : "";
  const maxYear = years.length ? Math.max(...years) : "";
  const yearRange = minYear && maxYear ? `${minYear} to ${maxYear}` : "";

  const featured = currentBook
    ? {
        badge: "Currently reading",
        title: currentBook.title,
        dateLabel: currentBook.startedAt ? formatIstDisplayDate(currentBook.startedAt) : "",
        cover: currentBook.cover,
      }
    : finishedBooks[0]
      ? {
          badge: "Most recent",
          title: finishedBooks[0].title,
          dateLabel: formatIstDisplayDate(finishedBooks[0].finishedAt),
          cover: finishedBooks[0].cover,
        }
      : {
          badge: "Reading log",
          title: "Library",
          dateLabel: "",
          cover: null,
        };

  const coverUri = featured.cover
    ? await rasterImageDataUri(
        path.resolve(process.cwd(), "public", featured.cover.replace(/^\//, "")),
        {
          width: 388,
          height: 600,
          containWider: true,
          background: COLORS.paperSoft,
          format: "jpeg",
          quality: 86,
        },
      )
    : null;

  const titleClean = cleanText(featured.title);
  let plateTitleMarkup = "";
  if (DEVANAGARI_RE.test(titleClean)) {
    const devaTitle = await renderDevaBlock({
      text: titleClean,
      fontSize: 19,
      color: COLORS.paperText,
      maxWidth: 300,
      maxHeight: 44,
    });
    if (devaTitle) {
      const y = Math.round(555 - devaTitle.height / 2);
      plateTitleMarkup = `<image href="${devaTitle.dataUri}" x="700" y="${y}" width="${devaTitle.width}" height="${devaTitle.height}"/>`;
    }
  } else {
    const shortTitle = titleClean.length > 28 ? `${titleClean.slice(0, 26).trimEnd()}...` : titleClean;
    plateTitleMarkup = `<text x="700" y="558" font-family="EB Garamond" font-size="20" font-weight="500" fill="${COLORS.paperText}">${escapeXml(shortTitle)}</text>`;
  }

  // Right sandstone paper plate: x=676..1152 (476w), y=48..582 (534h)
  // Architectural 3D book SVG sits inside x=700..1128 (428w), y=144..413 (269h)
  const svg = `<svg width="${OG_WIDTH}" height="${OG_HEIGHT}" viewBox="0 0 ${OG_WIDTH} ${OG_HEIGHT}" xmlns="http://www.w3.org/2000/svg">
  <rect width="${OG_WIDTH}" height="${OG_HEIGHT}" fill="${COLORS.bg}"/>
  ${cornerBracketsSvg(COLORS.accentStrong, 1.5, 28)}

  <!-- Right sandstone book plate -->
  <rect x="676" y="48" width="476" height="534" rx="3" fill="${COLORS.paper}" stroke="${COLORS.borderStrong}" stroke-width="1"/>
  <text x="700" y="84" font-family="IBM Plex Mono" font-size="14" font-weight="400" letter-spacing="1.12" fill="${COLORS.paperSubtle}">LIBRARY</text>
  <text x="1128" y="84" font-family="IBM Plex Mono" font-size="14" font-weight="400" fill="${COLORS.paperMuted}" text-anchor="end">${escapeXml(featured.badge)}</text>

  <svg x="700" y="148" width="428" height="270" viewBox="0 0 610 384" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <clipPath id="og-book-cover-clip">
        <polygon points="221.0,54.0 415.0,36.0 415.0,336.0 221.0,354.0"/>
      </clipPath>
    </defs>
    <g fill="none" stroke-linecap="round">
      <line x1="24" y1="23.0" x2="586" y2="23.0" stroke="${COLORS.accentStrong}" stroke-width="0.9" stroke-opacity="0.65" stroke-dasharray="3 4"/>
      <line x1="24" y1="354.0" x2="586" y2="354.0" stroke="${COLORS.accentStrong}" stroke-width="0.9" stroke-opacity="0.65" stroke-dasharray="3 4"/>
      <line x1="24" y1="188.5" x2="173.0" y2="188.5" stroke="${COLORS.accentStrong}" stroke-width="0.85" stroke-opacity="0.54"/>
      <line x1="429.0" y1="188.5" x2="586" y2="188.5" stroke="${COLORS.accentStrong}" stroke-width="0.85" stroke-opacity="0.54"/>
      <line x1="187.0" y1="10" x2="187.0" y2="41.0" stroke="${COLORS.accentStrong}" stroke-width="0.85" stroke-opacity="0.58" stroke-dasharray="3 4"/>
      <line x1="187.0" y1="341.0" x2="187.0" y2="374" stroke="${COLORS.accentStrong}" stroke-width="0.85" stroke-opacity="0.58" stroke-dasharray="3 4"/>
      <line x1="415.0" y1="10" x2="415.0" y2="36.0" stroke="${COLORS.accentStrong}" stroke-width="0.85" stroke-opacity="0.58" stroke-dasharray="3 4"/>
      <line x1="415.0" y1="336.0" x2="415.0" y2="374" stroke="${COLORS.accentStrong}" stroke-width="0.85" stroke-opacity="0.58" stroke-dasharray="3 4"/>
      <line x1="24" y1="17.5" x2="24" y2="28.5" stroke="${COLORS.borderStrong}" stroke-width="1"/>
      <line x1="24" y1="348.5" x2="24" y2="359.5" stroke="${COLORS.borderStrong}" stroke-width="1"/>
      <line x1="586" y1="17.5" x2="586" y2="28.5" stroke="${COLORS.borderStrong}" stroke-width="1"/>
      <line x1="586" y1="348.5" x2="586" y2="359.5" stroke="${COLORS.borderStrong}" stroke-width="1"/>
    </g>
    <path d="M 187.0 41.0 L 381.0 23.0 L 415.0 36.0 L 221.0 54.0 Q 206.0 45.2 187.0 41.0 Z" fill="${COLORS.paperSoft}" stroke="none"/>
    <g fill="none" stroke-linecap="round">
      <line x1="220.2" y1="52.3" x2="407.7" y2="34.9" stroke="${COLORS.borderStrong}" stroke-width="0.45" stroke-opacity="0.42"/>
      <line x1="216.4" y1="50.8" x2="403.9" y2="33.4" stroke="${COLORS.borderStrong}" stroke-width="0.6" stroke-opacity="0.68"/>
      <line x1="212.7" y1="49.4" x2="400.2" y2="32.0" stroke="${COLORS.borderStrong}" stroke-width="0.45" stroke-opacity="0.42"/>
      <line x1="208.9" y1="47.9" x2="396.4" y2="30.5" stroke="${COLORS.borderStrong}" stroke-width="0.6" stroke-opacity="0.68"/>
      <line x1="205.1" y1="46.5" x2="392.6" y2="29.1" stroke="${COLORS.borderStrong}" stroke-width="0.45" stroke-opacity="0.42"/>
      <line x1="201.3" y1="45.1" x2="388.8" y2="27.7" stroke="${COLORS.borderStrong}" stroke-width="0.6" stroke-opacity="0.68"/>
      <line x1="197.6" y1="43.6" x2="385.1" y2="26.2" stroke="${COLORS.borderStrong}" stroke-width="0.45" stroke-opacity="0.42"/>
      <line x1="193.8" y1="42.2" x2="381.3" y2="24.8" stroke="${COLORS.borderStrong}" stroke-width="0.6" stroke-opacity="0.68"/>
    </g>
    <path d="M 187.0 41.0 L 381.0 23.0 L 415.0 36.0" fill="none" stroke="${COLORS.paperBody}" stroke-width="1.25" stroke-linejoin="round"/>
    <line x1="189.4" y1="41.9" x2="382.8" y2="23.7" stroke="${COLORS.paperMuted}" stroke-width="0.65" stroke-opacity="0.72"/>
    <path d="M 187.0 41.0 Q 206.0 45.2 221.0 54.0 L 221.0 354.0 Q 202.6 349.6 187.0 341.0 Z" fill="${COLORS.paper}" stroke="${COLORS.paperBody}" stroke-width="1.25" stroke-linejoin="round"/>
    <g fill="none" stroke-linecap="round">
      <line x1="193.1" y1="45.6" x2="193.1" y2="341.0" stroke="${COLORS.borderStrong}" stroke-width="0.55" stroke-opacity="0.34"/>
      <line x1="198.6" y1="47.4" x2="198.6" y2="343.4" stroke="${COLORS.borderStrong}" stroke-width="0.55" stroke-opacity="0.32"/>
      <line x1="204.7" y1="49.6" x2="204.7" y2="345.8" stroke="${COLORS.borderStrong}" stroke-width="0.55" stroke-opacity="0.22"/>
      <line x1="211.5" y1="52.4" x2="211.5" y2="348.2" stroke="${COLORS.borderStrong}" stroke-width="0.55" stroke-opacity="0.2"/>
      <line x1="216.2" y1="54.6" x2="216.2" y2="349.7" stroke="${COLORS.borderStrong}" stroke-width="0.55" stroke-opacity="0.2"/>
      <path d="M 187.0 89.0 Q 205.4 97.1 221.0 102.0" stroke="${COLORS.paperBody}" stroke-width="0.95"/>
      <path d="M 187.0 92.2 Q 205.4 100.3 221.0 105.2" stroke="${COLORS.borderStrong}" stroke-width="0.65" stroke-opacity="0.80"/>
      <path d="M 187.0 143.0 Q 205.4 151.1 221.0 156.0" stroke="${COLORS.paperBody}" stroke-width="0.95"/>
      <path d="M 187.0 146.2 Q 205.4 154.3 221.0 159.2" stroke="${COLORS.borderStrong}" stroke-width="0.65" stroke-opacity="0.80"/>
      <path d="M 187.0 239.0 Q 205.4 247.1 221.0 252.0" stroke="${COLORS.paperBody}" stroke-width="0.95"/>
      <path d="M 187.0 242.2 Q 205.4 250.3 221.0 255.2" stroke="${COLORS.borderStrong}" stroke-width="0.65" stroke-opacity="0.80"/>
      <path d="M 187.0 293.0 Q 205.4 301.1 221.0 306.0" stroke="${COLORS.paperBody}" stroke-width="0.95"/>
      <path d="M 187.0 296.2 Q 205.4 304.3 221.0 309.2" stroke="${COLORS.borderStrong}" stroke-width="0.65" stroke-opacity="0.80"/>
      <polygon points="204.0,190.7 208.6,197.5 204.0,204.3 199.4,197.5" fill="none" stroke="${COLORS.paperMuted}" stroke-width="0.85"/>
    </g>
    <g clip-path="url(#og-book-cover-clip)">
      ${
        coverUri
          ? `<image href="${coverUri}" x="0" y="0" width="194" height="300" preserveAspectRatio="none" transform="matrix(1 -0.092784 0 1 221.0 54.0)"/>`
          : `<polygon points="221.0,54.0 415.0,36.0 415.0,336.0 221.0,354.0" fill="${COLORS.paperSoft}"/>`
      }
      <line x1="225.5" y1="54.0" x2="225.5" y2="354.0" stroke="${COLORS.paper}" stroke-width="0.7" stroke-opacity="0.32"/>
    </g>
    <polygon points="221.0,54.0 415.0,36.0 415.0,336.0 221.0,354.0" fill="none" stroke="${COLORS.paperBody}" stroke-width="1.25" stroke-linejoin="round"/>
    <g fill="${COLORS.paper}" stroke="${COLORS.borderStrong}" stroke-width="1.15">
      <circle cx="187.0" cy="23.0" r="2.5"/><circle cx="415.0" cy="23.0" r="2.5"/>
      <circle cx="187.0" cy="354.0" r="2.5"/><circle cx="415.0" cy="354.0" r="2.5"/>
      <circle cx="24" cy="188.5" r="2.4"/><circle cx="586" cy="188.5" r="2.4"/>
    </g>
  </svg>

  <line x1="700" y1="522" x2="1128" y2="522" stroke="${COLORS.borderPaper}" stroke-width="1"/>
  ${plateTitleMarkup}
  <text x="1128" y="558" font-family="IBM Plex Mono" font-size="14" font-weight="400" fill="${COLORS.paperSubtle}" text-anchor="end">${escapeXml(featured.dateLabel)}</text>

  <!-- Left column -->
  <text x="64" y="64" font-family="IBM Plex Mono" font-size="15" font-weight="400" letter-spacing="1.8" fill="${COLORS.textSubtle}">RITIK PATNI / LIBRARY</text>

  <text x="64" y="330" font-family="EB Garamond" font-size="96" font-weight="400" fill="${COLORS.accentStrong}">${totalFinished}</text>
  <text x="64" y="362" font-family="IBM Plex Mono" font-size="14" font-weight="400" fill="${COLORS.textSubtle}">finished books</text>
  <text x="64" y="388" font-family="IBM Plex Mono" font-size="14" font-weight="400" fill="${COLORS.textMuted}">${escapeXml(yearRange)}</text>

  <text x="302" y="290" font-family="EB Garamond" font-size="84" font-weight="400" letter-spacing="-2.1" fill="${COLORS.text}">Library</text>
  <rect x="302" y="314" width="72" height="2" fill="${COLORS.accentStrong}"/>
  <text x="302" y="354" font-family="Schibsted Grotesk" font-size="21" font-weight="400" fill="${COLORS.textMuted}">Books and notes from the</text>
  <text x="302" y="384" font-family="Schibsted Grotesk" font-size="21" font-weight="400" fill="${COLORS.textMuted}">reading log.</text>

  <line x1="64" y1="542" x2="648" y2="542" stroke="${COLORS.border}" stroke-width="1"/>
  <text x="64" y="574" font-family="IBM Plex Mono" font-size="15" font-weight="400" fill="${COLORS.textSubtle}">ritikpatni.me/library</text>
</svg>`;

  return renderOgResponse(svg, "public, max-age=86400");
}
