# Module 7 · Full Stack Application Architecture: an Amazon-style E-commerce App

> This module ties everything together. If asked "design/explain a full stack app" or "walk me through what happens when a user places an order", this is your answer. Must-know: §13.1 overall architecture, §13.9 checkout lifecycle, §13.10 failure handling.

**Features:** registration/login · product listing · search · product details · cart · checkout · order management · admin dashboard.
**Stack:** React (Vite) + React Router + TanStack Query · Node.js + Express · PostgreSQL · Redis · S3 + CloudFront · payment gateway (Razorpay/Stripe-style) · BullMQ workers · Docker on AWS.

---

## 13.1 Overall Architecture — 🔴 P1

```mermaid
flowchart TB
    subgraph Clients
        WEB["React SPA<br/>(browser)"]
        ADM["Admin dashboard<br/>(React, lazy-loaded routes)"]
    end
    subgraph Edge["Edge / AWS"]
        DNS["Route 53 DNS"]
        CDN["CloudFront CDN<br/>static JS/CSS/images"]
        S3W[("S3: React build<br/>+ product images")]
        ALB["Application Load Balancer<br/>TLS (ACM cert), health checks"]
    end
    subgraph App["Application tier (stateless, autoscaled)"]
        API1["Node/Express API #1"]
        API2["Node/Express API #2"]
        API3["Node/Express API #N"]
        WK["BullMQ workers<br/>emails, invoices, stock release"]
    end
    subgraph DataTier["Data tier"]
        PG[("PostgreSQL primary<br/>users, products, orders, payments")]
        PGR[("Read replica<br/>listing / reports")]
        RD[("Redis<br/>cache, rate limits, queues")]
        SR[("Search index<br/>OpenSearch (optional)")]
    end
    PAY["Payment gateway<br/>(Razorpay / Stripe)"]
    MAIL["Email / SMS provider"]

    WEB & ADM --> DNS --> CDN
    CDN --> S3W
    CDN -->|"/api/*"| ALB
    ALB --> API1 & API2 & API3
    API1 & API2 & API3 --> PG
    API1 & API2 & API3 --> PGR
    API1 & API2 & API3 --> RD
    API1 & API2 & API3 --> SR
    API1 -->|"create payment order"| PAY
    PAY -->|"webhook: payment.captured"| ALB
    RD --> WK
    WK --> MAIL
    WK --> PG
    PG -.->|"WAL replication"| PGR
```

**Responsibilities in one breath:** CloudFront serves the React bundle and images from S3 close to users; `/api/*` goes to an ALB that terminates TLS and spreads traffic across stateless Express instances; PostgreSQL is the source of truth for transactional data, with a read replica for heavy reads; Redis caches hot reads, stores rate-limit counters and job queues; workers do slow work asynchronously; the payment gateway confirms payments via signed webhooks.

---

## 13.2 Frontend Component Structure — 🔴 P1

```mermaid
flowchart TB
    App["App<br/>QueryClientProvider · AuthProvider · RouterProvider"] --> RL["RootLayout"]
    RL --> NB["Navbar: Logo · SearchBar · CartIcon(badge) · UserMenu"]
    RL --> OUT["Outlet (route content)"]
    RL --> FT["Footer"]
    OUT --> HP["HomePage: Banners · Deals · CategoryGrid"]
    OUT --> PLP["ProductListPage<br/>FilterSidebar · SortDropdown · ProductGrid → ProductCard · Pagination"]
    OUT --> PDP["ProductDetailPage<br/>ImageGallery · PriceBox · VariantPicker · AddToCartButton · Reviews (lazy)"]
    OUT --> CART["CartPage: CartItem(QtyStepper, Remove) · CartSummary"]
    OUT --> RA["RequireAuth"]
    RA --> CO["CheckoutPage: AddressStep · PaymentStep · ReviewStep"]
    RA --> OH["OrdersPage → OrderDetail (status timeline)"]
    OUT --> RR["RequireRole admin"]
    RR --> AD["AdminLayout (lazy chunk)<br/>Dashboard · ProductsTable · ProductForm · OrdersTable"]
```

