import { SITE_CONFIG } from "../config/site.ts";
import { isoDate, type DateInput } from "./date.ts";

const CONTEXT = "https://schema.org";

/* The site's origin without a trailing slash, as schema.org ids use it. */
const origin = (site: URL | string) => new URL(site).origin;

const personId = (site: URL | string) => `${origin(site)}/#person`;
const websiteId = (site: URL | string) => `${origin(site)}/#website`;

/* Public profile pages only: mailto: (and any tel:) links never leave the page. */
const profileUrls = () =>
  SITE_CONFIG.socials.map(({ href }) => href).filter((href) => href.startsWith("https://"));

export const buildPerson = (site: URL | string) => ({
  "@type": "Person",
  "@id": personId(site),
  name: SITE_CONFIG.personName,
  url: origin(site),
  jobTitle: SITE_CONFIG.jobTitle,
  sameAs: profileUrls(),
});

export const buildWebSite = (site: URL | string) => ({
  "@type": "WebSite",
  "@id": websiteId(site),
  url: origin(site),
  name: SITE_CONFIG.personName,
  author: { "@id": personId(site) },
  inLanguage: "en",
});

/* Home and About: who the site is about, and the site itself. */
export const buildSiteGraph = (site: URL | string) => ({
  "@context": CONTEXT,
  "@graph": [buildPerson(site), buildWebSite(site)],
});

export type WebPageInput = {
  site: URL | string;
  /** Root-relative, as passed to BaseLayout, so url matches the canonical link. */
  path: string;
  title: string;
  description: string;
  /** ISO 8601 date or year-month (e.g. "2026-12" or "2026-12-22"). */
  dateModified?: string;
};

/* Standalone editorial pages such as /now. */
export const buildWebPage = (page: WebPageInput) => {
  const url = new URL(page.path, page.site).toString();
  return {
    "@context": CONTEXT,
    "@type": "WebPage",
    "@id": `${url}#webpage`,
    url,
    name: page.title,
    description: page.description,
    isPartOf: { "@id": websiteId(page.site) },
    about: { "@id": personId(page.site) },
    author: {
      "@type": "Person",
      "@id": personId(page.site),
      name: SITE_CONFIG.personName,
      url: origin(page.site),
    },
    ...(page.dateModified && { dateModified: page.dateModified }),
    inLanguage: "en",
  };
};

export type BlogPostingInput = {
  site: URL | string;
  /** Root-relative, as passed to BaseLayout, so url matches the canonical link. */
  path: string;
  /** Root-relative OG image, as passed to BaseLayout, so image matches og:image. */
  image: string;
  title: string;
  description: string;
  date: DateInput;
  updated?: DateInput;
  tags: readonly string[];
};

export const buildBlogPosting = (post: BlogPostingInput) => {
  const url = new URL(post.path, post.site).toString();
  return {
    "@context": CONTEXT,
    "@type": "BlogPosting",
    "@id": `${url}#blogposting`,
    url,
    mainEntityOfPage: { "@type": "WebPage", "@id": url },
    headline: post.title,
    description: post.description,
    datePublished: isoDate(post.date),
    dateModified: isoDate(post.updated ?? post.date),
    /* Repeats the name and url: the full Person node is only on / and /about. */
    author: {
      "@type": "Person",
      "@id": personId(post.site),
      name: SITE_CONFIG.personName,
      url: origin(post.site),
    },
    image: new URL(post.image, post.site).toString(),
    ...(post.tags.length > 0 && { keywords: [...post.tags] }),
    inLanguage: "en",
  };
};

const ESCAPES: Record<string, string> = {
  "<": "\\u003c",
  ">": "\\u003e",
  "&": "\\u0026",
  "\u2028": "\\u2028",
  "\u2029": "\\u2029",
};

/* JSON that is safe inside <script>: no "</script>" or "<!--" can appear, and
   JSON.parse still returns the original strings. */
export const serializeJsonLd = (data: object) =>
  JSON.stringify(data).replace(/[<>&\u2028\u2029]/g, (char) => ESCAPES[char]);
