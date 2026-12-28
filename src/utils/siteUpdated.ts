import { execSync } from "node:child_process";

let cachedSiteUpdatedDate: Date | null = null;

const readDefaultGitIso = (): string =>
  execSync("git log -1 --format=%cI", {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  }).trim();

export function getSiteUpdatedDate(
  readGitIso: () => string = readDefaultGitIso,
): Date {
  if (cachedSiteUpdatedDate) return cachedSiteUpdatedDate;

  let date = new Date();
  try {
    const gitIso = readGitIso();
    if (gitIso) {
      const parsed = new Date(gitIso);
      if (!Number.isNaN(parsed.getTime())) {
        date = parsed;
      }
    }
  } catch {
    // Shallow or git-less build environments fall back to build time.
  }

  cachedSiteUpdatedDate = date;
  return cachedSiteUpdatedDate;
}

export function resetSiteUpdatedCacheForTests(): void {
  cachedSiteUpdatedDate = null;
}
