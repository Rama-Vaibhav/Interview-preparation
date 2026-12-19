# Module 12B · Question Bank: Node/Express (30) · REST/Networking (25) · SQL/NoSQL (35)

> 🔥 = asked in most interviews. **A** = answer + explanation · 🗣️ = spoken answer · ↪️ = follow-up → answer. Deep dives: `03a`, `03b`, `04`, `05a–c`.

---

## Node.js / Express (30)

**1. 🔥 What is Node.js?**
- **A:** A JS runtime built on V8 (executes JS) and libuv (event loop, async I/O, thread pool) for building scalable network apps with non-blocking I/O.
- 🗣️ "Node lets JavaScript run on the server with an event-driven, non-blocking model, ideal for I/O-heavy APIs and real-time apps."
- ↪️ *Is Node a framework?* → No, a runtime; Express is a framework on top.

**2. 🔥 Is Node.js single-threaded?**
- **A:** JS executes on one main thread, but libuv uses a thread pool (fs, dns.lookup, crypto, zlib), V8 uses helper threads, and you can create worker threads.
- 🗣️ "My code runs on one thread; Node itself is multi-threaded under the hood."
- ↪️ *Default thread pool size?* → 4 (`UV_THREADPOOL_SIZE`).

**3. 🔥 How does Node handle many concurrent requests?**
- **A:** OS notifies libuv of ready sockets; the event loop runs each handler briefly; I/O is delegated and awaited without blocking; handlers resume when results arrive.
- 🗣️ "Requests spend most time waiting on I/O, which costs Node nothing, so one thread interleaves thousands of requests."
- ↪️ *Weakness?* → CPU-bound work blocks all requests: worker threads/queues.

**4. 🔥 Explain the Node event loop phases.**
- **A:** timers → pending callbacks → idle/prepare → poll (I/O) → check (setImmediate) → close callbacks; nextTick and promise microtasks drained between callbacks.
- 🗣️ "Poll is where Node waits for I/O; check runs setImmediate right after."
- ↪️ *setTimeout 0 vs setImmediate?* → Non-deterministic in main module; inside I/O callback, setImmediate first.

**5. 🔥 What is middleware in Express?**
- **A:** Functions `(req, res, next)` in a pipeline that can modify req/res, end the response, or call `next()`/`next(err)`. Run in registration order.
- 🗣️ "Auth, logging, parsing, and validation are all middleware; order matters."
- ↪️ *Forget next()?* → Request hangs.

**6. 🔥 How do you handle errors in Express?**
- **A:** Throw/`next(err)` → centralized 4-argument error middleware registered last; map known errors to 4xx, unknown to 500; log with request ID.
- 🗣️ "Controllers throw typed AppErrors; one handler formats every error consistently and hides stack traces in prod."
- ↪️ *Async errors in Express 4?* → Not caught automatically; wrap handlers. Express 5 forwards rejections.

**7. process.nextTick vs setImmediate vs setTimeout(0)?**
- **A:** nextTick runs right after the current operation, before promises; setImmediate in the check phase; setTimeout in timers phase (≥1 ms).
- 🗣️ "nextTick is highest priority and can starve I/O if recursive."
- ↪️ *Use for nextTick?* → Emit events after a constructor returns so listeners can attach.

**8. What blocks the event loop?**
- **A:** Sync APIs (`readFileSync`, `pbkdf2Sync`), CPU-heavy loops, large `JSON.parse/stringify`, catastrophic regex backtracking, huge sorts.
- 🗣️ "Anything synchronous and slow in a request path blocks every other request."
- ↪️ *Detect it?* → Event loop delay metrics (`monitorEventLoopDelay`), CPU profiling.

**9. What is libuv?**
- **A:** C library providing Node's event loop, cross-platform async I/O via epoll/kqueue/IOCP, and the thread pool for blocking operations.
- 🗣️ "Network I/O uses OS async APIs; file I/O and some crypto use libuv's thread pool."
- ↪️ *bcrypt vs bcryptjs?* → Native bcrypt uses the pool; bcryptjs blocks the main thread.

