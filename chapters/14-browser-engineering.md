# Browser Engineering: Performance, Caching, Storage and Security

> **Chapter goal:** understand the browser as a runtime you engineer for, not a black box. By the end you should be able to explain what happens between typing a URL and a usable page, measure and fix slow pages with Core Web Vitals, design caching headers for a deployment, choose the right browser storage, reason about the same-origin policy, CORS, cookies and Content Security Policy, use workers for heavy and offline work, and debug performance and memory problems with DevTools. Chapter 9 covered the rendering pipeline itself; this chapter builds on it.

## From URL to usable page — 🔴 P1

"What happens when you type a URL and press Enter?" is a classic interview question, and the answer maps directly to where real pages lose time. Your networking background covers the lower layers; here is the full path from the browser's point of view.

```mermaid
sequenceDiagram
    participant U as User
    participant B as Browser process
    participant DNS as DNS resolver
    participant S as Server or CDN
    participant R as Renderer process
    U->>B: https://portal.example.com/stock
    B->>B: HSTS check, service worker? HTTP cache?
    B->>DNS: Resolve portal.example.com
    DNS-->>B: 203.0.113.10
    B->>S: TCP + TLS 1.3 handshake (or QUIC for HTTP/3)
    B->>S: GET /stock (cookies attached)
    S-->>B: 200 text/html (time to first byte)
    B->>R: Hand the response to a renderer for this site
    R->>R: Parse HTML, preload scanner fetches CSS/JS early
    R->>S: GET /assets/app.3f9a.js, /assets/app.81c2.css
    R->>R: Build DOM + CSSOM, run JS, layout, paint, composite
    R->>S: SPA fetches /api/stock?plant=NGP1
    R-->>U: Content rendered, page responds to input
```

| Step | What happens | Typical cost | What reduces it |
|---|---|---|---|
| HSTS and caches | Upgrade to HTTPS if the site is on the HSTS list; check the service worker and HTTP cache | ~0 if cached | Good cache headers, service worker |
| DNS | Resolve the name through browser, OS and resolver caches | 0–100+ ms | DNS caching, `preconnect` for other origins |
| Connection | TCP handshake (1 round trip) plus TLS 1.3 (1 round trip); HTTP/3 over QUIC combines them | 1–2 round trips | Connection reuse, HTTP/2 or HTTP/3, CDN close to users |
| Request and TTFB | Server processing time plus one round trip | 50 ms–seconds | Backend performance, caching, CDN |
| HTML parsing | DOM built incrementally; the **preload scanner** looks ahead for resources | Small | Do not hide critical resources from it (for example, injected by JavaScript) |
| CSS and JS | CSS blocks rendering; classic scripts block parsing unless `defer`/`async`/`type="module"` (Chapter 9) | Download plus parse and execute | Smaller bundles, code splitting, compression |
| SPA data | The JavaScript application fetches its data, which costs extra round trips **after** JavaScript has loaded | Often the largest part | Parallel requests, server-side rendering, preloading data |
| Render | Style, layout, paint, composite | Frames of 16.7 ms | Simpler DOM, virtualised long lists |

> **In the enterprise:** for an internal single-page application on a plant network, the slow parts are often not the network but **request waterfalls** (one API call waiting for another), large JavaScript bundles on low-end shop-floor PCs, and slow backend endpoints. Measure before guessing.

## Inside the browser: processes and the main thread — 🟡 P2

Modern browsers are multi-process. In Chromium, a **browser process** handles the UI, navigation, networking and storage; each site gets its own **renderer process** (site isolation, a defence against attacks such as Spectre); and a **GPU process** draws to the screen.

Inside a renderer, the **main thread** does almost everything that matters to you: running JavaScript, handling input events, computing styles, layout and recording paint. A separate **compositor thread** can scroll and animate `transform` and `opacity` without the main thread, which is why those properties animate smoothly (Chapter 10).

**The consequence:** if your JavaScript runs for 300 ms, the page cannot respond to a click for 300 ms. Any main-thread task longer than **50 ms** is a **long task**.

| Budget | Value |
|---|---|
| One frame at 60 Hz | 16.7 ms, of which roughly 10 ms is available for your code |
| Long task threshold | 50 ms |
| Interaction feels instant | Under about 100 ms from input to visual response |

**Breaking up long work:**

```ts
// Process 50,000 rows without freezing the page: yield to the browser between chunks
async function processInChunks<T>(items: T[], work: (item: T) => void, chunkSize = 500) {
  for (let i = 0; i < items.length; i += chunkSize) {
    items.slice(i, i + chunkSize).forEach(work);
    await new Promise<void>((resolve) => setTimeout(resolve, 0));   // let input and rendering run
  }
}
```

Chromium also offers `scheduler.yield()` for the same purpose with better prioritisation, where supported. For truly heavy computation, move it off the main thread to a **Web Worker** (later in this chapter).

**Layout thrashing.** Reading a layout property (such as `offsetHeight` or `getBoundingClientRect()`) after changing styles forces the browser to calculate layout **synchronously**. Doing that in a loop repeats the layout calculation on every iteration.

```ts
const rows = [...document.querySelectorAll<HTMLElement>('.po-row')];

// Bad: read, write, read, write... forces a layout per row
for (const row of rows) {
  const h = row.offsetHeight;              // read: forces layout if styles changed
  row.style.height = `${h + 8}px`;         // write: invalidates layout again
}

// Good: all reads, then all writes: one layout
const heights = rows.map((row) => row.offsetHeight);
rows.forEach((row, i) => { row.style.height = `${heights[i]! + 8}px`; });
```

