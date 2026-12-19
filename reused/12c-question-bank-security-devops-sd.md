# Module 12C · Question Bank: Auth/Security (25) · Git/Deployment (15) · System Design (20)

> 🔥 = asked in most interviews. **A** = answer + explanation · 🗣️ = spoken answer · ↪️ = follow-up → answer. Deep dives: `06`, `07`, `08`, `09`.

---

## Authentication / Security (25)

**1. 🔥 Authentication vs authorization?**
- **A:** Authentication verifies identity (who are you: password, OTP, SSO). Authorization decides permissions (what can you do: roles, ownership).
- 🗣️ "AuthN happens once at login; AuthZ is checked on every protected action, including whether this order belongs to this user."
- ↪️ *Status codes?* → AuthN failure 401; AuthZ failure 403 (or 404 to hide existence).

**2. 🔥 How do you store passwords securely?**
- **A:** Never plaintext or reversible encryption. Slow, salted, adaptive hash: Argon2id or bcrypt (cost ~12). Salt per user is built in.
- 🗣️ "Hashing is one-way and deliberately slow, so leaked hashes are expensive to crack."
- ↪️ *Why not SHA-256?* → Too fast; GPUs try billions per second.

**3. 🔥 What is a JWT and how does it work?**
- **A:** `header.payload.signature`, base64url-encoded. Server signs claims (sub, role, exp) with a secret/private key; on each request it verifies signature and expiry, no DB lookup.
- 🗣️ "A JWT is signed, not encrypted, so anyone can read it but nobody can change it without breaking the signature."
- ↪️ *What to never put in it?* → Passwords, PII, secrets.

**4. 🔥 Access token vs refresh token?**
- **A:** Access: short-lived (5–15 min), sent on every request. Refresh: long-lived, HttpOnly cookie scoped to the refresh path, stored hashed server-side, rotated on each use with reuse detection.
- 🗣️ "Short access tokens limit damage if stolen; refresh tokens keep the user logged in and can be revoked."
- ↪️ *Reuse detection?* → An already-rotated token is presented → revoke the whole token family.

**5. 🔥 Where should you store tokens in the browser?**
- **A:** Refresh token in a `HttpOnly; Secure; SameSite` cookie; access token in memory (or HttpOnly cookie too). Avoid localStorage for long-lived tokens: any XSS can read it.
- 🗣️ "HttpOnly cookies are invisible to JavaScript, so XSS can't steal them; SameSite plus CSRF protection covers the cookie side."
- ↪️ *Does HttpOnly stop XSS entirely?* → No; injected script can still make requests as the user. Prevent XSS itself.

**6. 🔥 Sessions vs JWT: which would you use?**
- **A:** Sessions: server-stored, instantly revocable, small cookie, need shared store (Redis). JWT: stateless, good for multiple services/mobile, hard to revoke before expiry.
- 🗣️ "For a single web app, sessions in Redis are simple and safe. For many services or mobile clients, short JWTs plus rotating refresh tokens."
- ↪️ *Log out a JWT user immediately?* → Short expiry + revoke refresh token; denylist `jti` if truly urgent.

**7. 🔥 What is XSS and how do you prevent it?**
- **A:** Attacker's script runs in your page (stored, reflected, DOM-based). Prevent: output encoding (React escapes by default), avoid `dangerouslySetInnerHTML` or sanitize with DOMPurify, CSP, HttpOnly cookies, validate URLs (`javascript:`).
- 🗣️ "Treat user content as data, never as code. React helps, CSP is the safety net."
- ↪️ *React escape hatch risks?* → `dangerouslySetInnerHTML`, `href={userUrl}`, refs writing innerHTML.

**8. 🔥 What is CSRF and how do you prevent it?**
- **A:** A malicious site makes the victim's browser send an authenticated request (cookies attach automatically). Prevent: SameSite=Lax/Strict cookies, CSRF tokens, Origin/Referer checks, no state-changing GETs.
- 🗣️ "CSRF abuses automatic cookies; if auth is in an Authorization header, CSRF isn't possible, but then XSS matters more."
- ↪️ *Does CORS prevent CSRF?* → No: CORS restricts reading responses, not sending requests.

