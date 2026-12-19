## A production-shaped Express service in TypeScript — 🔴 P1

The previous sections built a complete API in JavaScript. This section rebuilds its core as a professional team would in TypeScript: validated configuration, structured logs with correlation IDs, security middleware, consistent error responses, transactions, and an application factory that makes the whole thing testable. The running example is a **goods issue**: taking material out of stock for a cost centre, which must never drive stock negative and must leave an audit record.

```text
inventory-api/
├── src/
│   ├── config.ts                  # validated environment
│   ├── logger.ts                  # pino with redaction
│   ├── errors.ts                  # AppError classes + Problem Details handler
│   ├── db.ts                      # pg pool + withTransaction
│   ├── auth.ts                    # authenticate (Chapter 26) + requirePermission
│   ├── app.ts                     # createApp(deps): middleware and routes, no listen()
│   ├── server.ts                  # wiring, listen, graceful shutdown (Chapter 15)
│   └── inventory/
│       ├── inventory.schemas.ts   # Zod schemas and types
│       ├── inventory.service.ts   # business logic + SQL
│       └── inventory.routes.ts    # HTTP only
└── test/goods-issue.test.ts
```

### Configuration that fails fast

```ts
// src/config.ts
import { z } from 'zod';

const Env = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  DATABASE_URL: z.url(),
  ALLOWED_ORIGINS: z.string().default('')
    .transform((s) => s.split(',').map((o) => o.trim()).filter(Boolean)),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
});

const parsed = Env.safeParse(process.env);
if (!parsed.success) {
  console.error(`Invalid configuration:\n${z.prettifyError(parsed.error)}`);
  process.exit(1);                     // refuse to start rather than fail on the first request
}
export const config = parsed.data;
```

Never log the parsed configuration as it is: it contains credentials such as the database password inside `DATABASE_URL`.

### Structured logging

```ts
// src/logger.ts
import { pino } from 'pino';
import { config } from './config.js';

export const logger = pino({
  level: config.LOG_LEVEL,
  redact: {                            // never write credentials to logs
    paths: ['req.headers.authorization', 'req.headers.cookie', 'res.headers["set-cookie"]', '*.password'],
    censor: '[redacted]',
  },
});
```

Pino writes one JSON object per line to standard output. The platform (Kubernetes, a log agent) ships the lines to a central store such as Elasticsearch, Loki or CloudWatch, where you can search by request ID (Chapter 37). Do not write log files from the application itself in containers.

### Errors as Problem Details

Clients, from the React frontend to another team's service, need one predictable error format. **RFC 9457 Problem Details** is the standard: a JSON body with `type`, `title`, `status`, `detail` and `instance`, sent as `application/problem+json`, with any extra fields you need. Spring Boot and ASP.NET Core support the same format natively (Chapters 18 and 19).

```ts
// src/errors.ts
import type { ErrorRequestHandler, RequestHandler } from 'express';
import { ZodError } from 'zod';

export class AppError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly extra: Record<string, unknown> = {},
  ) {
    super(message);
    this.name = new.target.name;
  }
}

export class NotFoundError extends AppError {
  constructor(what: string) { super(404, 'not-found', `${what} was not found`); }
}

export class ConflictError extends AppError {
  constructor(code: string, message: string, extra: Record<string, unknown> = {}) {
    super(409, code, message, extra);
  }
}

const TYPE_BASE = 'https://errors.example.com/';

function isClientHttpError(e: unknown): e is { status: number; message: string } {
  // errors from express.json(): malformed JSON (400), body too large (413)
  return typeof e === 'object' && e !== null && 'status' in e && typeof e.status === 'number'
    && e.status < 500 && 'expose' in e && e.expose === true;
}

export const notFoundRoute: RequestHandler = (req, _res, next) =>
  next(new NotFoundError(`Route ${req.method} ${req.path}`));

export const problemDetails: ErrorRequestHandler = (err, req, res, next) => {
  if (res.headersSent) return next(err);        // a streaming response already started: let Express close it
  const common = { instance: req.originalUrl, requestId: req.id };
  res.type('application/problem+json');

  if (err instanceof ZodError) {
    res.status(400).json({
      type: `${TYPE_BASE}validation`, title: 'The request is invalid', status: 400, ...common,
      errors: err.issues.map((i) => ({ field: i.path.join('.'), message: i.message })),
    });
  } else if (err instanceof AppError) {
    res.status(err.status).json({
      type: `${TYPE_BASE}${err.code}`, title: err.message, status: err.status, ...common, ...err.extra,
    });
  } else if (isClientHttpError(err)) {
    res.status(err.status).json({ type: 'about:blank', title: err.message, status: err.status, ...common });
  } else {
    req.log.error({ err }, 'unhandled error');  // full details go to the log only
    res.status(500).json({ type: 'about:blank', title: 'Internal Server Error', status: 500, ...common });
  }
};
```