### Frontend folder structure (feature-based)
```
web/src/
├── app/               # App.jsx, router.jsx, providers (QueryClient, Auth)
├── api/               # client.js (fetch wrapper + refresh), endpoints per resource
├── features/
│   ├── auth/          # LoginPage, RegisterPage, AuthProvider, useAuth, RequireAuth
│   ├── catalog/       # ProductListPage, ProductDetailPage, ProductCard, useProducts, useProduct
│   ├── search/        # SearchBar (debounced), useSuggestions
│   ├── cart/          # CartPage, CartIcon, useCart (query + mutations), optimistic updates
│   ├── checkout/      # CheckoutPage, steps, usePlaceOrder, payment SDK wrapper
│   ├── orders/        # OrdersPage, OrderDetail
│   └── admin/         # lazy-loaded: dashboard, product CRUD, order management
├── components/        # shared UI: Button, Modal, Spinner, ErrorBoundary, Skeleton
├── hooks/             # useDebounce, useLocalStorage
└── utils/             # formatPrice, validators (shared Zod schemas)
```

---

## 13.3 React State Management Plan — 🔴 P1

| State | Example | Tool |
|---|---|---|
| Server state | Products, product detail, cart, orders, admin tables | **TanStack Query** (cache, refetch, invalidation, optimistic updates) |
| Auth (global, low frequency) | Current user, role | `AuthContext` (restored via `GET /auth/me`) |
| URL state | Search query, filters, sort, page | `useSearchParams` → shareable links, back button |
| Local UI | Modal open, selected image, qty stepper input | `useState` |
| Form state | Checkout address, admin product form | React Hook Form + Zod (shared schema with backend) |
| Guest cart | Cart before login | localStorage → merged into server cart on login |

```jsx
// Cart: server state with OPTIMISTIC update (badge updates instantly; rolls back on error)
export function useAddToCart() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ productId, qty }) => api('/cart/items', { method: 'POST', body: { productId, qty } }),
    onMutate: async ({ productId, qty }) => {
      await qc.cancelQueries({ queryKey: ['cart'] });
      const previous = qc.getQueryData(['cart']);
      qc.setQueryData(['cart'], (old) => addItemLocally(old, productId, qty));  // optimistic
      return { previous };
    },
    onError: (_err, _vars, ctx) => qc.setQueryData(['cart'], ctx.previous),     // rollback
    onSettled: () => qc.invalidateQueries({ queryKey: ['cart'] }),              // re-sync with server truth
  });
}
```

🗣️ **Say:** "I separate state by type. Server data like products, cart, and orders lives in TanStack Query, which gives caching, deduplication, and invalidation, so after adding to cart I invalidate the cart query, or update it optimistically so the badge feels instant and roll back on error. Auth is in a small context. Filters and pagination live in the URL. Everything else is local state. That way there's no giant global store to keep in sync with the server."

---

## 13.4 API Communication + Endpoint Design — 🔴 P1

```js
// api/client.js essentials (full version in 02b §6.16 and 06 §12.14)
// - base URL /api/v1, credentials: 'include' (HttpOnly cookies)
// - JSON encode/decode, non-2xx → ApiError(status, message, details)
// - 401 → single shared refresh → retry once → else logout event
// - AbortController signals passed through (TanStack Query provides them)
// - Idempotency-Key header for POST /orders
```

| Resource | Endpoints |
|---|---|
| Auth | `POST /auth/register` · `POST /auth/login` · `POST /auth/refresh` · `POST /auth/logout` · `GET /auth/me` |
| Products | `GET /products?q=&category=&minPrice=&maxPrice=&sort=&cursor=` · `GET /products/:slug` · `GET /products/:id/reviews` |
| Search | `GET /search/suggest?q=` (debounced, cached) |
| Cart | `GET /cart` · `POST /cart/items` `{productId, qty}` · `PATCH /cart/items/:productId` `{qty}` · `DELETE /cart/items/:productId` |
| Checkout/Orders | `POST /orders` (Idempotency-Key) → `{orderId, paymentOrder}` · `GET /orders` · `GET /orders/:id` · `POST /orders/:id/cancel` |
| Payments | `POST /payments/webhook` (raw body, signature verified, no auth cookie) |
| Admin | `POST/PATCH/DELETE /admin/products/:id` · `GET /admin/orders?status=` · `PATCH /admin/orders/:id/status` · `GET /admin/stats` |