**10. Worker threads vs child processes vs cluster?**
- **A:** Workers: parallel JS threads in one process (CPU tasks). Child processes: separate programs (ffmpeg, scripts). Cluster: multiple Node processes sharing a port to use all cores.
- 🗣️ "Workers for CPU work, child processes for external tools, cluster or more containers for multi-core scaling."
- ↪️ *Share memory between workers?* → SharedArrayBuffer; otherwise postMessage copies.

**11. What are streams and backpressure?**
- **A:** Process data in chunks (Readable, Writable, Duplex, Transform). Backpressure: pause the producer when the consumer is slow; `pipeline()` handles it.
- 🗣️ "Streaming a 2GB export keeps memory constant."
- ↪️ *pipe vs pipeline?* → pipeline propagates errors and cleans up.

**12. What is a Buffer?**
- **A:** Fixed-size raw binary memory outside the V8 heap for bytes (files, network, images).
- 🗣️ "Node's way to handle binary data; strings are for text."
- ↪️ *Convert to base64?* → `buf.toString('base64')`.

**13. What is EventEmitter?**
- **A:** Observer-pattern class: `on`, `once`, `emit`, `off`. Listeners run synchronously; unhandled `'error'` crashes.
- 🗣️ "Streams and HTTP servers are EventEmitters."
- ↪️ *Reliable side effects?* → Use a durable queue; in-memory events are lost on crash.

**14. CommonJS vs ES Modules?**
- **A:** CJS: `require`, synchronous, `module.exports`. ESM: `import/export`, static, live bindings, top-level await, `"type": "module"`.
- 🗣️ "ESM for new projects; tree-shaking and standards alignment."
- ↪️ *Can CJS require ESM?* → In recent Node (22.12+/20.19+) yes, if no top-level await.

**15. dependencies vs devDependencies; lock file; npm ci?**
- **A:** deps needed at runtime; devDeps for build/test. Lock pins exact tree. `npm ci` installs exactly the lock, clean, for CI/Docker.
- 🗣️ "Commit the lock file; production images omit devDependencies."
- ↪️ *^ vs ~?* → ^ minor+patch; ~ patch only.

**16. app.use vs app.get; what is express.Router?**
- **A:** `app.use(path)` matches any method and path prefix (middleware/mounting); `app.get` matches GET + exact pattern. Router = mini-app for modular routes.
- 🗣️ "Each resource gets its own router mounted under a versioned prefix."
- ↪️ *Router-level middleware?* → `router.use(authenticate)` applies to that router only.

**17. 🔥 req.params vs req.query vs req.body?**
- **A:** params: path segments (`/users/:id`); query: `?page=2`; body: JSON payload (needs `express.json()`).
- 🗣️ "Params identify, query filters, body carries data. All are strings/untrusted, so validate."
- ↪️ *Why is req.body undefined?* → Missing body parser or wrong Content-Type.

**18. 🔥 How do you structure an Express application?**
- **A:** Layers: routes → middleware → controllers (HTTP) → services (business) → repositories (data); config, errors, utils separate; app vs server split.
- 🗣️ "Thin controllers, testable services, SQL isolated in repositories."
- ↪️ *Why split app.js and server.js?* → Tests import the app without opening a port.

**19. How do you validate input in Express?**
- **A:** Schema validation middleware (Zod/Joi/express-validator) for params/query/body; coerce types, whitelist, cap sizes, reject unknown keys; 422 with field errors.
- 🗣️ "Validate at the edge; DB constraints as the last line of defence."
- ↪️ *Mass assignment?* → User sends `role: admin`; `.strict()` schemas reject unknown fields.

**20. How do you handle async errors in route handlers?**
- **A:** Express 5: rejected promises go to `next(err)` automatically. Express 4: wrapper `fn => (req,res,next) => Promise.resolve(fn(req,res,next)).catch(next)` or `express-async-errors`.
- 🗣️ "No try/catch boilerplate in every controller; the central handler deals with it."
- ↪️ *What if you don't handle it in Express 4?* → Unhandled rejection; request hangs or process crashes.

**21. How do you manage configuration and environment variables?**
- **A:** 12-factor: config from env; `.env` locally (gitignored) with `.env.example`; validate at startup; secrets manager in prod.
- 🗣️ "The app crashes at boot if a required variable is missing, not at the first request."
- ↪️ *Frontend env vars?* → Bundled publicly; never secrets.

