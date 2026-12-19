# Module 1B · CSS3

> Most-asked: **box model**, **flexbox vs grid**, **positioning**, **specificity**, **centering a div**, **responsive design**. Then stacking context and units.

---

## 2.1 Selectors, Specificity, Cascade & Inheritance — 🔴 P1

### Visual: how the browser decides which rule wins

```mermaid
flowchart TB
    A["Multiple rules target the same element + property"] --> B{"Origin & importance<br/>(!important, user-agent vs author)"}
    B -->|tie| L{"Cascade layers<br/>(@layer order)"}
    L -->|tie| C{"Specificity<br/>(inline, IDs, classes, elements)"}
    C -->|tie| D{"Source order<br/>(last one wins)"}
    D --> E["Winning value"]
    E --> F{"No value at all?"}
    F -->|inherited property, e.g. color, font| G["Inherit from parent"]
    F -->|non-inherited, e.g. margin, border| H["Use initial value"]
```

### Specificity scoring (A, B, C)

| Selector piece | Counts as | Example |
|---|---|---|
| Inline `style=""` | beats all selectors | `<p style="color:red">` |
| ID | **A** (1,0,0) | `#cart` |
| Class, attribute, pseudo-class | **B** (0,1,0) | `.btn`, `[type="text"]`, `:hover`, `:nth-child()` |
| Element, pseudo-element | **C** (0,0,1) | `div`, `::before` |
| `*`, combinators (`> + ~ space`), `:where()` | 0 | `:where(.card) p` |
| `:is()`, `:not()`, `:has()` | specificity of their **most specific argument** | `:not(#x)` = (1,0,0) |

Compare left to right like version numbers: `(1,0,0)` beats `(0,15,0)`. Eleven classes never beat one ID.

```css
#nav .link:hover   { color: red;   }  /* (1,2,0) */
nav ul li a.link   { color: blue;  }  /* (0,1,4) */
.link              { color: green !important; } /* !important jumps above all normal rules */
```

### Selectors cheat sheet

| Selector | Meaning |
|---|---|
| `A B` | B anywhere inside A (descendant) |
| `A > B` | B is a direct child of A |
| `A + B` | B immediately after sibling A |
| `A ~ B` | any B sibling after A |
| `[href^="https"]` / `$=` / `*=` | attribute starts / ends / contains |
| `:nth-child(2n+1)`, `:first-child`, `:last-of-type` | position-based |
| `:focus-visible` | focus from keyboard (not mouse click): use for focus rings |
| `:has(img)` | parent selector: "element that contains an img" |
| `::before`, `::after` | generated content (needs `content: ""`) |

### Inheritance
- **Inherited by default:** text-related: `color`, `font-*`, `line-height`, `text-align`, `visibility`, `cursor`.
- **Not inherited:** box-related: `margin`, `padding`, `border`, `width`, `background`, `display`, `position`.
- Force with keywords: `inherit`, `initial`, `unset`, `revert`.

### ⚠️ Mistakes
- Fighting specificity with more IDs/`!important` → "specificity wars". Fix: low-specificity class-based architecture (BEM, utility classes like Tailwind, CSS Modules).
- Believing class count can overflow into ID level.

### 🗣️ What to say
**30 sec:** "When rules conflict, the cascade decides: first importance and origin, then specificity, then source order, with the last one winning. Specificity is counted as IDs, then classes/attributes/pseudo-classes, then elements; inline styles beat selectors and `!important` beats everything normal. If no rule sets a property, inherited properties like color and font come from the parent, others use their initial value."

**60 sec:** Add: "In practice I keep specificity flat and low, mostly single classes, using CSS Modules or Tailwind so I rarely need `!important`. Modern CSS helps: `:where()` has zero specificity, which is great for resets, and cascade layers let me order whole groups of styles, like reset, base, components, utilities, independent of specificity."

**Deep dive:** Walk through the cascade order fully: origin (user-agent < user < author), `!important` reverses origin order, cascade layers (`@layer`), specificity, order of appearance; plus `:is()` taking the highest argument specificity and `:has()` as the long-awaited parent selector.

### ↪️ Follow-ups
- **Q: Specificity of `ul#nav li.active a`?** IDs 1, classes 1, elements 3 → (1,1,3).
- **Q: How do CSS Modules avoid conflicts?** Class names are hashed at build time (`.btn` → `.Button_btn__x7f2`), so styles are locally scoped per component.

