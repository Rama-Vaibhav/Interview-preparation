# Module 13 · Mock Interview (70 questions)

> **How to use this tonight:** set a timer, read the question, **answer out loud** (60–90 s), *then* open the answer. Score yourself with the rubric. Questions marked **🎯 Tricky** are the ones that separate people who memorized from people who understand; expect at least two of these tomorrow.

| Section | Qs | Time |
|---|---|---|
| A · JavaScript | 15 | 25 min |
| B · React | 10 | 20 min |
| C · Node / Express | 10 | 15 min |
| D · SQL / Databases | 10 | 15 min |
| E · APIs / Security | 10 | 15 min |
| F · Your project | 5 | 10 min |
| G · Practical debugging | 5 | 10 min |
| H · System design | 5 | 20 min |

### Self-scoring rubric

| Score | Meaning |
|---|---|
| **4** | Correct, structured, gave an example, handled the "why", mentioned a trade-off. |
| **3** | Correct and clear, missing depth or an example. |
| **2** | Partly right, or right but rambling / unsure. Re-read the module section. |
| **1** | Wrong or blank. Re-learn tonight; it's top priority. |

**Red flags interviewers notice:** answering a different question than asked · buzzwords without a mechanism ("it's scalable") · never saying "it depends on…" with the actual factors · bluffing instead of "I'm not sure, but I'd reason it like this…" · writing code without talking.

---

## A · JavaScript (15)

### A1 · 🎯 Closures in a loop (P1)
**Q:** "What does this print, why, and how do you fix it?"
```js
for (var i = 0; i < 3; i++) {
  setTimeout(() => console.log(i), 0);
}
```
<details><summary>Ideal answer</summary>

"It prints **3, 3, 3**. `var` is function-scoped, so there's one `i` shared by all three callbacks. By the time the timers run, after the loop finishes because of the event loop, `i` is 3. Each arrow function is a closure over the *same variable*, not a copy of its value.

Fix: use `let`. It creates a **new binding per iteration**, so each closure captures its own `i` → 0, 1, 2. The pre-ES6 fix was an IIFE, or passing `i` as the third `setTimeout` argument."

**⭐ Strong candidate also mentions:** closures capture *variables (references)*, not values. Real uses of closures: data privacy (module pattern), debounce timers, memoization caches, React hooks (stale closures are the same concept).
</details>

### A2 · 🎯 Type coercion rapid-fire (P1)
**Q:** "Give me the result of each."
```js
typeof null        typeof NaN         [] + []           [] + {}
"5" - 2            "5" + 2            true + 1          null + 1
undefined + 1      0.1 + 0.2 === 0.3  NaN === NaN       "b" + "a" + +"a" + "a"
```
<details><summary>Ideal answer</summary>

| Expression | Result | Why |
|---|---|---|
| `typeof null` | `"object"` | Historic bug kept for compatibility |
| `typeof NaN` | `"number"` | NaN is a numeric value |
| `[] + []` | `""` | Both become `""` via toString |
| `[] + {}` | `"[object Object]"` | `"" + "[object Object]"` |
| `"5" - 2` | `3` | `-` only works on numbers → converts |
| `"5" + 2` | `"52"` | `+` with a string → concatenation |
| `true + 1` | `2` | true → 1 |
| `null + 1` | `1` | null → 0 |
| `undefined + 1` | `NaN` | undefined → NaN |
| `0.1 + 0.2 === 0.3` | `false` | IEEE-754 floating point: 0.30000000000000004 |
| `NaN === NaN` | `false` | NaN is never equal to anything; use `Number.isNaN` |
| `"b"+"a"+ +"a"+"a"` | `"baNaNa"` | unary `+"a"` → NaN |

"In real code I avoid relying on this: `===`, explicit `Number()`/`String()`, and for money I use integer paise/cents."

**⭐ Strong candidate also mentions:** `+` prefers string concatenation if either side is a string after ToPrimitive; other arithmetic operators convert to number. Compare floats with `Math.abs(a - b) < Number.EPSILON`.
</details>

### A3 · 🎯 Event loop ordering (P1)
**Q:** "What's the output order?"
```js
console.log('A');
setTimeout(() => console.log('B'), 0);
Promise.resolve().then(() => console.log('C'));
(async () => {
  console.log('D');
  await null;
  console.log('E');
})();
queueMicrotask(() => console.log('F'));
console.log('G');
```
<details><summary>Ideal answer</summary>

**A D G C E F B**

"Synchronous code first: A, then the async IIFE runs synchronously *until the first await*, so D, then G. The call stack is now empty, so the event loop drains the **microtask queue** in FIFO order: C was queued first, then the continuation after `await` (E), then F. Only then does it take the next **macrotask**, the timer: B."

**⭐ Strong candidate also mentions:** an `async` function is synchronous until its first `await`. The microtask queue is fully drained before any macrotask, and before rendering in the browser, so an infinite microtask loop freezes the page. In Node, `process.nextTick` runs even before promise microtasks in CommonJS.
</details>

### A4 · 🎯 `this` binding (P1)
**Q:** "Output of each call?"
```js
'use strict';
const user = {
  name: 'Asha',
  greet() { return this.name; },
  greetArrow: () => this?.name,
};
const g = user.greet;
console.log(user.greet());
console.log(user.greetArrow());
console.log(g());
```
<details><summary>Ideal answer</summary>

- `user.greet()` → **"Asha"**: called as a method, so `this` is the object left of the dot.
- `user.greetArrow()` → **undefined**: arrows don't have their own `this`; it's taken lexically from the surrounding scope (module/top level), not from the object.
- `g()` → **TypeError: Cannot read properties of undefined**: the method was detached; a plain call in strict mode gives `this = undefined`.

"`this` is decided by **how a function is called**, except for arrow functions, which inherit it from where they're defined. The four rules in priority order: `new` → explicit (`call/apply/bind`) → method call → default (undefined in strict mode)."

**⭐ Strong candidate also mentions:** this is why passing `obj.method` as a callback (`setTimeout(user.greet)`, `onClick={this.handle}`) loses `this`; fix with `bind` or an arrow wrapper. In a classic browser script the top-level `this` is `window`.
</details>

### A5 · 🎯 `==` vs `===` (P1)
**Q:** "Why is `[] == ![]` true? And what about `null == 0` vs `null >= 0`?"
<details><summary>Ideal answer</summary>

"`![]` is `false` because arrays are truthy. So it's `[] == false`. Loose equality converts both to numbers: `[]` → `""` → `0`, `false` → `0`, so `0 == 0` → **true**.

`null == 0` is **false**, because `==` has a special rule that `null` only equals `undefined`. But `null >= 0` is **true**, because relational operators convert `null` to `0`. That inconsistency is exactly why I always use `===`. The one exception some teams allow is `x == null` to check for null *or* undefined."

**⭐ Strong candidate also mentions:** `===` checks type and value without coercion. `Object.is` differs from `===` only for `NaN` (equal) and `+0/-0` (not equal); React uses `Object.is` to compare state.
</details>

### A6 · Shallow vs deep copy (P1)
**Q:** "How do you copy a nested object? What breaks with each approach?"
<details><summary>Ideal answer</summary>

"Spread `{...obj}` and `Object.assign` are **shallow**: nested objects are still shared references, so mutating `copy.address.city` changes the original. For a deep copy I use **`structuredClone(obj)`**. It handles Dates, Maps, Sets and circular references, but throws on functions and DOM nodes, and class instances lose their prototype. `JSON.parse(JSON.stringify(obj))` is the old trick, but it drops `undefined` and functions, turns Dates into strings, Maps/Sets into `{}`, NaN into null, and throws on circular references."

**⭐ Strong candidate also mentions:** in React and Redux you usually don't deep clone; you copy **only the path you change** (`{...state, user: {...state.user, name}}`) so unchanged branches keep their references (good for memoization). Immer does this for you.
</details>

### A7 · Write debounce (P1)
**Q:** "Implement `debounce` and tell me where you'd use it vs throttle."
<details><summary>Ideal answer</summary>

```js
function debounce(fn, delay = 300) {
  let timer;                                   // closure keeps the timer between calls
  return function (...args) {
    clearTimeout(timer);                       // cancel the previous pending call
    timer = setTimeout(() => fn.apply(this, args), delay); // keep `this` + args
  };
}
const onSearch = debounce((q) => fetchResults(q), 300);
```
"Debounce waits until calls **stop** for `delay` ms: search-as-you-type, auto-save, resize end. Throttle runs **at most once per interval** while calls continue: scroll position, mousemove, infinite-scroll checks."

**⭐ Strong candidate also mentions:** a `cancel()`/`flush()` method; leading vs trailing edge; in React the debounced function must be stable (`useMemo`/`useRef`) or a new timer is created on every render, and you clear it on unmount. Debounce reduces requests, but you still need to handle out-of-order responses (AbortController).
</details>

### A8 · 🎯 Promise combinators (P1)
**Q:** "`Promise.all` vs `allSettled` vs `race` vs `any`. If one promise in `Promise.all` rejects, what happens to the others?"
<details><summary>Ideal answer</summary>

| | Resolves when | Rejects when |
|---|---|---|
| `all` | all fulfil → array of values (in input order) | **first** rejection (fail-fast) |
| `allSettled` | all settle → `{status, value/reason}[]` | never |
| `race` | first to **settle** (fulfil or reject) | if the first settled one rejected |
| `any` | first to **fulfil** | all reject → `AggregateError` |

"The tricky part: when `Promise.all` rejects, the **other operations keep running**. Promises aren't cancellable; their results are just ignored. If they're fetches I'd pass an `AbortController` signal and abort on failure."