**Large lists.** Rendering 10,000 table rows creates 100,000+ DOM nodes and makes every interaction slow. The options are, in order of preference for business applications: **server-side pagination and filtering** (users rarely need 10,000 rows on screen), **virtualisation** (render only visible rows, as TanStack Virtual, the Angular CDK virtual scroll or data-grid components do), and `content-visibility: auto` for long, mostly static pages.

## Core Web Vitals: measuring what users feel — 🔴 P1

**Core Web Vitals** are Google's standard user-centred performance metrics. They are assessed at the **75th percentile** of real page loads.

| Metric | Measures | Good | Poor |
|---|---|---|---|
| **LCP**, Largest Contentful Paint | Loading: when the largest image or text block in the viewport is rendered | ≤ 2.5 s | > 4.0 s |
| **INP**, Interaction to Next Paint | Responsiveness: delay from a click, tap or key press to the next frame, across the whole visit (roughly the worst interaction) | ≤ 200 ms | > 500 ms |
| **CLS**, Cumulative Layout Shift | Visual stability: how much content moves unexpectedly | ≤ 0.1 | > 0.25 |

INP replaced the older First Input Delay (FID) metric in March 2024. Supporting metrics include **TTFB** (time to first byte) and **FCP** (first contentful paint).

**Lab versus field data.** Lab tools (Lighthouse, the DevTools Performance panel) test one load on one machine; they are good for debugging. **Field data** (real user monitoring, RUM) measures real users on real devices; it is the truth. Public field data (the Chrome UX Report) does not cover intranet applications, so internal applications must collect their own:

```ts
import { onCLS, onINP, onLCP, type Metric } from 'web-vitals';

const RELEASE = '2026.12.1';     // injected at build time in a real app

function report(metric: Metric) {
  const body = JSON.stringify({
    name: metric.name, value: Math.round(metric.value * 1000) / 1000, rating: metric.rating,
    id: metric.id, page: location.pathname, release: RELEASE,
  });
  // sendBeacon survives page unload; fall back to a keepalive fetch
  if (!navigator.sendBeacon('/api/rum', body)) {
    void fetch('/api/rum', { method: 'POST', body, keepalive: true });
  }
}

onLCP(report);
onINP(report);
onCLS(report);
```

**What usually fixes each metric:**

| Metric | Common causes | Fixes |
|---|---|---|
| LCP | Slow TTFB; render-blocking CSS and JS; LCP element rendered only after JavaScript fetches data; large unoptimised images | Cache and speed up the backend; CDN; smaller bundles; `fetchpriority="high"` or `preload` for the LCP image; server-side rendering for content pages; modern image formats (AVIF, WebP) |
| INP | Long tasks in event handlers; re-rendering large component trees; synchronous work on input | Break up or defer work; show feedback immediately and do the rest after the next frame; memoisation and virtualisation; Web Workers |
| CLS | Images without dimensions; banners or content injected above existing content; web fonts swapping | `width`/`height` or `aspect-ratio` on media; reserve space for dynamic content; `font-display` with matched fallback metrics; animate with `transform` |

You can also observe long tasks directly:

```ts
new PerformanceObserver((list) => {
  for (const entry of list.getEntries()) {
    if (entry.duration > 100) console.warn(`Long task: ${Math.round(entry.duration)} ms`);
  }
}).observe({ type: 'longtask', buffered: true });
```

Chromium's newer **Long Animation Frames** API (`type: 'long-animation-frame'`) also reports which scripts caused a slow frame, which makes it far easier to find the culprit.

## Loading resources efficiently — 🟡 P2

```html
<!-- Open connections early to other origins you will definitely use -->
<link rel="preconnect" href="https://cdn.example.com" crossorigin>

<!-- Fetch a critical, late-discovered resource early (fonts referenced only from CSS) -->
<link rel="preload" href="/fonts/inter-var.woff2" as="font" type="font/woff2" crossorigin>

<!-- The LCP image: correct size for the screen, high priority, dimensions to avoid layout shift -->
<img src="/img/plant-1200.avif"
     srcset="/img/plant-600.avif 600w, /img/plant-1200.avif 1200w"
     sizes="(max-width: 700px) 100vw, 1200px"
     width="1200" height="600" fetchpriority="high" alt="Packing line 3 at the Nagpur plant">

<!-- Below-the-fold images: load when needed -->
<img src="/img/trend-thumb.webp" loading="lazy" decoding="async" width="320" height="180" alt="Weekly output trend">

<!-- Likely next navigation: fetch at low priority when idle -->
<link rel="prefetch" href="/assets/reports.9c1e.js">
```

- **Compress** text responses with Brotli or gzip, normally at the web server or CDN.
- **Split code by route** with dynamic `import()`, so the login page does not download the reporting module.
- **Analyse bundles** (`vite-bundle-visualizer`, `source-map-explorer`) before optimising. One date library with all locales or a charting library imported whole often outweighs everything else.
- Use `rel="preload"` sparingly: every preload competes with other critical downloads.

## HTTP caching — 🔴 P1

The browser's HTTP cache, CDNs and proxies all follow the `Cache-Control` response header. Correct headers make repeat visits nearly instant; wrong ones either waste bandwidth or, worse, show users stale or private data.

