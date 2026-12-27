const normalizeWhitespace = (value: string) =>
  value.replace(/\s+/g, " ").trim();

export const stripMarkdown = (value: string): string =>
  normalizeWhitespace(
    (value || "")
      .replace(/!\[[^\]]*\]\([^)]+\)/g, "") // images
      .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1") // links -> text
      .replace(/\[([^\]]+)\]\(?[^)]*\)?/g, "$1") // links with missing/partial paren
      .replace(/https?:\/\/\S+/g, "") // bare urls
      .replace(/^#{1,6}\s+/gm, "") // heading hashes
      .replace(/[📚😃✨⭐🔥💡🚀✅❌⚠️📝📖🔗👀]/gu, "") // emoji heading markers
      .replace(/\b(To Read|To Watch|Notes?|Links?|Resources?)\b\s*/gi, "") // leftover heading words
      .replace(/[*_~`>#]/g, " "), // residual markdown punctuation
  );

export const excerpt = (value: string, max = 160): string => {
  const clean = stripMarkdown(value || "");
  if (clean.length <= max) {
    return clean;
  }

  const slice = clean.slice(0, max);
  const lastSpace = slice.lastIndexOf(" ");
  const cut = lastSpace > 40 ? lastSpace : max;

  return `${clean.slice(0, cut).trimEnd()}…`;
};

/* Insert zero-width break points inside raw URLs, CamelCase hashtags, and
   slash-joined prose tokens while leaving HTML tags, entities, and code blocks intact. */
export const insertWordBreaks = (html: string): string => {
  let inCode = 0;
  return html
    .split(/(<[^>]+>)/g)
    .map((part) => {
      if (part.startsWith("<")) {
        if (/^<(?:code|pre)\b/i.test(part)) inCode += 1;
        else if (/^<\/(?:code|pre)\b/i.test(part)) inCode = Math.max(0, inCode - 1);
        return part;
      }
      if (inCode > 0) return part;
      return part
        .replace(/(?:https?:\/\/|pic\.twitter\.com\/)[^\s<]+/gi, (url) =>
          url
            .replace(/(:\/\/|&amp;|[/?=._-])/g, "$1<wbr />")
            .replace(/(?<=[a-z0-9])(?=[A-Z])/g, "<wbr />"),
        )
        .replace(/(?<!&)#[A-Za-z0-9_]+/g, (tag) =>
          tag.replace(/(?<=[a-z0-9])(?=[A-Z])/g, "<wbr />"),
        )
        .replace(/(?<=[A-Za-z0-9])\/(?=[A-Za-z0-9])/g, "/<wbr />");
    })
    .join("");
};
