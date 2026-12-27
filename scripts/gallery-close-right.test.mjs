import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";

const rootDir = process.cwd();
const distDir = join(rootDir, "dist");

test("B5: Mobile lightbox Close button sits at the right end of its row", async () => {
  const astroDir = join(distDir, "_astro");
  const cssFiles = (await readdir(astroDir)).filter((f) => f.endsWith(".css"));
  const allCss = (
    await Promise.all(cssFiles.map((f) => readFile(join(astroDir, f), "utf8")))
  ).join("\n");

  assert.match(
    allCss,
    /@media\s*\((?:max-width:\s*47\.99rem|width\s*<=\s*47\.99rem)\)\{(?:[^{}]|\{[^{}]*\})*\.photography__lightbox-actions\{[^}]*inline-size:100%/,
    "B5: Mobile lightbox actions row must span full topbar width",
  );
  assert.match(
    allCss,
    /@media\s*\((?:max-width:\s*47\.99rem|width\s*<=\s*47\.99rem)\)\{(?:[^{}]|\{[^{}]*\})*\.photography__lightbox-close\{[^}]*margin-inline-start:auto/,
    "B5: Mobile lightbox Close button must sit at the inline-end of its row",
  );
});
