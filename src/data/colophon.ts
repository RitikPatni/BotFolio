export type ColophonSegment =
  | string
  | {
      type: "link";
      text: string;
      href: string;
    };

export type ColophonItem = string | readonly ColophonSegment[];

export type ColophonSection = {
  id: string;
  title: string;
  items: readonly ColophonItem[];
};

export type ColophonPageData = {
  title: string;
  lead: string;
  /** ISO 8601 year-month (YYYY-MM) or date (YYYY-MM-DD). */
  updatedAt: string;
  sections: readonly ColophonSection[];
};

/**
 * Single source of truth for /colophon.
 * Future updates only require editing this file.
 */
export const COLOPHON_PAGE: ColophonPageData = {
  title: "Colophon",
  lead: "How this site is made.",
  updatedAt: "2026-12-22",
  sections: [
    {
      id: "colophon-built-with",
      title: "Built with",
      items: [
        "Astro, with Sass and Open Props for styling.",
        "Pagefind for search.",
        "Hosted on Cloudflare Pages.",
      ],
    },
    {
      id: "colophon-type",
      title: "Type",
      items: [
        "EB Garamond (headings), Schibsted Grotesk (body), IBM Plex Mono (dates, details), and Tiro Devanagari Hindi (Hindi), served from this site.",
      ],
    },
    {
      id: "colophon-measuring",
      title: "Measuring",
      items: [
        "Umami, which I host myself.",
      ],
    },
    {
      id: "colophon-process",
      title: "Process",
      items: [
        "Designed on Doop before it is built.",
        [
          "Built and reviewed with AI. ",
          {
            type: "link",
            text: "How I use it",
            href: "/ai",
          },
          ".",
        ],
      ],
    },
  ],
};
