# Module 2B · Advanced React

> Must-know here: **how React renders/re-renders**, **Virtual DOM + reconciliation**, **Context vs Redux**, **memo**, **lazy/Suspense**, **SSR vs CSR**. The complete data-fetching app is at the end (§6.15).

---

## 6.1 How React Renders and Updates the UI — 🔴 P1

### Visual: the three phases (Trigger → Render → Commit)

```mermaid
flowchart LR
    T["① TRIGGER<br/>• initial createRoot().render()<br/>• setState / dispatch<br/>• parent re-render<br/>• context value change"] --> R["② RENDER (pure, may be interrupted)<br/>React CALLS your components<br/>→ new React element tree<br/>→ reconcile (diff) vs previous fiber tree<br/>→ list of DOM changes"]
    R --> C["③ COMMIT (synchronous)<br/>apply DOM mutations<br/>attach refs<br/>run useLayoutEffect"]
    C --> P["Browser paints"]
    P --> E["run useEffect (passive effects)"]
```

### Visual: parent → children → props → state update → re-render

```mermaid
sequenceDiagram
    participant U as User
    participant App as App (state: cart)
    participant List as ProductList
    participant Card as ProductCard
    participant Badge as CartBadge
    U->>Card: clicks Add to cart
    Card->>App: onAdd(product) callback prop
    App->>App: setCart([...cart, product]) schedules re-render
    App->>App: RENDER: App() runs again with new cart
    App->>List: re-renders (child of App) unless memoized with same props
    App->>Badge: re-renders with new count prop
    Note over App,Badge: RECONCILE: diff old vs new element trees
    App->>U: COMMIT: only the badge text node and cart DOM change
```

**"Rendering" in React means calling your component function**, not touching the DOM. A component can render without any DOM change if the output is the same.

---

## 6.2 When does a component re-render? — 🔴 P1

