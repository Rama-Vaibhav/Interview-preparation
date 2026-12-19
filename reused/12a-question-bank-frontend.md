# Module 12A · Question Bank: HTML/CSS (25) · JavaScript (40) · React (40)

> Ordered by how often they're asked. 🔥 = asked in most interviews. Format: **A** = answer + explanation · 🗣️ = say it like this · ↪️ = likely follow-up → short answer. Deep explanations live in modules `01`–`02`.

---

## HTML / CSS (25)

**1. 🔥 What is semantic HTML and why does it matter?**
- **A:** Using elements by meaning (`header`, `nav`, `main`, `article`, `button`) rather than generic `div`s. Gives accessibility (screen-reader roles/landmarks), SEO, and built-in behaviour (keyboard support for `button`).
- 🗣️ "Semantic HTML describes what content *is*, so browsers, screen readers, and crawlers understand it, and native elements give me focus and keyboard behaviour for free."
- ↪️ *`<div onclick>` vs `<button>`?* → The div isn't focusable, has no role, and doesn't respond to Enter/Space; you'd need `tabindex`, `role`, and key handlers.

**2. 🔥 Explain the CSS box model.**
- **A:** Content → padding → border → margin. With `content-box` (default), `width` = content only; `border-box` includes padding and border.
- 🗣️ "Every element is a box of content, padding, border, and margin. I set `box-sizing: border-box` globally so declared widths include padding and border, which makes layouts predictable."
- ↪️ *Margin vs padding?* → Padding is inside the border and shows the background; margin is outside, transparent, can be negative and can collapse.

**3. 🔥 Flexbox vs Grid?**
- **A:** Flexbox is 1-D (row or column), content-driven; Grid is 2-D (rows and columns), layout-driven.
- 🗣️ "Flex for aligning items along one axis, like navbars and button groups; grid for two-dimensional layouts like page skeletons and card galleries. I often nest flex inside grid."
- ↪️ *Responsive grid without media queries?* → `grid-template-columns: repeat(auto-fill, minmax(220px, 1fr))`.

**4. 🔥 How do you center a div horizontally and vertically?**
- **A:** `display:flex; justify-content:center; align-items:center` or `display:grid; place-items:center`; absolute + `top:50%; left:50%; transform:translate(-50%,-50%)`; horizontal only: `margin: 0 auto` with a width.
- 🗣️ "My default is grid with `place-items: center`, or flex with justify-content and align-items center on the parent."
- ↪️ *Why does `margin: auto` not center vertically in normal flow?* → Auto vertical margins resolve to 0 in block layout; they do work inside flex containers.

**5. 🔥 Explain `position`: static, relative, absolute, fixed, sticky.**
- **A:** static = normal flow; relative = offset from its own spot, stays in flow, anchors absolute children; absolute = out of flow, relative to nearest positioned ancestor; fixed = relative to viewport; sticky = relative until a scroll threshold, then sticks.
- 🗣️ "Relative on the parent plus absolute on the child is my pattern for badges and dropdowns; sticky for headers that stick on scroll."
- ↪️ *Sticky not working?* → Needs `top`, and an ancestor with `overflow: hidden/auto` or a short parent breaks it.

**6. 🔥 `async` vs `defer` on script tags?**
- **A:** Both download in parallel. `async` executes as soon as downloaded (order not guaranteed, may interrupt parsing); `defer` executes after parsing, in order, before `DOMContentLoaded`.
- 🗣️ "`async` for independent scripts like analytics; `defer` for app scripts that need the DOM or each other."
- ↪️ *What about `type="module"`?* → Deferred by default.

**7. 🔥 How does CSS specificity work?**
- **A:** Inline > IDs > classes/attributes/pseudo-classes > elements/pseudo-elements; ties → last rule wins; `!important` overrides normal rules.
- 🗣️ "Specificity is compared as a tuple: IDs, then classes, then elements. I keep it flat with single classes to avoid specificity wars."
- ↪️ *Specificity of `#nav .item a:hover`?* → (1, 2, 1).

**8. 🔥 `display:none` vs `visibility:hidden` vs `opacity:0`?**
- **A:** `none` removes from layout and accessibility tree; `visibility:hidden` keeps space, not clickable, hidden from screen readers; `opacity:0` keeps space and **is still clickable** and readable.
- 🗣️ "Only display none removes the element from layout. Opacity zero is the trap: it's invisible but still interactive."
- ↪️ *Visually hide but keep for screen readers?* → `.sr-only` clip pattern.

**9. Block vs inline vs inline-block?**
- **A:** Block: new line, full width, respects width/height. Inline: flows in text, ignores width/height and vertical margins. Inline-block: flows inline but respects dimensions.
- 🗣️ "Inline-block is the hybrid. Buttons sit in a line but have padding and height."
- ↪️ *Why a gap under images?* → `img` is inline and aligned to the text baseline; use `display:block`.