**9. 🔥 What is SQL injection?**
- **A:** User input concatenated into SQL changes the query (`' OR 1=1 --`). Prevent: parameterized queries, whitelist identifiers, least-privilege DB users, ORMs used correctly.
- 🗣️ "Placeholders send values separately from the SQL, so input can never become code."
- ↪️ *Is escaping enough?* → Error-prone; parameterize.

**10. 🔥 What is OAuth 2.0 and OIDC?**
- **A:** OAuth 2.0 = delegated authorization (access tokens for APIs). OIDC = identity layer on top (ID token: who logged in). Use Authorization Code flow + PKCE for SPAs/mobile.
- 🗣️ "'Login with Google' is OIDC; 'let this app read my calendar' is OAuth."
- ↪️ *Why PKCE?* → Stops a stolen authorization code from being exchanged by an attacker.

**11. What is RBAC? How do you implement authorization?**
- **A:** Roles map to permissions; middleware checks `req.user.role`. Plus ownership checks in queries (`WHERE id=$1 AND user_id=$2`). ABAC for attribute rules.
- 🗣️ "Roles answer 'can admins do this?'; ownership answers 'is this *your* order?'. Both are needed."
- ↪️ *Check roles in frontend?* → For UX only; the backend enforces.

**12. 🔥 What is IDOR / broken object-level authorization?**
- **A:** Changing an ID (`/orders/124`) exposes another user's data because the server didn't check ownership. OWASP API #1.
- 🗣️ "Every query for a user's resource is scoped by the authenticated user ID from the token, never from the request."
- ↪️ *UUIDs fix it?* → Harder to guess but not a fix; still check ownership.

**13. What are the cookie security flags?**
- **A:** `HttpOnly` (no JS access), `Secure` (HTTPS only), `SameSite` (Strict/Lax/None: cross-site sending), `Path`/`Domain` (scope), `Max-Age`/`Expires`.
- 🗣️ "Auth cookies are HttpOnly, Secure, SameSite=Lax or Strict, with a narrow path."
- ↪️ *SameSite=None needs?* → Secure.

**14. How do you implement rate limiting and brute-force protection on login?**
- **A:** Per-IP and per-account limits in Redis, exponential backoff/lockout, CAPTCHA after failures, MFA, generic error messages, alerts on spikes.
- 🗣️ "Login, OTP, and password reset get the strictest limits."
- ↪️ *Credential stuffing?* → Breached-password checks, MFA, device fingerprinting, bot detection.

**15. How do you prevent user enumeration?**
- **A:** Same error message and similar response time for "no such user" and "wrong password"; password reset says "if the account exists, we sent an email".
- 🗣️ "I even compare against a dummy hash when the user doesn't exist so timing doesn't leak."
- ↪️ *Registration endpoint?* → Send "check your email" for both new and existing.

**16. What is CORS misconfiguration and why is it dangerous?**
- **A:** Reflecting any Origin with `Allow-Credentials: true` lets any site read authenticated responses.
- 🗣️ "I whitelist exact origins and never reflect arbitrary origins with credentials."
- ↪️ *Is `*` OK?* → For truly public, non-credentialed APIs.

**17. What is Content Security Policy?**
- **A:** Header telling the browser which sources of scripts/styles/images/frames are allowed; blocks inline scripts unless nonce/hash. Mitigates XSS impact.
- 🗣️ "CSP is the seatbelt if XSS slips through."
- ↪️ *frame-ancestors?* → CSP directive preventing clickjacking.

**18. What is clickjacking?**
- **A:** Your site loaded in an invisible iframe so users click hidden buttons. Prevent: `X-Frame-Options: DENY` or CSP `frame-ancestors 'none'`.
- 🗣️ "Helmet sets this by default."
- ↪️ *Legit embedding?* → Whitelist specific ancestors.

