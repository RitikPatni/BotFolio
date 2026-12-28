import { getCollection } from "astro:content";
import { formatDisplayDate } from "../../../utils/date";
import { buildPaperPlateCardSvg, renderOgResponse } from "../_shared";

/* Approved Doop frame F8 06 OG Longest Real Post (1200x630). */
export async function getStaticPaths() {
  const items = await getCollection("newsletter", ({ data }) => !data.draft);
  return items.map((item) => ({
    params: { slug: item.id.replace(/\.md$/, "") },
    props: { item },
  }));
}

export async function GET({ props }: { props: { item: any } }) {
  const { item } = props;
  const dateLabel = item.data.date ? formatDisplayDate(item.data.date) : "ritikpatni.me/archive";

  const svg = await buildPaperPlateCardSvg({
    sectionLabel: "Notes / Newsletter",
    title: item.data.title || "Newsletter",
    footerLeft: dateLabel,
  });

  return renderOgResponse(svg, "public, max-age=31536000, immutable");
}
