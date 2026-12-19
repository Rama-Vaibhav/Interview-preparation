# Module 1D · JavaScript: Async, Event Loop, DOM & Events

> Must-know: **event loop** (with output prediction), **promises / async-await**, **bubbling + delegation**, **debounce vs throttle**. The output-prediction quiz is at the end. Do it with the answers covered.

---

## 4.1 The Event Loop, Call Stack, Microtasks & Macrotasks — 🔴 P1 (the most important async topic)

### Visual: the moving parts

```mermaid
flowchart LR
    subgraph Engine["JS Engine (V8) — ONE thread"]
        CS["📚 CALL STACK<br/>runs one frame at a time"]
        HEAP["Heap (objects)"]
    end
    subgraph Host["Browser / Node (host environment)"]
        WA["🌐 Web APIs / libuv<br/>timers, fetch/XHR, DOM events,<br/>file & network I/O"]
    end
    MQ["⚡ MICROTASK QUEUE<br/>promise .then/.catch/.finally,<br/>await continuations, queueMicrotask,<br/>MutationObserver"]
    TQ["⏳ MACROTASK (TASK) QUEUE<br/>setTimeout, setInterval, I/O callbacks,<br/>UI events, MessageChannel"]
    EL{{"🔄 EVENT LOOP"}}

    CS -- "async call registered (setTimeout, fetch)" --> WA
    WA -- "when done, callback enqueued" --> TQ
    CS -- "promise settles → reaction job" --> MQ
    EL -- "1. stack empty? drain ALL microtasks" --> MQ
    MQ --> CS
    EL -- "2. then take ONE macrotask" --> TQ
    TQ --> CS
```

### Concept: why does JavaScript need an event loop?
JavaScript runs on **a single thread**: one call stack, one thing at a time. If waiting for a network response blocked that thread, the page would freeze. So the **host** (browser or Node) does the waiting in the background (Web APIs / libuv), and when the work is done it **queues a callback**. The **event loop** is the scheduler that decides *when* queued callbacks get to run on the single JS thread.

### The algorithm (memorize this)

```mermaid
flowchart TB
    A["Run the current script / macrotask<br/>until the call stack is EMPTY"] --> B{"Microtask queue empty?"}
    B -->|no| C["Run the oldest microtask<br/>(new microtasks added now also run in this same drain)"] --> B
    B -->|yes| D["Browser: render if needed<br/>(requestAnimationFrame → style → layout → paint)"]
    D --> E{"Macrotask queue empty?"}
    E -->|no| F["Take ONE macrotask"] --> A
    E -->|yes| G["Wait for new tasks"] --> E
```

**Key rules:**
1. Synchronous code always runs to completion first. Nothing interrupts the call stack.
2. After **every** macrotask, the engine **drains the entire microtask queue** (including microtasks added while draining).
3. Only **one** macrotask per loop iteration.
4. Therefore: **sync → all microtasks → one macrotask → all microtasks → one macrotask …**
5. `setTimeout(fn, 0)` means "*at least* 0 ms, then queue". It never runs before pending microtasks. (Browsers clamp nested timers to ≥ 4 ms after 5 levels of nesting.)

| Microtasks (high priority) | Macrotasks (tasks) |
|---|---|
| `Promise.then/catch/finally` callbacks | `setTimeout`, `setInterval` |
| Code after `await` | `setImmediate` (Node) |
| `queueMicrotask(fn)` | I/O callbacks (network, file) |
| `MutationObserver` | UI events (click, keypress) |
| Node: `process.nextTick` (its own queue, runs **before** promise microtasks) | `MessageChannel`, `postMessage` |

### Step-by-step execution trace

```js
console.log('1: sync start');
setTimeout(() => console.log('2: timeout'), 0);
Promise.resolve().then(() => console.log('3: promise then'));
queueMicrotask(() => console.log('4: microtask'));
(async () => {
  console.log('5: async fn body (sync part)');
  await null;
  console.log('6: after await');
})();
console.log('7: sync end');
```

| Step | Executing | Call stack | Microtask queue | Macrotask queue | Output so far |
|---|---|---|---|---|---|
| 1 | `console.log('1')` | global | — | — | 1 |
| 2 | `setTimeout(...)` → handed to timer API; after 0 ms the callback is queued | global | — | [timeout] | 1 |
| 3 | `Promise.resolve().then(cb)` → promise already resolved, so job queued | global | [then] | [timeout] | 1 |
| 4 | `queueMicrotask(cb)` | global | [then, micro] | [timeout] | 1 |
| 5 | async IIFE runs **synchronously** until first `await` | global → async fn | [then, micro] | [timeout] | 1 5 |
| 6 | `await null` → function pauses, continuation queued as microtask | global | [then, micro, after-await] | [timeout] | 1 5 |
| 7 | `console.log('7')` | global | same | [timeout] | 1 5 7 |
| 8 | Script done, stack empty → **drain microtasks** | — | → run `3`, `4`, `6` | [timeout] | 1 5 7 3 4 6 |
| 9 | Event loop takes **one macrotask** | timeout cb | — | — | 1 5 7 3 4 6 **2** |

**Final output: `1 5 7 3 4 6 2`**

### Sequence-diagram view of a fetch

