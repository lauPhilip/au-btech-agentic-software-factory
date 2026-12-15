# Factory Design System (v3)

The look of the Agentic Software Factory: retro desktop business software. Grey bevelled windows, menu bars, toolbars and data grids, with handheld greens as accents and a pixel-art factory as the logo.

Design canvas: https://claude.ai/artifact/5aPNZXvHYrU7bgBRjsngTt

## Logo

| File | Use |
| --- | --- |
| `logo/twin-stacks.svg` | Default, on light or grey backgrounds |
| `logo/twin-stacks-on-dark.svg` | On dark backgrounds (light outline) |

The logo is 18×18 pixels. Scale it only in whole multiples (18, 36, 72, 144, 288 px) so the pixels stay square.

## Colours

| Token | Hex | Use |
| --- | --- | --- |
| `surface-face` | `#D6D3C8` | Windows and controls |
| `surface-field` | `#FFFFFF` | Inputs, grids, documents |
| `surface-shadow` | `#8A877D` | Bevel shade, disabled text |
| `surface-dark` | `#2B2B28` | Bevel outer edge |
| `accent-ink` | `#1B2A1E` | Text, icons, selected rows |
| `accent-factory` | `#3F5F3A` | Active title bar, progress |
| `accent-glow` | `#D9E8A8` | Selected text, tooltips |
| `accent-desktop` | `#4E6E46` | Desktop background |
| `status-ok` / `warn` / `error` | `#3F7F3A` / `#B8801A` / `#A8322A` | Check results |

Greens are accents only. Surfaces stay grey.

## Type

- **Pixelify Sans** for all interface text (15 px, titles 16 px semibold). Its 5 looks like an 8, so the digits 0-9 come from **Factory Digits**: VT323 scaled to the same height, set with `unicode-range` (see `wizard/ui/digits.css`).
- **VT323** for data grids, code, IDs and paths (19 px).
- **Press Start 2P** for the wordmark and splash screens only.

All three are on Google Fonts under the SIL Open Font License.

## Shape

- Corners are always square (radius 0).
- Bevels are 2 px: raised for buttons and windows, sunken for fields and grids, etched for group boxes.
- Spacing uses a 4 px grid: 4, 8, 12, 16, 24.

## Using the tokens

```scss
@use "brand/tokens/tokens" as fds;

.window { @include fds.fds-raised; }
.window__title { @include fds.fds-titlebar; }
.field { @include fds.fds-sunken; font-family: fds.$fds-font-ui; }
```

`tokens/tokens.json` holds the same values for tools that don't read SCSS, in the [W3C Design Tokens format](https://www.designtokens.org/tr/drafts/format/) (DTCG 2025.10), so design tools such as Figma plugins and Style Dictionary can read it. `test/tokens.test.ts` checks that both files agree. The SCSS also writes every colour as a CSS custom property on `:root` (for example `--fds-accent-factory`).

## Icons

`icons.svg` is a sprite of 10×10 pixel icons: `doc`, `folder`, `gear`, `agent`, `person`, `plug`, `chat`, `branch`, `check`, `warn`, `save`, `play`, `table`, `chart`, `box` and the window glyphs `x`, `min`, `max`.

```html
<svg width="20" height="20"><use href="brand/icons.svg#fds-agent"></use></svg>
```
