# Module 1A · HTML5 & the Browser

> Order of importance for interviews: **Browser rendering + async/defer** → **semantic HTML** → **DOM** → **block vs inline** → forms → accessibility → SEO.

---

## 1.1 Browser Rendering Process (Critical Rendering Path) — 🔴 P1

### Visual: from bytes to pixels

```mermaid
flowchart LR
    A["HTML bytes"] --> B["Tokenizer<br/>tokens"] --> C["DOM tree"]
    D["CSS bytes"] --> E["CSSOM tree"]
    C --> F["Render tree<br/>(visible nodes + computed styles)"]
    E --> F
    F --> G["Layout / Reflow<br/>(geometry: x, y, width, height)"]
    G --> H["Paint<br/>(pixels into layers)"]
    H --> I["Composite<br/>(GPU stacks layers)"]
    I --> J["🖥️ Screen"]
    K["JavaScript"] -. "can modify" .-> C
    K -. "can modify" .-> E
```

### Concept
When the browser receives HTML it goes through a pipeline called the **Critical Rendering Path (CRP)**:

| Step | What happens | Notes |
|---|---|---|
| 1. **Parse HTML → DOM** | Bytes → characters → tokens → nodes → **DOM tree** | Incremental: the browser builds the DOM while bytes are still arriving |
| 2. **Parse CSS → CSSOM** | All CSS (external, `<style>`, inline) → **CSSOM** | CSS is **render-blocking**: the browser won't paint until CSSOM is ready (otherwise you'd see a flash of unstyled content) |
| 3. **Render tree** | DOM + CSSOM combined, **only visible nodes** | `display:none` elements are **not** in the render tree; `visibility:hidden` elements **are** (they take space) |
| 4. **Layout (reflow)** | Calculates exact position and size of every box | Expensive; triggered by geometry changes |
| 5. **Paint** | Fills pixels: text, colours, borders, shadows, into layers | Triggered by visual changes (colour, background) |
| 6. **Composite** | GPU combines layers in the right order | `transform` and `opacity` changes can skip layout + paint → smooth 60fps animations |

### Internal working: why JavaScript blocks parsing
A normal `<script>` is **parser-blocking**: the HTML parser stops, downloads the script, *runs it*, then continues. Why? Because the script might call `document.write()` or read the DOM/CSSOM, so the browser cannot safely keep parsing. Also, if a script reads styles, it must wait for pending CSS too (CSS blocks script execution).

Browsers mitigate this with a **preload scanner** that looks ahead in the HTML and starts downloading scripts/styles/images early, but *execution* still blocks.

### Reflow vs repaint vs composite

| Change | Triggers | Cost |
|---|---|---|
| `width`, `height`, `top`, `margin`, font-size, adding DOM nodes | Layout → Paint → Composite | 💰💰💰 |
| `color`, `background`, `box-shadow`, `visibility` | Paint → Composite | 💰💰 |
| `transform`, `opacity` | Composite only | 💰 |

**Layout thrashing:** reading a layout property (`offsetHeight`, `getBoundingClientRect()`) right after writing a style forces the browser to do a **synchronous layout**. Doing this in a loop is a classic performance bug.

```js
// ❌ Layout thrashing: read/write/read/write → forced reflow every iteration
items.forEach(el => {
  const h = el.offsetHeight;        // READ (forces layout)
  el.style.height = h + 10 + 'px';  // WRITE (invalidates layout)
});

// ✅ Batch reads, then batch writes
const heights = items.map(el => el.offsetHeight);        // all READS
items.forEach((el, i) => el.style.height = heights[i] + 10 + 'px'); // all WRITES
```

### ⚠️ Common mistakes
- Saying "the browser waits for the whole HTML before building the DOM". It parses **incrementally**.
- Confusing `display:none` (removed from render tree, no space) with `visibility:hidden` (in render tree, takes space, invisible).
- Animating `top/left` instead of `transform: translate()`.

### 🗣️ What to say
**30 sec:** "The browser parses HTML into the DOM and CSS into the CSSOM, combines them into a render tree of visible elements, runs layout to compute geometry, paints pixels, and composites layers on the GPU. CSS is render-blocking, and normal scripts are parser-blocking, which is why we use `defer` and put critical CSS early."

