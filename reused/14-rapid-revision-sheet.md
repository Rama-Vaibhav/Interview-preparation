# 14 · Rapid Revision Sheet (read this in the morning, 30–40 min)

> Everything here is explained in depth in modules 01–13. This page is the **compressed memory**: facts, comparisons and one-liners to say out loud.

---

## 0. Interview-day script

| Moment | Say / do |
|---|---|
| "Tell me about yourself" (60 s) | Present → key skills (React, Node, SQL, AWS) → one project highlight with a number → why this role. |
| Don't know something | "I haven't used that directly, but here's how I'd reason about it…" Never bluff. |
| Ambiguous question | "Can I clarify…?" Then state your assumption. |
| Coding | Restate → examples/edge cases → brute force → optimize → code while talking → dry run → complexity. |
| System design | Requirements → estimates → API → data model → diagram → deep dive → trade-offs. |
| Every answer | **What → How it works → Example → Trade-off.** End with "…and in my project I used it for X." |
| Seniority phrases | "It depends on…", "The trade-off is…", "I'd measure first…", "The source of truth is…", "That's idempotent because…" |

---

## 1. HTML & CSS

- **Rendering:** HTML → DOM, CSS → CSSOM → render tree → layout → paint → composite. CSS is render-blocking; sync `<script>` is parser-blocking.
- **async vs defer:** `defer` = download in parallel, run in order after parsing (default choice). `async` = run as soon as downloaded, no order (analytics). `type="module"` is deferred by default.
- **Semantic HTML:** `header nav main article section aside footer`, `button` not `div onclick`. Gives a11y, SEO, keyboard support for free.
- **a11y:** labels on inputs, alt text, contrast, focus visible, keyboard navigation, ARIA only when no native element exists.
- **Specificity:** inline (1,0,0,0) > ID (0,1,0,0) > class/attr/pseudo-class (0,0,1,0) > element (0,0,0,1). `!important` beats all; later rule wins ties.
- **Box model:** content + padding + border + margin. `box-sizing: border-box` → width includes padding + border.
- **Position:** `static` (default) · `relative` (offset, keeps space, creates containing block) · `absolute` (removed from flow, relative to nearest positioned ancestor) · `fixed` (viewport) · `sticky` (relative until threshold).
- **Flex vs Grid:** Flex = 1-D (row OR column, content-driven). Grid = 2-D (rows AND columns, layout-driven). Center anything: `display:grid; place-items:center` or flex + `justify-content` + `align-items`.
- **Units:** `rem` (root font) for type/spacing, `%`/`fr`/`vw` for layout, `em` relative to parent font, `px` for borders.
- **Responsive:** mobile-first `min-width` media queries, fluid grids, `clamp()`, responsive images (`srcset`), container queries.
- **z-index not working?** A parent creates a **stacking context** (`opacity<1`, `transform`, `position`+`z-index`), and z-index only competes within the same context.
- **Animate cheaply:** `transform` + `opacity` (compositor only); avoid animating `width/top` (layout).

## 2. JavaScript core