A component re-renders when:
1. **Its own state changes** (`useState`/`useReducer` setter with a new value).
2. **Its parent re-renders**, by default **all children re-render** recursively, *whether or not their props changed*.
3. **A context it consumes changes.**
4. (A custom hook it uses has state that changed: same as #1.)

**Not** a trigger by itself: "props changed". Props only change *because* the parent re-rendered. Mutating a prop object or ref changes nothing.

```mermaid
flowchart TB
    A["App ← setState here"] --> B["Header (re-renders)"]
    A --> C["ProductList (re-renders)"]
    C --> D["ProductCard ×100 (all re-render)"]
    A --> M["React.memo(Footer)<br/>props unchanged → SKIPPED"]
```

**How to reduce unnecessary re-renders (in order of preference):**
1. **Move state down**: colocate state in the smallest component that needs it.
2. **Lift content up / pass children**: `<Layout>{children}</Layout>`: children elements created by the grandparent don't re-render when `Layout`'s state changes.
3. `React.memo` + stable props (`useCallback`/`useMemo`).
4. Split contexts; use selector-based stores (Redux/Zustand) for global state.

🗣️ **30 sec:** "A component re-renders when its state changes, when its parent re-renders, or when a context it uses changes. By default, when a parent re-renders, all its children re-render too, even with identical props. Re-rendering just means calling the function again; React only touches the DOM where the output actually differs."

🗣️ **60 sec:** "Most of the time re-renders are cheap and fine. When profiling shows a problem, I first restructure: move state closer to where it's used, or pass components as children so they're not re-created. Then I use `React.memo` with stable props via `useCallback`/`useMemo`. For global state, I prefer stores with selectors so a component only re-renders when its slice changes."

---

## 6.3 Virtual DOM — 🔴 P1

### Visual

```mermaid
flowchart LR
    S["State change"] --> NV["New Virtual DOM tree<br/>(plain JS objects from components)"]
    OV["Previous Virtual DOM tree"] --> D{"DIFF<br/>(reconciliation)"}
    NV --> D
    D --> P["Patch list<br/>e.g. update text of span#count,<br/>insert one li"]
    P --> RD["Real DOM<br/>(minimal mutations, batched)"]
```

**Concept:** the Virtual DOM is a lightweight **JavaScript object representation of the UI** (the tree of React elements your components return). On update React builds a new tree, **compares** it with the previous one, and applies only the **differences** to the real DOM.

**Why it exists:** not because "the DOM is slow" in general, but because:
1. **Developer experience:** you write declarative "re-render everything" code; React figures out minimal updates. You get the simplicity of re-rendering with acceptable performance.
2. **Batching:** many state changes → one DOM commit.
3. **Abstraction over platforms:** the same model renders to DOM, native mobile (React Native), canvas, PDFs.

**Honest trade-off:** VDOM adds overhead (creating objects + diffing). Hand-optimized DOM code or compile-time frameworks (Svelte, Solid with fine-grained signals) can be faster. React's bet is "fast enough by default, much simpler code".

🗣️ **30 sec:** "The virtual DOM is a JavaScript object tree describing what the UI should look like. When state changes, React creates a new tree, diffs it against the previous one, and applies only the necessary changes to the real DOM, batched together. It lets me write code as if I re-render the whole UI on every change, while React keeps actual DOM work minimal."

🗣️ **60 sec:** Add: "The real benefit isn't that the DOM is slow; it's that it decouples *describing* the UI from *updating* it. That enables batching, renderer independence like React Native, and concurrent rendering where React can prepare a new tree without touching the screen. It does add overhead, which is why fine-grained frameworks like Solid skip the VDOM, but for most apps it's a great trade-off."

---

## 6.4 Reconciliation (the diffing algorithm) — 🔴 P1

A general tree diff is O(n³). React uses **heuristics** to make it **O(n)**:

| Rule | What React does | Consequence |
|---|---|---|
| **1. Different element type** (`<div>` → `<span>`, `<ProductCard>` → `<SkeletonCard>`) | Tear down the old subtree completely (unmount, destroy DOM + state), build new | State is lost when you swap component types at the same position |
| **2. Same DOM element type** | Keep the DOM node, update only changed attributes/styles | Cheap |
| **3. Same component type** | Keep the instance (state preserved), re-render with new props | State persists across renders |
| **4. Lists of children** | Match children by **key**; without keys, by index | Why keys must be stable |

```jsx
// Gotcha from rule 1: defining a component INSIDE another component
function Parent() {
  const Child = () => <input />;   // ❌ new function = new component TYPE every render
  return <Child />;                // → unmounts/remounts every render, input loses focus & value
}
// ✅ Define components at module top level.

// State is tied to POSITION in the tree + type:
{isLoggedIn ? <Form key="login" /> : <Form key="signup" />}  // different keys → separate state
```

🗣️ **30 sec:** "Reconciliation is how React compares the new element tree with the previous one to decide what to change. It uses two heuristics to make it linear time: elements of different types produce completely different trees, so React replaces that subtree; and for lists, keys identify which child is which. Same type at the same position means React keeps the instance and its state, and just updates props."

🗣️ **60 sec:** Add the inner-component gotcha (remount every render, focus lost), that state is associated with position + type + key, and using keys to deliberately reset state.

**Deep dive:** React compares fibers top-down; for children it does a first pass by index while keys match, then puts remaining old children in a map keyed by key to detect moves; moved nodes are marked for placement in the commit phase.

---

## 6.5 React Fiber (conceptual) — 🔵 P3

```mermaid
flowchart LR
    subgraph Old["Before Fiber (Stack reconciler, React ≤15)"]
        O1["Recursive render of whole tree<br/>CANNOT pause → long tasks block input"]
    end
    subgraph New["Fiber (React 16+)"]
        F1["Tree of fiber nodes<br/>(one per component/element)"] --> F2["Work split into units<br/>(one fiber = one unit)"]
        F2 --> F3["Render phase is INTERRUPTIBLE:<br/>pause, prioritize urgent updates, resume"]
        F3 --> F4["Commit phase is SYNCHRONOUS:<br/>apply all DOM changes at once"]
    end
```

- A **fiber** is a JS object per component instance holding: type, props, state (hooks list), effects, and pointers (`child`, `sibling`, `return`) forming a linked tree that can be traversed iteratively (so work can pause).
- **Double buffering:** a `current` tree (on screen) and a `workInProgress` tree (being built). On commit, they swap.
- **Priorities ("lanes"):** urgent updates (typing, clicks) can interrupt non-urgent ones (rendering a big filtered list). This powers **concurrent features**: `useTransition`, `useDeferredValue`, Suspense, streaming SSR.

```jsx
const [isPending, startTransition] = useTransition();
function onChange(e) {
  setQuery(e.target.value);                       // urgent: input stays responsive
  startTransition(() => setFilter(e.target.value)); // non-urgent: big list can be interrupted
}
```

🗣️ **Say:** "Fiber is React's reconciliation engine since React 16. It represents the tree as linked fiber nodes so rendering can be split into small units of work that can be paused, prioritized, and resumed, instead of one uninterruptible recursive pass. The render phase is interruptible and pure; the commit phase applies DOM changes synchronously. This is what enables concurrent features like `useTransition`, where typing stays responsive while a heavy list re-renders in the background."

---

## 6.6 `React.memo` — 🟡 P2

```jsx
const ProductCard = React.memo(function ProductCard({ product, onAdd }) {
  return <div>{product.name}<button onClick={() => onAdd(product.id)}>Add</button></div>;
});
// Re-renders only if a prop changes by shallow comparison (Object.is per prop).
// Custom comparator (rare): React.memo(Comp, (prev, next) => prev.product.id === next.product.id)
```

**It's useless if:** the parent passes new object/array/function props each render (`style={{}}`, `onAdd={() => ...}`), unless stabilized with `useMemo`/`useCallback`; or the component consumes a context that changed; or it has its own changing state.

| Tool | Memoizes | Prevents |
|---|---|---|
| `React.memo(Component)` | Component's rendered output | Re-render when props are shallow-equal |
| `useMemo(fn, deps)` | A computed value | Recomputing + new object references |
| `useCallback(fn, deps)` | A function reference | New function references |

🗣️ **Say:** "`React.memo` wraps a component so it skips re-rendering when its props are shallowly equal to last time. It only works if the props are referentially stable, so it usually goes together with `useCallback` and `useMemo` in the parent. I use it for expensive components rendered often with the same props, like rows in a large list, after confirming with the Profiler."

---

## 6.7 Code Splitting, Lazy Loading & Suspense — 🟡 P2

### Visual

```mermaid
flowchart LR
    subgraph Before["Without splitting"]
        B1["main.js 2.1 MB<br/>(home + admin + charts + checkout)"]
    end
    subgraph After["With route-based splitting"]
        A1["main.js 180 KB (home)"]
        A2["admin.[hash].js — loaded when visiting /admin"]
        A3["checkout.[hash].js — loaded on /checkout"]
        A4["charts.[hash].js — loaded when chart is shown"]
    end
    Before --> After
```

```jsx
import { lazy, Suspense } from 'react';

// Dynamic import() → bundler (Vite/webpack) creates a separate chunk
const AdminDashboard = lazy(() => import('./pages/AdminDashboard'));
const Checkout       = lazy(() => import('./pages/Checkout'));

function AppRoutes() {
  return (
    <Suspense fallback={<PageSkeleton />}>     {/* shown while the chunk downloads */}
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/checkout" element={<Checkout />} />
        <Route path="/admin/*" element={<AdminDashboard />} />
      </Routes>
    </Suspense>
  );
}

// Prefetch on hover so the click feels instant
<Link to="/checkout" onMouseEnter={() => import('./pages/Checkout')}>Checkout</Link>
```

- **Code splitting:** break the bundle into chunks loaded on demand → smaller initial JS → faster load and Time to Interactive.
- **`React.lazy`:** renders a dynamically imported component (must be a default export).
- **`Suspense`:** shows a fallback while children are "not ready" (lazy code loading, and with supporting libraries/frameworks, data loading). Nested Suspense boundaries let parts of the page load independently.
- Where to split: **routes** first, then heavy rarely used widgets (charts, rich text editors, maps, modals).

🗣️ **30 sec:** "Code splitting breaks the JavaScript bundle into smaller chunks loaded on demand, so users download only what they need. In React, I use `React.lazy` with dynamic `import()`, which the bundler turns into a separate chunk, and wrap it in `Suspense` to show a fallback while it loads. I split by route first, then heavy components like charts or editors."

🗣️ **60 sec:** Add: prefetch on hover/viewport, granularity trade-off (too many tiny chunks → request waterfalls), combine with an error boundary for chunk-load failures (e.g. after a new deploy removed old hashed files), and that Suspense also coordinates data loading in frameworks like Next.js and with the React 19 `use()` hook.

---

## 6.8 Error Boundaries — 🟡 P2

```jsx
// Must be a class component (no hook equivalent yet), or use the `react-error-boundary` package
class ErrorBoundary extends React.Component {
  state = { hasError: false };
  static getDerivedStateFromError() { return { hasError: true }; }     // render fallback
  componentDidCatch(error, info) { reportToSentry(error, info.componentStack); } // log
  render() { return this.state.hasError ? this.props.fallback : this.props.children; }
}

<ErrorBoundary fallback={<p>Reviews failed to load.</p>}>
  <Reviews productId={id} />          {/* a crash here doesn't blank the whole product page */}
</ErrorBoundary>
```

| Caught ✅ | NOT caught ❌ (use try/catch or state) |
|---|---|
| Errors during **rendering**, lifecycle methods, constructors of children | **Event handlers** |
| Lazy-loaded chunk failures | Async code (`setTimeout`, promise callbacks) unless rethrown in render |
| | Server-side rendering errors |
| | Errors in the boundary itself |

Without a boundary, an error during render **unmounts the entire React tree** (blank page).

🗣️ **Say:** "Error boundaries catch errors thrown while rendering their child tree and show a fallback UI instead of unmounting the whole app. They're still class components using `getDerivedStateFromError` and `componentDidCatch`, or I use the `react-error-boundary` library. They don't catch errors in event handlers or async code, which I handle with try/catch. I place them around routes and around independent widgets, like a reviews section, so one failure doesn't take down the page, and I report errors to a tool like Sentry."

---

## 6.9 Context API vs Redux — 🔴 P1

### Visual

```mermaid
flowchart TB
    subgraph Context["Context API"]
        CP["Provider value={...}"] -->|"value changes"| CC1["Consumer A re-renders"]
        CP --> CC2["Consumer B re-renders (even if it uses another field)"]
    end
    subgraph Redux["Redux Toolkit"]
        ST["Single Store"] --> SEL1["useSelector(s => s.cart.count)<br/>re-renders ONLY if count changes"]
        ST --> SEL2["useSelector(s => s.user.name)"]
        ACT["dispatch(action)"] --> RED["Reducers (pure)"] --> ST
        MW["Middleware: thunks, logging,<br/>RTK Query cache"] --- ACT
    end
```

| | Context API (+ useState/useReducer) | Redux Toolkit |
|---|---|---|
| What it is | Dependency injection: pass a value down the tree | State management library: predictable global store |
| Built-in | ✅ | ❌ (~12KB) |
| Re-render granularity | All consumers on any value change | **Selector-based**: only components whose selected slice changed |
| DevTools | React DevTools only | ✅ Redux DevTools: action log, time-travel |
| Middleware / side effects | ❌ DIY | ✅ thunks, listeners, RTK Query |
| Boilerplate | Minimal | Low with RTK (high in old-style Redux) |
| Best for | Low-frequency global data: auth user, theme, locale, feature flags | Large apps, frequently updated shared state, complex update logic, many devs |

**Also consider:** **Zustand** (tiny store with selectors, minimal boilerplate), **Jotai** (atoms), and most importantly **TanStack Query** for *server state*: much of what people once put in Redux (API data) belongs in a server-cache library.

### 🗣️ What to say
**30 sec:** "Context is a way to pass values down the tree without prop drilling. It's not really a state manager, and every consumer re-renders when the value changes. Redux Toolkit is a dedicated store with actions, pure reducers, middleware, and DevTools, and components subscribe with selectors so they only re-render when their slice changes. I use Context for low-frequency data like auth or theme, and Redux Toolkit or Zustand when global state is large, frequently updated, or has complex logic."

**60 sec:** "I'd also separate client state from server state. Things fetched from the API, like products and orders, are really a cache of server data, so I'd use TanStack Query or RTK Query to handle caching, refetching, and invalidation. That usually leaves very little true global client state, maybe auth, theme, and cart UI, which Context or Zustand handle well. Redux shines when many components read and write shared state, and when its predictability and DevTools matter, like in a large team."

**Deep dive:** Explain why Context re-renders everything (it propagates by value identity; no selector support built in), how Redux's `useSelector` uses `useSyncExternalStore` to subscribe and compares selected values, and the "split contexts + memoized value" mitigation.

### ↪️ Follow-ups
- **Q: Can Context + useReducer replace Redux?** For small/medium apps, yes. You lose selector granularity, middleware, DevTools time travel and established patterns.
- **Q: How would you avoid re-rendering all consumers?** Split contexts; separate state and dispatch contexts (dispatch is stable); memoize the value; or switch to a selector-based store.

---

## 6.10 Redux Toolkit Fundamentals — 🟡 P2

### Visual: Redux data flow

```mermaid
flowchart LR
    UI["Component<br/>dispatch(addItem(p))"] -->|"action {type:'cart/addItem', payload}"| ST["Store"]
    ST --> R["cartSlice reducer<br/>(Immer: write 'mutating' code, get immutable update)"]
    R -->|"new state"| ST
    ST -->|"notify subscribers"| SEL["useSelector(selectCartCount)"]
    SEL -->|"slice changed?"| UI
```

```jsx
// store/cartSlice.js
import { createSlice, createAsyncThunk } from '@reduxjs/toolkit';

export const fetchCart = createAsyncThunk('cart/fetch', async () => {
  const res = await fetch('/api/cart', { credentials: 'include' });
  if (!res.ok) throw new Error('Failed to load cart');
  return res.json();
});

const cartSlice = createSlice({
  name: 'cart',
  initialState: { items: [], status: 'idle', error: null },
  reducers: {
    itemAdded(state, action) {                 // Immer lets us "mutate" safely
      const item = state.items.find(i => i.id === action.payload.id);
      if (item) item.qty += 1;
      else state.items.push({ ...action.payload, qty: 1 });
    },
    itemRemoved(state, action) {
      state.items = state.items.filter(i => i.id !== action.payload);
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(fetchCart.pending,   (state) => { state.status = 'loading'; })
      .addCase(fetchCart.fulfilled, (state, action) => { state.status = 'succeeded'; state.items = action.payload; })
      .addCase(fetchCart.rejected,  (state, action) => { state.status = 'failed'; state.error = action.error.message; });
  },
});
export const { itemAdded, itemRemoved } = cartSlice.actions;
export default cartSlice.reducer;
export const selectCartCount = (s) => s.cart.items.reduce((n, i) => n + i.qty, 0);

// store/index.js
import { configureStore } from '@reduxjs/toolkit';
export const store = configureStore({ reducer: { cart: cartReducer } }); // DevTools + thunk built in

// main.jsx:  <Provider store={store}><App /></Provider>
// Component:
const count = useSelector(selectCartCount);
const dispatch = useDispatch();
dispatch(itemAdded(product));
```

**Redux principles:** single source of truth (one store); state is read-only (change only by dispatching actions); changes via **pure reducers**.
**RTK solved old Redux pain:** `configureStore` (sane defaults), `createSlice` (actions + reducer together), Immer (no manual spreads), `createAsyncThunk` (async lifecycle actions), **RTK Query** (data fetching + caching).

🗣️ **Say:** "Redux Toolkit is the official, modern way to write Redux. I define slices with `createSlice`, which generates action creators and a reducer, and Immer lets me write mutating syntax that produces immutable updates. `configureStore` sets up DevTools and thunk middleware. Components read with `useSelector` and update with `useDispatch`. For async I use `createAsyncThunk`, which dispatches pending/fulfilled/rejected actions, or RTK Query for API caching."

---

## 6.11 State Management Strategies — 🟡 P2

| Kind of state | Example (e-commerce) | Where it should live |
|---|---|---|
| **Local UI state** | Dropdown open, input text, selected tab | `useState` in the component |
| **Shared between siblings** | Selected size + price display | Lift to common parent |
| **Global, low-frequency** | Logged-in user, theme, locale | Context |
| **Global, high-frequency / complex** | Cart with many writers, multi-step wizard | Redux Toolkit / Zustand / `useReducer` + context |
| **Server state** (cache of backend data) | Product list, order history | **TanStack Query** / RTK Query / SWR |
| **URL state** | Search query, filters, page, sort | URL search params (`useSearchParams`) → shareable, back button works |
| **Form state** | Checkout form | React Hook Form (+ Zod schema) |
| **Persistent client state** | Recently viewed, guest cart | localStorage (+ sync) |

🗣️ **Say:** "I classify state before choosing a tool. Most state should be local. Server data is a cache, so I use TanStack Query for it, which handles caching, deduping, refetching, and invalidation. Filters and pagination go in the URL so links are shareable. Only genuinely global client state, like auth or theme, goes in context or a store. This keeps global stores small and avoids the old pattern of putting everything in Redux."

---

## 6.12 Performance Optimization Checklist — 🟡 P2

```mermaid
flowchart TB
    M["1. MEASURE first<br/>React DevTools Profiler, Lighthouse,<br/>Chrome Performance tab, Web Vitals"] --> L["2. LOAD performance"]
    M --> RN["3. RENDER performance"]
    L --> L1["code splitting + lazy routes"]
    L --> L2["tree-shaking, smaller deps<br/>(date-fns over moment)"]
    L --> L3["image optimization: WebP/AVIF,<br/>srcset, lazy loading"]
    L --> L4["CDN + caching + compression (Brotli)"]
    L --> L5["SSR/SSG for faster first paint"]
    RN --> R1["colocate state, avoid unnecessary renders"]
    RN --> R2["React.memo + useCallback/useMemo where measured"]
    RN --> R3["virtualize long lists<br/>(TanStack Virtual / react-window)"]
    RN --> R4["debounce inputs, useTransition / useDeferredValue"]
    RN --> R5["stable keys, no components defined inside components"]
```

🗣️ **Say:** "I start by measuring: the React Profiler shows which components render and why, Lighthouse and Web Vitals show load issues. For load time: route-based code splitting, smaller dependencies, optimized images, CDN caching, and SSR where first paint matters. For runtime: colocate state, memoize expensive components and values, virtualize long lists so only visible rows exist in the DOM, debounce inputs, and use `useTransition` for heavy, non-urgent updates."

---

## 6.13 React Strict Mode — 🟡 P2

`<StrictMode>` is a **development-only** tool that surfaces bugs:
- **Double-invokes** component functions, initializers, and reducers → catches impure rendering (side effects during render).
- **Mount → unmount → remount** every component once → catches **missing effect cleanup** (duplicate subscriptions, connections).
- Warns about deprecated APIs.

No effect in production builds. Seeing "my API was called twice in dev" is Strict Mode; the fix is proper cleanup/abort or a data-fetching library, **not** disabling Strict Mode.

🗣️ **Say:** "Strict Mode is a dev-only wrapper that intentionally double-renders components and runs effects' setup, cleanup, setup to expose impure renders and missing cleanups. It's why effects appear to fire twice in development. It doesn't happen in production, and it's a signal to make effects idempotent with proper cleanup."

---

## 6.14 SSR vs CSR, Hydration, SSG — 🟡 P2

### Visual

```mermaid
sequenceDiagram
    participant B as Browser
    participant S as Server
    Note over B,S: CSR (Vite SPA)
    B->>S: GET /products
    S-->>B: empty HTML shell + bundle.js
    B->>B: download + execute JS, then fetch data, then render
    Note over B: content visible late, bad for SEO and slow devices
    Note over B,S: SSR (Next.js / React Router framework)
    B->>S: GET /products
    S->>S: fetch data, renderToString / stream HTML
    S-->>B: full HTML with content + JS
    B->>B: content visible immediately (not interactive yet)
    B->>B: HYDRATION: React attaches event handlers to existing HTML
    Note over B: now interactive
```

| | **CSR** | **SSR** | **SSG** | **ISR** |
|---|---|---|---|---|
| HTML generated | In browser | On server **per request** | At **build** time | At build, **regenerated** periodically / on demand |
| First contentful paint | Slow | Fast | Fastest (CDN) | Fastest |
| SEO | Weaker | ✅ | ✅ | ✅ |
| Server cost | Low (static files) | Higher (render per request) | Lowest | Low |
| Data freshness | Live (client fetch) | Live | Stale until rebuild | Configurable |
| Use for | Dashboards behind login, admin panels | Personalized/dynamic public pages (product page with stock) | Blogs, docs, marketing | Product catalogue pages |

**Hydration:** the browser receives server-rendered HTML; React then runs the same components on the client to build its internal tree and **attach event listeners** to the existing DOM (`hydrateRoot`) instead of re-creating it.
**Hydration mismatch:** server and client render different output (e.g. `Date.now()`, `Math.random()`, `window` checks, locale formatting) → warnings and React may patch/re-render. Fix: deterministic render; move browser-only logic into `useEffect`.

**React Server Components (RSC, Next.js App Router):** components that run **only on the server**, can query the DB directly, and ship **zero JS** for themselves; Client Components (`'use client'`) are the interactive parts.

🗣️ **30 sec:** "With CSR the server sends an empty shell and the browser renders everything after downloading JS, which is simple and cheap but slower to first paint and weaker for SEO. With SSR the server renders HTML per request, so users and crawlers see content immediately, then hydration makes it interactive by attaching React's event handlers to that HTML. Static generation renders at build time for content that rarely changes."

🗣️ **60 sec:** Add: choose per page; e-commerce product pages benefit from SSR/ISR for SEO and fast LCP, while the admin dashboard is fine as CSR. Explain hydration mismatches and the cost that hydration still requires downloading and running the JS, which is the motivation for streaming SSR, selective hydration, and Server Components.

---

## 6.15 React Router, Protected Routes & Auth State — 🟡 P2

### Visual: route tree with protection

```mermaid
flowchart TB
    R["RouterProvider"] --> L["RootLayout (Navbar + Outlet)"]
    L --> H["/ Home"]
    L --> P["/products/:id ProductPage"]
    L --> LG["/login Login"]
    L --> PR["RequireAuth (checks user)"]
    PR -->|"authenticated"| CO["/checkout"]
    PR -->|"authenticated"| OR["/orders"]
    PR -->|"not authenticated"| NV["Navigate to /login?from=/checkout"]
    L --> AD["RequireRole role=admin"]
    AD --> ADM["/admin/*"]
```

```jsx
// React Router v7 (library mode; v6 has the same API, imported from 'react-router-dom')
import { createBrowserRouter, RouterProvider, Outlet, Navigate, useLocation,
         useParams, useNavigate, useSearchParams, Link } from 'react-router';

// ---------- Auth state ----------
const AuthContext = createContext(null);

function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);       // important: avoid redirect flash on refresh

  useEffect(() => {
    // Session lives in an HttpOnly cookie, so ask the server who we are
    api('/auth/me').then(setUser).catch(() => setUser(null)).finally(() => setLoading(false));
  }, []);

  const login = async (email, password) => {
    const u = await api('/auth/login', { method: 'POST', body: { email, password } });
    setUser(u);
  };
  const logout = async () => { await api('/auth/logout', { method: 'POST' }); setUser(null); };

  const value = useMemo(() => ({ user, loading, login, logout }), [user, loading]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
const useAuth = () => useContext(AuthContext);

// ---------- Protected route ----------
function RequireAuth({ role }) {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) return <FullPageSpinner />;
  if (!user) return <Navigate to="/login" replace state={{ from: location }} />;
  if (role && user.role !== role) return <Navigate to="/403" replace />;
  return <Outlet />;                                    // render nested child routes
}

// ---------- Routes ----------
const router = createBrowserRouter([
  { path: '/', element: <RootLayout />, errorElement: <ErrorPage />, children: [
    { index: true, element: <Home /> },
    { path: 'products/:id', element: <ProductPage /> },
    { path: 'login', element: <Login /> },
    { element: <RequireAuth />, children: [
      { path: 'checkout', element: <Checkout /> },
      { path: 'orders', element: <Orders /> },
    ]},
    { element: <RequireAuth role="admin" />, children: [
      { path: 'admin/*', lazy: () => import('./admin/routes') },   // lazy route module
    ]},
  ]},
]);

export default function App() {
  return <AuthProvider><RouterProvider router={router} /></AuthProvider>;
}

// ---------- Hooks inside pages ----------
function ProductPage() {
  const { id } = useParams();                          // /products/42 → id = '42'
  const [searchParams, setSearchParams] = useSearchParams(); // ?tab=reviews
  const navigate = useNavigate();                      // navigate('/checkout')
}

// After login, send the user back where they came from
function Login() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const from = useLocation().state?.from?.pathname || '/';
  async function onSubmit(e) { e.preventDefault(); /* ... */ await login(email, pwd); navigate(from, { replace: true }); }
}
```

**Key security point:** a protected route in React is **UX only**: it hides pages. **Real authorization happens on the server**: every API endpoint verifies the session/JWT and the role. A user can always edit client JS.

**SPA routing in production:** the server/CDN must return `index.html` for unknown paths (Nginx `try_files $uri /index.html`), otherwise refreshing `/orders` gives 404.

🗣️ **30 sec:** "React Router maps URLs to components on the client using the History API, without full page reloads. For protected routes I wrap private routes in a guard component that reads auth state from context. If the user isn't logged in it redirects to `/login` and remembers where they came from; otherwise it renders an `Outlet`. But that's only UX: the backend must enforce authorization on every API call."

🗣️ **60 sec:** "For auth state, I keep the session in an HttpOnly cookie, and on app load I call `/auth/me` to restore the user. I track a loading flag so the guard doesn't redirect before that check finishes, which is a classic flicker bug. The auth context exposes user, login, logout, and role, and role-based guards hide admin routes. API 401s trigger a refresh attempt or logout through an interceptor in the API client."

---

## 6.16 COMPLETE EXAMPLE: React app fetching data from a backend API — 🔴 P1

**Feature:** Flipkart-style product listing with search (debounced), category filter, pagination, loading/error/empty states, cancellation, URL-synced filters, add-to-cart.

### Architecture

```mermaid
flowchart LR
    subgraph UI["React (Vite)"]
        PLP["ProductsPage<br/>reads filters from URL"] --> HK["useProducts(filters)<br/>custom hook"]
        HK --> AC["apiClient.js<br/>fetch wrapper: base URL, JSON,<br/>credentials, errors, abort"]
        PLP --> FB["FilterBar"]
        PLP --> PG["ProductGrid → ProductCard"]
        PLP --> PN["Pagination"]
    end
    AC -->|"GET /api/products?q=&category=&page="| API["Express API<br/>(see 03b)"]
    API --> DB[("DB")]
```

### Sequence

```mermaid
sequenceDiagram
    participant U as User
    participant P as ProductsPage
    participant H as useProducts hook
    participant A as apiClient
    participant S as Express API
    U->>P: types "shoes"
    P->>P: debounce 300ms, then setSearchParams q=shoes, page=1
    P->>H: filters changed
    H->>H: abort previous request, set loading
    H->>A: getProducts with filters and signal
    A->>S: GET /api/products?q=shoes&page=1&limit=12
    S-->>A: 200 JSON with data and pagination meta
    A-->>H: parsed JSON
    H-->>P: data, loading false
    P->>U: renders grid + pagination
```

### Folder structure

```
src/
├── api/
│   └── client.js           # fetch wrapper
├── hooks/
│   ├── useDebounce.js
│   └── useProducts.js
├── components/
│   ├── FilterBar.jsx
│   ├── ProductGrid.jsx
│   ├── ProductCard.jsx
│   └── Pagination.jsx
├── pages/
│   └── ProductsPage.jsx
├── context/
│   └── CartContext.jsx
└── main.jsx
```

### `api/client.js`

```js
const BASE_URL = import.meta.env.VITE_API_URL ?? '/api';   // Vite env var (public, not secret!)

export class ApiError extends Error {
  constructor(message, status, details) { super(message); this.status = status; this.details = details; }
}

export async function apiClient(path, { method = 'GET', body, signal, params } = {}) {
  const url = new URL(BASE_URL + path, window.location.origin);
  if (params) Object.entries(params).forEach(([k, v]) => v !== '' && v != null && url.searchParams.set(k, v));

  const res = await fetch(url, {
    method,
    signal,
    credentials: 'include',                                 // send HttpOnly auth cookie
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });

  const data = res.status === 204 ? null : await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(data?.error?.message || res.statusText, res.status, data?.error?.details);
  return data;
}

export const productsApi = {
  list: (params, signal) => apiClient('/products', { params, signal }),
};
```

### `hooks/useProducts.js`

```js
import { useEffect, useState } from 'react';
import { productsApi } from '../api/client';

export function useProducts({ q, category, page, limit = 12 }) {
  const [state, setState] = useState({ items: [], meta: null, loading: true, error: null });

  useEffect(() => {
    const controller = new AbortController();
    setState(s => ({ ...s, loading: true, error: null }));      // keep old items visible while loading

    productsApi.list({ q, category, page, limit }, controller.signal)
      .then(({ data, meta }) => setState({ items: data, meta, loading: false, error: null }))
      .catch(err => {
        if (err.name === 'AbortError') return;                     // stale request cancelled
        setState(s => ({ ...s, loading: false, error: err }));
      });

    return () => controller.abort();                               // cancel on filter change/unmount
  }, [q, category, page, limit]);                                  // primitives → no infinite loop

  return state;
}
```

### `pages/ProductsPage.jsx`

```jsx
import { useSearchParams } from 'react-router';
import { useEffect, useState } from 'react';
import { useDebounce } from '../hooks/useDebounce';
import { useProducts } from '../hooks/useProducts';

export default function ProductsPage() {
  const [params, setParams] = useSearchParams();               // URL = source of truth for filters
  const q = params.get('q') ?? '';
  const category = params.get('category') ?? '';
  const page = Number(params.get('page') ?? 1);

  const [input, setInput] = useState(q);                       // controlled input (instant)
  const debouncedInput = useDebounce(input, 300);              // API sees debounced value

  useEffect(() => {                                            // sync debounced input → URL
    if (debouncedInput !== q) {
      setParams(p => { p.set('q', debouncedInput); p.set('page', '1'); return p; });
    }
  }, [debouncedInput]);                                        // eslint-disable-line react-hooks/exhaustive-deps

  const { items, meta, loading, error } = useProducts({ q, category, page });

  const updateParam = (key, value) =>
    setParams(p => { value ? p.set(key, value) : p.delete(key); if (key !== 'page') p.set('page', '1'); return p; });

  return (
    <main>
      <input aria-label="Search products" value={input} onChange={e => setInput(e.target.value)} />
      <FilterBar category={category} onCategoryChange={c => updateParam('category', c)} />

      {error && <p role="alert">Couldn't load products: {error.message}</p>}
      {loading && items.length === 0 && <GridSkeleton />}
      {!loading && !error && items.length === 0 && <p>No products match "{q}".</p>}

      <ProductGrid items={items} dimmed={loading} />
      {meta && <Pagination page={meta.page} totalPages={meta.totalPages}
                           onPageChange={p => updateParam('page', String(p))} />}
    </main>
  );
}
```

### `components/ProductCard.jsx` (+ cart context usage)

```jsx
import { memo } from 'react';
import { useCart } from '../context/CartContext';

export const ProductCard = memo(function ProductCard({ product }) {
  const { addItem } = useCart();
  return (
    <article className="card">
      <img src={product.imageUrl} alt={product.name} loading="lazy" width="300" height="300" />
      <h3>{product.name}</h3>
      <p>₹{product.price.toLocaleString('en-IN')}</p>
      <button onClick={() => addItem(product)} disabled={product.stock === 0}>
        {product.stock === 0 ? 'Out of stock' : 'Add to cart'}
      </button>
    </article>
  );
});
```

### Expected API contract (implemented in `03b`)
```http
GET /api/products?q=shoes&category=footwear&page=1&limit=12
200 OK
{ "data": [ { "id": 7, "name": "Running Shoes", "price": 2999, "stock": 12, "imageUrl": "..." } ],
  "meta": { "page": 1, "limit": 12, "total": 87, "totalPages": 8 } }
```

### Production upgrade: same hook with TanStack Query

```jsx
import { useQuery, keepPreviousData } from '@tanstack/react-query';

export function useProducts(filters) {
  return useQuery({
    queryKey: ['products', filters],                   // cache key: filters → cached separately
    queryFn: ({ signal }) => productsApi.list(filters, signal),  // signal → auto-cancel
    placeholderData: keepPreviousData,                 // keep old page visible while loading next
    staleTime: 60_000,                                 // treat as fresh for 1 min
  });
}
// Gives: caching, dedupe, retries, background refetch, race-safety, devtools.
```

### 🗣️ How to explain this example in an interview
"The page treats the URL as the source of truth for search, category, and page, so results are shareable and the back button works. The input is controlled for instant typing, but a debounced value drives the URL so we don't call the API on every keystroke. A `useProducts` hook fetches whenever the filters change; it depends only on primitives to avoid loops, and its cleanup aborts the previous request, so a slow old response can't overwrite newer results. The API client centralizes the base URL, credentials, JSON handling, and turns non-2xx responses into typed errors, since fetch doesn't reject on 4xx/5xx. The UI handles loading, error, and empty states explicitly. In production I'd swap the hook's internals for TanStack Query to get caching, retries, and background refetching."

---

## ⚡ Advanced React Quick Revision
- Phases: **trigger → render (call components, diff) → commit (DOM) → paint → effects**.
- Re-render triggers: own state, parent re-render, context change.
- VDOM = JS object tree; diff → minimal batched DOM ops; value = declarative DX + batching + renderer independence.
- Reconciliation: different type → remount; same type → update; keys for lists. Never define components inside components.
- Fiber: interruptible render, priorities (lanes), double-buffered trees → concurrent features (`useTransition`).
- `React.memo` = shallow prop compare; needs stable props.
- `lazy(() => import())` + `Suspense` = code splitting by route.
- Error boundaries catch render errors only (not handlers/async); class or `react-error-boundary`.
- Context = DI, all consumers re-render; Redux Toolkit = store + selectors + DevTools + middleware. Server state → TanStack Query.
- Strict Mode: dev-only double render + mount/unmount/mount.
- CSR vs SSR vs SSG; hydration attaches listeners to server HTML; mismatches from non-deterministic render.
- Protected routes are UX; server enforces auth. SPA needs server fallback to `index.html`.
