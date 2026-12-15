// Release art made from brand/: the installer side panel (164 by 314) and header (150 by 57) as BMP files for NSIS, and the release page
// banner (1280 by 320) as a PNG, and the Microsoft Store tiles (appx/*.png) that electron-builder puts in the Store package, and the 1024 px app icon (icon.png) for Mac and Linux. Colours come from brand/tokens/tokens.json and the logo from brand/logo, so the art follows the design system.
// Usage: npx tsx src/brand/art.ts <out-dir> (npm run brand:art writes dist/brand, which npm run wizard:dist and electron-builder.yml use).
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { Canvas, hex, readLogo, textWidth, type Rgb } from "./pixels.js";

const ROOT = resolve(import.meta.dirname, "../..");

export interface Palette {
  face: Rgb;
  dark: Rgb;
  factory: Rgb;
  moss: Rgb;
  glow: Rgb;
  ink: Rgb;
}

export function readPalette(root = ROOT): Palette {
  const tokens = JSON.parse(readFileSync(join(root, "brand/tokens/tokens.json"), "utf8")) as {
    color: Record<string, Record<string, { $value: { hex: string } }>>;
  };
  const c = (group: string, name: string) => hex(tokens.color[group][name].$value.hex);
  return {
    face: c("surface", "face"),
    dark: c("surface", "dark"),
    factory: c("accent", "factory"),
    moss: c("accent", "moss"),
    glow: c("accent", "glow"),
    ink: c("accent", "ink"),
  };
}

function scanlines(canvas: Canvas, color: Rgb, from = 0): void {
  for (let y = from; y < canvas.height; y += 4) canvas.rect(0, y, canvas.width, 2, color);
}

function centred(canvas: Canvas, text: string, y: number, scale: number, color: Rgb): void {
  canvas.text(text, Math.floor((canvas.width - textWidth(text, scale)) / 2), y, scale, color);
}

export function sidebar(p: Palette, logo: ReturnType<typeof readLogo>, version: string): Canvas {
  const canvas = new Canvas(164, 314, p.factory);
  scanlines(canvas, p.ink.map((v, i) => Math.round((v + p.factory[i]) / 2)) as Rgb);
  canvas.logo(logo, 28, 36, 6);
  centred(canvas, "FACTORY", 172, 3, p.glow);
  centred(canvas, "WIZARD", 202, 3, p.glow);
  centred(canvas, `V${version}`, 250, 2, p.moss);
  canvas.rect(162, 0, 2, 314, p.dark);
  return canvas;
}

export function header(p: Palette, logo: ReturnType<typeof readLogo>): Canvas {
  const canvas = new Canvas(150, 57, p.face);
  canvas.logo(logo, 108, 10, 2);
  canvas.text("FACTORY", 8, 14, 2, p.factory);
  canvas.text("WIZARD", 8, 32, 2, p.factory);
  return canvas;
}

export function banner(p: Palette, logo: ReturnType<typeof readLogo>, version: string): Canvas {
  const canvas = new Canvas(1280, 320, p.dark);
  scanlines(canvas, p.dark.map((v) => Math.max(0, v - 10)) as Rgb);
  canvas.rect(0, 300, 1280, 20, p.factory);
  canvas.logo(logo, 72, 52, 12);
  canvas.text("FACTORY WIZARD", 340, 92, 8, p.glow);
  canvas.text(`VERSION ${version}`, 344, 186, 5, p.moss);
  return canvas;
}

export const TILES: [string, number, number][] = [
  ["StoreLogo.png", 50, 50],
  ["Square44x44Logo.png", 44, 44],
  ["Square150x150Logo.png", 150, 150],
  ["Wide310x150Logo.png", 310, 150],
];

export function tile(p: Palette, logo: ReturnType<typeof readLogo>, width: number, height: number): Canvas {
  const canvas = new Canvas(width, height, p.factory);
  const scale = Math.floor((Math.min(width, height) * 0.84) / logo.length);
  const side = logo.length * scale;
  canvas.logo(logo, Math.floor((width - side) / 2), Math.floor((height - side) / 2), scale);
  return canvas;
}

export function writeArt(out: string, root = ROOT): string[] {
  const p = readPalette(root);
  const version = (JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as { version: string }).version;
  const onDark = readLogo(readFileSync(join(root, "brand/logo/twin-stacks-on-dark.svg"), "utf8"));
  const light = readLogo(readFileSync(join(root, "brand/logo/twin-stacks.svg"), "utf8"));
  mkdirSync(join(out, "appx"), { recursive: true });
  const files: [string, Buffer][] = [
    ["installer-sidebar.bmp", sidebar(p, onDark, version).bmp()],
    ["installer-header.bmp", header(p, light).bmp()],
    ["banner.png", banner(p, onDark, version).png()],
    ...TILES.map(([name, w, h]): [string, Buffer] => [join("appx", name), tile(p, onDark, w, h).png()]),
    ["icon.png", tile(p, onDark, 1024, 1024).png()],
  ];
  for (const [name, data] of files) writeFileSync(join(out, name), data);
  return files.map(([name]) => join(out, name));
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(import.meta.filename)) {
  for (const file of writeArt(resolve(process.argv[2] ?? "dist/brand"))) console.log(file);
}
