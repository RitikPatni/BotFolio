export type AiSection = {
  id: string;
  title: string;
  items: readonly string[];
};

export type AiPageData = {
  title: string;
  lead: string;
  /** ISO 8601 year-month (YYYY-MM) or date (YYYY-MM-DD). */
  updatedAt: string;
  sections: readonly AiSection[];
};

const UPDATED_AT_PATTERN = /^(\d{4})-(\d{2})(?:-(\d{2}))?$/;

const MONTH_YEAR_FORMATTER = new Intl.DateTimeFormat("en-US", {
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});

export function formatAiUpdated(updatedAt: string): string {
  const match = UPDATED_AT_PATTERN.exec(updatedAt);
  if (!match) {
    throw new Error(
      `Invalid ai updatedAt value (expected YYYY-MM or YYYY-MM-DD): ${updatedAt}`,
    );
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  if (month < 1 || month > 12) {
    throw new Error(`Invalid ai updatedAt month: ${updatedAt}`);
  }
  if (match[3] !== undefined) {
    const day = Number(match[3]);
    const check = new Date(Date.UTC(year, month - 1, day));
    if (
      check.getUTCFullYear() !== year ||
      check.getUTCMonth() !== month - 1 ||
      check.getUTCDate() !== day
    ) {
      throw new Error(`Invalid ai updatedAt day: ${updatedAt}`);
    }
  }
  const date = new Date(Date.UTC(year, month - 1, 1));
  return `Updated ${MONTH_YEAR_FORMATTER.format(date)}`;
}

/**
 * Single source of truth for /ai.
 * Future updates only require editing this file.
 */
export const AI_PAGE: AiPageData = {
  title: "AI",
  lead: "How I use AI, and where I stop.",
  updatedAt: "2026-12-22",
  sections: [
    {
      id: "ai-does",
      title: "What it does for me",
      items: [
        "Writes much of the code for this site, from specs I approve.",
        "Reviews that code in a separate pass before I see it.",
        "Helps with research and the small daily chores of running things.",
      ],
    },
    {
      id: "ai-mine",
      title: "What stays mine",
      items: [
        "I approve designs before they are built.",
        "I merge every change myself.",
        "The photographs are mine. I do not publish AI-generated images as photography.",
      ],
    },
  ],
};