A validation failure then looks like this to the client:

```json
{
  "type": "https://errors.example.com/validation",
  "title": "The request is invalid",
  "status": 400,
  "instance": "/api/goods-issues",
  "requestId": "6c1f0e9a-6a4e-4c0b-9d0e-2f5d1b7c9a10",
  "errors": [{ "field": "quantity", "message": "Too small: expected number to be >0" }]
}
```

> **Security:** never send stack traces, SQL, file paths or internal host names to clients. They help attackers and confuse users. The `requestId` lets support staff find the full details in the logs.

### Transactions with node-postgres

```ts
// src/db.ts
import pg from 'pg';

export function createPool(connectionString: string) {
  return new pg.Pool({
    connectionString,
    max: 10,                          // per process; total across instances must fit the DB's max_connections
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,   // fail fast when the pool is exhausted
    statement_timeout: 10_000,        // the server cancels queries running longer than 10 s
  });
}

export async function withTransaction<T>(pool: pg.Pool, fn: (tx: pg.PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  let broken = false;
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    try { await client.query('ROLLBACK'); } catch { broken = true; }
    throw err;
  } finally {
    client.release(broken);           // true: destroy a broken connection instead of reusing it
  }
}
```

Every query of a transaction must use the **same client** (`tx`). Calling `pool.query` inside the callback would run on a different connection, outside the transaction: a subtle and common bug.

### Business logic: the goods issue

```ts
// src/inventory/inventory.schemas.ts
import { z } from 'zod';

export const GoodsIssueInput = z.object({
  materialId: z.string().regex(/^[A-Z0-9-]{3,20}$/, 'Use 3 to 20 capital letters, digits or hyphens'),
  plantCode: z.string().regex(/^[A-Z0-9]{4}$/, 'Plant codes have 4 characters'),
  quantity: z.number().int().positive().max(100_000),
  costCenter: z.string().min(1).max(10),
});
export type GoodsIssueInput = z.infer<typeof GoodsIssueInput>;

export const StockQuery = z.object({
  plant: z.string().regex(/^[A-Z0-9]{4}$/),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});
export type StockQuery = z.infer<typeof StockQuery>;
```