**10. 🔥 What is the critical rendering path?**
- **A:** HTML → DOM, CSS → CSSOM, combined into the render tree → layout → paint → composite. CSS is render-blocking; classic scripts are parser-blocking.
- 🗣️ "To speed it up I minimize render-blocking CSS, defer scripts, and prioritize above-the-fold resources."
- ↪️ *Does CSS block parsing?* → No, it blocks rendering and script execution.

**11. Reflow vs repaint?**
- **A:** Reflow (layout) recalculates geometry (width, position, DOM insertions); repaint redraws pixels (colour, background). Reflow is more expensive; `transform`/`opacity` changes can skip both.
- 🗣️ "I avoid layout thrashing by batching DOM reads before writes and animate with transforms."
- ↪️ *What forces a synchronous reflow?* → Reading `offsetHeight`, `getBoundingClientRect()` after a style write.

**12. `px` vs `em` vs `rem`?**
- **A:** px absolute; em relative to the parent's font size (for `font-size`) and compounds when nested; rem relative to the root font size.
- 🗣️ "rem for fonts and spacing because it respects the user's browser font setting and doesn't compound."
- ↪️ *What is `100vh` problem on mobile?* → Includes area behind browser toolbars; use `dvh`.

**13. Why isn't my `z-index` working?**
- **A:** z-index only applies to positioned (or flex/grid) elements and only compares within the same stacking context. `transform`, `opacity < 1`, `filter`, positioned + z-index create new contexts.
- 🗣️ "If a parent forms a stacking context, the child can't escape it; I raise the parent or render the overlay in a portal."
- ↪️ *How do modal libraries avoid this?* → Portal to `document.body`.

**14. 🔥 How do you make a site responsive?**
- **A:** Viewport meta tag, mobile-first CSS with `min-width` media queries, fluid units/layouts (%, fr, flex), responsive images, `clamp()` for type, container queries.
- 🗣️ "I build mobile-first, use fluid grid and flex layouts so I need few breakpoints, and test on real devices."
- ↪️ *Mobile-first vs desktop-first?* → Mobile-first uses `min-width` and adds complexity as space grows: simpler base CSS, better for mobile performance.

**15. Pseudo-class vs pseudo-element?**
- **A:** Pseudo-class (`:hover`, `:focus-visible`, `:nth-child`) = a **state/position** of an element; pseudo-element (`::before`, `::after`, `::placeholder`) = a **part** of an element / generated content.
- 🗣️ "Single colon for states, double colon for virtual sub-elements."
- ↪️ *What does `::before` need to show?* → A `content` property (even `""`).

**16. What is margin collapsing?**
- **A:** Adjacent vertical margins of block elements merge into the larger one (also parent/first-child). Not in flex/grid, or with padding/border/`flow-root`.
- 🗣️ "Two 20px and 30px vertical margins give a 30px gap, not 50."
- ↪️ *Fix a child margin leaking out of its parent?* → Parent padding/border or `display: flow-root`.

**17. 🔥 localStorage vs sessionStorage vs cookies?**
- **A:** localStorage persists until cleared; sessionStorage per tab session; both ~5MB, JS-only, not sent to server. Cookies ~4KB, sent with every request, can be HttpOnly/Secure/SameSite.
- 🗣️ "For auth tokens I use HttpOnly cookies, never localStorage, because any XSS can read localStorage."
- ↪️ *Is localStorage synchronous?* → Yes: it blocks the main thread; use IndexedDB for large data.

**18. What are the basics of web accessibility?**
- **A:** Semantic HTML, labels for inputs, alt text, keyboard operability with visible focus, colour contrast ≥ 4.5:1, ARIA only when no native element fits, focus management in SPAs.
- 🗣️ "Start with semantic HTML and keyboard support; ARIA supplements, it doesn't replace."
- ↪️ *What does `aria-live` do?* → Announces dynamic content changes (e.g. "item added to cart").

**19. What are `data-*` attributes?**
- **A:** Custom attributes for storing extra info on elements, read via `element.dataset`.
- 🗣️ "Useful for event delegation, e.g. `data-id` on list items so one parent listener knows which item was clicked."
- ↪️ *Store sensitive data there?* → No: it's visible in the DOM.

**20. How do you avoid CSS conflicts in large apps?**
- **A:** Scoping: CSS Modules (hashed class names), utility-first (Tailwind), CSS-in-JS, BEM naming, cascade layers.
- 🗣️ "I prefer CSS Modules or Tailwind: styles are scoped per component, so there are no global collisions."
- ↪️ *Downside of runtime CSS-in-JS?* → Runtime cost and SSR complexity; zero-runtime options exist.