**60 sec:** "Rendering is a pipeline: DOM, CSSOM, render tree, layout, paint, composite. The DOM is built incrementally as bytes arrive. CSS blocks rendering because the browser doesn't want to show unstyled content, and a classic script blocks the parser because it might modify the document. After the first render, any change re-enters the pipeline at some stage: changing width triggers layout, changing colour only triggers paint, and changing `transform` or `opacity` can be done on the compositor alone. That's why for animations I use transforms, and why I avoid layout thrashing, where I interleave DOM reads and writes and force synchronous reflows."

**Deep dive:** Add: preload scanner; `<link rel="preload">` for critical fonts; inlining critical CSS; Core Web Vitals (LCP measures how fast the main content appears, INP measures responsiveness, CLS measures layout shift); `requestAnimationFrame` to batch visual updates before the next frame; `will-change: transform` promotes an element to its own layer (use sparingly, layers cost memory).

### ↪️ Follow-ups
- **Q: Does CSS block HTML parsing?** No. CSS blocks *rendering* and *script execution*, not parsing. The DOM keeps building.
- **Q: How would you speed up first paint?** Inline critical CSS, `defer` scripts, compress & cache assets, serve from a CDN, preload key fonts/hero image, reduce render-blocking third-party scripts, SSR for content-heavy pages.
- **Q: What is FOUC?** Flash Of Unstyled Content: content painted before CSS applied, usually because CSS was loaded late or by JS.

### ⚡ Revision
DOM + CSSOM → Render tree → Layout → Paint → Composite. CSS = render-blocking. `<script>` = parser-blocking. `transform/opacity` = composite-only.

---

## 1.2 Script Loading: `async` vs `defer` — 🔴 P1

### Visual timeline

```mermaid
gantt
    title How the HTML parser and script interact
    dateFormat X
    axisFormat %s
    section normal script
    Parse HTML           :a1, 0, 3
    Download script (parser paused) :crit, a2, 3, 5
    Execute script (parser paused)  :crit, a3, 5, 6
    Parse rest of HTML   :a4, 6, 9
    section async
    Parse HTML           :b1, 0, 4
    Download in parallel :b2, 1, 4
    Execute (parser paused) :crit, b3, 4, 5
    Parse rest of HTML   :b4, 5, 9
    section defer
    Parse HTML (never paused) :c1, 0, 9
    Download in parallel :c2, 1, 4
    Execute after parsing, before DOMContentLoaded :c3, 9, 10
```

### Comparison table

| | `<script>` | `<script async>` | `<script defer>` | `<script type="module">` |
|---|---|---|---|---|
| Download | Blocks parser | Parallel | Parallel | Parallel |
| Execute when | Immediately | As soon as downloaded (pauses parser) | After HTML fully parsed | Like `defer` (by default) |
| Order preserved? | Yes | ❌ **No**: whichever downloads first runs first | ✅ Yes, document order | ✅ Yes |
| Before `DOMContentLoaded`? | Yes | Maybe | ✅ Yes | ✅ Yes |
| Use for | Legacy | Independent scripts: analytics, ads | App code that needs the DOM / depends on other scripts | Modern ES module apps |

```html
<head>
  <!-- Independent third-party script: order doesn't matter -->
  <script async src="https://analytics.example.com/a.js"></script>
  <!-- App scripts: need DOM, vendor.js must run before app.js -->
  <script defer src="/vendor.js"></script>
  <script defer src="/app.js"></script>
</head>
```

### ⚠️ Mistakes
- Using `async` for scripts that depend on each other (e.g. jQuery + plugin): random breakage.
- Thinking `async`/`defer` work on **inline** scripts. They only apply to scripts with `src` (except `async` on module scripts).

### 🗣️ What to say
**30 sec:** "Both download the script in parallel without blocking parsing. `async` executes as soon as it's downloaded, so order isn't guaranteed and it can interrupt parsing. Good for independent scripts like analytics. `defer` waits until the HTML is fully parsed and runs scripts in order before `DOMContentLoaded`. Good for app code."

**60 sec:** Add: "A plain script tag blocks the parser twice: once to download and once to execute, because the script might modify the document. Putting scripts at the end of `body` was the old workaround; `defer` in the head is better because the download starts earlier. Module scripts are deferred by default. Bundlers like Vite generate module scripts so this is handled for us in React apps."

**Deep dive:** Explain `DOMContentLoaded` (DOM ready, deferred scripts done; images may still be loading) vs `load` (everything including images, iframes). Mention `<link rel="preload" as="script">` and `rel="modulepreload"` for fetching early, and that `async` scripts might run before or after `DOMContentLoaded`.

