import { getCollection, type CollectionEntry } from "astro:content";
import { BLOG_TAGS, BLOG_TAG_META, type BlogTag } from "../config/tags";
import { dateTimestamp } from "./date";

/* A topic gets a page once it has this many published notes. */
export const MIN_TAG_POSTS = 3;

export type TagPage = {
  tag: BlogTag;
  label: string;
  description: string;
  posts: CollectionEntry<"blog">[]; // published, newest first
};

/* Topics with a page, by post count, then label (ties read alphabetically). */
export async function getTagPages(): Promise<TagPage[]> {
  const published = await getCollection("blog", ({ data }) => !data.draft);
  return BLOG_TAGS.map((tag) => ({
    tag,
    ...BLOG_TAG_META[tag],
    posts: published
      .filter((post) => post.data.tags.includes(tag))
      .sort((a, b) => dateTimestamp(b.data.date) - dateTimestamp(a.data.date)),
  }))
    .filter(({ posts }) => posts.length >= MIN_TAG_POSTS)
    .sort((a, b) => b.posts.length - a.posts.length || a.label.localeCompare(b.label, "en"));
}

export const postCount = (n: number) => `${n} ${n === 1 ? "post" : "posts"}`;