**22. 🔥 How do you secure an Express API?**
- **A:** HTTPS, helmet headers, CORS whitelist, rate limiting, input validation, parameterized queries, auth middleware + authorization checks, size limits, no stack traces, dependency audits, secrets management.
- 🗣️ "Defence in depth: every layer assumes the previous one might fail."
- ↪️ *What does helmet do?* → Sets CSP, HSTS, X-Frame-Options, nosniff, etc.

**23. How do you handle file uploads?**
- **A:** multer with size/type limits for small files → push to S3; presigned URLs for large files so clients upload directly.
- 🗣️ "Never store uploads on the app server's disk in a horizontally scaled setup."
- ↪️ *Validate file type?* → By magic bytes, not just extension/MIME header.

**24. How do you do logging in Node?**
- **A:** Structured JSON logs (pino/winston), log levels, request IDs, redact secrets, ship stdout to a log platform.
- 🗣️ "Every log line carries a request ID so I can trace one request across services."
- ↪️ *console.log in prod?* → Unstructured and synchronous in some cases; use a logger.

**25. What is graceful shutdown?**
- **A:** On SIGTERM: stop accepting connections, finish in-flight requests, close DB pools/queues, then exit; force-exit after a timeout.
- 🗣️ "Prevents dropped requests during deploys and autoscaling."
- ↪️ *Why exec-form CMD in Docker?* → Node becomes PID 1 and receives SIGTERM.

**26. How do you scale a Node.js application?**
- **A:** Stateless instances behind a load balancer; one process per core (cluster/PM2) or per container; caching; queues for heavy work; DB scaling.
- 🗣️ "Horizontal scaling is easy if no state lives in process memory."
- ↪️ *WebSockets across instances?* → Redis pub/sub adapter.

**27. Why use a DB connection pool?**
- **A:** Opening connections is expensive; pool reuses N open connections; caps concurrency to protect the DB.
- 🗣️ "Pool size × instances must fit within the DB's max connections; PgBouncer helps at scale."
- ↪️ *Forgot to release a client?* → Pool exhaustion → requests hang.

**28. Express vs Fastify vs NestJS?**
- **A:** Express: minimal, huge ecosystem. Fastify: faster, schema-based validation/serialization. NestJS: opinionated, DI, modules, TypeScript-first.
- 🗣️ "Express for flexibility, Fastify for throughput, NestJS for large teams wanting structure."
- ↪️ *Can NestJS use Fastify?* → Yes, as its HTTP adapter.

**29. How do you debug memory leaks or high CPU in Node?**
- **A:** `--inspect` + Chrome DevTools heap snapshots (compare), `--cpu-prof`, clinic.js, APM; watch `process.memoryUsage()` trends.
- 🗣️ "Memory leaks are usually unbounded caches, listeners, or closures; a growing heap across snapshots shows the culprit."
- ↪️ *Heap limit error?* → "JavaScript heap out of memory": fix leak; `--max-old-space-size` is a stopgap.

**30. How do you test Express APIs?**
- **A:** Unit tests for services (mock repos); integration tests with supertest against a test DB; contract tests; E2E for critical flows.
- 🗣️ "Integration tests in CI run against a real Postgres container."
- ↪️ *Test runner?* → Jest/Vitest or the built-in `node:test`.

---

## REST APIs / HTTP / Networking (25)

**1. 🔥 What is REST?**
- **A:** Architectural style: resources identified by URLs, manipulated with HTTP methods, stateless, cacheable, uniform interface, layered.
- 🗣️ "Nouns in URLs, verbs as HTTP methods, every request self-contained."
- ↪️ *Is every JSON API RESTful?* → No; `/getUser?id=1` is RPC-style.

**2. 🔥 PUT vs PATCH?**
- **A:** PUT replaces the entire resource (idempotent); PATCH applies partial changes (not necessarily idempotent).
- 🗣️ "PUT sends the whole object; PATCH sends only what changed."
- ↪️ *Non-idempotent PATCH example?* → "increment stock by 1".

