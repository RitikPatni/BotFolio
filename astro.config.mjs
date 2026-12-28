import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'astro/config';
import nightOwl from '@shikijs/themes/night-owl';

const filterFinishedBookRedirects = {
  name: 'filter-finished-book-redirects',
  hooks: {
    'astro:build:done': ({ dir }) => {
      const redirectsPath = fileURLToPath(new URL('_redirects', dir));
      const libraryPath = fileURLToPath(new URL('./src/data/library.json', import.meta.url));
      if (!fs.existsSync(redirectsPath) || !fs.existsSync(libraryPath)) return;
      const { books = [] } = JSON.parse(fs.readFileSync(libraryPath, 'utf8'));
      const finished = new Set(books.map((b) => b.slug));
      const filtered = fs
        .readFileSync(redirectsPath, 'utf8')
        .split('\n')
        .filter((line) => {
          const m = line.match(/^\/library\/books\/([^\s]+)\s+/);
          return !m || !finished.has(m[1]);
        })
        .join('\n');
      fs.writeFileSync(redirectsPath, filtered, 'utf8');
    },
  },
};

// Night Owl token colours that fall below WCAG AA (4.5:1) on its #011627
// background, each lifted just past it with the same hue.
const AA_TOKEN_COLORS = {
  '#637777': '#6d8484', // comments: 3.87 -> 4.61
  '#5f7e97': '#64849e', // punctuation: 4.29 -> 4.66
  '#7e57c2': '#906fcb', // 3.52 -> 4.65
};
const codeTheme = JSON.parse(
  Object.entries(AA_TOKEN_COLORS).reduce(
    (json, [from, to]) => json.replaceAll(new RegExp(from, 'gi'), to),
    JSON.stringify(nightOwl),
  ),
);

export default defineConfig({
  site: 'https://ritikpatni.me',
  integrations: [filterFinishedBookRedirects],
  // Canonical URLs are slashless. Emitting /about.html (not /about/index.html)
  // lets Cloudflare Pages serve /about directly instead of redirecting it to /about/.
  trailingSlash: 'never',
  build: {
    format: 'file',
  },
  markdown: {
    shikiConfig: {
      theme: codeTheme,
      wrap: false,
    },
  },
  vite: {
    resolve: {
      extensions: ['.tsx', '.ts', '.astro', '.mjs', '.js', '.json'],
    },
    css: {
      preprocessorOptions: {
        scss: {
          api: 'modern-compiler'
        }
      }
    }
  }
});
