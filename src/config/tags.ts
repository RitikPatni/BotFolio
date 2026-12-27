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
      "Weekly posts gather articles and links I saved while reading about the web, writing, and nature.",
  },
  devtools: {
    label: "Devtools",
    description:
      "Setup guides and quick tips cover release pipelines, npm packaging, review loops, and shortcuts.",
  },
  obsidian: {
    label: "Obsidian",
    description:
      "Tweaks for Obsidian span Templater scripts, custom CSS fixes, Publish domains, and hiding text.",
  },
  notes: {
    label: "Notes",
    description:
      "Small discoveries outside software live here, from chemistry and tally marks to USB-C cables.",
  },
  ai: {
    label: "AI",
    description:
      "Practical workflows show how to pair AI coding agents with review loops before code ships.",
  },
  photography: {
    label: "Photography",
    description:
      "Camera notes from wildlife, bird, and macro walks focus on framing details in the field.",
  },
} satisfies Record<BlogTag, { label: string; description: string }>;