**21. Transitions vs animations; how to keep them smooth?**
- **A:** Transitions interpolate between two states on change; keyframe animations run independently and can loop. Animate only `transform`/`opacity` (compositor-only).
- 🗣️ "I animate transforms instead of top/left to avoid layout every frame, and respect prefers-reduced-motion."
- ↪️ *What does `will-change` do?* → Hints to promote to its own layer; use sparingly (memory).

**22. What does the viewport meta tag do?**
- **A:** `width=device-width, initial-scale=1` makes mobile browsers use the device width instead of a ~980px virtual viewport.
- 🗣️ "Without it, media queries don't behave on phones because the page renders zoomed out."
- ↪️ *Should you disable zoom?* → No: `user-scalable=no` hurts accessibility.

**23. How do you optimize images?**
- **A:** Modern formats (WebP/AVIF), `srcset`/`sizes` for resolution, `loading="lazy"`, explicit width/height (prevents CLS), CDN with resizing.
- 🗣️ "Images are usually the biggest bytes on a page, so right size, right format, lazy below the fold, and reserved dimensions."
- ↪️ *What's CLS?* → Cumulative Layout Shift: unexpected movement of content as it loads.

**24. What does `<!DOCTYPE html>` do?**
- **A:** Puts the browser in **standards mode** (not quirks mode) for consistent rendering.
- 🗣️ "It's not an HTML tag; it tells the browser to use modern standards rendering."
- ↪️ *What's quirks mode?* → Legacy rendering emulating old browser bugs (e.g. different box model).

**25. How do you handle SEO for a React SPA?**
- **A:** Render content on the server (SSR/SSG via Next.js), unique titles/meta per route, semantic headings, canonical URLs, sitemap, structured data, good Core Web Vitals.
- 🗣️ "For public pages I'd use SSR or static generation so crawlers and link previews get real HTML; dashboards behind login don't need it."
- ↪️ *Does Google run JS?* → Yes, but in a deferred render queue; others may not.

---

## JavaScript (40)

**1. 🔥 var vs let vs const?**
- **A:** var: function-scoped, hoisted as undefined, re-declarable. let/const: block-scoped, hoisted in TDZ. const can't be reassigned (objects still mutable).
- 🗣️ "I use const by default, let when reassigning, never var."
- ↪️ *Can you push to a const array?* → Yes: const protects the binding, not the value.

**2. 🔥 What is a closure? Give a real use.**
- **A:** A function bundled with its lexical environment; it keeps access to outer variables after the outer function returns.
- 🗣️ "Debounce is a closure: the timer ID persists between calls. Also private state, factories, memoization, and every React hook callback."
- ↪️ *The `var` loop with setTimeout prints?* → 3 3 3 (shared variable); with let → 0 1 2.

**3. 🔥 What is hoisting?**
- **A:** Declarations are set up in memory before execution: var → undefined, function declarations → full function, let/const/class → TDZ.
- 🗣️ "It's the creation phase of the execution context, not code physically moving."
- ↪️ *Calling a function expression before definition?* → TypeError (`var f` is undefined) or ReferenceError (`const f` in TDZ).

**4. 🔥 Explain the event loop.**
- **A:** Single call stack; async work handled by host APIs; callbacks queued. After the stack empties: drain all microtasks (promises), then run one macrotask (timers, I/O), repeat.
- 🗣️ "That's why a resolved promise's `.then` runs before `setTimeout(fn, 0)`."
- ↪️ *Output of sync log, setTimeout, Promise.then, sync log?* → sync, sync, then, timeout.

**5. 🔥 How is `this` determined?**
- **A:** By call site: `new` → new object; call/apply/bind → given object; `obj.method()` → obj; plain call → undefined (strict). Arrows inherit lexically.
- 🗣️ "For regular functions, `this` is about how it's called, not where it's defined."
- ↪️ *Why does passing `obj.method` as a callback break?* → It's called as a plain function: `this` is lost; bind it or wrap in an arrow.

**6. 🔥 `==` vs `===`?**
- **A:** `===` no type conversion; `==` coerces first (`0 == ''` true, `null == undefined` true).
- 🗣️ "Always `===`, except `x == null` to check null or undefined together."
- ↪️ *`NaN === NaN`?* → false; use `Number.isNaN`.

**7. 🔥 What is a Promise?**
- **A:** Object for an eventual value with states pending → fulfilled/rejected (settles once). Consumed via `then/catch/finally`; callbacks run as microtasks.
- 🗣️ "Promises fixed callback hell and inversion of control with chaining and centralized error handling."
- ↪️ *Does the executor run synchronously?* → Yes.

**8. 🔥 How does async/await work?**
- **A:** Sugar over promises. Async functions return promises; `await` suspends the function (not the thread) until the promise settles, resuming as a microtask.
- 🗣️ "It makes async code read top-to-bottom with try/catch; I still use Promise.all for parallel work."
- ↪️ *await in forEach?* → Doesn't wait; use for…of or Promise.all(map).