```mermaid
sequenceDiagram
    participant JS as Call Stack
    participant API as Web API (network)
    participant MQ as Microtask Queue
    participant EL as Event Loop
    JS->>API: fetch('/api/products')
    Note over JS: fetch returns a pending Promise immediately, stack continues
    JS->>JS: console.log('render spinner')
    Note over JS: stack becomes empty, UI stays responsive
    API-->>MQ: response arrives, promise resolves, .then callback queued
    EL->>MQ: stack empty, so drain microtasks
    MQ->>JS: run .then(res => res.json())
```

### ⚠️ Mistakes
- "`setTimeout(fn, 0)` runs immediately / next." It runs after all sync code **and** all microtasks.
- "Promises run on another thread." No. Promise callbacks run on the same JS thread; only the *waiting* (I/O) happens elsewhere.
- **Microtask starvation:** a microtask that keeps queuing microtasks blocks rendering and macrotasks forever.
- Long synchronous loops (e.g. sorting 1M items) freeze the UI: no event loop turn, no paint. Fix: chunk work, Web Workers.

### 🗣️ What to say
**30 sec:** "JavaScript is single-threaded with one call stack. Async operations like timers and network requests are handled by the browser or Node in the background, and when they complete, their callbacks are queued. The event loop waits until the call stack is empty, then drains the entire microtask queue (promise callbacks and code after await), then takes one macrotask, like a setTimeout callback, and repeats. That's why a resolved promise's `.then` always runs before a `setTimeout` of zero."

**60 sec:** "There are two main queues. Microtasks are promise reactions, await continuations, and queueMicrotask; macrotasks are timers, I/O callbacks, and UI events. The rule is: run synchronous code to completion, then run all microtasks, including any that get added during that drain, then the browser may render, then take exactly one macrotask, then drain microtasks again. A practical consequence: if I do heavy synchronous work, nothing else can run, so clicks and rendering freeze. And if I recursively schedule microtasks I can starve rendering completely. For CPU-heavy work I'd move it to a Web Worker or chunk it with setTimeout or scheduler APIs."

**Deep dive:** "Strictly speaking, the event loop is defined by the host, not by the ECMAScript spec. The spec defines jobs (promise jobs), and HTML defines the task queues and rendering steps. Browsers can have multiple task queues with different priorities, for example user input prioritized over timers, but each loop iteration still picks one task. Rendering happens between tasks, and `requestAnimationFrame` callbacks run right before paint, which makes them the right place for visual updates. Node's loop is different: it's implemented by libuv with phases: timers, pending callbacks, poll for I/O, check for setImmediate, close callbacks. And `process.nextTick` runs before promise microtasks between each callback. The common ground is: sync first, microtasks drained between callbacks, then the next task."

### ↪️ Follow-ups
- **Q: Why do microtasks exist separately?** So promise reactions run as soon as possible after the current code, before rendering or other I/O, keeping state consistent (no UI paint between `.then` steps). It also guarantees promise callbacks are always async (never run synchronously inside `then()`), which makes ordering predictable.
- **Q: Will a `setTimeout(fn, 1000)` run exactly after 1 s?** No: at least 1 s. If the stack is busy or other tasks are queued, it waits longer. Background tabs throttle timers to ≥ 1 s.
- **Q: `requestAnimationFrame` vs `setTimeout` for animation?** rAF runs right before the next paint, synced to the display refresh rate, and pauses in background tabs. setTimeout can fire mid-frame, causing jank.
- **Q: How would you keep the UI responsive while processing 100k rows?** Web Worker (true parallel thread, communicate via `postMessage`), or chunk the work: process 1,000 rows, yield with `setTimeout`/`scheduler.yield()`, continue. Also virtualize rendering of the list.

### ⚡ Revision
Sync → **all** microtasks → render → **one** macrotask → repeat. Microtasks: then/await/queueMicrotask. Macrotasks: timers, I/O, events. `nextTick` > promises (Node).

---

## 4.2 Promises — 🔴 P1

### Visual: states

```mermaid
stateDiagram-v2
    [*] --> Pending: new Promise(executor)
    Pending --> Fulfilled: resolve(value)
    Pending --> Rejected: reject(error) or throw
    Fulfilled --> [*]: .then(onFulfilled) runs
    Rejected --> [*]: .catch(onRejected) runs
    note right of Pending: Settled state is FINAL and IMMUTABLE.<br/>A second resolve/reject is ignored.
```

### Concept
A **Promise** is an object representing the **eventual result of an async operation**. It replaced callback-based APIs, which led to:
- **Callback hell** (pyramid of doom): deeply nested, hard to read.
- **Inversion of control:** you hand your callback to third-party code that might call it twice, never, or synchronously.
- **Scattered error handling:** every callback checks `err`.

Promises give: a single settle (resolve once), composability (chaining), centralized error handling (`.catch`), and guaranteed async callbacks (always microtasks).

```js
// Creating a promise (wrapping a callback API)
function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function getUser(id) {
  return new Promise((resolve, reject) => {
    // executor runs SYNCHRONOUSLY, immediately
    db.find(id, (err, user) => {
      if (err) return reject(err);          // → Rejected
      if (!user) return reject(new Error('Not found'));
      resolve(user);                        // → Fulfilled
    });
  });
}

getUser(42)
  .then(user => console.log(user.name))
  .catch(err => console.error(err.message))
  .finally(() => hideSpinner());            // runs either way, receives no value
```