**⭐ Strong candidate also mentions:** use `allSettled` for dashboards where partial data is fine; `race` with a timeout promise for request timeouts (or `AbortSignal.timeout(ms)`); `Promise.all` runs everything concurrently, so for 1,000 items use a concurrency limit (batches or p-limit).
</details>

### A9 · 🎯 async inside forEach (P1)
**Q:** "A teammate wrote this. 'done' prints before anything is saved and errors crash the process. Why?"
```js
async function saveAll(ids) {
  ids.forEach(async (id) => { await save(id); });
  console.log('done');
}
```
<details><summary>Ideal answer</summary>

"`forEach` ignores the return value of its callback. Each async callback returns a promise that nobody awaits, so `forEach` finishes immediately, 'done' logs, and any rejection becomes an **unhandled rejection** (which crashes modern Node).

Fixes depend on intent:
```js
for (const id of ids) await save(id);              // sequential, in order
await Promise.all(ids.map((id) => save(id)));       // parallel, fail-fast
await Promise.allSettled(ids.map((id) => save(id))); // parallel, collect failures
```
For thousands of items I'd limit concurrency so I don't exhaust the DB pool."

**⭐ Strong candidate also mentions:** the same trap exists with `.map` without `Promise.all`, `.filter` with async predicates (always truthy, because a promise is truthy) and `.reduce`.
</details>

### A10 · Hoisting & TDZ (P1)
**Q:** "What happens here, and can you mutate a `const` array?"
```js
console.log(a);
console.log(b);
var a = 1;
let b = 2;
```
<details><summary>Ideal answer</summary>

"`console.log(a)` prints **undefined**: `var` declarations are hoisted and initialized to `undefined`. `console.log(b)` throws **ReferenceError: Cannot access 'b' before initialization**. `let`/`const` are hoisted too, but stay uninitialized in the **temporal dead zone** until the declaration line runs.

Yes, `const arr = []; arr.push(1)` works. `const` prevents **reassignment of the binding**, not mutation of the value. For immutability use `Object.freeze` (shallow)."

**⭐ Strong candidate also mentions:** function declarations are hoisted fully (callable before definition), function expressions/arrows are not. The TDZ exists to catch use-before-define bugs. Default to `const`, use `let` when reassigning, avoid `var`.
</details>

### A11 · Prototypes & `new` (P2)
**Q:** "What exactly does `new` do? Are JS classes 'real' classes?"
<details><summary>Ideal answer</summary>

"`new Foo(args)` does four things: (1) creates an empty object, (2) sets its `[[Prototype]]` to `Foo.prototype`, (3) calls `Foo` with `this` bound to that object, (4) returns it, unless the constructor explicitly returns another object.

`class` is mostly **syntax sugar over prototypes**: methods live on `Foo.prototype` and are shared, and `extends` links prototype chains. Property lookup walks the chain until `null`. It does add real differences: class bodies are strict mode, classes must be called with `new`, they have true private `#fields`, and `super`."

**⭐ Strong candidate also mentions:** `Object.create(proto)` for direct prototype linking; methods on the prototype save memory vs defining functions in the constructor; `instanceof` checks the prototype chain.
</details>

### A12 · call / apply / bind, plus implement bind (P2)
**Q:** "Difference between call, apply and bind? Write a simple `bind`."
<details><summary>Ideal answer</summary>

"All three set `this`. `call(ctx, a, b)` invokes immediately with arguments listed; `apply(ctx, [a, b])` invokes immediately with an array; `bind(ctx, a)` returns a **new function** with `this` (and optionally leading args) fixed, to call later."
```js
Function.prototype.myBind = function (ctx, ...preset) {
  const fn = this;                                    // the function being bound
  return function (...later) {
    return fn.apply(ctx, [...preset, ...later]);      // partial application
  };
};
```
**⭐ Strong candidate also mentions:** a bound function's `this` can't be re-bound (bind again has no effect on `this`), but `new` overrides it; the full polyfill handles `new`. Arrow functions ignore `call/apply/bind` for `this`.
</details>

### A13 · Event delegation (P1)
**Q:** "A list has 1,000 items, each with a click handler, and items are added dynamically. How would you improve it?"
<details><summary>Ideal answer</summary>

"Use **event delegation**: attach one listener to the parent and use bubbling. In the handler, `event.target.closest('li[data-id]')` finds which item was clicked. One listener instead of 1,000 saves memory, and it works automatically for items added later.

`stopPropagation()` stops bubbling to ancestors, which can break delegation, so I use it rarely. `preventDefault()` cancels the default browser action, like a form submit or link navigation. They're unrelated."

**⭐ Strong candidate also mentions:** events go through capture → target → bubble phases; some events don't bubble (`focus`, `blur`; use `focusin`/`focusout`); React already delegates events at the root container.
</details>

### A14 · Memory leaks in frontend JS (P2)
**Q:** "Your SPA gets slower the longer it's open. What would you suspect and how would you confirm?"
<details><summary>Ideal answer</summary>

"Common causes: **event listeners** or **intervals** never removed (especially on `window`/`document` from components that unmount), **subscriptions/WebSockets** not closed, **detached DOM nodes** still referenced from JS, **unbounded caches**/arrays, and closures holding large objects.

To confirm: Chrome DevTools **Memory** tab. Take a heap snapshot, repeat the action (open/close a modal 10 times), take another, and compare. Growing object counts and 'Detached' DOM trees point to the leak; the retainers panel shows what's holding it. In React the fix is usually an effect **cleanup** function."

**⭐ Strong candidate also mentions:** GC is mark-and-sweep from roots, so anything reachable is kept. `WeakMap`/`WeakRef` for caches keyed by objects. The Performance monitor shows JS heap and listener counts live.
</details>

### A15 · 🎯 `return` vs `return await` (P3, tricky)
**Q:** "What does each log?"
```js
async function f() {
  try { return Promise.reject(new Error('x')); }
  catch { return 'caught'; }
}
async function g() {
  try { return await Promise.reject(new Error('x')); }
  catch { return 'caught'; }
}
f().then(console.log, (e) => console.log('f rejected:', e.message));
g().then(console.log, (e) => console.log('g rejected:', e.message));
```
<details><summary>Ideal answer</summary>

"`f` **rejects** with 'x'. Returning a promise hands it back without awaiting it, so the rejection happens *outside* the try block and `catch` never runs. `g` **resolves to 'caught'**: `await` unwraps the rejection inside the try, so it throws there and is caught. In this snippet, `g` logs `caught` and `f` logs `f rejected: x`.

Rule: inside `try/catch` (or `try/finally` with cleanup), use `return await`. Elsewhere plain `return` is fine."

**⭐ Strong candidate also mentions:** `return await` also keeps the async function in stack traces. Async functions always return a promise; a thrown error becomes a rejection.
</details>

---

## B · React (10)

### B1 · 🎯 Why did my component re-render? (P1)
**Q:** "List every reason a component re-renders. Does a child re-render if its props didn't change?"
<details><summary>Ideal answer</summary>

"A component re-renders when (1) its **state** changes, (2) its **parent re-renders**, or (3) a **context** it consumes changes value. Hooks built on these, like a store subscription, count too.

The tricky part: **props changing is not itself a trigger**. Children re-render because the parent re-rendered, *even if their props are identical*. To skip that, wrap the child in `React.memo`, which shallow-compares props. That only helps if the props are referentially stable, so inline objects and functions need `useMemo`/`useCallback`. Re-rendering isn't automatically bad: render is just calling a function; React only touches the DOM for real differences."

**⭐ Strong candidate also mentions:** setting state to the same value (`Object.is`) bails out; React Compiler (React 19 era) auto-memoizes; use the React DevTools Profiler ("why did this render") before optimizing; moving state down or passing children as props avoids re-renders structurally.
</details>

### B2 · 🎯 useEffect infinite loop (P1)
**Q:** "This page keeps hitting the API forever. Why?"
```jsx
function Products({ category }) {
  const [items, setItems] = useState([]);
  const params = { category, limit: 20 };
  useEffect(() => {
    fetchProducts(params).then(setItems);
  }, [params]);
  return <Grid items={items} />;
}
```
<details><summary>Ideal answer</summary>

"`params` is a **new object on every render**. React compares dependencies with `Object.is`, so it's always 'changed'. Render → effect → fetch → `setItems` with a new array → re-render → new `params` → effect again → loop.

Fix: depend on **primitives**: build the object inside the effect and use `[category]` as dependencies (or `useMemo` the object). I'd also add cleanup for race conditions:"
```jsx
useEffect(() => {
  const controller = new AbortController();
  fetchProducts({ category, limit: 20 }, { signal: controller.signal })
    .then(setItems)
    .catch((e) => { if (e.name !== 'AbortError') setError(e); });
  return () => controller.abort();
}, [category]);
```
**⭐ Strong candidate also mentions:** never silence the `exhaustive-deps` lint rule to "fix" loops; in real apps use TanStack Query, where the query key `['products', category]` handles caching, dedupe and races.
</details>

### B3 · 🎯 Batching & stale state (P1)
**Q:** "After one click, what's `count`, and what does the log print?"
```jsx
const [count, setCount] = useState(0);
function handleClick() {
  setCount(count + 1);
  setCount(count + 1);
  setCount(count + 1);
  console.log(count);
}
```
<details><summary>Ideal answer</summary>

"`count` becomes **1**, and the log prints **0**. State is a snapshot for that render: all three calls compute `0 + 1`, and React batches them into one re-render. `console.log` sees the current render's value, because `setState` doesn't mutate the variable.

To increment by 3, use the **functional updater**: `setCount(c => c + 1)` three times. Each updater receives the latest queued value."