```ts
// src/inventory/inventory.service.ts
import type pg from 'pg';
import { withTransaction } from '../db.js';
import { ConflictError, NotFoundError } from '../errors.js';
import type { GoodsIssueInput, StockQuery } from './inventory.schemas.js';

export type StockRow = { materialId: string; plantCode: string; qtyOnHand: number };

export interface InventoryService {
  listStock(q: StockQuery): Promise<{ items: StockRow[]; page: number; pageSize: number }>;
  issue(input: GoodsIssueInput, userId: string): Promise<{ id: string; remaining: number }>;
}

export function createInventoryService(pool: pg.Pool): InventoryService {
  return {
    async listStock({ plant, page, pageSize }) {
      const { rows } = await pool.query<StockRow>(
        `SELECT material_id AS "materialId", plant_code AS "plantCode", qty_on_hand AS "qtyOnHand"
           FROM stock
          WHERE plant_code = $1
          ORDER BY material_id
          LIMIT $2 OFFSET $3`,
        [plant, pageSize, (page - 1) * pageSize],
      );
      return { items: rows, page, pageSize };
    },

    async issue(input, userId) {
      return withTransaction(pool, async (tx) => {
        // Check and decrement in ONE statement: no other transaction can slip in between
        const updated = await tx.query<{ qty_on_hand: number }>(
          `UPDATE stock
              SET qty_on_hand = qty_on_hand - $1, updated_at = now()
            WHERE material_id = $2 AND plant_code = $3 AND qty_on_hand >= $1
        RETURNING qty_on_hand`,
          [input.quantity, input.materialId, input.plantCode],
        );
        if (updated.rowCount === 0) {
          const exists = await tx.query('SELECT 1 FROM stock WHERE material_id = $1 AND plant_code = $2',
            [input.materialId, input.plantCode]);
          if (exists.rowCount === 0) throw new NotFoundError(`Stock for ${input.materialId} in ${input.plantCode}`);
          throw new ConflictError('insufficient-stock', 'Not enough stock to issue this quantity',
            { materialId: input.materialId, requested: input.quantity });
        }
        // The movement row is the audit trail; it commits or rolls back together with the stock change
        const movement = await tx.query<{ id: string }>(
          `INSERT INTO stock_movements (material_id, plant_code, qty, movement_type, cost_center, posted_by)
           VALUES ($1, $2, $3, 'ISSUE', $4, $5)
           RETURNING id`,
          [input.materialId, input.plantCode, -input.quantity, input.costCenter, userId],
        );
        return { id: movement.rows[0]!.id, remaining: updated.rows[0]!.qty_on_hand };
      });
    },
  };
}
```

> **Pitfall:** node-postgres returns `NUMERIC` and `BIGINT` columns as **strings**, because JavaScript numbers cannot represent all their values exactly. Quantities stored as `NUMERIC(13,3)` and amounts as `NUMERIC(15,2)` arrive as `"12.500"`. Convert them deliberately (to integer paise, or with a decimal library) at the repository boundary; never with careless `parseFloat` arithmetic on money.

### HTTP layer and permissions

```ts
// src/auth.ts
import type { RequestHandler } from 'express';
import { AppError } from './errors.js';

declare global {
  namespace Express {
    interface Request { user?: { id: string; permissions: string[] } }
  }
}

export const requirePermission = (permission: string): RequestHandler => (req, _res, next) => {
  if (!req.user) return next(new AppError(401, 'unauthenticated', 'Authentication is required'));
  if (!req.user.permissions.includes(permission)) {
    return next(new AppError(403, 'forbidden', 'You do not have permission for this action'));
  }
  next();
};
```

```ts
// src/inventory/inventory.routes.ts
import { Router } from 'express';
import { requirePermission } from '../auth.js';
import { GoodsIssueInput, StockQuery } from './inventory.schemas.js';
import type { InventoryService } from './inventory.service.js';

export function inventoryRoutes(inventory: InventoryService) {
  const router = Router();

  router.get('/stock', requirePermission('inventory:read'), async (req, res) => {
    const query = StockQuery.parse(req.query);      // Express 5: req.query is read-only; parse into a new value
    res.json(await inventory.listStock(query));
  });

  router.post('/goods-issues', requirePermission('inventory:issue'), async (req, res) => {
    const input = GoodsIssueInput.parse(req.body);  // a ZodError becomes a 400 in problemDetails
    const result = await inventory.issue(input, req.user!.id);
    res.status(201).location(`/api/goods-issues/${result.id}`).json(result);
  });

  return router;
}
```

In Express 5, a rejected promise from an `async` handler is passed to the error handler automatically, so no `try`/`catch` or wrapper is needed.