---

## 13.5 Backend Architecture: Routing, Middleware, Controllers, Services — 🔴 P1

```mermaid
flowchart TB
    IN["Request from ALB"] --> G["Global middleware<br/>helmet · cors · json(100kb) · cookieParser · pino-http(reqId) · rate limit"]
    G --> RT{"Router /api/v1"}
    RT --> AR["/auth → authRouter<br/>(loginLimiter, validate)"]
    RT --> PR["/products → productsRouter<br/>(public, cache-aside Redis)"]
    RT --> CR["/cart → cartRouter<br/>(authenticate)"]
    RT --> OR["/orders → ordersRouter<br/>(authenticate, idempotency)"]
    RT --> WH["/payments/webhook<br/>(express.raw, verify signature)"]
    RT --> ADR["/admin → adminRouter<br/>(authenticate, requireRole admin)"]
    AR & PR & CR & OR & WH & ADR --> CT["Controllers (HTTP only)"]
    CT --> SV["Services: AuthService · CatalogService · CartService ·<br/>CheckoutService · PaymentService · OrderService"]
    SV --> RP["Repositories (SQL)"]
    SV --> EXT["Redis cache · BullMQ · Payment gateway SDK · S3"]
    RP --> DB[("PostgreSQL")]
    CT -.->|"throw AppError / rejections"| EH["notFound → errorHandler<br/>(consistent JSON, reqId, no stack in prod)"]
```

### Monorepo code structure
```
shop/
├── apps/
│   ├── web/                    # React app (structure in §13.2)
│   └── api/
│       └── src/
│           ├── server.js  app.js  config/env.js
│           ├── db/ (pool.js, migrations/, seed.js)
│           ├── middlewares/ (authenticate, requireRole, validate, idempotency, errorHandler, notFound)
│           ├── modules/                       # feature modules: routes + controller + service + repo
│           │   ├── auth/      (auth.routes.js, auth.controller.js, auth.service.js, user.repository.js)
│           │   ├── catalog/   (product.routes.js, ..., product.repository.js, product.cache.js)
│           │   ├── cart/
│           │   ├── checkout/  (checkout.service.js: reservation + order + payment order)
│           │   ├── payments/  (webhook.controller.js, payment.service.js, gateway.client.js)
│           │   ├── orders/
│           │   └── admin/
│           ├── jobs/          (queues.js, workers/email.worker.js, workers/releaseExpiredReservations.js)
│           └── utils/         (AppError.js, logger.js)
├── packages/
│   └── shared/                # Zod schemas + types shared by web and api
├── docker-compose.yml         # api, web, postgres, redis for local dev
└── .github/workflows/ci.yml
```

---

## 13.6 Database Schema (ER Diagram) — 🔴 P1