### Promise combinators (very commonly asked)

| Method | Resolves when | Rejects when | Use case |
|---|---|---|---|
| `Promise.all([...])` | **All** fulfil → array of values (in input order) | **First** rejection (fail-fast) | Load product + reviews + recommendations together; all needed |
| `Promise.allSettled([...])` | All settle → `[{status, value/reason}]` | Never | Batch emails: want every result, success or failure |
| `Promise.race([...])` | First to **settle** (fulfil or reject) wins | First settles with rejection | Timeout: race a fetch against a timer |
| `Promise.any([...])` | First to **fulfil** | All reject → `AggregateError` | Fastest of multiple mirrors/CDNs |

```js
// Parallel vs sequential — a top interview point
const user   = await getUser(id);          // 300ms
const orders = await getOrders(id);        // 300ms → total ~600ms (sequential, independent!)

const [user2, orders2] = await Promise.all([getUser(id), getOrders(id)]); // ~300ms total

// Timeout with race
const withTimeout = (p, ms) =>
  Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('Timeout')), ms))]);
```

> ⚠️ `Promise.all` fail-fast does **not cancel** the other operations; they keep running, their results are ignored. Real cancellation needs `AbortController`.

### 🗣️ What to say
**30 sec:** "A promise is an object representing a future value. It's pending, then settles once, either fulfilled with a value or rejected with an error, and that state never changes. You consume it with `.then`, `.catch`, and `.finally`, whose callbacks always run asynchronously as microtasks. Promises solved callback hell and gave us composable async code with centralized error handling."

**60 sec:** Add the combinators with use cases and the parallel-vs-sequential point: "A very common performance bug is awaiting independent calls one after another; `Promise.all` runs them concurrently. I use `allSettled` when partial failure is acceptable, `race` for timeouts, and `any` for the first success."

**Deep dive:** Explain that the executor runs synchronously; `resolve(anotherPromise)` adopts the other promise's state (thenable assimilation); unhandled rejections trigger `unhandledrejection` events; promises are eager (start work on creation) unlike lazy Observables; no built-in cancellation.

### ↪️ Follow-ups
- **Q: What if you call `resolve` twice?** Ignored. A promise settles only once.
- **Q: Implement `Promise.all`.** See `10-coding-dsa.md` §10.12.
- **Q: Promise vs callback?** Promises: single settle, chainable, composable, unified error handling, always async. Callbacks: simpler for repeated events (e.g. `on('data')`), but nest badly.

---

## 4.3 Promise Chaining — 🔴 P1

### Visual: each `.then` returns a NEW promise

```mermaid
flowchart LR
    P0["fetch()"] -->|"resolves Response"| T1[".then(res => res.json())<br/>returns a promise → chain WAITS for it"]
    T1 -->|"data"| T2[".then(data => data.items)<br/>returns a value → passed on"]
    T2 -->|"items"| T3[".then(render)"]
    P0 -.->|"any rejection or throw<br/>skips remaining .then"| C[".catch(handleError)"]
    T1 -.-> C
    T2 -.-> C
    C -->|"returns value → chain recovers"| F[".finally(hideSpinner)"]
    T3 --> F
```

Rules:
1. `.then()` **always returns a new promise**.
2. If the callback **returns a value**, the next promise fulfils with it.
3. If it **returns a promise**, the chain **waits** for it (flattening).
4. If it **throws**, the next promise **rejects** → jumps to the nearest `.catch`.
5. `.catch` returns a promise too; if it returns normally, the chain **recovers**.

```js
fetch('/api/user/1')
  .then(res => {
    if (!res.ok) throw new Error(`HTTP ${res.status}`);   // fetch doesn't reject on 404!
    return res.json();                                      // returns promise → wait
  })
  .then(user => fetch(`/api/orders?userId=${user.id}`))    // dependent request
  .then(res => res.json())
  .then(orders => render(orders))
  .catch(err => showError(err.message))                     // catches ANY step above
  .finally(() => setLoading(false));

// ❌ Classic bug: forgetting to RETURN breaks the chain
.then(user => { fetch(`/api/orders?userId=${user.id}`); })  // next .then gets undefined, and doesn't wait
```

🗣️ **30 sec:** "Each `.then` returns a new promise. If my callback returns a value, the next `.then` gets it; if it returns a promise, the chain waits for it to settle; if it throws, control skips to the nearest `.catch`. That lets me write sequential async steps as a flat chain with one error handler. The most common bug is forgetting to return inside `.then`, which breaks the chain."

🗣️ **60 sec:** Add: "`.catch` itself returns a promise, so if it returns a value the chain recovers and continues, which is useful for fallbacks like returning cached data. `.finally` runs regardless and passes through the original value or error. In practice I write most chains with async/await now, but it's the same machinery underneath."

---

## 4.4 async / await — 🔴 P1

### Visual: `await` pauses the function, not the thread

