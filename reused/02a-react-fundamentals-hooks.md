# Module 2A · React Fundamentals & Hooks — VERY HIGH PRIORITY

> Modern React = **function components + hooks** (React 18/19). Class components are legacy; the only thing still requiring a class is an error boundary (or use the `react-error-boundary` package). Create React App is deprecated: new projects use **Vite** or a framework like **Next.js / React Router v7**.

---

## 5.1 What is React and why not vanilla JS? — 🔴 P1

### Visual: imperative vs declarative

```mermaid
flowchart LR
    subgraph Vanilla["Vanilla JS — IMPERATIVE (you write HOW)"]
        E1["Event: item added"] --> S1["find cart count element"]
        S1 --> S2["update its text"]
        S2 --> S3["find cart list, create li, append"]
        S3 --> S4["update total, toggle empty message,<br/>enable checkout button ... (easy to miss one)"]
    end
    subgraph React["React — DECLARATIVE (you write WHAT)"]
        E2["Event: item added"] --> ST["setCart([...cart, item])"]
        ST --> R["React re-runs components<br/>UI = f(state)"]
        R --> D["React diffs and applies<br/>minimal DOM changes"]
    end
```

**React** is a JavaScript **library for building user interfaces** from **components**. Its core idea: **`UI = f(state)`**. You describe what the UI should look like for a given state; when state changes, React re-runs your components and efficiently updates the DOM to match.

| Problem in vanilla JS at scale | How React solves it |
|---|---|
| Manually syncing DOM with data → bugs when you forget an update | Declarative: re-render from state; DOM syncing is React's job |
| Spaghetti code: logic scattered across event handlers and selectors | **Components**: UI + logic + style encapsulated, reusable |
| Expensive/unbatched DOM writes | Batching + reconciliation computes minimal DOM operations |
| No standard structure for large teams | Component model, one-way data flow, huge ecosystem |
| Reusing stateful logic | **Custom hooks** |

**Trade-offs:** extra JS bundle (~45KB+ min+gzip for react + react-dom), a learning curve (hooks rules, re-render model), CSR hurts SEO/first paint unless you use SSR, and it's just a view library: routing, data fetching and state management come from the ecosystem.

### 🗣️ What to say
**30 sec:** "React is a library for building UIs out of components. The core idea is declarative rendering: the UI is a function of state. Instead of manually updating the DOM when data changes, I update state and React re-renders the affected components and applies the minimal DOM changes. That makes complex, interactive UIs much more predictable than imperative DOM code."

**60 sec:** "With vanilla JS, as an app grows, keeping the DOM in sync with data becomes error-prone: in a cart, adding an item means updating the count, the list, the total, and the checkout button, and forgetting one is a bug. In React I just update the cart state and everything derived from it re-renders consistently. Components make UI reusable and testable, one-way data flow makes it easy to trace where data comes from, and hooks let me share stateful logic. The trade-offs are bundle size, a learning curve around re-renders and effects, and needing SSR for SEO-sensitive pages."

**Deep dive:** Mention that React separates *rendering* (calling components to produce a description) from *committing* (applying DOM mutations), which enables features like concurrent rendering, and that React is renderer-agnostic: `react-dom` for web, React Native for mobile.

---

## 5.2 Components, JSX, Composition — 🔴 P1

### Visual: component tree + data flow

```mermaid
flowchart TB
    App["App<br/>state: user, cart"] -->|"props: user"| Header["Header"]
    App -->|"props: products, onAdd"| ProductList["ProductList"]
    App -->|"props: cart"| CartSummary["CartSummary"]
    ProductList -->|"props: product, onAdd"| PC1["ProductCard"]
    ProductList -->|"props: product, onAdd"| PC2["ProductCard"]
    PC1 -.->|"onAdd(product) — callback goes UP"| App
```

### JSX: what it really is
JSX is **syntax sugar for function calls** that create plain JavaScript objects (React elements). Browsers can't run JSX; a compiler (Babel/SWC/esbuild in Vite) transforms it.

```jsx
// You write:
const el = <button className="btn" onClick={buy}>Buy {qty}</button>;

// Compiler output (React 17+ automatic runtime):
import { jsx as _jsx } from 'react/jsx-runtime';
const el = _jsx('button', { className: 'btn', onClick: buy, children: ['Buy ', qty] });

// Which produces a plain object (a "React element" — the Virtual DOM node):
// { type: 'button', props: { className: 'btn', onClick: buy, children: [...] }, key: null }
```

JSX rules: one root element (or `<>…</>` Fragment); `className` and `htmlFor`; camelCase events (`onClick`); `{}` for JS **expressions** (not statements); `style={{ color: 'red' }}`; self-close tags; **values are escaped automatically** (XSS protection) unless you use `dangerouslySetInnerHTML`.

### Function component + composition