```mermaid
erDiagram
    USERS ||--o{ ADDRESSES : has
    USERS ||--|| CARTS : owns
    CARTS ||--o{ CART_ITEMS : contains
    PRODUCTS ||--o{ CART_ITEMS : "added as"
    CATEGORIES ||--o{ PRODUCTS : groups
    USERS ||--o{ ORDERS : places
    ORDERS ||--|{ ORDER_ITEMS : contains
    PRODUCTS ||--o{ ORDER_ITEMS : "sold as"
    ORDERS ||--o{ PAYMENTS : "paid by"
    USERS ||--o{ REVIEWS : writes
    PRODUCTS ||--o{ REVIEWS : receives
    USERS ||--o{ REFRESH_TOKENS : has

    USERS {
        bigint id PK
        varchar email UK
        text password_hash
        varchar role
        timestamptz created_at
    }
    ADDRESSES {
        bigint id PK
        bigint user_id FK
        varchar line1
        varchar city
        varchar pincode
        boolean is_default
    }
    CATEGORIES {
        int id PK
        varchar name UK
        int parent_id FK
    }
    PRODUCTS {
        bigint id PK
        varchar slug UK
        varchar name
        numeric price
        int stock "CHECK stock >= 0"
        int category_id FK
        jsonb attributes
        numeric rating_avg
        int rating_count
        int version "optimistic lock"
    }
    CARTS {
        bigint id PK
        bigint user_id FK,UK
        timestamptz updated_at
    }
    CART_ITEMS {
        bigint cart_id PK,FK
        bigint product_id PK,FK
        int qty "CHECK qty > 0"
    }
    ORDERS {
        bigint id PK
        bigint user_id FK
        varchar status
        numeric total
        jsonb shipping_address "snapshot"
        uuid idempotency_key UK
        timestamptz reserved_until
        timestamptz created_at
    }
    ORDER_ITEMS {
        bigint order_id PK,FK
        bigint product_id PK,FK
        varchar product_name "snapshot"
        numeric unit_price "snapshot"
        int qty
    }
    PAYMENTS {
        bigint id PK
        bigint order_id FK
        varchar provider_payment_id UK
        varchar status
        numeric amount
        jsonb raw_event
    }
    REVIEWS {
        bigint id PK
        bigint product_id FK
        bigint user_id FK
        int rating
        text body
    }
    REFRESH_TOKENS {
        bigint id PK
        bigint user_id FK
        char token_hash UK
        uuid family_id
    }
```

**Design notes to say out loud:**
- `order_items.unit_price` and `product_name` are **snapshots**: an order shows what the customer paid even if prices change.
- `orders.idempotency_key UNIQUE` → duplicate submits can't create duplicate orders.
- `products.stock CHECK (stock >= 0)` → DB-level guarantee against overselling.
- `cart_items` PK `(cart_id, product_id)` → upsert with `ON CONFLICT` for concurrent adds.
- `payments.provider_payment_id UNIQUE` → webhook processed once even if delivered twice.
- `attributes JSONB` for category-specific attributes (size, RAM, colour) with a GIN index if filtered.
- Indexes: `orders(user_id, created_at DESC)`, `products(category_id, price)`, `order_items(product_id)`, FKs.

### Order status state machine

```mermaid
stateDiagram-v2
    [*] --> PENDING_PAYMENT: POST /orders (stock reserved, 15 min)
    PENDING_PAYMENT --> PAID: webhook payment.captured
    PENDING_PAYMENT --> CANCELLED: payment failed or reservation expired (stock released)
    PAID --> SHIPPED: admin / warehouse
    SHIPPED --> DELIVERED: courier update
    PAID --> REFUNDED: cancelled after payment
    DELIVERED --> RETURNED: return accepted
    DELIVERED --> [*]
    CANCELLED --> [*]
```

---

## 13.7 Login sequence — 🔴 P1

```mermaid
sequenceDiagram
    autonumber
    participant U as User
    participant R as React (LoginPage + AuthProvider)
    participant A as API /auth/login
    participant RL as Redis rate limiter
    participant DB as PostgreSQL
    U->>R: enter email and password, submit
    R->>R: client-side Zod validation (UX)
    R->>A: POST /api/v1/auth/login (HTTPS, credentials include)
    A->>RL: INCR attempts for ip and email
    A->>DB: SELECT user by LOWER(email)
    A->>A: bcrypt.compare (dummy hash if no user)
    A->>DB: INSERT refresh token hash, family
    A-->>R: 200 user + Set-Cookie access (15 min) + refresh (7 d)
    R->>R: setUser(user), merge guest cart (POST /cart/merge)
    R->>U: navigate to the page they came from
```

## 13.8 Add-to-cart sequence — 🔴 P1

