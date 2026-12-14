// Pixel canvas for the release art (art.ts): an RGB grid with filled rectangles, the Twin stacks logo read from its SVG (an 18 by 18 grid of
// rects), and a 5 by 7 pixel font for capitals, digits, dots and dashes, all drawn at a whole-number scale so pixels stay sharp. It writes
// 24-bit BMP files (what the NSIS installer wants) and PNG files (for the release page), with no image packages.
import { crc32, deflateSync } from "node:zlib";

export type Rgb = [number, number, number];

const GLYPHS: Record<string, number[]> = {
  A: [14, 17, 17, 31, 17, 17, 17], B: [30, 17, 17, 30, 17, 17, 30], C: [14, 17, 16, 16, 16, 17, 14], D: [30, 17, 17, 17, 17, 17, 30],
  E: [31, 16, 16, 30, 16, 16, 31], F: [31, 16, 16, 30, 16, 16, 16], G: [14, 17, 16, 23, 17, 17, 15], H: [17, 17, 17, 31, 17, 17, 17],
  I: [14, 4, 4, 4, 4, 4, 14], J: [7, 2, 2, 2, 2, 18, 12], K: [17, 18, 20, 24, 20, 18, 17], L: [16, 16, 16, 16, 16, 16, 31],
  M: [17, 27, 21, 21, 17, 17, 17], N: [17, 17, 25, 21, 19, 17, 17], O: [14, 17, 17, 17, 17, 17, 14], P: [30, 17, 17, 30, 16, 16, 16],
  Q: [14, 17, 17, 17, 21, 18, 13], R: [30, 17, 17, 30, 20, 18, 17], S: [15, 16, 16, 14, 1, 1, 30], T: [31, 4, 4, 4, 4, 4, 4],
  U: [17, 17, 17, 17, 17, 17, 14], V: [17, 17, 17, 17, 17, 10, 4], W: [17, 17, 17, 21, 21, 21, 10], X: [17, 17, 10, 4, 10, 17, 17],
  Y: [17, 17, 10, 4, 4, 4, 4], Z: [31, 1, 2, 4, 8, 16, 31], "0": [14, 17, 19, 21, 25, 17, 14], "1": [4, 12, 4, 4, 4, 4, 14],
  "2": [14, 17, 1, 2, 4, 8, 31], "3": [31, 2, 4, 2, 1, 17, 14], "4": [2, 6, 10, 18, 31, 2, 2], "5": [31, 16, 30, 1, 1, 17, 14],
  "6": [6, 8, 16, 30, 17, 17, 14], "7": [31, 1, 2, 4, 8, 8, 8], "8": [14, 17, 17, 14, 17, 17, 14], "9": [14, 17, 17, 15, 1, 2, 12],
  ".": [0, 0, 0, 0, 0, 12, 12], "-": [0, 0, 0, 31, 0, 0, 0], " ": [0, 0, 0, 0, 0, 0, 0],
};

export function hex(color: string): Rgb {
  const n = parseInt(color.replace("#", ""), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function readLogo(svg: string): (Rgb | undefined)[][] {
  const grid: (Rgb | undefined)[][] = Array.from({ length: 18 }, () => Array<Rgb | undefined>(18).fill(undefined));
  for (const m of svg.matchAll(/<rect x="(\d+)" y="(\d+)" width="(\d+)" height="(\d+)" fill="(#[0-9A-Fa-f]{6})"/g)) {
    const [x, y, w, h] = m.slice(1, 5).map(Number);
    for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) grid[j][i] = hex(m[5]);
  }
  return grid;
}

export function textWidth(text: string, scale: number): number {
  return text.length === 0 ? 0 : (text.length * 6 - 1) * scale;
}

export class Canvas {
  readonly pixels: Uint8Array;

  constructor(readonly width: number, readonly height: number, ground: Rgb) {
    this.pixels = new Uint8Array(width * height * 3);
    this.rect(0, 0, width, height, ground);
  }

  rect(x: number, y: number, w: number, h: number, color: Rgb): void {
    for (let j = Math.max(0, y); j < Math.min(this.height, y + h); j++) {
      for (let i = Math.max(0, x); i < Math.min(this.width, x + w); i++) this.pixels.set(color, (j * this.width + i) * 3);
    }
  }

  logo(grid: (Rgb | undefined)[][], x: number, y: number, scale: number): void {
    grid.forEach((row, j) => row.forEach((color, i) => color && this.rect(x + i * scale, y + j * scale, scale, scale, color)));
  }

  text(text: string, x: number, y: number, scale: number, color: Rgb): void {
    [...text.toUpperCase()].forEach((ch, k) => {
      const rows = GLYPHS[ch] ?? GLYPHS[" "];
      rows.forEach((bits, j) => {
        for (let i = 0; i < 5; i++) if (bits & (16 >> i)) this.rect(x + (k * 6 + i) * scale, y + j * scale, scale, scale, color);
      });
    });
  }

  bmp(): Buffer {
    const stride = Math.ceil((this.width * 3) / 4) * 4;
    const size = 54 + stride * this.height;
    const out = Buffer.alloc(size);
    out.write("BM", 0, "ascii");
    out.writeUInt32LE(size, 2);
    out.writeUInt32LE(54, 10);
    out.writeUInt32LE(40, 14);
    out.writeInt32LE(this.width, 18);
    out.writeInt32LE(this.height, 22);
    out.writeUInt16LE(1, 26);
    out.writeUInt16LE(24, 28);
    out.writeUInt32LE(stride * this.height, 34);
    for (let j = 0; j < this.height; j++) {
      const row = 54 + (this.height - 1 - j) * stride;
      for (let i = 0; i < this.width; i++) {
        const p = (j * this.width + i) * 3;
        out[row + i * 3] = this.pixels[p + 2];
        out[row + i * 3 + 1] = this.pixels[p + 1];
        out[row + i * 3 + 2] = this.pixels[p];
      }
    }
    return out;
  }

  png(): Buffer {
    const raw = Buffer.alloc((this.width * 3 + 1) * this.height);
    for (let j = 0; j < this.height; j++) raw.set(this.pixels.subarray(j * this.width * 3, (j + 1) * this.width * 3), j * (this.width * 3 + 1) + 1);
    const head = Buffer.alloc(13);
    head.writeUInt32BE(this.width, 0);
    head.writeUInt32BE(this.height, 4);
    head.set([8, 2, 0, 0, 0], 8);
    return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", head), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
  }
}

function chunk(type: string, data: Buffer): Buffer {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, "ascii");
  data.copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}
