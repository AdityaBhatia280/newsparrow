# Sparrow design system: "Sky"

A grainy sky that runs from night blue at the top to royal blue below, with a violet light beam and a pale glow in the corners. On it: frosted liquid-glass panels, white highlight boxes holding navy-to-blue gradient text, white buttons, and soft white glow on short headings. Headlines are heavy and tight like a poster. The white sparrow (the logo's wing shape) flies on a dotted trail.

"Paper" (warm paper and ink), "Sky Glass" (midnight) and the orange identity before them are retired.

Tokens live in `sparrow/src/styles/tokens.css`. The glass, white-box and selected-state treatments live in `sparrow/src/styles/sky.css`, loaded last by `app.css` and `site.css`. Change them there, not in components.

## Color

| Token | Value | Use |
|---|---|---|
| `--sky-top` / `--sky-mid` / `--sky-low` / `--sky-pale` | `#08205f` / `#1141b8` / `#1f57d8` / `#9cc3ee` | The fixed sky behind every page (`body::before`), under fine grain (`body::after`) |
| `--glass` / `--glass-strong` / `--glass-rim` / `--glass-shine` | white 17%→7% / 24%→12% / white 34% / inset top highlight | Cards, sheets, menus, the top bar, secondary buttons |
| `--white` | white 10% | Plain card fill (older rules) |
| `--page` | navy 32% | Wells and insets inside panels |
| `--container` / `-high` / `-higher` | white 8% / 13% / 20% | Quiet fills: chips, segmented controls, tags |
| `--paper` | `#ffffff` | The white box: primary buttons, selected tabs and chips, date blocks, toasts, keycaps, highlighted words |
| `--on-pill` | `#1a3aa3` | Text on anything white |
| `--grad-text` | `#1b3a9e` → `#3f6ee0` (top to bottom) | Words inside a white highlight box |
| `--ink` / `--ink-2` / `--ink-3` | white / 88% / 76% | Text on the sky |
| `--primary` | `#c7dcff` | Links, kickers, focus, the pale-sky accent |
| `--ok` / `--warn` / `--danger` (+ `-tint`) | light green / amber / coral | Status on blue, always with an icon or a word |

## Type

- **Inter Tight** (variable, self-hosted, OFL) for headlines: weight 800, tracking −0.035em to −0.045em, tight leading. It stands in for Helvetica Now Display.
- **Plus Jakarta Sans** (variable, self-hosted, OFL) for everything else; buttons and labels at 600 to 700. It stands in for Garet.
- **Geist Mono** for keys (`kbd`) only.
- Kickers: 12px, 700, uppercase, +0.08em, pale sky.

## Signature pieces

- **White highlight box** (`.hl`, `.grad-text`): a white bar behind the words, the words in `--grad-text`. Used for the hero's second line and key phrases. One per screen.
- **Liquid glass** (`.glass`, `.card`, sheets, menus): translucent white gradient, 1px white rim, inner top highlight, `backdrop-filter: blur(18px) saturate(140%)`. Dialogs and menus use darker blue glass so long text reads well.
- **Deep panels** (`.night`): darker blue glass for the deadline card, the video stage and calls to action.
- **Glow** (`.glow`, page `h1`s): soft white text-shadow on short headings, never on body text.
- **Buttons**: primary is the white box with navy text; secondary and ghost are glass pills; danger is solid red with white text.
- **The flight** (landing hero): the white sparrow at the top right with a soft glow and a dotted trail curving in from the left. Hidden under 900px.
- **Light islands** (`.paper`, the demo browser, mock cards): white surfaces that reset the ink tokens to navy, for things drawn as real pages.

## Shape and space

- Radii: fields 12px, small cards 18px, cards 26px, panels 32px, pills 999px. White highlight boxes are square.
- Max width 1180px; gutters `clamp(16px, 5vw, 56px)`.

## Motion

- `--ease` `cubic-bezier(.165,.84,.44,1)`; entrances rise 10px over 0.55s, staggered. The hero sparrow bobs slowly.
- Everything respects `prefers-reduced-motion`.

## Accessibility

- White text on the sky and on glass meets WCAG AA; `--ink-3` (76%) is the lowest used for text.
- Native controls follow `color-scheme: dark`; `option` lists are navy with white text.
- Visible focus ring (white, `--ring`), skip link, focus moves to each page's `h1`, dialogs close with Escape and return focus.
- No horizontal scrolling from 320px up (checked by the smoke test).

## Landing motion (`sparrow/src/styles/motion.css`, `sparrow/src/site.js`)

- Hero entrance: the headline words rise in, the white box wipes open and then breathes, the lead and buttons follow, and the sparrow flies in while its dotted trail draws itself (an SVG mask), then bobs.
- Ambient: a soft glow follows the pointer across the hero; a few sparkles twinkle.
- The ribbon: opportunity types slide by in a glass band (pauses on hover).
- Scroll: sections slide, fade or zoom in as they arrive (`data-reveal`, set by site.js); the statement lights up word by word; the top bar firms up once the page scrolls.
- Hover: buttons lift and glow; cards rise; the video frames carry a slow light sweep.
- All of it stops under `prefers-reduced-motion`.

## Light mode

- Students can switch to light mode: the sun button on the site's top bar, "Light mode" in the account menu, or Settings → Appearance. Dark blue stays the default.
- The choice is kept in this browser (`localStorage` "sparrow.theme"). `/theme.js` runs in every page's head and sets `html[data-theme]` before the page draws, so there is no flash.
- `sparrow/src/styles/light.css` overrides the tokens under `:root[data-theme="light"]`: a white-to-pale-sky background, white frosted cards, navy text, and the highlight boxes flipped to navy with white text. Deep panels (`.night`, the connect banner) stay dark blue and reset the dark tokens inside them.
- New colors go in both places: a token in `tokens.css` and its light value in `light.css`.

## Extension

- The toolbar menu (`extension/popup.css`) and the saved card on pages (`extension/content.js`) use the same sky, glass and white buttons.