**⭐ Strong candidate also mentions:** React 18+ batches automatically everywhere (timeouts, promises, native events), not just in React event handlers. Use the updater whenever the next state depends on the previous one, especially in async callbacks and intervals, which suffer stale closures.
</details>

### B4 · 🎯 Index as key (P1)
**Q:** "Why is `key={index}` a problem? Show me when it actually breaks."
<details><summary>Ideal answer</summary>

"Keys tell React **which item is which** between renders. With index keys, if I delete the first item in a list of rows containing inputs, every remaining item shifts index. React thinks item 0 still exists, so it **reuses the first row's DOM and state** for what is really the second item. Typed text in uncontrolled inputs, checkbox state, or component state appear on the wrong row. It also causes extra re-renders on inserts at the top.

Use a **stable unique ID** from the data (`item.id`). Index is acceptable only for static lists that never reorder or filter."

**⭐ Strong candidate also mentions:** don't generate keys with `Math.random()`/`crypto.randomUUID()` during render (remounts every time). Changing a component's `key` on purpose is a trick to **reset its state** (`<Form key={userId} />`).
</details>

### B5 · Data fetching done right (P1)
**Q:** "Walk me through fetching data in a React component properly, with every state handled."
<details><summary>Ideal answer</summary>

"I handle **loading, error, empty and success** states, **cancel** stale requests, and remember that `fetch` doesn't reject on 4xx/5xx, so I check `res.ok`.
```jsx
function useUser(id) {
  const [state, setState] = useState({ status: 'loading', data: null, error: null });
  useEffect(() => {
    const controller = new AbortController();
    setState({ status: 'loading', data: null, error: null });
    fetch(`/api/users/${encodeURIComponent(id)}`, { signal: controller.signal })
      .then((res) => { if (!res.ok) throw new Error(`HTTP ${res.status}`); return res.json(); })
      .then((data) => setState({ status: 'success', data, error: null }))
      .catch((error) => { if (error.name !== 'AbortError') setState({ status: 'error', data: null, error }); });
    return () => controller.abort();          // cancel when id changes or on unmount
  }, [id]);
  return state;
}
```
In production I'd use **TanStack Query** (or the framework's loader/Server Components), which adds caching, dedupe, retries, background refetch and invalidation."

**⭐ Strong candidate also mentions:** a single status field avoids impossible states (loading and error both true); Strict Mode double-invokes effects in dev to surface missing cleanups; React 19's `use()` + Suspense for promise-based data in frameworks.
</details>

### B6 · When NOT to use useMemo/useCallback (P1)
**Q:** "Should I wrap every function in useCallback? Why is my `React.memo` component still re-rendering?"
<details><summary>Ideal answer</summary>

"No. `useCallback`/`useMemo` have a cost (memory + dependency comparison), and they only help when (a) the value is passed to a **memoized child** or used as an **effect dependency**, or (b) the computation is genuinely **expensive**.

`React.memo` still re-renders if any prop is a new reference each render, typically `style={{…}}`, `onClick={() => …}`, or `options={[…]}`. Memoize those props, pass primitives, or restructure. Also, memo doesn't stop re-renders from the component's **own state or context**."

**⭐ Strong candidate also mentions:** measure first with the Profiler; React Compiler makes most manual memoization unnecessary in new codebases; list virtualization (TanStack Virtual) beats memoization for huge lists.
</details>

### B7 · Context performance (P2)
**Q:** "We put user, theme, cart and notifications into one Context, and now everything re-renders constantly. Why, and how do you fix it?"
<details><summary>Ideal answer</summary>

"Every consumer re-renders when the context **value changes by reference**, and there's no selector. Here any cart update re-renders components that only read the theme. Also, if the provider builds `value={{ user, cart }}` inline, it's a new object every render of the provider.

Fixes: (1) **split contexts** by concern and update frequency; (2) **memoize** the provider value with `useMemo`; (3) separate state and dispatch contexts; (4) for frequently changing global state, use a store with **selectors** (Redux Toolkit, Zustand), so components subscribe only to the slice they read; (5) server data belongs in TanStack Query, not context."

**⭐ Strong candidate also mentions:** Context is a *dependency injection* mechanism, not a state manager; it's great for rarely changing values (auth user, theme, locale).
</details>

### B8 · Forms: controlled vs uncontrolled (P2)
**Q:** "Controlled or uncontrolled inputs for a large checkout form?"
<details><summary>Ideal answer</summary>

"**Controlled**: value in React state, so I get instant validation, conditional fields and formatting, but every keystroke re-renders. **Uncontrolled**: the DOM holds the value, read via refs or `FormData` on submit, so fewer re-renders but less control.

For a big form I'd use **React Hook Form** (uncontrolled under the hood, minimal re-renders) with a **Zod schema** shared with the backend for validation. Validation on the client is UX; the server validates again because the client can be bypassed."

**⭐ Strong candidate also mentions:** React 19 form Actions (`<form action={fn}>`, `useActionState`, `useFormStatus`) for progressive enhancement in frameworks; accessibility (labels, `aria-invalid`, error messages linked with `aria-describedby`); disable submit while pending to avoid double orders.
</details>

### B9 · 🎯 "Is the virtual DOM faster than the real DOM?" (P2)
<details><summary>Ideal answer</summary>

"Not inherently. A virtual DOM is **extra work** on top of the DOM updates you'd have to do anyway. Hand-written, targeted DOM updates are faster. What the VDOM buys is a **declarative model at good-enough performance**: I describe the UI for the current state, React diffs the new tree against the previous one (**reconciliation**, an O(n) heuristic: different element type → replace subtree; keys match list children), and it applies the **minimal batched DOM changes**.

Fiber makes rendering **interruptible**, so urgent updates (typing) can preempt less urgent ones (`useTransition`)."

**⭐ Strong candidate also mentions:** frameworks like Svelte and Solid skip the VDOM with compile-time or fine-grained reactivity; React's render phase is pure and can be paused, while the commit phase is synchronous.
</details>

### B10 · Protected routes & auth in React (P1)
**Q:** "How do you implement protected routes? Is that secure?"
<details><summary>Ideal answer</summary>

"An `AuthProvider` holds the current user (from `/api/me` on load, using an HttpOnly cookie session). A `RequireAuth` wrapper route checks it: while loading show a spinner, if no user `<Navigate to="/login" replace state={{ from: location }} />`, otherwise render `<Outlet />`. Role checks work the same way for admin routes.

It's **not a security boundary**. Anyone can change client JS. It's UX. Real protection is on the **API**: every endpoint authenticates the token and authorizes the action (role + ownership). The frontend just avoids showing pages that would fail."

**⭐ Strong candidate also mentions:** lazy-load admin routes so the code isn't shipped to everyone (though it isn't secret either); handle 401 globally (refresh once, then redirect); never store tokens in localStorage; React Router v7 loaders/middleware can check auth before rendering.
</details>

---

## C · Node.js / Express (10)

### C1 · 🎯 Single thread, 10,000 connections (P1)
**Q:** "If Node is single-threaded, how does it handle 10,000 concurrent connections, and what would make it fall over?"
<details><summary>Ideal answer</summary>

"My JavaScript runs on one thread, but Node is **non-blocking**. When a request needs the DB or network, Node hands the I/O to the OS (via libuv's epoll/kqueue) and immediately goes back to the **event loop** to serve other requests. When the I/O completes, the callback or promise continuation is queued and runs. A request mostly *waits*, and waiting costs nothing, so one thread can interleave thousands of connections. File system, DNS lookup and some crypto use libuv's **thread pool** (4 threads by default).

It falls over on **CPU-bound or synchronous work** in the request path: a big `JSON.parse`, image resizing, `bcrypt` sync, a bad regex, sorting huge arrays. While that runs, *every* request waits. Fixes: worker threads, move work to a queue and worker service, or stream/chunk the work."

**⭐ Strong candidate also mentions:** scale across cores with multiple processes (cluster/PM2 or one container per vCPU); monitor event loop lag (`perf_hooks.monitorEventLoopDelay`); the real bottleneck is often downstream (DB connections), not Node.
</details>

### C2 · CPU work slows everyone (P1)
**Q:** "We added PDF invoice generation to an endpoint and now the whole API's p99 latency spiked. Explain and fix."
<details><summary>Ideal answer</summary>

"PDF generation is CPU-bound and runs on the main thread, so it **blocks the event loop**. Every other request queues behind it, which is why the latency of *unrelated* endpoints rose.

Options: (1) **offload to a background job**: endpoint enqueues (BullMQ/SQS) and returns `202 Accepted` with a job ID; a worker generates the PDF to S3; client polls or gets notified, with a pre-signed download URL; (2) **worker_threads pool** (e.g. piscina) if it must be synchronous to the request; (3) generate once and cache, since invoices don't change.

I'd pick the queue: it isolates failure, scales workers independently, and allows retries."

**⭐ Strong candidate also mentions:** confirm with a CPU profile (`--cpu-prof`, clinic flame) and event loop delay metrics; set timeouts; separate worker deployments so heavy jobs never share CPU with the API.
</details>

### C3 · 🎯 Middleware order bug (P1)
**Q:** "`req.body` is undefined on `/users`, and errors from `/api` routes return Express's default HTML error page. Why?"
```js
const app = express();
app.post('/users', createUser);
app.use(express.json());
app.use((err, req, res, next) => res.status(500).json({ error: 'Internal' }));
app.use('/api', apiRouter);
```
<details><summary>Ideal answer</summary>

"Middleware runs **in registration order**. `/users` is matched before `express.json()` is registered, so the body was never parsed. The error handler is registered *before* `apiRouter`. An error passes `next(err)` *forward* to the next error-handling middleware, and there's none after the router, so Express falls back to its default handler.