| Directive | Meaning |
|---|---|
| `max-age=N` | The response is fresh for N seconds and is used without contacting the server |
| `no-cache` | May be stored, but must be **revalidated** with the server before every use |
| `no-store` | Must not be stored anywhere; use for sensitive responses |
| `private` | Only the user's browser may store it, not shared caches such as CDNs and proxies |
| `public` | Shared caches may store it |
| `s-maxage=N` | Freshness lifetime for shared caches only (CDN) |
| `immutable` | Will never change while fresh; do not revalidate, even on reload |
| `stale-while-revalidate=N` | After expiry, serve the stale copy for up to N seconds while fetching a fresh one in the background |
| `must-revalidate` | Once stale, never serve without successful revalidation |

**Revalidation** uses validators. The server sends an `ETag` (a version identifier) or `Last-Modified`; the browser later asks `If-None-Match: "<etag>"`, and the server answers `304 Not Modified` with no body if nothing changed.

```mermaid
flowchart TD
    A["Request for a URL"] --> B{"In cache?"}
    B -->|"no"| N["Fetch from network, store per Cache-Control"]
    B -->|"yes"| C{"Still fresh?<br/>(max-age)"}
    C -->|"yes"| U["Use cached copy: no network"]
    C -->|"no"| D{"Has ETag or<br/>Last-Modified?"}
    D -->|"no"| N
    D -->|"yes"| E["Conditional request<br/>If-None-Match"]
    E -->|"304 Not Modified"| U2["Use cached copy, refresh its lifetime"]
    E -->|"200 with new body"| N
```

**The standard strategy for single-page applications:**

| Resource | Header | Why |
|---|---|---|
| `index.html` | `Cache-Control: no-cache` | Always revalidated, so a new deployment is picked up immediately |
| Hashed assets (`app.3f9a1c.js`, `app.81c2.css`) | `Cache-Control: public, max-age=31536000, immutable` | A new version gets a new file name, so the old file can be cached for a year |
| API responses with user or business data | `Cache-Control: private, no-store` (or `private, no-cache` with an `ETag`) | Never stored by shared caches; never served stale |
| Slowly changing reference data (units, plant list) | `Cache-Control: private, max-age=300` plus an `ETag` | Fewer requests; revalidation is cheap |

> **Production failure:** after a deployment, users with the application open click a menu item and get a blank screen. Their tab still runs the old `index.html`, which lazily requests `reports.1a2b.js`, a file the deployment deleted. **Fixes:** keep the previous release's assets for a few days, and catch chunk-load errors in the router to show "A new version is available. Reload?" instead of a blank page.

## Browser storage — 🔴 P1

| Mechanism | Capacity | API | Sent to the server? | Readable by JavaScript? | Lifetime | Good for |
|---|---|---|---|---|---|---|
| Cookies | About 4 KB each | HTTP headers; `document.cookie` | Yes, with every matching request | Not if `HttpOnly` | Session, or until `Max-Age`/`Expires` | Session identifiers (`HttpOnly`), CSRF tokens |
| `localStorage` | About 5 MB per origin | Synchronous, strings only | No | Yes | Until cleared | Non-sensitive preferences |
| `sessionStorage` | About 5 MB per origin | Synchronous, strings only | No | Yes | Until the tab closes | Per-tab state, such as a wizard step |
| IndexedDB | Large (a share of free disk) | Asynchronous; objects, indexes, transactions | No | Yes | Until cleared or evicted | Offline data, drafts, cached master data |
| Cache Storage | Large | Asynchronous request/response pairs | No | Yes, and from service workers | Until cleared or evicted | Offline application shell and responses |
| Origin Private File System | Large | Asynchronous file API; fast synchronous access in workers | No | Yes | Until cleared or evicted | Large files, SQLite compiled to WebAssembly |

- Storage is **per origin**. Browsers may evict IndexedDB and Cache Storage under disk pressure unless the site has been granted persistent storage (`navigator.storage.persist()`).
- Anything readable by JavaScript is readable by an XSS attack. Never keep tokens or confidential data in `localStorage`.
- On **shared plant PCs**, users change between shifts. Logout must clear application storage and caches, or the next user may see the previous user's data.

## The browser security model — 🔴 P1

**Origin** = scheme + host + port. Two URLs share an origin only if all three match.

| URL compared with `https://portal.example.com` | Same origin? | Reason |
|---|---|---|
| `https://portal.example.com/stock` | Yes | Only the path differs |
| `http://portal.example.com` | No | Different scheme |
| `https://api.example.com` | No | Different host (but the same *site*, `example.com`) |
| `https://portal.example.com:8443` | No | Different port |

The **same-origin policy** stops a page from *reading* responses, DOM or storage belonging to another origin. It does **not** stop a page from *sending* requests to other origins (forms, images, scripts). Cross-site request forgery exists because of that gap: a malicious page can make the browser send a request, with cookies, to your application (Chapter 26).

**CORS** (Cross-Origin Resource Sharing) is how a server allows other origins to read its responses. The browser enforces it.

