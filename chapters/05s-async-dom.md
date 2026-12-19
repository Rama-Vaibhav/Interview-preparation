## Async patterns in professional code — 🔴 P1

Knowing how promises work is the start. Production code also needs to answer: how many requests run at once, what happens when one is slow, what happens when one fails, and how work is cancelled when the user moves on. These patterns appear in frontends and backends alike.

### Timeouts and cancellation with `AbortController`

A request without a timeout can hang for minutes and hold resources. `AbortController` cancels `fetch` and many Node.js APIs.

```js
async function fetchWithTimeout(url, { timeoutMs = 8000, signal, ...init } = {}) {
  const timeout = AbortSignal.timeout(timeoutMs);
  // Abort on whichever comes first: the timeout or the caller's own signal
  const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;
  const res = await fetch(url, { ...init, signal: combined });
  if (!res.ok) throw new Error(`HTTP ${res.status} ${res.statusText} for ${url}`);
  return res.json();
}
```

When aborted, `fetch` rejects with a `DOMException` whose `name` is `'AbortError'` (or `'TimeoutError'` for `AbortSignal.timeout`). Handle that case separately: a cancelled request is usually not an error worth showing the user.

### Retries with exponential backoff and jitter

Transient failures (a dropped connection, a `503`, a `429 Too Many Requests`) often succeed when retried. Retrying immediately and in lockstep makes overload worse, so the delay grows exponentially and is randomised (**jitter**).

```js
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function retry(fn, { retries = 3, baseMs = 200, maxMs = 5000, isRetryable = () => true } = {}) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await fn(attempt);
    } catch (err) {
      if (attempt >= retries || !isRetryable(err)) throw err;
      const cap = Math.min(maxMs, baseMs * 2 ** attempt);
      await sleep(Math.random() * cap);              // "full jitter"
    }
  }
}
```

**Only retry what is safe to retry.** `GET` is idempotent and safe. A `POST` that creates a purchase order is not: if the first attempt reached the server but the response was lost, a retry creates a duplicate. Make such operations idempotent first, for example with an idempotency key (Chapter 25), or do not retry them automatically.

> **Production failure:** a nightly integration retried every failed call to an ERP system three times with no delay. When the ERP was slow, every call timed out and was retried, quadrupling the load and turning a slowdown into an outage. The fix combined backoff with jitter, a cap on total attempts, and a circuit breaker that pauses calls after repeated failures (Chapter 43).

### Limiting concurrency

`Promise.all(items.map(callApi))` starts every request at once. With 5,000 items, that floods the server, exhausts sockets or hits rate limits. Run them with a **concurrency limit** instead:

```js
export async function mapLimit(items, limit, fn) {
  const results = new Array(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const i = next++;                       // safe: JavaScript runs this line without interruption
      results[i] = await fn(items[i], i);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;                             // same order as the input
}

// Sync 2,000 material masters, 8 at a time
const synced = await mapLimit(materialIds, 8, (id) => syncMaterial(id));
```

`next++` cannot race between workers because JavaScript runs on one thread and only switches between async functions at an `await`.

### Partial failure: `allSettled` instead of `all`

`Promise.all` rejects as soon as one promise rejects, and you lose the other results. For batch work where each item is independent, collect everything and report the failures:

```js
const results = await Promise.allSettled(orders.map(postToErp));
const failed = results
  .map((r, i) => ({ r, order: orders[i] }))
  .filter(({ r }) => r.status === 'rejected');
logger.warn({ failed: failed.length, total: orders.length }, 'ERP posting finished with failures');
```

### Consuming paginated APIs with async generators

Async generators let callers iterate over all pages as if they were one stream, while fetching lazily.

```js
async function* allPages(baseUrl, pageSize = 100) {
  for (let page = 1; ; page++) {
    const { items, total } = await fetchWithTimeout(`${baseUrl}?page=${page}&pageSize=${pageSize}`);
    yield* items;
    if (page * pageSize >= total || items.length === 0) return;
  }
}

for await (const employee of allPages('/api/employees')) {
  process(employee);          // pages are fetched only as the loop needs them
}
```

### Unhandled rejections

A promise that rejects with no handler is an **unhandled rejection**. Since Node.js 15, an unhandled rejection crashes the process by default; in browsers it logs an error and the failure is silently lost. Common causes:

- Calling an async function without `await` or `.catch` ("fire and forget").
- `array.forEach(async (x) => …)`: `forEach` ignores the returned promises, so errors and timing are both lost.
- Creating a promise early and awaiting it later, after an `await` on something else that threw.

```js
// Wrong: errors vanish and the function returns before the work is done
items.forEach(async (item) => { await save(item); });

// Right, sequential
for (const item of items) await save(item);

// Right, parallel (when safe), with a limit if the list can be large
await mapLimit(items, 5, save);
```

> **Professional note:** register process-level handlers (`process.on('unhandledRejection', …)`) and a global browser handler (`window.addEventListener('unhandledrejection', …)`) that **log and report**, but treat them as a safety net. Each unhandled rejection is a bug to fix at its source.

### When to move work off the main thread

Promises do not make CPU work parallel; they only stop *waiting* from blocking. Parsing a 50 MB CSV, generating a PDF or hashing many passwords still blocks the single JavaScript thread. Use a **Web Worker** in the browser and a **worker thread**, a job queue or a separate service in Node.js (Chapter 15).

## Exercises

1. **[Concept, Easy]** Predict the exact output order and explain it in terms of the call stack, the microtask queue and the task queue:
   ```js
   console.log('A');
   setTimeout(() => console.log('B'), 0);
   Promise.resolve().then(() => console.log('C')).then(() => console.log('D'));
   queueMicrotask(() => console.log('E'));
   (async () => { console.log('F'); await null; console.log('G'); })();
   console.log('H');
   ```
2. **[Debug, Easy]** `saveAll` returns before any row is saved, and a failed save never reaches the caller. Explain why and fix it twice: sequentially, and in parallel with a limit of 4.
   ```js
   async function saveAll(rows) {
     rows.forEach(async (row) => { await db.insert(row); });
     return 'done';
   }
   ```
3. **[Build, Medium]** Write `fetchWithRetry(url, options)` that retries only on network errors, `429` and `5xx`, honours a `Retry-After` header given in seconds, uses exponential backoff with jitter otherwise, and never retries `4xx` other than `429`.
4. **[Build, Medium]** Build a search box (plain DOM, no framework) that debounces input by 300 ms, cancels the previous request when a new one starts, ignores out-of-order responses, and shows "Searching…", results, "No results" or an error.
5. **[Build, Hard]** Implement `promisePool(tasks, limit)` where `tasks` are functions returning promises. It resolves to an array of `{ status, value | reason }` in input order (like `allSettled`), never has more than `limit` tasks running, and supports an `AbortSignal` that stops starting new tasks.
6. **[Concept, Medium]** A page freezes for two seconds when a user uploads a spreadsheet, although all the code uses `async`/`await`. Explain why `async` did not help, and describe two fixes.

<!-- SOLUTIONS -->

### Exercise 1 — Ordering

Output: `A F H C E G D B`.

1. Synchronous code runs first: `A`; the async function runs synchronously up to its first `await`, printing `F`; then `H`.
2. Microtasks queued during that run, in order: the `.then` printing `C`, the `queueMicrotask` printing `E`, and the continuation after `await null` printing `G`.
3. Running `C`'s callback queues the next `.then` (printing `D`) as a new microtask, which runs after the ones already queued.
4. The microtask queue is now empty, so the event loop takes the next task: the timer callback printing `B`.

### Exercise 2 — `forEach` with async callbacks

`forEach` calls each async callback and discards the returned promise. It does not wait, so `saveAll` returns `'done'` immediately, and rejections become unhandled rejections instead of reaching the caller.

```js
// Sequential: simplest, preserves order, slowest
async function saveAll(rows) {
  for (const row of rows) await db.insert(row);
  return 'done';
}

// Parallel with a limit (mapLimit from this section), errors propagate to the caller
async function saveAllFast(rows) {
  await mapLimit(rows, 4, (row) => db.insert(row));
  return 'done';
}
```

If the rows must be saved all-or-nothing, neither version is enough: use a database transaction or a single bulk insert.

### Exercise 3 — Retry that respects the server