**3. 🔥 GET vs POST?**
- **A:** GET reads (safe, idempotent, cacheable, params in URL); POST creates/acts (not idempotent, body, not cached).
- 🗣️ "Never change state with GET: prefetchers and crawlers may call it."
- ↪️ *Is POST more secure?* → Only in that URLs get logged; both need HTTPS.

**4. 🔥 401 vs 403? Name key status codes.**
- **A:** 401 unauthenticated; 403 authenticated but not allowed. 200, 201, 204, 301, 302, 304, 400, 404, 409, 422, 429, 500, 502, 503, 504.
- 🗣️ "401 means log in; 403 means logging in won't help."
- ↪️ *502 vs 504?* → Bad response from upstream vs no response in time.

**5. 🔥 What is idempotency?**
- **A:** Repeating a request has the same effect as doing it once: GET, PUT, DELETE yes; POST no. Idempotency keys make POSTs safe to retry.
- 🗣️ "Payments use an idempotency key so a retried request can't double-charge."
- ↪️ *Second DELETE returns 404, still idempotent?* → Yes; server state is the same.

**6. 🔥 What is CORS? What's a preflight?**
- **A:** Browser same-origin policy blocks reading cross-origin responses; servers opt in with `Access-Control-Allow-*` headers. Non-simple requests trigger an OPTIONS preflight.
- 🗣️ "CORS is enforced by the browser; it doesn't protect the API from curl."
- ↪️ *Credentials with `*`?* → Not allowed; specify the exact origin.

**7. 🔥 What happens when you type a URL and press Enter?**
- **A:** URL parse/HSTS → DNS → TCP handshake → TLS handshake → HTTP request → server/LB → app → response → HTML parse, DOM/CSSOM, render, subresources.
- 🗣️ "I walk it layer by layer, network first, then server, then the browser's rendering pipeline." (Full answer in `04` §9.3.)
- ↪️ *How to make it faster?* → CDN, caching, HTTP/2/3, preconnect, smaller bundles, SSR.

**8. What does stateless mean?**
- **A:** Server stores no client context between requests; each request carries auth and data. State lives in DB/Redis/tokens.
- 🗣️ "Any instance can serve any request, so scaling is just adding servers."
- ↪️ *Are sessions stateless?* → Server-side sessions add state, but in a shared store the app servers stay stateless.

**9. HTTP vs HTTPS?**
- **A:** HTTPS = HTTP over TLS: encryption, integrity, server authentication via certificates.
- 🗣️ "TLS uses asymmetric crypto to authenticate and agree on keys, then fast symmetric encryption."
- ↪️ *What's HSTS?* → Header forcing browsers to always use HTTPS.

**10. 🔥 Cookies vs sessions vs JWT?**
- **A:** Cookie = browser storage/transport; session = server-side state referenced by an ID cookie; JWT = signed self-contained token.
- 🗣️ "Sessions revoke instantly; JWTs scale statelessly but need short expiry plus refresh tokens."
- ↪️ *Where to store JWT in browser?* → HttpOnly cookie.

**11. REST vs GraphQL?**
- **A:** REST: multiple endpoints, fixed shapes, easy HTTP caching. GraphQL: one endpoint, client picks fields, solves over/under-fetching, harder caching and N+1 risk.
- 🗣️ "GraphQL shines for complex UIs aggregating many entities; REST is simpler for CRUD and public APIs."
- ↪️ *N+1 in GraphQL?* → DataLoader batching.

**12. WebSockets vs HTTP vs SSE vs long polling?**
- **A:** HTTP request-response; long polling holds requests; SSE streams server→client over HTTP; WebSocket full-duplex persistent.
- 🗣️ "SSE for notifications and AI streaming; WebSockets for chat and games."
- ↪️ *Scaling WebSockets?* → Sticky/LB support + pub/sub across servers.

**13. How do you version an API?**
- **A:** URL path (`/v1`), header, or query param; bump only for breaking changes; deprecate with timelines.
- 🗣️ "URL versioning, additive evolution, and sunset headers for old versions."
- ↪️ *Breaking change examples?* → Renaming/removing fields, changing types or semantics.