---

## 2.2 Box Model + Margin vs Padding — 🔴 P1

### Visual

```mermaid
flowchart TB
    subgraph M["MARGIN — transparent space OUTSIDE border, between elements (can collapse, can be negative)"]
        subgraph B["BORDER"]
            subgraph P["PADDING — space INSIDE border, takes the element's background"]
                C["CONTENT<br/>width × height"]
            end
        end
    end
```

### Concept: `box-sizing` changes what `width` means

| `box-sizing` | `width: 200px; padding: 20px; border: 5px` → rendered width |
|---|---|
| `content-box` (default) | 200 + 2×20 + 2×5 = **250px** (width = content only) |
| `border-box` | **200px** (width includes padding + border; content shrinks to 150px) |

```css
/* Standard modern reset: predictable sizing everywhere */
*, *::before, *::after { box-sizing: border-box; }
```

### Margin vs padding

| | Margin | Padding |
|---|---|---|
| Location | Outside border | Inside border |
| Background | Transparent | Shows element's background |
| Clickable area | Not part of element | Part of element (bigger click target) |
| Negative values | ✅ allowed | ❌ not allowed |
| Collapsing | ✅ vertical margins of blocks can collapse | ❌ never |
| `auto` | `margin: 0 auto` centers a block with a width | Not valid |

### Margin collapsing (a favourite trick question)
Vertical margins between adjacent **block** elements in normal flow **collapse into the larger one** instead of adding.

```css
.a { margin-bottom: 30px; }
.b { margin-top: 20px; }   /* gap between .a and .b = 30px, NOT 50px */
```
Also happens between a parent and its first/last child (child margin "leaks" out of the parent). **Does not happen** in flex/grid containers, with padding/border on the parent, with `display: flow-root`, or horizontally.

### 🗣️ What to say
**30 sec:** "Every element is a box: content, padding, border, margin. Padding is inside the border and shares the background; margin is outside and creates space between elements. By default `width` sets only the content, so padding and border add to it. That's why I always set `box-sizing: border-box`, so width includes padding and border."

**60 sec:** Add margin collapsing with an example and how flex/grid avoid it; negative margins; `margin: auto` for centering and for pushing items in flex (`margin-left: auto` pushes an item to the right).

**Deep dive:** Explain block formatting contexts (BFC): a BFC contains floats and prevents margin collapse with children; created by `display: flow-root`, `overflow` other than visible, flex/grid items, etc.

### ↪️ Follow-ups
- **Q: Why does my child's `margin-top` push the parent down?** Parent-child margin collapse. Fix with parent `padding-top`, a border, `display: flow-root`, or making the parent flex/grid.
- **Q: Does `outline` affect layout?** No. Outline is drawn outside the border and takes no space. Good for focus rings.

---

## 2.3 Display Property — 🟡 P2

| Value | Behaviour |
|---|---|
| `block` / `inline` / `inline-block` | See `01a` §1.5 |
| `none` | Removed from layout and the accessibility tree |
| `flex` / `inline-flex` | One-dimensional layout container for children |
| `grid` / `inline-grid` | Two-dimensional layout container |
| `contents` | The element's box disappears; children act as children of the grandparent (careful: can break a11y on some elements) |
| `flow-root` | Block that creates a new BFC (contains floats, stops margin collapse) |
| `table`, `list-item` | Table and `li` behaviours |

| Hide technique | Takes space? | Clickable? | Screen reader? | Transitions? |
|---|---|---|---|---|
| `display: none` | ❌ | ❌ | ❌ hidden | ❌ |
| `visibility: hidden` | ✅ | ❌ | ❌ hidden | ✅ (discrete) |
| `opacity: 0` | ✅ | ✅ still clickable! | ✅ still read | ✅ |
| `.sr-only` (clip pattern) | ❌ visually | ❌ | ✅ read | — |

---

## 2.4 Positioning — 🔴 P1

### Visual

```mermaid
flowchart TB
    S["static (default)<br/>normal flow; top/left/z-index ignored"]
    R["relative<br/>stays in flow, offset visually from its normal spot;<br/>becomes containing block for absolute children"]
    A["absolute<br/>removed from flow; positioned relative to<br/>nearest POSITIONED ancestor (else initial containing block)"]
    F["fixed<br/>removed from flow; relative to viewport;<br/>stays on scroll (unless an ancestor has transform)"]
    ST["sticky<br/>relative until a scroll threshold, then 'sticks'<br/>within its scrolling container / parent"]
    S --> R --> A --> F --> ST
```

