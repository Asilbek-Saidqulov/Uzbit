# Design system: "Press Proof"

Paper for reading, night for working.

## Surfaces

| Surface | Used for | Chosen by |
|---|---|---|
| **Paper** (`.tone-paper`) | Landing, dashboard, learn, lessons, formulas, log in | The reader (footer: Paper / Night), default Paper |
| **Night** (`.tone-night`) | Graph, geometry, 3D, the code judge, the footer | Always night, whatever the reader chose |

`src/lib/tone.ts` decides the surface for each page. A script in `index.html` applies it before first paint, so there is no flash of the wrong tone. Any element can re-scope its children by taking `tone-paper` or `tone-night`: the landing lab and the judge's problem statement do this.

Components read **semantic tokens only** (`bg-canvas`, `text-ink`, `text-muted`, `border-line`, `bg-accent`...). Never hard-code a hue in a component.

## Tokens

| | Paper | Night |
|---|---|---|
| canvas | `#F4F3EF` | `#0C0B0A` |
| ink | `#12110F` | `#F4F3EF` |
| muted | `#686661` | `#9A978F` |
| accent | `#C9340F` (4.75:1) | `#F2461E` (5.3:1) |

One accent, vermilion. It is used for the primary action, keyboard focus, failure and the roots of a function. Progress and "solved" are drawn in ink. Ochre (`#D9B26B`) exists only as a second data colour in graphs and code.

## Type

- **Newsreader**: display and ledes. Tight tracking (`-0.035em` to `-0.045em`), optical sizing on.
- **Hanken Grotesk**: body.
- **Martian Mono**: labels, numerals, buttons, tabs (`.label`, uppercase, `+0.1em`).
- **JetBrains Mono**: code only.

All four are self-hosted through Fontsource.

## Motion

One curve: `cubic-bezier(0.16, 1, 0.3, 1)` (`--ease`). Only `transform`, `opacity` and `clip-path` animate. `prefers-reduced-motion` turns everything off.

| Piece | File |
|---|---|
| Words rising out of a mask | `src/ui/SplitReveal.tsx` |
| Fade-and-lift on scroll | `src/ui/Reveal.tsx` |
| Buttons that lean toward the pointer | `src/ui/Magnetic.tsx` |
| Labels that resolve out of noise on hover | `src/ui/Scramble.tsx` |
| Scroll-linked drift (CSS only, where supported) | `.drift` in `index.css` |

## Rules we keep

- No rounded corners, shadows, glows, gradients or frosted glass. Hairlines (`border-line`) separate things.
- Icons only where they are tools (undo, share, export). Never beside a heading.
- Buttons: `.btn-primary` for the one action on a page, `.btn-secondary` for the rest, `.btn-ghost` for quiet ones.
- Copy is short and specific. No "unleash", "seamless", "elevate".