Correct order: security headers/CORS → body parsers → logging → routes → 404 handler → **error handler last**."
```js
app.use(helmet()); app.use(cors(corsOptions)); app.use(express.json({ limit: '100kb' }));
app.use('/users', usersRouter); app.use('/api', apiRouter);
app.use((req, res) => res.status(404).json({ error: 'Not found' }));
app.use(errorHandler);   // (err, req, res, next): 4 args is how Express recognizes it
```
**⭐ Strong candidate also mentions:** the client also needs `Content-Type: application/json` or `express.json()` skips the body; set a body size limit.
</details>

### C4 · Async errors in Express (P1)
**Q:** "In an Express 4 app, a DB error in an async route makes the request hang. Why? Does Express 5 change this?"
<details><summary>Ideal answer</summary>

"Express 4 only catches errors thrown **synchronously**. An `async` handler returns a rejected promise that Express ignores, so `next(err)` is never called, no response is sent, and the request hangs until timeout (plus an unhandled rejection, which crashes modern Node). Fix in Express 4: wrap handlers with `asyncHandler = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next)` or use `express-async-errors`.

**Express 5** (stable since late 2024) forwards rejected promises from handlers and middleware to the error handler automatically, so I just `throw` and let the central handler respond."

**⭐ Strong candidate also mentions:** errors in callbacks or timers inside a handler still aren't caught, so promisify them; the central handler maps known errors (validation → 422, unique violation → 409) and returns generic 500s without stack traces in production.
</details>

### C5 · Structure a production Express API (P1)
**Q:** "How do you structure an Express codebase so it stays maintainable?"
<details><summary>Ideal answer</summary>

"**Layered**, with one responsibility each:
- **routes**: URL + method → middleware chain + controller
- **middleware**: auth, validation (Zod), rate limiting
- **controllers**: HTTP only: read validated input, call a service, send the status code
- **services**: business rules and transactions, no `req`/`res`
- **repositories**: parameterized SQL / ORM calls
- plus `config` (validated env), `errors` (AppError classes), `lib` (logger, db pool)

`app.js` builds the app, `server.js` listens and handles graceful shutdown, so tests can import the app with supertest. Dependencies are injected so services are unit-testable."

**⭐ Strong candidate also mentions:** organize by **feature/module** (`modules/orders/{routes,controller,service,repo}`) as it grows; same error response shape everywhere; OpenAPI docs generated from the Zod schemas.
</details>

### C6 · 🎯 1,000 requests vs a pool of 10 (P2)
**Q:** "Our pg pool has `max: 10`. 1,000 requests arrive at once. What happens? Should we set `max: 1000`?"
<details><summary>Ideal answer</summary>

"The first 10 queries get connections; the other 990 **wait in the pool's queue** (no new DB connections), so latency rises but the DB is protected. If queries take 5 ms, 10 connections give roughly 2,000 queries/second, so the queue drains fast. The problem is when queries are slow or a client is never released: requests pile up and time out.

`max: 1000` is wrong. Postgres uses a **process per connection**, and its `max_connections` is typically ~100. With 8 instances × 1000 you'd crash the DB. More connections than cores × a few causes contention, not speed. Fix the root: speed up queries (indexes), always release clients (`try/finally`), set `connectionTimeoutMillis` and statement timeouts, cache hot reads, add read replicas, and put **PgBouncer/RDS Proxy** in front at scale."

**⭐ Strong candidate also mentions:** Little's Law (concurrency = throughput × latency); pool size × instance count must fit DB limits; monitor pool wait time as a key metric.
</details>

### C7 · Streaming a large export (P2)
**Q:** "Export 2 million users as CSV without running out of memory."
<details><summary>Ideal answer</summary>

"Don't load all rows into an array. **Stream** rows from the DB cursor → transform to CSV lines → the HTTP response, with **backpressure** so memory stays flat."
```js
import { pipeline } from 'node:stream/promises';
import { Transform } from 'node:stream';
import QueryStream from 'pg-query-stream';

app.get('/admin/users/export', authenticate, requireRole('admin'), async (req, res) => {
  const client = await pool.connect();
  try {
    const rows = client.query(new QueryStream('SELECT id, email, created_at FROM users ORDER BY id'));
    const toCsv = new Transform({
      objectMode: true,
      transform(row, _enc, cb) {
        cb(null, `${row.id},${csvEscape(row.email)},${row.created_at.toISOString()}\n`);
      },
    });
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', 'attachment; filename="users.csv"');
    res.write('id,email,created_at\n');
    await pipeline(rows, toCsv, res);  // handles backpressure + errors + cleanup
  } finally {
    client.release();
  }
});
```
**⭐ Strong candidate also mentions:** escape CSV fields (quotes, commas) and guard against CSV/formula injection (`=`, `+`, `-`, `@` prefixes); for very large or slow exports, run a **background job** that writes to S3 and emails a pre-signed link; it's admin-only and audited.
</details>

### C8 · 🎯 nextTick vs promises vs timers (P2)
**Q:** "Output order in a CommonJS Node file?"
```js
setTimeout(() => console.log('timeout'), 0);
setImmediate(() => console.log('immediate'));
process.nextTick(() => console.log('nextTick'));
Promise.resolve().then(() => console.log('promise'));
console.log('sync');
```
<details><summary>Ideal answer</summary>

"**sync → nextTick → promise → then `timeout` and `immediate` in either order.** Synchronous code first; then Node drains the `process.nextTick` queue, then promise microtasks. `setTimeout(0)` vs `setImmediate` from the main module is **non-deterministic**: it depends on whether the 1 ms timer has expired when the loop enters the timers phase. Inside an I/O callback, `setImmediate` always fires first, because the check phase comes right after poll."

**⭐ Strong candidate also mentions:** in an **ES module** (`.mjs`), `promise` logs *before* `nextTick`, because module evaluation itself runs inside a promise job, so the microtask queue drains first. Recursive `nextTick` can starve I/O; prefer `queueMicrotask`/`setImmediate`.
</details>

### C9 · Graceful shutdown & health checks (P2)
**Q:** "During deployments some users get 502 errors. What would you check?"
<details><summary>Ideal answer</summary>

"Old instances are probably killed while handling requests, or new ones get traffic before they're ready. I'd implement:
1. **Graceful shutdown**: on `SIGTERM`, stop accepting new connections (`server.close()`), let in-flight requests finish, close the DB pool and queues, then exit; force-exit after ~10–25 s.
2. **Readiness vs liveness checks**: readiness (`/ready`: DB reachable, warmed up) controls whether the load balancer sends traffic; liveness (`/health`: process alive) controls restarts. During shutdown, readiness fails first so the LB drains the instance.
3. **LB deregistration delay** longer than the longest request, and the Docker `CMD` in exec form so Node actually receives `SIGTERM`.
4. **Keep-alive timeouts**: Node's `keepAliveTimeout` must exceed the ALB idle timeout, otherwise Node closes idle connections the ALB reuses → 502."

**⭐ Strong candidate also mentions:** rolling deploys with min healthy percent; backward-compatible DB migrations so old and new versions run side by side.
</details>

### C10 · Mass assignment & validation (P1)
**Q:** "Review this endpoint."
```js
app.post('/users', async (req, res) => {
  const user = await db.users.create(req.body);
  res.json(user);
});
```
<details><summary>Ideal answer</summary>

"Several problems:
- **Mass assignment**: passing `req.body` straight to the DB lets a client send `role: 'admin'` or `isVerified: true`. Whitelist fields with a **strict Zod schema**.
- **No validation**: types, email format, password length, unknown keys.
- **Password**: must be hashed with bcrypt/argon2, never stored as sent.
- **Response leaks** the whole row, including the password hash; return a DTO (`id, name, email`).
- **Status code** should be `201 Created` with a `Location` header; duplicate email → `409`.
- **No auth/rate limit** if this is registration abuse-prone; errors should go to the central handler."
```js
const CreateUser = z.object({
  name: z.string().trim().min(1).max(100),
  email: z.string().email().max(255),
  password: z.string().min(8).max(72),   // bcrypt only uses the first 72 bytes
}).strict();                             // unknown keys like `role` → 422
router.post('/users', registerLimiter, validate({ body: CreateUser }), async (req, res) => {
  const user = await userService.register(req.validated.body); // hashes, catches 23505 → 409
  res.status(201).location(`/users/${user.id}`).json(user);    // DTO without hash
});
```
**⭐ Strong candidate also mentions:** enforce uniqueness with a DB unique index (on lowercased email), not just a pre-check (race condition); generic messages to avoid user enumeration.
</details>

---

## D · SQL / Databases (10)

### D1 · Top N per group (P1)
**Q:** "Top 3 products by revenue in each category."
<details><summary>Ideal answer</summary>

```sql
WITH product_revenue AS (
  SELECT p.category_id, p.id, p.name,
         SUM(oi.quantity * oi.unit_price) AS revenue
  FROM products p
  JOIN order_items oi ON oi.product_id = p.id
  JOIN orders o       ON o.id = oi.order_id AND o.status = 'PAID'   -- only real sales
  GROUP BY p.category_id, p.id, p.name
),
ranked AS (
  SELECT *, DENSE_RANK() OVER (PARTITION BY category_id ORDER BY revenue DESC) AS rnk
  FROM product_revenue
)
SELECT category_id, name, revenue, rnk
FROM ranked
WHERE rnk <= 3
ORDER BY category_id, rnk;
```
"First aggregate revenue per product, then rank **within each category** with a window function. I need the CTE because window functions are evaluated after WHERE, so I can't filter on `rnk` in the same SELECT."