| Value | In normal flow? | Positioned relative to | Typical use |
|---|---|---|---|
| `static` | ✅ | — | default |
| `relative` | ✅ (original space kept) | its own normal position | nudge; anchor for absolute children |
| `absolute` | ❌ | nearest ancestor with `position` ≠ static | badges, dropdowns, tooltips |
| `fixed` | ❌ | viewport | sticky header, chat widget, modals |
| `sticky` | ✅ until it sticks | nearest scrolling ancestor | table headers, section titles |

```css
/* Notification badge on a cart icon (Amazon cart count) */
.cart      { position: relative; }               /* 1. anchor */
.cart .badge {
  position: absolute; top: -6px; right: -6px;    /* 2. relative to .cart */
}

/* Sticky category bar */
.category-bar { position: sticky; top: 0; z-index: 10; }
```

### ⚠️ Mistakes
- `absolute` child flies to the page corner because no ancestor is positioned → add `position: relative` on the intended parent.
- `sticky` "not working": needs a threshold (`top: 0`), and fails if an ancestor has `overflow: hidden/auto` (that ancestor becomes the scroll container) or the parent is no taller than the sticky element.
- `fixed` element behaving like `absolute`: an ancestor has `transform`, `filter`, or `perspective`, which creates a new containing block.

### 🗣️ What to say
**30 sec:** "Static is the default flow. Relative keeps the element in flow but lets me offset it, and it becomes the reference point for absolutely positioned children. Absolute removes the element from flow and positions it relative to the nearest positioned ancestor. Fixed is relative to the viewport and stays during scroll. Sticky behaves like relative until a scroll threshold, then sticks within its container."

**60 sec:** Add the badge example, the three common bugs above, and that `z-index` only works on positioned elements (or flex/grid items).

**Deep dive:** Containing blocks, how `transform` on an ancestor changes the containing block for `fixed`, and why modals are often rendered via a React portal to `document.body` to escape `overflow: hidden` and stacking contexts.

---

## 2.5 Flexbox — 🔴 P1

### Visual: axes

```mermaid
flowchart LR
    subgraph Container["display: flex; flex-direction: row"]
        direction LR
        I1["item 1"] --> I2["item 2"] --> I3["item 3"]
    end
    MA["MAIN AXIS → (row)<br/>justify-content controls this"] -.-> Container
    CA["CROSS AXIS ↓<br/>align-items controls this"] -.-> Container
```

> With `flex-direction: column`, the axes swap: main axis is vertical, so `justify-content` works vertically.

### Container properties

| Property | Values | What it does |
|---|---|---|
| `flex-direction` | `row` \| `column` \| `row-reverse` | Sets main axis |
| `justify-content` | `flex-start center flex-end space-between space-around space-evenly` | Distributes space on **main** axis |
| `align-items` | `stretch` (default) `center flex-start flex-end baseline` | Aligns items on **cross** axis |
| `flex-wrap` | `nowrap` (default) \| `wrap` | Allow multiple lines |
| `align-content` | like justify-content | Spacing **between lines** (only with wrap) |
| `gap` | `16px` | Space between items (no margin hacks) |

### Item properties: `flex: grow shrink basis`

| Shorthand | Expands to | Meaning |
|---|---|---|
| `flex: 1` | `1 1 0%` | Take equal share of free space, starting from 0 |
| `flex: auto` | `1 1 auto` | Grow/shrink, starting from content size |
| `flex: none` | `0 0 auto` | Rigid: content size, never grow or shrink |
| `flex: 0 0 250px` | — | Fixed 250px sidebar |

```
space-between:  |item    item    item|
space-around:   | item   item   item |   (half-size gaps at edges)
space-evenly:   |  item  item  item  |   (equal gaps everywhere)
```

```css
/* Navbar: logo left, links right */
.nav { display: flex; align-items: center; justify-content: space-between; gap: 1rem; }

/* Perfect centering */
.center { display: flex; justify-content: center; align-items: center; min-height: 100vh; }

/* Push last item to the right */
.nav .cart { margin-left: auto; }

/* Sidebar + fluid content */
.layout  { display: flex; }
.sidebar { flex: 0 0 250px; }
.content { flex: 1; min-width: 0; }  /* min-width:0 stops long content overflowing */
```

