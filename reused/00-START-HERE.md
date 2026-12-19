# 00 · START HERE — Full Stack Interview Prep (for tomorrow)

> **How to read these notes:** open `study-guide.html` in a browser (double-click it). It renders all 151 diagrams, searches every module (press `/`), lets you reveal mock-interview answers, and ticks off stations as you finish them. Or read the `.md` files in VS Code (diagrams show as code there).
> Every topic is tagged: 🔴 **P1 Must know** · 🟡 **P2 Should know** · 🔵 **P3 Advanced follow-up**.
> 🗣️ = words you can say out loud in the interview. ↪️ = follow-up questions with answers. ⚠️ = common mistakes. ⚡ = quick revision.

---

## 1. The one-page Full Stack Roadmap

This is the whole job on one diagram. Every interview question you get tomorrow lives somewhere on this picture. When you answer, **place the concept on this map first** ("this happens in the browser before the request even leaves…"); that alone makes you sound senior.

```mermaid
flowchart LR
    subgraph Browser["🖥️ BROWSER (Client)"]
        HTML["HTML<br/>structure / DOM"] --> CSS["CSS<br/>presentation / layout"]
        CSS --> JS["JavaScript<br/>behaviour, event loop"]
        JS --> React["React<br/>components, state, hooks"]
    end

    subgraph Network["🌐 NETWORK"]
        DNS["DNS lookup"] --> TLS["TCP + TLS<br/>(HTTPS)"]
        TLS --> HTTP["HTTP request<br/>REST / JSON"]
    end

    subgraph Server["⚙️ SERVER"]
        Nginx["Nginx / Load Balancer<br/>reverse proxy"] --> Node["Node.js runtime<br/>V8 + libuv"]
        Node --> Express["Express<br/>routes → middleware → controller"]
        Express --> Service["Service layer<br/>business logic"]
    end

    subgraph Data["🗄️ DATA"]
        SQL[("PostgreSQL / MySQL<br/>relational")]
        Mongo[("MongoDB<br/>documents")]
        Redis[("Redis<br/>cache / sessions / queues")]
    end

    React -- "fetch / axios" --> DNS
    HTTP --> Nginx
    Service --> SQL
    Service --> Mongo
    Service --> Redis

    Sec["🔐 SECURITY (cross-cutting)<br/>HTTPS · auth (JWT/cookies) · CORS · XSS · CSRF · SQLi"] -.-> Browser
    Sec -.-> Server
    Sec -.-> Data
    Ops["🚀 DEVOPS (cross-cutting)<br/>Git · Docker · CI/CD · Nginx · AWS · CDN"] -.-> Server
    Ops -.-> Browser
```

### What each layer is responsible for (say this if asked "explain full stack")

| Layer | Responsibility | Key interview topics | File |
|---|---|---|---|
| **HTML** | Structure + meaning of content; becomes the DOM | semantic tags, forms, accessibility, `async`/`defer`, rendering pipeline | `01a` |
| **CSS** | Presentation and layout | box model, specificity, flex, grid, positioning, stacking context | `01b` |
| **JavaScript** | Behaviour; the language of both frontend & Node | closures, `this`, prototypes, promises, **event loop** | `01c`, `01d` |
| **React** | UI as a function of state; component model | hooks, `useEffect`, re-rendering, reconciliation, state mgmt | `02a`, `02b` |
| **HTTP / REST** | Contract between client and server | methods, status codes, idempotency, CORS, cookies, JWT | `04` |
| **Node.js** | Runs JS on the server; non-blocking I/O | event loop phases, libuv, thread pool, streams | `03a` |
| **Express** | HTTP framework: routing + middleware | middleware chain, error handling, layered architecture | `03b` |
| **Databases** | Durable storage + querying | joins, indexes, transactions, isolation, MongoDB modelling | `05a-c` |
| **Security** | Protect users and data | hashing, JWT/refresh, cookies, XSS/CSRF/SQLi, OAuth | `06` |
| **Architecture** | How it all fits for a real product | e-commerce end-to-end, checkout, failures | `07` |
| **DevOps** | Ship and run it | Git, Docker, CI/CD, Nginx, AWS, CDN, scaling | `08` |
| **System design** | Scale it | caching, LB, replication, sharding, queues | `09` |