### The application factory

```ts
// src/app.ts
import express, { type RequestHandler } from 'express';
import helmet from 'helmet';
import cors from 'cors';
import { pinoHttp } from 'pino-http';
import { randomUUID } from 'node:crypto';
import { logger } from './logger.js';
import { notFoundRoute, problemDetails } from './errors.js';
import { inventoryRoutes } from './inventory/inventory.routes.js';
import type { InventoryService } from './inventory/inventory.service.js';

export type AppDeps = {
  inventory: InventoryService;
  authenticate: RequestHandler;       // real: validates the session or token; tests: a fake
  allowedOrigins: string[];
  isReady: () => boolean;
};

export function createApp(deps: AppDeps) {
  const app = express();
  app.set('trust proxy', 1);          // exactly one load balancer in front: req.ip is the real client

  app.use(helmet());                  // security headers
  app.use(cors({ origin: deps.allowedOrigins, credentials: true }));   // explicit allow-list
  app.use(pinoHttp({
    logger,
    genReqId: (req, res) => {
      const id = req.headers['x-correlation-id']?.toString() || randomUUID();
      res.setHeader('X-Correlation-Id', id);
      return id;
    },
  }));
  app.use(express.json({ limit: '1mb' }));                  // larger bodies get 413

  app.get('/health/live', (_req, res) => { res.send('ok'); });
  app.get('/health/ready', (_req, res) => {
    const ready = deps.isReady();
    res.status(ready ? 200 : 503).send(ready ? 'ready' : 'not ready');
  });

  app.use('/api', deps.authenticate, inventoryRoutes(deps.inventory));

  app.use(notFoundRoute);
  app.use(problemDetails);
  return app;
}
```

`createApp` takes its dependencies as parameters and never calls `listen`. The production `server.ts` wires real dependencies (the pool, the real authentication middleware) and starts listening, with the graceful shutdown from Chapter 15. Tests pass fakes. This is **dependency injection without a framework**, the same idea NestJS, Spring and ASP.NET Core automate.

> **Production failure:** `trust proxy` set wrongly. If it is off behind a load balancer, every request appears to come from the balancer's IP, so per-IP rate limiting blocks the whole company at once. If it is set to `true` when the service is directly reachable, attackers can send a fake `X-Forwarded-For` header and get a fresh "IP address" on every request, bypassing rate limits. Set it to the exact number of trusted proxies, or to their addresses.

### Rate limiting sensitive endpoints

```ts
import { rateLimit } from 'express-rate-limit';

export const loginLimiter = rateLimit({
  windowMs: 15 * 60_000,
  limit: 10,                                   // 10 attempts per window...
  keyGenerator: (req) => `${req.ip}:${String(req.body?.username ?? '').toLowerCase()}`,   // ...per IP and username
  standardHeaders: 'draft-8',                  // RateLimit headers for well-behaved clients
  legacyHeaders: false,
});
// app.post('/api/auth/login', loginLimiter, loginHandler);
```

The default in-memory store counts per process, so with four instances an attacker gets four times the limit. Use a shared store (Redis, Chapter 23) when running more than one instance. Login protection also needs account-level measures, such as progressive delays and alerts, because attackers rotate IP addresses (Chapter 26).

## Testing the HTTP layer — 🔴 P1

With the factory, HTTP tests need no network, database or real authentication. **Supertest** sends requests directly to the Express app.