**9. 🔥 Arrow functions vs regular functions?**
- **A:** Arrows: lexical `this`, no `arguments`, can't be constructors, no prototype, implicit return.
- 🗣️ "Great for callbacks; not for object methods that need `this`."
- ↪️ *Can bind change an arrow's this?* → No.

**10. 🔥 call vs apply vs bind?**
- **A:** All set `this`. call(args...) and apply([args]) invoke immediately; bind returns a new bound function.
- 🗣️ "Apply = array; bind = later."
- ↪️ *Write a bind polyfill.* → Return `(...later) => fn.apply(ctx, [...preset, ...later])`.

**11. 🔥 Explain prototypal inheritance.**
- **A:** Objects link to a prototype; property lookup walks the chain to `null`. Classes are sugar: methods live on `Class.prototype`.
- 🗣️ "`[].map` works because arrays delegate to `Array.prototype`."
- ↪️ *`__proto__` vs `prototype`?* → `prototype` is a property of functions used by `new`; `__proto__` is every object's link.

**12. map vs filter vs reduce vs forEach?**
- **A:** map → same-length transformed array; filter → subset; reduce → single value; forEach → side effects, returns undefined.
- 🗣️ "map/filter/reduce are pure and chainable, which suits React rendering."
- ↪️ *`['1','2','3'].map(parseInt)`?* → `[1, NaN, NaN]` (index passed as radix).

**13. Shallow vs deep copy?**
- **A:** Shallow copies top level (spread, Object.assign); nested objects shared. Deep copies everything (`structuredClone`).
- 🗣️ "In React I copy only the path I change, which keeps other branches referentially equal."
- ↪️ *JSON deep clone drawbacks?* → Loses functions/undefined, Dates become strings, fails on cycles.

**14. Debounce vs throttle?**
- **A:** Debounce: run once after activity stops (search input). Throttle: at most once per interval (scroll).
- 🗣️ "Debounce waits for a pause; throttle sets a maximum rate."
- ↪️ *Implement debounce.* → clearTimeout + setTimeout in a closure (`10` §16.8).

**15. 🔥 Event bubbling, capturing, and delegation?**
- **A:** Events go capture (down) → target → bubble (up). Delegation attaches one listener on a parent and uses `event.target` to handle children, including future ones.
- 🗣️ "One listener on the list instead of a thousand on items, and new items just work."
- ↪️ *target vs currentTarget?* → Clicked element vs element whose listener is running.

**16. Microtasks vs macrotasks?**
- **A:** Micro: promise callbacks, await continuations, queueMicrotask. Macro: setTimeout, setInterval, I/O, UI events. All microtasks drain after each macrotask.
- 🗣️ "Microtasks always cut in line before the next timer or event."
- ↪️ *Risk?* → Recursive microtasks starve rendering.

**17. Primitive vs reference types?**
- **A:** 7 primitives (string, number, boolean, null, undefined, symbol, bigint) copied by value and immutable; objects held by reference.
- 🗣️ "`{} === {}` is false because references differ. That's why React needs new objects to detect changes."
- ↪️ *Is JS pass-by-reference?* → Pass-by-value; for objects the value is a reference (call by sharing).

**18. null vs undefined?**
- **A:** undefined = not assigned/missing (default); null = intentional "no value". `typeof null === 'object'` (historic bug). `null == undefined` true.
- 🗣️ "undefined means the engine says nothing's there; null means I say nothing's there."
- ↪️ *What does JSON do with undefined?* → Drops the key; null is kept.

**19. Spread vs rest?**
- **A:** Same `...` syntax: spread expands (copy/merge/pass args); rest collects (function params, destructuring leftovers).
- 🗣️ "`const { password, ...safeUser } = user` uses rest to strip a field."
- ↪️ *Is spread a deep copy?* → No, shallow.

**20. What is destructuring?**
- **A:** Unpacking arrays (by position) and objects (by key) into variables with defaults/renaming.
- 🗣️ "Used for props, the useState tuple, and req.params in Express."
- ↪️ *Destructure from undefined?* → TypeError; default the source `= {}`.

**21. 🔥 Promise.all vs allSettled vs race vs any?**
- **A:** all: all fulfil, fail-fast. allSettled: all results with status. race: first settled. any: first fulfilled (AggregateError if all fail).
- 🗣️ "all for dependent-on-everything, allSettled for batch jobs, race for timeouts, any for fastest mirror."
- ↪️ *Does Promise.all cancel others on failure?* → No; use AbortController.

**22. What is the Temporal Dead Zone?**
- **A:** Period from scope start until a let/const/class declaration runs; access throws ReferenceError.
- 🗣️ "let is hoisted but uninitialized; that window is the TDZ."
- ↪️ *typeof in TDZ?* → Throws (unlike undeclared variables, which give "undefined").

