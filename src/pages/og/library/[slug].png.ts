import path from "node:path";
import {
  getFinishedBooks,
  normalizeBookDescription,
  splitBilingualTitle,
  type LibraryBook,
} from "../../../utils/library";
import {
  COLORS,
  DEVANAGARI_RE,
  OG_HEIGHT,
  OG_WIDTH,
  cleanText,
  embedVultureSvg,
  escapeXml,
  rasterImageDataUri,
  renderDevaBlock,
  renderOgResponse,
  wrapLatinLines,
} from "../_shared";

/* Approved Doop frame F8 07 OG Hindi Real Title (1200x630), used for all finished book pages. */
export async function getStaticPaths() {
  return getFinishedBooks().map((book) => ({
    params: { slug: book.slug },
    props: { book },
  }));
}

export async function GET({ props }: { props: { book: LibraryBook } }) {
  const { book } = props;
  const sectionLabel =
    book.language === "hindi" ? "LIBRARY / HINDI" : "LIBRARY / ENGLISH";
  const coverUri = book.cover
    ? await rasterImageDataUri(
        path.resolve(process.cwd(), "public", book.cover.replace(/^\//, "")),
        {
          width: 352,
          height: 524,
          containWider: true,
          background: COLORS.paperSoft,
          format: "jpeg",
          quality: 86,
        },
      )
    : null;

  const { primary, secondary } = splitBilingualTitle(book.title);
  const rawQuote =
    normalizeBookDescription(book.description ?? "") ||
    cleanText(book.inlineNotes?.[0]);

  // Content area: y=104..518 (midY=311). Cover mat occupies x=70..266; text column x=308..814 (506w).
  const colX = 308;
  const colW = 506;
  const midY = 311;

  const blocks: { height: number; render: (y: number) => string }[] = [];
  let lastTitleIsDeva = false;

  if (secondary) {
    // Bilingual book (e.g. "Aako Baako । आको-बाको")
    const primarySize = primary.length > 26 ? 38 : 50;
    const primaryLines = wrapLatinLines(primary, primarySize, colW, 2, 0.47);
    const primaryLh = Math.round(primarySize * 1.14);
    const primaryH = primaryLines.length * primaryLh;
    blocks.push({
      height: primaryH,
      render: (y) =>
        primaryLines
          .map(
            (line, i) =>
              `<text x="${colX}" y="${y + Math.round(primarySize * 0.85) + i * primaryLh}" font-family="EB Garamond" font-size="${primarySize}" font-weight="400" letter-spacing="${(-primarySize * 0.01).toFixed(2)}" fill="${COLORS.paperText}">${escapeXml(line)}</text>`,
          )
          .join("\n  "),
    });

    const secDeva = await renderDevaBlock({
      text: secondary,
      fontSize: secondary.length > 20 ? 44 : 58,
      color: COLORS.paperBody,
      maxWidth: colW,
      maxHeight: 160,
    });
    if (secDeva) {
      lastTitleIsDeva = true;
      blocks.push({
        height: secDeva.height + 12,
        render: (y) =>
          `<image href="${secDeva.dataUri}" x="${colX}" y="${y + 12}" width="${secDeva.width}" height="${secDeva.height}"/>`,
      });
    }
  } else if (DEVANAGARI_RE.test(primary)) {
    const devaSize = primary.length > 36 ? 40 : primary.length > 22 ? 48 : 58;
    const devaTitle = await renderDevaBlock({
      text: primary,
      fontSize: devaSize,
      color: COLORS.paperText,
      maxWidth: colW,
      maxHeight: rawQuote ? 190 : 300,
    });
    if (devaTitle) {
      lastTitleIsDeva = true;
      blocks.push({
        height: devaTitle.height,
        render: (y) =>
          `<image href="${devaTitle.dataUri}" x="${colX}" y="${y}" width="${devaTitle.width}" height="${devaTitle.height}"/>`,
      });
    }
  } else {
    const titleSize =
      primary.length > 65 ? 36 : primary.length > 42 ? 42 : primary.length > 24 ? 48 : 54;
    const titleLines = wrapLatinLines(primary, titleSize, colW, rawQuote ? 3 : 5, 0.47);
    const titleLh = Math.round(titleSize * 1.16);
    const titleH = titleLines.length * titleLh;
    blocks.push({
      height: titleH,
      render: (y) =>
        titleLines
          .map(
            (line, i) =>
              `<text x="${colX}" y="${y + Math.round(titleSize * 0.85) + i * titleLh}" font-family="EB Garamond" font-size="${titleSize}" font-weight="400" letter-spacing="${(-titleSize * 0.012).toFixed(2)}" fill="${COLORS.paperText}">${escapeXml(line)}</text>`,
          )
          .join("\n  "),
    });
  }

  // Accent bar: Pango trims Devanagari images to the ink, so add 18px breathing room below them.
  const barExtra = lastTitleIsDeva ? 18 : 0;
  blocks.push({
    height: 28 + barExtra,
    render: (y) =>
      `<rect x="${colX}" y="${y + 16 + barExtra}" width="76" height="2" fill="${COLORS.borderStrong}"/>`,
  });

  // Optional quote / description
  if (rawQuote) {
    if (DEVANAGARI_RE.test(rawQuote)) {
      const devaQuote = await renderDevaBlock({
        text: rawQuote,
        fontSize: 19,
        color: COLORS.paperMuted,
        maxWidth: colW,
        maxHeight: 124,
        lineSpacingRatio: 0.36,
      });
      if (devaQuote) {
        blocks.push({
          height: devaQuote.height + 10,
          render: (y) =>
            `<image href="${devaQuote.dataUri}" x="${colX}" y="${y + 10}" width="${devaQuote.width}" height="${devaQuote.height}"/>`,
        });
      }
    } else {
      const quoteLines = wrapLatinLines(rawQuote, 19, colW, 3, 0.52);
      if (quoteLines.length) {
        const lh = 28;
        blocks.push({
          height: quoteLines.length * lh + 10,
          render: (y) =>
            quoteLines
              .map(
                (line, i) =>
                  `<text x="${colX}" y="${y + 26 + i * lh}" font-family="Schibsted Grotesk" font-size="19" font-weight="400" fill="${COLORS.paperMuted}">${escapeXml(line)}</text>`,
              )
              .join("\n  "),
        });
      }
    }
  }

  const totalH = blocks.reduce((sum, b) => sum + b.height, 0);
  let curY = Math.round(midY - totalH / 2);
  const centerMarkup = blocks
    .map((b) => {
      const out = b.render(curY);
      curY += b.height;
      return out;
    })
    .join("\n  ");

  // Author in footer left (may be Devanagari or Latin)
  const authorClean = cleanText(book.author);
  let authorMarkup = "";
  if (authorClean) {
    if (DEVANAGARI_RE.test(authorClean)) {
      const devaAuthor = await renderDevaBlock({
        text: authorClean,
        fontSize: 18,
        color: COLORS.paperMuted,
        maxWidth: 460,
        maxHeight: 40,
      });
      if (devaAuthor) {
        authorMarkup = `<image href="${devaAuthor.dataUri}" x="68" y="${Math.round(552 - devaAuthor.height / 2)}" width="${devaAuthor.width}" height="${devaAuthor.height}"/>`;
      }
    } else {
      const safeAuthor = authorClean.length > 52 ? `${authorClean.slice(0, 49).trimEnd()}...` : authorClean;
      authorMarkup = `<text x="68" y="556" font-family="Schibsted Grotesk" font-size="17" font-weight="500" fill="${COLORS.paperMuted}">${escapeXml(safeAuthor)}</text>`;
    }
  }

  // Tilted book plate on left (matching F8 07: 192x278 mat with 8px padding around 176x262 cover, rotated -2.5deg)
  const coverMarkup = coverUri
    ? `<g transform="translate(172 311) rotate(-2.5)">
    <rect x="-92" y="-131" width="192" height="278" rx="2" fill="#050405" opacity="0.14"/>
    <rect x="-96" y="-139" width="192" height="278" rx="2" fill="${COLORS.paperSoft}" stroke="${COLORS.borderPaper}" stroke-width="1"/>
    <image href="${coverUri}" x="-88" y="-131" width="176" height="262" preserveAspectRatio="xMidYMid slice"/>
  </g>`
    : `<g transform="translate(172 311) rotate(-2.5)">
    <rect x="-92" y="-131" width="192" height="278" rx="2" fill="#050405" opacity="0.12"/>
    <rect x="-96" y="-139" width="192" height="278" rx="2" fill="${COLORS.paperSoft}" stroke="${COLORS.borderPaper}" stroke-width="1"/>
    <rect x="-82" y="-125" width="164" height="250" fill="none" stroke="${COLORS.borderPaper}" stroke-width="1" stroke-dasharray="3 4"/>
    <text x="0" y="6" font-family="IBM Plex Mono" font-size="13" font-weight="400" letter-spacing="1.4" fill="${COLORS.paperSubtle}" text-anchor="middle">BOOK</text>
  </g>`;

  const svg = `<svg width="${OG_WIDTH}" height="${OG_HEIGHT}" viewBox="0 0 ${OG_WIDTH} ${OG_HEIGHT}" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <clipPath id="book-plate-clip">
      <rect x="24" y="24" width="1152" height="582" rx="3"/>
    </clipPath>
  </defs>
  <rect width="${OG_WIDTH}" height="${OG_HEIGHT}" fill="${COLORS.bg}"/>
  <rect x="24" y="24" width="1152" height="582" rx="3" fill="${COLORS.paper}" stroke="${COLORS.borderPaper}" stroke-width="1"/>
  <g clip-path="url(#book-plate-clip)">
    ${embedVultureSvg("vulture-light-red.svg", { x: 840, y: 144, width: 342 })}
  </g>
  <text x="68" y="84" font-family="Schibsted Grotesk" font-size="18" font-weight="600" letter-spacing="-0.18" fill="${COLORS.paperText}">Ritik Patni</text>
  <text x="1132" y="83" font-family="IBM Plex Mono" font-size="15" font-weight="400" letter-spacing="1.5" fill="${COLORS.paperSubtle}" text-anchor="end">${escapeXml(sectionLabel)}</text>
  <line x1="68" y1="104" x2="1132" y2="104" stroke="${COLORS.borderPaper}" stroke-width="1"/>
  ${coverMarkup}
  ${centerMarkup}
  <line x1="68" y1="518" x2="1132" y2="518" stroke="${COLORS.borderPaper}" stroke-width="1"/>
  ${authorMarkup}
  <text x="1132" y="556" font-family="IBM Plex Mono" font-size="15" font-weight="400" fill="${COLORS.paperSubtle}" text-anchor="end">ritikpatni.me/library</text>
</svg>`;

  return renderOgResponse(svg, "public, max-age=31536000, immutable");
}
