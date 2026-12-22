export type NowSegment =
  | string
  | {
      type: "cite";
      text: string;
      lang?: string;
      script?: "devanagari" | "latin";
    }
  | {
      type: "link";
      text: string;
      href: string;
    };

export type NowItem = string | readonly NowSegment[];

export type NowSection = {
  id: string;
  title: string;
  items: readonly NowItem[];
};

export type NowPageData = {
  title: string;
  lead: string;
  /** ISO 8601 year-month (YYYY-MM) or date (YYYY-MM-DD). */
  updatedAt: string;
  sections: readonly NowSection[];
  footnote: readonly NowSegment[];
};

const UPDATED_AT_PATTERN = /^(\d{4})-(\d{2})(?:-(\d{2}))?$/;

const MONTH_YEAR_FORMATTER = new Intl.DateTimeFormat("en-US", {
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});

export function formatNowUpdated(updatedAt: string): string {
  const match = UPDATED_AT_PATTERN.exec(updatedAt);
  if (!match) {
    throw new Error(
      `Invalid now updatedAt value (expected YYYY-MM or YYYY-MM-DD): ${updatedAt}`,
    );
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  if (month < 1 || month > 12) {
    throw new Error(`Invalid now updatedAt month: ${updatedAt}`);
  }
  if (match[3] !== undefined) {
    const day = Number(match[3]);
    const check = new Date(Date.UTC(year, month - 1, day));
    if (
      check.getUTCFullYear() !== year ||
      check.getUTCMonth() !== month - 1 ||
      check.getUTCDate() !== day
    ) {
      throw new Error(`Invalid now updatedAt day: ${updatedAt}`);
    }
  }
  const date = new Date(Date.UTC(year, month - 1, 1));
  return `Updated ${MONTH_YEAR_FORMATTER.format(date)}`;
}

/**
 * Single source of truth for /now.
 * Future monthly refreshes only require editing this file.
 */
export const NOW_PAGE: NowPageData = {
  title: "Now",
  lead: "What I am focused on right now, from Hyderabad.",
  updatedAt: "2026-12-22",
  sections: [
    {
      id: "now-work",
      title: "Work & craft",
      items: [
        "Building and refining design systems, editorial web interfaces, and frontend architecture.",
        "Polishing this site in public: recently shipped full-text search, a cleaner archive, structured data, and a quieter contact ledger, with a few more small craft improvements queued.",
        "Experimenting with personal AI agent workflows for coding, research, and daily operations, figuring out where automation genuinely saves time and where human judgment has to stay in the loop.",
      ],
    },
    {
      id: "now-photography",
      title: "Photography",
      items: [
        "Editing and sequencing wildlife frames from Bandhavgarh, leaning into light, mood, and habitat over close-up checklists.",
        "Planning a winter self-drive to Ranthambore for early next year.",
      ],
    },
    {
      id: "now-reading",
      title: "Reading",
      items: [
        [
          "Currently reading ",
          {
            type: "cite",
            text: "दीवार में एक खिड़की रहती थी",
            lang: "hi",
            script: "devanagari",
          },
          " (",
          {
            type: "cite",
            text: "Deewar Mein Ek Khidki Rehti Thi",
            script: "latin",
          },
          ") by Vinod Kumar Shukla.",
        ],
      ],
    },
    {
      id: "now-away",
      title: "Away from the screen",
      items: [
        "Calisthenics and yoga to keep strength and mobility steady alongside long desk hours.",
      ],
    },
  ],
  footnote: [
    "This is a ",
    {
      type: "link",
      text: "now page",
      href: "https://nownownow.com/about",
    },
    ", inspired by Derek Sivers. If you have your own site, you should make one too.",
  ],
};