```mermaid
sequenceDiagram
    participant Caller as Caller code
    participant Fn as async loadData()
    participant MQ as Microtask queue
    Caller->>Fn: loadData()
    Fn->>Fn: runs synchronously until first await
    Fn-->>Caller: returns a pending Promise immediately
    Caller->>Caller: continues running other code
    Note over Fn: suspended, its state is saved
    MQ->>Fn: awaited promise settled, so resume as a microtask
    Fn->>Fn: continue after await
    Fn-->>Caller: returned promise resolves with the return value
```

### Concept
`async/await` is **syntactic sugar over promises** (plus generator-like suspension) that makes async code read like synchronous code.
- An `async` function **always returns a promise**. `return x` → resolves with `x`; `throw e` → rejects with `e`.
- `await p` **suspends that function** until `p` settles, then resumes with the value (or throws the rejection). The **thread is not blocked**; other code runs meanwhile.

```js
async function checkout(cartId) {
  setLoading(true);
  try {
    const cart = await api.getCart(cartId);              // waits, no blocking
    const [stock, address] = await Promise.all([         // parallel independent calls
      api.checkStock(cart.items),
      api.getDefaultAddress(),
    ]);
    if (!stock.ok) throw new Error('Out of stock');
    return await api.placeOrder({ cartId, addressId: address.id });
  } catch (err) {
    showToast(err.message);          // handles rejections from ANY await above
    throw err;                       // let the caller know too
  } finally {
    setLoading(false);
  }
}
```

### ⚠️ Mistakes
1. **Sequential awaits for independent work** (slow). Use `Promise.all`.
2. `await` inside `forEach` doesn't wait (§3.12). Use `for…of` or `Promise.all(arr.map(...))`.
3. Forgetting `await` → you get a Promise object, and errors become unhandled rejections.
4. Forgetting that `async` functions return promises: `if (isValid())` where `isValid` is async is **always truthy**.
5. Top-level `await` only works in ES modules.

| | `.then()` chains | `async/await` |
|---|---|---|
| Readability | OK for simple pipelines | ✅ reads like sync code |
| Error handling | `.catch` | `try/catch` (same as sync errors) |
| Conditionals/loops with async steps | Awkward | ✅ natural |
| Debugging | Stack traces across callbacks are harder | ✅ better (V8 zero-cost async stack traces) |
| Under the hood | Promises | Promises |

### 🗣️ What to say
**30 sec:** "async/await is syntax on top of promises. An async function always returns a promise, and `await` pauses that function until the promise settles, without blocking the thread: the rest of the program keeps running, and the function resumes later as a microtask. It lets me write async code top-to-bottom with normal try/catch error handling."

**60 sec:** "Two things I'm careful about. First, sequential awaits on independent requests waste time, so I use `Promise.all` to run them concurrently. Second, `await` inside `forEach` doesn't actually wait, so for sequential processing I use `for…of`. I also remember that an async function's sync part runs immediately when called; only the code after the first `await` is deferred."

**Deep dive:** "Conceptually the engine transforms the async function into a state machine, similar to a generator driven by promises. At each `await`, the current state and local variables are saved, the function returns control to its caller, and a promise reaction is registered on the awaited value. When it settles, a microtask resumes the function from the saved state. That's why code after `await` always runs asynchronously even if the value is already available: `await 5` still defers. And since V8 7.2 or so, `await` on a native promise costs only about one microtask tick, which is why the ordering in modern engines is predictable."

### ↪️ Follow-ups
- **Q: Can you use await without async?** Only at the top level of ES modules (top-level await).
- **Q: How to handle errors per-request in `Promise.all` without failing all?** Use `Promise.allSettled`, or `.catch` each promise individually inside the array.
- **Q: How do you cancel an async operation?** Pass an `AbortController.signal` to `fetch` (and to your own functions); call `controller.abort()`. Await itself can't be cancelled.

---

## 4.5 `setTimeout` and `setInterval` — 🟡 P2

```js
const id = setTimeout(fn, 1000, arg1);   // returns ID; extra args passed to fn
clearTimeout(id);

const tick = setInterval(() => poll(), 5000);
clearInterval(tick);

// Prefer recursive setTimeout over setInterval for async work:
async function pollOrderStatus() {
  const status = await api.getStatus();     // might take 3s
  if (status !== 'DELIVERED') setTimeout(pollOrderStatus, 5000); // next poll 5s AFTER this finishes
}
```

| | `setInterval` | Recursive `setTimeout` |
|---|---|---|
| Spacing | Fixed schedule, regardless of how long fn takes | Guaranteed gap **after** each run finishes |
| Overlap risk | Async callbacks can overlap / pile up | No overlap |
| Dynamic delay (backoff) | ❌ | ✅ change delay each time |

Facts: delay is a **minimum**; nested timers clamp to 4 ms; inactive tabs throttle to ≥ 1 s; `this` inside a non-arrow callback isn't your object; **always clear timers in React effect cleanup**.

🗣️ **Say:** "`setTimeout` schedules a macrotask after at least the given delay; `setInterval` repeats it. For polling I prefer a recursive `setTimeout` because it waits for the previous run to finish, avoiding overlapping requests, and lets me add backoff. And in React I always clear timers in the effect cleanup to avoid leaks and state updates on unmounted components."

---

## 4.6 Fetch API — 🟡 P2