```mermaid
sequenceDiagram
    autonumber
    participant U as User
    participant R as React (AddToCartButton)
    participant Q as TanStack Query cache
    participant A as API /cart/items
    participant DB as PostgreSQL
    U->>R: click Add to cart
    R->>Q: optimistic update, badge +1 instantly
    R->>A: POST /api/v1/cart/items with productId 7 and qty 1
    A->>A: authenticate, validate (qty 1 to 10)
    A->>DB: SELECT stock, price FROM products WHERE id = 7
    alt out of stock
        A-->>R: 409 Out of stock
        R->>Q: rollback optimistic update, show toast
    else in stock
        A->>DB: INSERT INTO cart_items ... ON CONFLICT (cart_id, product_id) DO UPDATE SET qty = LEAST(cart_items.qty + 1, 10)
        A-->>R: 200 updated cart
        R->>Q: invalidate cart, refetch server truth
    end
```

```sql
-- Atomic upsert: two concurrent "add" clicks can't create duplicate rows or lose an increment
INSERT INTO cart_items (cart_id, product_id, qty)
VALUES ($1, $2, $3)
ON CONFLICT (cart_id, product_id)
DO UPDATE SET qty = LEAST(cart_items.qty + EXCLUDED.qty, 10);   -- cap per-item quantity
```

> Stock is checked at add-to-cart only as a **hint**; the authoritative check is at checkout (stock can change in between).

---

## 13.9 Checkout: from clicking "Place order" to confirmation — 🔴 P1

### Checkout sequence

```mermaid
sequenceDiagram
    autonumber
    participant U as User
    participant R as React CheckoutPage
    participant A as API (CheckoutService)
    participant DB as PostgreSQL
    participant PG as Payment Gateway
    participant W as Webhook handler
    participant Q as Queue + Worker
    U->>R: click Place order
    R->>R: disable button, idempotencyKey = crypto.randomUUID() (kept for retries)
    R->>A: POST /api/v1/orders with Idempotency-Key, addressId
    A->>DB: BEGIN
    A->>DB: INSERT order (PENDING_PAYMENT, idempotency_key UNIQUE)
    A->>DB: for each cart item, sorted by product_id: UPDATE products SET stock = stock - qty WHERE id = ? AND stock >= qty
    alt any item has 0 rows updated
        A->>DB: ROLLBACK
        A-->>R: 409 item X out of stock
    else all reserved
        A->>DB: INSERT order_items (price snapshot), clear cart, COMMIT
        A->>PG: create payment order (amount, orderId, idempotency key)
        PG-->>A: providerOrderId
        A-->>R: 201 orderId, providerOrderId, amount
    end
    R->>PG: open payment SDK (card / UPI / netbanking)
    U->>PG: pays, 3-D Secure / UPI PIN
    PG-->>R: client callback success (NOT trusted alone)
    R->>R: navigate to /orders/1001 and poll status
    PG->>W: POST /payments/webhook payment.captured (signed)
    W->>W: verify HMAC signature, check amount and orderId
    W->>DB: BEGIN, INSERT payments (provider_payment_id UNIQUE), UPDATE orders SET status PAID WHERE status PENDING_PAYMENT, INSERT outbox event, COMMIT
    W-->>PG: 200 OK (else gateway retries)
    Q->>Q: outbox relay enqueues OrderPaid, workers send email and SMS, generate invoice, notify warehouse
    R->>A: GET /orders/1001
    A-->>R: status PAID
    R->>U: Order confirmed 🎉
```

### The lifecycle, narrated (memorize the beats)
1. **Click:** the button disables (prevents double clicks) and the client generates an **idempotency key** for this checkout attempt (reused on retries).
2. **Request:** `POST /orders` with the key; middleware authenticates, validates the address, applies the rate limit.
3. **Idempotency:** if an order with this key already exists for this user, **return it** (retry-safe).
4. **Transaction:** create the order as `PENDING_PAYMENT`; **reserve inventory** with atomic conditional updates (`stock = stock - qty WHERE stock >= qty`), locking rows in **sorted product order** (deadlock-free); snapshot prices into `order_items`; recompute the total **on the server** (never trust client prices); clear the cart; commit.
5. **Payment order:** call the gateway **after** commit (never hold a DB transaction open during a network call), with the order ID as receipt and an idempotency key.
6. **Pay:** the React app opens the gateway's checkout; the user pays (card/UPI). The client-side "success" callback is only a UX signal.
7. **Webhook = source of truth:** the gateway calls our webhook; we **verify the signature**, check amount/currency/order, and in one transaction insert the payment (unique provider ID → duplicates ignored), transition the order `PENDING_PAYMENT → PAID` (conditional update), and write an **outbox** event.
8. **Async side effects:** a relay publishes the outbox event to the queue; workers send the confirmation email/SMS, generate the invoice, notify fulfilment. Retries + idempotent handlers.
9. **Confirmation:** the order page polls (or uses SSE/WebSocket) and shows "Order confirmed" once the status is `PAID`.
10. **Unhappy path:** payment fails or the user abandons → after 15 min a scheduled job cancels `PENDING_PAYMENT` orders past `reserved_until` and **releases stock** in a transaction.

