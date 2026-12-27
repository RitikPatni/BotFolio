import { getCollection } from "astro:content";
import { buildPaperPlateCardSvg, renderOgResponse } from "./_shared";

export async function GET() {
  const entries = await getCollection("resume");
  const role = entries[0]?.data.role ?? "";

  const svg = await buildPaperPlateCardSvg({
    sectionLabel: "Resume",
    title: "Ritik Patni, Resume",
    subtitle: role,
    footerLeft: "ritikpatni.me/resume",
    showAccentBar: true,
  });

  /* Not immutable: the URL has no version, so role updates must reach caches. */
  return renderOgResponse(svg, "public, max-age=86400");
}