**23. What is lexical scope?**
- **A:** Variable resolution based on where code is written; inner functions see outer variables via the scope chain.
- 🗣️ "Where it's defined matters, not where it's called, which is exactly what makes closures work."
- ↪️ *Exception?* → `this` in regular functions is dynamic.

**24. What is currying?**
- **A:** Transforming `f(a, b, c)` into `f(a)(b)(c)`; each call returns a function waiting for the next argument.
- 🗣️ "Express middleware factories like `requireRole('admin')` are a practical form of it."
- ↪️ *Implement generic curry.* → Return a function that collects args until `args.length >= fn.length`, then calls fn.

**25. Pure functions and immutability?**
- **A:** Pure: same input → same output, no side effects. Immutability: create new values instead of mutating.
- 🗣️ "React components and reducers should be pure, which makes them predictable and testable."
- ↪️ *Is `Math.random()` inside a component pure?* → No; causes hydration mismatches.

**26. What is a higher-order function?**
- **A:** A function that takes and/or returns functions: map, filter, debounce, middleware factories, HOCs.
- 🗣️ "They let me abstract behaviour, like wrapping any function with debounce or retry logic."
- ↪️ *Example you wrote?* → `withRetry(fn, attempts)` returning an async wrapper.

**27. What is an IIFE?**
- **A:** Immediately Invoked Function Expression `(function () { … })()`: creates a private scope instantly.
- 🗣️ "Pre-ES6 way to avoid globals and fix var-in-loop closures; modules replaced most uses."
- ↪️ *Modern use?* → Async IIFE inside useEffect.

**28. Truthy and falsy values?**
- **A:** Falsy: false, 0, -0, 0n, '', null, undefined, NaN. Everything else truthy, including `'0'`, `[]`, `{}`.
- 🗣️ "That's why `{count && <Badge/>}` renders 0 in React."
- ↪️ *`||` vs `??`?* → `??` only falls back on null/undefined, not 0 or ''.

**29. typeof vs instanceof?**
- **A:** typeof returns a type string (primitives, 'function', 'object'); instanceof checks the prototype chain.
- 🗣️ "Use Array.isArray for arrays since typeof says object."
- ↪️ *instanceof across iframes?* → Fails (different realms); Array.isArray works.

**30. ES Modules vs CommonJS?**
- **A:** ESM: import/export, static, live bindings, tree-shakable, top-level await. CJS: require, sync, dynamic, value copy.
- 🗣️ "ESM is the standard; Node supports both, and I use ESM for new code."
- ↪️ *__dirname in ESM?* → `import.meta.dirname`.

**31. What causes memory leaks in JS?**
- **A:** Uncleared timers/listeners, detached DOM nodes, unbounded caches/globals, closures holding big data.
- 🗣️ "In React, effects without cleanup are the usual culprit; I debug with heap snapshot comparisons."
- ↪️ *WeakMap's role?* → Keys held weakly so entries are GC'd with the key.

**32. What does `setTimeout(fn, 0)` actually do?**
- **A:** Queues fn as a macrotask after ≥0 ms (clamped to 4 ms when nested); runs after current sync code and all microtasks.
- 🗣️ "It defers to the next event-loop turn, not immediately."
- ↪️ *Exact timing guarantee?* → None; it's a minimum.

**33. Optional chaining and nullish coalescing?**
- **A:** `a?.b?.c` returns undefined instead of throwing on null/undefined; `x ?? y` uses y only if x is null/undefined.
- 🗣️ "`settings.volume ?? 50` keeps a valid 0; `||` wouldn't."
- ↪️ *Optional call?* → `fn?.()`.

**34. What are generators?**
- **A:** Functions (`function*`) that can pause with `yield` and resume, producing iterators lazily.
- 🗣️ "Useful for lazy sequences and custom iterables; async/await is conceptually built on the same idea."
- ↪️ *Real usage?* → Redux-Saga, paginated iteration with `for await`.

**35. Map vs Object; Set; WeakMap?**
- **A:** Map: any key type, ordered, `.size`, good for frequent add/delete. Object: string/symbol keys, prototype keys. Set: unique values. WeakMap: object keys held weakly.
- 🗣️ "Map for dictionaries/caches, Set for dedupe, WeakMap for metadata on objects without leaks."
- ↪️ *Is Map JSON-serializable?* → Not directly; `Object.fromEntries(map)`.

**36. How do you handle errors in async code?**
- **A:** try/catch around await; `.catch` on chains; `allSettled` for partial failure; global `unhandledrejection` handlers for logging.
- 🗣️ "Errors thrown inside a setTimeout callback escape an outer try/catch, so each async boundary needs its own handling."
- ↪️ *Unhandled rejection in Node?* → Crashes the process by default (since Node 15).