```js
async function api(path, { method = 'GET', body, signal } = {}) {
  const res = await fetch(`/api${path}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
    credentials: 'include',   // send cookies cross-origin (needs CORS allow-credentials)
    signal,                   // for cancellation
  });
  if (!res.ok) {              // ⚠️ fetch only rejects on NETWORK failure, not 4xx/5xx
    const err = await res.json().catch(() => ({}));
    throw Object.assign(new Error(err.message || res.statusText), { status: res.status });
  }
  return res.status === 204 ? null : res.json();   // body can be read only ONCE
}

// Cancellation & timeouts
const controller = new AbortController();
api('/products?q=shoes', { signal: controller.signal });
controller.abort();                                   // → rejects with AbortError
fetch(url, { signal: AbortSignal.timeout(5000) });   // auto-timeout after 5s
```

| | `fetch` | `axios` |
|---|---|---|
| Built-in | ✅ browser + Node 18+ | npm package |
| Rejects on 4xx/5xx | ❌ (check `res.ok`) | ✅ |
| JSON | Manual `res.json()` / `JSON.stringify` | Automatic |
| Interceptors (attach token, refresh on 401) | Write a wrapper | ✅ built-in |
| Timeout | `AbortSignal.timeout()` | `timeout` option |
| Upload progress | ❌ (streams only) | ✅ |

🗣️ **Say:** "Fetch is the built-in promise-based HTTP API. The gotcha is that it only rejects on network errors; a 404 or 500 still resolves, so I always check `res.ok`. The body is a stream that can be read once with `.json()` or `.text()`. For cancellation I use AbortController, which I also use in React effects to cancel stale requests. In larger apps I wrap fetch in a small API client, or use axios, for base URLs, auth headers, error normalization and token refresh."

---

## 4.7 JSON — 🟡 P2

```js
JSON.stringify({ a: 1, b: undefined, c: () => {}, d: new Date(0), e: NaN });
// '{"a":1,"d":"1970-01-01T00:00:00.000Z","e":null}'  — undefined & functions dropped, Date → ISO string, NaN → null

JSON.stringify(user, ['id', 'name']);        // whitelist keys
JSON.stringify(obj, null, 2);                // pretty print
JSON.parse('{"price":"10"}', (k, v) => k === 'price' ? Number(v) : v);  // reviver

class User { toJSON() { return { id: this.id }; } } // customize serialization (hide password!)
```

- JSON is a **text format** (subset of JS literal syntax): double-quoted keys/strings, no trailing commas, no comments, no functions/undefined/Dates/BigInt (`JSON.stringify(1n)` throws).
- `JSON.parse` throws `SyntaxError` on invalid input → always try/catch untrusted input.
- Circular references → `TypeError` in `stringify`.

🗣️ **Say:** "JSON is a language-independent text format for data exchange. `stringify` converts values to JSON text, dropping functions and undefined, converting dates to ISO strings, and throwing on circular references or BigInt. `parse` turns text back into values and throws on invalid input, so I wrap it in try/catch. Dates don't round-trip automatically, so I parse them back explicitly or with a reviver."

---

## 4.8 DOM Manipulation — 🟡 P2

```js
// Select
const list = document.querySelector('#product-list');       // first match (static)
const cards = document.querySelectorAll('.card');           // static NodeList

// Create & insert — batch with DocumentFragment (1 reflow instead of N)
const frag = document.createDocumentFragment();
products.forEach(p => {
  const li = document.createElement('li');
  li.className = 'card';
  li.textContent = p.name;          // ✅ textContent: safe, treats input as text
  li.dataset.id = p.id;             // <li data-id="...">
  frag.appendChild(li);
});
list.append(frag);

// ❌ XSS risk with user content:
li.innerHTML = `<b>${userInput}</b>`;   // if userInput = '<img src=x onerror=alert(1)>' → script runs

// Modify
el.classList.add('active'); el.classList.toggle('open');
el.setAttribute('aria-expanded', 'true');
el.style.transform = 'translateX(10px)';
el.remove();
```

| | `textContent` | `innerText` | `innerHTML` |
|---|---|---|---|
| Parses HTML | ❌ | ❌ | ✅ (XSS risk) |
| Layout-aware (triggers reflow, respects CSS) | ❌ fast | ✅ slow | ❌ |
| Hidden text included | ✅ | ❌ | ✅ |

🗣️ **Say:** "I select with `querySelector`, create elements with `createElement`, and batch insertions using a DocumentFragment so the browser does one reflow. For user content I always use `textContent`, never `innerHTML`, to avoid XSS. In practice React does this for me: I describe the UI and React applies minimal DOM updates. But knowing the cost of direct DOM writes explains why React batches updates."

---

## 4.9 Event Bubbling and Capturing — 🔴 P1

### Visual: the three phases

```mermaid
flowchart TB
    W["window"] -->|"① CAPTURE phase ↓"| D["document"]
    D -->|"↓"| B["body"]
    B -->|"↓"| UL["ul#cart"]
    UL -->|"↓"| BTN["② TARGET: button.remove"]
    BTN -.->|"③ BUBBLE phase ↑"| UL2["ul#cart"]
    UL2 -.->|"↑"| B2["body"]
    B2 -.->|"↑"| D2["document"]
    D2 -.->|"↑"| W2["window"]
