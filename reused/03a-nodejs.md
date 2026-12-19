# Module 3A · Node.js

> Must-know: **what Node is + architecture**, **event loop phases**, **non-blocking I/O**, **"how does Node handle 1,000 concurrent requests?"**, **blocking the event loop**. Then streams, EventEmitter, workers vs child processes, CJS vs ESM.

---

## 7.1 What is Node.js? Architecture — 🔴 P1

### Visual: Node.js architecture

```mermaid
flowchart TB
    APP["Your JavaScript code<br/>(Express app, scripts)"]
    subgraph NodeCore["Node.js"]
        JSAPI["Node core JS libraries<br/>fs, http, net, crypto, stream, events, path"]
        BIND["C++ bindings<br/>(bridge JS ↔ native)"]
        V8["V8 engine<br/>parses, JIT-compiles & runs JS<br/>heap + garbage collector"]
        LIBUV["libuv (C library)<br/>• EVENT LOOP<br/>• async network I/O via OS (epoll / kqueue / IOCP)<br/>• THREAD POOL (default 4) for fs, dns.lookup, crypto, zlib"]
        OTHER["Other deps: llhttp (HTTP parser),<br/>OpenSSL, zlib, c-ares"]
    end
    OS["Operating System<br/>sockets, files, timers"]
    APP --> JSAPI --> BIND
    BIND --> V8
    BIND --> LIBUV
    BIND --> OTHER
    LIBUV --> OS
```

**Node.js** is a **JavaScript runtime** built on **Chrome's V8 engine** and **libuv**, designed for building **scalable network applications** with an **event-driven, non-blocking I/O** model. It's not a language and not a framework.

| Component | Role |
|---|---|
| **V8** | Google's JS engine: parses JS, compiles it to machine code with JIT (Ignition interpreter → TurboFan/Maglev optimizing compilers), manages heap + GC |
| **libuv** | Cross-platform C library providing the **event loop**, async I/O (using OS mechanisms: epoll on Linux, kqueue on macOS, IOCP on Windows), and a **thread pool** for operations the OS can't do asynchronously |
| **Bindings** | C++ glue exposing native functionality to JS |
| **Core modules** | `http`, `fs`, `crypto`, `stream`, `events`, `path`, `os`… |

**Why Node was created (2009, Ryan Dahl):** traditional servers (Apache) used **one thread per connection**. Threads cost memory (~MBs of stack each) and context-switching time, and they spend most of their life **waiting** for I/O. Node's idea: one thread runs JS, and **never waits**; I/O is delegated and completion is signalled by events.

| Good fit ✅ | Poor fit ❌ |
|---|---|
| REST/GraphQL APIs, BFFs, real-time apps (chat, notifications via WebSockets), streaming, proxies/gateways, microservices, CLIs, SSR | CPU-heavy work on the main thread: video encoding, image processing, ML inference, big sorts/crypto (unless offloaded to worker threads/services) |

### 🗣️ What to say
**30 sec:** "Node.js is a JavaScript runtime built on Chrome's V8 engine and the libuv library. V8 executes JavaScript, and libuv provides the event loop and asynchronous I/O. Your JavaScript runs on a single main thread, but I/O like network and file operations is non-blocking, so one Node process can handle many concurrent connections efficiently. That makes it great for I/O-heavy APIs and real-time apps, but not for CPU-heavy work on the main thread."

**60 sec:** "Architecturally it has three layers: my JS code and Node's core modules like http and fs; C++ bindings; and native libraries: V8 for execution and libuv for the event loop, OS-level async networking through epoll or kqueue, and a small thread pool, four threads by default, for things the OS can't do asynchronously, like file system calls, DNS lookup, and some crypto. The design came from the observation that servers spend most of their time waiting on I/O, so instead of a thread per connection, Node uses one thread that never waits and reacts to completion events."

