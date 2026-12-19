## Versions and release lines — 🟡 P2

Up to Node.js 26, a new major version shipped every April and October. Even-numbered versions became **Long-Term Support** (LTS) releases, supported for about 30 months, while odd-numbered versions were short-lived and not meant for production. The project has announced a simpler schedule starting with Node.js 27: one major release a year (27.0.0 in April 2027), an alpha channel for early testing from October 2026, and **every** release line becoming LTS.

| Release line | Status in December 2026 | Use |
|---|---|---|
| Node.js 26 | Active LTS (since October 2026) | New services |
| Node.js 24 | Maintenance LTS | Existing services; plan the upgrade |
| Node.js 22 | Maintenance LTS until April 2027 | Upgrade soon |
| Node.js 20 and older | End of life | Security risk: no more patches |

Pin the version in three places so that developers, CI and production agree: `.nvmrc` (or `.node-version`), the `engines` field in `package.json`, and the Docker base image tag (`node:26-alpine`, or better, a specific digest).

## Modern built-ins that replace dependencies — 🟡 P2

Recent Node.js versions include features that used to need packages. Fewer dependencies means a smaller attack surface (see the supply-chain section below).

| Need | Built-in | Replaces |
|---|---|---|
| HTTP client | `fetch`, `AbortSignal.timeout()` | `axios`, `node-fetch` (still fine, but not required) |
| Test runner | `node:test` and `node:assert` | Jest or Mocha for small projects |
| Restart on change | `node --watch` | `nodemon` |
| Load `.env` files | `node --env-file=.env` | `dotenv` |
| Run TypeScript | `node app.ts` (type stripping, on by default since Node 22.18 and 23.6) | `ts-node` in development |
| Command-line arguments | `util.parseArgs` | `yargs`, `commander` for simple tools |
| Deep copy, UUIDs | `structuredClone`, `crypto.randomUUID()` | `lodash.clonedeep`, `uuid` |
| File globbing | `fs.glob` | `glob` |

```ts
// stock.test.ts: run with `node --test`
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { reorderQuantity } from './stock.ts';

test('orders up to the maximum level when below the reorder point', () => {
  assert.equal(reorderQuantity({ onHand: 40, reorderPoint: 50, maxLevel: 200 }), 160);
});

test('orders nothing at or above the reorder point', () => {
  assert.equal(reorderQuantity({ onHand: 50, reorderPoint: 50, maxLevel: 200 }), 0);
});
```

> **Note:** type stripping only removes type annotations; it does not type-check. Enums, namespaces and parameter properties need extra flags or are not supported. Run `tsc --noEmit` in CI, and compile to JavaScript for production builds as most teams do.

## The process lifecycle: health checks and graceful shutdown — 🔴 P1

A production service is started, health-checked, sent traffic, and eventually stopped, during every deployment, scale-down or node replacement. Handling the stop correctly is the difference between invisible deployments and a burst of failed requests every time you release.

```mermaid
sequenceDiagram
    participant O as Orchestrator (Kubernetes, systemd, ECS)
    participant LB as Load balancer
    participant N as Node.js process
    O->>N: SIGTERM
    N->>N: readiness = false
    LB->>N: GET /health/ready
    N-->>LB: 503: stop routing new requests here
    N->>N: wait a few seconds for routing to update
    N->>N: server.close(): finish in-flight requests
    N->>N: close DB pool, message consumers
    N-->>O: exit(0)
    Note over O,N: If still running after the grace period (30 s by default in Kubernetes), SIGKILL
```

| Endpoint | Question it answers | Fails when |
|---|---|---|
| Liveness (`/health/live`) | Is the process alive, or stuck and in need of a restart? | Only when the process cannot recover. **Do not** check the database here, or a database outage restarts every instance in a loop |
| Readiness (`/health/ready`) | Should this instance receive traffic now? | Starting up, shutting down, or a required dependency is unavailable |

```ts
import http from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';

let ready = false;
const server = http.createServer(app);           // an Express app, or a plain handler

server.listen(3000, () => { ready = true; });

let shuttingDown = false;
async function shutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info({ signal }, 'shutting down');
  ready = false;                                 // readiness probe now returns 503
  setTimeout(() => process.exit(1), 25_000).unref();   // hard limit below the orchestrator's grace period

  await delay(5_000);                            // let load balancers notice before refusing connections
  server.close(async (err) => {                  // stop accepting; callback runs when in-flight requests end
    await pool.end();                            // database connections
    await consumer.close();                      // message queue consumers stop taking new messages
    process.exit(err ? 1 : 0);
  });
  server.closeIdleConnections();                 // idle keep-alive sockets would otherwise hold the server open
}

process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));
```

