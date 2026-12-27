import type { CurrentBook, LibraryBook } from "../utils/library.ts";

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
  fallbackRecent: LibraryBook | null = null,
): NowItem | null => {
  const book = currentBook ?? fallbackRecent;
  if (!book) {
    return null;
  }

  const prefix = currentBook ? "Currently reading " : "Recently finished ";
  const override = READING_DISPLAY_OVERRIDES[book.slug];
  const isHindiTitle = DEVANAGARI_RE.test(book.title);
  const segments: NowSegment[] = [
    prefix,
    isHindiTitle
      ? {
          type: "cite",
          text: book.title,
          lang: "hi",
          script: "devanagari",
        }
      : {
          type: "cite",
          text: book.title,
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

  const author = override?.authorLatin ?? book.author;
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
      items: [],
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