```jsx
// A component = a function that takes props and returns UI. Name must be Capitalized.
function ProductCard({ product, onAdd }) {
  return (
    <article className="card">
      <img src={product.image} alt={product.name} />
      <h3>{product.name}</h3>
      <p>₹{product.price.toLocaleString('en-IN')}</p>
      <button onClick={() => onAdd(product)}>Add to cart</button>
    </article>
  );
}

// Composition via children: generic containers that don't know their content
function Card({ title, children }) {
  return <section className="card"><h2>{title}</h2>{children}</section>;
}
<Card title="Order summary"><CartItems /><Total /></Card>
```

**Composition over inheritance:** React builds complex UIs by nesting and passing components (`children`, "slot" props like `header={<X/>}`), never by extending component classes. Composition is also the first fix for prop drilling: pass the component down instead of the data.

🗣️ **30 sec:** "A component is a function that takes props and returns JSX describing UI. JSX is syntax sugar: the compiler turns each tag into a `jsx()` call that returns a plain object called a React element. That tree of objects is what React compares between renders. I build UIs by composing small components, using `children` and slot props rather than inheritance."

🗣️ **60 sec:** Add JSX rules, auto-escaping as XSS protection, and why component names must be capitalized (lowercase = HTML tag string, uppercase = component reference).

---

## 5.3 Props vs State + One-Way Data Flow — 🔴 P1

| | **Props** | **State** |
|---|---|---|
| What | Inputs passed **from parent** | Data **owned and managed** by the component |
| Who changes it | The parent (child treats props as **read-only**) | The component itself, via setter |
| Changing it causes re-render? | Parent re-renders with new props → child re-renders | ✅ yes |
| Analogy | Function arguments | Function's private memory that persists across calls |
| Example | `<ProductCard product={p} />` | `const [qty, setQty] = useState(1)` |

**One-way (unidirectional) data flow:** data flows **down** via props; changes flow **up** via callback props. A child never mutates parent data directly. It *asks* the parent by calling a function the parent passed down.

**Lifting state up:** when two siblings need the same data, move the state to their **closest common parent** and pass it down.

```jsx
function ProductPage() {
  const [qty, setQty] = useState(1);                     // single source of truth
  return (
    <>
      <QuantityPicker qty={qty} onChange={setQty} />      {/* changes flow UP via callback */}
      <PriceDisplay unitPrice={999} qty={qty} />          {/* data flows DOWN */}
    </>
  );
}
function QuantityPicker({ qty, onChange }) {
  return <button onClick={() => onChange(qty + 1)}>+ ({qty})</button>;
}
```

**Derived state, don't store it:** if something can be computed from props/state, compute it during render. Don't put `total` in state when you have `items`.

```jsx
const total = items.reduce((s, i) => s + i.price * i.qty, 0); // ✅ derived, always in sync
// ❌ const [total, setTotal] = useState(0); + useEffect to sync it → extra render, can drift
```

### 🗣️ What to say
**30 sec:** "Props are inputs passed from a parent and are read-only in the child; state is data a component owns and updates with its setter, and updating it triggers a re-render. React uses one-way data flow: data goes down through props, and changes go up through callbacks the parent passes. When siblings need the same data, I lift the state to their common parent."

**60 sec:** Add: "One-way flow makes apps predictable: to find why something changed, I look up the tree to whoever owns the state. I also avoid redundant state: anything derivable, like a cart total or filtered list, is computed during render instead of stored, so it can never get out of sync."

**Deep dive:** Single source of truth; colocate state as low as possible to minimize re-renders; when prop drilling gets deep, use composition first, then Context, then an external store.

---

## 5.4 Conditional Rendering — 🟡 P2

```jsx
function Orders({ loading, error, orders }) {
  if (loading) return <Spinner />;                    // early return
  if (error)   return <ErrorMessage error={error} />;
  return (
    <>
      {orders.length === 0 ? <EmptyState /> : <OrderList orders={orders} />}  {/* ternary */}
      {orders.length > 0 && <ExportButton />}           {/* && for "show or nothing" */}
    </>
  );
}
```
> ⚠️ `{count && <Badge />}` renders **`0`** when count is 0 (React renders numbers). Use `{count > 0 && <Badge />}`. `null`, `undefined`, `true`, `false` render nothing.

---

## 5.5 Lists and Keys — 🔴 P1

### Visual: why keys matter

```mermaid
flowchart LR
    subgraph Before["Before: [A, B, C]"]
        b0["index 0: A (input text 'hello')"]
        b1["index 1: B"]
        b2["index 2: C"]
    end
    subgraph AfterIdx["After deleting A with key=index"]
        a0["key 0 → reused DOM/state of old A<br/>now shows B but input still 'hello' ❌"]
        a1["key 1 → old B's state, shows C"]
    end
    subgraph AfterId["After deleting A with key=id"]
        c0["key B → B's own DOM/state ✅"]
        c1["key C → C's own DOM/state ✅"]
    end
    Before --> AfterIdx
    Before --> AfterId
```

