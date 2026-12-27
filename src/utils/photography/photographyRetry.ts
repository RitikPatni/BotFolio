const MAX_RETRY_WIDTH = 1920;

export type RetryImageSource = {
  src: string;
  srcSet: string;
};

type SrcSetCandidate = {
  url: string;
  descriptor: string;
  width: number | null;
};

function appendRetryParam(url: string, token: string): string {
  const separator = url.includes("?") ? "&" : "?";
  return `${url}${separator}retry=${encodeURIComponent(token)}`;
}

function parseSrcSet(srcSet: string): SrcSetCandidate[] {
  if (!srcSet.trim()) return [];
  const candidates: SrcSetCandidate[] = [];
  for (const part of srcSet.split(",")) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const tokens = trimmed.split(/\s+/);
    const url = tokens[0];
    if (!url) continue;
    const descriptor = tokens.slice(1).join(" ");
    const widthMatch = descriptor.match(/^(\d+)w$/i);
    candidates.push({
      url,
      descriptor,
      width: widthMatch ? Number(widthMatch[1]) : null,
    });
  }
  return candidates;
}

/**
 * Build cache-busted responsive retry URLs from an item's srcset, capping at
 * 1920w so "Retry image" never falls back to the full-resolution original file.
 * Does not modify item dimensions (zoom uses the original width/height).
 */
export function buildRetryImageSource(
  item: { src: string; srcSet: string },
  retryToken: string | number,
): RetryImageSource {
  const token = String(retryToken);
  const parsed = parseSrcSet(item.srcSet);
  if (parsed.length === 0) {
    return {
      src: appendRetryParam(item.src, token),
      srcSet: "",
    };
  }

  const capped = parsed.filter(
    (candidate) => candidate.width === null || candidate.width <= MAX_RETRY_WIDTH,
  );
  const usable = capped.length > 0 ? capped : [parsed[0]];

  const bustedCandidates = usable.map((candidate) => ({
    ...candidate,
    bustedUrl: appendRetryParam(candidate.url, token),
  }));

  const fallback = bustedCandidates.reduce((best, current) => {
    const bestWidth = best.width ?? 0;
    const currentWidth = current.width ?? 0;
    return currentWidth >= bestWidth ? current : best;
  }, bustedCandidates[0]);

  return {
    src: fallback.bustedUrl,
    srcSet: bustedCandidates
      .map((candidate) =>
        candidate.descriptor
          ? `${candidate.bustedUrl} ${candidate.descriptor}`
          : candidate.bustedUrl,
      )
      .join(", "),
  };
}
