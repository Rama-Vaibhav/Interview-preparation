# Module 11 · Project-Based Interview Questions

> Interviewers use your project to test whether your knowledge is **real**. A strong project explanation is often the single biggest factor in a full stack interview. **Golden rule: never claim anything you can't defend two follow-ups deep.** If you didn't build it, say "my teammate built that part; here's how it worked."

---

## 17.1 The 10-step structure (memorize this order)

```mermaid
flowchart LR
    A["1 Problem<br/>who, what pain"] --> B["2 Stack<br/>+ WHY"] --> C["3 Architecture<br/>diagram in words"] --> D["4 FE ↔ BE<br/>communication"] --> E["5 Data<br/>model"]
    E --> F["6 Auth"] --> G["7 Challenges"] --> H["8 Debugging<br/>story"] --> I["9 Performance"] --> J["10 Improvements"]
```

| Step | What to cover | Time |
|---|---|---|
| 1. Problem | Who uses it, what problem, scale (even if small: "~50 test users") | 15 s |
| 2. Stack + why | Each choice with a **reason** and an **alternative you considered** | 20 s |
| 3. Architecture | Client → API → DB (+ cache/queue/storage), deployment | 20 s |
| 4. FE ↔ BE | REST/JSON, API client, auth cookies, error handling, state management | 15 s |
| 5. Data | Main entities, relationships, key constraints/indexes | 15 s |
| 6. Auth | Hashing, tokens/sessions, cookies, roles | 15 s |
| 7. Challenges | 1–2 real technical problems | 30 s |
| 8. Debugging | Symptom → hypothesis → tool → root cause → fix → prevention | 30 s |
| 9. Performance | What you measured, what you changed, result | 20 s |
| 10. Improvements | Honest limitations + what you'd do next | 15 s |

**Total ≈ 3–4 minutes** for the full walkthrough. Have a **30-second version** too.

---

## 17.2 Complete sample project explanation

> **Sample project: "ShopKart": a full stack e-commerce web app** (React + Node/Express + PostgreSQL + Redis). Adapt the structure to YOUR project; replace details with what you actually built.

### 30-second version
"ShopKart is a full stack e-commerce app where users can browse and search products, manage a cart, and check out with online payment, and admins manage products and orders. The frontend is React with React Router and TanStack Query; the backend is a layered Node and Express REST API with PostgreSQL, Redis for caching and rate limiting, and JWT auth in HttpOnly cookies. It's containerized with Docker and deployed with CI/CD. The most interesting part was making checkout safe against duplicate orders and overselling."

### Full walkthrough (~3–4 minutes)

**1. Problem.** "I wanted to build something that covers the hard parts of real product engineering: authentication, transactional data, payments, and performance, rather than a simple CRUD app. ShopKart lets customers browse a catalog, search with filters, add to cart, and pay; admins manage inventory and orders through a dashboard."

**2. Stack and why.**
- "**React** with Vite for a component-based, interactive UI; **TanStack Query** for server state because it handles caching, refetching, and race conditions that I was otherwise writing by hand in `useEffect`; React Router for routing with lazy-loaded admin routes."
- "**Node + Express** because the API is I/O-bound (DB calls, payment API) which fits Node's non-blocking model, and using JavaScript on both ends let me share Zod validation schemas between frontend and backend."
- "**PostgreSQL** over MongoDB because orders, payments, and inventory are relational and need multi-row ACID transactions and constraints. I used JSONB only for category-specific product attributes."
- "**Redis** for caching product pages and rate-limit counters, shared across instances."

**3. Architecture.** "It's a three-tier architecture. The React build is served as static files through a CDN. API calls go to `/api/v1`, through a load balancer, to stateless Express instances. The API is layered: routes, then middleware for auth and validation, then controllers, services with business logic, and repositories with parameterized SQL. PostgreSQL is the source of truth, Redis is the cache, and slow tasks like confirmation emails go to a BullMQ queue processed by a worker. Everything runs in Docker; GitHub Actions runs tests and deploys."

**4. Frontend–backend communication.** "REST with JSON. I wrote a small API client around fetch that sets `credentials: include` for cookies, turns non-2xx responses into typed errors because fetch doesn't reject on 4xx, and on a 401 calls the refresh endpoint once and retries. Server data lives in TanStack Query; the cart uses optimistic updates so the badge changes instantly and rolls back if the server rejects. Search is debounced and filters live in the URL so results are shareable."

**5. Data.** "Main tables: users, products, categories, carts and cart_items, orders, order_items, payments, refresh_tokens. Order items store a snapshot of name and price so order history doesn't change when prices do. There's a unique constraint on the order's idempotency key, a check constraint that stock can't go negative, a composite primary key on cart items so I can upsert, and indexes on the foreign keys and on (category, price) for the listing page."

**6. Auth.** "Passwords are hashed with bcrypt at cost 12. Login returns a 15-minute JWT access token and a random refresh token stored hashed in the DB, both in HttpOnly, Secure, SameSite cookies, so JavaScript never touches them. Refresh tokens rotate on every use, and reuse of an old one revokes the session family. Authorization is role-based for admin routes, plus ownership checks so a user can only see their own orders. Login is rate-limited per IP and email."