**19. How do you manage secrets?**
- **A:** Env vars from a secrets manager (AWS Secrets Manager/SSM, Vault); never in Git or frontend bundles; rotate; least privilege; scan repos (gitleaks).
- 🗣️ "If a secret is committed, I rotate it immediately; deleting the commit isn't enough."
- ↪️ *CI secrets?* → OIDC federation instead of long-lived cloud keys.

**20. What is NoSQL injection?**
- **A:** Sending objects like `{"password": {"$ne": null}}` so Mongo operators bypass checks. Prevent: schema validation (strings only), `sanitizeFilter`/strictQuery, never pass raw req.body as filter.
- 🗣️ "Validate types at the edge so an object can't arrive where a string is expected."
- ↪️ *$where risk?* → Executes JS; disable/avoid.

**21. HTTPS: what does TLS protect against?**
- **A:** Eavesdropping (encryption), tampering (integrity), impersonation (certificate authentication). Plus HSTS to prevent downgrade.
- 🗣️ "TLS everywhere, including internal traffic where possible."
- ↪️ *What TLS doesn't protect?* → Compromised endpoints, XSS, server bugs.

**22. How would you implement "forgot password"?**
- **A:** Generate random token (crypto.randomBytes), store its hash with short expiry, email a link, single-use, invalidate sessions after reset, rate limit, generic response.
- 🗣️ "The reset token is treated like a password: hashed, short-lived, single-use."
- ↪️ *Why hash the token?* → DB leak shouldn't allow resetting accounts.

**23. What is MFA and how does TOTP work?**
- **A:** Second factor (something you have). TOTP: shared secret + current time window → HMAC → 6-digit code; server computes the same.
- 🗣️ "Passkeys/WebAuthn are phishing-resistant and the modern direction."
- ↪️ *SMS OTP weakness?* → SIM swapping, interception.

**24. What are the OWASP Top 10 (main ones)?**
- **A:** Broken access control, cryptographic failures, injection, insecure design, security misconfiguration, vulnerable components, auth failures, integrity failures, logging/monitoring failures, SSRF.
- 🗣️ "Broken access control is #1: missing ownership checks are the most common real bug."
- ↪️ *SSRF?* → Server fetches attacker-supplied URL hitting internal services (e.g., cloud metadata); allowlist destinations.

**25. 🔥 Walk me through a secure login flow.**
- **A:** HTTPS → validate input + rate limit → find user → bcrypt/argon2 compare (dummy hash if missing) → issue short access token + rotating refresh token in HttpOnly cookie → store hashed refresh token → protected routes verify token + authorize → refresh endpoint rotates → logout revokes.
- 🗣️ "I'll describe it as a sequence…" (full version in `06` §15).
- ↪️ *Token stolen?* → Short expiry limits damage; reuse detection revokes the family.

---

## Git / Deployment (15)

**1. 🔥 git merge vs git rebase?**
- **A:** Merge joins histories with a merge commit (preserves history). Rebase replays your commits on top of another branch (linear history, rewrites hashes).
- 🗣️ "Rebase my private feature branch to stay current; merge (or squash-merge) into main. Never rebase shared branches."
- ↪️ *Golden rule?* → Don't rewrite history others have pulled.

**2. 🔥 How do you resolve a merge conflict?**
- **A:** Git marks `<<<<<<< ======= >>>>>>>`; understand both changes, edit to the correct result, run tests, `git add`, continue merge/rebase.
- 🗣️ "I talk to the other author if intent isn't clear, never just pick 'mine'."
- ↪️ *Reduce conflicts?* → Small PRs, frequent syncing, short-lived branches.