```jsx
<ul>
  {cart.map(item => (
    <CartItem key={item.id} item={item} />    // ✅ stable, unique among siblings
  ))}
</ul>
```

**What keys do:** during reconciliation, React matches children between renders **by key**. Same key → same component instance (state + DOM preserved, just updated). New key → mount new; missing key → unmount.

| Key choice | OK? | Why |
|---|---|---|
| Database id (`item.id`) | ✅ | Stable and unique |
| Array index | ⚠️ only if the list is static (never reordered, filtered, inserted into) | Otherwise state/DOM gets attached to the wrong item |
| `Math.random()` / `crypto.randomUUID()` during render | ❌ | New key every render → everything remounts, state lost, slow |

**Bonus trick:** changing a key on purpose **resets** a component: `<ProfileForm key={userId} />` gives a fresh form state when the user changes.

### 🗣️ What to say
**30 sec:** "Keys tell React which item is which across renders, so it can match elements in a list by identity instead of position. They must be stable and unique among siblings, usually a database ID. With index as key, inserting, deleting, or reordering items makes React reuse the wrong component, so state like input values ends up on the wrong row, and it causes unnecessary re-renders."

**60 sec:** Add the delete-first-item example, random keys causing remounts, and the key-reset trick.

**Deep dive:** Reconciliation of children: without keys React compares by index (O(n)); with keys it builds a map of key → fiber to find moved items. Keys only need to be unique among **siblings**, not globally.

---

## 5.6 Controlled vs Uncontrolled Components — 🔴 P1

| | **Controlled** | **Uncontrolled** |
|---|---|---|
| Source of truth | React state | The DOM |
| Read value | From state | Via `ref` or `FormData` on submit |
| Every keystroke | `onChange` → `setState` → re-render | No re-render |
| Instant validation / formatting / conditional UI | ✅ easy | Harder |
| Performance with huge forms | More re-renders | ✅ fewer |
| Examples | Search box with live suggestions | File input (`<input type="file">` is always uncontrolled), simple forms, React Hook Form |

```jsx
// CONTROLLED
function Search() {
  const [q, setQ] = useState('');
  return <input value={q} onChange={e => setQ(e.target.value.trimStart())} />;
}

// UNCONTROLLED
function Signup() {
  const emailRef = useRef(null);
  function handleSubmit(e) {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(e.currentTarget));  // or emailRef.current.value
    register(data);
  }
  return (
    <form onSubmit={handleSubmit}>
      <input name="email" ref={emailRef} defaultValue="" />    {/* defaultValue, not value */}
      <button>Sign up</button>
    </form>
  );
}
```

> ⚠️ `value` without `onChange` → read-only input + warning. Switching from `value={undefined}` to a string → "uncontrolled to controlled" warning: initialize with `''`.

🗣️ **30 sec:** "In a controlled component, React state holds the input's value and updates it on every change, so the state is the single source of truth. Good for live validation or dependent UI. In an uncontrolled component, the DOM keeps the value and I read it with a ref or FormData when needed, which means fewer re-renders and less code. I use controlled inputs when the UI reacts to each keystroke, and uncontrolled or React Hook Form for large forms."

---

## 5.7 Rules of Hooks — 🔴 P1

1. **Only call hooks at the top level**: not inside conditions, loops, nested functions, or after early returns.
2. **Only call hooks from React function components or custom hooks.**

**Why:** React stores hook state in a **linked list per component, identified by call order**. On every render it walks the list in the same order: 1st `useState` call → slot 1, 2nd → slot 2. A conditional hook shifts the order and every hook after it reads the wrong slot.

```mermaid
flowchart LR
    subgraph R1["Render 1"]
        h1["useState('name') → slot 1"] --> h2["useState('age') → slot 2"] --> h3["useEffect → slot 3"]
    end
    subgraph R2["Render 2 (hook inside if, skipped)"]
        k2["useState('age') → reads slot 1 ❌ gets 'name'"] --> k3["useEffect → reads slot 2 ❌"]
    end
```

🗣️ **Say:** "Hooks must be called unconditionally at the top level of a component or custom hook, because React identifies each hook by its call order. Internally it's a list of hook slots per component; if a hook is skipped conditionally, every later hook reads the wrong slot. The ESLint plugin `eslint-plugin-react-hooks` enforces this."

---

## 5.8 `useState` — 🔴 P1

