import { getCollection } from "astro:content";
import { formatDisplayDate } from "../../../utils/date";
import { buildPaperPlateCardSvg, renderOgResponse } from "../_shared";

export async function getStaticPaths() {
  const posts = await getCollection("blog", ({ data }) => !data.draft);
  return posts.map((post) => ({
    params: { slug: post.id.replace(/\.md$/, "") },
    props: { post },
  }));
}

export async function GET({ props }: { props: { post: any } }) {
  const { post } = props;
  const slug = post.id.replace(/\.md$/, "");
  const isWeekly = /^\d{4}-w\d+$/.test(slug);
  const dateLabel = post.data.date ? formatDisplayDate(post.data.date) : "ritikpatni.me/blog";

  const svg = await buildPaperPlateCardSvg({
    sectionLabel: isWeekly ? "Notes / Newsletter" : "Notes",
    title: post.data.title || "Notes",
    footerLeft: dateLabel,
  });

  return renderOgResponse(svg, "public, max-age=31536000, immutable");
}