**Unexpected errors.** Since Node.js 15, an unhandled promise rejection crashes the process, as an uncaught exception always has. That is the right behaviour: after an unknown error the process may be in an inconsistent state. Log the error, exit with a non-zero code, and let the supervisor (Kubernetes, systemd, PM2) start a fresh process. Do not add `process.on('uncaughtException', ...)` handlers that log and carry on.

```ts
process.on('uncaughtException', (err) => {
  logger.fatal({ err }, 'uncaught exception');
  process.exit(1);
});
```

> **In the enterprise:** **validate configuration at start-up** and refuse to start if it is wrong (a missing database URL, an invalid port). A service that fails immediately and visibly during deployment is far better than one that starts and fails on the first real request at 2 a.m. Chapter 16 shows the pattern with Zod.

## Keeping the event loop healthy — 🔴 P1

One request that blocks the event loop for 2 seconds delays **every** request on that process by 2 seconds, including health checks, which can then fail and trigger restarts.

**What blocks the event loop in real code:**

- Synchronous APIs in request handlers: `fs.readFileSync`, `crypto.pbkdf2Sync`, `zlib.gzipSync`.
- `JSON.parse` or `JSON.stringify` of very large payloads (tens of megabytes).
- Sorting or transforming hundreds of thousands of records in memory, instead of in the database.
- Catastrophic regular expressions (ReDoS), shown below.
- CPU-heavy work: PDF or Excel generation, image processing, large report calculations.

**Measure it.** Event-loop delay is one of the most useful Node.js health metrics:

```ts
import { monitorEventLoopDelay } from 'node:perf_hooks';

const histogram = monitorEventLoopDelay({ resolution: 20 });
histogram.enable();
setInterval(() => {
  const p99ms = histogram.percentile(99) / 1e6;          // nanoseconds to milliseconds
  if (p99ms > 100) logger.warn({ p99ms }, 'event loop delay is high');
  metrics.gauge('nodejs_eventloop_delay_p99_ms', p99ms);
  histogram.reset();
}, 10_000).unref();
```

**ReDoS (regular expression denial of service).** A pattern with **nested quantifiers** can take exponential time on input that almost matches:

```ts
const description = /^([A-Za-z0-9]+\s?)*$/;   // vulnerable: (x+)* gives exponentially many ways to split the input
description.test('a'.repeat(26) + '!');        // about 250 ms on a laptop; each extra character doubles it
```

Measured on Node.js 24, 26 characters followed by `!` took about 250 ms and the time doubled with every extra character, so a 40-character input would block the process for over an hour. The fix is a pattern with only one way to match each input:

```ts
const description = /^[A-Za-z0-9]+(?: [A-Za-z0-9]+)*$/;   // words separated by single spaces
description.test('a'.repeat(100_000) + '!');              // well under a millisecond
```

Also limit input length before matching, and use linters (`eslint-plugin-regexp`) that flag vulnerable patterns.

**Offloading CPU work with worker threads.** `worker_threads` run JavaScript in parallel on other cores. Each worker has its own event loop and memory; data is passed by message, or shared through a `SharedArrayBuffer`.

```ts
// stats-worker.ts
import { parentPort, workerData } from 'node:worker_threads';

const readings = new Float64Array(workerData.buffer as SharedArrayBuffer);
let sum = 0;
for (const r of readings) sum += r;
const mean = sum / readings.length;
let sq = 0;
for (const r of readings) sq += (r - mean) ** 2;
const sorted = readings.slice().sort();          // typed arrays sort numerically
const p99 = sorted[Math.floor(sorted.length * 0.99)];
parentPort!.postMessage({ mean, stdDev: Math.sqrt(sq / readings.length), p99 });
```

```ts
// main thread
import { Worker } from 'node:worker_threads';

type Stats = { mean: number; stdDev: number; p99: number };

export function statsInWorker(buffer: SharedArrayBuffer): Promise<Stats> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./stats-worker.ts', import.meta.url), { workerData: { buffer } });
    worker.once('message', resolve);
    worker.once('error', reject);
    worker.once('exit', (code) => { if (code !== 0) reject(new Error(`worker exited with ${code}`)); });
  });
}
```