**14. Offset vs cursor pagination?**
- **A:** Offset: simple, page numbers, slow deep pages, unstable with inserts. Cursor: uses last seen key, fast with index, stable, no random page jumps.
- 🗣️ "Feeds and infinite scroll use cursor pagination."
- ↪️ *Cursor content?* → Encoded last sort value + id tiebreaker.

**15. Important HTTP headers?**
- **A:** Content-Type, Accept, Authorization, Cookie/Set-Cookie, Cache-Control, ETag, Location, Origin, Access-Control-*, X-Forwarded-For, Retry-After, Strict-Transport-Security.
- 🗣️ "Cache-Control is the most impactful for performance; security headers via helmet."
- ↪️ *no-cache vs no-store?* → no-cache = revalidate before use; no-store = never store.

**16. HTTP/1.1 vs HTTP/2 vs HTTP/3?**
- **A:** 1.1 text, one request per connection at a time; 2 binary multiplexing + header compression over one TCP connection; 3 over QUIC/UDP, no TCP head-of-line blocking, faster setup.
- 🗣️ "HTTP/2 removed the need for bundling tricks; HTTP/3 helps on lossy mobile networks."
- ↪️ *Is HTTP/2 encrypted?* → Browsers require TLS for it.

**17. TCP vs UDP?**
- **A:** TCP: connection, reliable, ordered, congestion control. UDP: connectionless, no guarantees, low latency.
- 🗣️ "HTTP and databases use TCP; video calls, gaming, DNS, and QUIC use UDP."
- ↪️ *TCP handshake?* → SYN, SYN-ACK, ACK.

**18. How does DNS work?**
- **A:** Browser → OS → recursive resolver → root → TLD → authoritative server → IP; cached by TTL.
- 🗣️ "DNS turns names into IPs with layered caching."
- ↪️ *A vs CNAME?* → A maps to IP; CNAME aliases another name.

**19. 301 vs 302 (vs 307/308)?**
- **A:** 301 permanent (cached, SEO transfers), 302 temporary. 307/308 preserve the method and body.
- 🗣️ "301 for moved URLs, 302 for temporary redirects like after login."
- ↪️ *URL shortener choice?* → 302 for analytics, 301 to reduce load.

**20. Query params vs path params?**
- **A:** Path identifies a resource (`/orders/5`); query filters/sorts/paginates (`/orders?status=PAID`).
- 🗣️ "If removing it changes which resource you mean, it's a path param."
- ↪️ *Sensitive data in query?* → No: logged and stored in history.

**21. What are Content-Type and Accept?**
- **A:** Content-Type describes the body sent; Accept tells the server what formats the client wants (content negotiation).
- 🗣️ "JSON APIs send and accept application/json; uploads use multipart/form-data."
- ↪️ *415 status?* → Unsupported Media Type.

**22. How do you implement rate limiting?**
- **A:** Count requests per key (IP/user/API key) per window in Redis; token bucket or sliding window; return 429 + Retry-After.
- 🗣️ "Stricter limits on login and OTP endpoints; shared store across instances."
- ↪️ *Where?* → Gateway/Nginx/WAF and/or app middleware.

**23. How do you document APIs?**
- **A:** OpenAPI spec + Swagger UI; generate from code/schemas to avoid drift; generate client types.
- 🗣️ "The spec becomes the contract between frontend and backend."
- ↪️ *Design-first vs code-first?* → Spec before code vs generated from code.

**24. What are ETags?**
- **A:** Version identifier of a response; client sends `If-None-Match`; server returns 304 if unchanged (saves bandwidth). Also used for optimistic concurrency with `If-Match`.
- 🗣️ "Conditional requests cut payload size for unchanged resources."
- ↪️ *412 status?* → Precondition Failed (If-Match mismatch).

**25. How do you design good REST endpoints?**
- **A:** Plural nouns, hierarchical relations (`/users/7/orders`), proper methods/status codes, consistent error format, pagination/filtering, versioning, idempotency for retries.
- 🗣️ "Consistency matters more than perfection: same naming, errors, and pagination everywhere."
- ↪️ *Non-CRUD action?* → Sub-resource: `POST /orders/9/cancel`.

---

## SQL / NoSQL (35)