> ⚠️ **The `min-width: 0` gotcha:** flex items default to `min-width: auto`, meaning they won't shrink below their content's minimum size. Long URLs or `<pre>` blocks then overflow. Setting `min-width: 0` (or `overflow: hidden`) fixes it.

---

## 2.6 CSS Grid — 🔴 P1

### Visual: grid lines and areas

```mermaid
flowchart TB
    subgraph G["grid-template-areas"]
        direction TB
        H["header &nbsp; header &nbsp; header"]
        subgraph row2[" "]
            direction LR
            S["sidebar"] --- MN["main &nbsp; main"]
        end
        FT["footer &nbsp; footer &nbsp; footer"]
    end
```

```css
/* Page layout with named areas */
.page {
  display: grid;
  grid-template-columns: 250px 1fr 1fr;
  grid-template-rows: auto 1fr auto;
  grid-template-areas:
    "header  header header"
    "sidebar main   main"
    "footer  footer footer";
  min-height: 100vh;
  gap: 16px;
}
header { grid-area: header; }
aside  { grid-area: sidebar; }
main   { grid-area: main; }
footer { grid-area: footer; }

/* Responsive product grid with NO media queries (Flipkart-style card grid) */
.products {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(220px, 1fr));
  gap: 1rem;
}

/* Item spanning */
.featured { grid-column: 1 / 3; }      /* from line 1 to line 3 = 2 columns */
.banner   { grid-column: 1 / -1; }     /* full width: -1 = last line */
```

- `fr` = fraction of **remaining** free space.
- `minmax(220px, 1fr)` = at least 220px, at most an equal share.
- `auto-fill` keeps empty tracks; `auto-fit` collapses empty tracks so items stretch to fill the row.

### Flexbox vs Grid

| | Flexbox | Grid |
|---|---|---|
| Dimensions | **1-D** (row *or* column) | **2-D** (rows *and* columns) |
| Driven by | **Content** (items size themselves, layout flows) | **Layout** (you define tracks, items placed into them) |
| Best for | Navbars, toolbars, centering, button groups, card internals | Page layouts, galleries, dashboards, forms with aligned columns |
| Overlap items | Hard | Easy (same grid area) |

### 🗣️ What to say (Flexbox + Grid)
**30 sec:** "Flexbox is one-dimensional: it lays items out along a main axis, row or column, and it's content-driven. Great for navbars, centering, and aligning items in a row. Grid is two-dimensional: I define rows and columns and place items into them, which is ideal for page layouts and card galleries. I often use both: grid for the page skeleton, flex inside components."

**60 sec:** "In flexbox, `justify-content` controls the main axis and `align-items` the cross axis, and `flex: 1` means grow and shrink equally from a zero basis. In grid I use `fr` units and `minmax`, and `repeat(auto-fill, minmax(220px, 1fr))` gives a responsive product grid without media queries. A common flex gotcha is items overflowing because of `min-width: auto`; setting `min-width: 0` fixes it."

**Deep dive:** Explain the flex algorithm: compute flex-basis → sum → distribute positive free space by `flex-grow` ratios or negative space by `flex-shrink × basis`; grid track sizing (`fr` only takes leftover space after fixed/auto tracks); `subgrid` for aligning nested components to the parent grid.

### ↪️ Follow-ups
- **Q: How do you center a div?** Flex: `display:flex; justify-content:center; align-items:center`. Grid: `display:grid; place-items:center`. Block with known width: `margin: 0 auto` (horizontal only). Absolute: `top:50%; left:50%; transform: translate(-50%,-50%)`.
- **Q: `flex: 1` vs `flex-grow: 1`?** `flex: 1` sets basis to `0%`, so items end up equal width regardless of content. `flex-grow: 1` alone keeps basis `auto`, so leftover space is shared but items with more content stay wider.

---

## 2.7 Responsive Design + Media Queries — 🔴 P1

### Visual: mobile-first

```mermaid
flowchart LR
    A["Base styles<br/>(mobile, single column)"] --> B["@media (min-width: 640px)<br/>tablet: 2 columns"] --> C["@media (min-width: 1024px)<br/>desktop: 4 columns + sidebar"]
```

```html
<!-- Without this, mobile browsers render at ~980px and zoom out -->
<meta name="viewport" content="width=device-width, initial-scale=1">
```