| Concept | One-liner |
|---|---|
| Execution context | Creation phase (hoist, scope, `this`) → execution phase. Call stack = LIFO of contexts. |
| Hoisting | `var` → undefined; `let/const` → TDZ (ReferenceError); function declarations fully hoisted. |
| Scope | Lexical: decided by where code is written. Block (`let/const`), function, global. |
| Closure | Function + the variables from where it was defined; captures *variables*, not values. Uses: privacy, debounce, memoize, hooks. |
| `this` | Decided by call-site: `new` > `call/apply/bind` > `obj.method()` > default (undefined in strict). Arrows inherit `this`. |
| Prototype | Objects delegate property lookup up the `[[Prototype]]` chain; `class` = sugar over this. |
| `==` vs `===` | `==` coerces types (`[]==![]` true, `null==undefined` true); always use `===`. |
| Primitives vs refs | 7 primitives copied by value; objects/arrays/functions by reference. |
| Shallow vs deep | spread = shallow; `structuredClone` = deep (no functions). |
| `map/filter/reduce` | transform / select / accumulate; all return new values (don't mutate). |
| Truthy/falsy | Falsy: `false 0 -0 0n "" null undefined NaN`. Everything else truthy (`[]`, `{}`, `"0"`). |
| `null` vs `undefined` | Intentional empty vs not assigned. `typeof null === "object"` (bug). |
| `??` vs `\|\|` | `??` only falls back on null/undefined; `\|\|` on any falsy (0, ""). |
| GC | Mark-and-sweep from roots; leaks = unintended references (listeners, timers, caches, detached DOM). |

**Event loop (say this):** "JS is single-threaded with a call stack. Async work goes to Web APIs or libuv. When the stack is empty, the loop **drains all microtasks** (promise callbacks, `queueMicrotask`, code after `await`), then takes **one macrotask** (setTimeout, I/O, events), and the browser may render between macrotasks."

**Order:** sync → `process.nextTick` (Node CJS) → microtasks → (render) → next macrotask.

| Promise API | Behaviour |
|---|---|
| `all` | all fulfil, or first rejection (others keep running) |
| `allSettled` | waits for all, never rejects |
| `race` | first to settle |
| `any` | first to fulfil; `AggregateError` if all reject |

- **async/await:** async fn always returns a promise; sync until first `await`; use `try/catch`; `return await` inside try. Run independent awaits in parallel with `Promise.all`.
- **`forEach` + async** doesn't wait → use `for…of` or `Promise.all(map)`.
- **fetch** doesn't reject on 404/500 → check `res.ok`. Cancel with `AbortController`.
- **Debounce** = wait until calls stop (search). **Throttle** = at most once per interval (scroll).
- **Delegation** = one listener on parent + `e.target.closest()`. Capture → target → bubble.
- **`preventDefault`** cancels the browser action; **`stopPropagation`** stops bubbling.
- **ES modules:** static `import/export`, live bindings, strict mode, tree-shakable, deferred.

## 3. React

| Topic | Key point |
|---|---|
| What React does | Declarative UI = f(state); components; VDOM diffing → minimal DOM updates. |
| Re-render triggers | State change, parent re-render, context change. **Not** props alone. |
| Render vs commit | Render = call components, diff (pure, interruptible). Commit = apply DOM changes, run effects. |
| Reconciliation | Different type → replace subtree; same type → update props; lists matched by **key**. |
| Keys | Stable unique IDs; index keys break state on reorder/delete. Change key to reset state. |
| State | Immutable updates; updater `setX(prev => …)` when based on previous; batched in React 18+. |
| useEffect | Sync with external systems *after* paint; deps compared with `Object.is`; **cleanup** on re-run/unmount; not for derived data. |
| Effect pitfalls | Object/function deps → infinite loop; missing deps → stale closure; races → AbortController/ignore flag. |
| useRef | Mutable box that doesn't re-render (DOM nodes, timers, previous value). |
| useMemo / useCallback | Cache value / function identity; only for expensive work or memoized children / deps. |
| React.memo | Skip re-render if props shallow-equal; broken by inline objects/functions. |
| useReducer | Complex related state with explicit actions; pure reducer. |
| Context | Dependency injection, not a state manager; all consumers re-render on value change. Split + memoize value. |
| Custom hooks | Reuse *stateful logic* (`useFetch`, `useDebounce`); each call has its own state. |
| Rules of hooks | Top level only, only in components/hooks (call order identifies state). |
| Controlled vs uncontrolled | React state vs DOM holds value; big forms → React Hook Form + Zod. |
| Error boundaries | Catch render errors in children (class component or `react-error-boundary`); not event handlers/async. |
| lazy + Suspense | Code-split routes/heavy components; fallback while loading. |
| Strict Mode | Dev only: double render + effect mount/unmount/mount to expose impure code and missing cleanup. |
| CSR / SSR / SSG / RSC | Client renders / server HTML per request + hydration / build-time HTML / server-only components (no JS shipped). |
| Hydration mismatch | Server HTML ≠ first client render (dates, `Math.random`, `window` checks). |
| State choice | Server state → TanStack Query · URL state → router params · global client → Context/Zustand/RTK · local → useState. |
| Protected routes | `RequireAuth` → `<Navigate>` if no user. UX only: **the API enforces security**. |
| React 19 | Actions, `useActionState`, `useOptimistic`, `use()`, ref as prop, React Compiler (auto-memo). |

## 4. Node.js & Express

- **Node** = V8 (runs JS) + libuv (event loop, async I/O, **thread pool of 4**: fs, dns.lookup, crypto, zlib).
- **Event loop phases:** timers → pending → poll (I/O) → check (`setImmediate`) → close; nextTick + promises between each callback.
- **1,000 requests:** one thread starts each, hands off I/O, serves others while waiting; callbacks resume on completion. **Blocking = CPU/sync work** → worker threads or queues.
- **Scale:** stateless instances × cores (cluster/PM2/containers) behind an LB.
- **Workers vs child_process vs cluster:** CPU JS in parallel · external programs · multiple processes sharing a port.
- **Streams:** chunks + backpressure; use `pipeline()`. Buffer = raw bytes.
- **CJS vs ESM:** `require`/`module.exports` (sync) vs `import/export` (static, top-level await).
- **Middleware:** `(req, res, next)` in order; error middleware `(err, req, res, next)` registered **last**. Order: helmet → cors → body parsers → logger → routes → 404 → error handler.
- **Express 5:** async errors forwarded automatically; `req.query` is a getter (store validated data in `req.validated`).
- **Layers:** routes → middleware → controller (HTTP) → service (business, transactions) → repository (SQL). `app.js` vs `server.js`.
- **Production musts:** Zod validation, central error handler, structured logs (pino) + request IDs, env validation, helmet, CORS whitelist, rate limit, graceful shutdown (SIGTERM), health/readiness checks, DB pool, timeouts.
- **Pool:** reuse connections; size × instances < DB `max_connections`; release in `finally`; PgBouncer at scale.
- **Uploads:** pre-signed S3 URLs; validate magic bytes; never local disk.
- **Background jobs:** BullMQ/SQS for email, PDFs, images; retries + DLQ; return 202.

## 5. HTTP / REST / Networking

| Method | Use | Safe | Idempotent |
|---|---|---|---|
| GET | read | ✅ | ✅ |
| POST | create / action | ❌ | ❌ (use Idempotency-Key) |
| PUT | replace whole | ❌ | ✅ |
| PATCH | partial update | ❌ | not guaranteed |
| DELETE | remove | ❌ | ✅ |

| Code | Meaning | Code | Meaning |
|---|---|---|---|
| 200 | OK | 401 | not authenticated |
| 201 | created (+Location) | 403 | authenticated, not allowed |
| 202 | accepted (async) | 404 | not found |
| 204 | no content | 409 | conflict (duplicate, version) |
| 301/308 | permanent redirect | 422 | validation failed |
| 302/307 | temporary redirect | 429 | rate limited |
| 304 | not modified (ETag) | 500 | server bug |
| 400 | bad request | 502/503/504 | bad gateway / unavailable / gateway timeout |

- **REST:** resources (plural nouns), HTTP verbs, stateless, cacheable, uniform interface. Actions → `POST /orders/9/cancel`.
- **Typing a URL:** cache/HSTS → DNS → TCP (SYN, SYN-ACK, ACK) → TLS 1.3 (1-RTT) → HTTP request → LB → app → DB → response → parse HTML → DOM/CSSOM → render → subresources.
- **CORS:** browser-enforced; server opts in with `Access-Control-Allow-Origin`; non-simple requests → OPTIONS preflight; credentials need an exact origin, not `*`. Doesn't stop CSRF or curl.
- **Cookies vs sessions vs JWT:** storage/transport vs server-side state vs signed self-contained token.
- **HTTPS/TLS:** encryption + integrity + server authentication; asymmetric handshake → symmetric session keys. HSTS forces HTTPS.
- **TCP vs UDP:** reliable/ordered vs fast/no guarantees. **HTTP/2** = multiplexing over one TCP connection; **HTTP/3** = QUIC over UDP (no TCP head-of-line blocking).
- **Real-time:** polling < long polling < **SSE** (server→client, auto-reconnect) < **WebSocket** (full duplex).
- **Pagination:** offset (simple, slow deep) vs **cursor/keyset** (fast, stable).
- **Caching headers:** `Cache-Control: max-age / no-cache (revalidate) / no-store (never)`, `ETag` + `If-None-Match` → 304.
- **Versioning:** `/v1` in URL, additive changes, deprecate with notice. **Docs:** OpenAPI.

## 6. SQL & NoSQL

**Logical execution order:** `FROM/JOIN → WHERE → GROUP BY → HAVING → SELECT (window fns) → DISTINCT → ORDER BY → LIMIT`

| Must-know | One-liner |
|---|---|
| Joins | INNER (match) · LEFT (all left) · RIGHT · FULL · CROSS · SELF. LEFT + `IS NULL` = anti-join. |
| WHERE vs HAVING | rows before grouping vs groups after. |
| NULL | 3-valued logic; `IS NULL`; aggregates ignore NULL except `COUNT(*)`; `NOT IN` + NULL → no rows (use NOT EXISTS). |
| Window fns | `ROW_NUMBER` 1234 · `RANK` 1224 · `DENSE_RANK` 1223 · `SUM() OVER (ORDER BY)` running total · `LAG/LEAD`. |
| Index | B+ tree: O(log n) lookup + range + sorted reads; slows writes. |
| Composite | Leftmost prefix; equality first, then range/sort. `(a,b)` serves `a` and `a,b`, not `b`. |
| Index killers | function on column, leading `%`, implicit casts, low selectivity, OR across columns. |
| Covering index | All needed columns in the index → index-only scan. |
| Clustered | InnoDB clusters on PK; Postgres = heap + secondary indexes. |
| EXPLAIN ANALYZE | Seq Scan on big table, sorts spilling, estimate ≠ actual, nested loops. |
| Normalization | 1NF atomic · 2NF whole key · 3NF nothing but the key. Denormalize deliberately (order price snapshot). |
| ACID | Atomic · Consistent · Isolated · Durable (WAL). |
| Isolation | RU (dirty) → **RC** (PG default) → **RR** (MySQL default) → Serializable. Anomalies: dirty, non-repeatable, phantom, lost update. |
| MVCC | Readers see snapshots; readers don't block writers. |
| Locking | Pessimistic `SELECT … FOR UPDATE` · optimistic `version` column → 409 · atomic `UPDATE … WHERE stock >= q`. |
| Deadlock | Circular wait; DB kills one; lock in consistent order, short txns, retry. |
| N+1 | 1 list query + N item queries → JOIN / eager load / `WHERE id = ANY($1)`. |
| SQL injection | Parameterized queries; whitelist identifiers (ORDER BY). |

**Templates to write from memory:**
```sql
-- 2nd highest
SELECT MAX(salary) FROM employees WHERE salary < (SELECT MAX(salary) FROM employees);
-- Nth highest / top N per group
SELECT * FROM (SELECT e.*, DENSE_RANK() OVER (PARTITION BY dept_id ORDER BY salary DESC) r FROM employees e) x WHERE r <= 3;
-- duplicates
SELECT email, COUNT(*) FROM users GROUP BY email HAVING COUNT(*) > 1;
-- never ordered
SELECT c.* FROM customers c WHERE NOT EXISTS (SELECT 1 FROM orders o WHERE o.customer_id = c.id);
-- running total
SELECT order_date, amount, SUM(amount) OVER (ORDER BY order_date, id) AS running FROM orders;
-- employee earning more than manager
SELECT e.name FROM employees e JOIN employees m ON e.manager_id = m.id WHERE e.salary > m.salary;
```

**MongoDB:** documents (BSON, 16 MB) in collections. **Embed** when read together and bounded (order items, addresses); **reference** when unbounded or shared (reviews). Aggregation: `$match → $group → $sort → $project`, `$lookup` = left join. Index rule **ESR** (Equality, Sort, Range). Replica set = HA (primary + secondaries); sharding = horizontal split by shard key (avoid monotonic keys).

**SQL vs NoSQL:** relational + transactions + constraints → Postgres; flexible documents/huge write scale → Mongo/Dynamo; Postgres JSONB is the middle ground. **CAP:** during a partition choose C or A (payments → C; likes → A).

## 7. Auth & Security

| Topic | Remember |
|---|---|
| AuthN vs AuthZ | Who you are (401) vs what you can do (403). |
| Passwords | **Argon2id / bcrypt (cost ~12)**, salted, slow. Never SHA-256/MD5/encryption. |
| JWT | `header.payload.signature`, base64url, signed **not encrypted**; verify signature, `exp`, `iss/aud`, pin algorithm. |
| Tokens | Access 5–15 min (memory/cookie) + refresh 7–30 d (**HttpOnly Secure SameSite cookie**, hashed in DB, **rotated**, reuse → revoke family). |
| Storage | No long-lived tokens in localStorage (XSS-readable). |
| Sessions vs JWT | Sessions: instant revoke, needs Redis. JWT: stateless, hard to revoke. |
| OAuth / OIDC | OAuth = delegated authorization; OIDC = login (ID token). SPA/mobile → Authorization Code + **PKCE**. |
| RBAC + ownership | Role middleware + `WHERE id=$1 AND user_id=$2` (prevents **IDOR**, OWASP API #1). |
| XSS | Script injection. React escapes; avoid `dangerouslySetInnerHTML` (DOMPurify); CSP; validate URLs; HttpOnly cookies. |
| CSRF | Cookies auto-sent cross-site. **SameSite**, Origin check, CSRF token, no state-changing GET. CORS ≠ CSRF defence. |
| SQLi / NoSQLi | Parameterize / validate types (block `{"$ne": null}`). |
| Clickjacking | `frame-ancestors 'none'` / `X-Frame-Options: DENY`. |
| Brute force | Rate limit per IP + account (Redis), backoff, CAPTCHA, MFA, generic errors + dummy hash (no enumeration). |
| Headers | helmet: CSP, HSTS, nosniff, frame options, referrer policy. |
| Secrets | Env + Secrets Manager; never in Git or frontend; rotate if leaked; OIDC in CI. |
| Cookie flags | `HttpOnly; Secure; SameSite=Lax/Strict; Path; Max-Age`. `SameSite=None` requires `Secure`. |

**Secure login in one breath:** "HTTPS → validate + rate-limit → look up user → constant-time hash compare (dummy hash if missing) → short access token + rotating refresh token in HttpOnly cookies → refresh token hash stored → every protected route verifies the token and checks role + ownership → refresh rotates with reuse detection → logout revokes and clears cookies."

## 8. E-commerce architecture essentials

- **Flow:** browse (CDN + cache) → cart (DB/Redis, upsert) → checkout: **transaction** {create order `PENDING_PAYMENT` + items with price snapshot + atomic stock decrement} → payment intent with **Idempotency-Key** → gateway → **signed webhook = source of truth** → `PAID` → outbox event → email/invoice/shipping via queue.
- **Order states:** `PENDING_PAYMENT → PAID → SHIPPED → DELIVERED`, plus `CANCELLED/REFUNDED`; unpaid timeout job releases stock.
- **Oversell:** `UPDATE products SET stock = stock - $q WHERE id = $id AND stock >= $q` + `CHECK (stock >= 0)`.
- **Duplicates:** idempotency key with unique constraint; disable button (UX only).
- **Lost events:** **outbox** (event row in the same txn). **Multi-service rollback:** **saga** with compensations.
- **Money:** integer paise/cents or `NUMERIC`, never float; prices recomputed on the server, never trusted from the client.

## 9. Git, Docker, CI/CD, AWS

- **Git areas:** working dir → staging (`add`) → local repo (`commit`) → remote (`push`). `fetch` ≠ `pull` (fetch + merge).
- **merge vs rebase:** merge commit, preserves history vs linear, rewrites hashes; never rebase shared branches. **reset** (move pointer, local) vs **revert** (new undo commit, shared). Lost work → `git reflog`.
- **Conflicts:** understand both sides → edit → test → `add` → continue.
- **Docker:** image (template) vs container (running instance); containers share the kernel (vs VMs: full OS). Good Dockerfile: multi-stage, slim base, copy `package*.json` first (layer cache), `npm ci --omit=dev`, non-root, exec-form `CMD`, `.dockerignore`.
- **Compose:** local multi-service stack (api + postgres + redis).
- **CI/CD:** PR → lint/test/build → merge → build image (tag = git SHA) → push to registry → deploy staging → smoke test → prod (rolling/blue-green/canary) → monitor → rollback = previous tag.
- **Nginx:** reverse proxy, TLS termination, static files, gzip, load balancing, SPA fallback `try_files $uri /index.html`.
- **AWS map:** Route 53 (DNS) · CloudFront (CDN) · S3 (static/files) · ALB · ECS Fargate/EC2 (compute) · RDS (Postgres) · ElastiCache (Redis) · SQS (queue) · Secrets Manager · CloudWatch · IAM · ACM (certs) · VPC (private subnets for DB).
- **Zero downtime:** health checks + rolling deploy + graceful shutdown + backward-compatible migrations (expand → migrate → contract).

## 10. System design

**Framework (say it first):** "Let me clarify functional and non-functional requirements, do rough estimates, define the API and data model, draw the high-level design, then deep-dive into bottlenecks and trade-offs."

| Building block | One-liner |
|---|---|
| Load balancer | Spread traffic, health checks, L4/L7, TLS termination. |
| Cache | Cache-aside + TTL + delete on write; watch stampedes; Redis/CDN. |
| Replication | Primary writes, replicas read; replica lag → read-your-writes from primary. |
| Sharding | Split by key; last resort; consistent hashing minimizes movement. |
| Queue | Decouple, absorb spikes, retry, DLQ; consumers must be idempotent. |
| Rate limiting | Token bucket (bursts) / sliding window; Redis atomic; 429. |
| CAP / consistency | Strong for money/stock; eventual for feeds/counters. |
| Resilience | Timeouts, retries + backoff + jitter, circuit breaker, idempotency, graceful degradation. |
| Observability | Logs (why) + metrics (what, RED) + traces (where); alert on p99/SLOs. |
| Monolith vs micro | Start modular monolith; split for team/scale pain; DB per service + events. |

**Five designs in one line each:**
- **URL shortener:** base62 ID → KV/SQL; Redis + CDN for 100:1 reads; 302 + async analytics via queue.
- **E-commerce:** catalog (cache + search engine), cart, order (ACID), payment (idempotent + webhooks), inventory (atomic/reservations), notifications (queue).
- **Chat:** WebSocket gateways + Redis pub/sub fan-out; messages partitioned by conversation with sequence numbers; persist then deliver; presence with TTL; push for offline.
- **Notifications:** event → queue → preference check → store → channel workers (email/SMS/push/in-app SSE) with retries, DLQ, idempotency, rate limits.
- **Task manager:** Postgres (workspace → project → board → task), RBAC per workspace, real-time via WebSocket/SSE, optimistic locking for edits, activity log, fractional ranking for drag-and-drop.

## 11. Coding patterns

| Signal in the problem | Pattern | Complexity |
|---|---|---|
| "Find pair / seen before / count" | HashMap/Set | O(n) |
| Sorted array, pairs, palindrome | Two pointers | O(n) |
| Contiguous subarray/substring | Sliding window | O(n) |
| Brackets, "next greater", undo | Stack | O(n) |
| Levels, shortest path (unweighted) | Queue + BFS | O(V+E) |
| Sorted + search / "minimum that works" | Binary search | O(log n) |
| Max subarray sum | Kadane | O(n) |
| Overlapping subproblems | Memoization / DP | varies |

**Must write from memory:** reverse string, palindrome, frequency count, remove duplicates (`[...new Set(arr)]`), flatten (recursive), debounce, throttle, `Promise.all` polyfill, deep clone, two sum (map), valid parentheses (stack), group anagrams (sorted-key map), binary search.

## 12. The 15 questions most likely tomorrow

1. Walk me through your project (30 s + 3 min versions).
2. Event loop + output question.
3. Closures (+ the `var` loop).
4. `let/const/var`, hoisting.
5. useEffect: dependencies, cleanup, infinite loop.
6. Why components re-render / keys / memo.
7. How Node handles concurrency; what blocks it.
8. Express middleware + error handling.
9. REST methods, PUT vs PATCH, status codes, idempotency.
10. JWT vs sessions; where to store tokens.
11. XSS / CSRF / SQL injection prevention.
12. SQL: joins, second-highest salary, GROUP BY/HAVING, indexes.
13. SQL vs NoSQL choice.
14. Deploy flow: Docker → CI/CD → AWS.
15. One small system design (URL shortener / e-commerce checkout).

---

### Final 5-minute checklist before the interview
- [ ] 30-second intro + 30-second project pitch said out loud
- [ ] One challenge story + one debugging story + one performance number ready
- [ ] Event loop order: sync → microtasks → macrotask
- [ ] 401 vs 403, PUT vs PATCH, idempotent methods
- [ ] Token storage answer: HttpOnly cookie + short access token + rotation
- [ ] Oversell fix (atomic UPDATE) + duplicate-order fix (idempotency key)
- [ ] Two questions to ask *them* (e.g. "What does a typical feature go through from idea to production here?" / "What would success look like in my first 90 days?")

**You've got this. Explain your thinking, be honest about what you don't know, and connect everything back to real trade-offs.** 🚀
