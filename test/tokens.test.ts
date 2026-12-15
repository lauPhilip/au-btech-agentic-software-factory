// Tests for the design tokens in brand/tokens/: tokens.json follows the W3C Design Tokens format (DTCG 2025.10) and holds the same
// colours, fonts and spacing as _tokens.scss, so tools that read either file get the same design, and text colours reach 4.5:1 (rules/writing.md).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const tokens = JSON.parse(readFileSync("brand/tokens/tokens.json", "utf8"));
const scss = readFileSync("brand/tokens/_tokens.scss", "utf8");
const groups = (o: Record<string, unknown>) => Object.entries(o).filter(([k]) => !k.startsWith("$")) as [string, Record<string, unknown>][];

test("every token has a $value and its group a $type, as DTCG requires", () => {
  for (const [name, group] of groups(tokens)) {
    assert.ok(group.$type, `${name} needs a $type`);
    const leaves = "$value" in group ? [group] : groups(group).flatMap(([, g]) => ("$value" in g ? [g] : groups(g).map(([, l]) => l)));
    for (const leaf of leaves) assert.ok("$value" in leaf, `${name} has a token without $value`);
  }
});

test("colours match the SCSS and their sRGB components match the hex", () => {
  for (const [group, colours] of groups(tokens.color)) {
    for (const [name, token] of groups(colours)) {
      const { hex, components, colorSpace } = token.$value as { hex: string; components: number[]; colorSpace: string };
      assert.equal(colorSpace, "srgb");
      assert.match(scss, new RegExp(`\\$fds-${group}-${name}: ${hex};`, "i"), `${group}.${name}`);
      assert.deepEqual(
        components.map((c) => Math.round(c * 255)),
        [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)),
      );
    }
  }
});

test("fonts and spacing match the SCSS", () => {
  for (const [name, token] of groups(tokens.font)) assert.match(scss, new RegExp(`\\$fds-font-${name}: '?${(token.$value as string[])[0]}'?,`), name);
  const space = groups(tokens.space)
    .map(([k, t]) => `${k}: ${(t.$value as { value: number }).value}px`)
    .join(", ");
  assert.match(scss, new RegExp(`\\$fds-space: \\(${space}\\);`));
});

test("the UI font takes its digits from VT323, so a 5 never reads as an 8", () => {
  assert.deepEqual(tokens.font.ui.$value.slice(0, 2), ["Factory Digits", "Pixelify Sans"]);
  const face = readFileSync("wizard/ui/digits.css", "utf8");
  assert.match(face, /unicode-range: U\+0030-0039;/);
  assert.match(face, /vt323-latin-400-normal\.woff2/);
});

test("text colours reach 4.5:1 on every light surface", () => {
  const lum = (hex: string) =>
    [1, 3, 5]
      .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
      .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
      .reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0);
  const ratio = (a: string, b: string) => {
    const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
  };
  const hex = (t: unknown) => (t as { $value: { hex: string } }).$value.hex;
  const grounds = [tokens.color.surface.face, tokens.color.surface.light, tokens.color.surface.field, tokens.color.accent.glow].map(hex);
  for (const [name, token] of groups(tokens.color.text)) {
    for (const ground of grounds) assert.ok(ratio(hex(token), ground) >= 4.5, `text.${name} on ${ground} is ${ratio(hex(token), ground).toFixed(2)}:1`);
  }
});