**Deep dive:** Cover the JIT pipeline (Ignition bytecode → Maglev/TurboFan optimized code; deoptimization when types change, hence "keep object shapes consistent"), V8 heap limits (`--max-old-space-size`), and that Node bundles llhttp for HTTP parsing and OpenSSL for TLS. Modern Node (22/24 LTS) has built-in `fetch`, test runner, `--watch`, `--env-file`, and native TypeScript type-stripping.

---

## 7.2 Event-Driven Architecture & Non-Blocking I/O — 🔴 P1

### Blocking vs non-blocking

```js
const fs = require('node:fs');

// ❌ BLOCKING (synchronous): the whole process waits; no other request is served meanwhile
const data = fs.readFileSync('/big/file.json', 'utf8');

// ✅ NON-BLOCKING: register interest, return immediately, callback/promise later
fs.readFile('/big/file.json', 'utf8', (err, data) => { /* runs later */ });
const data2 = await fs.promises.readFile('/big/file.json', 'utf8'); // await pauses only this async fn
```

| | Blocking | Non-blocking |
|---|---|---|
| Thread during I/O | Waits idle | Free to run other callbacks |
| API style | `readFileSync`, `execSync`, `crypto.pbkdf2Sync` | callbacks / promises / streams |
| OK to use | Startup code (loading config), CLI scripts | Anything in a request path |

**Event-driven:** the program's flow is determined by **events** (request arrived, data chunk received, file read finished, timer expired). You register handlers; the event loop dispatches them. Core abstraction: `EventEmitter` (§7.8). `http.Server` emits `'request'`, streams emit `'data'`/`'end'`.

---

## 7.3 The Node.js Event Loop (libuv phases) — 🔴 P1

### Visual: one "tick" of the Node event loop

```mermaid
flowchart TB
    START(["Start: run main script synchronously"]) --> MT0["process.nextTick queue → Promise microtasks"]
    MT0 --> T["① TIMERS<br/>expired setTimeout / setInterval callbacks"]
    T --> PC["② PENDING CALLBACKS<br/>some deferred system I/O errors (e.g., TCP)"]
    PC --> IP["③ IDLE / PREPARE (internal)"]
    IP --> P["④ POLL<br/>retrieve new I/O events, run I/O callbacks<br/>(network data, fs results).<br/>If nothing to do: WAIT here for I/O<br/>(up to the next timer's deadline)"]
    P --> C["⑤ CHECK<br/>setImmediate callbacks"]
    C --> CL["⑥ CLOSE CALLBACKS<br/>socket.on('close')"]
    CL --> ALIVE{"Any pending timers,<br/>I/O, handles?"}
    ALIVE -->|yes| T
    ALIVE -->|no| EXIT(["Process exits"])
    NOTE["⚡ Between EVERY callback in every phase:<br/>1) drain process.nextTick queue<br/>2) drain Promise microtask queue"] -.-> P
```

### Priority order

| Priority | Queue | API |
|---|---|---|
| 1 (highest) | nextTick queue | `process.nextTick(fn)` |
| 2 | Microtask queue | Promise `.then`, `await` continuation, `queueMicrotask` |
| 3 | Timers phase | `setTimeout`, `setInterval` |
| 4 | Poll phase | I/O callbacks |
| 5 | Check phase | `setImmediate` |
| 6 | Close callbacks | `'close'` events |

```js
setTimeout(() => console.log('timeout'), 0);
setImmediate(() => console.log('immediate'));
process.nextTick(() => console.log('nextTick'));
Promise.resolve().then(() => console.log('promise'));
console.log('sync');

// Output: sync → nextTick → promise → (timeout / immediate: ORDER NOT GUARANTEED in main module,
//          depends on whether 1ms elapsed before the loop started)

require('node:fs').readFile(__filename, () => {
  setTimeout(() => console.log('timeout'), 0);
  setImmediate(() => console.log('immediate'));
});
// Inside an I/O callback: ALWAYS immediate → timeout (poll → check comes before next timers phase)
```

