import { existsSync } from "node:fs";
import { access, readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import process from "node:process";

const distRoot = join(process.cwd(), "dist");
const failures = [];

const walk = async (directory) => {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];

  for (const entry of entries) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await walk(path)));
    } else if (entry.name.endsWith(".html")) {
      files.push(path);
    }
  }

  return files;
};

const routeFile = (pathname) => {
  const cleanPath = pathname.replace(/\/$/, "") || "/";
  if (cleanPath === "/") {
    return join(distRoot, "index.html");
  }
  // build.format: 'file' emits dist/<path>.html; fall back to dist/<path>/index.html.
  const fileForm = join(distRoot, `${cleanPath.slice(1)}.html`);
  return existsSync(fileForm) ? fileForm : join(distRoot, cleanPath.slice(1), "index.html");
};

const staticFile = (pathname) => join(distRoot, pathname.replace(/^\//, ""));

const assertRoute = async (pathname, reason) => {
  try {
    await access(pathname.includes(".") ? staticFile(pathname) : routeFile(pathname));
  } catch {
    failures.push(`${reason}: missing generated route ${pathname}`);
  }
};

try {
  await access(distRoot);
  const files = await walk(distRoot);
  const htmlDocuments = await Promise.all(
    files.map(async (file) => [file, await readFile(file, "utf8")]),
  );

  // Field Notes: persona navigation dissolved — one main navigation carries all routes.
  const mainNav = htmlDocuments.find(([, html]) =>
    html.includes("nav-links"),
  )?.[1] ?? "";

  for (const href of ["/library", "/resume"]) {
    if (!mainNav.includes(`href=\"${href}\"`)) {
      failures.push(`main navigation is missing shared route ${href}`);
    }
  }

  for (const route of ["/", "/about", "/ai", "/archive", "/blog", "/coding", "/colophon", "/library", "/now", "/photography", "/resume", "/search", "/socials", "/tags", "/uses"]) {
    await assertRoute(route, "required route contract");
  }

  const internalLinks = new Set();
  for (const [, html] of htmlDocuments) {
    for (const match of html.matchAll(/\bhref=["']([^"']+)["']/gi)) {
      const href = match[1];
      if (!href.startsWith("/") || href.startsWith("//")) {
        continue;
      }
      internalLinks.add(href.split(/[?#]/, 1)[0] || "/");
    }
  }

  for (const href of internalLinks) {
    await assertRoute(href, "internal link contract");
  }
} catch (error) {
  console.error(`Unable to check route contracts: ${error.message}`);
  process.exit(1);
}

if (failures.length > 0) {
  console.error(JSON.stringify({ ok: false, failures }, null, 2));
  process.exit(1);
}

console.log(JSON.stringify({ ok: true, checked: "routes, shared nav, and internal links" }, null, 2));