### The "one sentence" mental model for each layer
- **HTML** = nouns (what is on the page). **CSS** = adjectives (how it looks). **JS** = verbs (what it does).
- **React** = `UI = f(state)`. You change state; React figures out the minimal DOM changes.
- **HTTP** = stateless request/response text protocol. **REST** = a style of designing HTTP APIs around *resources*.
- **Node** = one JS thread + an event loop + a C++ library (libuv) that does the waiting for you.
- **Express** = a pipeline of functions `(req, res, next)` that a request flows through.
- **SQL DB** = tables + relationships + ACID transactions. **MongoDB** = JSON-like documents + flexible schema + easy horizontal scaling.
- **Security** = never trust the client; authenticate (who are you?), authorize (what can you do?), validate everything.
- **DevOps** = make deployment repeatable (Docker), automatic (CI/CD) and observable (logs/metrics).

---

## 2. Tonight's study plan (time-boxed)

You do not have time to read everything at the same depth. Follow this order: it is sorted by **how often the topic is asked × how badly a weak answer hurts you**.

| # | Time | Read | Goal |
|---|---|---|---|
| 1 | 75 min | `01c` JS core, `01d` async + **event loop** | Explain closures, `this`, hoisting, promises, event loop without notes. Do the output-prediction quiz. |
| 2 | 75 min | `02a` React hooks, `02b` advanced React (P1 sections) | `useEffect` lifecycle + cleanup + race conditions, re-render rules, keys, memo, Context vs Redux |
| 3 | 45 min | `03a` Node, `03b` Express | "How does Node handle 1000 requests?", middleware chain, error handling |
| 4 | 40 min | `04` HTTP/REST | Status codes, PUT vs PATCH, idempotency, CORS + preflight, full request lifecycle |
| 5 | 60 min | `05a` SQL, `05b` SQL problems, `05c` Mongo (P1) | Joins, indexes, ACID, isolation; write the 6 classic queries by hand |
| 6 | 40 min | `06` Auth & security | JWT + refresh tokens + cookies, bcrypt, XSS/CSRF/SQLi |
| 7 | 40 min | `11` **Your project** + `07` architecture | Rehearse your own project using the 10-step template **out loud** |
| 8 | 30 min | `01a` HTML, `01b` CSS (P1 only) | Box model, flex vs grid, positioning, specificity, `async`/`defer` |
| 9 | 30 min | `10` coding | Write debounce, throttle, Promise.all, flatten, groupBy from memory |
| 10 | 30 min | `08` DevOps, `09` system design (P1) | Deployment story, URL shortener, caching |
| **Morning** | 45 min | `14` rapid revision + `13` mock interview | Answer the mock questions **out loud**, timing yourself |

> **Rule for tonight:** after each block, close the notes and say the 30-second answers out loud. If you cannot say it, you do not know it yet. Speaking is a separate skill from reading.

---

## 3. Priority map (what to drop if you run out of time)

```mermaid
flowchart TB
    P1["🔴 P1 — MUST KNOW<br/>closures · this · hoisting · event loop · promises/async<br/>useState · useEffect · re-render rules · keys · props vs state<br/>Node event loop · middleware · REST · status codes<br/>joins · indexes · ACID · JWT · bcrypt · CORS · XSS/CSRF/SQLi<br/>box model · flex/grid · your own project"]
    P2["🟡 P2 — SHOULD KNOW<br/>prototypes · call/apply/bind · debounce/throttle · deep copy<br/>useMemo/useCallback/React.memo · Context vs Redux · code splitting<br/>streams · libuv thread pool · layered architecture<br/>window functions · isolation levels · Mongo aggregation · OAuth<br/>Docker · CI/CD · caching · load balancing"]
    P3["🔵 P3 — ADVANCED FOLLOW-UPS<br/>Fiber · hydration · V8 GC · worker threads · TLS internals<br/>MVCC · clustered indexes per DB · sharding · CAP<br/>outbox pattern · idempotency keys · refresh-token rotation"]
    P1 --> P2 --> P3
```

---

## 4. How every topic is laid out

Major topics follow your requested 12-part format:

1. Topic name + priority → 2. **Visual** → 3. Concept → 4. **Internal working** → 5. Practical example → 6. **Code** → 7. ⚠️ Mistakes → 8. Comparison table → 9. 🗣️ **What to say** (30 s / 60 s / deep dive) → 10. ↪️ **Follow-ups with answers** → 11. ⚡ Revision.

Smaller sub-topics are grouped into tables or compact blocks so the notes stay revisable. **All P1 topics have all three spoken versions**, P2 topics have 30 s + 60 s, P3 topics have one spoken answer. Nothing from your syllabus is skipped; see the checklist below.

---

## 5. Files and syllabus coverage checklist

