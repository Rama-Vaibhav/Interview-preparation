# Module 4 · REST APIs, HTTP & Networking

> Must-know: **REST constraints**, **methods + PUT vs PATCH**, **status codes**, **idempotency**, **statelessness**, **CORS + preflight**, and the **full request lifecycle** (§9.3). Then TLS, DNS, WebSockets/SSE, pagination.

---

## 9.1 What is an API? What is REST? — 🔴 P1

**API (Application Programming Interface):** a **contract** that lets one piece of software use another without knowing its internals. A restaurant menu is the API between you and the kitchen. Web APIs expose operations over HTTP: e.g. the Razorpay/Stripe payment API, the Google Maps API, your own `/api/products`.

**REST (REpresentational State Transfer):** an **architectural style** (Roy Fielding, 2000) for designing networked APIs around **resources** (nouns) identified by **URLs**, manipulated through a **uniform interface** (HTTP methods), exchanging **representations** (usually JSON).

### REST architectural constraints (know all six)

| Constraint | Meaning | Why it matters |
|---|---|---|
| **1. Client–server** | UI and data storage are separated | Frontend and backend evolve independently (React app + Node API) |
| **2. Stateless** | Each request contains **everything** needed to process it; server keeps **no client session state** between requests | Any server can handle any request → easy horizontal scaling |
| **3. Cacheable** | Responses label themselves cacheable or not (`Cache-Control`, `ETag`) | Fewer requests, lower latency (CDN, browser cache) |
| **4. Uniform interface** | Resources identified by URIs; manipulated via representations; self-descriptive messages (method, status, content-type); HATEOAS (links to related actions) | Predictable API: anyone knows `GET /orders/5` |
| **5. Layered system** | Client can't tell if it's talking to the origin or an intermediary (CDN, load balancer, gateway) | Add caches, proxies, security layers transparently |
| **6. Code on demand** *(optional)* | Server may send executable code (JS) | Rarely used in APIs |

### Good REST resource design