```jsx
const [count, setCount] = useState(0);                          // initial value used only on first render
const [filters, setFilters] = useState(() => readFromURL());    // lazy initializer: expensive init runs ONCE

// 1. State is a SNAPSHOT per render
function handleClick() {
  setCount(count + 1);
  setCount(count + 1);
  setCount(count + 1);         // count is the same snapshot value (0) each time → result: 1
  console.log(count);          // still 0 here — update applies on NEXT render
}

// 2. Functional updater: when next state depends on previous
function handleClickFixed() {
  setCount(c => c + 1);
  setCount(c => c + 1);
  setCount(c => c + 1);        // queued updaters → result: 3
}

// 3. Immutable updates for objects/arrays (React compares with Object.is)
setCart(prev => [...prev, newItem]);                                     // add
setCart(prev => prev.filter(i => i.id !== id));                          // remove
setCart(prev => prev.map(i => i.id === id ? { ...i, qty: i.qty + 1 } : i)); // update one
setUser(prev => ({ ...prev, address: { ...prev.address, city: 'Pune' } })); // nested

// ❌ Mutation: same reference → React bails out, no re-render
cart.push(newItem); setCart(cart);
```

### Internal working
- Calling `setX` **does not change** `x` immediately. It **enqueues an update** and **schedules a re-render**.
- **Batching (React 18+ automatic batching):** multiple `setState` calls in the same event, timeout, or promise are batched into **one** re-render.
- **Bail-out:** if the new value is `Object.is`-equal to the current one, React skips re-rendering that component.

### 🗣️ What to say
**30 sec:** "`useState` gives a component a piece of state that persists across renders, plus a setter. Calling the setter doesn't change the variable immediately; it schedules a re-render, and in that next render the hook returns the new value. When the new state depends on the old one, I use the functional updater, and I always update objects and arrays immutably because React compares by reference."

**60 sec:** "Each render sees a snapshot of state, so calling `setCount(count + 1)` three times in a handler only increments once; with `setCount(c => c + 1)` the updaters queue and it increments three times. Since React 18, updates are automatically batched, even inside promises and timeouts, so multiple setters cause one render. If I set the same value, `Object.is` says nothing changed and React bails out. For expensive initial values I pass a function, so it only runs on mount."

**Deep dive:** Hooks live on the component's fiber as a linked list; each `useState` hook has an update queue; setState enqueues an update with a priority lane and schedules work on the root; during render React processes the queue to compute the new state. That's also why "state updates are async" is slightly imprecise: they're *deferred to the next render*, not asynchronous in the promise sense. `flushSync` forces a synchronous flush if you really need to read the DOM right after.

### ↪️ Follow-ups
- **Q: Why doesn't `console.log(state)` after `setState` show the new value?** The current render's `state` is a constant; the new value appears in the next render's closure.
- **Q: When does React skip re-render after setState?** When the value is `Object.is`-equal to the current state.
- **Q: `useState` vs `useRef` for storing a value?** State triggers re-render on change; ref doesn't. Use ref for values not shown in UI (timer IDs, previous values).

---

## 5.9 `useEffect` — 🔴 P1 (THE most important hook for interviews)

### Visual: where effects run in the component lifecycle

```mermaid
flowchart LR
    M["MOUNT<br/>render → commit to DOM → browser paints"] --> E1["run effect<br/>(setup)"]
    E1 --> U["UPDATE: deps changed<br/>render → commit → paint"]
    U --> C1["run PREVIOUS effect's cleanup<br/>(with OLD values)"]
    C1 --> E2["run effect again<br/>(with NEW values)"]
    E2 --> U
    E2 --> UN["UNMOUNT"]
    UN --> C2["run final cleanup"]
```

### Concept
`useEffect` lets you **synchronize a component with an external system**: network, browser APIs, timers, subscriptions, third-party widgets. React renders must be pure (no side effects), so side effects go in effects, which run **after** React commits changes to the DOM (and usually after the browser paints).

```jsx
useEffect(() => {
  // SETUP: runs after render is committed
  return () => {
    // CLEANUP: runs before the next effect run, and on unmount
  };
}, [dep1, dep2]);   // DEPENDENCY ARRAY
```

### Dependency array: the 3 cases

| Form | Runs after | Lifecycle equivalent | Use for |
|---|---|---|---|
| `useEffect(fn)` (no array) | **Every** render | componentDidMount + componentDidUpdate (every update) | Rare; sync something with every render |
| `useEffect(fn, [])` (empty) | **Once**, after first render (mount); cleanup on unmount | componentDidMount / componentWillUnmount | Subscriptions, one-time setup (but in dev Strict Mode it runs mount→unmount→mount) |
| `useEffect(fn, [a, b])` | Mount + whenever `a` or `b` change (`Object.is` comparison) | componentDidUpdate with a condition | Fetch when `productId` changes |

### Cleanup functions: why and when