**37. preventDefault vs stopPropagation?**
- **A:** preventDefault cancels the browser's default action (submit, navigate); stopPropagation stops the event travelling further.
- 🗣️ "They're independent: a form handler usually needs preventDefault, not stopPropagation."
- ↪️ *stopImmediatePropagation?* → Also stops other listeners on the same element.

**38. What is strict mode?**
- **A:** `'use strict'` (automatic in modules and classes): errors on undeclared variables, `this` undefined in plain calls, forbids some unsafe syntax.
- 🗣️ "Modules are strict by default, which turns silent mistakes into errors."
- ↪️ *`this` in a plain function in strict mode?* → undefined.

**39. `Object.freeze` vs `const`?**
- **A:** const prevents reassigning the variable; freeze prevents modifying the object's properties (shallow).
- 🗣️ "To make config truly immutable I'd deep-freeze or use readonly types."
- ↪️ *Frozen object in strict mode, assigning a prop?* → TypeError.

**40. Why is `0.1 + 0.2 !== 0.3`?**
- **A:** Numbers are IEEE-754 binary floating point; 0.1 and 0.2 can't be represented exactly → 0.30000000000000004.
- 🗣️ "For money I use integer paise/cents or a decimal library, and NUMERIC in the database."
- ↪️ *Compare floats?* → `Math.abs(a - b) < Number.EPSILON`.

---

## React (40)

**1. 🔥 What is React and why use it?**
- **A:** A UI library based on components and declarative rendering (`UI = f(state)`); React reconciles state changes into minimal DOM updates.
- 🗣️ "I update state and React keeps the DOM in sync, which removes a whole class of manual DOM bugs."
- ↪️ *Library or framework?* → Library (view layer); frameworks like Next.js add routing/data/SSR.

**2. 🔥 What is the Virtual DOM?**
- **A:** A JS object tree describing the UI. On update React builds a new tree, diffs against the old, and applies minimal batched DOM changes.
- 🗣️ "Its real value is letting me write 're-render everything' code while React minimizes actual DOM work."
- ↪️ *Is VDOM always faster than DOM?* → No; it adds overhead, but gives good default performance and DX.

**3. 🔥 Props vs state?**
- **A:** Props: read-only inputs from the parent. State: component-owned data changed via setter, triggering re-render.
- 🗣️ "Data flows down as props; changes flow up via callbacks."
- ↪️ *Can a child modify props?* → No; call a parent callback.

**4. 🔥 Explain useEffect and its dependency array.**
- **A:** Runs side effects after commit. No array → every render; `[]` → mount (cleanup on unmount); `[a,b]` → when a/b change. Returned cleanup runs before next run and on unmount.
- 🗣️ "Effects synchronize with external systems: fetching, subscriptions, timers, always with cleanup."
- ↪️ *Why does it run twice in dev?* → Strict Mode mount-unmount-mount check.

**5. 🔥 Why are keys important in lists?**
- **A:** Keys identify items across renders so React matches them by identity. Must be stable and unique among siblings.
- 🗣️ "Index keys break on insert, delete, or reorder: state attaches to the wrong row."
- ↪️ *Use Math.random() as key?* → No: remounts everything every render.

**6. 🔥 Controlled vs uncontrolled components?**
- **A:** Controlled: value in React state + onChange. Uncontrolled: DOM holds value; read via ref/FormData.
- 🗣️ "Controlled when the UI reacts to each keystroke; uncontrolled or React Hook Form for large forms."
- ↪️ *File input?* → Always uncontrolled.

**7. 🔥 Is setState synchronous? What is batching?**
- **A:** The setter schedules a re-render; the variable doesn't change in the current render. React 18 batches multiple updates (even in promises/timeouts) into one render.
- 🗣️ "Use the functional updater when the new state depends on the old one."
- ↪️ *`setCount(count+1)` three times?* → +1 only; with `c => c+1` → +3.

**8. 🔥 When does a component re-render?**
- **A:** Its state changes, its parent re-renders, or a consumed context changes.
- 🗣️ "Props changing isn't a separate trigger; props change because the parent re-rendered."
- ↪️ *How to prevent child re-render?* → Colocate state, pass children, React.memo + stable props.

**9. 🔥 useMemo vs useCallback vs React.memo?**
- **A:** useMemo caches a value, useCallback caches a function, React.memo skips re-rendering a component when props are shallow-equal.
- 🗣️ "useCallback is mostly useful together with React.memo or as an effect dependency."
- ↪️ *Use them everywhere?* → No: overhead; profile first; React Compiler can automate it.

**10. 🔥 Context API vs Redux?**
- **A:** Context passes values down without drilling; all consumers re-render on change. Redux Toolkit is a store with actions/reducers, selector-based subscriptions, middleware, DevTools.
- 🗣️ "Context for low-frequency globals like auth and theme; Redux or Zustand for large, frequently changing shared state; TanStack Query for server data."
- ↪️ *Context performance fix?* → Split contexts, memoize value.

