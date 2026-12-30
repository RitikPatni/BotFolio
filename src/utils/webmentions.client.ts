/**
 * Client-side Webmentions loader for blog posts via webmention.io JF2 API.
 * Fetches after window load, counts like-of / in-reply-to / repost-of only,
 * renders safely with textContent (no avatar fetches), and fails silently.
 */

const WEBMENTION_API = "https://webmention.io/api/mentions.jf2";
const PER_PAGE = "50";
const MAX_EXCERPT_CHARS = 280;

const RELATIVE_UNITS: ReadonlyArray<readonly [Intl.RelativeTimeFormatUnit, number]> = [
  ["year", 60 * 60 * 24 * 365],
  ["month", 60 * 60 * 24 * 30],
  ["week", 60 * 60 * 24 * 7],
  ["day", 60 * 60 * 24],
  ["hour", 60 * 60],
  ["minute", 60],
];

const BLOCK_TAGS = "br, p, div, li, blockquote, pre, h1, h2, h3, h4, h5, h6, tr, td, th, hr";

type Jf2Author = {
  name?: unknown;
  url?: unknown;
};

type Jf2Content =
  | string
  | {
      text?: unknown;
      html?: unknown;
    };

type Jf2Entry = {
  author?: Jf2Author;
  url?: unknown;
  published?: unknown;
  "wm-received"?: unknown;
  "wm-source"?: unknown;
  "wm-property"?: unknown;
  "wm-private"?: unknown;
  content?: Jf2Content;
};

type Jf2Feed = {
  children?: unknown;
};

type ParsedReply = {
  author: string;
  url: string | null;
  excerpt: string;
  timestamp: string | null;
  relativeTime: string | null;
  epochMs: number | null;
};

type ParsedMentions = {
  likes: number;
  reposts: number;
  replies: ParsedReply[];
};

function safeHttpUrl(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      return parsed.toString();
    }
  } catch {
    return null;
  }
  return null;
}

function hostnameLabel(url: string | null): string | null {
  if (!url) return null;
  try {
    return new URL(url).hostname.replace(/^www\./i, "") || null;
  } catch {
    return null;
  }
}

function stripHtml(raw: string): string {
  if (!raw) return "";
  if (typeof DOMParser !== "undefined") {
    const doc = new DOMParser().parseFromString(raw, "text/html");
    doc.body.querySelectorAll("script, style").forEach((node) => node.remove());
    doc.body.querySelectorAll(BLOCK_TAGS).forEach((el) => {
      el.before(" ");
      el.after(" ");
    });
    return (doc.body.textContent ?? "").replace(/\s+/g, " ").trim();
  }
  return raw.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
}

function extractExcerpt(content: Jf2Content | undefined): string {
  if (!content) return "";
  let plain = "";
  if (typeof content === "string") {
    plain = content.replace(/\s+/g, " ").trim();
  } else {
    const text = typeof content.text === "string" ? content.text.replace(/\s+/g, " ").trim() : "";
    if (text) {
      plain = text;
    } else if (typeof content.html === "string" && content.html.trim()) {
      plain = stripHtml(content.html);
    }
  }
  if (plain.length <= MAX_EXCERPT_CHARS) return plain;
  return `${plain.slice(0, MAX_EXCERPT_CHARS - 1).trimEnd()}\u2026`;
}

function formatRelativeTime(iso: string, nowMs = Date.now()): string | null {
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return null;
  const diffSeconds = Math.round((ms - nowMs) / 1000);
  if (Math.abs(diffSeconds) < 60) return "just now";
  const rtf = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
  for (const [unit, seconds] of RELATIVE_UNITS) {
    if (Math.abs(diffSeconds) >= seconds) {
      return rtf.format(Math.trunc(diffSeconds / seconds), unit);
    }
  }
  return "just now";
}

function parseMentions(feed: Jf2Feed): ParsedMentions {
  const result: ParsedMentions = { likes: 0, reposts: 0, replies: [] };
  if (!Array.isArray(feed.children)) return result;

  for (const raw of feed.children) {
    if (!raw || typeof raw !== "object") continue;
    const item = raw as Jf2Entry;
    if (item["wm-private"] === true) continue;

    const prop = item["wm-property"];
    if (prop === "like-of") {
      result.likes += 1;
      continue;
    }
    if (prop === "repost-of") {
      result.reposts += 1;
      continue;
    }
    if (prop !== "in-reply-to") continue;

    const url =
      safeHttpUrl(item.url) ??
      safeHttpUrl(item["wm-source"]) ??
      safeHttpUrl(item.author?.url);
    const authorName =
      (typeof item.author?.name === "string" ? item.author.name.trim() : "") ||
      hostnameLabel(url) ||
      "Anonymous";
    const rawTime =
      typeof item.published === "string" && item.published.trim()
        ? item.published.trim()
        : typeof item["wm-received"] === "string" && item["wm-received"].trim()
          ? item["wm-received"].trim()
          : null;
    const parsedMs = rawTime ? Date.parse(rawTime) : Number.NaN;
    const epochMs = Number.isNaN(parsedMs) ? null : parsedMs;
    const relativeTime = epochMs !== null && rawTime ? formatRelativeTime(rawTime) : null;

    result.replies.push({
      author: authorName,
      url,
      excerpt: extractExcerpt(item.content),
      timestamp: relativeTime ? rawTime : null,
      relativeTime,
      epochMs,
    });
  }

  result.replies.sort((a, b) => {
    if (a.epochMs === null && b.epochMs === null) return 0;
    if (a.epochMs === null) return 1;
    if (b.epochMs === null) return -1;
    return b.epochMs - a.epochMs;
  });

  return result;
}

