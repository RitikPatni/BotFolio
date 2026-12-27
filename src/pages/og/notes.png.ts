import { buildPaperPlateCardSvg, renderOgResponse } from "./_shared";

/* Keep in sync with the hero lead in src/pages/blog/index.astro. */
const LEAD = "Notes on frontend engineering, plus weekly reading lists.";

export async function GET() {
  const svg = await buildPaperPlateCardSvg({
    sectionLabel: "Notes",
    title: "Notes",
    subtitle: LEAD,
    footerLeft: "ritikpatni.me/blog",
    showAccentBar: true,
  });

  /* Versioned via ?v=4 in rendered HTML; keep a modest max-age for direct hits. */
  return renderOgResponse(svg, "public, max-age=86400");
}