**11. What is reconciliation?**
- **A:** React's diff of old vs new element trees: different types → replace subtree; same type → update; lists matched by key. O(n) heuristics.
- 🗣️ "State is tied to a component's position and type in the tree."
- ↪️ *Component defined inside another?* → New type every render → remount, state lost.

**12. Rules of hooks and why?**
- **A:** Call at top level only, only in components/custom hooks. React tracks hooks by call order.
- 🗣️ "A conditional hook shifts the order, so later hooks read the wrong state slot."
- ↪️ *How is it enforced?* → `eslint-plugin-react-hooks`.

**13. What are custom hooks?**
- **A:** Functions starting with `use` that compose hooks to reuse stateful logic; each caller gets its own state.
- 🗣️ "useDebounce, useFetch, useAuth: they share logic, not state."
- ↪️ *Replaced what pattern?* → HOCs and render props for logic reuse.

**14. What is useRef used for?**
- **A:** Mutable `.current` that persists across renders without causing re-renders; DOM references.
- 🗣️ "Focus management and storing timer IDs."
- ↪️ *Ref vs state?* → State re-renders on change; ref doesn't.

**15. Lifting state up and prop drilling?**
- **A:** Move shared state to the closest common parent. Drilling = passing props through many layers that don't use them.
- 🗣️ "Fix drilling with composition first, then context."
- ↪️ *Composition example?* → Pass `<Avatar user={user}/>` as a child instead of passing `user` down.

**16. What is the useEffect cleanup function?**
- **A:** Function returned from the effect; runs before the next effect run (with old values) and on unmount.
- 🗣️ "Remove listeners, clear timers, abort fetches, close sockets."
- ↪️ *Order when deps change?* → Render → commit → old cleanup → new effect.

**17. Why does useEffect cause infinite loops?**
- **A:** Setting state that's a dependency, missing deps array with setState, or object/function deps recreated each render.
- 🗣️ "I depend on primitives, memoize objects, or move them inside the effect."
- ↪️ *Is removing the dependency the fix?* → No; that creates stale closures.

**18. What is a stale closure in React?**
- **A:** A callback/effect captured old state from a previous render (e.g. setInterval with `[]` deps reading `count`).
- 🗣️ "Fix with functional updates, correct deps, or a ref holding the latest value."
- ↪️ *React's newer solution?* → `useEffectEvent` (React 19.2+).

**19. How do you implement code splitting?**
- **A:** `React.lazy(() => import('./Page'))` + `<Suspense fallback>`; split by route first.
- 🗣️ "Users download only the code for the page they visit."
- ↪️ *Chunk fails to load after deploy?* → Error boundary + retry/reload.

**20. What are error boundaries?**
- **A:** Class components with `getDerivedStateFromError`/`componentDidCatch` that catch render errors in children and show fallback UI.
- 🗣️ "They don't catch event handler or async errors; I wrap routes and risky widgets."
- ↪️ *Hook equivalent?* → None built in; use `react-error-boundary`.

**21. SSR vs CSR?**
- **A:** CSR renders in the browser after JS loads; SSR renders HTML on the server per request, then hydrates.
- 🗣️ "SSR for SEO and fast first paint on public pages; CSR is fine behind login."
- ↪️ *SSG?* → HTML generated at build time; fastest, for rarely changing content.

**22. What is hydration?**
- **A:** React attaching event handlers and state to server-rendered HTML instead of rebuilding the DOM.
- 🗣️ "Mismatches happen when server and client render differently, like dates or random values."
- ↪️ *Fix mismatch?* → Deterministic render; move browser-only logic to useEffect.

**23. What is React Fiber?**
- **A:** Reconciliation engine (React 16+) that splits rendering into interruptible units with priorities; commit stays synchronous.
- 🗣️ "It enables concurrent features like useTransition."
- ↪️ *What is a fiber?* → An object per component with type, props, state, and child/sibling/return pointers.

**24. What does Strict Mode do?**
- **A:** Dev-only: double-invokes renders, runs effects mount → unmount → mount, warns about deprecated APIs.
- 🗣️ "It surfaces impure renders and missing cleanups; no production effect."
- ↪️ *Should you remove it?* → No; fix the effect.

**25. useReducer vs useState?**
- **A:** useReducer centralizes complex related state transitions in a pure reducer; dispatch is stable.
- 🗣️ "I switch when state has many fields or update types, like a cart or wizard."
- ↪️ *Combine with context?* → Lightweight global store.

**26. What are Fragments?**
- **A:** `<>…</>` groups children without adding a DOM node.
- 🗣️ "Useful in tables and flex layouts where an extra div breaks structure."
- ↪️ *Key on a fragment?* → Use `<Fragment key={id}>`.