```css
/* Mobile-first: base = small screens, add complexity upward with min-width */
.products { display: grid; grid-template-columns: 1fr; gap: 12px; }

@media (min-width: 640px)  { .products { grid-template-columns: repeat(2, 1fr); } }
@media (min-width: 1024px) { .products { grid-template-columns: repeat(4, 1fr); } }

/* Respect user preferences */
@media (prefers-reduced-motion: reduce) { * { animation: none !important; transition: none !important; } }
@media (prefers-color-scheme: dark)     { :root { --bg: #111; --fg: #eee; } }

/* Fluid typography: scales between 1rem and 2rem */
h1 { font-size: clamp(1.5rem, 1rem + 2vw, 2.5rem); }

/* Container queries: respond to the COMPONENT's width, not the viewport */
.card-wrapper { container-type: inline-size; }
@container (min-width: 400px) { .card { display: flex; } }
```

Responsive toolkit: fluid layouts (%, `fr`, flex), flexible images (`max-width: 100%; height: auto`), media queries, `clamp()`, `srcset`, container queries.

### 🗣️ What to say
**30 sec:** "Responsive design means one codebase that adapts to any screen. I start with the viewport meta tag, build mobile-first base styles, then add `min-width` media queries for larger breakpoints. I prefer fluid techniques, like grid with `minmax`, `clamp()` for type, and flexible images, so I need fewer breakpoints."

**60 sec:** Add: why mobile-first (simpler base CSS, progressive enhancement, mobile traffic dominates for apps like Flipkart), breakpoints chosen by content not devices, container queries for reusable components, and testing in DevTools device mode plus on a real device.

**Deep dive:** Responsive images with `srcset`/`sizes`/`<picture>` for art direction; `dvh` units for mobile browser toolbars; user preference media features; avoiding layout shift with aspect-ratio boxes (`aspect-ratio: 16/9`).

---

## 2.8 CSS Units — 🟡 P2

| Unit | Relative to | Use for |
|---|---|---|
| `px` | Absolute (1 CSS pixel; not a device pixel on high-DPR screens) | Borders, shadows, fine detail |
| `rem` | **Root** (`html`) font-size (default 16px) | Font sizes, spacing: consistent and respects user browser font settings |
| `em` | **Parent's** font-size when used on `font-size`; the element's **own** font-size for other properties | Padding that scales with a component's text (buttons) |
| `%` | Parent's corresponding dimension (width → parent width; `padding` % → parent **width** even vertically) | Fluid widths |
| `vw` / `vh` | 1% of viewport width / height | Full-screen sections, fluid type |
| `dvh` / `svh` / `lvh` | Dynamic / small / large viewport height | Fixes mobile `100vh` overflowing under browser toolbars |
| `fr` | Fraction of free space in grid | Grid tracks |
| `ch` | Width of "0" character | Readable line length: `max-width: 65ch` |

```css
html { font-size: 100%; }        /* 16px; respects user's browser setting */
.parent { font-size: 20px; }
.child  { font-size: 1.5em; }    /* 30px: em compounds with nesting! */
.child2 { font-size: 1.5rem; }   /* 24px: always relative to root */
```

🗣️ **Say:** "I use `rem` for font sizes and spacing because it scales with the user's browser font settings, which is an accessibility win, and doesn't compound like `em`. `em` is useful when something should scale with its own component's text, like button padding. `px` for borders. `vw`/`vh` for viewport-based layouts, with `dvh` on mobile because `100vh` includes the area under the browser toolbar."

---

## 2.9 Z-index & Stacking Context — 🟡 P2 (classic "why doesn't my z-index work?")

### Visual: z-index is only compared among siblings in the same stacking context

```mermaid
flowchart TB
    Root["Root stacking context (html)"]
    Root --> A["Header<br/>position: relative; z-index: 1<br/>→ creates stacking context A"]
    Root --> B["Main<br/>position: relative; z-index: 2<br/>→ creates stacking context B"]
    A --> A1["Dropdown z-index: 9999<br/>⚠️ still BELOW everything in Main<br/>because A (1) < B (2)"]
    B --> B1["Card z-index: 1"]
```

### Concept
A **stacking context** is an isolated 3-D layer group. Children's `z-index` values only compete **inside** their parent context; the whole context is then stacked as one unit in its parent. Created by:
- Root `html` element
- `position: relative/absolute` + `z-index` other than `auto`
- `position: fixed` or `sticky`
- `opacity < 1`, `transform`, `filter`, `perspective`, `clip-path`, `mask`
- flex/grid child with `z-index` ≠ auto
- `isolation: isolate`, `will-change` on those properties, `contain: paint`