| | `process.nextTick` | `setImmediate` | `setTimeout(fn, 0)` |
|---|---|---|---|
| Runs | Right after current operation, before promises | Check phase (after poll) | Timers phase (≥1 ms) |
| Danger | Recursive nextTick **starves** I/O | — | — |
| Use | Emit events after constructor returns; normalize sync/async API behaviour | "Run after I/O of this tick" | Delay |

### 🗣️ What to say
**30 sec:** "Node's event loop, implemented by libuv, runs in phases: timers for setTimeout and setInterval, pending callbacks, poll where it waits for and processes I/O events, check for setImmediate, and close callbacks. Between every callback, Node drains the `process.nextTick` queue and then the promise microtask queue. So the priority is: synchronous code, nextTick, promises, then timers, I/O, and immediates by phase."

**60 sec:** Add: "The poll phase is where Node spends idle time: if there's no work, it blocks there waiting for I/O, but only until the nearest timer is due. A subtle point: `setTimeout 0` versus `setImmediate` in the main module is non-deterministic, but inside an I/O callback, immediate always runs first because check comes right after poll. And recursive `process.nextTick` can starve the event loop, since it runs before anything else."

**Deep dive:** Differences from the browser: no rendering step; nextTick queue; phases. Since Node 11, microtasks run between *each* timer/immediate callback (matching browser behaviour), whereas older Node ran them between phases.

---

## 7.4 libuv & the Thread Pool — 🟡 P2

```mermaid
flowchart LR
    JS["Main JS thread<br/>(event loop)"] -->|"fs.readFile, crypto.pbkdf2,<br/>dns.lookup, zlib.gzip"| TP["libuv THREAD POOL<br/>4 threads by default<br/>(UV_THREADPOOL_SIZE, max 1024)"]
    TP -->|"done → queue callback"| JS
    JS -->|"TCP/HTTP sockets,<br/>DB connections"| OSK["OS kernel async I/O<br/>epoll / kqueue / IOCP<br/>(NO thread pool needed)"]
    OSK -->|"readiness events"| JS
```

| Uses the **thread pool** | Uses **OS async** (no pool threads) |
|---|---|
| Most `fs` operations | Network sockets: HTTP, TCP, DB drivers, Redis |
| `dns.lookup` (used by `http.get('host')` by default) | `dns.resolve*` (c-ares) |
| `crypto.pbkdf2`, `scrypt`, `randomBytes`, `generateKeyPair` (async versions) | Timers (managed by the loop itself) |
| `zlib` async compression | Pipes, signals |
| Native addons like `bcrypt` (async API) | |

**Practical consequence:** with 4 threads, the 5th concurrent `pbkdf2`/bcrypt hash **waits**. A login endpoint under load can bottleneck on the pool. Options: increase `UV_THREADPOOL_SIZE` (set before the pool is first used), offload, or scale out. Also: `bcryptjs` (pure JS) runs **on the main thread** and blocks the loop, while `bcrypt` (native) uses the pool.

🗣️ **Say:** "libuv is the C library behind Node's event loop. Network I/O uses the operating system's async notification mechanisms like epoll, so it doesn't need extra threads. But some operations have no good async OS API: file system calls, DNS lookup via getaddrinfo, CPU-heavy crypto like pbkdf2 and scrypt, and zlib. Those run on libuv's thread pool, which has four threads by default. So 'Node is single-threaded' really means my JavaScript runs on one thread; Node itself uses several."

---

## 7.5 How Node.js Handles 1,000 Simultaneous Requests — 🔴 P1 (asked very often)

### Visual