| ✅ Good | ❌ Avoid |
|---|---|
| `GET /products` | `GET /getAllProducts` |
| `GET /products/42` | `GET /product?id=42&action=get` |
| `POST /products` | `POST /createProduct` |
| `GET /users/7/orders` (nested relationship) | deep nesting beyond 2 levels |
| `PATCH /orders/9` `{ "status": "CANCELLED" }` or `POST /orders/9/cancel` (action as sub-resource when it's a real business operation) | `GET /orders/9/cancel` (GET must not change state!) |
| Plural nouns, lowercase, hyphens: `/order-items` | Verbs in URLs, mixed case |

🗣️ **30 sec:** "An API is a contract for how software components talk. REST is an architectural style for HTTP APIs: you model your domain as resources with URLs, like `/products/42`, and use standard HTTP methods to operate on them, exchanging JSON representations. The key constraints are client-server separation, statelessness, cacheability, a uniform interface, and a layered system."

🗣️ **60 sec:** "Statelessness is the one with the biggest practical impact: since each request carries its own auth and context, any server instance can handle it, which makes horizontal scaling and load balancing trivial. Uniform interface means consistent semantics: GET is safe and cacheable, PUT and DELETE are idempotent, status codes mean the same thing everywhere. In practice most 'REST' APIs skip HATEOAS, which is fine. And REST isn't the only option: GraphQL suits clients that need flexible queries, gRPC suits internal service-to-service calls."

| | REST | GraphQL | gRPC |
|---|---|---|---|
| Shape | Many endpoints, fixed responses | One endpoint, client specifies fields | RPC methods from `.proto` |
| Over/under-fetching | Common | Solved | N/A |
| Caching | Easy (HTTP caching) | Harder (POST, single URL) | Custom |
| Format | JSON (text) | JSON | Protobuf (binary, fast), HTTP/2 |
| Best for | Public & CRUD APIs | Complex UIs aggregating many entities (mobile) | Internal microservices |

---

## 9.2 HTTP Fundamentals: message structure — 🔴 P1

```http
POST /api/v1/orders HTTP/1.1                  ← request line: METHOD PATH VERSION
Host: api.shop.com                            ← headers
Content-Type: application/json
Authorization: Bearer eyJhbGciOi...
Cookie: refresh_token=abc...
Idempotency-Key: 6f1c2a9e-...
Accept: application/json
                                              ← blank line
{"cartId": 81, "addressId": 3}                ← body

HTTP/1.1 201 Created                          ← status line
Content-Type: application/json
Location: /api/v1/orders/1001
Cache-Control: no-store
                                              ← blank line
{"id": 1001, "status": "PENDING_PAYMENT"}     ← body
```

HTTP is a **stateless, text-based (HTTP/1.1), request-response, application-layer protocol** running on TCP (HTTP/1.1, HTTP/2) or QUIC/UDP (HTTP/3).

---

## 9.3 THE COMPLETE REQUEST LIFECYCLE — 🔴 P1 ("What happens when you type a URL / click Buy?")

### Sequence diagram

```mermaid
sequenceDiagram
    autonumber
    participant U as User / Browser
    participant DNS as DNS Resolver
    participant CDN as CDN (CloudFront)
    participant LB as Load Balancer / Nginx
    participant API as Node + Express
    participant MW as Middleware
    participant CT as Controller
    participant SV as Service
    participant DB as Database
    U->>U: click Buy, React calls fetch POST api.shop.com/orders
    U->>U: check browser DNS cache, then OS cache and hosts file
    U->>DNS: resolve api.shop.com
    DNS-->>U: IP 13.234.x.x (recursive lookup if not cached)
    U->>LB: TCP 3-way handshake SYN, SYN-ACK, ACK
    U->>LB: TLS 1.3 handshake ClientHello, ServerHello + cert, Finished
    Note over U,LB: encrypted channel ready (1 RTT for TLS 1.3)
    U->>LB: HTTP POST /api/v1/orders with headers, cookie and JSON body
    LB->>LB: terminate TLS, pick a healthy instance (round robin)
    LB->>API: forward request (X-Forwarded-For, X-Request-Id)
    API->>MW: helmet, cors, json parse, logger, rate limit
    MW->>MW: authenticate JWT, authorize, validate body
    MW->>CT: ordersController.create
    CT->>SV: orderService.placeOrder(userId, cart, idempotencyKey)
    SV->>DB: BEGIN, reserve stock, INSERT order + items, COMMIT
    DB-->>SV: order row
    SV-->>CT: order
    CT-->>LB: 201 Created + JSON
    LB-->>U: response (gzip/brotli compressed)
    U->>U: React updates state, re-renders, shows confirmation
```

### Step-by-step narration (use this as your spoken answer)

| # | Stage | What happens | Typical time |
|---|---|---|---|
| 1 | **URL parsing / action** | Browser parses URL (scheme, host, path) or JS calls `fetch` | — |
| 2 | **Cache checks** | HSTS list (force HTTPS), service worker, HTTP cache for GET | ~0 ms |
| 3 | **DNS resolution** | Browser cache → OS cache/hosts → recursive resolver (ISP/8.8.8.8) → root → `.com` TLD → authoritative NS → IP | 0–100 ms |
| 4 | **TCP handshake** | SYN → SYN-ACK → ACK: reliable connection | 1 RTT |
| 5 | **TLS handshake** | Agree cipher, verify certificate, derive session keys (TLS 1.3: 1 RTT) | 1 RTT |
| 6 | **CORS preflight** *(if cross-origin & non-simple)* | `OPTIONS` request first (§9.10) | 1 RTT |
| 7 | **HTTP request** | Method, path, headers (cookies, auth), body | — |
| 8 | **Edge** | CDN serves static assets; API requests pass to the load balancer, which terminates TLS and picks a healthy server | ms |
| 9 | **Node/Express** | Event loop receives request → middleware chain → router → controller | µs–ms |
| 10 | **Service + DB** | Business logic; parameterized queries via connection pool; maybe cache (Redis) | ms–100s ms |
| 11 | **Response** | Status + headers + JSON, compressed; connection kept alive for reuse | — |
| 12 | **Browser** | Promise resolves → React state update → re-render → commit → paint. For HTML navigations: parse HTML → DOM/CSSOM → render (see `01a`) | ms |

🗣️ **60–90 sec answer:** "When the user clicks Buy, React calls fetch. The browser first resolves the API's domain through DNS, checking its own cache, the OS cache, then a recursive resolver that walks root, TLD, and authoritative servers to get an IP. It opens a TCP connection with a three-way handshake, then a TLS handshake to verify the server's certificate and agree on encryption keys. If the request is cross-origin with JSON and credentials, the browser first sends a CORS preflight OPTIONS request. Then the actual HTTP POST goes out with the cookie and JSON body. It hits a load balancer or Nginx, which terminates TLS and forwards it to one of several stateless Node instances. In Express, it flows through middleware: security headers, CORS, body parsing, logging, authentication, validation. Then it reaches the controller, which calls the order service; the service runs a database transaction through a connection pool to reserve stock and insert the order. The response travels back with 201 Created, the fetch promise resolves, React updates state, and the confirmation renders. Connections are kept alive, so the next request skips DNS, TCP, and TLS."

↪️ **Follow-ups:** *How would you make this faster?* DNS prefetch/preconnect, HTTP/2 or HTTP/3, keep-alive, CDN close to users, avoid preflights (same origin via reverse proxy), cache GETs, DB indexes, Redis cache. *Where can it fail?* DNS failure, TLS cert expired, LB no healthy targets (502/503), timeout (504), validation (422), auth (401/403), DB down (500/503) → retries with idempotency key.

---

## 9.4 HTTP Methods: GET vs POST, PUT vs PATCH, DELETE — 🔴 P1

| Method | Purpose | Body | Safe | Idempotent | Cacheable | Typical success |
|---|---|---|---|---|---|---|
| **GET** | Read resource(s) | No | ✅ | ✅ | ✅ | 200 |
| **POST** | Create / trigger an action | Yes | ❌ | ❌ | Rarely | 201 (+ `Location`), 200, 202 |
| **PUT** | **Replace** the whole resource (or create at known URI) | Yes (full) | ❌ | ✅ | ❌ | 200, 204, 201 |
| **PATCH** | **Partially** update | Yes (changes) | ❌ | ❌ *not guaranteed* | ❌ | 200, 204 |
| **DELETE** | Remove | Usually no | ❌ | ✅ | ❌ | 204, 200 |
| **HEAD** | GET without body (check existence/size) | No | ✅ | ✅ | ✅ | 200 |
| **OPTIONS** | Which methods allowed (CORS preflight) | No | ✅ | ✅ | ❌ | 204 |

### GET vs POST

| | GET | POST |
|---|---|---|
| Data location | URL query string | Body |
| Visible in history/logs/bookmarks | ✅ (never send secrets) | ❌ |
| Size limit | URL length (~2–8 KB practical) | Large (server-configured) |
| Cached by browsers/CDNs | ✅ | ❌ by default |
| Idempotent / safe | ✅ / ✅ | ❌ / ❌ |
| Browser back/refresh | Silent re-request | "Confirm form resubmission" |
| Use | Fetch data, search | Create, login, payments, complex search bodies |

> POST is **not** "more secure" than GET over HTTP: both are plaintext without TLS. With HTTPS both are encrypted; the difference is GET URLs end up in logs, history, and `Referer` headers.

### PUT vs PATCH (very common question)

```http
# Current: { "id": 42, "name": "Shoes", "price": 2999, "stock": 10 }

PUT /products/42        { "name": "Shoes", "price": 2499, "stock": 10 }
# → replaces ENTIRE resource. Omitted fields are reset/removed. Repeating it → same result (idempotent).

PATCH /products/42      { "price": 2499 }
# → changes ONLY price.

PATCH /products/42      { "op": "increment", "path": "/stock", "value": 1 }
# → NOT idempotent: applying twice adds 2. That's why PATCH isn't guaranteed idempotent.
```

🗣️ **30 sec:** "GET reads data and must have no side effects, so it's safe, idempotent, and cacheable. POST creates resources or triggers actions and isn't idempotent: sending it twice may create two orders. PUT replaces the entire resource with what I send, so it's idempotent. PATCH sends only the changes; it can be idempotent, like setting a price, but isn't guaranteed to be, like incrementing a counter. DELETE removes the resource and is idempotent: deleting twice leaves the same state."

🗣️ **60 sec:** Add GET vs POST practical differences (URL vs body, caching, logging), why POST isn't more secure, and that the second DELETE might return 404 while still being idempotent (idempotency is about **server state**, not identical responses).

---

## 9.5 HTTP Status Codes — 🔴 P1

```mermaid
flowchart LR
    S1["1xx Informational<br/>101 Switching Protocols (WebSocket)"]
    S2["2xx Success<br/>200 · 201 · 202 · 204"]
    S3["3xx Redirection<br/>301 · 302 · 304 · 307 · 308"]
    S4["4xx CLIENT error<br/>fix the request<br/>400 · 401 · 403 · 404 · 405 · 409 · 413 · 415 · 422 · 429"]
    S5["5xx SERVER error<br/>retry may help<br/>500 · 502 · 503 · 504"]
```

| Code | Name | When to use (e-commerce example) |
|---|---|---|
| **200** | OK | Successful GET/PUT/PATCH returning data |
| **201** | Created | POST created an order; include `Location: /orders/1001` |
| 202 | Accepted | Request queued for async processing (report generation) |
| **204** | No Content | Successful DELETE / update with no body |
| **301** | Moved Permanently | Old URL → new URL forever (SEO passes ranking). Browsers cache it. May change POST→GET |
| **302** | Found (temporary) | Temporary redirect (after login → dashboard). May change POST→GET |
| 304 | Not Modified | Cached copy still valid (`If-None-Match` matched `ETag`) |
| 307 / 308 | Temporary / Permanent Redirect | Like 302/301 but **method and body preserved** |
| **400** | Bad Request | Malformed JSON, missing required syntax |
| **401** | Unauthorized (really: **unauthenticated**) | No token / expired token / bad login → "who are you?" |
| **403** | Forbidden | Authenticated but **not allowed** (customer hitting admin API) |
| **404** | Not Found | Product doesn't exist (also used to hide existence of forbidden resources) |
| 405 | Method Not Allowed | `DELETE /products` not supported |
| **409** | Conflict | Email already registered; version conflict (optimistic locking); duplicate order |
| 413 / 415 | Payload Too Large / Unsupported Media Type | Upload too big / wrong content type |
| **422** | Unprocessable Content | Well-formed JSON but **semantically invalid** (price: -5, invalid email) |
| **429** | Too Many Requests | Rate limited; include `Retry-After` |
| **500** | Internal Server Error | Unhandled bug/exception |
| **502** | Bad Gateway | Proxy/LB got an **invalid response** from upstream (Node crashed, connection refused) |
| **503** | Service Unavailable | Server overloaded or in maintenance; temporary; `Retry-After` |
| **504** | Gateway Timeout | Proxy didn't get a response **in time** from upstream (slow DB query) |

**400 vs 422:** 400 = can't parse/understand the request; 422 = parsed fine but fails validation rules. (Many APIs use 400 for both; be consistent.)
**401 vs 403:** 401 = "log in (again)"; 403 = "you're logged in, but you can't do this." Logging in again won't help a 403.
**502 vs 503 vs 504:** 502 bad answer from upstream; 503 server says "I'm unavailable"; 504 upstream didn't answer in time.

🗣️ **Say:** "2xx means success: 200 OK, 201 Created for new resources with a Location header, 204 No Content for deletes. 3xx are redirects: 301 permanent, 302 temporary, 304 not modified for caching. 4xx means the client must change something: 400 malformed, 401 not authenticated, 403 authenticated but not permitted, 404 not found, 409 conflict like a duplicate email, 422 validation failed, 429 rate limited. 5xx means the server failed: 500 a bug, 502 the proxy got a bad response from upstream, 503 temporarily unavailable, 504 upstream timeout. Clients should generally retry only 5xx and 429, with backoff."

---

## 9.6 HTTP Headers — 🟡 P2

| Header | Direction | Purpose |
|---|---|---|
| `Content-Type` | both | Body format: `application/json`, `multipart/form-data` |
| `Accept` | req | Formats the client wants |
| `Authorization` | req | `Bearer <token>` / `Basic ...` |
| `Cookie` / `Set-Cookie` | req / res | Send / set cookies (with `HttpOnly; Secure; SameSite`) |
| `Cache-Control` | both | `no-store`, `no-cache`, `max-age=3600`, `public`/`private`, `immutable` |
| `ETag` / `If-None-Match` | res / req | Conditional requests → 304 |
| `Location` | res | URL of created resource / redirect target |
| `Origin` | req | Who is calling (CORS, CSRF checks) |
| `Access-Control-Allow-*` | res | CORS permissions |
| `User-Agent`, `Referer` | req | Client info, previous page |
| `X-Forwarded-For` / `-Proto` | req (via proxy) | Original client IP / scheme |
| `X-Request-Id` | both | Correlation ID for logs/tracing |
| `Retry-After` | res | With 429/503 |
| `Strict-Transport-Security` | res | HSTS: force HTTPS |
| `Content-Security-Policy` | res | XSS mitigation: allowed script sources |
| `Content-Encoding` / `Accept-Encoding` | res / req | gzip, br compression |
| `Idempotency-Key` | req | Make POST retries safe (§9.8) |

---

## 9.7 Statelessness — 🔴 P1

```mermaid
flowchart LR
    C["Client: each request carries<br/>cookie / JWT + all params"] --> LB["Load balancer<br/>(any server works)"]
    LB --> S1["API #1 (no session in memory)"]
    LB --> S2["API #2"]
    LB --> S3["API #3"]
    S1 & S2 & S3 --> SH[("Shared state:<br/>DB / Redis sessions")]
```

**Stateless** = the server doesn't remember anything about the client **between requests in its own memory**. Every request is self-contained (who you are: token/cookie; what you want: method, URL, body).
- **Benefits:** horizontal scaling (no sticky sessions), resilience (a server dies → nothing lost), simpler caching.
- Applications still have state (carts, sessions), but it lives in **shared stores** (DB, Redis) or **in the token**, not in one server's RAM.
- HTTP itself is stateless; cookies are how state is layered on top.

🗣️ **Say:** "Stateless means each request contains all the context needed to handle it, and the server keeps no per-client memory between requests. Application state like sessions or carts still exists, but in a shared store like Redis or the database, or inside a signed token. That lets a load balancer send any request to any instance, so I can scale horizontally and replace instances freely without losing user sessions."

---

## 9.8 Idempotency & Safe Methods — 🔴 P1

- **Safe:** doesn't change server state (read-only): GET, HEAD, OPTIONS.
- **Idempotent:** making the same request **N times has the same effect on server state as making it once**: GET, HEAD, OPTIONS, PUT, DELETE. **Not:** POST, (PATCH not guaranteed).
- Every safe method is idempotent; not every idempotent method is safe (DELETE).

**Why it matters:** networks fail. If a client times out, did the server process the request? For idempotent methods, **just retry**. For POST (payment, order), a blind retry can **charge twice** → use an **Idempotency Key**.

### Idempotency key flow (how Stripe/Razorpay-style APIs prevent double charges)

```mermaid
sequenceDiagram
    participant C as Client
    participant API as API
    participant R as Idempotency store (Redis/DB, unique key)
    C->>API: POST /orders with Idempotency-Key k1
    API->>R: SET k1 = IN_PROGRESS, only if absent
    R-->>API: OK, first time
    API->>API: create order + charge
    API->>R: store k1 = response 201, order 1001
    API--xC: response lost (network timeout)
    C->>API: retry POST /orders with Idempotency-Key k1
    API->>R: lookup k1
    R-->>API: found, stored response
    API-->>C: 201, order 1001 (same order, NO second charge)
```

🗣️ **30 sec:** "A safe method doesn't change state, like GET. An idempotent method can be repeated with the same effect as doing it once: GET, PUT, and DELETE are idempotent, POST isn't. This matters for retries: if a request times out, idempotent requests can be safely retried, but retrying a POST could create a duplicate order or double-charge."

🗣️ **60 sec:** "To make POSTs safe to retry, the client generates a unique idempotency key per logical operation and sends it in a header. The server stores the key with a unique constraint and the result. If the same key comes again, it returns the stored response instead of re-executing. Payment APIs like Stripe work this way. The key should expire after some time, and the 'in progress' state handles concurrent duplicates."

---

## 9.9 Cookies vs Sessions vs JWT (overview; deep dive in `06`) — 🔴 P1

| | **Server-side session** | **JWT (stateless token)** |
|---|---|---|
| What the client holds | Random **session ID** (in cookie) | **Signed token** containing claims (`sub`, `role`, `exp`) |
| Where state lives | Server store (Redis/DB) | In the token itself |
| Each request | Look up session ID in store | Verify signature (no lookup) |
| Logout / revoke | ✅ delete session instantly | ❌ hard: valid until `exp` (needs short expiry + refresh tokens / denylist) |
| Scaling | Needs shared session store | Any server can verify with the key |
| Size | Small cookie | Larger (every request) |
| Good for | Classic web apps, instant revocation, admin panels | APIs, mobile, microservices, SSO across services |

**Cookie** = a transport/storage mechanism (browser auto-sends it). **Session** = server-side state. **JWT** = token format. You can put either a session ID or a JWT *inside* a cookie. Cookies ≠ sessions.

**Access vs refresh tokens:** short-lived **access token** (5–15 min) sent with API calls; long-lived **refresh token** (days), stored in an `HttpOnly; Secure; SameSite` cookie, used only at `/auth/refresh` to get a new access token, **rotated** on each use, revocable in the DB. Details + diagrams in `06`.

---

## 9.10 CORS & Preflight Requests — 🔴 P1

### Visual

```mermaid
sequenceDiagram
    participant B as Browser (app.shop.com)
    participant A as API (api.shop.com)
    Note over B: JS calls fetch to api.shop.com/orders with PUT, JSON and credentials
    B->>A: PREFLIGHT: OPTIONS /orders, Origin app.shop.com, Access-Control-Request-Method PUT, Access-Control-Request-Headers content-type
    A-->>B: 204 with Allow-Origin app.shop.com, Allow-Methods GET POST PUT, Allow-Headers Content-Type, Allow-Credentials true, Max-Age 600
    Note over B: browser checks the headers, preflight OK and cached for 600s
    B->>A: actual PUT /orders with Origin and Cookie
    A-->>B: 200 with Access-Control-Allow-Origin app.shop.com and Allow-Credentials true
    Note over B: browser lets JS read the response
```

### Concept
- **Same-Origin Policy (SOP):** browsers block JS on one **origin** (scheme + host + port) from **reading** responses from another origin. `https://app.shop.com` ≠ `https://api.shop.com` ≠ `http://app.shop.com` ≠ `https://app.shop.com:8080`.
- **CORS (Cross-Origin Resource Sharing):** a mechanism where the **server** uses response headers to tell the **browser** which other origins may read its responses.
- **CORS is enforced by the browser**, not the server. curl/Postman/server-to-server calls ignore it. **CORS is not a security mechanism for your API**. It protects *users* from malicious sites reading their data with their cookies; you still need auth.

**Simple requests** (no preflight): method GET/HEAD/POST **and** only "safe" headers **and** `Content-Type` one of `text/plain`, `multipart/form-data`, `application/x-www-form-urlencoded`.
**Preflighted:** anything else, e.g. `PUT/PATCH/DELETE`, `Content-Type: application/json`, `Authorization` header, custom headers. The browser first sends **OPTIONS** to ask permission.

| Response header | Meaning |
|---|---|
| `Access-Control-Allow-Origin` | Allowed origin (exact, or `*` for public, but **`*` not allowed with credentials**) |
| `Access-Control-Allow-Methods` | Allowed methods (preflight) |
| `Access-Control-Allow-Headers` | Allowed request headers (preflight) |
| `Access-Control-Allow-Credentials: true` | Allow cookies/auth; client must use `credentials: 'include'` |
| `Access-Control-Max-Age` | Cache the preflight result (seconds) |
| `Access-Control-Expose-Headers` | Response headers JS may read (e.g. `X-Total-Count`) |

```js
import cors from 'cors';
const allowed = new Set(['https://shop.com', 'https://admin.shop.com']);
app.use(cors({
  origin: (origin, cb) => cb(null, !origin || allowed.has(origin)), // whitelist; !origin = curl/server
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
  maxAge: 600,
}));
```

**Common error:** *"No 'Access-Control-Allow-Origin' header is present"*. Fix on the **server** (or avoid cross-origin entirely by serving API and app on the same origin via a reverse proxy: `shop.com/api → Node`, or the Vite dev proxy in development).

### ⚠️ Mistakes
- `origin: '*'` with `credentials: true` → browser rejects.
- Reflecting any `Origin` back with credentials → any website can read your users' data.
- Thinking CORS stops attackers from calling your API with curl. It doesn't.
- Forgetting the server must answer `OPTIONS` (auth middleware rejecting preflight with 401).

### 🗣️ What to say
**30 sec:** "Browsers enforce the same-origin policy: a page can't read responses from a different origin, meaning scheme, host, and port. CORS is how a server opts in, using headers like `Access-Control-Allow-Origin`. For non-simple requests, like JSON bodies, PUT or DELETE, or an Authorization header, the browser first sends an OPTIONS preflight to check the allowed methods and headers, and only sends the real request if the server approves."

**60 sec:** "Important points: CORS is enforced by the browser, so it doesn't protect the API from curl or other servers; authentication does that. It protects users from malicious sites reading data using their cookies. With cookies I need `credentials: include` on the client and `Allow-Credentials: true` with an explicit origin, never a wildcard. I whitelist origins, cache preflights with `Max-Age`, and in many setups I avoid CORS entirely by serving the API under the same domain through a reverse proxy."

---

## 9.11 HTTPS & TLS Handshake — 🟡 P2

### Visual: TLS 1.3 handshake (1-RTT)

```mermaid
sequenceDiagram
    participant C as Browser
    participant S as Server (shop.com)
    C->>S: ClientHello with supported ciphers, random, key share (ECDHE public key)
    S->>C: ServerHello with chosen cipher and key share
    S->>C: Certificate (shop.com public key, signed by a CA), CertificateVerify, Finished
    Note over C: verify cert chain up to a trusted root CA, check hostname and expiry
    Note over C,S: both derive the same session keys from the ECDHE key shares
    C->>S: Finished
    C->>S: encrypted HTTP request (AES-GCM / ChaCha20)
```

**HTTPS = HTTP over TLS.** TLS provides:
1. **Confidentiality:** encryption (eavesdroppers on café Wi-Fi see gibberish).
2. **Integrity:** tampering is detected (MAC/AEAD).
3. **Authentication:** the **certificate** proves the server owns the domain (signed by a trusted Certificate Authority, e.g. Let's Encrypt, ACM).

**How it combines crypto:** **asymmetric** crypto (ECDHE key exchange + certificate signatures) establishes trust and a shared secret; then fast **symmetric** encryption (AES-GCM) for the data. ECDHE gives **forward secrecy**: stealing the server's private key later can't decrypt past sessions.

TLS 1.3 vs 1.2: 1-RTT handshake (vs 2), removed weak ciphers, 0-RTT resumption option (replay risk → only for idempotent requests).

**In production:** TLS usually terminates at the load balancer/CDN (AWS ALB + ACM certificate, CloudFront, Nginx with Let's Encrypt). Add **HSTS** so browsers always use HTTPS. Set `Secure` on cookies.

🗣️ **Say:** "HTTPS is HTTP over TLS, which gives confidentiality, integrity, and server authentication. In the TLS 1.3 handshake, client and server exchange ephemeral Diffie-Hellman key shares, the server proves its identity with a certificate signed by a trusted CA, and both sides derive symmetric session keys, all in one round trip. Asymmetric crypto is used only to authenticate and agree on keys; the actual data uses fast symmetric encryption like AES-GCM. Ephemeral keys give forward secrecy."

---

## 9.12 DNS Resolution — 🟡 P2

```mermaid
flowchart LR
    B["Browser cache"] -->|miss| OS["OS cache / hosts file"]
    OS -->|miss| R["Recursive resolver<br/>(ISP / 8.8.8.8 / 1.1.1.1)"]
    R -->|"1. where is .com?"| ROOT["Root servers"]
    R -->|"2. where is shop.com?"| TLD[".com TLD servers"]
    R -->|"3. IP of api.shop.com?"| AUTH["Authoritative NS<br/>(Route 53)"]
    AUTH -->|"A record 13.234.x.x, TTL 300"| R
    R -->|"cached for TTL"| B
```

Record types: **A** (IPv4), **AAAA** (IPv6), **CNAME** (alias to another name: `www → shop.com`), **MX** (mail), **TXT** (verification, SPF), **NS** (name servers). **TTL** controls caching: low TTL before migrations.

🗣️ **Say:** "DNS translates a domain into an IP. The browser checks its cache, then the OS, then asks a recursive resolver, which, if it doesn't have it cached, queries a root server for the TLD servers, the TLD server for the domain's authoritative name servers, and the authoritative server for the record. Results are cached according to TTL at every level. DNS is also used for routing tricks like geo-routing and failover in Route 53."

---

## 9.13 TCP vs UDP — 🟡 P2

| | **TCP** | **UDP** |
|---|---|---|
| Connection | Connection-oriented (3-way handshake) | Connectionless |
| Reliability | Guaranteed delivery, retransmission, **ordering** | Best effort: packets may be lost/reordered |
| Flow/congestion control | ✅ | ❌ |
| Overhead / latency | Higher | Lower |
| Head-of-line blocking | Yes (a lost packet stalls later ones) | No |
| Used by | HTTP/1.1, HTTP/2, databases, email, SSH | DNS, video calls, gaming, live streaming, **QUIC → HTTP/3** |

🗣️ **Say:** "TCP is connection-oriented and reliable: it guarantees ordered delivery with retransmissions and congestion control, which is why HTTP and databases use it. UDP just sends datagrams with no guarantees, so it's lower latency, and is ideal where speed matters more than perfect delivery, like video calls, gaming, and DNS. HTTP/3 runs on QUIC over UDP, which re-implements reliability per stream to avoid TCP's head-of-line blocking and makes handshakes faster."

| HTTP version | Key change |
|---|---|
| HTTP/1.1 | Text, keep-alive, one request at a time per connection (browsers open ~6 connections) |
| HTTP/2 | Binary framing, **multiplexing** many streams on one TCP connection, header compression (HPACK) |
| HTTP/3 | Over **QUIC (UDP)**: no TCP head-of-line blocking, 0/1-RTT setup with built-in TLS 1.3, connection migration (Wi-Fi → 4G) |

---

## 9.14 Real-time: WebSockets vs Long Polling vs SSE — 🟡 P2

```mermaid
sequenceDiagram
    participant C as Client
    participant S as Server
    Note over C,S: SHORT POLLING (wasteful)
    C->>S: any updates?
    S-->>C: no
    C->>S: any updates? (every 5s)
    S-->>C: no
    Note over C,S: LONG POLLING
    C->>S: any updates? (server holds the request open)
    S-->>C: responds only when data arrives or timeout
    C->>S: immediately re-requests
    Note over C,S: SSE (server to client stream over HTTP)
    C->>S: GET /events (Accept text/event-stream)
    S-->>C: data order 1 shipped
    S-->>C: data order 1 out for delivery
    Note over C,S: WEBSOCKET (full duplex)
    C->>S: HTTP Upgrade websocket
    S-->>C: 101 Switching Protocols
    C->>S: message
    S->>C: message (either side, anytime)
```

| | Short polling | Long polling | **SSE** | **WebSocket** |
|---|---|---|---|---|
| Direction | Client pulls | Client pulls (server delays) | **Server → client** | **Bidirectional** |
| Protocol | HTTP | HTTP | HTTP (`text/event-stream`) | `ws://`/`wss://` after HTTP Upgrade |
| Latency | Poll interval | Low | Low | Lowest |
| Auto-reconnect | n/a | Manual | ✅ built into `EventSource` | Manual (libraries like Socket.IO) |
| Binary data | — | — | ❌ text only | ✅ |
| Proxies/firewalls | ✅ | ✅ | ✅ (plain HTTP) | Usually OK; needs LB support |
| Use case | Simple, infrequent | Legacy fallback | Notifications, live order tracking, stock tickers, **LLM token streaming** | **Chat**, multiplayer games, collaborative editing, live bidding |

```js
// SSE in Express
app.get('/api/orders/:id/events', (req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
  const send = (status) => res.write(`data: ${JSON.stringify({ status })}\n\n`);
  const unsubscribe = orderEvents.subscribe(req.params.id, send);
  req.on('close', unsubscribe);                    // client disconnected → cleanup
});
// Browser: const es = new EventSource('/api/orders/1001/events'); es.onmessage = e => ...
```

🗣️ **Say:** "HTTP is request-response, so for real-time updates there are options. Long polling holds a request open until data arrives, then the client re-requests. It works everywhere but is heavy. Server-Sent Events keep one HTTP response open and stream events from server to client, with automatic reconnection; great for notifications, order tracking, or streaming AI responses. WebSockets upgrade the connection to a persistent full-duplex channel for low-latency two-way messaging like chat or games. Scaling WebSockets needs sticky connections or a pub/sub layer like Redis so messages reach users connected to other servers."

---

## 9.15 API Versioning — 🟡 P2

| Strategy | Example | Pros / cons |
|---|---|---|
| **URI path** | `/api/v1/products` | ✅ explicit, easy routing, cache-friendly (most common) / URLs change |
| Query param | `/products?version=1` | Easy / messy, caching issues |
| Header | `Accept: application/vnd.shop.v2+json` or `Api-Version: 2` | Clean URLs / less visible, harder to test in browser |

Rules: only bump the major version for **breaking** changes (removing/renaming fields, changing types/semantics). **Additive** changes (new optional fields, new endpoints) don't need a new version. Deprecate with `Deprecation`/`Sunset` headers and timelines.

🗣️ **Say:** "I version in the URL path, like `/api/v1`, because it's explicit and easy to route and cache. I avoid breaking changes by evolving additively: new optional fields and endpoints don't require a version bump. When I must break the contract, I release v2 alongside v1, announce a deprecation timeline, and monitor v1 usage before removing it, since mobile apps can't all update immediately."

---

## 9.16 Pagination, Filtering & Sorting — 🟡 P2

### Offset vs cursor pagination

```mermaid
flowchart TB
    subgraph Offset["OFFSET: ?page=500&limit=20"]
        O1["SELECT ... ORDER BY created_at DESC LIMIT 20 OFFSET 9980"]
        O2["DB must scan and DISCARD 9,980 rows → slow on deep pages"]
        O3["New rows inserted → items shift → duplicates/skips"]
    end
    subgraph Cursor["CURSOR / KEYSET: ?cursor=eyJjcmVhdGVkX2F0Ijo...&limit=20"]
        C1["SELECT ... WHERE (created_at, id) < ($last_ts, $last_id)<br/>ORDER BY created_at DESC, id DESC LIMIT 20"]
        C2["Uses index → same speed on page 1 and page 10,000"]
        C3["Stable under inserts; no 'jump to page 37'"]
    end
```

| | Offset (`page`, `limit`) | Cursor (keyset) |
|---|---|---|
| Jump to page N | ✅ | ❌ (next/prev only) |
| Deep page performance | ❌ O(offset) | ✅ O(limit) with index |
| Consistency with inserts | ❌ shifts | ✅ stable |
| Total count | Easy (but `COUNT(*)` is expensive at scale) | Usually omitted |
| Use for | Admin tables, small datasets, numbered pages | **Infinite scroll feeds** (Instagram, Twitter), large tables, APIs |

```http
GET /api/v1/products?category=shoes&minPrice=1000&maxPrice=5000&sort=-price&page=2&limit=20
GET /api/v1/feed?limit=20&cursor=eyJpZCI6MTAwMjN9        → { data: [...], nextCursor: "eyJpZCI6MTAwMDN9" }
```

**Filtering/sorting rules:** whitelist filterable/sortable fields (prevent SQL injection + unindexed scans), cap `limit` (e.g. 100), always add a **unique tiebreaker** to `ORDER BY` (`, id`) for deterministic pages, and index the filter/sort columns (composite indexes; see `05a`).

🗣️ **Say:** "Offset pagination is simple and supports page numbers, but deep pages get slow because the database still scans the skipped rows, and inserts shift results between pages. Cursor or keyset pagination uses the last seen sort key in a WHERE clause, so it stays fast with an index and is stable under inserts. That's why feeds and infinite scroll use it. For filters and sorting, I whitelist allowed fields, cap the page size, include a unique tiebreaker in the sort, and back common filter-sort combinations with composite indexes."

---

## 9.17 API Documentation: Swagger / OpenAPI — 🟡 P2

**OpenAPI** is a standard, machine-readable spec (YAML/JSON) describing endpoints, parameters, request/response schemas, auth, and errors. **Swagger** is the tooling around it (Swagger UI for interactive docs, Codegen).

```yaml
openapi: 3.1.0
info: { title: Shop API, version: 1.0.0 }
paths:
  /products/{id}:
    get:
      summary: Get a product
      parameters:
        - { name: id, in: path, required: true, schema: { type: integer } }
      responses:
        '200': { description: OK, content: { application/json: { schema: { $ref: '#/components/schemas/Product' } } } }
        '404': { description: Not found }
components:
  schemas:
    Product:
      type: object
      required: [id, name, price]
      properties: { id: { type: integer }, name: { type: string }, price: { type: number } }
  securitySchemes:
    cookieAuth: { type: apiKey, in: cookie, name: access_token }
```

Benefits: single source of truth, interactive docs (`/docs`), **generated client SDKs/types** for the React app, contract testing, mock servers. Approaches: **design-first** (write spec → generate code/stubs) or **code-first** (generate spec from Zod schemas/decorators, e.g. `zod-to-openapi`, NestJS Swagger).

🗣️ **Say:** "I document APIs with OpenAPI, a machine-readable spec of endpoints, schemas, auth, and error responses, served through Swagger UI. I prefer generating it from the same Zod schemas used for validation so docs never drift from the code, and generating TypeScript types for the frontend from the spec, so a backend contract change surfaces as a compile error in React."

---

## ⚡ HTTP/REST Quick Revision
- REST: resources + URLs + methods + representations. Constraints: client-server, **stateless**, cacheable, uniform interface, layered, (code on demand).
- Lifecycle: **DNS → TCP → TLS → (preflight) → HTTP → LB → middleware → controller → service → DB → response → React re-render**.
- GET safe+idempotent+cacheable; POST neither; PUT replace (idempotent); PATCH partial (not guaranteed); DELETE idempotent.
- 200/201/204 · 301/302/304 · 400/401/403/404/409/422/429 · 500/502/503/504. 401 = who are you, 403 = not allowed.
- Idempotency keys make POST retries safe.
- Stateless server → any instance handles any request → horizontal scaling.
- CORS = browser-enforced opt-in via response headers; preflight OPTIONS for non-simple requests; no `*` with credentials.
- TLS: cert authenticates, ECDHE agrees keys, AES encrypts; TLS 1.3 = 1 RTT.
- DNS: browser → OS → resolver → root → TLD → authoritative; TTL caching.
- TCP reliable/ordered; UDP fast/lossy; HTTP/3 = QUIC over UDP.
- SSE = server→client stream; WebSocket = full duplex; long polling = fallback.
- Version in URL; additive changes. Cursor pagination for large/feeds; whitelist sort/filter; cap limit.
- OpenAPI = machine-readable contract → docs, SDKs, types.