### ↪️ Follow-ups
- **Q: `DOMContentLoaded` vs `load`?** `DOMContentLoaded` fires when HTML is parsed and deferred scripts ran. `load` fires when all subresources (images, stylesheets, iframes) have finished.
- **Q: Where does React's bundle go?** Vite injects `<script type="module" src="...">`: deferred by default, so the root `div` exists when React mounts.

---

## 1.3 Semantic HTML — 🔴 P1

### Visual: a semantic page layout

```mermaid
flowchart TB
    subgraph body["&lt;body&gt;"]
        header["&lt;header&gt; logo + &lt;nav&gt; menu"]
        subgraph main["&lt;main&gt; (one per page)"]
            article["&lt;article&gt; product / blog post<br/>(self-contained)"]
            section["&lt;section&gt; reviews<br/>(thematic group with heading)"]
        end
        aside["&lt;aside&gt; related products"]
        footer["&lt;footer&gt; links, copyright"]
    end
    header --> main --> aside --> footer
```

### Concept
**Semantic HTML** = using elements that describe the *meaning* of content, not just its appearance. `<button>` instead of `<div onclick>`, `<nav>` instead of `<div class="nav">`.

**Why it exists / why it matters:**
1. **Accessibility:** screen readers expose landmarks (`main`, `nav`) and roles (button, heading). A `<div>` has no role.
2. **SEO:** crawlers understand structure (headings, articles).
3. **Free behaviour:** `<button>` is focusable, works with Enter/Space, submits forms. A `<div>` needs `tabindex`, `role`, and key handlers to imitate it.
4. **Maintainability:** code reads like a document outline.

### Code: div-soup vs semantic

```html
<!-- ❌ Div soup -->
<div class="header"><div class="nav">...</div></div>
<div class="btn" onclick="buy()">Buy</div>

<!-- ✅ Semantic -->
<header>
  <nav aria-label="Main"><a href="/deals">Deals</a></nav>
</header>
<main>
  <article>
    <h1>iPhone 16</h1>
    <figure>
      <img src="iphone.jpg" alt="iPhone 16 in blue, front and back view">
      <figcaption>Available in 5 colours</figcaption>
    </figure>
    <button type="button" onclick="buy()">Buy now</button>
  </article>
</main>
```

### `article` vs `section` vs `div`

| Element | Use when | Test |
|---|---|---|
| `<article>` | Self-contained content that makes sense on its own | "Could I syndicate this in an RSS feed?" (product card, blog post, comment) |
| `<section>` | Thematic grouping **with a heading** | "Would this appear in the document outline?" (Reviews, Specifications) |
| `<div>` | Pure styling/layout wrapper, no meaning | Last resort |

### ⚠️ Mistakes
- Multiple `<h1>`s used for styling; skipping heading levels (`h1` → `h4`). Headings are an outline, style them with CSS.
- `<a>` without `href` used as a button, or `<button>` used for navigation. **Rule: navigates → `<a href>`; performs an action → `<button>`.**
- Forgetting `type="button"` inside forms: a `<button>` defaults to `type="submit"`.

### 🗣️ What to say
**30 sec:** "Semantic HTML means choosing elements for their meaning: `header`, `nav`, `main`, `article`, `button`, rather than generic divs. It gives accessibility for free because screen readers understand roles and landmarks, it helps SEO, and native elements come with built-in behaviour like keyboard support."

**60 sec:** "…For example, a `<button>` is focusable, activates on Enter and Space, and announces itself as a button. If I build it with a `div`, I need `role="button"`, `tabindex="0"`, and keyboard handlers, and I'll probably miss something. I follow two rules: links navigate and buttons act, and headings form a proper outline. I only reach for ARIA when there's no native element for what I'm building, like a tab panel or combobox."

**Deep dive:** Mention landmarks (`banner`, `navigation`, `main`, `contentinfo`) and that screen reader users jump between them; the accessibility tree is built from the DOM in parallel with the render tree; "first rule of ARIA: don't use ARIA if a native element exists".

### ↪️ Follow-ups
- **Q: `<b>` vs `<strong>`, `<i>` vs `<em>`?** `strong` = importance, `em` = stress emphasis (semantic, screen readers may change tone). `b`/`i` = stylistic offset without extra importance.
- **Q: Why only one `<main>`?** It marks the primary content landmark; screen-reader "skip to main content" relies on it.

---

