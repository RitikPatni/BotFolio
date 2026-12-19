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
  frontend: { label: "Frontend", description: "CSS, HTML, JS, browser APIs, typography" },
  reading: { label: "Reading", description: "Weekly reading digests" },
  devtools: { label: "Devtools", description: "CI/CD, GitLab, Commitizen, npm, Netlify, workflow, shortcuts" },
  obsidian: { label: "Obsidian", description: "Dataview, Templater, Publish, Obsidian CSS" },
  notes: { label: "Notes", description: "Frameworks, curiosities, opinions, general TILs" },
  ai: { label: "AI", description: "AI workflows, multi-model tooling" },
  photography: { label: "Photography", description: "Field notes, camera craft" },
} satisfies Record<BlogTag, { label: string; description: string }>;