```jsx
// Subscriptions / listeners
useEffect(() => {
  const onResize = () => setWidth(window.innerWidth);
  window.addEventListener('resize', onResize);
  return () => window.removeEventListener('resize', onResize);   // avoid leaks / duplicates
}, []);

// Timers
useEffect(() => {
  const id = setInterval(() => setSeconds(s => s + 1), 1000);   // functional update avoids stale state
  return () => clearInterval(id);
}, []);

// WebSocket per chat room: cleanup runs with the OLD roomId before connecting to the new one
useEffect(() => {
  const conn = createConnection(roomId);
  conn.connect();
  return () => conn.disconnect();
}, [roomId]);
```

**Order when `roomId` changes from 'general' → 'random':** render with 'random' → commit → **cleanup('general')** → **setup('random')**.

### API calls in useEffect + race conditions + cancellation

**The race condition:** user clicks product 1 then quickly product 2. Request 1 is slow and returns *after* request 2 → the page shows product 1's data for product 2. 💥

```mermaid
sequenceDiagram
    participant U as User
    participant C as Component
    participant API as Server
    U->>C: select product 1
    C->>API: GET /products/1 (slow)
    U->>C: select product 2
    C->>API: GET /products/2 (fast)
    API-->>C: product 2 data, setProduct(p2)
    API-->>C: product 1 data arrives LATE, setProduct(p1) ❌ wrong product shown
    Note over C: Fix: the cleanup aborts request 1 or ignores its result
```

```jsx
function ProductDetails({ productId }) {
  const [product, setProduct] = useState(null);
  const [status, setStatus] = useState('idle');     // 'idle' | 'loading' | 'success' | 'error'
  const [error, setError] = useState(null);

  useEffect(() => {
    const controller = new AbortController();        // 1. one controller per effect run
    setStatus('loading');
    setError(null);

    (async () => {                                   // 2. effect fn itself can't be async (must return cleanup or nothing)
      try {
        const res = await fetch(`/api/products/${productId}`, { signal: controller.signal });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        setProduct(data);
        setStatus('success');
      } catch (err) {
        if (err.name === 'AbortError') return;       // 3. aborted on purpose → ignore
        setError(err);
        setStatus('error');
      }
    })();

    return () => controller.abort();                 // 4. productId changed or unmounted → cancel stale request
  }, [productId]);                                   // 5. re-run when productId changes

  if (status === 'loading') return <Spinner />;
  if (status === 'error')   return <p role="alert">{error.message}</p>;
  if (!product)             return null;
  return <h1>{product.name}</h1>;
}
```

Alternative to aborting: an `ignore` flag (`let ignore = false; … if (!ignore) setProduct(data); return () => { ignore = true; }`): it ignores the stale response but doesn't cancel the network request.

> **Production note:** for real apps I'd use **TanStack Query** (React Query), SWR, or a framework loader. They handle caching, deduplication, race conditions, retries, background refetching and loading/error state. Hand-written `useEffect` fetching is fine for interviews and small apps.

### Stale closures

```jsx
function Timer() {
  const [count, setCount] = useState(0);
  useEffect(() => {
    const id = setInterval(() => {
      setCount(count + 1);   // ❌ `count` captured from the FIRST render = 0 forever → stuck at 1
    }, 1000);
    return () => clearInterval(id);
  }, []);                    // empty deps → the closure never refreshes
}
```

**Why:** each render creates new functions that close over *that render's* state. An effect that runs once keeps the closure from render 1.

**Fixes:**
1. Functional updater: `setCount(c => c + 1)` (best here; no need to read `count`).
2. Add `count` to deps (interval is re-created every second: works but churns).
3. Keep the latest value in a ref: `countRef.current = count` and read the ref inside.
4. React 19.2+: `useEffectEvent` for "read latest props/state without re-triggering the effect".

### Infinite re-render problems

| Cause | Example | Fix |
|---|---|---|
| Setting state in effect with no deps | `useEffect(() => setX(x + 1))` | Add deps / remove effect |
| Object/array/function dep recreated every render | `useEffect(() => {...}, [{ page }])` or `[options]` where `options = {}` inline | Depend on primitives (`page`), `useMemo`/`useCallback`, or move the object inside the effect |
| Effect sets state that's also its dep | `useEffect(() => setData([...data, x]), [data])` | Functional update + remove from deps |
| Setting state **during render** | `setCount(1)` in component body | Move to event handler / effect |

### You might not need an effect
- **Derived data** → compute during render (`const fullName = first + ' ' + last`).
- **Responding to a user event** (submit, click) → do it in the **event handler**, not an effect watching a flag.
- **Resetting state on prop change** → use `key`.
- Effects are for **synchronizing with external systems**.

### `useEffect` vs `useLayoutEffect`

| | `useEffect` | `useLayoutEffect` |
|---|---|---|
| Timing | After commit, usually **after paint** (non-blocking) | After DOM mutations, **before paint** (blocks paint) |
| Use for | Data fetching, subscriptions, logging | Measuring DOM (tooltip position) and synchronously re-adjusting to avoid flicker |