```

### Concept
When you click an element, the event travels:
1. **Capture phase:** from `window` **down** to the target's parent.
2. **Target phase:** on the target itself.
3. **Bubble phase:** from the target **back up** to `window`.

`addEventListener(type, handler)` listens in the **bubble** phase by default. `{ capture: true }` listens during capture.

```js
ul.addEventListener('click', () => console.log('ul (capture)'), { capture: true });
ul.addEventListener('click', () => console.log('ul (bubble)'));
btn.addEventListener('click', () => console.log('button'));
// Click button → "ul (capture)", "button", "ul (bubble)"
```

| API | Effect |
|---|---|
| `e.stopPropagation()` | Stops the event moving to further elements (other listeners on the **same** element still run) |
| `e.stopImmediatePropagation()` | Also stops remaining listeners on the same element |
| `e.preventDefault()` | Cancels the **browser's default action** (form submit, link navigation, checkbox toggle). Doesn't stop propagation |
| `e.target` | The element that was actually clicked (deepest) |
| `e.currentTarget` | The element whose listener is running now |

Events that **don't bubble:** `focus`/`blur` (use `focusin`/`focusout`), `mouseenter`/`mouseleave`, `load`, `scroll` on elements.

### 🗣️ What to say
**30 sec:** "When an event fires, it travels in three phases: capture, from the window down to the target; the target phase; and bubbling, back up to the window. Listeners run in the bubble phase by default unless I pass `capture: true`. `stopPropagation` stops it travelling further, while `preventDefault` cancels the browser's default action, like a form submit. They're independent."

**60 sec:** Add `target` vs `currentTarget`, events that don't bubble, and why bubbling enables event delegation. Mention a pitfall: calling `stopPropagation` breaks analytics or "click outside to close" logic that relies on document-level listeners.

**Deep dive:** React's event system: React 17+ attaches one listener per event type at the **root container** (not each element) and dispatches synthetic events through its own component tree, which is itself delegation. Events from portals bubble through the **React tree** (to the parent component), not the DOM tree.

---

## 4.10 Event Delegation — 🔴 P1

### Visual

```mermaid
flowchart LR
    subgraph Without["❌ Without delegation"]
        L1["listener"] --> I1["li 1"]
        L2["listener"] --> I2["li 2"]
        L3["listener ... ×1000"] --> I3["li 1000"]
    end
    subgraph With["✅ With delegation"]
        PL["ONE listener on ul"] --> UL["ul"]
        UL --> J1["li 1"]
        UL --> J2["li 2"]
        UL --> J3["li 1000 (even ones added later)"]
    end
```

```js
// Cart with dynamic items: ONE listener handles every current and future item
document.querySelector('#cart').addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-action]');   // handles clicks on <svg> inside button
  if (!btn || !e.currentTarget.contains(btn)) return;
  const id = btn.closest('li').dataset.id;
  if (btn.dataset.action === 'remove')   removeItem(id);
  if (btn.dataset.action === 'increase') changeQty(id, +1);
});
```

**Benefits:** fewer listeners (less memory), works for **dynamically added** elements, simpler cleanup.
**Limits:** needs a bubbling event; `e.target` may be a nested child (use `closest`); `stopPropagation` in children breaks it.

🗣️ **30 sec:** "Event delegation means attaching one listener to a common parent instead of one per child, and using bubbling plus `event.target` to work out which child was clicked. It uses less memory, and it automatically works for elements added later, like new cart items or infinite-scroll results. I use `target.closest()` to find the relevant element, since the click might land on an icon inside the button."

🗣️ **60 sec:** Add the limitations and that React's synthetic event system is built on delegation at the root.

---

## 4.11 Debouncing and Throttling — 🔴 P1

### Visual: what fires when

```mermaid
gantt
    title User types 6 keystrokes quickly, then pauses (delay = 300ms)
    dateFormat X
    axisFormat %L ms
    section Raw events
    k1 :milestone, 0, 0
    k2 :milestone, 100, 100
    k3 :milestone, 200, 200
    k4 :milestone, 300, 300
    k5 :milestone, 400, 400
    k6 :milestone, 500, 500
    section Debounce 300ms
    timer keeps resetting :active, 0, 500
    wait 300ms after last :500, 800
    FIRES ONCE :crit, milestone, 800, 800
    section Throttle 300ms
    fires at k1 :crit, milestone, 0, 0
    fires at k4 :crit, milestone, 300, 300
```

| | **Debounce** | **Throttle** |
|---|---|---|
| Rule | Run **once after** activity **stops** for N ms | Run **at most once every** N ms during activity |
| Analogy | Elevator door: waits until people stop entering | Machine gun fire rate limit |
| Use cases | Search-as-you-type (Amazon search suggestions), autosave, window-resize final layout, form validation | Scroll position / infinite scroll, mouse move, drag, resize tracking, rate-limiting button spam |

```js
// DEBOUNCE — closure keeps timerId between calls
function debounce(fn, delay = 300) {
  let timerId;                                   // 1. persists via closure
  return function (...args) {                    // 2. regular fn → preserves caller's `this`
    clearTimeout(timerId);                       // 3. cancel the previous pending call
    timerId = setTimeout(() => fn.apply(this, args), delay); // 4. schedule a fresh one
  };
}
const onSearch = debounce((q) => fetchSuggestions(q), 300);
input.addEventListener('input', (e) => onSearch(e.target.value));