**1. 🔥 SQL vs NoSQL?**
- **A:** SQL: tables, fixed schema, joins, ACID, vertical scaling first. NoSQL: flexible models (document/KV/column/graph), horizontal scaling built in, tunable consistency.
- 🗣️ "I choose by data shape and access patterns: relational and transactional → Postgres; document-shaped, variable, huge scale → Mongo/Dynamo."
- ↪️ *Postgres for JSON?* → JSONB with GIN indexes.

**2. 🔥 Types of joins?**
- **A:** INNER (matches only), LEFT (all left), RIGHT (all right), FULL (all both), CROSS (cartesian), SELF (table with itself).
- 🗣️ "LEFT JOIN with `IS NULL` finds rows without matches."
- ↪️ *Filter on right table in WHERE after LEFT JOIN?* → Becomes inner join; move to ON.

**3. 🔥 Primary key vs foreign key vs unique key?**
- **A:** PK: unique + not null row identifier (one per table). FK: references another table's key (referential integrity). Unique: no duplicates, allows NULLs, many per table.
- 🗣️ "The database enforces relationships so orphan rows can't exist."
- ↪️ *Index FKs?* → Yes; Postgres doesn't auto-index them.

**4. 🔥 What is an index and how does it work?**
- **A:** Separate sorted structure (B+ tree) mapping values to rows; O(log n) lookups, range scans, ordered reads; costs writes and storage.
- 🗣️ "Like a book's index: jump to the page instead of reading everything."
- ↪️ *When isn't it used?* → Functions on column, leading wildcard, low selectivity, small tables.

