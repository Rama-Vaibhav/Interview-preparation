## CSS custom properties and design tokens — 🔴 P1

**Custom properties** (CSS variables) are values defined once and reused, which the browser resolves at runtime. Unlike preprocessor variables (Sass `$color`), they cascade, inherit and can change at runtime, for example for a dark theme or a per-plant colour.

```css
:root {
  /* design tokens: the single source of truth for the visual language */
  --color-primary: #1d5fa8;
  --color-danger: #b8322a;
  --color-text: #1b2129;
  --color-surface: #ffffff;
  --space-1: 4px; --space-2: 8px; --space-3: 16px; --space-4: 24px;
  --radius: 6px;
  --font-body: system-ui, sans-serif;
}

[data-theme="dark"] {
  --color-text: #e8edf3;
  --color-surface: #14181d;
}

.card {
  background: var(--color-surface);
  color: var(--color-text);
  padding: var(--space-3);
  border-radius: var(--radius);
}
.status-badge { background: var(--badge-bg, #e6ecf3); }   /* fallback value if unset */
```

**Design tokens** are named design decisions (colours, spacing, typography, radii) shared by designers and developers. In larger organisations they are generated from a design tool into CSS variables, Tailwind configuration and native app themes, so every product stays consistent.

## Utility-first CSS with Tailwind — 🔴 P1

Tailwind CSS provides small single-purpose classes that you compose in markup instead of writing custom CSS for each component.

```html
<div class="mx-auto max-w-3xl rounded-lg border border-slate-200 bg-white p-6 shadow-sm">
  <h2 class="text-lg font-semibold text-slate-900">Pending approvals</h2>
  <ul class="mt-4 divide-y divide-slate-100">
    <li class="flex items-center justify-between py-3">
      <span class="text-sm text-slate-700">PR-1042 · Hydraulic oil, 200 L</span>
      <button class="rounded-md bg-blue-700 px-3 py-1.5 text-sm font-medium text-white hover:bg-blue-800
                     focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2">
        Review
      </button>
    </li>
  </ul>
</div>
```

**How it works:** Tailwind scans your source files for class names and generates only the CSS for classes you actually use, so the final stylesheet stays small. Tailwind v4 (2025) moved configuration into CSS (`@import "tailwindcss";` and an `@theme` block that defines tokens as CSS variables) and uses a much faster engine. Older projects use v3 with a `tailwind.config.js` file.

```css
/* Tailwind v4: tokens defined in CSS become utilities such as bg-brand and text-brand */
@import "tailwindcss";
@theme {
  --color-brand: #1d5fa8;
  --font-display: "Inter", sans-serif;
}
```

| Strengths | Weaknesses |
|---|---|
| No naming of classes, no dead CSS, consistent spacing and colour scale | Long class lists in markup; needs discipline to stay readable |
| Styles live next to markup; easy to change one component without side effects | Teams must learn the vocabulary |
| Responsive (`md:`), state (`hover:`, `focus-visible:`) and dark-mode (`dark:`) variants built in | Without components, repeated class lists get copied everywhere |

The answer to repetition is **components**, not `@apply`: a `<Button variant="primary">` React or Angular component owns its class list once.

## Component frameworks: Bootstrap and friends — 🟡 P2

**Bootstrap** provides a grid system, ready-made components (navbars, modals, forms, tables, alerts) and JavaScript behaviours. It is common in enterprise and legacy applications because it gives a consistent, professional look quickly without design resources.

```html
<div class="container">
  <div class="row g-3">
    <div class="col-12 col-md-6">
      <label for="plant" class="form-label">Plant</label>
      <select id="plant" class="form-select"><option>Nagpur</option></select>
    </div>
    <div class="col-12 col-md-6">
      <label for="date" class="form-label">Posting date</label>
      <input id="date" type="date" class="form-control" />
    </div>
  </div>
  <button class="btn btn-primary mt-3">Search</button>
</div>
```

| Approach | Examples | Best when |
|---|---|---|
| Component framework with its own look | Bootstrap, Angular Material, MUI (React), PrimeNG/PrimeReact, Ant Design | Internal tools that need many standard components fast; data-heavy admin screens |
| Utility-first CSS | Tailwind | Custom designs, design systems, teams willing to build their own components |
| Unstyled, accessible primitives plus your styles | Radix UI, React Aria, shadcn/ui (copies Radix-based components into your code), Angular CDK | A custom design system with accessibility handled by experts |
| Enterprise design systems | SAP Fiori (UI5), Microsoft Fluent UI | Consistency with the vendor's products, such as apps shown alongside SAP Fiori |

> **In the enterprise:** if your applications sit beside SAP Fiori screens, users benefit when your custom apps follow similar patterns: the same table behaviour, the same placement of primary actions, and the same date formats. Consistency reduces training and errors more than visual novelty does.

## Animations that help rather than distract — 🟡 P2

Animation in business software should communicate: a row that was just added, a panel opening, a saved state. Keep it short (150–300 ms) and animate only `transform` and `opacity`, which the browser can do on the compositor without layout work.