// THROTTLE — leading edge: run now, then ignore until interval passes
function throttle(fn, interval = 200) {
  let last = 0;
  return function (...args) {
    const now = Date.now();
    if (now - last >= interval) {   // enough time passed?
      last = now;
      fn.apply(this, args);
    }
  };
}
window.addEventListener('scroll', throttle(checkInfiniteScroll, 200));
```

> In React, create the debounced function **once** (`useMemo`/`useRef`) or it's recreated every render and never debounces; cancel it on unmount. Or debounce the *value* with a `useDebounce` hook (see `02a` custom hooks).

### 🗣️ What to say
**30 sec:** "Both limit how often a function runs during rapid events. Debounce waits until the events stop for a set time and then runs once, perfect for search-as-you-type so we only call the API when the user pauses. Throttle runs at most once per interval while events continue, which suits scroll or resize handlers where I want regular updates but not hundreds per second."

**60 sec:** "Implementation-wise, debounce uses a closure holding a timer ID: each call clears the previous timer and sets a new one. Throttle stores the last execution timestamp and ignores calls until the interval has passed. Production versions like lodash's add leading/trailing options, a `cancel` method, and `maxWait`. In React, I make sure the debounced function is stable across renders, otherwise each render creates a new debouncer and nothing gets debounced."

**Deep dive:** Add trailing-edge throttle (guarantee the last event is handled), `requestAnimationFrame` throttling for visual updates (≈ once per frame), and that debouncing search also needs request cancellation (AbortController) to avoid out-of-order responses (race conditions).

### ↪️ Follow-ups
- **Q: Debounced search but results show for an old query, why?** Responses arrive out of order (race). Abort the previous request or ignore responses whose query ≠ the current one.
- **Q: Leading vs trailing debounce?** Leading fires on the first event then ignores until quiet (good for "submit" buttons against double-click); trailing fires after the quiet period (search).

---

## 4.12 OUTPUT-PREDICTION QUIZ (cover the answers, then check) — 🔴 P1

> Assume ES module / strict mode unless stated. Say *why* out loud; interviewers care about reasoning.

**Q1. Hoisting**
```js
console.log(a); var a = 5; console.log(a);
```
<details><summary>Answer</summary>

`undefined`, `5`. `var a` is hoisted and initialized to undefined; the assignment happens in place.
</details>

**Q2. Function declaration vs expression**
```js
foo(); bar();
function foo() { console.log('foo'); }
var bar = () => console.log('bar');
```
<details><summary>Answer</summary>

`foo`, then **TypeError: bar is not a function**. `foo` is fully hoisted; `bar` is hoisted as `undefined`.
</details>

**Q3. Shadowing + hoisting**
```js
var x = 1;
function f() { console.log(x); var x = 2; }
f();
```
<details><summary>Answer</summary>

`undefined`. The local `var x` is hoisted to the top of `f`, shadowing the global.
</details>

**Q4. TDZ**
```js
let y = 1;
{ console.log(y); let y = 2; }
```
<details><summary>Answer</summary>

**ReferenceError: Cannot access 'y' before initialization.** The block's own `y` is hoisted into the block (TDZ) and shadows the outer `y`.
</details>

**Q5. Closures: independent counters**
```js
function outer() { let count = 0; return () => ++count; }
const c1 = outer(), c2 = outer();
console.log(c1(), c1(), c2());
```
<details><summary>Answer</summary>

`1 2 1`. Each call to `outer` creates a new scope with its own `count`.
</details>

**Q6. Closures in a loop**
```js
const fns = [];
for (var i = 0; i < 3; i++) fns.push(() => i);
console.log(fns.map(f => f()));
```
<details><summary>Answer</summary>

`[3, 3, 3]`. One shared `var i`. With `let` → `[0, 1, 2]`.
</details>

**Q7. `this` in different function types**
```js
const obj = {
  name: 'A',
  regular() { return this.name; },
  arrow: () => this?.name,
  nested() { return [1].map(function () { return this?.name; })[0]; },
  nestedArrow() { return [1].map(() => this.name)[0]; },
};
console.log(obj.regular(), obj.arrow(), obj.nested(), obj.nestedArrow());
```
<details><summary>Answer</summary>

`A undefined undefined A`. `regular`: implicit binding. `arrow`: takes module-level `this` (undefined). `nested`: plain function call by `map` → `this` undefined in strict mode. `nestedArrow`: inherits `this` from `nestedArrow()` → obj.
</details>

**Q8. Lost `this`**
```js
const user = { name: 'Asha', hi() { return this.name; } };
const hi = user.hi;
console.log(hi());
```
<details><summary>Answer</summary>

**TypeError: Cannot read properties of undefined (reading 'name')**. Detached method → default binding → `undefined` in strict mode. Fix: `user.hi.bind(user)`.
</details>

**Q9. Class fields: method vs arrow**
```js
class Btn { label = 'Buy'; click() { return this?.label; } handle = () => this.label; }
const { click, handle } = new Btn();
console.log(click(), handle());
```
<details><summary>Answer</summary>

`undefined Buy`. Class bodies are strict; extracted `click` loses `this`. `handle` is an arrow created per instance in the constructor, so `this` is captured lexically.
</details>

**Q10. Microtask vs macrotask**
```js
console.log('A');
setTimeout(() => console.log('B'), 0);
Promise.resolve().then(() => console.log('C')).then(() => console.log('D'));
console.log('E');
```
<details><summary>Answer</summary>

`A E C D B`. Sync first; then microtasks C, and D (queued when C's promise resolved, still in the same drain); then the timeout.
</details>

**Q11. async/await ordering**
```js
async function f() { console.log(1); await g(); console.log(2); }
async function g() { console.log(3); }
console.log(4); f(); console.log(5);
```
<details><summary>Answer</summary>

`4 1 3 5 2`. `f` runs synchronously up to the `await` (logs 1, calls g which logs 3), then yields; 5 prints; then the continuation logs 2.
</details>

**Q12. Promise executor is synchronous**
```js
const p = new Promise((resolve) => { console.log('executor'); resolve('done'); console.log('after resolve'); });
p.then(v => console.log(v));
console.log('sync');
```
<details><summary>Answer</summary>

`executor`, `after resolve`, `sync`, `done`. `resolve` doesn't stop the executor; `.then` callbacks are always async.
</details>

**Q13. Timers inside promises and vice versa**
```js
setTimeout(() => {
  console.log('t1');
  Promise.resolve().then(() => console.log('p-in-t1'));
}, 0);
setTimeout(() => console.log('t2'), 0);
Promise.resolve().then(() => {
  console.log('p1');
  setTimeout(() => console.log('t-in-p1'), 0);
});
```
<details><summary>Answer</summary>

`p1, t1, p-in-t1, t2, t-in-p1`. Microtasks drain after *each* macrotask, so `p-in-t1` runs before `t2`. `t-in-p1` was queued last.
</details>

**Q14. Error propagation in chains**
```js
Promise.resolve(1)
  .then(() => { throw new Error('boom'); })
  .then(() => console.log('skipped'))
  .catch(e => { console.log('caught', e.message); return 2; })
  .then(v => console.log('after catch', v));