### Checkout service (core logic)
```js
export async function placeOrder({ userId, addressId, idempotencyKey }) {
  const existing = await orderRepo.findByIdempotencyKey(userId, idempotencyKey);
  if (existing) return existing;                                        // retry → same result

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const cart = await cartRepo.getItemsWithProducts(client, userId);   // product prices from DB, not client
    if (!cart.length) throw new AppError(422, 'Cart is empty');

    const { rows: [order] } = await client.query(
      `INSERT INTO orders (user_id, status, total, shipping_address, idempotency_key, reserved_until)
       VALUES ($1, 'PENDING_PAYMENT', 0, (SELECT to_jsonb(a) FROM addresses a WHERE id = $2 AND user_id = $1),
               $3, now() + interval '15 minutes')
       RETURNING id`, [userId, addressId, idempotencyKey]);

    let total = 0;
    for (const item of [...cart].sort((a, b) => a.productId - b.productId)) {   // consistent lock order
      const res = await client.query(
        'UPDATE products SET stock = stock - $1 WHERE id = $2 AND stock >= $1', [item.qty, item.productId]);
      if (res.rowCount === 0) throw new AppError(409, `${item.name} is out of stock`, { productId: item.productId });
      await client.query(
        `INSERT INTO order_items (order_id, product_id, product_name, unit_price, qty) VALUES ($1,$2,$3,$4,$5)`,
        [order.id, item.productId, item.name, item.price, item.qty]);
      total += item.price * item.qty;
    }
    await client.query('UPDATE orders SET total = $1 WHERE id = $2', [total, order.id]);
    await client.query('DELETE FROM cart_items WHERE cart_id = (SELECT id FROM carts WHERE user_id = $1)', [userId]);
    await client.query('COMMIT');

    const paymentOrder = await gateway.createOrder({ amount: total, receipt: String(order.id), idempotencyKey });
    await orderRepo.attachProviderOrder(order.id, paymentOrder.id);
    return { orderId: order.id, total, paymentOrder };
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    if (e.code === '23505') return orderRepo.findByIdempotencyKey(userId, idempotencyKey); // concurrent duplicate
    throw e;
  } finally {
    client.release();
  }
}
```
*(Production note: money in integer paise/cents or NUMERIC + a decimal library, not JS floats.)*

### Webhook handler (idempotent)
```js
// Must receive the RAW body to verify the HMAC signature
router.post('/payments/webhook', express.raw({ type: 'application/json' }), async (req, res) => {
  if (!gateway.verifySignature(req.body, req.get('x-signature'))) return res.status(400).end();
  const event = JSON.parse(req.body);
  if (event.type === 'payment.captured') {
    await paymentService.markPaid(event);   // transaction: INSERT payment (UNIQUE provider id) ON CONFLICT DO NOTHING,
                                            // UPDATE orders SET status='PAID' WHERE id=$1 AND status='PENDING_PAYMENT',
                                            // INSERT INTO outbox (type, payload)
  }
  res.status(200).end();                    // ack quickly; gateway retries on non-2xx
});
```

---

## 13.10 Common Production Problems and How to Handle Them — 🔴 P1

