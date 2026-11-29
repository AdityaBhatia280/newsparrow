# Sparrow design system: "Paper"

Warm paper, near-black ink, and dark "night" panels lit from below by soft blue, cyan and brass glows. Calm, lots of space, light type. The earlier "Sky Glass" (midnight, liquid glass) and the orange identity before it are retired.

Tokens live in `sparrow/src/styles/tokens.css`. Change them there, not in components.

## Color

| Token | Value | Use |
|---|---|---|
| `--page` | `#f6f5f1` | Page background |
| `--container` / `-high` / `-higher` | `#f1f0ea` / `#eae9e2` / `#e2e1da` | Quiet fills: chips, tags, segmented controls, inputs on paper |
| `--white` | `#ffffff` | Cards |
| `--ink` / `--ink-2` / `--ink-3` | `#161a18` / `#4a514c` / `#6b716c` | Text, secondary text, labels |
| `--outline` / `--outline-v` | 12% / 7% ink | Borders |
| `--night` / `--night-2` / `--on-dark` | `#0e1110` / `#181b19` / `#f2f0ea` | Night panels and text on them |
| `--pill` | `#141715` | Primary buttons, selected chips, toasts |
| `--primary` | `#2453c9` | Links, focus, the one blue accent |
| `--glow-1` / `--glow-2` / `--glow-3` | `#6f9bff` / `#4fc8d8` / `#e8b86c` | Glows under night panels, the sparrow |
| `--ok` / `--warn` / `--danger` (+ `-tint`) | green / amber / red | Status, always with an icon or a word |

## Type

- **Google Sans Flex** (variable, self-hosted, OFL) for everything. Weights 400 to 500; headings at 400 with tight negative tracking (`h1` −1.2px).
- **Google Sans Code** for keys (`kbd`), kickers and small labels in uppercase.
- Scale: hero up to 84px, page titles 34 to 56px, section titles 26px, body 16px, small 14px, labels 12px.

## Shape and space

- Radii: fields 10px, small cards 16px, cards 24px, panels 32px, pills 999px.
- Buttons are pills: primary black, secondary paper-gray, ghost outlined, quiet text-only.
- Max width 1180px; gutters `clamp(16px, 5vw, 56px)`; sections breathe (72 to 140px apart on the landing page).

## Signature pieces

- **Night panel** (`.night`): dark rounded panel with blurred blue/cyan/brass glows along the bottom. Used for the capture demo, the deadline card, the extension hero and calls to action.
- **Keys** (`kbd`): white keycaps with a thicker bottom edge. "Shift Shift" is Sparrow's gesture and appears wherever capture is explained.
- **The sparrow** (`Bird`): the logo's wing shape. It flies across the demo, onto pages in the extension, and drifts on the 404 page.
- **Capture demo** (`ui/demo.jsx`, `styles/demo.css`, mirrored in `public/index.html`): one 8-second loop of keys, scan, flight and saved card. Reduced motion shows the finished state.

## Layout

- App: sticky translucent top bar with the brand, a segmented tab group (Opportunities, Answers, Colleges), the ⇧⇧ hint and the account menu. On phones the tabs move to a second row.
- Opportunity page: main column (questions, checklist) and a sticky side column (deadline, details, notes) that stacks on narrow screens.

## Motion

- `--ease` `cubic-bezier(.165,.84,.44,1)`; entrances rise 10px over 0.55s, staggered.
- Hover lifts cards by 2px. Everything respects `prefers-reduced-motion`.

## Accessibility

- Text contrast meets WCAG AA on paper and on night panels (`--od-60` is the lowest used on dark).
- Visible focus ring (`--ring`), skip link, focus moves to each page's `h1`, dialogs close with Escape and return focus.
- No horizontal scrolling from 320px up (checked by the smoke test).