## 1.4 DOM and the DOM Tree — 🔴 P1

### Visual

```mermaid
flowchart TB
    doc["document"] --> html["html"]
    html --> head["head"]
    html --> body["body"]
    head --> title["title"] --> t1["#text 'Shop'"]
    body --> h1["h1"] --> t2["#text 'Cart'"]
    body --> ul["ul#cart"]
    ul --> li1["li.item"] --> t3["#text 'Shoes'"]
    ul --> li2["li.item"] --> t4["#text 'Watch'"]
```

### Concept
The **DOM (Document Object Model)** is the browser's in-memory **tree of objects** representing the page, plus an **API** (`document.querySelector`, `appendChild`…) that lets JavaScript read and change it.
- The HTML file is text. The DOM is the live object model built from it. If JS adds an element, the DOM changes but "View Source" does not.
- Node types: `Document`, `Element`, `Text`, `Comment`. Every element is a node; not every node is an element (text nodes!).
- `childNodes` includes text/whitespace nodes; `children` includes only elements.

### Why DOM operations are "slow"
The DOM itself is not slow. What's expensive is what DOM writes **trigger**: style recalculation, layout, paint. That's the motivation for batching (DocumentFragment, `requestAnimationFrame`) and for React's approach of computing the minimal set of DOM changes. (Details in `01d` DOM manipulation and `02b` Virtual DOM.)

### 🗣️ What to say
**30 sec:** "The DOM is a tree of objects the browser builds from HTML, with an API JavaScript uses to read and update the page. It's live: changes to it are reflected on screen. The DOM itself isn't slow; the expensive part is the layout and paint work that mutations can trigger, which is why we batch updates."

**60 sec:** Add node types, `children` vs `childNodes`, View Source vs DevTools Elements panel (the latter shows the live DOM), and that the DOM is language-independent (a Web IDL interface), JS is just the main consumer.

