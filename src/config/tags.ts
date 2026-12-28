/* Curated blog topics. One source for the content schema (PR 4a),
   tag pages (PR 4b) and post/index links (PR 4c). */
export const BLOG_TAGS = [
  "frontend",
  "reading",
  "devtools",
  "obsidian",
  "notes",
  "ai",
  "photography",
] as const;

export type BlogTag = (typeof BLOG_TAGS)[number];

export const BLOG_TAG_META = {
  frontend: {
    label: "Frontend",
    description:
      "I collect small CSS, HTML, and JavaScript findings on styling, web fonts, and browser behavior.",
  },
  reading: {
    label: "Reading",
    description:
      "Weekly lists of links I read, mostly about the web, AI, writing, photography, and nature.",
  },
  devtools: {
    label: "Devtools",
    description:
      "Short notes on release tools, npm keywords, browser shortcuts, and reviewing AI-written code.",
  },
  obsidian: {
    label: "Obsidian",
    description:
      "How to customize Obsidian with Templater scripts and CSS, hide text, and use a custom domain.",
  },
  notes: {
    label: "Notes",
    description:
      "Things I learned outside of code, like how tally marks vary by region and what mercury does to gold.",
  },
  ai: {
    label: "AI",
    description:
      "How to use separate AI agents to write, review, and approve code before it ships.",
  },
  photography: {
    label: "Photography",
    description:
      "Notes from macro walks on how small observations change the way I frame details.",
  },
} satisfies Record<BlogTag, { label: string; description: string }>;