```mermaid
flowchart LR
    P1["Duplicate orders"] --> S1["Idempotency key (UNIQUE) +<br/>disable button + return existing order"]
    P2["Payment failure / unknown"] --> S2["Webhook as truth + reconciliation job +<br/>reservation expiry releases stock"]
    P3["Concurrent cart updates"] --> S3["Atomic UPSERT, composite PK,<br/>optimistic version for edits"]
    P4["Inventory inconsistency"] --> S4["Conditional UPDATE stock >= qty,<br/>CHECK constraint, sorted locks, reservations"]
    P5["Slow APIs"] --> S5["Indexes, EXPLAIN, Redis cache, CDN,<br/>pagination, async jobs, replicas"]
    P6["Database failures"] --> S6["Managed HA (Multi-AZ failover), backups + PITR,<br/>pool limits, retries w/ backoff, circuit breaker"]
    P7["Network interruptions"] --> S7["Timeouts everywhere, safe retries (idempotency),<br/>outbox pattern, offline-friendly UI"]
```

| Problem | What goes wrong | Production solution |
|---|---|---|
| **Duplicate orders** | Double-click, retry after timeout, user refreshes, client retry logic | Disable button + **Idempotency-Key** stored with a **UNIQUE** constraint; the server returns the existing order for a repeated key; payment gateway also gets an idempotency key |
| **Payment failure** | Card declined, user closes tab, gateway timeout, "money debited but order shows pending" | Order stays `PENDING_PAYMENT`; **webhook** is the source of truth (client callback is untrusted); **reconciliation job** queries the gateway for pending orders; reservation expiry cancels and releases stock; auto-refund if payment arrives after cancellation; clear UX ("we'll confirm within minutes") |
| **Concurrent cart updates** | Two tabs/devices add the same item at once → duplicate rows or lost increments | Composite PK `(cart_id, product_id)` + atomic `INSERT … ON CONFLICT DO UPDATE SET qty = qty + EXCLUDED.qty`; for full-cart edits use optimistic locking (`version`) and return 409 on conflict |
| **Inventory inconsistency** (overselling in a flash sale) | Read-then-write race: two buyers both read `stock = 1` | **Atomic conditional update** `SET stock = stock - $q WHERE id = $id AND stock >= $q` (0 rows = sold out); `CHECK (stock >= 0)`; consistent lock ordering; reservations with expiry; for extreme spikes: Redis atomic counters (`DECRBY` / Lua) as a gate + a queue to serialize orders |
| **Slow APIs** | Unindexed queries, N+1, big payloads, slow third parties in request path | EXPLAIN + composite indexes, fix N+1, pagination (cursor), **Redis cache-aside** for product pages, CDN for assets, move email/PDF to **background jobs**, read replicas for listings, timeouts on external calls, measure p95/p99 |
| **Database failures** | Primary crashes, connections exhausted, disk full | Managed DB with **Multi-AZ automatic failover**; automated **backups + point-in-time recovery**; connection pool limits + PgBouncer; retries with exponential backoff + jitter for transient errors; **circuit breaker** to fail fast; health checks; graceful degradation (serve cached catalog, disable checkout with a clear message) |
| **Network interruptions** | Client loses connection mid-request; service-to-service call times out; "did it go through?" | **Timeouts** on every call; retry only **idempotent** operations (or with idempotency keys); **outbox pattern**: write DB change + event in one transaction, relay publishes later, so no lost emails/events if the queue is down; client shows retry UI and re-fetches state instead of assuming |

### Two patterns to name explicitly

**Transactional outbox:**
```mermaid
flowchart LR
    S["OrderService"] -->|"ONE DB transaction"| T[("orders UPDATE<br/>+ outbox INSERT")]
    T --> RLY["Outbox relay (polls / CDC)"] --> MQ["Queue"] --> W["Email / invoice / analytics workers"]
```
Problem solved: "update DB then publish to queue" can fail halfway (DB committed, publish failed → email never sent; or published but DB rolled back → email for a non-existent order). Writing the event in the **same transaction** guarantees both-or-neither; the relay delivers **at least once**, so consumers must be **idempotent**.