```mermaid
sequenceDiagram
    participant C1 as Client 1..1000
    participant OS as OS kernel (epoll)
    participant EL as Event Loop (1 JS thread)
    participant DB as PostgreSQL (via pool of 20 connections)
    C1->>OS: 1000 TCP connections + HTTP requests
    OS-->>EL: sockets readable (batch of events)
    loop for each ready socket (microseconds of CPU each)
        EL->>EL: parse HTTP, run middleware, route handler
        EL->>DB: send query over a pooled socket (non-blocking)
        Note over EL: does NOT wait, picks up the next request
    end
    DB-->>OS: query results arrive on sockets
    OS-->>EL: DB sockets readable
    loop for each result
        EL->>EL: resume handler (await continues), serialize JSON
        EL->>OS: write response to client socket (non-blocking)
    end
    OS-->>C1: responses delivered
```

### The explanation, step by step
1. **Accepting connections:** the OS kernel accepts TCP connections and buffers incoming data. libuv registers all those sockets with **epoll/kqueue**, one syscall to ask "which of these 1,000 sockets has data?"
2. **Dispatching:** in the **poll phase**, the event loop gets a batch of ready sockets and runs the JS callback for each: parse the request, run Express middleware, call the handler.
3. **I/O is delegated, not waited on:** the handler sends a DB query over a socket and `await`s. `await` **suspends that handler** and returns control to the event loop, which immediately processes the next request. **No thread sits waiting** on the DB.
4. **Completion:** when the DB replies, the socket becomes readable → event → the handler resumes (microtask) → builds JSON → writes the response (non-blocking write).
5. **Why it's fast:** each request typically needs only **microseconds to a few milliseconds of CPU**; the rest (tens to hundreds of ms) is **waiting on I/O**, which costs Node nothing. One thread can interleave thousands of requests.

### Thread-per-request vs event loop

| | Thread-per-request (classic Apache/servlet) | Node event loop |
|---|---|---|
| 1,000 concurrent requests | ~1,000 threads (each ~1 MB stack) + context switching | 1 JS thread + small thread pool |
| Waiting on I/O | Thread blocked, idle | Nothing blocked |
| CPU-heavy request | Only that thread busy | **Blocks every other request** ⚠️ |
| Programming model | Simple sequential blocking code | Async (callbacks/promises/await) |

> Modern JVMs (virtual threads) and Go (goroutines) also solve this differently, so don't claim Node is the only way.

### The limits (what makes the answer senior)
- **CPU-bound work blocks everything:** a 200 ms synchronous JSON parse/regex/hash on one request delays all 999 others. Fix: worker threads, job queues, or a separate service.
- **Single process uses one CPU core** for JS. Scale across cores with **cluster/PM2** or (more commonly today) **multiple containers** behind a load balancer.
- **Downstream limits:** the DB connection pool (e.g. 20) is the real concurrency cap; requests beyond it queue for a connection. Tune pool size and add caching.
- **Memory:** each in-flight request holds its objects; huge payloads → stream them.
- **Thread-pool saturation** for fs/crypto (§7.4).

### 🗣️ What to say
**30 sec:** "Node handles concurrency through non-blocking I/O, not parallel threads. When 1,000 requests arrive, the OS notifies libuv which sockets are ready, and the event loop runs each request's JavaScript briefly. When a handler hits I/O, like a database query, it sends the query and yields, so the loop moves on to the next request. When results come back, the handler resumes. Since most of a request's time is waiting on I/O, a single thread can interleave thousands of requests."

**60 sec:** "Compared to thread-per-request servers, there's no thread sitting idle per connection, so memory and context-switching overhead is tiny. The trade-off is that CPU-heavy work blocks everyone: if one request does a 200 ms synchronous computation, all others wait. So I keep handlers I/O-bound, offload CPU work to worker threads or a background queue, and run one process per core, typically as multiple containers behind a load balancer. The practical bottleneck is usually downstream, like the database connection pool, rather than Node itself."

**Deep dive:** Walk through the sequence diagram: epoll, poll phase, llhttp parsing, await suspension as a promise reaction, socket writes with backpressure; mention measuring event-loop lag (`perf_hooks.monitorEventLoopDelay`) to detect blocking, and that `UV_THREADPOOL_SIZE` matters if the workload is fs/crypto heavy.