### ⚠️ Mistakes
- Making the effect callback `async` directly (`useEffect(async () => …)`): it returns a promise, but React expects a cleanup function or nothing.
- Missing deps (lint warns): stale values. Lying to the dependency array is the #1 effect bug.
- No cleanup for subscriptions/timers: leaks, duplicate listeners, "setState on unmounted component".
- Using effects to chain state updates (`useEffect` that sets B when A changes): extra renders, hard to follow.

### 🗣️ What to say
**30 sec:** "`useEffect` synchronizes a component with something outside React, like an API, a subscription, or a timer. It runs after React commits the render. The dependency array controls when it re-runs: no array means after every render, an empty array means once on mount, and a list means whenever those values change. The function I return is the cleanup: it runs before the effect re-runs and on unmount, which is where I remove listeners, clear timers, or abort requests."

**60 sec:** "For data fetching, I fetch in an effect keyed on the ID, track loading and error state, and return a cleanup that aborts the request with an AbortController. That prevents a race condition where an older, slower response overwrites newer data. Two classic bugs I watch for: stale closures, where an effect with empty deps keeps reading the first render's state, which I fix with functional updates or correct deps; and infinite loops, from setting state that is also a dependency or from object dependencies recreated every render. Also, not everything belongs in an effect: derived values are computed during render, and user actions are handled in event handlers. In production I'd usually use TanStack Query for server state."

**Deep dive:** "Conceptually, effects run in the commit phase: React first renders, which must be pure, then commits DOM changes, then runs layout effects synchronously, then the browser paints, and passive effects run afterwards. Cleanup of the previous run happens right before the next setup, using the old closure, so it disconnects exactly what was connected. In development, Strict Mode mounts, unmounts, and remounts each component once to surface missing cleanup, which is why people see effects run twice. That's intentional and only in dev. Dependencies are compared with `Object.is`, so objects or functions created during render are always 'new'. I either move them inside the effect, memoize them, or depend on primitive fields."

### ↪️ Follow-ups
- **Q: Why does my effect run twice in development?** React 18+ Strict Mode deliberately mounts → unmounts → remounts to verify your cleanup is correct. Not in production. Don't "fix" it with a ref flag; write proper cleanup.
- **Q: How do you fetch on mount only?** `useEffect(fn, [])`. But if the fetch depends on props, include them; better yet use a data library.
- **Q: What if a component unmounts before fetch completes?** Abort it in cleanup. (React 18 removed the "setState on unmounted" warning, but you still want to avoid wasted work and races.)
- **Q: How would you run code only on updates, not mount?** Use a ref flag `isFirstRender`. Rarely needed; usually a sign the logic belongs in an event handler.

### ⚡ Revision
Effects = sync with external systems, after commit. `[]` once, `[deps]` on change, none = every render. Cleanup before re-run + unmount. Abort fetches (race conditions). Stale closure → functional update/correct deps. Don't derive state in effects.

---

## 5.10 `useContext` — 🔴 P1 / 🟡 P2

### Visual: prop drilling vs context

```mermaid
flowchart TB
    subgraph Drilling["❌ Prop drilling"]
        A1["App (user)"] -->|user| B1["Layout"] -->|user| C1["Sidebar"] -->|user| D1["Avatar uses user"]
    end
    subgraph Ctx["✅ Context"]
        P["AuthContext.Provider value={user}"] --> B2["Layout"] --> C2["Sidebar"] --> D2["Avatar: useContext(AuthContext)"]
        P -. "direct access" .-> D2
    end
```

```jsx
// 1. Create
const ThemeContext = createContext('light');            // default if no provider above

// 2. Provide (React 19: <ThemeContext value={...}> works too)
function App() {
  const [theme, setTheme] = useState('light');
  const value = useMemo(() => ({ theme, setTheme }), [theme]); // stable object → fewer consumer re-renders
  return <ThemeContext.Provider value={value}><Page /></ThemeContext.Provider>;
}

// 3. Consume anywhere below
function ThemeToggle() {
  const { theme, setTheme } = useContext(ThemeContext);
  return <button onClick={() => setTheme(t => t === 'light' ? 'dark' : 'light')}>{theme}</button>;
}
```

**Re-render behaviour:** when the Provider's `value` changes (by `Object.is`), **every component that consumes that context re-renders**, even if it only uses a part of the value, and `React.memo` doesn't stop it. So: split contexts by concern (`AuthContext`, `ThemeContext`, `CartContext`), memoize the value, keep fast-changing data out of broad contexts.

🗣️ **30 sec:** "Context lets me pass data through the component tree without prop drilling. I create a context, wrap a subtree in its Provider with a value, and any descendant reads it with `useContext`. It's ideal for app-wide, low-frequency data like the logged-in user, theme, or locale."