**3. 🔥 What is CI/CD?**
- **A:** CI: every push builds, lints, tests automatically. CD: passing builds deploy automatically (delivery = ready to deploy with manual approval; deployment = fully automatic).
- 🗣️ "PR → checks → merge → build image → deploy staging → smoke test → production."
- ↪️ *Tool?* → GitHub Actions/GitLab CI/Jenkins.

**4. 🔥 What is Docker? Container vs VM?**
- **A:** Docker packages an app with its dependencies into an image; containers are isolated processes sharing the host kernel. VMs virtualize hardware with a full guest OS (heavier, slower to start).
- 🗣️ "Containers solve 'works on my machine': same image runs in dev, CI, and prod."
- ↪️ *Image vs container?* → Image is the template; container is a running instance.

**5. git fetch vs git pull?**
- **A:** fetch downloads remote changes without touching your branch; pull = fetch + merge (or rebase with `--rebase`).
- 🗣️ "I fetch to inspect before integrating."
- ↪️ *`pull.rebase=true`?* → Avoids noisy merge commits.

**6. git reset vs git revert?**
- **A:** reset moves the branch pointer (rewrites history; soft/mixed/hard). revert creates a new commit undoing a previous one (safe for shared branches).
- 🗣️ "On main I revert; locally I reset."
- ↪️ *Recover a hard reset?* → `git reflog`.

**7. What is git stash? cherry-pick?**
- **A:** stash shelves uncommitted changes; cherry-pick applies a specific commit onto the current branch.
- 🗣️ "Cherry-pick is how I backport a hotfix to a release branch."
- ↪️ *Stash untracked files?* → `git stash -u`.

**8. Describe a branching strategy.**
- **A:** Trunk-based (short-lived branches, feature flags, deploy main frequently) or GitHub Flow; GitFlow for scheduled releases.
- 🗣️ "Short-lived feature branches, PR with review + CI, squash-merge to main, main is always deployable."
- ↪️ *Feature flags?* → Deploy code dark, enable gradually.

**9. What makes a good Dockerfile?**
- **A:** Small base (alpine/slim), multi-stage build, copy package files first for layer caching, `npm ci --omit=dev`, `.dockerignore`, non-root user, exec-form CMD, healthcheck.
- 🗣️ "Multi-stage keeps build tools out of the production image."
- ↪️ *Why copy package.json first?* → Dependencies layer is cached until it changes.

**10. What is Docker Compose?**
- **A:** YAML defining multi-container apps (API, Postgres, Redis) with networks, volumes, env; `docker compose up`.
- 🗣️ "One command gives every developer the same local stack."
- ↪️ *Production?* → Usually ECS/Kubernetes instead.

**11. What is Nginx used for?**
- **A:** Reverse proxy, load balancer, static file server, TLS termination, gzip, caching, rate limiting.
- 🗣️ "Nginx sits in front of Node handling TLS, static assets, and load balancing."
- ↪️ *Reverse vs forward proxy?* → Reverse represents servers; forward represents clients.

**12. How do you deploy without downtime?**
- **A:** Rolling deploys behind an LB with health checks, blue-green, or canary; backward-compatible DB migrations (expand → migrate → contract); graceful shutdown.
- 🗣️ "New instances must pass health checks before old ones drain."
- ↪️ *Rollback?* → Redeploy previous image tag; migrations must stay backward-compatible.

**13. Which AWS services would you use for a full stack app?**
- **A:** S3 + CloudFront (frontend), ALB + ECS Fargate/EC2 (API), RDS (Postgres), ElastiCache (Redis), SQS (queues), Secrets Manager, CloudWatch, Route 53, ACM, IAM.
- 🗣️ "Static frontend on S3+CloudFront, containers on ECS behind an ALB, managed Postgres and Redis."
- ↪️ *Why managed DB?* → Backups, failover, patching handled.

**14. Horizontal vs vertical scaling?**
- **A:** Vertical: bigger machine (simple, limited, single point of failure). Horizontal: more machines (needs stateless app + LB, near-unlimited).
- 🗣️ "Scale the app horizontally; the DB vertically first, then replicas, then sharding."
- ↪️ *Autoscaling trigger?* → CPU, request count, queue depth, latency.

