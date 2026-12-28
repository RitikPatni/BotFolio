import type {
  GalleryDialogImage,
  GalleryElements,
  GalleryLightboxMetadata,
} from "./photographyLightbox.types";

export type LightboxRenderState = {
  activeIndex: number;
  activeTag: string | null;
};

type RenderContext = {
  images: GalleryDialogImage[];
  elements: GalleryElements;
  state: LightboxRenderState;
  onNavigate: (index: number) => void;
};

export function createLightboxRenderer({
  images,
  elements,
  state,
  onNavigate,
}: RenderContext) {
  const {
    counterElement,
    hashElement,
    titleElement,
    captionMetaElement,
    errorNextButton,
    metadataListElement,
    tagsSectionElement,
    tagListElement,
    relatedSectionElement,
    relatedTitleElement,
    relatedGridElement,
    previousButton,
    nextButton,
  } = elements;

  const renderMetadata = (metadata: GalleryLightboxMetadata) => {
    metadataListElement.replaceChildren();

    const entries = [
      ["Category", metadata.category],
      ["Date", metadata.dateDisplay],
      ["Camera", metadata.camera],
      ["Lens", metadata.lens],
      ["Exposure", metadata.exposure],
    ] as const;

    for (const [label, value] of entries) {
      if (!value) continue;
      const term = document.createElement("dt");
      term.textContent = label;
      const description = document.createElement("dd");
      description.textContent = value;
      metadataListElement.append(term, description);
    }
  };

  const renderCaption = (image: GalleryDialogImage) => {
    const parts = [
      image.dateDisplay || undefined,
      ...image.exposureParts,
    ].filter((part): part is string => Boolean(part));

    captionMetaElement.replaceChildren(
      ...parts.map((text) => {
        const span = document.createElement("span");
        span.textContent = text;
        return span;
      }),
    );
  };

  const renderRelated = (image: GalleryDialogImage, tag: string | null) => {
    const related = tag
      ? images
          .filter((item) => item.index !== image.index && item.tags.includes(tag))
          .slice(0, 3)
      : images
          .filter((item) => item.index !== image.index && item.category === image.category)
          .slice(0, 3);

    state.activeTag = tag;
    relatedGridElement.replaceChildren();

    if (related.length === 0) {
      relatedSectionElement.hidden = true;
      relatedTitleElement.textContent = "";
      return;
    }

    relatedTitleElement.textContent = tag
      ? `More with ${tag}`
      : `More in ${image.category}`;
    relatedSectionElement.hidden = false;

    for (const item of related) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "lb-rel-btn";
      button.setAttribute("aria-label", `Open ${item.title}`);

      const img = document.createElement("img");
      img.src = item.thumbSrc;
      img.alt = item.alt;
      img.decoding = "async";
      img.loading = "lazy";

      button.append(img);
      button.addEventListener("click", () => onNavigate(item.index));
      relatedGridElement.append(button);
    }
  };

  const renderTags = (image: GalleryDialogImage) => {
    tagListElement.replaceChildren();

    if (image.tags.length === 0) {
      tagsSectionElement.hidden = true;
      renderRelated(image, null);
      return;
    }

    tagsSectionElement.hidden = false;

    for (const tag of image.tags) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "lb-tag";
      button.textContent = tag;
      button.setAttribute("aria-pressed", String(state.activeTag === tag));
      button.addEventListener("click", () => {
        const nextTag = state.activeTag === tag ? null : tag;
        renderRelated(image, nextTag);
        renderTags(image);
      });
      tagListElement.append(button);
    }
  };

  const renderChrome = (index: number) => {
    const image = images[index];
    if (!image) return;

    state.activeIndex = index;
    counterElement.textContent = `${index + 1} / ${images.length}`;
    hashElement.textContent = `#${image.slug}`;
    titleElement.textContent = image.title;
    renderCaption(image);
    renderMetadata(image.metadata);

    const activeTag =
      state.activeTag && image.tags.includes(state.activeTag)
        ? state.activeTag
        : null;
    renderRelated(image, activeTag);
    renderTags(image);

    const atStart = index <= 0;
    const atEnd = index >= images.length - 1;
    previousButton.setAttribute("aria-disabled", String(atStart));
    nextButton.setAttribute("aria-disabled", String(atEnd));
    errorNextButton.hidden = atEnd;
  };

  return { renderChrome };
}