**Painting order within a context (back to front):** context background/borders → negative z-index children → block boxes in flow → floats → inline content → `z-index: 0/auto` positioned → positive z-index.

🗣️ **Say:** "z-index only works on positioned elements or flex/grid items, and it's only compared within the same stacking context. If a parent creates a stacking context, for example through `transform` or `opacity` less than one, then even `z-index: 9999` on a child can't escape above a sibling of the parent with a higher z-index. The fix is to raise the parent's context, remove the property creating it, or render the overlay through a portal at the top of the DOM, which is what modal libraries do."

---

## 2.10 Transitions & Animations — 🟡 P2

| | `transition` | `@keyframes` + `animation` |
|---|---|---|
| Trigger | A state change (`:hover`, class toggle) | Runs on its own (load, infinite) |
| States | Start → end | Many keyframes |
| Looping | ❌ | ✅ `infinite` |
| Use | Button hover, dropdown open | Loaders, skeletons, attention pulses |

```css
.btn { transition: transform 150ms ease-out, box-shadow 150ms ease-out; }
.btn:hover { transform: translateY(-2px); box-shadow: 0 4px 12px rgb(0 0 0 / .2); }

@keyframes shimmer { from { background-position: -200% 0; } to { background-position: 200% 0; } }
.skeleton { background: linear-gradient(90deg,#eee 25%,#f5f5f5 50%,#eee 75%);
            background-size: 200% 100%; animation: shimmer 1.2s linear infinite; }
```

**Performance rule:** animate only `transform` and `opacity` (compositor-only, GPU) → smooth 60fps. Animating `width/top/left/margin` triggers layout every frame → jank. Respect `prefers-reduced-motion`.

🗣️ **Say:** "Transitions interpolate between two states when something changes, like a hover. Animations use keyframes and can run on their own or loop. For performance I animate only transform and opacity, because they can be handled by the compositor without layout or paint, and I disable motion for users who set prefers-reduced-motion."

---

## 2.11 Common Layout Problems & Fixes — 🟡 P2

| Problem | Cause | Fix |
|---|---|---|
| Center a div | — | `display:grid; place-items:center` |
| Footer not at bottom on short pages | Body shorter than viewport | `body { min-height: 100dvh; display: flex; flex-direction: column } main { flex: 1 }` |
| Equal-height cards | Different content lengths | Flex/grid stretch by default; inside card: `display:flex; flex-direction:column` + `margin-top:auto` on the button |
| Image overflows container | Intrinsic size | `img { max-width: 100%; height: auto; display: block }` |
| Flex item with long text overflows | `min-width: auto` | `min-width: 0` on the item |
| Text truncation with `…` | — | `white-space:nowrap; overflow:hidden; text-overflow:ellipsis` (multi-line: `-webkit-line-clamp`) |
| Horizontal scrollbar on mobile | Element wider than viewport (`100vw` includes scrollbar, fixed widths) | Find with DevTools; use `%`/`max-width`; avoid `width: 100vw` |
| Layout shift when images load | No reserved space | `width`/`height` attributes or `aspect-ratio` |
| `z-index` ignored | Not positioned / stacking context | See §2.9 |
| Gap under image | Inline baseline alignment | `display:block` |
| Child margin leaks out of parent | Margin collapse | Parent `padding` or `display: flow-root` |

---

## ⚡ CSS Quick Revision
- Cascade: importance → layers → **specificity (ID, class, element)** → source order. Inline > ID > class > element.
- Box: content → padding → border → margin. Use `border-box`. Vertical margins collapse (not in flex/grid).
- Position: static, relative (anchor), absolute (nearest positioned ancestor), fixed (viewport), sticky (threshold).
- Flex = 1-D, content-driven. Grid = 2-D, layout-driven. `flex: 1` = `1 1 0%`. `repeat(auto-fill, minmax(220px,1fr))`.
- Mobile-first + `min-width` queries + viewport meta tag. `clamp()`, container queries.
- `rem` for type/spacing, `em` compounds, `dvh` on mobile.
- z-index works only in same stacking context; `transform`/`opacity<1` create one.
- Animate only `transform`/`opacity`.