**15. What is a CDN?**
- **A:** Globally distributed edge caches serving static (and cacheable dynamic) content close to users.
- 🗣️ "Hashed asset filenames get long cache lifetimes; index.html gets short ones so deploys show up."
- ↪️ *Cache invalidation?* → Versioned filenames instead of purges.

---

## System Design (20)

**1. 🔥 How do you approach a system design question?**
- **A:** Requirements (functional + non-functional) → estimates → API → data model → high-level design → deep dives (bottlenecks, scaling, failures) → trade-offs.
- 🗣️ "Let me clarify requirements before drawing anything."
- ↪️ *Most common mistake?* → Jumping to microservices/Kafka without requirements.

**2. 🔥 Design a URL shortener.**
- **A:** POST creates code (base62 of ID or random + uniqueness check), GET redirects (302/301). Read-heavy → cache in Redis, CDN; KV/SQL store; analytics async via queue.
- 🗣️ "100:1 read/write ratio, so caching the redirect path is the key design decision." (`09` §D1)
- ↪️ *Collisions?* → Counter-based IDs avoid them; random needs unique constraint + retry.

**3. 🔥 Explain caching strategies.**
- **A:** Cache-aside (app reads cache, falls back to DB, populates), write-through, write-behind, read-through; TTL + invalidation on writes; eviction (LRU).
- 🗣️ "Cache-aside with TTL and delete-on-write is my default."
- ↪️ *Cache stampede?* → Locking/single-flight, staggered TTLs, stale-while-revalidate.

**4. 🔥 What is a load balancer?**
- **A:** Distributes traffic across servers (round robin, least connections, hash); health checks; L4 vs L7; TLS termination.
- 🗣️ "It removes unhealthy instances and enables horizontal scaling."
- ↪️ *Sticky sessions?* → Avoid; keep servers stateless.

**5. 🔥 Monolith vs microservices?**
- **A:** Monolith: simple deploys, easy transactions, one codebase. Microservices: independent scaling/deploys/teams, but network failures, distributed data, ops overhead.
- 🗣️ "Start with a modular monolith; extract services when team or scaling pain demands it."
- ↪️ *Data in microservices?* → Database per service; communicate via APIs/events.

**6. 🔥 Design an e-commerce system (Amazon-like).**
- **A:** Services: catalog (search via Elasticsearch, cached), cart (Redis/DB), order (Postgres, ACID), payment (idempotent, webhooks), inventory (atomic decrement/reservations), notifications (queue). CDN for images.
- 🗣️ "The hard parts are inventory correctness and payment idempotency." (`07`, `09` §D2)
- ↪️ *Flash sale?* → Queue/virtual waiting room, Redis stock counter, rate limiting.

**7. Design a chat application.**
- **A:** WebSockets via gateway, Redis pub/sub or Kafka to fan out across servers, messages in Cassandra/Postgres partitioned by conversation, presence in Redis with TTL, push notifications for offline users.
- 🗣️ "Persist first, then deliver; clients dedupe with client-generated message IDs." (`09` §D3)
- ↪️ *Message ordering?* → Per-conversation sequence number.

**8. Design a notification system.**
- **A:** API → validate/preferences → queue per channel (email/SMS/push) → workers → providers, with retries, DLQ, idempotency, rate limits, templates, delivery tracking.
- 🗣️ "Queues decouple producers from slow third-party providers." (`09` §D4)
- ↪️ *Avoid duplicates?* → Idempotency key per notification.

**9. What is a message queue and why use one?**
- **A:** Asynchronous buffer between producers and consumers (SQS, RabbitMQ, Kafka): decoupling, load leveling, retries, background processing.
- 🗣️ "Sending an email shouldn't make checkout slower or fail it."
- ↪️ *Kafka vs SQS?* → Kafka = replayable ordered log/streams; SQS = simple managed queue.