**7. Challenges.**
- "**Overselling and duplicate orders.** Early on I read stock, checked it in JS, then updated, a classic read-then-write race. In a concurrency test with parallel requests, I could oversell. I changed it to an atomic conditional update, `UPDATE products SET stock = stock - $1 WHERE id = $2 AND stock >= $1`, inside the order transaction, and check affected rows. For duplicate orders from double-clicks or retries, the client sends an idempotency key per checkout attempt, stored with a unique constraint, so retries return the existing order."
- "**Payment confirmation.** I initially marked orders paid on the frontend callback, which is untrustworthy. I moved to the gateway's signed webhook as the source of truth, made it idempotent with a unique payment ID, and added a job that cancels unpaid orders after 15 minutes and releases stock."

**8. Debugging story (STAR format).** "*Situation:* product search sometimes showed results for an older query. *Task:* find why. *Action:* I reproduced it by throttling the network in Chrome DevTools and typing quickly. The Network tab showed responses arriving out of order: the slower request for 'sho' finished after 'shoes' and overwrote it. *Result:* I added an AbortController in the effect cleanup so stale requests are cancelled, and later moved to TanStack Query, which keys results by query. I also added a test for it."

**9. Performance.** "The product listing endpoint got slow once I seeded about 200k products. EXPLAIN ANALYZE showed a sequential scan and a sort, so I added a composite index on (category_id, price) and switched deep pages from OFFSET to keyset pagination; the query went from roughly hundreds of milliseconds to a few milliseconds on my dataset. I also cached product detail responses in Redis with a 5-minute TTL, invalidated on update. On the frontend I lazy-loaded admin routes and the reviews section, used responsive images with lazy loading, and memoized the product grid rows after profiling showed unnecessary re-renders."
> ⚠️ Only quote numbers you actually measured. "Roughly 10× faster on my local dataset" is honest and fine.

**10. Improvements.** "I'd add full-text search with Postgres tsvector or OpenSearch instead of ILIKE, an outbox table so order events and emails can never be lost if Redis is down, end-to-end tests with Playwright, better observability with tracing, and I'd migrate to TypeScript across the stack for safer refactors."

---

## 17.3 Template to fill in for YOUR project (do this tonight!)

```text
PROJECT NAME: ______________________   ONE-LINER: ________________________________

1. Problem / users / scale: ____________________________________________________
2. Stack + why (+ alternative considered):
   FE: ____________ because ____________ (vs ____________)
   BE: ____________ because ____________
   DB: ____________ because ____________ (vs ____________)
   Other (cache/queue/storage/hosting): __________________________________________
3. Architecture (draw it!): client → ________ → ________ → ________
4. FE↔BE: REST/GraphQL? API client? Where is the token? Error handling? State mgmt? ____________
5. Data model: main entities + relationships + 1 constraint + 1 index: ______________________
6. Auth: hashing? tokens/sessions? stored where? roles? ______________________________
7. Challenge #1 (problem → root cause → solution → trade-off): ________________________
   Challenge #2: ________________________________________________________________
8. Debugging story (symptom → hypothesis → tool → cause → fix → prevention): __________
9. Performance (measured what → changed what → result): _____________________________
10. Improvements / what I'd do differently: __________________________________________
MY ROLE (if team): I owned ______________; I collaborated on ______________________
```

---

## 17.4 Hard follow-up questions interviewers use to test real understanding (with answers for ShopKart)

> Prepare your own answers to these for YOUR project. These separate builders from people who followed a tutorial.

### Architecture & choices
1. **"Why PostgreSQL and not MongoDB?"** Orders, payments, and inventory need multi-row transactions and constraints (stock ≥ 0, unique idempotency key, FKs). Product attributes vary by category, so I used a JSONB column there; I got document flexibility where it mattered without giving up ACID.
2. **"Why Express and not NestJS/Fastify?"** Small team, I wanted to understand the middleware model directly and keep it lightweight. For a bigger team I'd consider NestJS for enforced structure and DI, or Fastify for performance and built-in schema validation.
3. **"What happens if your Redis goes down?"** Cache reads fall back to the DB (cache-aside handles misses); rate limiting fails open or closed (I chose fail-open for browsing, fail-closed for login); BullMQ jobs pause, which is why an outbox would be my next improvement.
4. **"Is your API stateless? Prove it."** No session data in memory: auth state is in the signed JWT and the refresh-token table; carts in Postgres; cache in Redis. I can kill any instance and users aren't affected.
5. **"How would you scale this to 100x traffic?"** Measure first. Then: CDN for static and images, more API instances behind the LB, Redis caching for catalog, read replicas for listing/search queries, a dedicated search engine, move heavy work to queues, connection pooling via PgBouncer, and for flash sales, a Redis gate for inventory.