```mermaid
sequenceDiagram
    participant P as Page at https://portal.example.com
    participant B as Browser
    participant A as API at https://api.example.com
    P->>B: fetch(api/orders, POST, JSON, credentials: include)
    B->>A: OPTIONS /orders (preflight)<br/>Origin, Access-Control-Request-Method: POST,<br/>Access-Control-Request-Headers: content-type
    A-->>B: 204 Access-Control-Allow-Origin: https://portal.example.com<br/>Allow-Methods: POST, Allow-Headers: content-type<br/>Allow-Credentials: true, Max-Age: 600
    B->>A: POST /orders (with cookies)
    A-->>B: 201 + Access-Control-Allow-Origin: https://portal.example.com
    B-->>P: Response readable by the page
```

- A **preflight** (`OPTIONS`) is sent for requests that are not "simple": methods other than GET, HEAD or POST, custom headers such as `Authorization`, or `Content-Type: application/json`.
- With credentials (cookies), the server must return the **exact origin** (never `*`) and `Access-Control-Allow-Credentials: true`.
- CORS protects **users' browsers**, not your server: `curl` ignores it entirely. Server-side authentication and authorisation are still required.
- The simplest CORS configuration is none at all: serve the frontend and the API from the same origin, with a reverse proxy routing `/api` to the backend. Many enterprise deployments do exactly this.

**Cookie attributes:**

| Attribute | Effect |
|---|---|
| `Secure` | Sent only over HTTPS |
| `HttpOnly` | Invisible to JavaScript; protects session cookies from XSS theft |
| `SameSite=Strict` | Never sent on cross-site requests, including following a link from another site |
| `SameSite=Lax` | Sent on top-level navigations (link clicks) but not on cross-site subrequests or POSTs; the browser default |
| `SameSite=None` | Sent cross-site; requires `Secure`; needed only for genuine cross-site embedding |
| `Domain`, `Path` | Scope; omitting `Domain` makes a host-only cookie (safer) |
| `__Host-` name prefix | Browser enforces `Secure`, `Path=/` and no `Domain`: the strongest session cookie |

**Security headers every application should send:**

| Header | Purpose | Typical value |
|---|---|---|
| `Content-Security-Policy` | Restricts where scripts, styles, connections and frames may come from; the main defence-in-depth against XSS | `default-src 'self'; script-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'` |
| `Strict-Transport-Security` | Use HTTPS for all future visits | `max-age=31536000; includeSubDomains` |
| `X-Content-Type-Options` | Stop MIME-type sniffing | `nosniff` |
| `Referrer-Policy` | Limit URL leakage in the `Referer` header | `strict-origin-when-cross-origin` |
| `Permissions-Policy` | Disable browser features you do not use | `camera=(), microphone=(), geolocation=()` |
| `Cross-Origin-Opener-Policy` | Isolate your window from cross-origin pop-ups | `same-origin` |

For scripts loaded from a CDN, add **Subresource Integrity** so a tampered file is refused: `<script src="https://cdn.example.com/lib.js" integrity="sha384-…" crossorigin="anonymous"></script>`. **Trusted Types** (`require-trusted-types-for 'script'` in CSP) go further by blocking dangerous DOM sinks such as `innerHTML` unless values pass through an approved policy.

## Workers: heavy work and offline support — 🟡 P2

**Web Workers** run JavaScript on a separate thread with no DOM access. They communicate with the page by messages. Use them for CPU-heavy work such as parsing a 50 MB CSV upload, compressing images or complex calculations, so the UI stays responsive.

```ts
// main thread
const worker = new Worker(new URL('./csv-worker.ts', import.meta.url), { type: 'module' });
worker.onmessage = (e: MessageEvent<{ type: 'done'; rows: number; errors: string[] }>) => {
  console.log(`${e.data.rows} rows valid, ${e.data.errors.length} errors`);
};
const file = (document.querySelector('#upload') as HTMLInputElement).files?.[0];
if (file) worker.postMessage(await file.text());
```

**Service workers** sit between the page and the network for their scope, and keep working when the network does not. They enable offline applications and fine-grained caching (libraries such as Workbox implement the strategies).