### ↪️ Follow-ups
- **Q: Is Node single-threaded?** JS execution is on one main thread; Node uses additional threads (libuv pool, V8 GC/compiler threads), and you can create worker threads.
- **Q: How do you detect a blocked event loop?** Event loop delay metrics (`monitorEventLoopDelay`), APM tools, `--cpu-prof`, clinic.js; symptoms: p99 latency spikes for all endpoints at once.
- **Q: How to use all CPU cores?** `cluster` module / PM2 cluster mode (multiple processes sharing a port), or run N containers/pods behind a load balancer (preferred in Kubernetes/ECS).

---

## 7.6 Worker Threads vs Child Processes vs Cluster — 🟡 P2

```mermaid
flowchart TB
    subgraph P["One Node process"]
        MT["Main thread (event loop)"]
        W1["Worker thread 1<br/>own V8 isolate + event loop"]
        W2["Worker thread 2"]
        MT <-->|"postMessage / SharedArrayBuffer"| W1
        MT <--> W2
    end
    subgraph CP["Child processes"]
        PP["Parent process"] -->|"spawn / exec / fork (IPC)"| C1["Separate process<br/>(own memory; can be any program: ffmpeg, python)"]
    end
    subgraph CL["Cluster"]
        PR["Primary"] --> CW1["Worker process 1 (:3000)"]
        PR --> CW2["Worker process 2 (:3000)"]
        PR --> CW3["Worker process N = CPU cores"]
    end
```

| | **Worker threads** | **Child process** | **Cluster** |
|---|---|---|---|
| What | Threads in the same process | Separate OS process | Multiple Node processes sharing a server port |
| Memory | Own heap, can share memory (`SharedArrayBuffer`) | Fully separate | Fully separate |
| Communication | `postMessage` (structured clone), fast | IPC/stdio, slower | IPC |
| Startup cost | Lower | Higher | Higher |
| Use for | **CPU-heavy JS**: image resize, PDF generation, parsing big files, hashing | Run **external programs** (`ffmpeg`, `git`, Python scripts), isolation | Use **all CPU cores** for an HTTP server |

```js
// Worker thread: offload CPU work (use a pool like Piscina in production)
const { Worker } = require('node:worker_threads');
function runReport(data) {
  return new Promise((resolve, reject) => {
    const worker = new Worker('./report-worker.js', { workerData: data });
    worker.once('message', resolve);
    worker.once('error', reject);
  });
}
// report-worker.js
const { parentPort, workerData } = require('node:worker_threads');
parentPort.postMessage(heavyComputation(workerData));

// Child process variants
const { spawn, exec, execFile, fork } = require('node:child_process');
spawn('ffmpeg', ['-i', 'in.mp4', 'out.webm']);   // streams stdout/stderr: big outputs, long-running
execFile('git', ['rev-parse', 'HEAD'], cb);      // buffered output, NO shell → safer
exec('ls -la', cb);                              // runs in a SHELL: ⚠️ command injection if user input
fork('./child.js');                              // Node child with built-in IPC channel
```

🗣️ **Say:** "Worker threads run JavaScript in parallel inside the same process, each with its own V8 isolate and event loop. I'd use them for CPU-heavy tasks like image processing or report generation so the main event loop stays responsive. Child processes run separate programs, like ffmpeg or a Python script, with full isolation. Cluster forks multiple copies of the server to use all CPU cores, though in containerized deployments I'd usually run one process per container and scale containers instead. And I never pass user input to `exec`, because it runs in a shell."

---

## 7.7 Streams & Buffers — 🟡 P2

### Visual: streaming vs buffering a 2 GB file

```mermaid
flowchart LR
    subgraph Buffered["❌ readFile then send"]
        F1["2 GB file"] -->|"load ALL into memory"| M1["2 GB RAM 💥"] --> R1["response"]
    end
    subgraph Streamed["✅ stream.pipeline"]
        F2["2 GB file"] -->|"64 KB chunks"| T2["transform (gzip)"] -->|"chunks"| R2["response"]
        R2 -.->|"BACKPRESSURE: slow client → pause reading"| F2
    end
```