### Data & correctness
6. **"Walk me through exactly what happens if two users buy the last item at the same time."** Both transactions run `UPDATE … SET stock = stock - 1 WHERE id = X AND stock >= 1`. Postgres row-locks: the first commits (stock 0); the second re-evaluates the WHERE after the lock is released, matches 0 rows, so my code throws 409 and rolls back. The check constraint is a backstop.
7. **"What if the user is charged but your server crashes before saving?"** The order already exists as PENDING_PAYMENT (created before payment). The gateway retries the webhook until we return 200; the handler is idempotent. A reconciliation job also polls the gateway for pending orders older than N minutes.
8. **"Why store unit_price in order_items when products already have price?"** Historical accuracy: the order must reflect what was paid. Also discounts and coupons apply per order.
9. **"Show me an index you created and why its column order is what it is."** `(category_id, price)`: the listing filters by category (equality) and sorts/filters by price (range/sort); equality first lets the index serve both filter and order.
10. **"How do you handle database migrations in production?"** Versioned migration files run in CI before deploying; backward-compatible changes (add nullable column → deploy code → backfill → add constraint) so old and new versions can run during a rolling deploy.

### Auth & security
11. **"Why HttpOnly cookies instead of localStorage?"** XSS can read localStorage; it can't read HttpOnly cookies. The trade-off is CSRF, which I handle with SameSite cookies, an Origin check, and not using GET for mutations.
12. **"How does logout work if JWTs can't be revoked?"** Logout revokes the refresh token family in the DB and clears cookies; the access token is valid for at most 15 minutes. For immediate revocation I could keep a denylist of token IDs in Redis.
13. **"Can a user see another user's order?"** No: order queries include `user_id = current user` (or admin role). I tested it by changing IDs in requests; it returns 404 to avoid leaking existence.
14. **"How do you prevent SQL injection when the user chooses the sort column?"** Values are parameterized; identifiers can't be, so sort fields go through a whitelist map validated by Zod enums.

### Frontend
15. **"Why TanStack Query instead of Redux?"** Most of my state was server state: caching, invalidation, and race-free fetching were the real problems. Auth lives in context and filters in the URL, so a Redux store would mostly duplicate server data.
16. **"How do you avoid unnecessary re-renders in the product grid?"** Profiled with React DevTools; `ProductCard` is `memo`ized; the add-to-cart callback is stable; state like the search input is colocated in the search bar so typing doesn't re-render the grid until the debounced value changes.
17. **"What happens on a page refresh at /orders?"** The server/CDN falls back to index.html; React boots; AuthProvider calls `/auth/me` (cookie sent automatically) while showing a spinner; RequireAuth renders the page or redirects to login.

### Process & ownership
18. **"How did you test it?"** Unit tests for services with mocked repositories, integration tests with supertest against a test Postgres in CI, a concurrency test for checkout, and manual testing of payment flows in the gateway's test mode.
19. **"What was the hardest bug?"** (Use your STAR debugging story; be specific about tools: DevTools Network tab, logs with request IDs, EXPLAIN, debugger breakpoints.)
20. **"If you had two more weeks, what would you build?"** Prioritize by user impact and risk: outbox pattern for reliable events, full-text search, E2E tests, monitoring/alerting.
21. **"What would you do differently if starting again?"** TypeScript from day one, design the API contract (OpenAPI) first, write the concurrency tests earlier.
22. **"Which part did YOU build?"** (Team projects) Be precise: "I owned the checkout and payment integration end to end and the admin orders page; my teammate built the catalog UI."

### Trick probes (they check depth)
23. **"Your README says 'scalable'. What does that actually mean for your app?"** Be concrete: stateless API instances, cache layer, DB indexes, queue for async work. Avoid buzzwords you can't back.
24. **"How many requests per second can it handle?"** If you load-tested (k6/autocannon), give the number and setup. If not: "I haven't load-tested it formally; I'd use k6 to find the breaking point, and I'd expect the DB connection pool or the unindexed search to be the first bottleneck."
25. **"Why is `useEffect` firing twice in your app?"** Strict Mode in development mounts → unmounts → remounts to surface missing cleanup; production runs once. My effects have cleanups (abort controllers), so it's harmless.

---

## 17.5 Phrases that signal seniority

- "The trade-off there was…"
- "I measured it with … and found …"
- "The source of truth for that is …"
- "That's idempotent because …"
- "If that service fails, the system degrades to …"
- "I'd want to verify that with a load test / EXPLAIN / profiler before optimizing."
- "In hindsight, I'd …"

## ⚡ Project Prep Checklist (tonight)
- [ ] Draw your architecture on paper in under 60 seconds.
- [ ] Say the 30-second version out loud 3 times.
- [ ] Prepare 2 challenges + 1 debugging story + 1 performance story (with honest numbers).
- [ ] Know your schema: tables, relationships, 1–2 indexes and why.
- [ ] Know your auth flow end to end (where tokens live, expiry, refresh, logout).
- [ ] Prepare answers to follow-ups 1, 3, 5, 6, 11, 13, 15, 19, 21 for **your** project.
- [ ] Open your repo and re-read the core files (auth middleware, one controller/service, main React page).
