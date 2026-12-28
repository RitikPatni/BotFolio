/**
 * Favicon A generator: bracket-free Red-Headed Vulture mark (Approved Doop
 * frames F8 02, F8 03, F8 04).
 *
 * Writes into public/:
 *   favicon.svg            adaptive light/dark SVG
 *   favicon.ico            16x16 + 32x32 PNG-in-ICO
 *   favicon-16x16.png      16x16 fallback
 *   favicon-32x32.png      32x32 fallback
 *   apple-touch-icon.png   180x180 opaque #11150F
 *   icon-192.png           192x192 opaque #11150F (purpose: any)
 *   icon-512.png           512x512 opaque #11150F (purpose: any)
 *   icon-maskable-512.png  512x512 opaque #11150F (80% safe circle)
 *   site.webmanifest       unified web app manifest (#11150F)
 *
 * Run: node scripts/generate-favicons.mjs
 */
import { Resvg } from "@resvg/resvg-js";
import { writeFileSync } from "node:fs";

const WING_PATH =
  "M 30.2 8.2 C 33.4 8.0, 36.2 9.4, 37.6 11.4 L 41.8 12.6 C 42.6 13.8, 41.6 16.0, 39.2 16.5 L 37.8 14.8 C 36.6 15.6, 35.6 16.4, 35.2 18.2 L 35.6 22.8 C 41.6 20.4, 48.8 19.6, 56.4 23.6 L 58.0 25.8 C 55.6 34.4, 50.6 42.8, 43.4 48.2 L 38.6 42.2 L 36.8 53.0 L 32.0 55.8 L 27.2 53.0 L 25.4 42.2 L 20.6 48.2 C 13.4 42.8, 8.4 34.4, 6.0 25.8 L 7.6 23.6 C 15.2 19.6, 22.4 20.4, 28.4 22.8 L 28.6 16.2 C 27.6 14.6, 27.2 12.2, 28.2 10.2 C 28.7 9.0, 29.4 8.3, 30.2 8.2 Z";

const HEAD_PATH =
  "M 30.2 8.2 C 33.4 8.0, 36.2 9.4, 37.6 11.4 L 41.8 12.6 C 42.6 13.8, 41.6 16.0, 39.2 16.5 L 37.8 14.8 C 36.6 15.6, 35.6 16.4, 35.2 18.2 L 35.6 22.8 L 28.4 22.8 L 28.6 16.2 C 27.6 14.6, 27.2 12.2, 28.2 10.2 C 28.7 9.0, 29.4 8.3, 30.2 8.2 Z";

const SLITS_PATH =
  "M 12.8 30.6 L 21.6 34.2 M 15.8 37.4 L 22.6 39.2 M 51.2 30.6 L 42.4 34.2 M 48.2 37.4 L 41.4 39.2";

const RUFF_PATH = "M 26.8 25.4 L 32.0 32.2 L 37.2 25.4";

function adaptiveSvg() {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
  <style>
    .bg { fill: #E8DACF; }
    .fg { fill: #11150F; }
    .cut { fill: #E8DACF; stroke: #E8DACF; }
    .acc { stroke: #6B4226; }
    .red { fill: #B6425A; }
    @media (prefers-color-scheme: dark) {
      .bg { fill: #11150F; }
      .fg { fill: #E8DACF; }
      .cut { fill: #11150F; stroke: #11150F; }
      .acc { stroke: #B58B66; }
      .red { fill: #D9687C; }
    }
  </style>
  <rect class="bg" width="64" height="64" rx="10"/>
  <g transform="translate(3.84 3.84) scale(0.88)">
    <path class="fg" d="${WING_PATH}"/>
    <path class="red" d="${HEAD_PATH}"/>
    <circle class="cut" cx="33.4" cy="12.2" r="1.45"/>
    <path class="cut" d="${SLITS_PATH}" fill="none" stroke-width="2.2" stroke-linecap="round"/>
    <path class="acc" d="${RUFF_PATH}" fill="none" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/>
  </g>
</svg>
`;
}

function darkRasterSvg({ rx = 0, scale = 0.88 } = {}) {
  const offset = ((1 - scale) * 64) / 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
  <rect width="64" height="64" rx="${rx}" fill="#11150F"/>
  <g transform="translate(${offset.toFixed(2)} ${offset.toFixed(2)}) scale(${scale})">
    <path fill="#E8DACF" d="${WING_PATH}"/>
    <path fill="#D9687C" d="${HEAD_PATH}"/>
    <circle fill="#11150F" cx="33.4" cy="12.2" r="1.45"/>
    <path stroke="#11150F" d="${SLITS_PATH}" fill="none" stroke-width="2.2" stroke-linecap="round"/>
    <path stroke="#B58B66" d="${RUFF_PATH}" fill="none" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/>
  </g>
</svg>`;
}

function renderPng(svg, size) {
  return new Resvg(svg, { fitTo: { mode: "width", value: size } }).render().asPng();
}

/** ICO container holding PNG frames (little-endian ICONDIR + ICONDIRENTRY). */
function encodeIco(frames) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(frames.length, 4);
  const entries = [];
  const blobs = [];
  let offset = 6 + frames.length * 16;
  for (const { size, png } of frames) {
    const entry = Buffer.alloc(16);
    entry[0] = size >= 256 ? 0 : size;
    entry[1] = size >= 256 ? 0 : size;
    entry.writeUInt16LE(1, 4);
    entry.writeUInt16LE(32, 6);
    entry.writeUInt32LE(png.length, 8);
    entry.writeUInt32LE(offset, 12);
    entries.push(entry);
    blobs.push(png);
    offset += png.length;
  }
  return Buffer.concat([header, ...entries, ...blobs]);
}

const MANIFEST = {
  name: "Ritik Patni",
  short_name: "Ritik Patni",
  description: "Frontend developer and wildlife photographer.",
  start_url: "/",
  display: "standalone",
  theme_color: "#11150F",
  background_color: "#11150F",
  icons: [
    { src: "/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
    { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
    { src: "/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
  ],
};

const faviconSvg = darkRasterSvg({ rx: 8, scale: 0.88 });
const appIconSvg = darkRasterSvg({ rx: 0, scale: 0.88 });
const maskableSvg = darkRasterSvg({ rx: 0, scale: 0.72 });

const png16 = renderPng(faviconSvg, 16);
const png32 = renderPng(faviconSvg, 32);

writeFileSync("public/favicon.svg", adaptiveSvg(), "utf8");
writeFileSync("public/favicon-16x16.png", png16);
writeFileSync("public/favicon-32x32.png", png32);
writeFileSync(
  "public/favicon.ico",
  encodeIco([
    { size: 16, png: png16 },
    { size: 32, png: png32 },
  ]),
);
writeFileSync("public/apple-touch-icon.png", renderPng(appIconSvg, 180));
writeFileSync("public/icon-192.png", renderPng(appIconSvg, 192));
writeFileSync("public/icon-512.png", renderPng(appIconSvg, 512));
writeFileSync("public/icon-maskable-512.png", renderPng(maskableSvg, 512));
writeFileSync("public/site.webmanifest", `${JSON.stringify(MANIFEST, null, 2)}\n`, "utf8");

console.log("wrote Favicon A suite (svg, ico 16+32, 16/32/180/192/512/maskable-512, site.webmanifest)");