**⭐ Strong candidate also mentions:** *clarify ties*: `DENSE_RANK` may return more than 3 rows; `ROW_NUMBER` gives exactly 3. Use `LEFT JOIN` + `COALESCE` to include products with zero sales. Use `unit_price` from order_items (price at purchase time), not the current product price.
</details>

### D2 · 🎯 Customers who never ordered, and the NOT IN trap (P1)
**Q:** "Find customers with no orders. A colleague's `NOT IN` version returns zero rows. Why?"
```sql
SELECT name FROM customers
WHERE id NOT IN (SELECT customer_id FROM orders);
```
<details><summary>Ideal answer</summary>

"If **any** `orders.customer_id` is NULL, `NOT IN` returns nothing. `id NOT IN (1, 2, NULL)` means `id <> 1 AND id <> 2 AND id <> NULL`, and `id <> NULL` is UNKNOWN, so the whole condition is never TRUE. Safer versions:"
```sql
-- NOT EXISTS (NULL-safe; usually best plan: anti-join)
SELECT c.name FROM customers c
WHERE NOT EXISTS (SELECT 1 FROM orders o WHERE o.customer_id = c.id);

-- LEFT JOIN ... IS NULL
SELECT c.name FROM customers c
LEFT JOIN orders o ON o.customer_id = c.id
WHERE o.id IS NULL;
```
**⭐ Strong candidate also mentions:** SQL uses three-valued logic (TRUE/FALSE/UNKNOWN); `WHERE x = NULL` never matches, so use `IS NULL`; a `NOT NULL` FK constraint would prevent this, which is a schema smell to raise.
</details>

### D3 · 🎯 Will this index be used? (P1)
**Q:** "Index on `(last_name, first_name)`. Which queries can use it?"
<details><summary>Ideal answer</summary>

| Query | Uses index? | Why |
|---|---|---|
| `WHERE last_name = 'Rao'` | ✅ | Leftmost column |
| `WHERE last_name = 'Rao' AND first_name = 'Asha'` | ✅ | Full prefix |
| `WHERE first_name = 'Asha'` | ❌ (mostly) | Skips the leftmost column. MySQL 8 skip-scan or a full index scan are possible but slow. |
| `WHERE last_name LIKE 'Ra%'` | ✅* | Prefix range. *In Postgres with a non-C collation it needs `text_pattern_ops`. |
| `WHERE last_name LIKE '%ao'` | ❌ | Leading wildcard → trigram index (`pg_trgm`) or full-text search |
| `ORDER BY last_name, first_name LIMIT 10` | ✅ | Already sorted, no sort step |
| `WHERE LOWER(last_name) = 'rao'` | ❌ | Function on column → expression index `ON (LOWER(last_name))` |

"A composite index is sorted like a phone book: by last name, then first name. You can only search efficiently from the left."