| File | Covers (your syllabus) |
|---|---|
| `01a-html.md` | Module 1 — HTML: semantic HTML, DOM tree, HTML5 elements, forms/validation, block vs inline, accessibility, SEO, `async` vs `defer`, browser rendering |
| `01b-css.md` | Module 1 — CSS: selectors/specificity/inheritance, box model, margin vs padding, display, positioning, flexbox, grid, responsive, media queries, units, z-index/stacking context, transitions/animations, layout problems |
| `01c-javascript-core.md` | Module 1 — JS: var/let/const, primitive vs reference, coercion, `==` vs `===`, hoisting, scope, closures, `this`, arrow fns, call/apply/bind, prototypes, objects/arrays, map/filter/reduce/forEach, shallow vs deep copy, spread/rest, destructuring, error handling, ES6+, modules, memory/GC |
| `01d-javascript-async-dom.md` | Module 1 — JS: DOM manipulation, bubbling/capturing, delegation, debounce/throttle, promises, chaining, async/await, **event loop**, call stack, micro vs macro tasks, timers, Fetch, JSON, **output-prediction quiz** |
| `02a-react-fundamentals-hooks.md` | Module 2 — React fundamentals + every hook + `useEffect` deep dive |
| `02b-react-advanced.md` | Module 2 — Virtual DOM, reconciliation, Fiber, rendering, memo, code splitting, lazy, Suspense, error boundaries, Context vs Redux, RTK, perf, Strict Mode, SSR/hydration, Router, protected routes, auth state, **complete data-fetching app** |
| `03a-nodejs.md` | Module 3 — Node.js internals, libuv, workers, child processes, streams, buffers, EventEmitter, npm, CJS vs ESM, **1,000 concurrent requests** |
| `03b-express.md` | Module 3 — Express + backend architecture + **complete REST API** |
| `04-http-rest-networking.md` | Module 4 — all of it + **full request lifecycle sequence diagram** |
| `05a-sql.md` | Module 5 — SQL concepts, indexes, normalization, ACID, isolation, locking |
| `05b-sql-problems.md` | Module 5 — 11 classic SQL problems, explained line by line |
| `05c-nosql-mongodb.md` | Module 5 — MongoDB, e-commerce schema, aggregation, replication, sharding, CAP |
| `06-auth-security.md` | Module 6 — all of it + **secure login/registration architecture** |
| `07-fullstack-ecommerce-architecture.md` | Module 7 — Amazon-style app end to end, sequence diagrams, failure handling |
| `08-git-devops-deployment.md` | Module 8 — Git, Docker, CI/CD, Nginx, scaling, CDN, Redis, AWS, **dev → prod deployment** |
| `09-system-design.md` | Module 9 — fundamentals + 5 designs |
| `10-coding-dsa.md` | Module 10 — 13 JS problems + DSA patterns with dry runs |
| `11-project-questions.md` | Module 11 — how to present your project + hard follow-ups |
| `12a-question-bank-frontend.md` | Module 12 — HTML/CSS 25 · JavaScript 40 · React 40 (answer + spoken answer + follow-up each) |
| `12b-question-bank-backend.md` | Module 12 — Node/Express 30 · REST/Networking 25 · SQL/NoSQL 35 |
| `12c-question-bank-security-devops-sd.md` | Module 12 — Auth/Security 25 · Git/Deployment 15 · System Design 20 |
| `13-mock-interview.md` | Module 13 — 70-question mock interview (answers hidden until you open them; 🎯 = tricky) |
| `14-rapid-revision-sheet.md` | Final cheat sheet for the morning |
| `study-guide.html` | Everything above as one browsable page (needs the `assets/` folder beside it; rebuild after editing a `.md`: `cd tools && npm install && npm run build`) |

---

## 6. Interview-day behaviour (it matters as much as the knowledge)

1. **Structure every answer:** *definition → why it exists → how it works → example → trade-off.* Interviewers grade structure.
2. **Think out loud** on coding questions. State the brute force first, then optimize. Silence is the worst signal.
3. **Clarify before designing:** "Should I assume a single region? Roughly how many users?"
4. **When you do not know:** "I haven't used X directly, but based on how Y works, I'd expect… Here's how I would verify it." Never bluff a specific fact.
5. **Use your project as evidence:** "In my project I hit exactly this: we had a stale closure in a `setInterval`…" Concrete beats generic.
6. **Close loops:** finish answers with a trade-off ("…the downside is X, so for Y I'd pick Z instead").