**27. What is JSX and how does it work?**
- **A:** Syntax extension compiled to `jsx()` calls that create plain element objects; expressions in `{}` are auto-escaped.
- 🗣️ "JSX is just JavaScript after compilation; that's why `className` and camelCase events."
- ↪️ *Why must components be capitalized?* → Lowercase compiles to a string (HTML tag).

**28. What are synthetic events?**
- **A:** React's cross-browser wrapper around native events, dispatched via delegation at the root container.
- 🗣️ "Consistent API, and React 17+ attaches listeners to the root, not document."
- ↪️ *Access the native event?* → `e.nativeEvent`.

**29. How do you implement protected routes?**
- **A:** A guard component reads auth state; if not logged in, `<Navigate to="/login" state={{from}} />`, else `<Outlet />`. Track loading during session restore.
- 🗣️ "It's UX only; the API enforces authorization."
- ↪️ *Role-based?* → Pass required role; redirect to 403.

**30. 🔥 How do you fetch data correctly in React?**
- **A:** Effect keyed on inputs, loading/error states, AbortController cleanup for race conditions, or TanStack Query/SWR/framework loaders.
- 🗣️ "In production I use TanStack Query for caching, dedupe, retries, and race safety."
- ↪️ *Race condition?* → Older slower response overwrites newer: abort or ignore stale.

**31. How do you optimize React performance?**
- **A:** Measure (Profiler), colocate state, memoize expensive parts, virtualize long lists, code split, debounce, transitions, optimize images/bundles.
- 🗣️ "Measure first, then fix the actual bottleneck."
- ↪️ *Virtualization?* → Render only visible rows (TanStack Virtual / react-window).

**32. Class vs function components?**
- **A:** Function components + hooks are the modern standard; classes use lifecycle methods and `this`. Classes are still needed only for error boundaries.
- 🗣️ "Hooks let me group logic by concern instead of spreading it across lifecycle methods."
- ↪️ *componentDidMount equivalent?* → `useEffect(fn, [])`.

**33. useEffect vs useLayoutEffect?**
- **A:** useEffect runs after paint (non-blocking); useLayoutEffect runs after DOM mutation before paint (blocking).
- 🗣️ "useLayoutEffect only for measuring and adjusting layout to avoid flicker."
- ↪️ *SSR concern?* → useLayoutEffect doesn't run on the server (warning).

**34. What are portals?**
- **A:** `createPortal(child, domNode)` renders children into a different DOM node while staying in the React tree.
- 🗣️ "Modals and tooltips escape overflow and stacking contexts; events still bubble through the React tree."
- ↪️ *Accessibility for modals?* → Focus trap, Esc to close, return focus, `aria-modal`.

**35. How do you handle forms?**
- **A:** Controlled inputs for small forms; React Hook Form + Zod for complex ones; server-side validation always.
- 🗣️ "Shared Zod schemas give the same rules on client and server."
- ↪️ *React 19 forms?* → Actions with `useActionState`, `useFormStatus`.

**36. HOCs vs render props vs hooks?**
- **A:** All share logic; HOCs wrap components, render props pass a function child, hooks share logic directly without nesting.
- 🗣️ "Hooks replaced most HOC and render-prop use because they avoid wrapper hell."
- ↪️ *Still see HOCs?* → `React.memo`, `connect` in old Redux.

**37. Explain Redux / Redux Toolkit data flow.**
- **A:** UI dispatches action → reducer computes new state (pure) → store notifies → selectors re-render subscribed components. RTK: createSlice, configureStore, Immer, createAsyncThunk, RTK Query.
- 🗣️ "Single store, read-only state, changes via pure reducers, which makes it predictable and debuggable."
- ↪️ *Why Immer?* → Write mutating syntax, get immutable updates.

**38. How do you share state between sibling components?**
- **A:** Lift to the common parent; for distant components use context or a store; URL for filters.
- 🗣️ "Closest common ancestor first, global only when needed."
- ↪️ *Event bus?* → Anti-pattern in React; breaks one-way flow.

**39. What's new in React 18/19?**
- **A:** 18: automatic batching, concurrent rendering, useTransition/useDeferredValue, streaming SSR. 19: Actions (`useActionState`, `useOptimistic`, `useFormStatus`), `use()`, ref as prop, Server Components stable, metadata tags; React Compiler for auto-memoization.
- 🗣️ "Concurrency and transitions in 18; forms/actions and server components in 19."
- ↪️ *useTransition use case?* → Keep input responsive while filtering a large list.

**40. Why shouldn't you mutate state directly?**
- **A:** React detects changes by reference (`Object.is`); mutation keeps the same reference → no re-render, and breaks memoization and time-travel debugging.
- 🗣️ "Always create a new object or array: spread, map, filter, or Immer."
- ↪️ *`arr.sort()` on state?* → Mutates; use `toSorted()`.