🗣️ **60 sec:** "The caveat is performance: whenever the provider's value changes, every consumer re-renders, even if it uses an unrelated part of the value. So I memoize the value object, split contexts by concern, and don't put rapidly changing state, like form input or cursor position, into a shared context. Context is a dependency-injection mechanism, not a state manager. For complex, frequently updated global state I'd use Redux Toolkit or Zustand, which let components subscribe to slices."

---

## 5.11 `useRef` — 🟡 P2

```jsx
// 1. Access DOM nodes
function SearchBar() {
  const inputRef = useRef(null);
  useEffect(() => { inputRef.current.focus(); }, []);   // autofocus on mount
  return <input ref={inputRef} />;
}

// 2. Mutable value that persists across renders WITHOUT causing re-renders
function Stopwatch() {
  const intervalRef = useRef(null);                     // timer id isn't UI → ref, not state
  const start = () => { intervalRef.current = setInterval(tick, 1000); };
  const stop  = () => clearInterval(intervalRef.current);
}

// 3. Previous value
function usePrevious(value) {
  const ref = useRef();
  useEffect(() => { ref.current = value; }, [value]);
  return ref.current;                                   // value from the previous render
}
```

| | `useState` | `useRef` |
|---|---|---|
| Persists across renders | ✅ | ✅ |
| Changing it re-renders | ✅ | ❌ |
| Update visible | Next render | Immediately (`.current`) |
| Use for | Data shown in UI | DOM nodes, timer IDs, latest-value holders, instance variables |

> Don't read/write `ref.current` during rendering (except lazy init): it makes rendering impure. React 19: `ref` is a regular prop for function components (no more `forwardRef`).

🗣️ **Say:** "`useRef` returns a mutable object whose `.current` persists for the component's lifetime. Changing it doesn't trigger a re-render. I use it for two things: referencing DOM nodes, for focus, scrolling, or measuring, and storing values that aren't part of the UI, like timer IDs or the latest value of a prop for use inside a long-lived callback."

---

## 5.12 `useMemo` and `useCallback` — 🟡 P2

### Visual: why referential stability matters

```mermaid
flowchart LR
    P["Parent re-renders"] --> F1["const onAdd = () => {...}<br/>NEW function every render"]
    F1 --> M["React.memo(Child)<br/>compares props: old onAdd !== new onAdd"]
    M --> RR["Child re-renders anyway ❌"]
    P --> F2["const onAdd = useCallback(fn, [deps])<br/>SAME function if deps unchanged"]
    F2 --> M2["React.memo(Child): props equal"]
    M2 --> SK["Child skips render ✅"]
```

```jsx
function ProductList({ products, query }) {
  // useMemo: cache a COMPUTED VALUE between renders
  const visible = useMemo(
    () => products.filter(p => p.name.toLowerCase().includes(query.toLowerCase()))
                  .sort((a, b) => a.price - b.price),
    [products, query]                       // recompute only when these change
  );

  // useCallback: cache a FUNCTION reference between renders
  const handleAdd = useCallback((id) => {
    addToCart(id);
  }, [addToCart]);

  return visible.map(p => <ProductRow key={p.id} product={p} onAdd={handleAdd} />);
}
const ProductRow = React.memo(function ProductRow({ product, onAdd }) { /* ... */ });
```

`useCallback(fn, deps)` ≡ `useMemo(() => fn, deps)`.

**When to use them:**
1. Expensive computation (filtering/sorting thousands of rows, heavy derivations).
2. Passing objects/functions to a **`React.memo`** child (otherwise memo is useless).
3. Values used as **dependencies** of other hooks (`useEffect`) to avoid re-running effects.
4. Context provider values.

**When NOT to:** cheap calculations; functions passed to plain DOM elements (`<button onClick>`); everywhere "just in case". Memoization has a cost (memory + dependency comparison + code complexity). Measure with the React DevTools Profiler first.

> **React Compiler** (stable since late 2025) auto-memoizes components and values at build time, so new codebases using it need far fewer manual `useMemo`/`useCallback`. Interviewers still expect you to understand them.

🗣️ **30 sec:** "`useMemo` caches the result of a computation and `useCallback` caches a function reference, both recomputed only when their dependencies change. I use `useMemo` for expensive derived data like filtering and sorting large lists, and `useCallback` mainly when passing callbacks to memoized children or using functions as effect dependencies, because otherwise a new function every render breaks `React.memo` or re-triggers the effect."

🗣️ **60 sec:** Add: "They're optimizations, not semantics. React may discard the cache, and they have overhead, so I don't wrap everything; I profile first. With the React Compiler, much of this becomes automatic." Mention that `useMemo` without `React.memo` on the child doesn't prevent child re-renders.

---

## 5.13 `useReducer` — 🟡 P2