**Saga (if split into microservices):** a sequence of local transactions with **compensating actions**: reserve stock → charge payment → (payment fails) → release stock (compensation). Orchestrated by an order service or choreographed via events.

### 🗣️ What to say (~90 s, "how do you make checkout reliable?")
"The core risks are duplicates, overselling, and payment uncertainty. For duplicates, the client sends an idempotency key per checkout attempt, stored under a unique constraint, so retries return the same order. For overselling, stock is reserved inside the order transaction with an atomic conditional update, `stock = stock - qty WHERE stock >= qty`, plus a check constraint, with items locked in a consistent order to avoid deadlocks. I never call the payment gateway inside the DB transaction. For payments, the webhook is the source of truth: I verify its signature, record the payment under a unique provider ID so duplicate deliveries are harmless, and move the order from pending to paid with a conditional update. Pending orders that never get paid are cancelled by a scheduled job that releases stock, and a reconciliation job checks the gateway for anything ambiguous. Side effects like emails go through an outbox table written in the same transaction, then to a queue with idempotent workers. Around all that: timeouts, retries with backoff only for idempotent operations, and managed Postgres with failover and point-in-time recovery."

---

## 13.11 Authentication & Authorization in this app (summary)

- HttpOnly cookies: access JWT (15 min) + rotating refresh token (7 days) → see `06` §12.14.
- `authenticate` on `/cart`, `/orders`, `/admin`; `requireRole('admin')` on `/admin`; **ownership** checks on `/orders/:id` (`WHERE id=$1 AND user_id=$2`).
- Webhook route: **no user auth**; authenticated by the **gateway's HMAC signature** instead.
- Frontend `RequireAuth`/`RequireRole` are UX only.

## 13.12 Error Handling across the stack

| Layer | Strategy |
|---|---|
| React | Error boundaries per route/widget; TanStack Query `error` states with retry buttons; toast for mutations; global 401 → refresh/logout; offline banner |
| API client | Normalize errors to `ApiError {status, message, details}`; field errors mapped to form inputs (422) |
| Express | Typed `AppError`s; central handler; request IDs; no stack traces in prod; Sentry |
| Services | Domain errors (OutOfStock → 409, PaymentDeclined → 402/422); retries with backoff for transient infra errors |
| DB | Constraints as last line of defence; map 23505 → 409, 23514 (check violation) → 409/422 |
| Jobs | Retries with exponential backoff, dead-letter queue, alerts |

## 13.13 Deployment Architecture (details in `08`)

```mermaid
flowchart LR
    DEV["git push / PR"] --> CI["GitHub Actions:<br/>lint · test · build"]
    CI -->|"web: vite build"| S3[("S3")] --> CF["CloudFront<br/>(invalidate index.html)"]
    CI -->|"api: docker build → push"| ECR[("ECR")] --> ECS["ECS Fargate / EC2 ASG<br/>rolling deploy behind ALB"]
    CI -->|"migrations"| RDS[("RDS PostgreSQL<br/>Multi-AZ")]
    ECS --> RDS
    ECS --> EC[("ElastiCache Redis")]
    ECS --> CW["CloudWatch logs/metrics + alarms"]
```

---

## ⚡ Architecture Quick Revision
- **CDN** (static) → **ALB** (TLS, health) → **stateless Express** ×N → **Postgres** (+replica) + **Redis** (cache/limits/queues) → **workers**; payment gateway → **webhook**.
- Frontend: feature folders; TanStack Query for server state; auth context; URL filters; optimistic cart.
- Backend: global middleware → versioned routers → controllers → services → repositories; central error handler.
- Schema: snapshots in order_items, UNIQUE idempotency key, CHECK stock ≥ 0, composite PK cart_items, UNIQUE provider_payment_id.
- Checkout: idempotency key → TX (order + conditional stock decrement in sorted order + price snapshot + clear cart) → commit → gateway order → pay → **signed webhook** → PAID + outbox → workers → confirmation. Expiry job releases stock.
- Failures: idempotency, webhooks + reconciliation, atomic upserts, conditional updates, caching/indexes/jobs, Multi-AZ + PITR + backoff + circuit breakers, timeouts + outbox.
