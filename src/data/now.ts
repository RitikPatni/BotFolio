import type { CurrentBook } from "../utils/library.ts";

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
  /** ISO 8601 date (YYYY-MM-DD). */
  updatedAt: string;
  sections: readonly NowSection[];
  footnote: readonly NowSegment[];
};

const DEVANAGARI_RE = /[\u0900-\u097F]/;

const READING_DISPLAY_OVERRIDES: Record<
  string,
  { transliteration?: string; authorLatin?: string }
> = {
  "deewar-mein-ek-khidki-rehti-thi": {
    transliteration: "Deewar Mein Ek Khidki Rehti Thi",
    authorLatin: "Vinod Kumar Shukla",
  },
};

export const buildNowReadingItem = (
  currentBook: CurrentBook | null,
  fallback: NowItem,
): NowItem => {
  if (!currentBook) {
    return fallback;
  }

  const override = READING_DISPLAY_OVERRIDES[currentBook.slug];
  const isHindiTitle = DEVANAGARI_RE.test(currentBook.title);
  const segments: NowSegment[] = [
    "Currently reading ",
    isHindiTitle
      ? {
          type: "cite",
          text: currentBook.title,
          lang: "hi",
          script: "devanagari",
        }
      : {
          type: "cite",
          text: currentBook.title,
          script: "latin",
        },
  ];

  if (override?.transliteration) {
    segments.push(
      " (",
      {
        type: "cite",
        text: override.transliteration,
        script: "latin",
      },
      ")",
    );
  }

  const author = override?.authorLatin ?? currentBook.author;
  if (author) {
    if (DEVANAGARI_RE.test(author)) {
      segments.push(
        " by ",
        {
          type: "cite",
          text: author,
          lang: "hi",
          script: "devanagari",
        },
        ".",
      );
    } else {
      segments.push(` by ${author}.`);
    }
  } else {
    segments.push(".");
  }

  return segments;
};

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
        "Redesigned this site, with a new library of the books I've read.",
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
