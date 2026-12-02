# UI pass: dex rebuild, mobile scrolling, touch hover

Unzip over the project root (overwrites existing files). No new assets needed.

## What was wrong
- Scrolling inside a Pokémon sheet scrolled the page behind it (iOS/Android ignore `body{overflow:hidden}`),
  and the move list was a second scroll box inside the first.
- `overflow-x:hidden` on html/body/.builds-container turned them into scroll containers (broke sticky, caused nested scrolling).
- Hover lifts/glows stuck after a tap on phones.
- Dex filters took 3+ screens on a phone before the first Pokémon; Move Dex rendered every move at once.
- Dex pages used `<section>`, `<header>` and `<nav>`, which picked up site-wide `!important` mobile rules.
- `counter/index.html` had a stray block of declarations with no selector (`.target-editor-toggle`).

## Site-wide
- `js/main.js`: `PCGScrollLock`, which pins the body, restores the exact scroll position, and auto-detects
  any visible `.modal`, `.overlay`, `.modal-overlay`, `.st-overlay` or `[aria-modal]`. The nav menu uses it too.
- `css/theme.css` section 7: scroll containment on overlays, touch-action, 16px inputs on touch (stops iOS zoom),
  static ambient background on phones, `text-wrap: balance`.
- Every `:hover` rule in all stylesheets and inline `<style>` blocks is wrapped in `@media (hover: hover)`.
- `overflow-x: clip` instead of `hidden`; `100dvh` / `100svh` where `100vh` broke on mobile URL bars.

## Dex pages (Pokédex, Moves, Abilities, Items)
- New `css/dex.css`, `js/dex-shared.js`, `js/dex/*.js`, and the four `*/index.html`.
- Search first, type/category chips, a Filters sheet (count badge, reset, "Show N results"), sort in the results row.
- Details open in a bottom sheet (centred dialog on desktop): one scroll container, Back button, Esc, swipe-down and backdrop close,
  focus trap, focus returns to the card.
- Pokémon cards: larger sprite, one stat strip with the peak stat in the accent colour; list view as a second layout.
- Moves are paged, skeleton / empty / error states, `?q=` on the Pokédex so roster items link through.