```css
.toast {
  transform: translateY(8px);
  opacity: 0;
  transition: transform 200ms ease-out, opacity 200ms ease-out;
}
.toast.is-visible { transform: translateY(0); opacity: 1; }

@keyframes highlight-new-row {
  from { background-color: #fff6d6; }
  to   { background-color: transparent; }
}
.row-new { animation: highlight-new-row 1.2s ease-out; }

/* Respect users who ask the operating system for less motion */
@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after { animation-duration: 0.01ms !important; transition-duration: 0.01ms !important; }
}
```

Modern CSS also offers the **View Transitions API** for animating between page states, and **container queries** (`@container`) for components that adapt to the space they are placed in rather than to the viewport, which suits dashboards built from reusable widgets.

## Exercises

1. **[Build, Easy]** Define a set of design tokens as CSS custom properties (colours, spacing, radius, typography) and build a light and a dark theme switched by a `data-theme` attribute. Check that all text meets 4.5:1 contrast in both themes.
2. **[Build, Medium]** Build a responsive dashboard layout with CSS Grid: a header, a collapsible sidebar, and a main area of KPI cards that shows four columns on wide screens, two on tablets and one on phones. Then make each card adapt with a container query.
3. **[Build, Medium]** Recreate the same "pending approvals" card three ways: plain CSS with BEM class names, Tailwind utilities, and Bootstrap classes. Write five lines comparing the three for a team of four developers maintaining 40 screens.
4. **[Debug, Easy]** An animated progress bar makes the page stutter on low-end tablets. Its CSS animates `width` from 0 to 100%. Explain why it stutters and fix it.

<!-- SOLUTIONS -->

### Exercise 1 — Tokens and themes

```css
:root {
  --c-bg: #ffffff; --c-text: #1b2129; --c-muted: #4d5a68; --c-primary: #1d5fa8; --c-border: #d5dde6;
  --space-2: 8px; --space-3: 16px; --radius: 6px; --font: system-ui, sans-serif;
}
[data-theme="dark"] {
  --c-bg: #121820; --c-text: #e8edf3; --c-muted: #a9b6c4; --c-primary: #7fb0ee; --c-border: #2b3642;
}
body { background: var(--c-bg); color: var(--c-text); font-family: var(--font); }
.muted { color: var(--c-muted); }
```

```js
document.documentElement.dataset.theme =
  localStorage.getItem('theme') ?? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
```

Check contrast with the browser DevTools colour picker or a contrast checker. The muted greys are the usual failures: `#4d5a68` on white and `#a9b6c4` on `#121820` both exceed 4.5:1, while lighter greys often do not. The primary colour needs a different value per theme for the same reason.

### Exercise 2 — Dashboard grid with container queries

```css
.layout { display: grid; grid-template-columns: 240px 1fr; grid-template-rows: auto 1fr; min-height: 100vh; }
.layout > header { grid-column: 1 / -1; }
.layout.collapsed { grid-template-columns: 64px 1fr; }
.cards { display: grid; gap: 16px; grid-template-columns: repeat(4, minmax(0, 1fr)); padding: 16px; }
@media (max-width: 1024px) { .cards { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@media (max-width: 640px)  { .layout { grid-template-columns: 1fr; } .cards { grid-template-columns: 1fr; } }

.card { container-type: inline-size; }
.card .kpi { display: flex; flex-direction: column; }
@container (min-width: 280px) { .card .kpi { flex-direction: row; justify-content: space-between; } }
```

`minmax(0, 1fr)` prevents long content (such as an unbroken material code) from stretching a column, the grid equivalent of the `min-width: 0` flexbox fix covered earlier in this chapter. A simpler alternative for the cards is `grid-template-columns: repeat(auto-fit, minmax(220px, 1fr))`, which needs no media queries.

### Exercise 3 — Comparison (sample conclusion)

- **Plain CSS with BEM:** full control and no dependencies, but naming takes effort, and dead CSS accumulates because nobody is sure what is safe to delete.
- **Tailwind:** fastest to build consistent screens, no dead CSS, and changes are local; it needs agreed conventions and shared components to avoid copied class lists.
- **Bootstrap:** fastest start with standard components and a familiar look; customising beyond the theme fights the framework, and its JavaScript components can clash with React's or Angular's rendering.

For four developers and 40 data-heavy internal screens, either Bootstrap (or a component library such as Angular Material or MUI) or Tailwind with a small shared component set is defensible. The most important decision is to pick one and write it down as the team convention.

### Exercise 4 — Animating `width`

Changing `width` triggers **layout** for the element (and possibly its neighbours), then paint and composite, on every frame. On a slow CPU that misses the 16 ms frame budget and stutters. Animate `transform` instead, which only needs compositing:

```css
.progress { overflow: hidden; }
.progress-bar { width: 100%; transform-origin: left; transform: scaleX(0); transition: transform 300ms linear; }
/* update from JavaScript: bar.style.transform = `scaleX(${fraction})`; */
```