**Deep dive:** Shadow DOM (encapsulated subtree for web components: styles don't leak in/out), `NodeList` (static from `querySelectorAll`) vs live `HTMLCollection` (`getElementsByClassName`), accessibility tree derived from DOM.

### ↪️ Follow-ups
- **Q: DOM vs BOM?** BOM (Browser Object Model) = `window`, `location`, `history`, `navigator`, `screen`, the browser around the document.
- **Q: Static vs live collections?** `querySelectorAll` returns a static snapshot; `getElementsByClassName` returns a live collection that updates when the DOM changes (looping and mutating it can cause bugs).

---

## 1.5 Block vs Inline Elements — 🔴 P1

```mermaid
flowchart LR
    subgraph Block["display: block"]
        b1["div — full width"]
        b2["p — starts on new line"]
        b3["h1 — width/height/margin all work"]
    end
    subgraph Inline["display: inline"]
        i1["span"] --- i2["a"] --- i3["strong — flow in a line"]
    end
    subgraph IB["display: inline-block"]
        ib1["button"] --- ib2["img*"] --- ib3["sits inline BUT width/height work"]
    end
```

| Property | `block` | `inline` | `inline-block` |
|---|---|---|---|
| Starts on new line | ✅ | ❌ | ❌ |
| Default width | 100% of parent | Fits content | Fits content |
| `width`/`height` respected | ✅ | ❌ ignored | ✅ |
| Vertical `margin`/`padding` | ✅ affects layout | Padding paints but **doesn't push lines**; vertical margin ignored | ✅ |
| Examples | `div p h1-h6 ul li section form` | `span a strong em code label` | `button input select` (behave like it) |

> `img` is technically a *replaced inline element*: it is inline but has intrinsic dimensions, so width/height work. Its baseline alignment causes the famous **4px gap under images**; fix with `display:block` or `vertical-align: middle`.

🗣️ **Say:** "Block elements start on a new line and take the full width, and they respect width, height, and margins. Inline elements flow within text and ignore width, height, and vertical margins. `inline-block` is the hybrid: it flows inline but respects box dimensions, which is why buttons can sit in a line yet have padding and height. Today I mostly control layout with flex or grid on the parent, which changes how children are laid out regardless of their default display."

---

## 1.6 HTML5 Elements — 🟡 P2

| Category | Elements | Interview note |
|---|---|---|
| Structure | `header nav main article section aside footer` | Landmarks for a11y |
| Media | `video audio source track picture` | `<picture>` + `srcset` = responsive images |
| Graphics | `canvas svg` | Canvas = pixels (immediate mode, games, charts); SVG = DOM shapes (scalable, accessible, stylable) |
| Interactive | `details/summary dialog` | Native accordion and modal (`dialog.showModal()` traps focus) |
| Forms | input types `email number date range color tel url search`, `datalist output progress meter` | Free validation + mobile keyboards |
| Misc | `template`, `figure/figcaption`, `time`, `mark` | `template` content is parsed but not rendered |
| APIs that came with "HTML5" | `localStorage/sessionStorage`, Geolocation, Web Workers, WebSockets, History API, drag & drop | Storage: ~5MB, synchronous, string-only, **never store tokens** if XSS is a concern |

```html
<!-- Responsive image: browser picks the best file for screen width & DPR -->
<img src="shoe-800.jpg"
     srcset="shoe-400.jpg 400w, shoe-800.jpg 800w, shoe-1600.jpg 1600w"
     sizes="(max-width: 600px) 100vw, 50vw"
     alt="Red running shoe" loading="lazy" width="800" height="600">
```
> `width`/`height` attributes let the browser reserve space → prevents layout shift (CLS). `loading="lazy"` defers off-screen images.

| Storage | Lifetime | Size | Sent to server? | Accessible from JS? |
|---|---|---|---|---|
| `localStorage` | Until cleared | ~5–10MB | No | Yes |
| `sessionStorage` | Tab session | ~5MB | No | Yes |
| Cookie | Expiry / session | ~4KB | **Yes, every request to that domain** | Yes, unless `HttpOnly` |
| IndexedDB | Until cleared | Large | No | Yes (async API) |

🗣️ **Say:** "HTML5 added semantic structure elements, native media, canvas, new input types with built-in validation, and browser APIs like Web Storage, Workers, and the History API, which is what client-side routers use."

---

## 1.7 Forms and Input Validation — 🟡 P2

### Visual: two layers of validation

```mermaid
flowchart LR
    U["User types"] --> C["Client validation<br/>HTML attrs / JS<br/>(UX: instant feedback)"]
    C -->|passes| S["Submit → Server"]
    S --> V["Server validation<br/>(SECURITY: the only one you can trust)"]
    V -->|ok| DB[("DB")]
    V -->|fail| E["400 / 422 + error messages"]
    A["Attacker with curl/Postman"] -->|skips the browser entirely| S
```

### Code

```html
<form id="signup" action="/api/register" method="post" novalidate>
  <label for="email">Email</label>
  <input id="email" name="email" type="email" required autocomplete="email">

  <label for="pwd">Password</label>
  <input id="pwd" name="password" type="password" required minlength="8"
         pattern="(?=.*\d)(?=.*[A-Za-z]).{8,}" autocomplete="new-password"
         aria-describedby="pwd-hint">
  <small id="pwd-hint">At least 8 characters with a letter and a number.</small>

  <input name="age" type="number" min="18" max="120">
  <button type="submit">Create account</button>
</form>

<script>
  const form = document.getElementById('signup');
  form.addEventListener('submit', (e) => {
    if (!form.checkValidity()) {            // Constraint Validation API
      e.preventDefault();
      form.reportValidity();                // show native messages
      return;
    }
    e.preventDefault();
    const data = Object.fromEntries(new FormData(form)); // {email, password, age}
    fetch('/api/register', { method: 'POST', headers: { 'Content-Type': 'application/json' },
                             body: JSON.stringify(data) });
  });
</script>
```

Key points:
1. `<label for>` + `id` links label to input: clicking the label focuses the input; screen readers read it. **Placeholder is not a label.**
2. `name` attribute is what gets submitted. No `name` → field not sent.
3. `novalidate` disables native bubbles so you can render custom errors, while still using `checkValidity()`.
4. `autocomplete` values help password managers (and are an accessibility requirement).
5. `GET` form → data in URL query string (search forms). `POST` → body (anything that changes state or is sensitive).

🗣️ **Say (30 s):** "I use native HTML validation attributes like `required`, `type=email`, and `minlength` for instant feedback, and the Constraint Validation API when I need custom messages. But client-side validation is only UX. Anyone can bypass it with curl, so the server always re-validates, usually with a schema library like Zod or Joi, and returns 400 or 422 with field errors."

↪️ **Follow-up: controlled vs uncontrolled forms in React?** See `02a`. Controlled = React state is the source of truth; uncontrolled = DOM holds the value, read via ref/FormData. React Hook Form uses uncontrolled inputs for performance.

---

## 1.8 Accessibility (a11y) Fundamentals — 🟡 P2

| Principle (WCAG "POUR") | Practical checklist |
|---|---|
| **Perceivable** | `alt` on images (empty `alt=""` for decorative), captions, colour contrast ≥ **4.5:1** for normal text, don't convey info by colour alone |
| **Operable** | Everything works with **keyboard** (Tab, Enter, Space, Esc), visible focus outline, no keyboard traps, skip link |
| **Understandable** | Labels on inputs, clear error messages linked with `aria-describedby`, consistent navigation, `lang` attribute |
| **Robust** | Valid semantic HTML so assistive tech can parse it; ARIA only when needed |

```html
<!-- Icon-only button needs an accessible name -->
<button aria-label="Close dialog"><svg aria-hidden="true">...</svg></button>

<!-- Live region: screen reader announces cart updates -->
<div aria-live="polite">Added "Shoes" to cart</div>

<!-- Skip link -->
<a href="#main" class="skip-link">Skip to main content</a>
```

**ARIA rules:** (1) Don't use ARIA if a native element does the job. (2) Don't change native semantics (`<h2 role="button">` ❌). (3) All interactive ARIA controls must be keyboard-operable. (4) Don't put `aria-hidden="true"` on focusable elements. (5) Interactive elements need an accessible name.

**React-specific:** manage focus on route change and when opening/closing modals; use `htmlFor` instead of `for`; test with keyboard only + Lighthouse/axe.

🗣️ **Say:** "My baseline is semantic HTML, labels for every input, meaningful alt text, sufficient contrast, and full keyboard support with visible focus. ARIA is a supplement for custom widgets, not a replacement for native elements. In SPAs the commonly missed part is focus management: moving focus into a modal, trapping it there, and returning it when the modal closes."

---

## 1.9 SEO Basics — 🟡 P2

| Factor | What to do |
|---|---|
| Crawlable content | Content in the HTML response (SSR/SSG) rather than only after client JS runs. Google renders JS, but later and less reliably; other crawlers and link previews often don't |
| `<title>` + `<meta name="description">` | Unique per page; shown in search results |
| Headings | One `h1`, logical `h2–h6` outline |
| Semantic HTML + `alt` text | Helps understanding of content and images |
| URLs | Readable: `/products/iphone-16` not `/p?id=93` |
| `<link rel="canonical">` | Avoid duplicate-content penalties for the same page under many URLs (filters, tracking params) |
| `robots.txt`, `sitemap.xml` | Tell crawlers what to crawl / what exists |
| Structured data (JSON-LD) | `Product`, `Review`, `Breadcrumb` → rich results (stars, price) |
| Open Graph / Twitter tags | Link previews on social media / WhatsApp |
| Performance (Core Web Vitals) | **LCP** (largest content painted, < 2.5 s), **INP** (interaction responsiveness, < 200 ms, replaced FID in 2024), **CLS** (layout shift, < 0.1) |
| Mobile friendly | Google uses mobile-first indexing |

🗣️ **Say:** "For SEO, the most important technical choice is making sure meaningful content is in the initial HTML, so for product or blog pages I'd use SSR or static generation with something like Next.js rather than a pure client-rendered SPA. Then the basics: unique titles and meta descriptions, semantic headings, canonical URLs, sitemap, structured data for products, and good Core Web Vitals, since page experience is a ranking signal."

↪️ **Follow-up: Is a React SPA bad for SEO?** Not automatically: Google executes JS. But rendering is deferred, other bots may not execute JS, and social previews need meta tags in raw HTML. For public, content-heavy pages SSR/SSG is safer; for an authenticated dashboard SEO doesn't matter, so CSR is fine.

---

## ⚡ HTML Quick Revision
- Pipeline: **DOM + CSSOM → render tree → layout → paint → composite**.
- `defer` = parallel download, run in order after parse. `async` = parallel download, run ASAP, no order.
- Semantic HTML = meaning → a11y + SEO + free behaviour. Links navigate; buttons act.
- Block = new line, full width; inline = flows, no width/height; inline-block = both.
- Client validation = UX; server validation = security.
- a11y: labels, alt, contrast 4.5:1, keyboard, focus, ARIA only when needed.
- SEO: content in HTML (SSR/SSG), title/meta, canonical, sitemap, Core Web Vitals (LCP, INP, CLS).