**Buffer:** a fixed-size chunk of **raw binary memory** (outside the V8 heap), Node's way to handle bytes (files, network packets, images). `Buffer.from('hello')` → `<Buffer 68 65 6c 6c 6f>`.

**Stream:** an abstraction for processing data **piece by piece** (chunks) as it arrives, instead of loading it all into memory.

| Type | Example |
|---|---|
| **Readable** | `fs.createReadStream`, HTTP request (`req`) on the server, `process.stdin` |
| **Writable** | `fs.createWriteStream`, HTTP response (`res`), `process.stdout` |
| **Duplex** | TCP socket (read + write independently) |
| **Transform** | `zlib.createGzip()`, CSV parser, encryption (output computed from input) |

**Backpressure:** when the destination is slower than the source (slow client), `write()` returns `false`; the source must pause until `'drain'`. `pipeline()` handles this automatically, plus error propagation and cleanup.

```js
const { pipeline } = require('node:stream/promises');
const fs = require('node:fs');
const zlib = require('node:zlib');

// Download a large CSV export, gzipped, with constant memory usage
app.get('/api/orders/export', async (req, res, next) => {
  res.setHeader('Content-Type', 'text/csv');
  res.setHeader('Content-Encoding', 'gzip');
  try {
    await pipeline(fs.createReadStream('/data/orders.csv'), zlib.createGzip(), res);
  } catch (err) { next(err); }   // handles client disconnects / read errors, destroys streams
});
```

🗣️ **30 sec:** "Buffers hold raw binary data, and streams let me process data in chunks as it flows instead of loading everything into memory. There are readable, writable, duplex, and transform streams. HTTP requests and responses are streams too. I use them for large files, exports, uploads, and proxies so memory stays constant regardless of size."

🗣️ **60 sec:** Add backpressure ("if the consumer is slower, the producer must pause, otherwise buffers grow unbounded") and `stream.pipeline`, which wires up backpressure, error handling, and cleanup; raw `.pipe()` doesn't propagate errors.

---

## 7.8 EventEmitter — 🟡 P2

```js
const EventEmitter = require('node:events');

class OrderService extends EventEmitter {
  async placeOrder(order) {
    const saved = await db.orders.insert(order);
    this.emit('order:placed', saved);       // notify listeners; doesn't know who they are
    return saved;
  }
}

const orders = new OrderService();
orders.on('order:placed', (o) => emailService.sendConfirmation(o));   // decoupled side effects
orders.on('order:placed', (o) => analytics.track('purchase', o));
orders.once('order:placed', () => console.log('first order today!'));
orders.on('error', (err) => logger.error(err));  // ⚠️ unhandled 'error' event crashes the process
```

Facts:
- `emit` calls listeners **synchronously**, in registration order. A slow listener blocks the emitter.
- Emitting `'error'` with no listener **throws** (crashes).
- Default warning at >10 listeners per event (possible leak) → `setMaxListeners`.
- Remove listeners (`off`) to avoid leaks.
- Core APIs built on it: `http.Server`, streams, `process`, sockets.

🗣️ **Say:** "EventEmitter is Node's implementation of the observer pattern: objects emit named events and listeners subscribe with `on` or `once`. HTTP servers, streams, and sockets are all EventEmitters. Listeners run synchronously in order, so heavy listeners should defer work, and an `'error'` event without a listener crashes the process. For in-process decoupling it's great, but for side effects that must be reliable, like sending an order email, I'd use a durable queue instead, because in-memory events are lost if the process crashes."

---

## 7.9 npm and `package.json` — 🟡 P2