**⭐ Strong candidate also mentions:** equality columns first, then range/sort columns; the planner may ignore an index for low selectivity (it's cheaper to scan); confirm with `EXPLAIN ANALYZE`.
</details>

### D4 · Diagnose a slow query (P1)
**Q:** "The orders page takes 4 seconds. Walk me through finding the cause."
<details><summary>Ideal answer</summary>

"First **find which query**: APM traces or `pg_stat_statements` show total and mean time per query; check whether it's one slow query or *many fast ones* (N+1). Then run **`EXPLAIN (ANALYZE, BUFFERS)`** and look for: **Seq Scan** on a large table with a selective filter (missing index), **Sort** or **Hash** spilling to disk, estimated vs actual rows far off (stale statistics → `ANALYZE`), nested loops over many rows, and large OFFSETs.

Typical fixes: composite index matching `WHERE` + `ORDER BY` (e.g. `(user_id, created_at DESC)`), select only needed columns, keyset pagination, fix N+1 with a JOIN or `WHERE id = ANY($1)`, cache hot results, and move reporting queries to a replica. Then **measure again**."

**⭐ Strong candidate also mentions:** check lock waits (`pg_stat_activity`) and pool wait time, since the query might be waiting, not slow; indexes slow down writes, so don't add them blindly.
</details>

### D5 · 🎯 Prevent overselling (P1)
**Q:** "Two users buy the last unit at the same moment. How do you guarantee only one succeeds?"
<details><summary>Ideal answer</summary>

"The bug is **read-then-write**: both read `stock = 1`, both check `> 0` in application code, both decrement. I make the check and the update **one atomic statement**:"
```sql
UPDATE products SET stock = stock - $2
WHERE id = $1 AND stock >= $2
RETURNING stock;            -- 0 rows returned → out of stock → rollback the order
```
"The row lock taken by UPDATE serializes the two transactions: the second re-checks `stock >= 1` after the first commits, finds 0, and updates nothing. It's inside the same transaction that creates the order. A `CHECK (stock >= 0)` constraint is the safety net.

Alternatives: `SELECT … FOR UPDATE` (pessimistic) then update, or optimistic locking with a version column and retry."

**⭐ Strong candidate also mentions:** for flash sales, use a Redis atomic counter (`DECR`) or a queue in front to avoid hot-row contention, and reservations with expiry during payment; lock rows in a consistent order (sorted by product ID) for multi-item carts to avoid deadlocks.
</details>

### D6 · 🎯 NULLs and aggregates (P2)
**Q:** "Table `t(x)` has rows 1, NULL, 1, 2. What do these return?"
```sql
COUNT(*), COUNT(x), COUNT(DISTINCT x), SUM(x), AVG(x)
SELECT * FROM t WHERE x = NULL;
```
<details><summary>Ideal answer</summary>

`COUNT(*)` = **4** (rows) · `COUNT(x)` = **3** (non-null) · `COUNT(DISTINCT x)` = **2** · `SUM(x)` = **4** · `AVG(x)` = **1.333…** (4/3, because NULL is ignored, not treated as 0) · `WHERE x = NULL` → **0 rows** (comparison with NULL is UNKNOWN; use `IS NULL`).

"Aggregates ignore NULLs, except `COUNT(*)`. If NULL should count as zero, write `AVG(COALESCE(x, 0))` = 1."

**⭐ Strong candidate also mentions:** integer division gotchas: in Postgres `AVG` on integers returns numeric, but `SUM(x)/COUNT(x)` on ints does integer division. `SUM` over zero rows returns NULL, not 0.
</details>

### D7 · Normalize a spreadsheet (P2)
**Q:** "Orders are stored in one table: `order_id, customer_name, customer_email, product_name, product_price, qty, order_date`. Fix the design."
<details><summary>Ideal answer</summary>

"Problems: customer and product data repeat on every row, causing **update anomalies** (change an email in one place, miss others), **insert anomalies** (can't add a product without an order), and **delete anomalies** (deleting the last order loses the customer). Normalize to 3NF:
- `customers(id PK, name, email UNIQUE)`
- `products(id PK, name, price, stock)`
- `orders(id PK, customer_id FK, status, created_at, total)`
- `order_items(order_id FK, product_id FK, quantity, unit_price, PRIMARY KEY(order_id, product_id))`

`unit_price` in order_items is **deliberate denormalization**: a snapshot of the price at purchase, because the product's price will change and invoices must not."

**⭐ Strong candidate also mentions:** money as `NUMERIC(12,2)` or integer paise, never float; indexes on FKs; `CHECK (quantity > 0)`; `orders.total` is also a stored snapshot computed in the same transaction.
</details>

### D8 · Lost updates & isolation (P2)
**Q:** "Two admins edit the same product's stock: both read 10, one sets 9, the other sets 8 for a different reason. What went wrong and how do you prevent it?"
<details><summary>Ideal answer</summary>

"A **lost update**: both read the same snapshot, then wrote absolute values, so the second write silently overwrote the first. Read Committed (the Postgres default) doesn't prevent it.

Prevention depends on the operation:
- **Relative changes** → atomic update: `SET stock = stock - 1` (the DB serializes it).
- **User edits of a record** → **optimistic locking**: `UPDATE … SET …, version = version + 1 WHERE id = $1 AND version = $2`; 0 rows → return **409 Conflict** and ask the user to reload.
- **Read-decide-write in one transaction** → `SELECT … FOR UPDATE` (pessimistic) or `REPEATABLE READ`/`SERIALIZABLE` with retry on serialization errors."

**⭐ Strong candidate also mentions:** HTTP-level optimistic locking with `ETag` + `If-Match` → `412 Precondition Failed`; MVCC means readers don't block writers, which is why anomalies need explicit handling.
</details>

### D9 · 🎯 "Why not just use MongoDB for everything?" (P1)
<details><summary>Ideal answer</summary>

"It depends on the data and access patterns. For e-commerce, **orders, payments and inventory** are relational and need **multi-row transactions and constraints**: stock can't go negative, an order and its items and the stock decrement commit together, foreign keys prevent orphans. PostgreSQL does that natively and well.

MongoDB fits **document-shaped data read as a whole** with a variable schema: product catalogs with category-specific attributes, CMS content, activity/event logs, or massive write scale with built-in sharding. MongoDB does support multi-document transactions now, but if I need them everywhere I'm fighting the model. Postgres **JSONB** gives document flexibility inside a relational DB, so for most apps I'd start with Postgres and add specialized stores only with a reason."

**⭐ Strong candidate also mentions:** schema-less really means *schema in application code*, so you still need validation (Mongoose/JSON Schema); joins via `$lookup` are less efficient; polyglot persistence (Postgres + Redis + Elasticsearch) is common in real systems.
</details>

### D10 · Deep pagination (P2)
**Q:** "`?page=50000` on the orders list takes seconds. Why, and what do you change?"
<details><summary>Ideal answer</summary>

"`OFFSET 1000000` makes the DB **produce and discard** a million rows before returning 20, so cost grows with page depth. Results also shift when new rows are inserted (duplicates or skips). **Keyset (cursor) pagination** seeks directly using the index:"
```sql
-- index: (created_at DESC, id DESC)
SELECT id, total, created_at FROM orders
WHERE (created_at, id) < ($1, $2)          -- last row of the previous page
ORDER BY created_at DESC, id DESC
LIMIT 20;
```
"The API returns an opaque `nextCursor` (base64 of `created_at` + `id`). The `id` is a tiebreaker because timestamps can collide."

**⭐ Strong candidate also mentions:** trade-off: no 'jump to page 37', which is fine for feeds and infinite scroll; offset is OK for small admin tables; avoid `COUNT(*)` on every request for huge tables (estimate or cache it).
</details>

---

## E · APIs / Security (10)

### E1 · Design endpoints (P1)
**Q:** "Design REST endpoints for a blog with posts and comments, including status codes."
<details><summary>Ideal answer</summary>

| Action | Endpoint | Success | Common errors |
|---|---|---|---|
| List posts | `GET /api/v1/posts?cursor=&limit=20&tag=` | 200 | 400 bad query |
| Get post | `GET /api/v1/posts/{id}` | 200 | 404 |
| Create post | `POST /api/v1/posts` | **201** + `Location` | 401, 422 validation |
| Replace post | `PUT /api/v1/posts/{id}` | 200 | 403 not author, 404 |
| Edit post | `PATCH /api/v1/posts/{id}` | 200 | 403, 409 version conflict |
| Delete post | `DELETE /api/v1/posts/{id}` | **204** | 403, 404 |
| List comments | `GET /api/v1/posts/{id}/comments` | 200 | 404 post |
| Add comment | `POST /api/v1/posts/{id}/comments` | 201 | 401, 422, 429 |
| Publish (action) | `POST /api/v1/posts/{id}/publish` | 200 | 409 already published |

"Plural nouns, nesting only one level for ownership, methods carry the verb, one consistent error format `{ error: { code, message, details } }`, cursor pagination, versioned under `/v1`."

**⭐ Strong candidate also mentions:** authorization per endpoint (author or admin); rate limit comment creation; sanitize comment content; `ETag`/`If-Match` for edit conflicts; OpenAPI spec as the contract.
</details>

### E2 · 🎯 Double charges on retry (P1)
**Q:** "The 'Pay' request timed out on a slow network, the app retried, and the customer was charged twice. Fix it end to end."
<details><summary>Ideal answer</summary>

"A timeout doesn't mean failure. The first request may have succeeded server-side, and POST isn't idempotent. I'd use an **idempotency key**:
1. The client generates a UUID **per checkout attempt** and sends it as `Idempotency-Key` on the request and every retry.
2. The server stores the key with a **unique constraint** together with the request hash and result. First request: process and save the response. Repeat with the same key: return the **saved response** without charging again. Same key with a different body → 422. Concurrent duplicate in flight → 409.
3. Pass the key through to the payment provider (Stripe/Razorpay support it).
4. **Webhooks** from the gateway are the source of truth for 'paid', handled idempotently by payment ID.

On the UI: disable the button while pending, but that's UX, not a guarantee."

**⭐ Strong candidate also mentions:** retries with exponential backoff + jitter; a reconciliation job for payments stuck in pending; keys expire after ~24 h; the order is created as `PENDING_PAYMENT` *before* charging so a crash can't lose the charge.
</details>

### E3 · 🎯 JWT in localStorage (P1)
**Q:** "We store the JWT in localStorage. The team says it's fine because we use HTTPS. Is it?"
<details><summary>Ideal answer</summary>

"HTTPS protects the token **in transit**, not **in the browser**. Any XSS (our bug, a compromised npm package, a third-party script) can read localStorage and **exfiltrate** the token, and the attacker can then use it from their own machine until it expires.

Better: refresh token in an **HttpOnly, Secure, SameSite** cookie (JS can't read it), short-lived access token (~15 min) kept **in memory**, and silent refresh on load or on 401. Because cookies are sent automatically, add CSRF defences: SameSite=Lax/Strict, Origin checks, a CSRF token for cross-site setups. And reduce XSS itself: React escaping, no unsanitized HTML, a strict CSP."

**⭐ Strong candidate also mentions:** HttpOnly doesn't make XSS harmless (the script can still make requests as the user while the page is open), but it prevents **token theft** for later use; for same-site SPAs, a BFF pattern (server holds tokens, browser gets a session cookie) is the most secure.
</details>

### E4 · 🎯 "I can see other users' orders by changing the ID" (P1)
<details><summary>Ideal answer</summary>

"That's **IDOR**, Broken Object-Level Authorization, the #1 OWASP API risk. The endpoint authenticates the user but never checks they **own** the resource. Fix on the server: scope every query by the authenticated user ID from the verified token, never from the request:"
```sql
SELECT * FROM orders WHERE id = $1 AND user_id = $2;   -- $2 = req.user.id
```
"If there's no row, return **404** (don't reveal that it exists). Admins go through a separate, role-checked path. I'd add automated tests ('user A cannot read user B's order') for every resource endpoint."

**⭐ Strong candidate also mentions:** UUIDs make IDs harder to guess, but that's obscurity, not authorization; centralize ownership checks (policy layer/middleware) so new endpoints can't forget them; log and alert on many 403/404s from one user.
</details>

### E5 · 🎯 "Works in Postman, CORS error in the browser" (P1)
<details><summary>Ideal answer</summary>

"CORS is enforced **by the browser**, not by the server or Postman. The browser blocks JavaScript from reading a cross-origin response unless the server returns the right headers. For non-simple requests (JSON body, Authorization header, PUT/DELETE) the browser first sends an **OPTIONS preflight**; if that fails, the real request isn't sent.

I'd check in the Network tab: is the preflight answered with 2xx and `Access-Control-Allow-Origin` matching the exact frontend origin, plus `Allow-Methods` and `Allow-Headers` including `Content-Type`/`Authorization`? With cookies, the server needs `Access-Control-Allow-Credentials: true` (and not `*` as origin), and the client needs `credentials: 'include'`. Fix on the server with a CORS whitelist, or avoid CORS entirely by serving the API on the same origin via a reverse proxy (`/api`)."

**⭐ Strong candidate also mentions:** CORS is not a security control for your API (curl ignores it); a common hidden cause is the server erroring (500) or auth middleware rejecting the OPTIONS request before CORS headers are added.
</details>

### E6 · Logging out with JWTs (P2)
**Q:** "JWTs are stateless. How does logout work, and how do you ban a user immediately?"
<details><summary>Ideal answer</summary>

"Logout **revokes the refresh token** server-side (refresh tokens are stored hashed in the DB) and **clears the cookies**. The access token stays technically valid until expiry, which is why it's short (5–15 min). For immediate effect (ban, password change, stolen device): bump a `token_version` on the user and check it on refresh (or in the access token for high-risk routes), revoke all refresh tokens for the user, and if necessary keep a **denylist of `jti`s in Redis** until they expire."

**⭐ Strong candidate also mentions:** this trade-off is why many web apps choose server-side sessions in Redis (instant revocation); 'log out of all devices' = revoke all token families for the user.
</details>

### E7 · XSS through comments (P1)
**Q:** "We render user comments as rich HTML with `dangerouslySetInnerHTML`. Security found an XSS. Fix it."
<details><summary>Ideal answer</summary>

"`dangerouslySetInnerHTML` bypasses React's escaping, so `<img src=x onerror=alert(document.cookie)>` runs for every viewer: **stored XSS**. Fixes, best first:
1. Don't accept HTML. Store **plain text or Markdown** and render it as text (React escapes it), or render Markdown with a library that doesn't allow raw HTML.
2. If HTML is required, **sanitize with DOMPurify** using a strict allowlist: `dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(html) }}`. Ideally also sanitize on the server when saving.
3. Add a **CSP** (`script-src 'self'`, no `unsafe-inline`) as defence in depth.
4. Validate URLs in links (`href` must be http/https, since `javascript:` URLs execute)."

**⭐ Strong candidate also mentions:** HttpOnly cookies limit token theft; the three XSS types (stored, reflected, DOM-based); escaping depends on context (HTML body vs attribute vs URL vs JS).
</details>

### E8 · 🎯 CSRF with cookies (P2)
**Q:** "We moved tokens to HttpOnly cookies. Are we now vulnerable to CSRF? Do we need CSRF tokens?"
<details><summary>Ideal answer</summary>

"Cookies are attached automatically, so a malicious site could trigger a state-changing request to our API with the user's cookies. That's **CSRF**. Defences:
- **SameSite=Lax** (the browser default for cookies without the attribute in Chromium) blocks cookies on cross-site POSTs; **Strict** blocks all cross-site sends. This handles most cases.
- **Check `Origin`/`Sec-Fetch-Site`** on state-changing requests and reject foreign origins.
- Never change state with GET.
- **CSRF tokens** (synchronizer or double-submit) if frontend and API are on different *sites* and need `SameSite=None`, or for older browsers.

If the access token is sent in an `Authorization` header from memory, those requests aren't CSRF-able; the refresh endpoint (cookie-based) still needs SameSite plus an Origin check."

**⭐ Strong candidate also mentions:** 'same-site' (eTLD+1) differs from 'same-origin', so `app.example.com` → `api.example.com` is same-site; CORS doesn't stop CSRF because the request is still sent.
</details>

### E9 · Status codes rapid-fire (P1)
**Q:** "Which status code for each?"
<details><summary>Ideal answer</summary>

| Situation | Code |
|---|---|
| Validation failed (bad email) | **400** or **422** (pick one consistently) |
| Registering an email that exists | **409** Conflict |
| No / expired token | **401** |
| Logged in but not the owner/admin | **403** (or 404 to hide existence) |
| Resource created | **201** + Location |
| Deleted successfully, no body | **204** |
| Too many login attempts | **429** + Retry-After |
| Async job accepted (PDF export) | **202** |
| Payment gateway didn't respond in time | **504** (gateway) / **503** if we're shedding load |
| Unhandled exception | **500** (generic message, details in logs) |
| Resource not modified (ETag matched) | **304** |
| Optimistic lock version mismatch | **409** (or **412** with If-Match) |

**⭐ Strong candidate also mentions:** 4xx = client should change the request (don't retry blindly); 5xx = server problem (retry with backoff is reasonable for 502/503/504).
</details>

### E10 · 🎯 "Users with two tabs get logged out randomly" (P2)
<details><summary>Ideal answer</summary>

"Classic **refresh-token rotation race**. Both tabs (or two parallel API calls in one tab) get a 401 at the same moment and call `/auth/refresh` with the **same** refresh token. The first succeeds and rotates it; the second presents the now-used token, and **reuse detection** treats it as theft and revokes the whole family, logging the user out.

Fixes:
1. **Single-flight refresh** in the client: keep one in-flight refresh promise and make all concurrent 401s await it.
2. **Cross-tab coordination**: `navigator.locks.request('refresh', …)` or a BroadcastChannel, so only one tab refreshes and the others pick up the result.
3. **Server grace window**: if the previous token is reused within a few seconds, return the token that was just issued instead of revoking. This is slightly weaker, so log it.
4. Refresh **proactively** shortly before expiry rather than only on 401."

**⭐ Strong candidate also mentions:** reproduce it with two tabs and a 10-second access token expiry; this is why auth libraries implement 'refresh mutexes'; keep reuse detection, because it's what catches stolen refresh tokens.
</details>

---

## F · Your project (5)
> Answer these **about your own project**. Sample answers use ShopKart from `11-project-questions.md`. Swap in your real details.

### F1 · "Walk me through your project." (P1)
<details><summary>Ideal answer structure</summary>

Use the 10-step order, about 2–3 minutes: **problem → stack + why → architecture → FE↔BE communication → data model → auth → 1 challenge → 1 debugging story → performance → what you'd improve.** Start with the 30-second version, then ask *"Want me to go deeper into any part, say the checkout flow or auth?"*, which steers the interview toward your strengths.

**⭐ Strong candidate also:** draws the architecture (boxes and arrows) unprompted; quantifies ("200k products, p95 from ~800 ms to ~40 ms"); says "I" for their own work and "we" for team work honestly; names one trade-off they consciously made.
</details>

### F2 · 🎯 "What was the hardest technical problem, and how do you know your fix worked?" (P1)
<details><summary>Ideal answer</summary>

STAR, technical: *"During a concurrency test (50 parallel checkouts for 10 units) I could oversell. The cause was read-then-write: we read stock, checked it in JS, then updated. I replaced it with an atomic conditional `UPDATE … WHERE stock >= $qty` inside the order transaction, added `CHECK (stock >= 0)`, and an idempotency key for duplicate submissions. **To verify**, I re-ran the same parallel test: exactly 10 orders succeeded and 40 got 'out of stock', and I added it as an automated integration test."*

**⭐ Strong candidate also:** explains how they *found* it (a test, logs, a user report), what alternatives they rejected and why (`FOR UPDATE` vs atomic update vs Redis), and what they'd do at 100x scale.
</details>

### F3 · "Why that stack? What would you choose differently today?" (P1)
<details><summary>Ideal answer</summary>

Give a **reason + alternative considered** for each choice: *"Postgres over Mongo because orders and inventory need transactions and constraints; I used JSONB for variable product attributes. TanStack Query instead of Redux because most state was server state. Express because it's simple and the team knew it, though Fastify or NestJS would be valid. Differently today: TypeScript end to end from day one, Postgres full-text search instead of `ILIKE`, an outbox table for reliable events, and Playwright E2E tests earlier."*

**⭐ Strong candidate also:** shows they'd **pick based on requirements**, not hype, and admits a real mistake without being defensive.
</details>

### F4 · 🎯 "Your app suddenly gets 100x traffic. What breaks first?" (P1)
<details><summary>Ideal answer</summary>

*"I'd measure first: load test with k6 and watch p95 latency, error rate, DB CPU and connections, and event loop lag. Likely first bottleneck: **the database**, with listing queries and connection limits. In order: CDN for static assets and images; scale stateless API instances behind the LB (autoscaling); **Redis cache** for the catalog and product detail; **PgBouncer** for connections; **read replicas** for listing and search; move search to OpenSearch; push emails and invoices to **queues**; for flash sales, a Redis stock gate and a waiting room. Writes (orders) stay on the primary; sharding is a last resort."*

**⭐ Strong candidate also:** names *specific* metrics and the order they'd tackle things in, and notes cost: "cache first, because it's the cheapest big win."
</details>

### F5 · "How did you make sure it was secure and well-tested?" (P2)
<details><summary>Ideal answer</summary>

*"Security: bcrypt (cost 12) for passwords, short access JWT + rotating refresh token in HttpOnly SameSite cookies with reuse detection, Zod validation on every endpoint, parameterized SQL only, ownership checks in every query (`WHERE user_id = $2`), helmet + CSP, CORS whitelist, rate limiting on login and OTP, secrets in env/Secrets Manager, `npm audit`/Dependabot in CI. Testing: unit tests for services, supertest integration tests against a Postgres container in CI (including 'user A can't read user B's order' and the oversell test), and a few Playwright E2E flows for login → checkout."*

**⭐ Strong candidate also:** is honest about gaps ("I didn't have load tests until later; I'd add them in CI") and mentions monitoring and alerting as part of quality.
</details>

---

## G · Practical debugging (5)

### G1 · 🎯 List doesn't update (P1)
**Q:** "Clicking 'Add' does nothing on screen, but logging `todos` shows the new item."
```jsx
const [todos, setTodos] = useState([]);
function addTodo(text) {
  todos.push({ id: crypto.randomUUID(), text });
  setTodos(todos);
}
```
<details><summary>Ideal answer</summary>

"`push` **mutates** the existing array, then `setTodos` receives the **same reference**. React compares with `Object.is`, sees no change, and bails out of the re-render. State must be treated as immutable: create a new array."
```jsx
setTodos((prev) => [...prev, { id: crypto.randomUUID(), text }]);
// update: prev.map(t => t.id === id ? { ...t, done: !t.done } : t)
// remove: prev.filter(t => t.id !== id)
```
**⭐ Strong candidate also mentions:** mutation also breaks `React.memo`, `useMemo` dependencies and Strict Mode expectations; `toSorted()`/`toReversed()` are non-mutating array methods (`sort()` mutates); Immer allows 'mutating' syntax safely.
</details>

### G2 · 🎯 "It works locally but not in production" (P1)
**Q:** "The React app deployed fine, but in production login fails and some pages 404 on refresh. How do you debug?"
<details><summary>Ideal answer</summary>

"Systematically: browser **DevTools** (Console + Network) first, then server logs with the request ID. Usual suspects:
- **Env vars**: `VITE_API_URL` is baked in **at build time**, so the build may point to localhost.
- **CORS**: the production origin is missing from the whitelist.
- **Cookies**: cross-site needs `Secure` + `SameSite=None`; behind a load balancer Express needs `app.set('trust proxy', 1)` or secure cookies aren't set.
- **Mixed content**: calling `http://` from an `https://` page is blocked.
- **SPA 404 on refresh**: the server must fall back to `index.html` (Nginx `try_files $uri /index.html`, or a CloudFront 403/404 → index.html rule).
- **Case-sensitive paths**: `import './header'` works on macOS but fails on Linux.
- Different Node version, missing migrations, or secrets not set.

Then reproduce with a production build locally (`vite build && vite preview`)."

**⭐ Strong candidate also mentions:** environment parity via Docker, a smoke test after every deploy, and source maps uploaded to error tracking (Sentry) for readable stack traces.
</details>

### G3 · Server memory keeps growing (P2)
**Q:** "Our API's memory climbs until it's killed every few hours. Here's a suspicious bit:"
```js
const cache = new Map();
app.get('/products/:id', async (req, res) => {
  const { id } = req.params;
  if (!cache.has(id)) cache.set(id, await productRepo.findById(id));
  res.json(cache.get(id));
});
```
<details><summary>Ideal answer</summary>

"The cache is **unbounded** and keyed by **user input**: every distinct ID, including random or invalid ones (which cache `null`), adds an entry forever. A crawler or attacker can grow it indefinitely. It's also per-instance (inconsistent across servers) and never invalidated when a product changes.

Fix: a bounded **LRU with TTL** (`lru-cache` with `max` + `ttl`), don't cache misses (or cache them briefly), validate the ID first, and for multiple instances use **Redis** with TTL plus delete-on-update.

To confirm a leak in general: watch `heapUsed` over time, take two **heap snapshots** under load (`--inspect` → DevTools) and compare which objects grow and what retains them. Other usual suspects: listeners added per request, `setInterval` never cleared, global arrays, closures holding requests."

**⭐ Strong candidate also mentions:** set a container memory limit and `--max-old-space-size` below it so Node GCs harder before an OOM kill; alert on memory trends; restarting hides the bug, it doesn't fix it.
</details>

### G4 · Endpoint is slow only sometimes (P2)
**Q:** "`GET /orders` is usually 50 ms but spikes to 5 s a few times an hour. Where do you look?"
<details><summary>Ideal answer</summary>

"Intermittent slowness usually means **waiting**, not computing. I'd use tracing/APM to see *which span* is slow during spikes, and correlate with other events:
- **DB pool exhaustion**: requests queue for a connection (check pool wait time; look for a slow report or missing `release()`).
- **Lock waits**: a long transaction or migration holding locks (`pg_stat_activity`, `pg_locks`).
- **Event loop blocking**: some other request doing CPU work (event loop lag metric).
- **External calls without timeouts**: payment or email provider hanging.
- **Cache expiry stampede**: many requests rebuild the same cache entry at once.
- **Cron jobs/backups**, autovacuum, noisy neighbours, GC pauses.

Then fix the specific cause: timeouts everywhere, move the report to a replica, single-flight cache rebuilds, and so on."

**⭐ Strong candidate also mentions:** p99 vs average; dashboards per dependency; reproduce under load (k6) rather than guessing.
</details>

### G5 · 🎯 Search shows wrong results (P1)
**Q:** "Typing fast in search sometimes shows results for an older query."
```jsx
useEffect(() => {
  fetch(`/api/search?q=${query}`).then((r) => r.json()).then(setResults);
}, [query]);
```
<details><summary>Ideal answer</summary>

"A **race condition**: requests for 're' and 'react' are both in flight, and if 're' responds *after* 'react', it overwrites the newer results. Responses don't arrive in order. Fix by cancelling stale requests in the effect cleanup, plus a debounce to send fewer requests:"
```jsx
useEffect(() => {
  if (!debouncedQuery) return setResults([]);
  const controller = new AbortController();
  fetch(`/api/search?q=${encodeURIComponent(debouncedQuery)}`, { signal: controller.signal })
    .then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); })
    .then(setResults)
    .catch((e) => { if (e.name !== 'AbortError') setError(e); });
  return () => controller.abort();
}, [debouncedQuery]);
```
"Also note the missing `encodeURIComponent` (queries with `&` or `#` break) and missing error handling. TanStack Query solves this by keying results by query."

**⭐ Strong candidate also mentions:** reproduce with DevTools network throttling; an 'ignore' boolean flag is the alternative when the request can't be aborted; debounce alone doesn't fix races.
</details>

---

## H · System design (5)
> Use the framework: **requirements → estimates → API → data model → diagram → deep dive → trade-offs.** Talk for 10–15 minutes; these answers are the skeleton.

### H1 · Design a URL shortener (P1)
<details><summary>Ideal answer skeleton</summary>

- **Requirements:** shorten, redirect, optional custom alias + expiry, click analytics. Non-functional: redirects < 50 ms p99, highly available, read-heavy (~100:1).
- **Estimates:** 100M new URLs/month ≈ 40 writes/s; ~4,000 redirects/s; ~500 bytes/row → ~600 GB over 10 years. 7 base62 characters ≈ 3.5 trillion codes.
- **API:** `POST /api/urls {longUrl, alias?, expiresAt?}` → 201 `{code}`; `GET /{code}` → 302 to the long URL.
- **Code generation:** base62 of a unique ID from a counter/ID range allocator or Snowflake (no collisions), or random + unique constraint + retry. Avoid sequential codes if guessability matters.
- **Storage:** `urls(code PK, long_url, user_id, expires_at, created_at)` in Postgres or DynamoDB (key-value access).
- **Read path:** CDN/edge → **Redis cache** (cache-aside, hot links) → DB. 302 keeps analytics (every click hits us); 301 lets browsers cache and reduces load.
- **Analytics:** log the click event to a **queue/stream** (Kafka/Kinesis) asynchronously → aggregate into an analytics store, so redirects never wait on analytics.
- **Extras:** rate limit creation, malware URL scanning, expiry cleanup job.

**⭐ Strong candidate also mentions:** trade-offs of counter-based vs hash-based codes; cache hit ratio as the key metric; a multi-region read path with a single write region.
</details>

### H2 · 🎯 Design flash-sale checkout (P1)
**Q:** "1,000 discounted phones, 500,000 users clicking 'Buy' at 12:00. Design it."
<details><summary>Ideal answer skeleton</summary>

- **Problem:** massive burst on **one hot row** (stock). DB row locks serialize everything, so the DB melts and users see errors.
- **Protect the edge:** CDN for the static page, a **virtual waiting room / queue token** to admit users at a controlled rate, per-user rate limits, bot protection, one purchase per user.
- **Inventory gate in Redis:** pre-load `stock = 1000`; each attempt runs an atomic Lua script: check the user hasn't bought, `DECR` if > 0, record a **reservation** with a TTL (e.g. 10 min). Requests after stock hits 0 are rejected instantly (sold out) without touching the DB.
- **Async order creation:** successful reservations go to a **queue**; workers create orders in Postgres at a steady rate (conditional `UPDATE` as the final guard + idempotency key).
- **Payment:** user pays within the reservation window; the webhook confirms; on expiry or failure, **release** the reservation (INCR back) via a delayed job.
- **Consistency:** Redis is the gate and Postgres the source of truth; a reconciliation job compares them.

**⭐ Strong candidate also mentions:** pre-scaling (autoscaling is too slow for a 1-second spike); a load-shedding plan; showing a 'you're in the queue' UI instead of errors; testing at expected load beforehand.
</details>

### H3 · Real-time notifications for a web app (P2)
<details><summary>Ideal answer skeleton</summary>

- **Requirements:** in-app notifications (new order status, mentions) in near-real time, unread count, history, plus email/push for offline users; user preferences.
- **Data:** `notifications(id, user_id, type, payload JSONB, read_at, created_at)`, index `(user_id, created_at DESC)`, plus partial index for unread.
- **Flow:** domain event (OrderShipped) → **queue** → notification service: check preferences, store the row, then fan out per channel: (a) **real-time** via SSE/WebSocket gateway, (b) email/push workers with retries and DLQ.
- **Real-time transport:** **SSE** is enough (server → client, auto-reconnect, works over HTTP/2). WebSocket if bi-directional. Gateways scale horizontally; route messages to the user's connection via **Redis pub/sub** (channel per user) or a connection registry.
- **Reliability:** persist **before** pushing; on reconnect, the client fetches missed items `GET /notifications?after=<lastId>`; idempotency per event ID so retries don't duplicate.
- **APIs:** `GET /notifications?cursor=`, `PATCH /notifications/{id}/read`, `POST /notifications/read-all`, `GET /notifications/unread-count` (cached in Redis).

**⭐ Strong candidate also mentions:** batching/digests to avoid spam; rate limits per user; push providers (FCM/APNs) for mobile; the outbox pattern so events aren't lost between the DB commit and the queue.
</details>

### H4 · 🎯 Scale from 1,000 to 1,000,000 users (P1)
<details><summary>Ideal answer skeleton</summary>

"I'd evolve step by step, driven by metrics, not all at once:"

```mermaid
flowchart LR
  S1["1. Single server<br/>app + DB"] --> S2["2. Separate DB<br/>managed Postgres + backups"]
  S2 --> S3["3. LB + N stateless<br/>app instances"]
  S3 --> S4["4. CDN + Redis cache"]
  S4 --> S5["5. Read replicas<br/>+ connection pooler"]
  S5 --> S6["6. Queues + workers<br/>for slow work"]
  S6 --> S7["7. Split hot services<br/>search, payments"]
  S7 --> S8["8. Shard / multi-region<br/>only if needed"]
```
- Make the app **stateless** first (sessions/carts in DB/Redis, files in S3) so step 3 is possible.
- At each step, name the **metric that triggers it**: DB CPU, p95 latency, connection count, queue lag.
- Add **observability** early (logs, metrics, tracing, alerts) and autoscaling; use multi-AZ for availability.

**⭐ Strong candidate also mentions:** most apps never need step 8; vertical scaling of the DB goes further than people think; cost and team size matter as much as technology.
</details>

### H5 · Image upload & processing pipeline, Instagram-style (P2)
<details><summary>Ideal answer skeleton</summary>

- **Upload:** client asks `POST /api/uploads` → API authorizes, returns an **S3 pre-signed URL** (size/type limits). The client uploads **directly to S3**, so the app servers never carry the bytes.
- **Processing:** the S3 event → **queue** → workers (or Lambda) validate magic bytes, strip EXIF/GPS metadata, resize into multiple sizes, convert to WebP/AVIF, run moderation, then write metadata to the DB (`media(id, user_id, status, variants JSONB)`).
- **Status:** `PENDING → PROCESSING → READY/FAILED`; the client polls or gets a notification; retries with a DLQ.
- **Delivery:** variants served via a **CDN** with long cache TTLs (immutable keys); responsive `srcset` on the frontend; lazy loading.
- **Feed:** posts reference the media ID; feed generation is a separate concern (fan-out on write for normal users, on read for celebrities).

```mermaid
sequenceDiagram
  participant C as Client
  participant A as API
  participant S as S3
  participant Q as Queue
  participant W as Worker
  participant D as DB
  C->>A: POST /uploads (type, size)
  A->>D: insert media PENDING
  A-->>C: presigned PUT URL + mediaId
  C->>S: PUT image directly
  S->>Q: ObjectCreated event
  Q->>W: process job
  W->>S: write resized variants
  W->>D: status READY + variant URLs
  C->>A: GET /media/mediaId
  A-->>C: READY + CDN URLs
```
**⭐ Strong candidate also mentions:** idempotent workers (events can be delivered twice); lifecycle rules to delete abandoned uploads; private buckets with CloudFront origin access; virus scanning for non-image files.
</details>

---

### After the mock
1. Every question you scored **1–2** → reread the module section and re-answer out loud.
2. Re-do all the **🎯 Tricky** questions without looking.
3. Then do `14-rapid-revision-sheet.md`.