```js
class HttpError extends Error {
  constructor(res) { super(`HTTP ${res.status}`); this.status = res.status; this.headers = res.headers; }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function fetchWithRetry(url, { retries = 4, baseMs = 300, maxMs = 10_000, ...init } = {}) {
  for (let attempt = 0; ; attempt++) {
    let res;
    try {
      res = await fetch(url, init);
    } catch (networkErr) {                              // DNS failure, reset connection, etc.
      if (attempt >= retries || init.signal?.aborted) throw networkErr;
      await sleep(Math.random() * Math.min(maxMs, baseMs * 2 ** attempt));
      continue;
    }
    if (res.ok) return res;
    const retryable = res.status === 429 || res.status >= 500;
    if (!retryable || attempt >= retries) throw new HttpError(res);
    const retryAfter = Number(res.headers.get('retry-after'));
    const delay = Number.isFinite(retryAfter) && retryAfter > 0
      ? retryAfter * 1000
      : Math.random() * Math.min(maxMs, baseMs * 2 ** attempt);
    await sleep(Math.min(delay, maxMs));
  }
}
```

`Retry-After` can also be an HTTP date; a complete implementation parses that form too. Remember the caveat from the section: only use automatic retries for idempotent requests.

### Exercise 4 — Debounced, cancellable search

```js
const input = document.querySelector('#search');
const status = document.querySelector('#status');
const list = document.querySelector('#results');
let controller = null;
let timer = null;

input.addEventListener('input', () => {
  clearTimeout(timer);
  timer = setTimeout(() => search(input.value.trim()), 300);
});

async function search(q) {
  controller?.abort();                       // cancel the previous request
  if (!q) { list.replaceChildren(); status.textContent = ''; return; }
  const mine = (controller = new AbortController());
  status.textContent = 'Searching…';
  try {
    const res = await fetch(`/api/materials?q=${encodeURIComponent(q)}`, { signal: mine.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const items = await res.json();
    if (mine !== controller) return;         // a newer search started: ignore this response
    list.replaceChildren(...items.map((it) => Object.assign(document.createElement('li'), { textContent: it.name })));
    status.textContent = items.length ? '' : 'No results';
  } catch (err) {
    if (err.name === 'AbortError') return;   // expected when a newer search replaces this one
    status.textContent = 'Search failed. Please try again.';
  }
}
```

Points a reviewer checks: the query is URL-encoded; results are inserted with `textContent`, not `innerHTML`, so a material name cannot inject HTML; aborts are not shown as errors; and the `mine !== controller` check prevents a slow old response from overwriting a newer one.

### Exercise 5 — Promise pool

```js
export function promisePool(tasks, limit, { signal } = {}) {
  return new Promise((resolve) => {
    const results = new Array(tasks.length);
    let started = 0, finished = 0;
    if (tasks.length === 0) return resolve(results);

    const launch = () => {
      if (signal?.aborted) {                        // mark never-started tasks as skipped
        for (let i = started; i < tasks.length; i++) {
          results[i] = { status: 'rejected', reason: new Error('aborted before start') };
        }
        finished += tasks.length - started;
        started = tasks.length;
        if (finished === tasks.length) resolve(results);
        return;
      }
      const i = started++;
      Promise.resolve()
        .then(() => tasks[i]())
        .then((value) => { results[i] = { status: 'fulfilled', value }; },
              (reason) => { results[i] = { status: 'rejected', reason }; })
        .finally(() => {
          finished++;
          if (finished === tasks.length) resolve(results);
          else if (started < tasks.length) launch();
        });
    };
    for (let k = 0; k < Math.min(limit, tasks.length); k++) launch();
  });
}
```

`Promise.resolve().then(() => tasks[i]())` turns a task that throws synchronously into a rejected promise, so one badly written task cannot break the pool.

### Exercise 6 — The freezing upload

`async` and `await` only help while the code is **waiting** for something such as the network or the disk. Parsing a large spreadsheet is CPU work that runs on the single main thread, and the browser cannot paint or respond to input until it finishes.

Fixes:

1. Move parsing into a **Web Worker**, posting the file to it and receiving the parsed rows back; the main thread stays responsive.
2. Parse **incrementally in chunks**, yielding between chunks (`await scheduler.yield()` where supported, or `setTimeout(0)`), and show progress.
3. Better still for large files: **upload the file and parse it on the server** in a background job, then notify the user when it is done. This also allows validation and an audit trail of imports, which enterprise systems usually require.