**10. Database replication and read replicas?**
- **A:** Primary handles writes, replicas copy via log and serve reads; async replication has lag.
- 🗣️ "Read-your-writes reads go to primary right after a user's update."
- ↪️ *Failover?* → Promote a replica (RDS Multi-AZ automates).

**11. What is database sharding?**
- **A:** Horizontal partitioning across nodes by shard key (hash/range/directory). Problems: cross-shard joins/transactions, rebalancing, hot keys.
- 🗣️ "Sharding is a last resort after indexing, caching, replicas, and vertical scaling."
- ↪️ *Consistent hashing?* → Minimizes key movement when nodes change.

**12. How do you design a rate limiter?**
- **A:** Algorithms: token bucket, leaky bucket, fixed window, sliding window log/counter. Redis atomic INCR/Lua shared across instances; 429 + headers.
- 🗣️ "Token bucket allows bursts while enforcing an average rate."
- ↪️ *Where?* → API gateway for global, app for per-feature limits.

**13. What is consistent hashing?**
- **A:** Nodes and keys on a hash ring; key goes to next node clockwise; adding/removing a node moves only ~1/N keys; virtual nodes balance load.
- 🗣️ "Used by distributed caches and DynamoDB/Cassandra-style partitioning."
- ↪️ *Why not `hash % N`?* → Changing N remaps almost all keys.

**14. Strong vs eventual consistency?**
- **A:** Strong: every read sees the latest write. Eventual: replicas converge over time; reads may be stale.
- 🗣️ "Balances and stock need strong; like counts and feeds can be eventual."
- ↪️ *Example of eventual in practice?* → Replica lag, DNS, CDN caches.

**15. Design a task management system (Jira/Trello-lite).**
- **A:** Entities: workspace, project, board, task, comment, users/roles; Postgres; REST; real-time updates via WebSocket/SSE; ordering with fractional ranks; activity log; search; RBAC per workspace.
- 🗣️ "Relational data with permissions: Postgres plus real-time push." (`09` §D5)
- ↪️ *Concurrent edits?* → Optimistic locking with version column.

**16. How do you handle failures in distributed systems?**
- **A:** Timeouts, retries with exponential backoff + jitter, idempotency, circuit breakers, bulkheads, fallbacks, DLQs, health checks.
- 🗣️ "Every network call can fail or hang, so every call gets a timeout."
- ↪️ *Retry danger?* → Retry storms; cap retries and use jitter.

**17. What is an API gateway?**
- **A:** Single entry point: routing, auth, rate limiting, SSL, request aggregation, logging.
- 🗣️ "Cross-cutting concerns live in the gateway so services stay focused."
- ↪️ *Risk?* → Single point of failure/bottleneck; run it highly available.

**18. How do you ensure high availability?**
- **A:** Redundancy everywhere (multi-AZ instances, DB failover, replicated cache), health checks, autoscaling, no single points of failure, backups, graceful degradation.
- 🗣️ "99.9% is about 8.8 hours of downtime a year; each extra nine costs a lot more."
- ↪️ *RPO vs RTO?* → Max acceptable data loss vs max acceptable downtime.

**19. How do you design for observability?**
- **A:** Logs (structured, request IDs), metrics (RED: rate/errors/duration; USE), traces (OpenTelemetry), dashboards, alerts on SLOs.
- 🗣️ "Metrics tell me something's wrong, traces tell me where, logs tell me why."
- ↪️ *p99 vs average?* → Averages hide tail latency users feel.

**20. What is the outbox pattern / saga?**
- **A:** Outbox: write the business change and an event row in the same DB transaction; a relay publishes events (no dual-write inconsistency). Saga: a distributed transaction as a sequence of local steps with compensating actions.
- 🗣️ "Order created + 'OrderCreated' event saved atomically; if payment later fails, compensations release stock."
- ↪️ *Choreography vs orchestration?* → Services react to events vs a coordinator directs steps.