In a test with 5 million sensor readings, the calculation took about 400 ms in the worker while the main thread's worst event-loop delay stayed around 12 ms. Run in the main thread, every other request would have waited 400 ms. Starting a worker costs tens of milliseconds, so production code uses a **pool** (for example the `piscina` library) rather than a new worker per request. For work that takes many seconds or minutes, use a **job queue** instead (Chapter 41): the HTTP request returns `202 Accepted` with a job ID, and a separate worker process does the job.

## Request context with AsyncLocalStorage — 🔴 P1

You want every log line written while handling a request (in the controller, the service, the repository, even a library) to include the request's correlation ID and user. Passing a `context` argument through every function is noisy. **`AsyncLocalStorage`** carries a value through all the asynchronous work started from one point, like thread-local storage in Java.

```ts
import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';

type RequestContext = { requestId: string; userId?: string };
export const requestContext = new AsyncLocalStorage<RequestContext>();

export function log(level: 'info' | 'warn' | 'error', msg: string, extra: Record<string, unknown> = {}) {
  const ctx = requestContext.getStore();
  console.log(JSON.stringify({
    time: new Date().toISOString(), level, msg,
    requestId: ctx?.requestId, userId: ctx?.userId, ...extra,
  }));
}

// Express middleware: everything after next() runs inside this context
app.use((req, res, next) => {
  const requestId = req.get('X-Correlation-Id') ?? randomUUID();
  res.setHeader('X-Correlation-Id', requestId);
  requestContext.run({ requestId }, next);
});

// Deep in the repository layer, with no request object in sight:
log('info', 'query started', { table: 'stock_movements' });
// {"time":"…","level":"info","msg":"query started","requestId":"req-abc","userId":"u-1042","table":"stock_movements"}
```