function resolveTargetUrl(section: HTMLElement): string {
  const explicit = section.dataset.webmentionsTarget?.trim();
  if (explicit) return explicit;
  const canonical = document
    .querySelector<HTMLLinkElement>('link[rel="canonical"]')
    ?.href?.trim();
  return canonical || window.location.href;
}

function appendCount(list: HTMLElement, count: number, singular: string, plural: string): void {
  if (count <= 0) return;
  const item = document.createElement("li");
  item.className = "webmentions__count";
  const num = document.createElement("span");
  num.className = "webmentions__count-num";
  num.textContent = String(count);
  const label = document.createElement("span");
  label.textContent = count === 1 ? singular : plural;
  item.append(num, " ", label);
  list.append(item);
}

function renderMentions(section: HTMLElement, parsed: ParsedMentions): void {
  const total = parsed.likes + parsed.replies.length + parsed.reposts;
  if (total === 0) return;

  const countsList = section.querySelector<HTMLElement>("[data-webmentions-counts]");
  const repliesList = section.querySelector<HTMLElement>("[data-webmentions-replies]");
  if (!countsList || !repliesList) return;

  countsList.replaceChildren();
  appendCount(countsList, parsed.likes, "Like", "Likes");
  appendCount(countsList, parsed.replies.length, "Reply", "Replies");
  appendCount(countsList, parsed.reposts, "Repost", "Reposts");

  repliesList.replaceChildren();
  if (parsed.replies.length > 0) {
    for (const reply of parsed.replies) {
      const li = document.createElement("li");
      li.className = "webmentions__reply";

      const meta = document.createElement("div");
      meta.className = "webmentions__reply-meta";

      if (reply.url) {
        const link = document.createElement("a");
        link.className = "webmentions__author";
        link.href = reply.url;
        link.rel = "noopener noreferrer ugc";
        link.textContent = reply.author;
        meta.append(link);
      } else {
        const author = document.createElement("span");
        author.className = "webmentions__author webmentions__author--plain";
        author.textContent = reply.author;
        meta.append(author);
      }

      if (reply.timestamp && reply.relativeTime) {
        const time = document.createElement("time");
        time.className = "webmentions__time";
        time.dateTime = reply.timestamp;
        time.textContent = reply.relativeTime;
        meta.append(time);
      }

      li.append(meta);

      if (reply.excerpt) {
        const excerpt = document.createElement("p");
        excerpt.className = "webmentions__excerpt";
        excerpt.textContent = reply.excerpt;
        li.append(excerpt);
      }

      repliesList.append(li);
    }
    repliesList.hidden = false;
  } else {
    repliesList.hidden = true;
  }

  section.hidden = false;
}

async function fetchAndRender(section: HTMLElement, signal: AbortSignal): Promise<void> {
  const target = resolveTargetUrl(section);
  if (!target || section.dataset.webmentionsState === target) return;

  const url = new URL(WEBMENTION_API);
  url.searchParams.set("target", target);
  url.searchParams.set("per-page", PER_PAGE);
  url.searchParams.set("sort-by", "published");
  url.searchParams.set("sort-dir", "down");

  let feed: Jf2Feed;
  try {
    const response = await fetch(url.toString(), {
      method: "GET",
      headers: { accept: "application/jf2+json, application/json" },
      signal,
    });
    if (!response.ok) return;
    const json: unknown = await response.json();
    if (!json || typeof json !== "object") return;
    feed = json as Jf2Feed;
  } catch {
    return;
  }

  if (signal.aborted || !section.isConnected) return;
  section.dataset.webmentionsState = target;
  renderMentions(section, parseMentions(feed));
}

let activeController: AbortController | undefined;
let activeSection: HTMLElement | undefined;
let bound = false;

function mountWebmentions(): void {
  const section = document.querySelector<HTMLElement>("[data-webmentions]");
  if (!section) {
    activeController?.abort();
    activeController = undefined;
    activeSection = undefined;
    return;
  }

  // ClientRouter runs component scripts before dispatching astro:page-load on the same element.
  if (section === activeSection && activeController && !activeController.signal.aborted) {
    return;
  }

  activeController?.abort();
  activeSection = section;

  const controller = new AbortController();
  activeController = controller;

  const start = () => {
    if (controller.signal.aborted || !section.isConnected) return;
    void fetchAndRender(section, controller.signal);
  };

  if (document.readyState === "complete") {
    start();
  } else {
    window.addEventListener("load", start, { once: true, signal: controller.signal });
  }
}

export function bindWebmentions(): void {
  if (bound) {
    mountWebmentions();
    return;
  }
  bound = true;

  mountWebmentions();
  document.addEventListener("astro:page-load", mountWebmentions);
  document.addEventListener("astro:before-swap", () => {
    activeController?.abort();
    activeController = undefined;
    activeSection = undefined;
  });
}
