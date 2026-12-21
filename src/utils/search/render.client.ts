import type { Segment } from "./search.ts";

/* Text nodes and <mark> elements only: no string is ever parsed as HTML. */
export const fillSegments = (element: Element, segments: Segment[]) =>
  element.replaceChildren(
    ...segments.map(({ text, hit }) => {
      if (!hit) return text;
      const mark = document.createElement("mark");
      mark.className = "search-mark";
      mark.textContent = text;
      return mark;
    }),
  );

export const cloneRow = (template: HTMLTemplateElement) =>
  (template.content.cloneNode(true) as DocumentFragment).firstElementChild as HTMLElement;