The authentication middleware can add the user later (`requestContext.getStore()!.userId = user.id`). Logging libraries integrate with the same mechanism (for example, Pino's `mixin` option), and OpenTelemetry uses it to propagate trace context (Chapter 37).

## Streams in practice: exporting large data — 🔴 P1

Users ask to "export everything to Excel". Loading two million stock movements into an array, building one huge string and sending it can use gigabytes of memory and crash the process. **Streaming** sends rows as they are read, with memory use independent of the export size.

```mermaid
flowchart LR
    DB[("Database cursor<br/>rows in batches")] --> T["Transform<br/>row → CSV line"]
    T --> RES["HTTP response<br/>(socket)"]
    RES -. "backpressure: slow client pauses the cursor" .-> DB
```

```ts
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

type Movement = { id: number; materialId: string; qty: number; postedAt: Date };

// Quote fields that need it, and neutralise spreadsheet formulas (CSV injection)
function csvField(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\n\r]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

async function* toCsv(rows: AsyncIterable<Movement>) {
  yield 'movement_id,material_id,qty,posted_at\n';
  for await (const r of rows) {
    yield `${r.id},${csvField(r.materialId)},${r.qty},${r.postedAt.toISOString()}\n`;
  }
}

app.get('/api/stock-movements/export', async (req, res) => {
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="stock-movements.csv"');
  // movementRepo.stream() wraps a database cursor (for example pg-query-stream) as an async iterable
  await pipeline(Readable.from(toCsv(movementRepo.stream(req.query))), res);
});
```

- `pipeline` connects the streams, propagates **backpressure** (when the client reads slowly, the response buffer fills, the generator pauses, and the database cursor stops fetching), and destroys every stream on error or when the client disconnects, which closes the cursor.
- **CSV injection:** a cell that starts with `=`, `+`, `-` or `@` is treated as a formula by Excel. A material description such as `=HYPERLINK("http://attacker", "Click")` becomes a live link in a finance user's spreadsheet. Prefixing such values with `'` neutralises them.
- Once streaming has started, the status code (`200`) has already been sent. If the database fails halfway, the client receives a truncated file. Log the failure, and consider a final line or row count the client can check. For very large exports, generate the file in a background job and notify the user when it is ready to download.

## Dependencies and the software supply chain — 🔴 P1

A typical Node.js service has hundreds of transitive dependencies, each one code you run with full permissions. In September 2025, attackers phished npm maintainers and published malicious versions of extremely popular packages such as `chalk` and `debug`. Days later, a self-replicating worm ("Shai-Hulud") used stolen npm tokens to publish infected versions of hundreds more packages. Install scripts and compromised updates are the main risk.

**Professional practice:**

- **Commit the lockfile** (`package-lock.json`) and install in CI with `npm ci`, which installs exactly the locked versions and fails if the lockfile and `package.json` disagree.
- Understand ranges: `^4.2.1` accepts 4.x.y ≥ 4.2.1; `~4.2.1` accepts 4.2.y. The lockfile is what actually pins versions.
- Run `npm audit` (or a scanner such as Snyk or OSV-Scanner) in CI, and use Dependabot or Renovate for regular, small, reviewed updates.
- Prefer `npm ci --ignore-scripts` where the build allows it; install scripts are a favourite attack vector.
- Consider a delay before adopting brand-new versions (pnpm's `minimumReleaseAge`, Renovate's `minimumReleaseAge`), since most malicious versions are detected and removed within days.
- Enterprises usually proxy npm through an internal registry (JFrog Artifactory, Sonatype Nexus, Verdaccio) that caches, scans and can block packages.
- Before adding a dependency, ask: is it maintained, how many transitive dependencies does it bring, and could a few lines of code replace it?

| Package manager | Notes |
|---|---|
| npm | Ships with Node.js; the default |
| pnpm | Content-addressed store (fast installs, disk saving), strict `node_modules` that prevents using undeclared dependencies; popular for monorepos |
| Yarn | Classic (v1) is still common in older projects; modern Yarn has Plug'n'Play |
| Bun | A separate runtime with a very fast package manager; check runtime compatibility before using it in production |

## Exercises

1. **[Debug, Medium]** Under load, a Node.js service's health checks time out and Kubernetes restarts its pods. A profile shows most time in `pbkdf2Sync` in the login handler and in `JSON.parse` in an import endpoint that receives 80 MB files. Explain the mechanism that turns these into failed health checks, and fix both.
2. **[Build, Medium]** Implement graceful shutdown for an Express service with a PostgreSQL pool and a message-queue consumer. Demonstrate with `curl` and `kill -TERM` that a slow in-flight request completes during shutdown.
3. **[Build, Medium]** Implement a streaming CSV export with `pipeline` and CSV-injection protection. Show with `process.memoryUsage()` that memory does not grow with the number of rows (use an async generator to simulate 1 million rows).
4. **[Build, Medium]** Using `AsyncLocalStorage`, build a logger that includes `requestId` and `userId` in every line, including lines logged by a repository function that has no access to `req`. Prove that two concurrent requests do not mix their IDs.
5. **[Debug, Hard]** A material-code validator uses `/^([A-Z]+-?)+[0-9]+$/`. A user reports that saving a material with a long invalid code freezes the whole application for minutes. Explain why, demonstrate it with timings, and fix it.
6. **[Design, Medium]** A "generate 2,000 shipping labels as one PDF" feature takes 40 seconds of CPU. Compare running it in the request handler, in a worker thread pool, and in a background job with a queue. Recommend one, describing the API from the user's point of view.

<!-- SOLUTIONS -->

### Exercise 1 — Blocking the event loop

All requests on a Node.js process share one main thread. `pbkdf2Sync` (perhaps 100 ms per login by design) and `JSON.parse` of 80 MB (seconds) run on that thread, so while they run nothing else is processed: not other requests, and not the health-check request. When the probe does not answer within its timeout a few times in a row, Kubernetes concludes the container is dead and restarts it, which moves the load to the remaining pods and can cascade.

**Fixes:**

- Use the asynchronous `crypto.pbkdf2` (or `scrypt`, or an Argon2/bcrypt library), which runs in the libuv thread pool. If logins are very frequent, increase `UV_THREADPOOL_SIZE` moderately (the default is 4).
- Do not parse 80 MB in one go: stream the upload to storage and process it with a streaming parser in a background job, or at least in a worker thread. Also set a request body size limit so a client cannot send an unbounded payload.
- Make the liveness probe trivial, and give it a timeout and failure threshold that tolerate a short delay.

### Exercise 2 — Graceful shutdown with Express

```ts
const server = app.listen(port, () => { health.ready = true; });

async function shutdown(signal: string) {
  if (health.shuttingDown) return;
  health.shuttingDown = true;
  health.ready = false;
  logger.info({ signal }, 'draining');
  setTimeout(() => { logger.error('forced exit'); process.exit(1); }, 25_000).unref();

  await consumer.pause();                       // stop taking new messages; finish current ones
  await delay(5_000);                           // load balancer sees readiness 503
  server.close(async (err) => {
    await consumer.close();
    await pool.end();
    logger.info('shutdown complete');
    process.exit(err ? 1 : 0);
  });
  server.closeIdleConnections();
}
process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));
```

Test: start the server, run `curl localhost:3000/slow` (an endpoint that waits two seconds) and, while it waits, `kill -TERM <pid>`. The curl call still receives `200`, a new curl call afterwards is refused, and the logs show the pool closing before exit. In a test of this pattern, the in-flight request completed and the process exited with code 0. In Kubernetes, keep the sum of the delay and the longest request below `terminationGracePeriodSeconds`.

### Exercise 3 — Streaming export with flat memory

Use the `toCsv` and `csvField` functions from this section with a generator source:

```ts
async function* fakeMovements(count: number) {
  for (let i = 1; i <= count; i++) {
    if (i % 10_000 === 0) await new Promise((r) => setImmediate(r));   // yield to the event loop
    yield { id: i, materialId: `MAT-${i % 1000}`, qty: (i % 7) - 3, postedAt: new Date() };
  }
}