```jsx
const initialState = { items: [], coupon: null };

function cartReducer(state, action) {           // pure: (state, action) => newState
  switch (action.type) {
    case 'added': {
      const existing = state.items.find(i => i.id === action.item.id);
      return {
        ...state,
        items: existing
          ? state.items.map(i => i.id === action.item.id ? { ...i, qty: i.qty + 1 } : i)
          : [...state.items, { ...action.item, qty: 1 }],
      };
    }
    case 'removed':
      return { ...state, items: state.items.filter(i => i.id !== action.id) };
    case 'couponApplied':
      return { ...state, coupon: action.code };
    default:
      throw new Error(`Unknown action: ${action.type}`);
  }
}

function Cart() {
  const [state, dispatch] = useReducer(cartReducer, initialState);
  return <button onClick={() => dispatch({ type: 'added', item: product })}>Add</button>;
}
```

| `useState` | `useReducer` |
|---|---|
| Simple, independent values | Complex state with many related fields / transitions |
| Logic inside handlers | Logic centralized in a pure, **testable** reducer |
| | Next state depends on previous in many ways; `dispatch` is stable (great to pass down / with context) |

🗣️ **Say:** "`useReducer` manages state through a pure reducer function: components dispatch actions describing what happened, and the reducer computes the next state. I switch from useState to useReducer when state has multiple related fields or many update types, like a cart or a multi-step form, because the update logic is centralized and easy to unit test. It's the same pattern Redux uses, just local to a component. Combined with context, it gives a lightweight global store."

---

## 5.14 Custom Hooks — 🟡 P2 (often 🔴 as a "write a hook" exercise)

A **custom hook** is a function starting with `use` that calls other hooks, used to **reuse stateful logic** (not UI). Each component calling it gets **its own independent state**.

```jsx
// useDebounce: debounce a VALUE
function useDebounce(value, delay = 300) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(id);              // value changed before delay → cancel
  }, [value, delay]);
  return debounced;
}

// useFetch: generic data fetching with cancellation
function useFetch(url) {
  const [state, setState] = useState({ data: null, error: null, loading: true });
  useEffect(() => {
    if (!url) return;
    const controller = new AbortController();
    setState(s => ({ ...s, loading: true, error: null }));
    fetch(url, { signal: controller.signal })
      .then(res => { if (!res.ok) throw new Error(`HTTP ${res.status}`); return res.json(); })
      .then(data => setState({ data, error: null, loading: false }))
      .catch(error => { if (error.name !== 'AbortError') setState({ data: null, error, loading: false }); });
    return () => controller.abort();
  }, [url]);
  return state;
}

// useLocalStorage
function useLocalStorage(key, initial) {
  const [value, setValue] = useState(() => {
    try { const v = localStorage.getItem(key); return v !== null ? JSON.parse(v) : initial; }
    catch { return initial; }
  });
  useEffect(() => { localStorage.setItem(key, JSON.stringify(value)); }, [key, value]);
  return [value, setValue];
}

// Usage: Amazon-style search suggestions
function SearchBox() {
  const [q, setQ] = useState('');
  const debouncedQ = useDebounce(q, 300);
  const { data, loading } = useFetch(debouncedQ ? `/api/suggest?q=${encodeURIComponent(debouncedQ)}` : null);
  return (<>
    <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search products" />
    {loading ? <Spinner /> : data?.map(s => <div key={s.id}>{s.name}</div>)}
  </>);
}
```

🗣️ **30 sec:** "A custom hook is a function whose name starts with `use` and that calls other hooks, letting me extract and reuse stateful logic across components: things like `useDebounce`, `useFetch`, `useAuth`. It shares logic, not state: each component that calls it gets its own state."

🗣️ **60 sec:** Walk through `useDebounce` + `useFetch` composing into a search box, and note custom hooks replaced older patterns like HOCs and render props for logic reuse, with less nesting.

---

## ⚡ React Fundamentals & Hooks Quick Revision
- `UI = f(state)`, declarative. JSX → `jsx()` calls → plain objects (elements).
- Props: read-only inputs from parent. State: owned, setter → re-render. Data down, callbacks up. Derive, don't duplicate.
- Keys: stable unique IDs; index breaks state on reorder/delete; change key to reset.
- Controlled = state is truth; uncontrolled = DOM is truth (refs/FormData).
- Hooks: top level only (call-order linked list).
- `useState`: snapshot per render; functional updater; immutable updates; auto-batching; `Object.is` bail-out.
- `useEffect`: after commit; deps rules; cleanup before re-run/unmount; AbortController for races; stale closures; avoid unnecessary effects; Strict Mode double-run in dev.
- `useContext`: avoids drilling; all consumers re-render on value change: memoize + split.
- `useRef`: DOM + mutable value, no re-render.
- `useMemo` value / `useCallback` function: for expensive work + memoized children + deps. Profile first. React Compiler automates it.
- `useReducer`: complex related state, pure testable reducer, stable `dispatch`.
- Custom hooks: reuse logic, not state.