```json
{
  "name": "shop-api",
  "version": "1.4.2",
  "type": "module",
  "main": "src/server.js",
  "engines": { "node": ">=22" },
  "scripts": {
    "dev": "node --watch --env-file=.env src/server.js",
    "start": "node src/server.js",
    "test": "node --test",
    "lint": "eslint ."
  },
  "dependencies":    { "express": "^5.1.0", "pg": "^8.13.0", "zod": "^3.24.0" },
  "devDependencies": { "eslint": "^9.0.0", "supertest": "^7.0.0" }
}
```

| Concept | Meaning |
|---|---|
| `dependencies` | Needed at runtime in production |
| `devDependencies` | Build/test tooling only (`npm ci --omit=dev` in prod images) |
| Semver `MAJOR.MINOR.PATCH` | Breaking . feature . fix |
| `^1.4.2` | Allow `>=1.4.2 <2.0.0` (minor + patch updates) |
| `~1.4.2` | Allow `>=1.4.2 <1.5.0` (patch only) |
| `package-lock.json` | Exact resolved versions of the whole tree → **reproducible installs**. Commit it. |
| `npm install` vs `npm ci` | `install` may update the lock; `ci` installs **exactly** the lock (fails if mismatched), clean, faster → use in CI/Docker |
| `npx <pkg>` | Run a package binary without global install |
| `npm audit` | Known-vulnerability scan |
| `"type": "module"` | Treat `.js` files as ESM |

🗣️ **Say:** "package.json describes the project: metadata, scripts, and dependencies with semver ranges, where caret allows minor updates and tilde only patches. The lock file pins the exact resolved tree so every machine and CI build installs identical versions. In CI and Docker I use `npm ci` for reproducible installs and omit dev dependencies in the production image."

---

## 7.10 CommonJS vs ES Modules in Node — 🟡 P2

| | CommonJS (CJS) | ES Modules (ESM) |
|---|---|---|
| Syntax | `const x = require('x')`, `module.exports = ...` | `import x from 'x'`, `export ...` |
| Loading | **Synchronous**, at runtime, can be conditional | Static graph parsed first, async-capable |
| File markers | `.cjs`, or `.js` without `"type":"module"` | `.mjs`, or `.js` with `"type":"module"` |
| `__dirname`, `__filename` | ✅ | ❌ → `import.meta.dirname` / `import.meta.filename` (Node 20.11+) |
| Top-level `await` | ❌ | ✅ |
| Exports | Value copy (snapshot of `module.exports`) | **Live bindings** |
| Interop | Can `require()` ESM in modern Node (22.12+/20.19+) if the ESM graph has no top-level await | Can `import` CJS (default = `module.exports`) |
| Tree shaking | Poor | ✅ |

🗣️ **Say:** "CommonJS is Node's original module system: `require` is synchronous and dynamic, and `module.exports` is a plain object. ES modules are the JavaScript standard: imports are static, which enables tree-shaking and top-level await, and exports are live bindings. New Node projects use ESM with `"type": "module"`; the main gotchas are no `__dirname`, so I use `import.meta.dirname`, and file extensions being required in relative imports."

---

## ⚡ Node.js Quick Revision
- Node = **V8** (runs JS) + **libuv** (event loop, async I/O, thread pool) + core modules. Runtime, not framework.
- Non-blocking I/O + event-driven → one JS thread serves thousands of connections.
- Loop phases: **timers → pending → poll → check (setImmediate) → close**. nextTick > promises, between every callback.
- Thread pool (4): fs, dns.lookup, crypto pbkdf2/scrypt, zlib. Network = OS epoll/kqueue.
- 1,000 requests: handlers yield on I/O; CPU per request tiny. Limit: CPU-bound code blocks all → workers / queues / more processes.
- Worker threads = CPU JS in parallel; child process = external programs; cluster = use all cores.
- Streams = chunks + backpressure; use `pipeline`. Buffer = raw bytes.
- EventEmitter = observer, synchronous listeners, `'error'` must be handled.
- `^` minor, `~` patch, commit lock, `npm ci` in CI.
- CJS `require` (sync) vs ESM `import` (static, live, tree-shakable, top-level await).