app.get('/export', async (_req, res) => {
  const start = process.memoryUsage().heapUsed;
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  await pipeline(Readable.from(toCsv(fakeMovements(1_000_000))), res);
  console.log('heap growth MB', ((process.memoryUsage().heapUsed - start) / 1e6).toFixed(1));
});
```

Download with `curl -o /dev/null localhost:3000/export`, so the client does not keep the file in memory. In a test of this pattern, the streaming version's heap peaked about 50 MB above its starting point, mostly short-lived garbage awaiting collection, and stayed there with both one million and three million rows. Building the whole 42 MB file as one string first grew the heap by over 300 MB for one million rows, and that figure keeps growing with the export size.

### Exercise 4 — Context-aware logger

Use `requestContext` and `log` from this section. A repository function simply calls `log('info', 'query started')`. To prove isolation, fire two requests concurrently, with different `X-Correlation-Id` headers, at an endpoint that awaits a random delay between log lines:

```ts
await Promise.all([
  fetch('http://localhost:3000/stock', { headers: { 'X-Correlation-Id': 'req-A' } }),
  fetch('http://localhost:3000/stock', { headers: { 'X-Correlation-Id': 'req-B' } }),
]);
```

The interleaved log lines each carry the correct ID, because each request's asynchronous chain carries its own store. A shared module-level variable would have shown the wrong ID on some lines, a classic bug in Node.js services.

### Exercise 5 — ReDoS in a validator

`([A-Z]+-?)+` nests quantifiers and the hyphen is optional, so a run of letters such as `ABCDEFGH…` can be split into groups in exponentially many ways. When the input fails at the end (for example, letters with no trailing digits), the engine tries every split before giving up. Timing `'A'.repeat(n) + '!'` for increasing *n* shows the time roughly doubling per character, as in this section's example.

**Fix:** make each part unambiguous: groups of letters separated by **required** hyphens, then digits:

```ts
const materialCode = /^[A-Z]+(?:-[A-Z]+)*-?[0-9]+$/;
```

Check the length first (`code.length <= 40`), add `eslint-plugin-regexp` to CI, and validate in the database schema as well (a `CHECK` constraint or column length).

### Exercise 6 — Label generation design

| Option | Assessment |
|---|---|
| In the request handler | Blocks the event loop for 40 s: every user of that instance waits, and health checks fail. Never acceptable |
| Worker thread pool | Keeps the event loop free, but the HTTP request still takes 40 s and may hit proxy timeouts (often 30–60 s); a restart loses the work; concurrency is limited by the pool |
| **Background job with a queue** | Recommended. Durable, retryable, can run on separate worker instances, and users get feedback |

**API from the user's point of view:** `POST /api/label-batches` with the shipment IDs returns `202 Accepted` with `{ "jobId": "…", "status": "queued" }` and a `Location: /api/label-batches/{jobId}` header. The UI shows progress by polling that URL or through server-sent events (Chapter 14). When the job is done, the resource contains a download link to the stored PDF, and the user can also get a notification. The job must be idempotent (Chapter 41), so a retry after a crash does not produce two sets of labels.