```
<details><summary>Answer</summary>

`caught boom`, `after catch 2`. Throw skips to catch; catch returns normally, so the chain recovers.
</details>

**Q15. Promise.all fail-fast**
```js
Promise.all([
  Promise.resolve(1),
  Promise.reject('x'),
  new Promise(r => setTimeout(() => r(3), 100)),
]).then(console.log).catch(e => console.log('err', e));
```
<details><summary>Answer</summary>

`err x`, immediately (doesn't wait 100 ms). The third promise still resolves later, but its value is ignored.
</details>

**Q16. async function return value**
```js
async function a() { return 1; }
console.log(a());
a().then(console.log);
```
<details><summary>Answer</summary>

`Promise { 1 }` (Node) / `Promise {<fulfilled>: 1}` (Chrome), then `1`. Async functions always return promises.
</details>

**Q17. forEach with async**
```js
const wait = (ms, v) => new Promise(r => setTimeout(() => r(v), ms));
[3, 1, 2].forEach(async n => console.log(await wait(n * 100, n)));
console.log('done?');
```
<details><summary>Answer</summary>

`done?`, then `1`, `2`, `3` (by timer duration). `forEach` doesn't await; all three run concurrently.
</details>

**Q18. Timer ordering by delay**
```js
setTimeout(() => console.log('a'), 10);
setTimeout(() => console.log('b'), 0);
setTimeout(() => console.log('c'), 5);
```
<details><summary>Answer</summary>

`b c a`. Timers are ordered by expiry time, not by registration order.
</details>

**Q19. Coercion lightning round**
```js
console.log([] == false, null == 0, null >= 0, NaN === NaN, typeof null, '3' * '4', 1 + '2' - 1);
```
<details><summary>Answer</summary>

`true false true false 'object' 12 11`. Last one: `1 + '2'` = `'12'`, then `'12' - 1` = 11.
</details>

**Q20. Reference vs value**
```js
const a = { v: 1 }; const b = a; b.v = 2;
let x = 1; let y = x; y = 2;
console.log(a.v, x, { v: 2 } === { v: 2 });
```
<details><summary>Answer</summary>

`2 1 false`. Objects are shared by reference; primitives are copied; object equality compares references.
</details>

---

## ⚡ Async/DOM Quick Revision
- Event loop: **sync → drain microtasks → render → one macrotask**. `.then`/`await` = micro; `setTimeout`/I/O/events = macro.
- Promise: pending → fulfilled/rejected, settles once. `.then` returns a new promise; return to chain; throw to reject.
- `all` (all succeed, fail-fast), `allSettled` (all results), `race` (first settle), `any` (first success).
- `async` fn returns a promise; `await` suspends the function, not the thread. Use `Promise.all` for independent calls. No `await` in `forEach`.
- `fetch` doesn't reject on 404/500: check `res.ok`. Cancel with `AbortController`.
- Events: capture ↓, target, bubble ↑. `stopPropagation` ≠ `preventDefault`. `target` vs `currentTarget`.
- Delegation: one parent listener + `e.target.closest()`; works for dynamic children.
- Debounce = after quiet (search). Throttle = at most every N ms (scroll).