**5. 🔥 What is ACID?**
- **A:** Atomicity (all or nothing), Consistency (constraints hold), Isolation (concurrent txns don't interfere), Durability (committed survives crash, via WAL).
- 🗣️ "A bank transfer debits and credits together or not at all."
- ↪️ *How is durability achieved?* → Write-ahead log flushed before commit returns.

**6. 🔥 What is normalization?**
- **A:** Structuring tables to remove redundancy and anomalies: 1NF atomic values, 2NF no partial dependency, 3NF no transitive dependency.
- 🗣️ "Each fact stored once, everything depends on the key, the whole key, and nothing but the key."
- ↪️ *When denormalize?* → Read-heavy paths, reporting, snapshots like order prices.

**7. 🔥 WHERE vs HAVING?**
- **A:** WHERE filters rows before grouping (no aggregates); HAVING filters groups after GROUP BY.
- 🗣️ "WHERE status = 'PAID' … HAVING COUNT(*) > 5."
- ↪️ *Execution order?* → FROM, WHERE, GROUP BY, HAVING, SELECT, ORDER BY, LIMIT.

**8. 🔥 Find the second-highest salary.**
- **A:** `SELECT MAX(salary) FROM employees WHERE salary < (SELECT MAX(salary) FROM employees);` or DENSE_RANK = 2.
- 🗣️ "I clarify ties and the no-result case; this returns NULL if there's no second salary."
- ↪️ *Nth?* → `DENSE_RANK() … WHERE rnk = N` or `LIMIT 1 OFFSET N-1` on distinct salaries.

**9. How does GROUP BY work?**
- **A:** Collapses rows with equal key values into groups; aggregates compute per group; non-aggregated selected columns must be grouped.
- 🗣️ "One output row per group."
- ↪️ *COUNT(*) vs COUNT(col)?* → All rows vs non-null values.

**10. Clustered vs non-clustered index?**
- **A:** Clustered: table stored in index order (one per table). Non-clustered: separate structure with pointers. InnoDB clusters on PK; Postgres tables are heaps (all indexes secondary).
- 🗣️ "In MySQL, secondary index lookups go through the primary key."
- ↪️ *Why avoid random UUID PKs in InnoDB?* → Random inserts cause page splits; prefer sequential/UUIDv7.

**11. Composite index and the leftmost-prefix rule?**
- **A:** Index on (a, b, c) serves a; a,b; a,b,c, not b or c alone. Equality columns first, then range/sort.
- 🗣️ "Like a phone book sorted by last name, then first name."
- ↪️ *Covering index?* → Contains all needed columns → index-only scan.

**12. What are transactions and isolation levels?**
- **A:** A transaction groups statements atomically. Isolation levels: Read Uncommitted, Read Committed (PG default), Repeatable Read (MySQL default), Serializable.
- 🗣️ "Higher isolation prevents more anomalies at the cost of concurrency or retries."
- ↪️ *Serializable failure?* → Serialization error; app must retry.

**13. Dirty read vs non-repeatable read vs phantom read?**
- **A:** Dirty: reading uncommitted data. Non-repeatable: same row changes between reads. Phantom: same query returns new rows.
- 🗣️ "Read Committed prevents dirty reads; Repeatable Read prevents non-repeatable; Serializable prevents all."
- ↪️ *MVCC?* → Readers see snapshots; readers don't block writers.

**14. What is a deadlock?**
- **A:** Two transactions wait for locks each other holds; DB detects and aborts one.
- 🗣️ "Prevent with consistent lock ordering and short transactions; retry the victim."
- ↪️ *Example?* → T1 locks A then B, T2 locks B then A.

**15. Optimistic vs pessimistic locking?**
- **A:** Pessimistic: lock rows first (`SELECT … FOR UPDATE`). Optimistic: version column checked on update; 0 rows → conflict.
- 🗣️ "Pessimistic for hot contention like stock; optimistic for user-edited records."
- ↪️ *Alternative for counters?* → Atomic conditional update `stock = stock - 1 WHERE stock >= 1`.

**16. What is the N+1 query problem?**
- **A:** One query for a list plus one per item (often from ORM lazy loading).
- 🗣️ "100 orders shouldn't mean 101 queries; use a JOIN, eager loading, or batched `WHERE id = ANY()`."
- ↪️ *Detect?* → Query logs/APM counts per request.

**17. How do you optimize a slow query?**
- **A:** EXPLAIN ANALYZE → indexes (composite/covering), sargable predicates, select fewer columns, fix N+1, keyset pagination, caching, replicas.
- 🗣️ "Measure the plan, don't guess."
- ↪️ *Seq scan on small table bad?* → No; often cheaper.

**18. ROW_NUMBER vs RANK vs DENSE_RANK?**
- **A:** ROW_NUMBER unique (1,2,3,4); RANK ties share, gaps (1,2,2,4); DENSE_RANK ties share, no gaps (1,2,2,3).
- 🗣️ "DENSE_RANK for Nth highest distinct; ROW_NUMBER for dedupe/latest-per-group."
- ↪️ *Window vs GROUP BY?* → Window keeps rows.

**19. CTE vs subquery?**
- **A:** CTE (`WITH`) names a temporary result for readability/reuse; supports recursion. Subqueries nest inline.
- 🗣️ "CTEs make multi-step queries readable; recursive CTEs handle hierarchies."
- ↪️ *Performance difference?* → Modern Postgres inlines non-recursive CTEs (12+), so usually none.

**20. UNION vs UNION ALL?**
- **A:** UNION removes duplicates (extra sort/hash); UNION ALL keeps all rows (faster).
- 🗣️ "Default to UNION ALL unless I need dedupe."
- ↪️ *Requirements?* → Same number and compatible types of columns.

**21. DELETE vs TRUNCATE vs DROP?**
- **A:** DELETE removes rows (WHERE, logged, triggers fire); TRUNCATE removes all rows fast (resets storage); DROP removes the table.
- 🗣️ "DELETE for selective removal; TRUNCATE for clearing; DROP for schema removal."
- ↪️ *Rollback TRUNCATE?* → In Postgres, yes, inside a transaction.

**22. What is denormalization?**
- **A:** Adding redundancy (stored totals, copied fields) to speed reads at the cost of write complexity and consistency risk.
- 🗣️ "I denormalize deliberately and keep copies in sync in the same transaction or via events."
- ↪️ *Example?* → `product.rating_avg` updated when reviews change.

**23. Primary key vs unique constraint?**
- **A:** Both unique; PK also NOT NULL and only one per table; unique allows NULLs and many per table.
- 🗣️ "PK identifies the row; unique enforces business rules like one email per user."
- ↪️ *Natural vs surrogate PK?* → Surrogate (id) is stable; natural keys (email) can change.

**24. Views vs materialized views?**
- **A:** View = stored query, computed on each read. Materialized view = stored result, refreshed periodically.
- 🗣️ "Materialized views for expensive dashboards that can be a few minutes stale."
- ↪️ *Refresh without blocking reads?* → `REFRESH MATERIALIZED VIEW CONCURRENTLY` (needs a unique index).

**25. Stored procedures and triggers: pros/cons?**
- **A:** Logic inside the DB: fast and close to data, but harder to version, test, and debug; triggers cause hidden side effects.
- 🗣️ "I keep business logic in the service layer; triggers only for things like updated_at or audit."
- ↪️ *When are they justified?* → Heavy set-based processing, strict data rules.

**26. Why connection pooling for databases?**
- **A:** Avoids per-request connection setup; limits concurrent DB load.
- 🗣️ "Postgres spawns a process per connection, so pooling is essential."
- ↪️ *Serverless?* → Use RDS Proxy/PgBouncer.

**27. How do you prevent SQL injection?**
- **A:** Parameterized queries/prepared statements; whitelist identifiers; least-privilege DB user; ORMs carefully.
- 🗣️ "Values never get concatenated into SQL text."
- ↪️ *Parameterize ORDER BY column?* → Can't; whitelist.

**28. 🔥 MongoDB basics: document, collection, BSON?**
- **A:** Document = JSON-like record (max 16MB), collection = group of documents, BSON = binary JSON with extra types (ObjectId, Date, Decimal128).
- 🗣️ "Model documents around how the app reads data."
- ↪️ *What's in an ObjectId?* → Timestamp, random value, counter.

**29. 🔥 Embedding vs referencing in MongoDB?**
- **A:** Embed when read together, bounded, owned (order items, addresses). Reference when unbounded, independent, many-to-many (reviews).
- 🗣️ "Orders embed a price snapshot; reviews are referenced."
- ↪️ *16MB limit implication?* → Never embed unbounded arrays.

**30. MongoDB aggregation pipeline?**
- **A:** Stages: $match, $group, $sort, $project, $unwind, $lookup, $limit, $facet; documents flow through like a pipeline.
- 🗣️ "$match early to use indexes and shrink the data."
- ↪️ *$lookup equivalent?* → LEFT OUTER JOIN.

**31. MongoDB indexes?**
- **A:** Single, compound (ESR order), multikey (arrays), text, TTL, unique, partial; check with `explain()` (IXSCAN vs COLLSCAN).
- 🗣️ "Equality, Sort, Range: that's how I order compound index fields."
- ↪️ *TTL index use?* → Auto-expire sessions or OTPs.

**32. 🔥 Replication vs sharding?**
- **A:** Replication copies data for HA and read scaling (primary + secondaries). Sharding partitions data across nodes for write/data scale (shard key).
- 🗣️ "Replication = copies; sharding = splits. Production uses both."
- ↪️ *Bad shard key?* → Monotonic key → hot shard; use hashed or compound.

**33. 🔥 What is the CAP theorem?**
- **A:** During a network partition, a distributed system chooses Consistency or Availability; partition tolerance is required.
- 🗣️ "Payments favour consistency; likes and carts can favour availability."
- ↪️ *PACELC?* → Else, trade latency vs consistency.

**34. 🔥 When would you choose MongoDB over PostgreSQL?**
- **A:** Variable/nested document data read as a whole, rapid schema evolution, massive horizontal write scale, content/catalog/event data.
- 🗣️ "Orders and payments in Postgres; catalog or activity logs could be Mongo. Postgres JSONB is a strong middle ground."
- ↪️ *Does Mongo support transactions?* → Yes, multi-document since 4.0 (with overhead).

**35. ORMs: pros and cons?**
- **A:** Pros: productivity, migrations, type safety (Prisma), parameterization by default. Cons: hidden inefficient queries (N+1), leaky abstraction for complex SQL.
- 🗣️ "I use an ORM or query builder for CRUD and drop to raw parameterized SQL for complex reports, always checking generated queries."
- ↪️ *Mongoose populate?* → App-side join via extra queries.