```ts
// test/goods-issue.test.ts
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import type { RequestHandler } from 'express';
import { createApp } from '../src/app.js';
import { ConflictError } from '../src/errors.js';
import type { InventoryService } from '../src/inventory/inventory.service.js';

const fakeAuth = (permissions: string[]): RequestHandler => (req, _res, next) => {
  req.user = { id: 'u-1', permissions };
  next();
};

function appWith(inventory: Partial<InventoryService>, permissions = ['inventory:issue']) {
  return createApp({
    inventory: inventory as InventoryService,
    authenticate: fakeAuth(permissions),
    allowedOrigins: [],
    isReady: () => true,
  });
}

const valid = { materialId: 'BOLT-M8', plantCode: 'NGP1', quantity: 5, costCenter: 'CC100' };

describe('POST /api/goods-issues', () => {
  it('returns 201 with a Location header', async () => {
    const app = appWith({ issue: async () => ({ id: 'mv-1', remaining: 95 }) });
    const res = await request(app).post('/api/goods-issues').send(valid);
    expect(res.status).toBe(201);
    expect(res.headers.location).toBe('/api/goods-issues/mv-1');
  });

  it('rejects invalid input with a problem response', async () => {
    const res = await request(appWith({})).post('/api/goods-issues').send({ ...valid, quantity: -5 });
    expect(res.status).toBe(400);
    expect(res.headers['content-type']).toMatch(/^application\/problem\+json/);
    expect(res.body.errors).toEqual([{ field: 'quantity', message: expect.any(String) }]);
  });

  it('maps insufficient stock to 409', async () => {
    const app = appWith({ issue: async () => { throw new ConflictError('insufficient-stock', 'Not enough stock'); } });
    const res = await request(app).post('/api/goods-issues').send(valid);
    expect(res.status).toBe(409);
    expect(res.body.type).toBe('https://errors.example.com/insufficient-stock');
  });

  it('returns 403 without the permission', async () => {
    const res = await request(appWith({}, ['inventory:read'])).post('/api/goods-issues').send(valid);
    expect(res.status).toBe(403);
  });

  it('does not leak internal details on 500', async () => {
    const app = appWith({ issue: async () => { throw new Error('connect ECONNREFUSED 10.0.3.7:5432'); } });
    const res = await request(app).post('/api/goods-issues').send(valid);
    expect(res.status).toBe(500);
    expect(JSON.stringify(res.body)).not.toContain('10.0.3.7');
  });
});
```

Because `config.ts` validates the environment when it is first imported, the test run needs its own variables:

```ts
// vitest.config.ts
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    env: { NODE_ENV: 'test', DATABASE_URL: 'postgres://test:test@localhost:5432/test', LOG_LEVEL: 'silent' },
  },
});
```

These tests check routing, validation, permissions and error mapping in milliseconds (the five above ran in under 200 ms). The SQL in the service needs **integration tests against a real PostgreSQL**, typically started in Docker by **Testcontainers** for the test run, with the schema migrations applied. An in-memory fake cannot tell you whether your `UPDATE … WHERE qty_on_hand >= $1` is correct. Chapter 29 covers the test pyramid.

## Express 5 and choosing a Node.js framework — 🟡 P2

Express 5 became the default (`npm install express`) in 2025. If you maintain Express 4 code, these are the changes that bite:

| Express 4 | Express 5 |
|---|---|
| Rejected promises in handlers hang the request unless wrapped | Passed to the error handler automatically |
| `app.get('*', …)` | Wildcards must be named: `app.get('/*splat', …)`; optional segments use braces: `/files{/:name}` |
| `req.query` could be reassigned | `req.query` is a read-only getter; parse into a new variable |
| `res.send(404)` sent a status | Use `res.sendStatus(404)` or `res.status(404).send(…)` |
| `app.del()`, `req.param()` | Removed: use `app.delete()` and `req.params`, `req.body` or `req.query` |
| `req.body` was `{}` without a body parser | `req.body` is `undefined` unless a parser ran |

| Framework | Style | Choose when |
|---|---|---|
| **Express** | Minimal, unopinionated middleware; the largest ecosystem | Small and medium services; most existing Node.js code |
| **Fastify** | Plugin architecture, JSON Schema validation and serialisation, high throughput | Performance-sensitive APIs; teams wanting more structure than Express |
| **NestJS** | Full framework with modules, dependency injection and decorators, running on Express or Fastify | Large teams and codebases; developers coming from Spring or Angular (Chapter 17) |
| **Hono** | Tiny, built on Web-standard `Request` and `Response`, runs on Node.js, Bun, Deno and edge platforms | Serverless and edge functions; multi-runtime libraries |

