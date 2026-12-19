# Module 9 · Basic System Design for Full Stack Engineers

> Interview-level, practical. Must-know: the **answer framework** (§15.0), **caching**, **load balancing**, **replication vs sharding**, **queues**, **rate limiting**, and the **URL shortener** design. Other designs: e-commerce, chat, notifications, task management.

---

## 15.0 How to answer any system design question (framework) — 🔴 P1

```mermaid
flowchart LR
    A["1 REQUIREMENTS (3-5 min)<br/>functional: what features?<br/>non-functional: scale, latency,<br/>availability, consistency"] --> B["2 ESTIMATES<br/>users, QPS (read/write),<br/>storage, bandwidth"]
    B --> C["3 API<br/>main endpoints"]
    C --> D["4 DATA MODEL<br/>entities, SQL vs NoSQL"]
    D --> E["5 HIGH-LEVEL DESIGN<br/>boxes & arrows"]
    E --> F["6 DEEP DIVES<br/>bottlenecks, scaling,<br/>failure handling"]
    F --> G["7 TRADE-OFFS<br/>what you'd improve next"]
```

**Back-of-envelope cheats:** 1 day ≈ **86,400 s ≈ 10⁵ s**. 1M requests/day ≈ **12 req/s** average; peak ≈ 2–10× average. 1 KB × 1M = 1 GB. A single well-tuned Postgres handles thousands of simple QPS; Redis ~100k ops/s per node; one Node instance hundreds to thousands of I/O-bound req/s.

🗣️ **Opening line to use:** "Before designing, let me clarify requirements and scale, then I'll propose an API and data model, sketch a high-level design, and dive into the bottlenecks."

---

## 15.1 Fundamentals (compact) — 🔴/🟡

### Client–server & three-tier architecture
```mermaid
flowchart LR
    P["PRESENTATION tier<br/>React in browser / mobile app"] <-->|"HTTP/JSON"| L["LOGIC (application) tier<br/>Node/Express API: business rules"]
    L <-->|"SQL / drivers"| D["DATA tier<br/>PostgreSQL, Redis, S3"]
```
Each tier scales and deploys independently; the presentation tier never talks to the DB directly (security + encapsulation).

