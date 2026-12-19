# Module 3B · Express.js & Backend Architecture

> Must-know: **middleware (what, order, `next`)**, **request-response lifecycle**, **error-handling middleware**, **routing/params/query/body**, **layered architecture (routes → controllers → services → repositories)**. Complete REST API in §8.8.
> Code targets **Express 5** (current major). Differences from Express 4 are noted.

---

## 8.1 What is Express? — 🔴 P1

**Express** is a **minimal, unopinionated web framework for Node.js** that adds **routing** and a **middleware pipeline** on top of Node's raw `http` module.

```js
// Raw Node: you parse URLs, methods, bodies, set headers... by hand
http.createServer((req, res) => {
  if (req.method === 'GET' && req.url === '/api/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true }));
  }
}).listen(3000);

// Express
const app = express();
app.get('/api/health', (req, res) => res.json({ ok: true }));
app.listen(3000);
```

| Express adds | Alternatives |
|---|---|
| Routing by method + path with params | **Fastify** (faster, schema-based validation & serialization) |
| Middleware chain | **NestJS** (opinionated, DI, modules, TypeScript-first, often on top of Express/Fastify) |
| Helpers: `res.json`, `res.status`, `req.params`, `req.query` | **Koa** (async middleware, by Express's original team), **Hono** (edge runtimes) |

🗣️ **Say:** "Express is a minimal web framework on top of Node's http module. It gives me routing, a middleware pipeline, and request/response helpers, and leaves everything else (validation, database, structure) to me. That flexibility is its strength and its weakness: for larger teams I impose a layered structure myself, or use something more opinionated like NestJS. Fastify is the choice when raw performance and schema validation matter."

---

## 8.2 Middleware — 🔴 P1 (the core concept of Express)

### Visual: the middleware pipeline

```mermaid
flowchart LR
    REQ(["HTTP Request"]) --> M1["helmet()<br/>security headers"]
    M1 -->|"next()"| M2["cors()"]
    M2 -->|"next()"| M3["express.json()<br/>parse body → req.body"]
    M3 -->|"next()"| M4["requestLogger<br/>(req.id, timing)"]
    M4 -->|"next()"| M5["authenticate<br/>verify JWT → req.user"]
    M5 -->|"next()"| M6["validate(schema)"]
    M6 -->|"next()"| H["Route handler / controller<br/>res.json(data)"]
    H --> RES(["HTTP Response"])
    M5 -.->|"next(err) / throw"| EH["Error-handling middleware<br/>(err, req, res, next)"]
    M6 -.->|"next(err)"| EH
    H -.->|"throw / rejected promise"| EH
    EH --> RES
    M5 -.->|"res.status(401).json() ends early"| RES
```

### Concept
A **middleware** is a function `(req, res, next)` that sits in the request pipeline. Each one can:
1. **Execute code** (logging, timing).
2. **Modify `req`/`res`** (attach `req.user`, parse `req.body`).
3. **End the cycle** by sending a response (`res.json(...)`), e.g. 401.
4. **Pass control** with `next()`, or **jump to error handling** with `next(err)`.

If a middleware neither responds nor calls `next()`, the request **hangs** until the client times out.

**Order matters:** middleware runs in the **order it's registered**. Body parser must come before handlers that read `req.body`; auth before protected routes; 404 handler after all routes; error handler **last**.

### Types of middleware

| Type | Registered with | Example |
|---|---|---|
| **Application-level** | `app.use(fn)` / `app.METHOD(path, fn)` | Logging for every request |
| **Router-level** | `router.use(fn)` on an `express.Router()` | Auth for all `/admin` routes |
| **Route-specific** | As extra args: `app.post('/x', auth, validate, handler)` | Validate only this endpoint |
| **Error-handling** | **4 arguments** `(err, req, res, next)`, registered last | Central error responses |
| **Built-in** | `express.json()`, `express.urlencoded()`, `express.static()` | Body parsing, static files |
| **Third-party** | `helmet`, `cors`, `cookie-parser`, `express-rate-limit`, `morgan`/`pino-http`, `multer` | |

```js
// Custom middleware #1: request timing
function requestTimer(req, res, next) {
  const start = process.hrtime.bigint();
  res.on('finish', () => {                                     // after response is sent
    const ms = Number(process.hrtime.bigint() - start) / 1e6;
    console.log(`${req.method} ${req.originalUrl} ${res.statusCode} ${ms.toFixed(1)}ms`);
  });
  next();                                                      // ⚠️ don't forget
}

// Custom middleware #2: factory (closure) → configurable middleware
const requireRole = (...roles) => (req, res, next) => {
  if (!req.user) return next(new AppError(401, 'Not authenticated'));
  if (!roles.includes(req.user.role)) return next(new AppError(403, 'Forbidden'));
  next();
};

app.use(requestTimer);                                         // application-level
adminRouter.use(authenticate, requireRole('admin'));           // router-level
app.delete('/api/products/:id', authenticate, requireRole('admin'), controller.remove); // route-level
```

### ⚠️ Common mistakes
- Forgetting `next()` → hanging requests.
- Calling `next()` **after** sending a response, or sending twice → `Error [ERR_HTTP_HEADERS_SENT]: Cannot set headers after they are sent`. Use `return res.json(...)`.
- Error handler with 3 params → Express treats it as normal middleware.
- Registering the error handler before the routes.
- **Express 4:** errors thrown inside `async` handlers are **not** caught (unhandled rejection) unless you wrap them (`express-async-errors` or an `asyncHandler` wrapper). **Express 5:** rejected promises from handlers are automatically passed to `next(err)`.

### 🗣️ What to say
**30 sec:** "Middleware are functions with access to the request, the response, and `next`. Express runs them in registration order as a pipeline. Each one can run code, modify the request or response, end the request by sending a response, or call `next` to pass control on. Calling `next` with an error skips to the error-handling middleware, which is identified by having four parameters."

**60 sec:** "Typical order: security headers with helmet, CORS, body parsing, request logging with a request ID, rate limiting, then routers where I attach authentication and validation per route, then a 404 handler, and finally a centralized error handler. Middleware factories, functions that return middleware, let me configure things like `requireRole('admin')`. The classic bugs are forgetting to call `next`, which hangs the request, or responding twice, which throws 'headers already sent'. In Express 5, rejected promises in async handlers go to the error handler automatically; in Express 4 you needed a wrapper."

**Deep dive:** Internally, Express keeps a **stack of layers** (each with a path matcher and handler). `next()` advances an index through the stack, skipping layers whose path/method don't match; `next(err)` skips non-error layers until it finds a 4-arity handler; `next('route')` skips the remaining handlers of the current route; `next('router')` exits the current router.

### ↪️ Follow-ups
- **Q: `app.use` vs `app.get`?** `app.use(path)` matches any method and any path **starting with** that prefix (and strips the prefix from `req.url`); `app.get(path)` matches GET with an exact path pattern.
- **Q: How do you share data between middleware?** Attach to `req` (`req.user`, `req.id`) or `res.locals` (per-request locals, also accessible to templates).

---

## 8.3 Routing, Route Params, Query Params, Request Body — 🔴 P1

```js
import express from 'express';
const router = express.Router();

// PATH (route) PARAMS: identify a specific resource → req.params
router.get('/users/:userId/orders/:orderId', (req, res) => {
  const { userId, orderId } = req.params;            // always STRINGS → convert & validate
});

// QUERY PARAMS: filter, sort, paginate a collection → req.query
// GET /products?category=shoes&minPrice=1000&sort=price&order=asc&page=2
router.get('/products', (req, res) => {
  const { category, minPrice, sort = 'createdAt', page = '1' } = req.query; // strings (or arrays!)
});

// REQUEST BODY: data to create/update → req.body (needs express.json())
router.post('/products', (req, res) => {
  const { name, price } = req.body;                  // undefined in Express 5 if no body parser matched
  res.status(201).location(`/api/products/${created.id}`).json(created);
});

// Chained routes for one path
router.route('/products/:id')
  .get(getProduct)
  .patch(updateProduct)
  .delete(deleteProduct);

// Mount with a prefix
app.use('/api/v1', router);
```

| | Path param | Query param | Body |
|---|---|---|---|
| Example | `/products/42` | `/products?sort=price&page=2` | `{"name":"Shoes","price":2999}` |
| Purpose | **Identify** a resource | **Filter/sort/paginate/search** | **Payload** for create/update |
| Required? | Yes (part of the route) | Optional | For POST/PUT/PATCH |
| Access | `req.params` | `req.query` | `req.body` |
| Cached/logged in URLs? | Yes | Yes → **never put secrets here** | No |

> Express 5 route syntax changes: wildcard must be named (`/*splat`), optional segments use braces (`/products{/:id}`), regex chars in strings removed. `req.query` is a read-only getter.

🗣️ **Say:** "Path parameters identify a specific resource, like `/products/42`. Query parameters refine a collection: filtering, sorting, pagination, like `?category=shoes&page=2`. The body carries the payload for creating or updating. Everything arrives as strings, or even arrays if a query key repeats, so I validate and coerce all three with a schema before using them."

---

## 8.4 Request–Response Lifecycle in Express — 🔴 P1

### Visual: from HTTP request to database and back

```mermaid
sequenceDiagram
    autonumber
    participant C as Client (React)
    participant N as Nginx / Load Balancer
    participant E as Express app
    participant MW as Middleware chain
    participant R as Router
    participant CT as Controller
    participant SV as Service
    participant RP as Repository
    participant DB as PostgreSQL
    C->>N: PATCH /api/v1/products/42 (JSON + auth cookie)
    N->>E: proxy to Node :3000 (TLS terminated at Nginx)
    E->>MW: helmet, cors, json parser, logger (req.id)
    MW->>MW: authenticate sets req.user, then requireRole admin
    MW->>R: match PATCH /products/:id
    R->>MW: validate params + body (Zod)
    MW->>CT: controller.update(req, res)
    CT->>SV: productService.update(42, changes, user)
    SV->>SV: business rules (price > 0, audit)
    SV->>RP: productRepo.update(42, changes)
    RP->>DB: UPDATE products SET ... WHERE id = $1 RETURNING *
    DB-->>RP: updated row
    RP-->>SV: domain object
    SV-->>CT: result
    CT-->>C: 200 OK JSON (via Express then Nginx)
    Note over E,DB: Any throw or rejection jumps to the error middleware, which sends 4xx/5xx JSON
```

**Narrated:**
1. Node's `http` server parses the request (llhttp) and hands Express `req`/`res`.
2. Express walks its **layer stack**: global middleware → matching router → route middleware → handler.
3. The **controller** translates HTTP → function call (reads params/body, picks status code).
4. The **service** applies business rules and orchestrates (may call several repositories, cache, queues, in a transaction).
5. The **repository** runs parameterized SQL through a **connection pool**.
6. The result flows back up; the controller serializes JSON with the proper status code.
7. Errors at any layer propagate to the **centralized error handler** → consistent JSON error.
8. `res.on('finish')` logging records status + latency with the request ID.

---

## 8.5 Centralized Error Handling — 🔴 P1

```mermaid
flowchart LR
    A["Controller / Service / Repo<br/>throw new AppError(404, 'Product not found')"] --> B["Express 5 catches rejection<br/>→ next(err)"]
    V["Validation middleware<br/>next(new AppError(422, ..., details))"] --> EH
    B --> EH["errorHandler(err, req, res, next)"]
    EH --> K{"Known (operational)?<br/>AppError / Zod / PG 23505"}
    K -->|yes| R4["4xx JSON with message + details"]
    K -->|no: bug / unknown| R5["log full stack with req.id<br/>500 generic message (no stack to client)"]
```

```js
// utils/AppError.js — operational errors we expect and can describe to the client
export class AppError extends Error {
  constructor(statusCode, message, details) {
    super(message);
    this.statusCode = statusCode;
    this.details = details;
    this.isOperational = true;
  }
}

// middlewares/errorHandler.js — registered LAST
export function errorHandler(err, req, res, next) {
  if (res.headersSent) return next(err);                    // delegate to Express default handler

  let status = err.statusCode ?? 500;
  let message = err.isOperational ? err.message : 'Internal server error';
  let details = err.details;

  if (err.type === 'entity.parse.failed') { status = 400; message = 'Malformed JSON body'; }
  if (err.code === '23505') { status = 409; message = 'Resource already exists'; }        // PG unique_violation
  if (err.code === '23503') { status = 409; message = 'Related resource does not exist'; } // PG foreign_key_violation

  req.log?.[status >= 500 ? 'error' : 'warn']({ err, reqId: req.id }, message);

  res.status(status).json({
    error: { message, details, requestId: req.id },          // requestId → user can quote it to support
    ...(process.env.NODE_ENV === 'development' && status >= 500 && { stack: err.stack }),
  });
}

// middlewares/notFound.js — after all routes, before errorHandler
export const notFound = (req, res, next) => next(new AppError(404, `Route ${req.method} ${req.originalUrl} not found`));
```

**Operational vs programmer errors:** operational = expected failures (validation, not found, conflict, downstream timeout) → respond with a 4xx/5xx and keep running. Programmer errors (bugs: undefined property access) → log, return 500, and for truly unknown state (uncaught exception) **crash and let the process manager restart** rather than continue in a corrupt state.

```js
process.on('unhandledRejection', (reason) => { logger.fatal({ reason }, 'unhandledRejection'); process.exit(1); });
process.on('uncaughtException', (err) => { logger.fatal({ err }, 'uncaughtException'); process.exit(1); });
// + graceful shutdown on SIGTERM: stop accepting connections, finish in-flight, close DB pool
```

🗣️ **30 sec:** "I centralize error handling in one Express error middleware with four parameters, registered last. Controllers and services just throw typed errors like `AppError(404, 'Product not found')`; in Express 5 async rejections are forwarded automatically. The handler maps known errors (validation, not-found, unique-constraint conflicts) to the right status codes, logs everything with a request ID, and returns a consistent JSON shape without leaking stack traces in production."

🗣️ **60 sec:** Add operational vs programmer errors, crash-on-unknown with process manager restarts, graceful shutdown, and that consistent error shapes make frontend handling simple (`error.message`, `error.details` for field errors).

---

## 8.6 Input Validation — 🟡 P2 (🔴 at security-minded companies)

```js
// validators/product.schemas.js — Zod: one schema = validation + type coercion + TS types
import { z } from 'zod';

export const productIdParams = z.object({ id: z.coerce.number().int().positive() });

export const listProductsQuery = z.object({
  q: z.string().trim().max(100).optional(),
  category: z.string().max(50).optional(),
  minPrice: z.coerce.number().nonnegative().optional(),
  maxPrice: z.coerce.number().nonnegative().optional(),
  sort: z.enum(['price', 'createdAt', 'name']).default('createdAt'),   // whitelist!
  order: z.enum(['asc', 'desc']).default('desc'),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),          // cap page size
});

export const createProductBody = z.object({
  name: z.string().trim().min(2).max(200),
  description: z.string().max(5000).default(''),
  price: z.number().positive(),
  stock: z.number().int().nonnegative(),
  category: z.string().min(1).max(50),
  imageUrl: z.string().url().optional(),
}).strict();                                                            // reject unknown keys (mass assignment)

export const updateProductBody = createProductBody.partial().refine(
  (b) => Object.keys(b).length > 0, { message: 'At least one field is required' });

// middlewares/validate.js
export const validate = (schemas) => (req, res, next) => {
  const validated = {};
  for (const part of ['params', 'query', 'body']) {
    if (!schemas[part]) continue;
    const result = schemas[part].safeParse(req[part]);
    if (!result.success) {
      return next(new AppError(422, 'Validation failed',
        result.error.issues.map(i => ({ field: [part, ...i.path].join('.'), message: i.message }))));
    }
    validated[part] = result.data;                // coerced, defaulted, unknown keys stripped
  }
  req.validated = validated;                      // Express 5: req.query is read-only → store separately
  next();
};
```

Why validate on the server: clients can be bypassed (curl/Postman); prevents **injection**, **mass assignment** (user sends `"role": "admin"`), crashes from wrong types, and giant payloads (also set `express.json({ limit: '100kb' })`).

🗣️ **Say:** "Every input (params, query, body, headers) is untrusted, so I validate at the edge of the API with a schema library like Zod or Joi in a reusable middleware. Schemas coerce types, apply defaults, cap sizes like page limit, whitelist sort fields, and reject unknown keys to prevent mass assignment, for example a user sending `role: admin`. Validation errors return 422 with field-level details. Then the database still enforces constraints as the last line of defence."

---

## 8.7 Layered Architecture: Controllers, Services, Repositories (MVC) — 🔴 P1

### Visual

```mermaid
flowchart TB
    R["ROUTES<br/>URL + method → middleware + controller<br/>(products.routes.js)"] --> C["CONTROLLERS (HTTP layer)<br/>read req, call service, choose status code, send res<br/>❌ no SQL, no business rules"]
    C --> S["SERVICES (business logic)<br/>rules, orchestration, transactions,<br/>calls repos, cache, queues, other services<br/>❌ no req/res"]
    S --> RP["REPOSITORIES / MODELS (data access)<br/>SQL / ORM queries only"]
    RP --> DB[("Database")]
    S --> EXT["External: payment gateway,<br/>email, Redis, S3"]
```

| Layer | Knows about | Doesn't know about | Test with |
|---|---|---|---|
| Route | URLs, middleware | Business rules | Integration tests (supertest) |
| Controller | HTTP (`req`, `res`, status codes) | SQL | Integration tests |
| Service | Domain rules | HTTP, Express | **Unit tests** with mocked repos |
| Repository | DB, SQL | HTTP, business rules | Tests against a test DB |

**MVC in Express:** **Model** = data + data access (repository/ORM model), **View** = the JSON response (or templates in server-rendered apps; in a React SPA the "view" is the frontend), **Controller** = handles input, coordinates. In practice APIs add a **service layer** between controller and model because "fat controllers" become untestable.

**Why layers:** separation of concerns, testability (services unit-tested without HTTP/DB), swap infrastructure (Postgres → Mongo touches only repositories), reuse (the same service used by REST controller, GraphQL resolver, and a background job).

**Dependency injection (DI) fundamentals:** a component receives its dependencies from outside instead of creating/importing them directly → easy to swap with mocks in tests.

```js
// Without DI: service imports the concrete repo → hard to test
// With DI: factory functions receive dependencies
export const makeProductService = ({ productRepo, cache, events }) => ({
  async getById(id) { /* uses productRepo, cache */ },
});
// Composition root (app startup) wires real implementations:
const productService = makeProductService({ productRepo, cache: redisCache, events: bus });
// Test:
const service = makeProductService({ productRepo: fakeRepo, cache: noopCache, events: fakeBus });
```

🗣️ **30 sec:** "I structure Express APIs in layers: routes map URLs to middleware and controllers; controllers handle HTTP concerns (reading the request, choosing status codes); services hold business logic and orchestrate; and repositories encapsulate database queries. Each layer only talks to the one below, so business logic is testable without HTTP or a real database, and I can change the database layer without touching controllers."

🗣️ **60 sec:** Add: MVC mapping, DI via factories or constructor injection so tests pass fakes, and the "same service reused by a queue worker" example. Mention NestJS formalizes this with modules, providers, and a DI container.

---

## 8.8 COMPLETE REST API EXAMPLE (Express 5 + PostgreSQL) — 🔴 P1

### Project structure

```
shop-api/
├── src/
│   ├── server.js                  # starts HTTP server, graceful shutdown
│   ├── app.js                     # builds Express app (exported for tests)
│   ├── config/env.js              # validated environment variables
│   ├── db/pool.js                 # pg connection pool
│   ├── utils/AppError.js
│   ├── middlewares/
│   │   ├── requestId.js
│   │   ├── authenticate.js        # JWT from cookie → req.user (see Module 6)
│   │   ├── requireRole.js
│   │   ├── validate.js
│   │   ├── notFound.js
│   │   └── errorHandler.js
│   ├── validators/product.schemas.js
│   ├── routes/
│   │   ├── index.js
│   │   └── products.routes.js
│   ├── controllers/products.controller.js
│   ├── services/products.service.js
│   └── repositories/products.repository.js
├── migrations/001_create_products.sql
├── tests/products.test.js
├── .env.example
├── Dockerfile
└── package.json
```

### `migrations/001_create_products.sql`
```sql
CREATE TABLE products (
  id          BIGSERIAL PRIMARY KEY,
  name        VARCHAR(200) NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  price       NUMERIC(10,2) NOT NULL CHECK (price > 0),
  stock       INTEGER NOT NULL CHECK (stock >= 0),
  category    VARCHAR(50) NOT NULL,
  image_url   TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_products_category_price ON products (category, price);
CREATE INDEX idx_products_created_at ON products (created_at DESC);
```

### `config/env.js`: fail fast on bad config
```js
import { z } from 'zod';
const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().default(3000),
  DATABASE_URL: z.string().url(),
  JWT_SECRET: z.string().min(32),
  CORS_ORIGIN: z.string().url(),
});
export const env = schema.parse(process.env);   // throws at startup if anything is missing
```

### `db/pool.js`
```js
import pg from 'pg';
import { env } from '../config/env.js';
export const pool = new pg.Pool({
  connectionString: env.DATABASE_URL,
  max: 20,                        // max connections per Node process
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 5_000, // fail fast if pool exhausted
});
```

### `app.js`
```js
import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import pinoHttp from 'pino-http';
import { randomUUID } from 'node:crypto';
import { env } from './config/env.js';
import routes from './routes/index.js';
import { notFound } from './middlewares/notFound.js';
import { errorHandler } from './middlewares/errorHandler.js';

export function createApp() {
  const app = express();
  app.set('trust proxy', 1);                                   // behind Nginx/ALB: real client IP
  app.use(helmet());                                           // security headers
  app.use(cors({ origin: env.CORS_ORIGIN, credentials: true }));
  app.use(express.json({ limit: '100kb' }));                   // body → req.body, size-capped
  app.use(cookieParser());
  app.use(pinoHttp({ genReqId: (req) => req.headers['x-request-id'] ?? randomUUID() })); // req.id + req.log

  app.get('/health', (req, res) => res.json({ status: 'ok' })); // for load balancer health checks
  app.use('/api/v1', routes);

  app.use(notFound);                                           // unmatched routes → 404
  app.use(errorHandler);                                       // ALWAYS LAST
  return app;
}
```

### `server.js`
```js
import { createApp } from './app.js';
import { env } from './config/env.js';
import { pool } from './db/pool.js';

const server = createApp().listen(env.PORT, () => console.log(`API on :${env.PORT}`));

async function shutdown(signal) {                              // graceful shutdown (Docker/K8s send SIGTERM)
  console.log(`${signal} received, closing...`);
  server.close(async () => {                                   // stop accepting new connections, finish in-flight
    await pool.end();                                          // close DB connections
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10_000).unref();           // force exit if stuck
}
['SIGTERM', 'SIGINT'].forEach(sig => process.on(sig, () => shutdown(sig)));
```

### `routes/products.routes.js`
```js
import { Router } from 'express';
import * as ctrl from '../controllers/products.controller.js';
import { validate } from '../middlewares/validate.js';
import { authenticate } from '../middlewares/authenticate.js';
import { requireRole } from '../middlewares/requireRole.js';
import { productIdParams, listProductsQuery, createProductBody, updateProductBody }
  from '../validators/product.schemas.js';

const router = Router();
const adminOnly = [authenticate, requireRole('admin')];

router.get('/',       validate({ query: listProductsQuery }), ctrl.list);                 // public
router.get('/:id',    validate({ params: productIdParams }), ctrl.getById);               // public
router.post('/',      ...adminOnly, validate({ body: createProductBody }), ctrl.create);
router.put('/:id',    ...adminOnly, validate({ params: productIdParams, body: createProductBody }), ctrl.replace);
router.patch('/:id',  ...adminOnly, validate({ params: productIdParams, body: updateProductBody }), ctrl.update);
router.delete('/:id', ...adminOnly, validate({ params: productIdParams }), ctrl.remove);

export default router;
// routes/index.js:  router.use('/products', productsRouter); router.use('/auth', authRouter); ...
```

### `controllers/products.controller.js`: HTTP only
```js
import { productService } from '../services/products.service.js';

export async function list(req, res) {
  const { items, total } = await productService.list(req.validated.query);
  const { page, limit } = req.validated.query;
  res.json({ data: items, meta: { page, limit, total, totalPages: Math.ceil(total / limit) } }); // 200
}

export async function getById(req, res) {
  res.json(await productService.getById(req.validated.params.id));                              // 200
}

export async function create(req, res) {
  const product = await productService.create(req.validated.body, req.user);
  res.status(201).location(`/api/v1/products/${product.id}`).json(product);                    // 201 Created
}

export async function replace(req, res) {                                                      // PUT: full replacement
  res.json(await productService.replace(req.validated.params.id, req.validated.body, req.user));
}

export async function update(req, res) {                                                       // PATCH: partial
  res.json(await productService.update(req.validated.params.id, req.validated.body, req.user));
}

export async function remove(req, res) {
  await productService.remove(req.validated.params.id, req.user);
  res.status(204).end();                                                                        // 204 No Content
}
// No try/catch needed in Express 5: rejected promises go to errorHandler automatically.
// Express 4: wrap each with asyncHandler = fn => (req,res,next) => Promise.resolve(fn(req,res,next)).catch(next)
```

### `services/products.service.js`: business rules
```js
import { productRepository as repo } from '../repositories/products.repository.js';
import { AppError } from '../utils/AppError.js';

export const productService = {
  async list(filters) {
    if (filters.minPrice != null && filters.maxPrice != null && filters.minPrice > filters.maxPrice) {
      throw new AppError(422, 'minPrice cannot exceed maxPrice');
    }
    const offset = (filters.page - 1) * filters.limit;
    return repo.findMany({ ...filters, offset });
  },

  async getById(id) {
    const product = await repo.findById(id);
    if (!product) throw new AppError(404, 'Product not found');
    return product;
  },

  async create(data, actor) {
    const product = await repo.insert(data);
    // e.g. audit log, invalidate cache, emit 'product.created' event
    return product;
  },

  async replace(id, data, actor) {
    const product = await repo.replace(id, data);
    if (!product) throw new AppError(404, 'Product not found');
    return product;
  },

  async update(id, changes, actor) {
    const product = await repo.update(id, changes);
    if (!product) throw new AppError(404, 'Product not found');
    return product;
  },

  async remove(id, actor) {
    const deleted = await repo.delete(id);
    if (!deleted) throw new AppError(404, 'Product not found');
  },
};
```

### `repositories/products.repository.js`: SQL only, always parameterized
```js
import { pool } from '../db/pool.js';

const COLUMNS = `id, name, description, price::float AS price, stock, category,
                 image_url AS "imageUrl", created_at AS "createdAt", updated_at AS "updatedAt"`;
const SORT_COLUMNS = { price: 'price', createdAt: 'created_at', name: 'name' };   // whitelist → no SQL injection
const UPDATABLE = { name: 'name', description: 'description', price: 'price',
                    stock: 'stock', category: 'category', imageUrl: 'image_url' };

export const productRepository = {
  async findMany({ q, category, minPrice, maxPrice, sort, order, limit, offset }) {
    const where = [];
    const values = [];
    const add = (sql, value) => { values.push(value); where.push(sql.replace('?', `$${values.length}`)); };

    if (q)                add('name ILIKE ?', `%${q}%`);
    if (category)         add('category = ?', category);
    if (minPrice != null) add('price >= ?', minPrice);
    if (maxPrice != null) add('price <= ?', maxPrice);

    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const orderSql = `${SORT_COLUMNS[sort]} ${order === 'asc' ? 'ASC' : 'DESC'}, id`;   // id = stable tiebreaker

    values.push(limit, offset);
    const { rows } = await pool.query(
      `SELECT ${COLUMNS}, COUNT(*) OVER() AS total
         FROM products ${whereSql}
        ORDER BY ${orderSql}
        LIMIT $${values.length - 1} OFFSET $${values.length}`,
      values
    );
    return { items: rows.map(({ total, ...p }) => p), total: rows.length ? Number(rows[0].total) : 0 };
  },

  async findById(id) {
    const { rows } = await pool.query(`SELECT ${COLUMNS} FROM products WHERE id = $1`, [id]);
    return rows[0] ?? null;
  },

  async insert(p) {
    const { rows } = await pool.query(
      `INSERT INTO products (name, description, price, stock, category, image_url)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING ${COLUMNS}`,
      [p.name, p.description, p.price, p.stock, p.category, p.imageUrl ?? null]
    );
    return rows[0];
  },

  async replace(id, p) {
    const { rows } = await pool.query(
      `UPDATE products SET name=$2, description=$3, price=$4, stock=$5, category=$6, image_url=$7, updated_at=now()
        WHERE id = $1 RETURNING ${COLUMNS}`,
      [id, p.name, p.description, p.price, p.stock, p.category, p.imageUrl ?? null]
    );
    return rows[0] ?? null;
  },

  async update(id, changes) {
    const sets = [];
    const values = [id];
    for (const [key, value] of Object.entries(changes)) {
      if (!(key in UPDATABLE)) continue;                       // column names from whitelist only
      values.push(value);
      sets.push(`${UPDATABLE[key]} = $${values.length}`);
    }
    const { rows } = await pool.query(
      `UPDATE products SET ${sets.join(', ')}, updated_at = now() WHERE id = $1 RETURNING ${COLUMNS}`,
      values
    );
    return rows[0] ?? null;
  },

  async delete(id) {
    const { rowCount } = await pool.query('DELETE FROM products WHERE id = $1', [id]);
    return rowCount > 0;
  },
};
```

### Endpoint summary

| Method | Path | Auth | Success | Errors |
|---|---|---|---|---|
| GET | `/api/v1/products?q=&category=&page=&limit=&sort=&order=` | public | 200 `{data, meta}` | 422 |
| GET | `/api/v1/products/:id` | public | 200 | 404, 422 |
| POST | `/api/v1/products` | admin | **201** + `Location` | 401, 403, 409, 422 |
| PUT | `/api/v1/products/:id` | admin | 200 (full replace) | 401, 403, 404, 422 |
| PATCH | `/api/v1/products/:id` | admin | 200 (partial) | 401, 403, 404, 422 |
| DELETE | `/api/v1/products/:id` | admin | **204** | 401, 403, 404 |

### Integration test (supertest + node:test)
```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../src/app.js';

test('GET /api/v1/products/:id returns 404 for missing product', async () => {
  const res = await request(createApp()).get('/api/v1/products/999999');
  assert.equal(res.status, 404);
  assert.equal(res.body.error.message, 'Product not found');
});
```

### 🗣️ How to walk an interviewer through this API (60–90 s)
"The app is built in `app.js` and started in `server.js`, so tests can import the app without opening a port. The global middleware order is helmet, CORS with credentials for our frontend origin, a size-limited JSON parser, cookie parser, and pino for structured logs with a request ID. Routes are versioned under `/api/v1`. Each route declares its middleware: public GETs only validate input, while writes require authentication and the admin role, then validation. Controllers are thin: they read validated input, call the service, and pick status codes, 201 with a Location header for create and 204 for delete. Services own business rules and throw `AppError`s; the repository runs parameterized SQL and whitelists dynamic columns for sorting and patching, so there's no injection risk. Errors bubble to one error handler that maps them to consistent JSON, including PostgreSQL unique violations to 409. Finally, the server shuts down gracefully on SIGTERM: it finishes in-flight requests and closes the pool."

---

## 8.9 File Uploads — 🟡 P2

```mermaid
flowchart LR
    subgraph A["Option A: through the API (small files)"]
        C1["Client multipart/form-data"] --> API1["Express + multer<br/>(limits, type check)"] --> S3a["S3 / disk"]
    end
    subgraph B["Option B: presigned URL (large files, recommended)"]
        C2["Client"] -->|"1. request upload URL"| API2["API: auth + validate<br/>generate presigned PUT URL"]
        API2 -->|"2. URL (expires in 5 min)"| C2
        C2 -->|"3. PUT file directly"| S3b["S3"]
        C2 -->|"4. confirm key"| API2
    end
```

```js
import multer from 'multer';
const upload = multer({
  storage: multer.memoryStorage(),                         // or diskStorage; stream to S3 in prod
  limits: { fileSize: 5 * 1024 * 1024, files: 5 },         // 5 MB, max 5 files
  fileFilter: (req, file, cb) =>
    ['image/jpeg', 'image/png', 'image/webp'].includes(file.mimetype)
      ? cb(null, true) : cb(new AppError(415, 'Only JPEG/PNG/WebP allowed')),
});

router.post('/products/:id/images', authenticate, requireRole('admin'),
  upload.array('images', 5),                               // field name 'images'
  async (req, res) => {
    const urls = await imageService.uploadAll(req.params.id, req.files); // req.files[i].buffer
    res.status(201).json({ urls });
  });
```

Security: size limits; validate type by **content (magic bytes)**, not just extension/MIME header; generate your own file names (never trust `originalname`: path traversal); store outside web root / in object storage; scan if needed; serve via CDN.

🗣️ **Say:** "For small uploads I use multer with strict size limits and file-type checks, then push to object storage like S3, never the app server's disk, since containers are ephemeral and we scale horizontally. For large files, I have the API issue a short-lived presigned URL so the browser uploads directly to S3, which keeps big payloads off Node entirely. I generate my own object keys and validate content type by file signature."

---

## 8.10 Logging & Monitoring — 🟡 P2

| Pillar | What | Tools |
|---|---|---|
| **Logs** | Discrete events (structured JSON) | pino/winston → CloudWatch, ELK, Loki, Datadog |
| **Metrics** | Numbers over time: RPS, latency p50/p95/p99, error rate, event-loop lag, DB pool usage | Prometheus + Grafana, CloudWatch |
| **Traces** | One request's path across services with timings | OpenTelemetry → Jaeger/Tempo/X-Ray |
| **Errors** | Grouped exceptions with stack + context | Sentry |
| **Alerts** | Page someone when SLO breached | PagerDuty/Opsgenie |

```js
// Structured log line (pino) — machine-searchable, correlated by reqId
{"level":"error","time":1733840000,"reqId":"7f3c…","userId":42,"route":"POST /orders","msg":"Payment provider timeout","durationMs":5003}
```

Best practices: JSON logs; log levels (`debug` dev only, `info`, `warn`, `error`, `fatal`); **request/correlation ID** propagated to downstream services (`x-request-id`); **never log passwords, tokens, card numbers, full PII** (pino `redact`); log to stdout and let the platform ship logs (12-factor).

🗣️ **Say:** "I log structured JSON with pino, including a request ID on every line so I can trace a single request, and propagate that ID to downstream services. I redact secrets and PII. On top of logs I track metrics (latency percentiles, error rate, throughput, event-loop lag, DB pool saturation) with dashboards and alerts, use Sentry for exceptions, and OpenTelemetry tracing once there are multiple services."

---

## 8.11 Backend Architecture Topics

### Monolith vs Microservices — 🟡 P2

```mermaid
flowchart LR
    subgraph Mono["Modular Monolith"]
        direction TB
        API1["One deployable"] --> U1["users module"]
        API1 --> P1["products module"]
        API1 --> O1["orders module"]
        U1 & P1 & O1 --> DB1[("one DB")]
    end
    subgraph Micro["Microservices"]
        direction TB
        GW["API Gateway"] --> US["User svc"] --> UDB[("users DB")]
        GW --> PS["Product svc"] --> PDB[("products DB")]
        GW --> OS["Order svc"] --> ODB[("orders DB")]
        OS -.->|"events via queue"| PS
    end
```

| | Monolith | Microservices |
|---|---|---|
| Deploy | One unit | Each service independently |
| Dev speed early | ✅ fast, simple | Slow: infra overhead |
| Scaling | Scale the whole app | Scale hot services independently |
| Data | One DB, easy joins & ACID transactions | DB per service → distributed transactions (sagas), eventual consistency |
| Failure | One bug can take down all | Isolated, but network failures everywhere (timeouts, retries, circuit breakers) |
| Ops | Simple | Needs service discovery, tracing, CI/CD per service, platform team |
| Team fit | Small/medium teams | Many teams owning domains (Amazon, Netflix, Uber) |

🗣️ **Say:** "I'd start with a well-structured modular monolith, with clear module boundaries for users, catalog, orders, and payments, because it's faster to build, easier to debug, and keeps transactions simple. Microservices make sense when teams and scale demand independent deployment and scaling, like Amazon's catalog versus checkout, but they bring distributed-systems costs: network failures, eventual consistency, and much heavier ops. Good module boundaries in the monolith make a later extraction straightforward."

### Environment variables & configuration management — 🟡 P2
- **12-factor:** config (DB URLs, secrets, feature flags) comes from the **environment**, not code. Same build artifact runs in dev/staging/prod.
- Local: `.env` file loaded by `node --env-file=.env` or `dotenv`; **`.env` in `.gitignore`**, commit `.env.example` with dummy values.
- **Validate at startup** (Zod schema above): crash immediately if `DATABASE_URL` is missing rather than at the first request.
- Production secrets: AWS Secrets Manager / SSM Parameter Store, Vault, Kubernetes Secrets, injected at runtime; rotate regularly.
- Frontend: Vite `VITE_*` vars are **baked into the public bundle**: never put secrets there.

### Background jobs — 🟡 P2

```mermaid
flowchart LR
    API["POST /orders<br/>(responds 201 fast)"] -->|"enqueue job"| Q[("Redis / BullMQ<br/>or SQS / RabbitMQ")]
    Q --> W1["Worker: send confirmation email"]
    Q --> W2["Worker: generate invoice PDF"]
    W1 -->|"fail → retry with backoff"| Q
    W1 -->|"after N failures"| DLQ[("Dead-letter queue")]
```

```js
import { Queue, Worker } from 'bullmq';
const emailQueue = new Queue('emails', { connection: redis });
await emailQueue.add('order-confirmation', { orderId }, { attempts: 5, backoff: { type: 'exponential', delay: 2000 } });

new Worker('emails', async (job) => { await mailer.sendOrderConfirmation(job.data.orderId); }, { connection: redis });
```

Use for: emails/SMS, PDFs, image processing, webhooks out, reports, anything slow or retryable. Jobs must be **idempotent** (may run twice). Cron-style recurring jobs: BullMQ repeatable jobs, or a scheduler.

### Caching — 🟡 P2 (more in `09`)

```js
// Cache-aside (lazy loading) with Redis
async function getProduct(id) {
  const key = `product:${id}`;
  const cached = await redis.get(key);
  if (cached) return JSON.parse(cached);                     // HIT
  const product = await repo.findById(id);                   // MISS → DB
  if (product) await redis.set(key, JSON.stringify(product), { EX: 300 }); // TTL 5 min
  return product;
}
// On update: write DB, then DELETE the cache key (invalidate) so next read repopulates
```

Layers: browser cache (`Cache-Control`) → CDN → API response cache → Redis (data) → DB buffer cache. Hardest part: **invalidation** + choosing TTLs.

### Rate limiting — 🟡 P2

```js
import { rateLimit } from 'express-rate-limit';
app.use('/api/', rateLimit({ windowMs: 60_000, limit: 100, standardHeaders: 'draft-8', legacyHeaders: false }));
app.use('/api/v1/auth/login', rateLimit({ windowMs: 15 * 60_000, limit: 5 }));  // brute-force protection
// Multiple instances → use a Redis store so limits are shared across servers
```
Algorithms: fixed window, sliding window, **token bucket** (allows bursts, smooth average). Respond **429 Too Many Requests** with `Retry-After`. Usually also enforced at the API gateway/Nginx/WAF layer.

🗣️ **Say (architecture extras):** "Config comes from environment variables validated at startup, and secrets come from a secrets manager in production. Slow or retryable work like emails and PDFs goes to a queue such as BullMQ or SQS with retries, backoff, and a dead-letter queue, and the jobs are idempotent. I cache hot reads with Redis using cache-aside and invalidate on writes. And I rate-limit globally and much more strictly on login, with a shared Redis store when running multiple instances."

---

## ⚡ Express Quick Revision
- Express = routing + middleware on Node http. `(req, res, next)`.
- Middleware order = registration order. End with response OR `next()`; `next(err)` → error handler (4 args, last).
- App-level `app.use`, router-level `router.use`, route-level extra args, built-in `express.json`, third-party helmet/cors.
- Params identify, query filters, body carries payload. All strings → validate (Zod), whitelist, cap limits, reject unknown keys.
- Layers: routes → controllers (HTTP) → services (business) → repositories (SQL). DI for testability.
- Status codes: 200 GET/PUT/PATCH, 201 + Location POST, 204 DELETE, 4xx client, 5xx server.
- Central error handler: AppError → 4xx; unknown → 500 + log with reqId; no stack in prod.
- Express 5: async errors auto-forwarded; Express 4 needs wrapper.
- Uploads: multer + limits, or presigned S3 URLs. Logs: structured, request IDs, redact secrets.
- Monolith first (modular); microservices for team/scale needs. Queues for slow work. Cache-aside. 429 rate limits.