## Exercises

1. **[Build, Easy]** Write the `config.ts` module from this section and a test showing that the process refuses to start when `DATABASE_URL` is missing or is not a URL, with a readable message. Why is failing at start-up better than failing on the first query?
2. **[Build, Medium]** Add a `PATCH /api/materials/:id` endpoint that updates a material's description and reorder level. Return `404` for unknown materials, `400` with field errors for invalid input, and `409` if the client's `version` does not match the stored one (optimistic locking). Write the supertest tests first.
3. **[Debug, Hard]** This goods-issue implementation lets stock go negative when two storekeepers issue the last 10 units at the same moment. Draw the timeline of the two transactions and fix it in two different ways:
   ```ts
   const { rows } = await tx.query('SELECT qty_on_hand FROM stock WHERE material_id = $1 AND plant_code = $2', [m, p]);
   if (rows[0].qty_on_hand < qty) throw new ConflictError('insufficient-stock', 'Not enough stock');
   await tx.query('UPDATE stock SET qty_on_hand = $1 WHERE material_id = $2 AND plant_code = $3',
     [rows[0].qty_on_hand - qty, m, p]);
   ```
4. **[Design, Medium]** The API runs as four instances behind an Azure Application Gateway that adds `X-Forwarded-For`. Configure `trust proxy` and login rate limiting correctly, and explain what goes wrong with `trust proxy` set to `false` and to `true`.
5. **[Concept, Medium]** List every change needed to run this Express 4 code on Express 5:
   ```js
   app.get('/api/reports/*', handler);
   app.del('/api/drafts/:id', removeDraft);
   app.get('/api/stock', (req, res) => { req.query.page = req.query.page || '1'; list(req, res); });
   app.use((req, res) => res.send(404));
   ```

<!-- SOLUTIONS -->

### Exercise 1 — Failing fast on configuration

Run the module in a child process so the test can observe `process.exit`:

```ts
import { spawnSync } from 'node:child_process';
import { expect, it } from 'vitest';

function start(env: Record<string, string>) {
  return spawnSync(process.execPath, ['-e', "import('./src/config.ts')"], {
    env: { PATH: process.env.PATH ?? '', ...env }, encoding: 'utf8',
  });
}

it('refuses to start without a valid DATABASE_URL', () => {
  const missing = start({});
  expect(missing.status).toBe(1);
  expect(missing.stderr).toContain('DATABASE_URL');

  const invalid = start({ DATABASE_URL: 'not a url' });
  expect(invalid.status).toBe(1);
});
```

Failing at start-up turns a configuration mistake into a **failed deployment**, which the pipeline or orchestrator detects immediately, keeping the previous version running. Failing on the first query turns it into a **production incident** after the deployment was declared successful, possibly hours later, when the old version is gone.

### Exercise 2 — PATCH with optimistic locking

```ts
export const UpdateMaterial = z.object({
  description: z.string().min(1).max(200).optional(),
  reorderLevel: z.number().int().min(0).optional(),
  version: z.number().int().min(0),
}).refine((v) => v.description !== undefined || v.reorderLevel !== undefined, 'Nothing to update');

router.patch('/materials/:id', requirePermission('materials:edit'), async (req, res) => {
  const input = UpdateMaterial.parse(req.body);
  res.json(await materials.update(req.params.id, input, req.user!.id));
});

// service
const { rows } = await pool.query(
  `UPDATE materials
      SET description = COALESCE($2, description),
          reorder_level = COALESCE($3, reorder_level),
          version = version + 1, updated_by = $5, updated_at = now()
    WHERE id = $1 AND version = $4