| Strategy | Behaviour | Use for |
|---|---|---|
| Cache first | Serve from cache; fetch only if missing | Hashed static assets, the application shell |
| Network first | Try the network; fall back to cache when offline | Data that should be fresh but useful offline (today's work orders) |
| Stale-while-revalidate | Serve the cached copy now and refresh it in the background | Reference data, avatars |
| Network only | Never cache | Writes, authentication, payments |

> **In the enterprise:** shop floors and warehouses often have patchy Wi-Fi. A **progressive web app** (PWA) for goods receipts or inspections can store entries in IndexedDB, each with an idempotency key, and send them when the connection returns. The hard part is not the service worker but the business rules: conflicts (the stock was moved in the meantime), ordering, and showing users clearly what has not been synchronised yet.

## Real-time updates in the browser — 🟡 P2

Production dashboards, alarms and notifications need data pushed to the browser. Chapter 41 covers the server side; Project 4 builds one.

| Technique | Direction | How it works | Good for | Watch out for |
|---|---|---|---|---|
| Polling | Client pulls | Request every *N* seconds | Low-frequency status | Wasted requests; delays of up to *N* seconds |
| Long polling | Client pulls; server holds the request | The server answers when data arrives or after a timeout | Legacy fallback | Connection overhead |
| **Server-Sent Events** (SSE) | Server to client | One long HTTP response streaming `text/event-stream`; reconnects automatically and resumes with `Last-Event-ID` | Dashboards, notifications, progress bars | One direction only; under HTTP/1.1, browsers allow 6 connections per origin, so use HTTP/2 |
| **WebSocket** | Both directions | An HTTP upgrade to a persistent full-duplex connection | Chat, collaborative editing, frequent two-way messages | Proxy and load-balancer configuration, authentication at connect time, your own reconnection and backpressure logic |
| WebTransport | Both directions | HTTP/3 streams and datagrams | Very low latency media | Newer; limited support |

```ts
// Server-Sent Events: same-origin cookies are sent automatically
const source = new EventSource('/api/lines/L3/events');
source.addEventListener('machine-status', (e) => {
  const status = JSON.parse((e as MessageEvent<string>).data) as { machineId: string; state: string };
  console.log(status.machineId, status.state);      // update the tile for this machine
});
source.onerror = () => console.warn('Live updates interrupted; the browser will reconnect');
```

## Rendering strategies — 🟡 P2

| Strategy | Where HTML is produced | Strengths | Weaknesses | Typical fit |
|---|---|---|---|---|
| Client-side rendering (SPA) | In the browser, by JavaScript | Static hosting; rich interactivity | Slower first load and LCP; blank page if JavaScript fails | Internal business applications behind a login |
| Server-side rendering (SSR) | On the server, per request | Fast first paint; SEO; better on slow devices | Server cost; hydration cost; complexity | Public, personalised pages |
| Static site generation (SSG) | At build time | Fastest and cheapest (served from a CDN) | Content changes need a rebuild | Documentation, marketing pages |
| Incremental regeneration | Built once, regenerated periodically | Static speed with freshness | Framework-specific; stale windows | Large catalogues |
| Streaming SSR and React Server Components | Server streams HTML; some components run only on the server | Less client JavaScript; progressive loading | A newer mental model; framework coupling | Modern Next.js applications |
| Islands | Static HTML with small interactive islands | Minimal JavaScript | Less suited to application-like UIs | Content sites (for example Astro) |

**Hydration** is the step in which client JavaScript attaches event handlers to server-rendered HTML by re-running the components. If server and client render different output (for example, by formatting a date in different time zones), you get a **hydration mismatch** warning and possibly a broken page.

## Build tooling — 🟡 P2

```mermaid
flowchart LR
    SRC["Source<br/>TS, JSX, CSS, assets"] --> TR["Transform<br/>strip types, JSX → JS"]
    TR --> G["Module graph<br/>from entry points"]
    G --> TS["Tree shaking<br/>drop unused exports"]
    TS --> CS["Code splitting<br/>per route / dynamic import()"]
    CS --> MIN["Minify + hash file names<br/>+ source maps"]
    MIN --> DIST["dist/ → web server or CDN"]
```

| Tool | Role |
|---|---|
| **Vite** | Development server serving native ES modules with instant updates; production bundling with Rolldown (a Rust bundler) since Vite 8 |
| webpack | Long-standing, highly configurable bundler; common in older enterprise applications |
| Rspack | Rust-based bundler compatible with most webpack configuration |
| esbuild | Very fast transformer and bundler; used inside the Angular CLI |
| TypeScript compiler | Type checking (`tsc --noEmit`), separate from bundling (Chapter 6) |

**Build-time versus runtime configuration.** Environment variables such as `VITE_API_URL` are **baked into the bundle** at build time. Enterprises usually want to build once and promote the same artefact from test to production, so put environment-specific settings in a small runtime file (for example `/config.json`, fetched at start-up or written by the deployment). **Never put secrets in frontend configuration**: everything in the bundle is public to anyone who can open the application.

**Source maps** map minified code back to your sources, which makes production errors readable. Upload them to your error-tracking tool, or serve them only on the internal network, rather than publishing them with the application.

**Browser support.** Check feature support against **Baseline** (features available in all major browsers) and define target browsers in a `browserslist` configuration. Enterprises often run managed browsers at fixed versions, and shop floors may have old tablets or kiosk browsers. Test on the actual devices.

## DevTools for professional debugging — 🔴 P1

| Panel | Professional uses |
|---|---|
| **Network** | Waterfall of requests and their timing (queueing, DNS, connection, TLS, waiting for the server, download); throttling; "Disable cache"; "Preserve log" across redirects; block a request to test failure handling; **Copy as cURL** to reproduce a request in the terminal; export a HAR file for a bug report |
| **Performance** | Record an interaction; flame chart of the main thread; long tasks (red corners); layout shifts; CPU throttling (4× or 6×) to simulate shop-floor PCs; the Interactions track for INP |
| **Memory** | Heap snapshots and comparisons; detached DOM nodes; allocation timeline |
| **Application** | Cookies (with attributes), storage, IndexedDB, service workers (update, unregister, go offline), Cache Storage, "Clear site data" |
| **Sources** | Breakpoints, conditional breakpoints, **logpoints** (logging without editing code), DOM-change breakpoints, fetch breakpoints, event-listener breakpoints, local overrides to edit a response or file |
| **Console** | `$0` (selected element), `copy(value)`, `console.table`, `queryObjects(Constructor)` to count live instances |
| **Lighthouse** | Lab audits for performance, accessibility, best practices and SEO |

> **Security:** HAR files and "Copy as cURL" output contain cookies, tokens and business data. Remove them before attaching the file to a ticket or sending it to a vendor.

**A typical investigation.** Report: "The approvals page takes 8 seconds on plant PCs."

1. Reproduce under realistic conditions: the same browser version, CPU throttling, the network profile of the plant, and a realistic data volume.
2. **Network panel:** the waterfall is a staircase of 40 requests, each waiting for the previous one: the frontend loads each approver's details one by one (an N+1 problem in the browser). **Fix:** a batch endpoint, or include the details in the list response.
3. **Performance panel:** a 1.2-second long task renders 5,000 rows. **Fix:** server-side pagination.
4. **Verify:** measure again under the same conditions, and add a RUM metric so the improvement is visible in production.

## Memory leaks in single-page applications — 🟡 P2

Single-page applications run for hours (a whole shift on a plant dashboard), so small leaks accumulate until the tab crashes.

**Common causes:** event listeners on `window` or `document` that are never removed; `setInterval` timers and subscriptions that outlive their component; unbounded caches (a `Map` that only grows); closures holding large data; **detached DOM nodes** (removed from the page but still referenced from JavaScript); chart or map library instances that are never destroyed.

**Finding a leak:**

1. Perform the suspected action several times (open and close the detail panel ten times), so the leak grows above the noise.
2. Take a heap snapshot, repeat the action, force garbage collection, and take another.
3. Compare the snapshots. Sort by size delta, and filter for `Detached` to find DOM nodes kept alive by JavaScript.
4. Follow the **retainers** path to the reference keeping the object alive; it usually leads to a listener, timer or cache.

## Common mistakes and professional practice — 🔴 P1

> **Common mistake:** measuring performance only on a developer laptop with a fast network and a small database. Test with CPU throttling, the users' real browsers and production-like data volumes.

> **Common mistake:** a long `max-age` on `index.html`. Users stay on the old version for days and lazy-loaded chunks fail after deployments.

> **Common mistake:** reflecting any `Origin` back in `Access-Control-Allow-Origin` together with `Allow-Credentials: true`. That lets any website read your users' data through their browsers. Use an explicit allow-list.

> **Common mistake:** secrets (API keys, client secrets) in frontend environment variables. They end up in the bundle and are visible to every user.

> **Common mistake:** a blank screen when JavaScript fails or a chunk fails to load. Add an error boundary (or Angular's global error handler) that shows a useful message and a reload option.

**Code review checklist for browser concerns:**

- Are long lists paginated or virtualised? Are there request waterfalls that could run in parallel or be batched?
- Do images have dimensions, and is the LCP element prioritised?
- Are cache headers set deliberately for HTML, hashed assets and API responses?
- Is sensitive data kept out of `localStorage`, URLs and logs?
- Are listeners, timers and subscriptions cleaned up?
- Is CORS configured with an explicit origin allow-list (or avoided by a same-origin deployment)?

## Explain it

**30 seconds:** "When you enter a URL, the browser checks caches, resolves DNS, opens a TCP and TLS connection or uses QUIC, sends the request and receives HTML. A renderer process parses it into the DOM, fetches CSS and JavaScript, builds the render tree and does layout, paint and compositing. For a single-page application, JavaScript then fetches data and renders the real content, which is why API waterfalls and bundle size dominate its load time. I measure the result with Core Web Vitals: LCP for loading, INP for responsiveness and CLS for stability."

**60 seconds, add:** "In practice I set caching so `index.html` is always revalidated and hashed assets are cached for a year, keep tokens out of JavaScript-readable storage, rely on HttpOnly SameSite cookies and a strict Content Security Policy, and avoid CORS by serving the API from the same origin where possible. When something is slow, I reproduce it with throttling, look at the network waterfall and the main-thread flame chart, fix the biggest cause and confirm it with real-user metrics."

## Discussion questions

- *Why does the same-origin policy not prevent CSRF?* → It stops reading cross-origin responses, not sending requests; the browser still attaches cookies to cross-site requests unless `SameSite` or CSRF tokens prevent it.
- *What triggers a CORS preflight?* → Non-simple requests: methods other than GET, HEAD and POST, custom headers, or content types other than form encodings and plain text (including `application/json`).
- *`no-cache` versus `no-store`?* → `no-cache` stores the response but revalidates before every use; `no-store` never stores it.
- *Why is INP usually the hardest metric for business applications?* → Data-heavy screens run large re-renders and calculations on each interaction, on modest hardware.
- *SSE or WebSocket for a production dashboard?* → SSE is simpler and enough for one-way server-to-client updates with automatic reconnection; WebSocket when the client also sends frequent messages.
- *How would you find a memory leak?* → Repeat the action, compare heap snapshots, look for detached nodes and growing object counts, and follow the retainers to the reference.

## Revision notes

- URL to page: caches, DNS, TCP and TLS (or QUIC), request, TTFB, parsing with the preload scanner, CSS and JS, then the SPA's data requests and rendering.
- The main thread runs JavaScript, input, style, layout and paint. Long tasks are over 50 ms; break them up or move them to workers. Batch DOM reads before writes.
- Core Web Vitals at the 75th percentile: LCP ≤ 2.5 s, INP ≤ 200 ms, CLS ≤ 0.1. Collect field data yourself for intranet applications.
- Caching: `index.html` with `no-cache`; hashed assets with `max-age=31536000, immutable`; private data with `private, no-store`; `ETag` and `304` for revalidation.
- Storage: HttpOnly cookies for sessions; never tokens in `localStorage`; IndexedDB for offline data; clear storage on logout on shared PCs.
- Origin = scheme + host + port. CORS lets a server allow cross-origin reads; credentials need an exact origin. Send CSP, HSTS, `nosniff`, a referrer policy and a permissions policy.
- Workers for heavy computation; service workers for offline use and caching strategies; SSE or WebSocket for push.
- Build once, configure at runtime, keep secrets out of bundles, and upload source maps privately.

## Exercises

1. **[Concept, Medium]** A user opens `https://portal.example.com/stock` for the first time in the morning, then again ten minutes later. List what happens in each case, which caches help the second time, and which steps cannot be cached for an SPA that loads live stock data.
2. **[Debug, Medium]** This code makes a table of 2,000 rows take 4 seconds to expand. Explain why and fix it:
   ```ts
   for (const cell of document.querySelectorAll<HTMLElement>('.qty-cell')) {
     cell.style.width = `${cell.parentElement!.clientWidth / 4}px`;
   }
   ```
3. **[Design, Medium]** Write `Cache-Control` headers for: `index.html`; `assets/app.4c1d9e.js`; `GET /api/me`; `GET /api/units-of-measure` (changes a few times a year); a monthly PDF report download containing salary data. Justify each.
4. **[Design, Medium]** Choose where to store each item and justify: the session identifier; the user's preferred table density; offline goods-receipt drafts on a warehouse tablet; 20 MB of material master data for offline lookups; the CSRF token; the last tab the user had open in a multi-step form.
5. **[Build, Medium]** Write a module Web Worker that validates an uploaded stock-count CSV (`materialId,bin,countedQty`) and posts progress messages every 5,000 rows, plus the main-thread code that shows the progress. Explain what would happen to the UI without the worker.
6. **[Debug, Hard]** A plant dashboard tab grows from 150 MB to 2 GB over an eight-hour shift and then crashes. Describe your DevTools investigation, list the three most likely causes in a React or Angular dashboard, and show a fixed version of a component that subscribes to a WebSocket and draws a chart.
7. **[Design, Medium]** Choose polling, SSE or WebSocket for each, and justify: a board showing the state of 200 machines updated every second; chat between shift supervisors; progress of a 3-minute report export; safety alarms that must appear within 2 seconds.
8. **[Build, Easy]** Write a Content Security Policy for an SPA that loads scripts and styles only from its own origin, calls its API on the same origin, opens a WebSocket to `wss://portal.example.com`, must never be framed, and should report violations. How would you roll it out without breaking production?

<!-- SOLUTIONS -->

### Exercise 1 — First and second visit

**First visit:** DNS lookup; TCP and TLS handshakes (or QUIC); request for `/stock`, which the server answers with `index.html`; the parser and preload scanner request the CSS and JavaScript bundles; the JavaScript runs, the router renders the stock page and requests `/api/stock?plant=…`; the response is rendered. Every resource comes from the network.

**Ten minutes later:** DNS is cached; the connection may still be open (HTTP/2 keeps connections alive) or is quickly re-established, with TLS session resumption. `index.html` is revalidated (`no-cache`) and usually returns `304`. The hashed bundles are served from the HTTP cache (or a service worker) with no network request. The **API data cannot be cached** in the same way because it is live and private: that request and its server time remain, along with rendering. The second load is therefore dominated by API latency and JavaScript execution, which is where to optimise (fast endpoints, parallel requests, caching on the server).

### Exercise 2 — Forced synchronous layout

Each iteration *reads* `clientWidth` (which needs up-to-date layout) after the previous iteration *wrote* a width, so the browser recalculates the layout of the table 2,000 times.

```ts
const cells = [...document.querySelectorAll<HTMLElement>('.qty-cell')];
const widths = cells.map((c) => c.parentElement!.clientWidth / 4);   // reads: one layout
cells.forEach((c, i) => { c.style.width = `${widths[i]}px`; });      // writes: batched
```

Better still, remove the JavaScript: set the width in CSS (`width: 25%` or a grid template) and let the layout engine do it in one pass.

### Exercise 3 — Cache headers

| Resource | Header | Reason |
|---|---|---|
| `index.html` | `Cache-Control: no-cache` (with an `ETag`) | Always revalidated so deployments take effect immediately; `304` keeps it cheap |
| `assets/app.4c1d9e.js` | `Cache-Control: public, max-age=31536000, immutable` | The hash changes with the content, so the file never changes under the same name |
| `GET /api/me` | `Cache-Control: private, no-store` | Personal data; must never be stored by shared caches or reused after logout |
| `GET /api/units-of-measure` | `Cache-Control: private, max-age=3600` plus an `ETag` (or `public` if not sensitive and not behind authentication) | Rarely changes; revalidation is cheap |
| Salary PDF | `Cache-Control: private, no-store` and `Content-Disposition: attachment` | Highly sensitive; must not remain in the browser cache on a shared machine |

### Exercise 4 — Storage choices

| Data | Storage | Reason |
|---|---|---|
| Session identifier | `HttpOnly; Secure; SameSite=Lax` cookie, ideally with the `__Host-` prefix | JavaScript, and so XSS, cannot read it |
| Table density preference | `localStorage` | Not sensitive; should survive restarts |
| Offline goods-receipt drafts | IndexedDB, each with an idempotency key and a sync status | Structured, potentially large, asynchronous, survives restarts |
| 20 MB material master data | IndexedDB (or Cache Storage for the raw responses), with a version number for refresh | Too large for `localStorage`; needs indexes for lookups |
| CSRF token | A cookie readable by JavaScript (the double-submit pattern, as with Angular's `XSRF-TOKEN`) or in memory from an API response | It must be readable to be sent as a header; it is useless to an attacker without the session cookie |
| Last tab of a multi-step form | `sessionStorage` or the URL | Per-tab state that should not leak into other tabs |

### Exercise 5 — CSV validation in a worker

```ts
// csv-worker.ts (module worker)
type Row = { materialId: string; bin: string; countedQty: number };
type Out =
  | { type: 'progress'; done: number; total: number }
  | { type: 'done'; rows: Row[]; errors: string[] };

const send = (msg: Out) => postMessage(msg);

self.onmessage = (e: MessageEvent<string>) => {
  const lines = e.data.split(/\r?\n/).filter((l) => l.trim() !== '');
  const body = lines.slice(1);                    // skip the header
  const rows: Row[] = [];
  const errors: string[] = [];
  body.forEach((line, i) => {
    const [materialId = '', bin = '', qty = ''] = line.split(',').map((s) => s.trim());
    const countedQty = Number(qty);
    if (!materialId || !bin || !Number.isInteger(countedQty) || countedQty < 0) {
      errors.push(`Line ${i + 2}: invalid row "${line.slice(0, 60)}"`);
    } else {
      rows.push({ materialId, bin, countedQty });
    }
    if ((i + 1) % 5000 === 0) send({ type: 'progress', done: i + 1, total: body.length });
  });
  send({ type: 'done', rows, errors });
};
```

```ts
// main thread
const worker = new Worker(new URL('./csv-worker.ts', import.meta.url), { type: 'module' });
const progress = document.querySelector('progress')!;
worker.onmessage = (e: MessageEvent<Out>) => {
  if (e.data.type === 'progress') {
    progress.max = e.data.total;
    progress.value = e.data.done;
  } else {
    showSummary(e.data.rows.length, e.data.errors);
    worker.terminate();
  }
};
input.addEventListener('change', async () => {
  const file = input.files?.[0];
  if (file) worker.postMessage(await file.text());
});
```

Without the worker, the loop would run as one long task on the main thread: the page would freeze, the progress bar could not update, and the browser might offer to kill the page. The naive `split(',')` does not handle quoted fields containing commas; a real implementation uses a CSV parser library (which can also run inside the worker). The server must validate the upload again.

### Exercise 6 — Leak investigation

**Investigation:** reproduce faster by simulating a shift (speed up the update rate or leave it running for 30 minutes) while watching memory in the Performance monitor; take heap snapshots at intervals and compare them; look for growing counts of arrays, chart objects, listeners and `Detached` elements; follow the retainers.

**Most likely causes:**

1. Data arrays that only grow: every WebSocket message is appended to a history array and nothing is trimmed.
2. Subscriptions, listeners or chart instances created on every re-render or re-mount and never cleaned up.
3. Reconnection logic that opens a new WebSocket without closing the old one, so both deliver messages.

```tsx
function LineTrend({ lineId }: { lineId: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const chart = createChart(canvasRef.current!);          // one chart per mount
    const points: { t: number; v: number }[] = [];
    const ws = new WebSocket(`wss://portal.example.com/ws/lines/${lineId}`);

    ws.onmessage = (e) => {
      const p = JSON.parse(e.data) as { t: number; v: number };
      points.push(p);
      if (points.length > 3600) points.splice(0, points.length - 3600);   // bounded: last hour
      chart.update(points);
    };

    return () => {                                            // runs on unmount and lineId change
      ws.close();
      chart.destroy();
    };
  }, [lineId]);

  return <canvas ref={canvasRef} aria-label={`Output trend for line ${lineId}`} />;
}
```

### Exercise 7 — Choosing a transport

| Need | Choice | Reason |
|---|---|---|
| 200 machines, updates every second | SSE (or WebSocket if the gateway already provides one), with updates batched per second | One-way, frequent; SSE reconnects automatically; batching avoids 200 messages a second |
| Supervisor chat | WebSocket | Two-way, low latency, many small messages in both directions |
| 3-minute export progress | SSE, or polling every 2–5 seconds | Simple and short-lived; polling is acceptable at this frequency |
| Safety alarms within 2 seconds | SSE or WebSocket with a heartbeat, plus a visible "connection lost" state and a server-side escalation path | Polling every second is wasteful; more importantly, a browser tab is not a safety system, so alarms must also be delivered by other channels |

### Exercise 8 — Content Security Policy

```http
Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self';
  img-src 'self' data:; font-src 'self'; connect-src 'self' wss://portal.example.com;
  object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none';
  report-to csp
Reporting-Endpoints: csp="https://portal.example.com/api/csp-reports"
```

(The header is shown on several lines for readability; it is sent as one line.)

**Roll-out:** first send it as `Content-Security-Policy-Report-Only` for a week or two and review the reports: they reveal inline scripts, third-party widgets and inline styles that would break. Frameworks that inject `<style>` elements at runtime (Angular component styles, some CSS-in-JS libraries) need a **nonce** (`style-src 'self' 'nonce-…'`, generated per response; Angular reads it from `ngCspNonce`) rather than `'unsafe-inline'`. Fix the violations, then switch to the enforcing header and keep monitoring reports.
