export type AiSection = {
  id: string;
  title: string;
  items: readonly string[];
};

export type AiPageData = {
  title: string;
  lead: string;
  /** ISO 8601 date (YYYY-MM-DD). */
  updatedAt: string;
  sections: readonly AiSection[];
};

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