RETURNING id, description, reorder_level AS "reorderLevel", version`,
  [id, input.description ?? null, input.reorderLevel ?? null, input.version, userId],
);
if (rows.length === 0) {
  const exists = await pool.query('SELECT 1 FROM materials WHERE id = $1', [id]);
  throw exists.rowCount ? new ConflictError('version-conflict', 'The material was changed by someone else') : new NotFoundError('Material');
}
return rows[0];
```

Tests: a valid change returns `200` with `version` incremented; an unknown ID returns `404`; `{ reorderLevel: -1, version: 3 }` returns `400` with an error on `reorderLevel`; a stale version returns `409`, and the UI should reload the record and show the other user's change. HTTP also offers `ETag` with `If-Match` for the same purpose (Chapter 25).

### Exercise 3 — Lost update on stock

```mermaid
sequenceDiagram
    participant A as Storekeeper A (tx 1)
    participant DB as stock row (qty 10)
    participant B as Storekeeper B (tx 2)
    A->>DB: SELECT qty → 10
    B->>DB: SELECT qty → 10
    A->>DB: 10 ≥ 10, UPDATE qty = 0
    A->>DB: COMMIT
    B->>DB: 10 ≥ 10, UPDATE qty = 0 (waits for A's lock, then overwrites)
    B->>DB: COMMIT → 20 units issued, stock shows 0
```

Both transactions read 10 before either writes. Under PostgreSQL's default isolation level (Read Committed), plain `SELECT` takes no lock, so both checks pass. The second `UPDATE` writes a value computed from stale data: a **lost update**. Twenty units were issued from a stock of ten, and the stock record is wrong too.

**Fix 1: an atomic conditional update** (this section's code). `UPDATE … SET qty_on_hand = qty_on_hand - $1 WHERE … AND qty_on_hand >= $1` computes from the current value and checks the condition while holding the row lock. B's update waits for A's commit, re-evaluates the condition against the new value 0, matches no row, and B gets a `409`.

**Fix 2: lock the row when reading:** `SELECT qty_on_hand FROM stock WHERE … FOR UPDATE`. B's `SELECT` blocks until A commits and then reads 0. This suits logic too complex for one statement. Alternatives are optimistic locking with a version column, or the `SERIALIZABLE` isolation level with retries. A database `CHECK (qty_on_hand >= 0)` constraint is a valuable last line of defence in all cases. Chapter 24 covers isolation levels in depth.

### Exercise 4 — Behind a load balancer

Set `app.set('trust proxy', 1)` if exactly one proxy (the Application Gateway) sits in front, or better, the gateway's subnet (`app.set('trust proxy', '10.20.0.0/24')`), so Express takes the client IP from the right position in `X-Forwarded-For`. Use a shared Redis store for the rate limiter so the four instances share counters, and key on IP plus username.

- `trust proxy` = `false`: `req.ip` is always the gateway's address. Every user shares one rate-limit bucket, so ten failed logins anywhere lock out the whole company, and audit logs record the gateway instead of users' IPs.
- `trust proxy` = `true`: Express trusts the **leftmost** `X-Forwarded-For` value, which the client controls. An attacker sends `X-Forwarded-For: 1.2.3.<n>` with a different *n* on each request and is never rate-limited. Log entries can also be forged.

### Exercise 5 — Express 5 migration

```js
app.get('/api/reports/*splat', handler);            // wildcards must be named
app.delete('/api/drafts/:id', removeDraft);          // app.del was removed
app.get('/api/stock', (req, res) => {                // req.query is read-only
  const page = Number(req.query.page ?? '1');
  list({ ...req.query, page }, res);
});
app.use((req, res) => res.sendStatus(404));          // res.send(404) no longer sets the status
```

Also check for async handlers that relied on wrappers such as `express-async-handler` (now unnecessary), and for code that assumed `req.body` is `{}` when no body was sent.