### Load balancers
| Topic | Notes |
|---|---|
| Algorithms | **Round robin**, weighted RR, **least connections**, IP hash (sticky), latency-based |
| L4 vs L7 | **L4** (transport: TCP/UDP, fast, can't see URLs; AWS NLB) vs **L7** (HTTP-aware: path/host routing, headers, cookies, TLS termination; AWS ALB, Nginx) |
| Health checks | Remove unhealthy instances automatically (`/health`) |
| Sticky sessions | Possible, but prefer **stateless** apps (sessions in Redis) |
| Avoid LB as SPOF | Managed LBs are redundant; DNS-level failover across regions |

### Caching (and Redis)
```mermaid
flowchart LR
    C["Client"] --> BC["Browser cache<br/>(Cache-Control)"] --> CDN["CDN edge"] --> API["API"]
    API --> RC[("Redis<br/>app cache")]
    API --> DB[("DB<br/>(+ its buffer cache)")]
```

| Strategy | How | Pros / cons |
|---|---|---|
| **Cache-aside (lazy)** | App reads cache → miss → read DB → write cache (TTL) | ✅ simple, only caches what's used / first request slow, stale until TTL/invalidation |
| **Read-through** | Cache library loads from DB on miss | Same as above, logic in cache layer |
| **Write-through** | Write to cache and DB together | ✅ cache always fresh / slower writes, caches unread data |
| **Write-behind (write-back)** | Write to cache, flush to DB async | ✅ fast writes / **data loss risk** |

- **Eviction:** LRU (most common), LFU, TTL. Redis `maxmemory-policy allkeys-lru`.
- **Invalidation:** on update, **delete** the key (not update it) → next read repopulates. "There are only two hard things in CS: cache invalidation and naming things."
- **Cache stampede / thundering herd:** popular key expires → 1,000 requests hit the DB at once. Fixes: request coalescing / mutex lock per key, stale-while-revalidate, jittered TTLs, early refresh.
- **What to cache:** hot, read-heavy, expensive-to-compute, tolerant of slight staleness (product pages, category lists, sessions, feed). **Not:** rapidly changing critical data (stock counts at checkout, balances).

### Database replication
```mermaid
flowchart LR
    W["Writes"] --> PR[("Primary")]
    PR -->|"async WAL stream"| R1[("Replica 1")]
    PR -->|"async"| R2[("Replica 2")]
    RD["Reads"] --> R1 & R2
```
- **Primary–replica:** writes go to the primary; replicas copy changes and serve **reads** → read scaling + HA (promote a replica on failure).
- **Async** (fast, possible **replication lag** → stale reads; a user might not see their own just-written comment) vs **sync** (no loss, slower writes). Fix lag issues with **read-your-writes**: route a user's reads to the primary for a few seconds after they write.
- Doesn't help **write** scaling.

### Database sharding (partitioning)
```mermaid
flowchart TB
    APP["App / router"] -->|"hash(user_id) % 4"| S0[("Shard 0")]
    APP --> S1[("Shard 1")]
    APP --> S2[("Shard 2")]
    APP --> S3[("Shard 3")]
```
| Strategy | How | Risk |
|---|---|---|
| **Range** | user_id 1–1M → shard 1… | Hot spots (new users all on the last shard) |
| **Hash** | `hash(key) % N` (better: **consistent hashing**) | Range queries hit all shards; resharding moves data (consistent hashing minimizes it) |
| **Directory / lookup** | Table maps key → shard | Lookup service is a dependency |
| **Geo** | By region | Uneven sizes |

Costs: **cross-shard joins/transactions are hard**, rebalancing, operational complexity. **Do it last:** first indexes → caching → read replicas → vertical scaling → partitioning tables → sharding.

### Stateless backend
No user/session data in server memory or local disk → any instance can handle any request → horizontal scaling, safe restarts, autoscaling. State goes to DB/Redis/S3/tokens.

### Message queues
```mermaid
flowchart LR
    P["Producer<br/>(Order API)"] -->|"publish OrderPlaced"| Q[["Queue / Topic"]]
    Q --> C1["Consumer: Email"]
    Q --> C2["Consumer: Inventory"]
    Q --> C3["Consumer: Analytics"]
    C1 -->|"fails N times"| DLQ[["Dead-letter queue"]]
```
- **Why:** decouple services, absorb traffic spikes (buffer), async processing (respond fast), retries, fan-out.
- **Point-to-point** (each message processed by one worker: job queue) vs **pub/sub** (each subscriber gets a copy).
- **Tools:** RabbitMQ (classic broker, routing), **AWS SQS** (managed queue) + **SNS** (pub/sub), **Kafka** (distributed log: high throughput, replay, ordering per partition, event streaming), Redis/BullMQ (simple jobs).
- **Delivery semantics:** at-most-once, **at-least-once** (most common → **idempotent consumers**), exactly-once (hard; usually "effectively once" via idempotency).

### Rate limiting algorithms
| Algorithm | Idea | Notes |
|---|---|---|
| Fixed window | Count per minute bucket | Simple; burst at window edges (2× limit) |
| Sliding window log | Store timestamps of requests | Accurate; memory heavy |
| Sliding window counter | Weighted current + previous window | Good approximation, cheap |
| **Token bucket** | Bucket refills at rate r, capacity b; each request takes a token | Allows bursts up to b, smooth average; used by AWS/Stripe |
| Leaky bucket | Queue drains at fixed rate | Smooths output |

```js
// Fixed-window limiter in Redis (atomic INCR + EXPIRE), key per user per minute
async function isAllowed(userId, limit = 100) {
  const key = `rl:${userId}:${Math.floor(Date.now() / 60000)}`;
  const count = await redis.incr(key);
  if (count === 1) await redis.expire(key, 60);
  return count <= limit;          // false → 429 Too Many Requests + Retry-After
}
```

### API gateway
Single entry point in front of services: **routing**, **authentication**, **rate limiting**, request/response transformation, aggregation (BFF), SSL termination, logging/metrics, caching. Examples: AWS API Gateway, Kong, Nginx, Envoy. Risk: bottleneck/SPOF → must be redundant; don't put business logic in it.

### Database connection pooling
```mermaid
flowchart LR
    R1["request"] & R2["request"] & R3["request"] --> POOL["Pool (max 20)<br/>reuse open connections"]
    POOL --> C1["conn"] & C2["conn"] & C3["conn"] --> DB[("PostgreSQL<br/>max_connections ~100-500")]
```
Opening a DB connection is expensive (TCP + TLS + auth + a backend process per connection in Postgres). A **pool** keeps N connections open and lends them to requests. Size it so `pool_size × app_instances ≤ DB max_connections` (with headroom). With many instances/serverless, use **PgBouncer** / RDS Proxy. Always **release** connections (finally block), or the pool is exhausted and requests hang.

### CAP & monolith vs microservices
See `05c` §11.11 (CAP) and `03b` §8.11 (monolith vs microservices).

🗣️ **Fundamentals summary answer:** "My scaling playbook: keep the API stateless and scale it horizontally behind a load balancer; put a CDN in front for static assets; cache hot reads in Redis with cache-aside and TTLs; index queries properly; add read replicas for read-heavy load; move slow work to queues with idempotent consumers; rate-limit at the gateway; pool database connections; and only shard when writes or data size outgrow a single primary."

---

## 15.2 Design 1: URL Shortener (bit.ly) — 🔴 P1

### Requirements
- **Functional:** create short URL from long URL (optional custom alias, expiry); redirect short → long; basic click analytics.
- **Non-functional:** very low redirect latency, high availability, **read-heavy** (≈100:1), short codes unpredictable enough to not be enumerable (optional).

### Estimates
- 100M new URLs/month → ~**40 writes/s** avg (peaks ~400/s).
- 100:1 reads → ~**4,000 redirects/s** avg (peaks ~40k/s).
- Storage: ~500 B/record × 1.2B/year ≈ **600 GB/year**.
- Code length: base62 (`a-z A-Z 0-9`) with **7 chars → 62⁷ ≈ 3.5 trillion** codes: plenty.

### API
```http
POST /api/v1/urls            { "longUrl": "https://flipkart.com/...", "customAlias": "diwali", "expiresAt": "..." }
→ 201 { "code": "aZ3kP9q", "shortUrl": "https://sho.rt/aZ3kP9q" }

GET /{code}                  → 301/302 Location: https://flipkart.com/...     (404 if missing, 410 if expired)
GET /api/v1/urls/{code}/stats → { "clicks": 10234, "byCountry": {...} }
```

### Architecture
```mermaid
flowchart LR
    U["User / browser"] --> CDN["CDN (can cache 301s)"] --> LB["Load balancer"]
    LB --> W["Write API<br/>(create short URL)"]
    LB --> R["Redirect service<br/>(stateless, many instances)"]
    W --> KGS["ID generator<br/>(counter ranges / Snowflake)"]
    W --> DB[("URL store<br/>PostgreSQL or DynamoDB/Cassandra<br/>code → long_url")]
    R --> C[("Redis cache<br/>hot codes, LRU")]
    C -.->|"miss"| DB
    R -->|"click event (async)"| Q[["Kafka / SQS"]]
    Q --> AN["Analytics workers"] --> ADB[("Analytics store<br/>ClickHouse / aggregated tables")]
```

### Redirect flow
```mermaid
sequenceDiagram
    participant B as Browser
    participant R as Redirect service
    participant C as Redis
    participant D as DB
    participant Q as Queue
    B->>R: GET /aZ3kP9q
    R->>C: GET url:aZ3kP9q
    alt cache hit (most requests)
        C-->>R: long URL
    else miss
        R->>D: SELECT long_url, expires_at WHERE code = aZ3kP9q
        D-->>R: row
        R->>C: SET url:aZ3kP9q with TTL
    end
    R->>Q: publish click event (non-blocking)
    R-->>B: 302 Location long URL
```

### Generating the short code (the key deep dive)
| Approach | How | Trade-offs |
|---|---|---|
| **Counter + base62** | Unique numeric ID → base62 encode (`125 → "21"`) | ✅ no collisions, short / sequential = guessable; global counter is a bottleneck → give each server a **range** of IDs (e.g. from Redis `INCRBY 1000` or a DB sequence), or use Snowflake-style IDs |
| **Hash (MD5/SHA) of long URL, take 7 chars** | Deterministic | ❌ collisions → check & retry with salt; same URL → same code (could be a feature) |
| **Random 7 chars** | Generate + insert with UNIQUE constraint, retry on conflict | ✅ unguessable; collision probability low at this keyspace; needs uniqueness check |
| **Key Generation Service** | Pre-generate unused codes in a table/queue; servers grab batches | ✅ fast, no collisions / extra service to run |

```js
const ALPHABET = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';
function toBase62(num) {            // num: BigInt or Number id
  let s = '';
  do { s = ALPHABET[num % 62] + s; num = Math.floor(num / 62); } while (num > 0);
  return s;
}
```

### Database design
```sql
CREATE TABLE urls (
  code        VARCHAR(10) PRIMARY KEY,       -- lookup key for redirects
  long_url    TEXT NOT NULL,
  user_id     BIGINT,                         -- owner (optional)
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at  TIMESTAMPTZ
);
CREATE INDEX idx_urls_user ON urls (user_id, created_at DESC);
-- Access pattern is pure key-value → also a great fit for DynamoDB/Cassandra at very large scale.
```

### 301 vs 302
- **301 Permanent:** browsers/CDNs **cache** the redirect → less load, but **you lose analytics** for repeat clicks and can't change the destination.
- **302 Temporary:** every click hits your service → accurate analytics, editable links. bit.ly-style services typically use 301/302 based on product needs.

### Bottlenecks & improvements
- Redirect latency → Redis cache (80/20: a small % of links get most traffic), CDN caching, multi-region read replicas.
- Analytics shouldn't slow redirects → **async** via queue; aggregate in batches.
- ID generator SPOF → ranges per server / Snowflake (timestamp + machine id + sequence).
- Abuse (spam/phishing links) → rate limiting per user/IP, URL safety checks (Safe Browsing API), CAPTCHA.
- Expired links cleanup → TTL in DynamoDB, or batch job.
- Hot links during viral events → cache + CDN.

🗣️ **Say:** "It's a read-heavy key-value problem. Writes generate a unique 7-character base62 code, giving about 3.5 trillion combinations, from a counter allocated in ranges per server, or random codes with a uniqueness constraint, and store code to long URL. Redirects are a cache-first lookup in Redis with DB fallback, returning a 302 if we want analytics or a 301 to let browsers cache. Click events go to a queue so analytics never slows the redirect. I'd scale the stateless redirect service horizontally and the store with replicas or a key-value database like DynamoDB."

---

## 15.3 Design 2: E-commerce application (Amazon/Flipkart) — 🔴 P1

Full end-to-end design is in **`07-fullstack-ecommerce-architecture.md`**. System-design additions when asked "at scale":

```mermaid
flowchart TB
    C["Web / mobile"] --> CDN["CDN"] --> GW["API Gateway<br/>(auth, rate limit, routing)"]
    GW --> CAT["Catalog service<br/>(read heavy, Redis cache)"]
    GW --> SRCH["Search service<br/>(Elasticsearch/OpenSearch)"]
    GW --> CART["Cart service<br/>(Redis / DynamoDB)"]
    GW --> ORD["Order service<br/>(PostgreSQL, ACID)"]
    GW --> PAY["Payment service<br/>(gateway, webhooks)"]
    GW --> INV["Inventory service<br/>(atomic reservations)"]
    ORD -->|"OrderPlaced"| BUS[["Kafka event bus"]]
    PAY -->|"PaymentCaptured"| BUS
    BUS --> NOTIF["Notification service"]
    BUS --> SHIP["Fulfilment / shipping"]
    BUS --> REC["Recommendations / analytics"]
    CAT -->|"CDC: product changes"| SRCH
```

| Component | Responsibility | Data store |
|---|---|---|
| Catalog | Product details, categories, prices | Postgres/Mongo + Redis cache + CDN images |
| Search | Full-text, filters, facets, typo tolerance, ranking | Elasticsearch (synced via events/CDC) |
| Cart | Per-user cart, guest carts | Redis/DynamoDB (fast, key-value by user) |
| Inventory | Stock, reservations | Postgres with conditional updates / Redis counters for flash sales |
| Order | Order lifecycle, state machine | Postgres (ACID) |
| Payment | Gateway integration, idempotency, reconciliation | Postgres |
| Notification | Email/SMS/push | Queue + workers |

**APIs:** see `07` §13.4. **Bottlenecks:** catalog reads (cache + CDN + replicas), search (dedicated engine), flash-sale inventory contention (Redis atomic `DECR` gate + queue orders, virtual waiting room), payment reliability (idempotency + webhooks + reconciliation), checkout consistency (sagas if split into services).

🗣️ **Say:** "I'd split by domain once scale demands it: catalog and search are read-heavy and heavily cached, with search in Elasticsearch fed by change events; cart is a key-value workload; inventory and orders need strong consistency, so they stay in Postgres with atomic reservations; payments are idempotent and webhook-driven. Services communicate through an event bus for side effects like notifications and fulfilment, and checkout spanning services becomes a saga with compensating actions, like releasing stock if payment fails."

---

## 15.4 Design 3: Chat application (WhatsApp/Messenger-lite) — 🟡 P2

### Requirements
1:1 and group chat, real-time delivery, online/offline presence, delivery/read receipts, message history, offline users get messages later (push notification), media sharing.
Non-functional: low latency (<200 ms), messages never lost, per-conversation ordering, millions of concurrent connections.

### Architecture
```mermaid
flowchart TB
    A["User A app"] <-->|"WebSocket"| G1["Chat gateway 1<br/>(holds open connections)"]
    B["User B app"] <-->|"WebSocket"| G2["Chat gateway 2"]
    G1 & G2 --> CS["Chat service<br/>(validate, assign sequence, persist)"]
    CS --> MDB[("Message store<br/>Cassandra / ScyllaDB<br/>partition: conversation_id")]
    CS --> PS[("Redis pub/sub or Kafka<br/>route to gateway holding recipient")]
    PS --> G1 & G2
    G1 & G2 --> PR[("Redis presence<br/>user → gateway, TTL heartbeat")]
    CS -->|"recipient offline"| PN["Push notification service<br/>(FCM / APNs)"]
    A -->|"media upload (presigned URL)"| S3[("S3 + CDN")]
```

### Message send flow
```mermaid
sequenceDiagram
    participant A as User A
    participant G1 as Gateway 1
    participant CS as Chat service
    participant DB as Message store
    participant R as Redis (presence + pub/sub)
    participant G2 as Gateway 2
    participant B as User B
    A->>G1: send msg (clientMsgId, conversationId, text)
    G1->>CS: forward
    CS->>DB: persist with server timestamp + sequence number
    CS-->>A: ack (sent ✓)
    CS->>R: where is User B?
    alt B online
        R-->>CS: gateway 2
        CS->>R: publish to channel gateway 2
        R->>G2: message
        G2->>B: deliver over WebSocket
        B-->>CS: delivered ack (✓✓), later read receipt (blue)
    else B offline
        CS->>CS: push notification via FCM/APNs, B syncs history on reconnect
    end
```

### Data model
```sql
-- Wide-column store keyed for "latest messages in a conversation" queries
messages (
  conversation_id  UUID,        -- partition key → all messages of a chat together
  message_id       TIMEUUID,    -- clustering key, time-ordered → ordering + pagination
  sender_id        UUID,
  body             TEXT,
  media_url        TEXT,
  client_msg_id    UUID,        -- idempotency: dedupe client retries
  PRIMARY KEY (conversation_id, message_id)
) WITH CLUSTERING ORDER BY (message_id DESC);

conversations (id, type 'direct'|'group', name, created_at)
conversation_members (conversation_id, user_id, role, last_read_message_id)   -- read receipts / unread counts
```

### APIs / events
```http
GET  /api/conversations                                   → list with last message + unread count
GET  /api/conversations/:id/messages?before=<msgId>&limit=50   → history (cursor pagination)
POST /api/conversations                                   → create group
WS   connect wss://chat.app/ws  (auth token)
WS → { type: "message.send", conversationId, clientMsgId, body }
WS ← { type: "message.new", message }   { type: "message.ack", clientMsgId, messageId }
WS ← { type: "receipt", messageId, status: "delivered"|"read" }   { type: "presence", userId, online }
```

### Bottlenecks & improvements
- **Millions of connections** → many gateway servers (each holds ~100k+ connections), L4 load balancing, connection registry in Redis.
- **Cross-server delivery** → pub/sub (Redis) or Kafka; presence maps user → gateway.
- **Ordering** → per-conversation sequence numbers assigned by server; clients sort; idempotent `clientMsgId` for retries.
- **Group fan-out** (large groups) → fan-out on write to online members only; big groups use fan-out on read.
- **Presence** → heartbeats with TTL keys; throttle presence broadcasts.
- **Reliability** → persist before ack; client retries until ack; sync on reconnect by last seen message ID.
- **End-to-end encryption** (Signal protocol) → server stores ciphertext only.

🗣️ **Say:** "Clients keep a persistent WebSocket to a gateway tier. When A sends a message, the chat service persists it first, partitioned by conversation and ordered by a time-based ID, then acks to A. It looks up B's gateway in a Redis presence registry and publishes to that gateway through pub/sub, which pushes it to B; if B is offline, we send a push notification and B syncs history on reconnect. Client message IDs make retries idempotent, and per-conversation ordering comes from server-assigned IDs. Scaling is mainly adding gateway servers and partitioning the message store by conversation."

---

## 15.5 Design 4: Notification system — 🟡 P2

### Requirements
Send **email, SMS, push, in-app** notifications triggered by events (order shipped, OTP, promotions); user preferences and opt-outs; templates; scheduling; retries; no duplicates; rate limits (don't spam); track delivery status. OTPs are high priority; marketing is bulk/low priority.

### Architecture
```mermaid
flowchart LR
    SRC["Producers: Order svc, Auth svc,<br/>Marketing campaigns"] -->|"event / API call"| NS["Notification service<br/>• validate + idempotency key<br/>• load user preferences & opt-outs<br/>• render template (i18n)<br/>• rate limit per user<br/>• schedule (quiet hours)"]
    NS --> PDB[("Postgres: templates, preferences,<br/>notification log + status")]
    NS --> QH[["High-priority queue<br/>(OTP, security)"]]
    NS --> QE[["Email queue"]]
    NS --> QS[["SMS queue"]]
    NS --> QP[["Push queue"]]
    QH & QE & QS & QP --> W["Channel workers<br/>(retry w/ exponential backoff)"]
    W --> SES["Email: SES / SendGrid"]
    W --> TW["SMS: Twilio / MSG91"]
    W --> FCM["Push: FCM / APNs"]
    W --> INAPP["In-app: store + WebSocket/SSE"]
    W -->|"after N failures"| DLQ[["Dead-letter queue + alerts"]]
    SES & TW & FCM -->|"delivery callbacks"| NS
```

### Data model
```sql
notification_templates (id, key 'order_shipped', channel, locale, subject, body_template, version)
user_preferences      (user_id, channel, category 'marketing'|'transactional', enabled, quiet_hours)
device_tokens         (user_id, platform, token, last_seen_at)
notifications (
  id BIGSERIAL PRIMARY KEY,
  idempotency_key TEXT UNIQUE,       -- event_id + channel → never send twice
  user_id BIGINT, channel TEXT, template_key TEXT, payload JSONB,
  status TEXT,                       -- QUEUED → SENT → DELIVERED / FAILED / SKIPPED(opt-out)
  attempts INT DEFAULT 0, provider_message_id TEXT,
  scheduled_at TIMESTAMPTZ, sent_at TIMESTAMPTZ, created_at TIMESTAMPTZ DEFAULT now()
);
in_app_notifications (id, user_id, title, body, link, read_at, created_at)
```

### APIs
```http
POST /api/v1/notifications   { "userId": 42, "templateKey": "order_shipped", "channels": ["email","push"],
                               "data": { "orderId": 1001 }, "idempotencyKey": "order-1001-shipped" } → 202 Accepted
GET  /api/v1/users/42/notifications?unread=true      (in-app inbox)
PATCH /api/v1/notifications/:id/read
PUT  /api/v1/users/42/preferences
```

### Bottlenecks & improvements
- Provider outages → retries with backoff, **fallback provider**, circuit breaker; DLQ.
- Duplicates → idempotency key per (event, channel); at-least-once queues + idempotent workers.
- Spikes (campaign to 10M users) → separate bulk queue so OTPs aren't delayed; throttle to provider rate limits; batch APIs.
- User experience → preference checks, frequency caps, quiet hours/time zones, unsubscribe links (legal requirement for marketing).
- Observability → delivery/open rates, failure dashboards.

🗣️ **Say:** "Producers call the notification service or emit events. It deduplicates with an idempotency key, checks user preferences and opt-outs, renders the template, applies per-user rate limits, and enqueues per channel, with a separate high-priority queue so OTPs never wait behind a marketing blast. Channel workers call providers like SES, Twilio, and FCM with exponential-backoff retries, falling back to a secondary provider, and dead-letter after repeated failures. Every notification has a status row updated from provider delivery callbacks."

---

## 15.6 Design 5: Task management application (Trello / Jira-lite) — 🟡 P2

### Requirements
Workspaces → projects/boards → columns → tasks; assign users, due dates, labels, comments, attachments; drag-and-drop reordering; activity history; search & filters; real-time updates when teammates change things; notifications; roles (owner/admin/member/viewer).
Non-functional: consistent data (no lost updates), snappy UI, multi-tenant isolation.

### Architecture
```mermaid
flowchart LR
    WEB["React app<br/>optimistic UI (TanStack Query)"] -->|"REST"| API["Express API<br/>(stateless)"]
    WEB <-->|"WebSocket (board room)"| RT["Realtime service<br/>(Socket.IO + Redis adapter)"]
    API --> PG[("PostgreSQL<br/>workspaces, boards, tasks,<br/>comments, activity")]
    API --> RD[("Redis<br/>cache, pub/sub, rate limits")]
    API -->|"TaskUpdated event"| RD
    RD --> RT
    API --> S3[("S3: attachments<br/>(presigned uploads)")]
    API --> Q[["Queue"]] --> NW["Notification worker<br/>(due-date reminders, mentions)"]
    PG -.->|"sync"| ES[("Search index (optional)")]
```

### Data model
```mermaid
erDiagram
    WORKSPACES ||--o{ WORKSPACE_MEMBERS : has
    USERS ||--o{ WORKSPACE_MEMBERS : joins
    WORKSPACES ||--o{ BOARDS : contains
    BOARDS ||--o{ COLUMNS : has
    COLUMNS ||--o{ TASKS : holds
    TASKS ||--o{ COMMENTS : has
    TASKS ||--o{ TASK_ASSIGNEES : assigned
    USERS ||--o{ TASK_ASSIGNEES : works_on
    TASKS ||--o{ ACTIVITY_LOG : records
    WORKSPACE_MEMBERS {
        bigint workspace_id PK,FK
        bigint user_id PK,FK
        varchar role "owner admin member viewer"
    }
    TASKS {
        bigint id PK
        bigint board_id FK
        bigint column_id FK
        varchar title
        text description
        varchar position "fractional index for ordering"
        date due_date
        int version "optimistic locking"
        timestamptz updated_at
    }
    ACTIVITY_LOG {
        bigint id PK
        bigint task_id FK
        bigint actor_id FK
        varchar action
        jsonb diff
        timestamptz created_at
    }
```

**Ordering tasks within a column (drag & drop):** don't renumber every task on each move. Use **fractional indexing** / lexicographic ranks: moving a task between positions `"a"` and `"b"` gives it `"an"`, so only **one row** is updated. (Jira uses LexoRank.)

**Concurrent edits:** `version` column + optimistic locking → `PATCH /tasks/:id` with `If-Match: "version-7"` → 409 Conflict if someone else edited; UI shows the latest and lets the user re-apply.

### APIs
```http
GET    /api/v1/workspaces/:wid/boards
GET    /api/v1/boards/:bid?include=columns,tasks          (one call to render a board)
POST   /api/v1/boards/:bid/tasks            { columnId, title, position }
PATCH  /api/v1/tasks/:id                    { title?, description?, dueDate?, version }
POST   /api/v1/tasks/:id/move               { toColumnId, afterTaskId, beforeTaskId }
POST   /api/v1/tasks/:id/comments           { body }   (parses @mentions → notifications)
GET    /api/v1/boards/:bid/tasks?assignee=me&label=bug&due=overdue
WS     join room "board:<bid>" → events: task.created | task.updated | task.moved | comment.added
```

**Authorization:** every query scoped by workspace membership (`JOIN workspace_members … WHERE user_id = $me`); roles decide write access; viewers read-only. This is multi-tenant isolation; a missing check leaks other companies' data.

### Bottlenecks & improvements
- Real-time fan-out across API instances → Redis pub/sub adapter for Socket.IO; rooms per board.
- Large boards → paginate/virtualize columns; load card summaries, fetch details on open.
- Activity log growth → partition by month / archive.
- Search → Postgres full-text (`tsvector` + GIN) first, Elasticsearch later.
- Offline/flaky network → optimistic UI with rollback; reconcile from server on reconnect.
- Notifications for due dates → scheduled jobs (BullMQ repeatable / cron) scanning `due_date` with an index.

🗣️ **Say:** "It's a multi-tenant CRUD app with real-time collaboration. Postgres holds workspaces, boards, columns, and tasks, with every query scoped by workspace membership and role. Task ordering uses fractional indexes so a drag-and-drop updates one row, and concurrent edits use a version column for optimistic locking, returning 409 on conflict. After a write, the API publishes an event through Redis, and the realtime service pushes it to everyone in that board's WebSocket room, while the React client applies optimistic updates for snappiness. Comments with mentions and due-date reminders go through a queue to a notification worker, and every change is recorded in an activity log."

---

## ⚡ System Design Quick Revision
- Framework: **requirements → estimates → API → data model → high-level → deep dive → trade-offs**. 1M/day ≈ 12 QPS.
- LB: round robin / least conn; L4 vs L7; health checks; stateless apps.
- Cache-aside + TTL + delete-on-write; LRU; stampede protection; cache read-heavy tolerant data.
- Replication = read scale + HA (lag → read-your-writes). Sharding = write/data scale (hash/range/consistent hashing; cross-shard pain; do last).
- Queues: decouple, buffer, retry, DLQ; at-least-once → idempotent consumers. Kafka (log/replay) vs SQS/RabbitMQ (jobs).
- Rate limit: token bucket; Redis counters; 429 + Retry-After. API gateway: auth, routing, limits.
- Pool DB connections; PgBouncer for many instances.
- URL shortener: base62 (7 chars ≈ 3.5T), counter ranges / random + unique, Redis cache, 301 vs 302, async analytics.
- Chat: WebSocket gateways, persist-then-ack, presence registry, pub/sub routing, per-conversation ordering, push when offline.
- Notifications: idempotency, preferences, templates, per-channel + priority queues, retries/fallback/DLQ, status tracking.
- Task app: tenant-scoped RBAC, fractional ordering, optimistic locking, WebSocket rooms via Redis, activity log.
