# Learning Roadmap and the 15-Hour Weekly Timetable

> **Chapter goal:** turn the whole book into a week-by-week plan of about 15 hours a week, ordered by priority, with checkpoints, projects and rules for changing the plan once your team's real stack is known.

## Principles behind the plan — 🔴 P1

The roadmap follows six principles.

1. **Priority order, not page order.** The order is: JavaScript and TypeScript; HTML, CSS and frontend fundamentals; React; backend development; REST APIs; SQL and databases; Git and teamwork; testing and debugging; Docker and deployment; security; system design; and only then alternative frameworks. Foundations come first because everything else is built on them.
2. **70:20:10.** About 70% of the time is practical (coding, building, debugging, projects), 20% conceptual (reading and understanding), and 10% revision (self-testing and spaced review).
3. **Projects carry the learning.** Each phase feeds into one of the five projects in Part L, so concepts are used in a realistic codebase rather than in isolated snippets.
4. **Checkpoints are assessments, not rest weeks.** Every phase ends with a timed assessment. If you fail one, you repeat the weak parts before moving on.
5. **Depth follows priority.** Not every topic gets equal time. API design, authentication, databases, security, testing and debugging get deep treatment. Kafka, Kubernetes, distributed systems and AI integration get working knowledge first, then depth when the job needs it.
6. **The plan adapts.** When you learn the team's real stack, the plan changes (see "Adapting the plan" below).

## The weekly rhythm — 🔴 P1

Fifteen hours a week fits around a full-time job or final preparation before joining: 1.5 hours on each weekday evening and 7.5 hours across the weekend.

| Day | Time | Conceptual | Practical | Revision | Typical activity |
|---|---|---|---|---|---|
| Monday | 1.5 h | 45 min | 45 min | | Read the week's first sections; run every example |
| Tuesday | 1.5 h | | 90 min | | Exercises from Monday's sections |
| Wednesday | 1.5 h | 45 min | 45 min | | Read the next sections; run and modify examples |
| Thursday | 1.5 h | | 90 min | | Exercises and debugging tasks |
| Friday | 1.5 h | | 60 min | 30 min | Self-quiz on previous weeks; small build task |
| Saturday | 4 h | 45 min | 3 h 15 min | | Project block: build the week's project increment |
| Sunday | 3.5 h | 45 min | 1 h 45 min | 1 h | Finish project increment; weekly review and tracker update |
| **Total** | **15 h** | **3 h (20%)** | **10.5 h (70%)** | **1.5 h (10%)** | |

**The Sunday review** (1 hour) has a fixed structure:

1. Re-answer five discussion questions from the past three weeks without notes (spaced repetition).
2. Update the tracker in Appendix E, with evidence for every status change.
3. Write three lines: what went well, what was hard, what to change next week.
4. Check the next week's plan and prepare (install tools, read the project step).

> **Professional note:** protect the practical hours. When time is short, cut reading, never building. A concept you have used once is worth more than three you have only read about.

## The roadmap at a glance — 🔴 P1

The full plan runs for **36 weeks** (about eight months) in seven phases. A shorter **core track** for when time is limited is described later in the chapter.

```mermaid
flowchart TB
    P1["Phase 1 · Weeks 1–4<br/>Foundations: JavaScript, TypeScript, Git, HTTP"]
    P2["Phase 2 · Weeks 5–9<br/>Frontend: HTML, CSS, React, browser engineering<br/>Project 1 frontend"]
    P3["Phase 3 · Weeks 10–15<br/>Backend and data: Node.js, Express, SQL, databases, auth, NestJS<br/>Project 1 backend · Project 2"]
    P4["Phase 4 · Weeks 16–20<br/>Delivery: testing, debugging, Linux, Docker, CI/CD, requirements, security<br/>Project 2 complete"]
    P5["Phase 5 · Weeks 21–25<br/>Enterprise software: manufacturing systems, workflows, audit, architecture, Java or C#<br/>Project 3"]
    P6["Phase 6 · Weeks 26–30<br/>Production and scale: cloud, observability, Kubernetes, concurrency, messaging, system design<br/>Project 4"]
    P7["Phase 7 · Weeks 31–36<br/>AI integration, capstone, stack adaptation<br/>Project 5"]
    P1 --> P2 --> P3 --> P4 --> P5 --> P6 --> P7
    classDef cp fill:#FFF6E5,stroke:#C98A12
```

Each phase ends with a checkpoint: an assessment you must pass before moving on.

## The week-by-week timetable — 🔴 P1

Chapter numbers refer to this book. "Deliverable" is the practical output that proves the week was completed. Every week also includes the Friday self-quiz and the Sunday review.

### Phase 1 · Foundations (Weeks 1–4)

| Week | Focus | Chapters | Deliverable |
|---|---|---|---|
| 1 | Execution context, scope, closures, `this`, coercion, objects and arrays; Git basics | 4 (first half), 28 (fundamentals) | Ten Chapter 4 exercises solved; a practice repository with clean, well-described commits |
| 2 | Prototypes, modules, errors, memory; event loop, promises, async/await, `fetch`, DOM events; branching, rebase, conflicts | 4 (second half), 5, 28 (workflows) | `debounce`, `throttle`, `promiseAll` and a retrying `fetch` wrapper written from scratch, with tests; a rebase and conflict exercise completed |
| 3 | TypeScript: types, unions, narrowing, generics, configuration | 6 (first half) | A typed utility library (validation helpers and a `Result<T, E>` type) compiling in strict mode |
| 4 | TypeScript: utility and mapped types, typing APIs, strictness; HTTP and REST fundamentals; DSA warm-up | 6 (second half), 25 (core), 8 | Typed API client for a public REST API; three DSA problems in TypeScript |
| | **Checkpoint 1** | | Timed JavaScript, TypeScript and HTTP assessment (see "Checkpoints") |

### Phase 2 · Frontend (Weeks 5–9)

| Week | Focus | Chapters | Deliverable |
|---|---|---|---|
| 5 | Semantic HTML, forms, accessibility; CSS layout, responsive design, CSS variables, Tailwind | 9, 10 | An accessible, responsive form page and dashboard layout with no framework |
| 6 | React components, props, state, effects, lists, forms, custom hooks | 11 | Three small React apps: a filterable list, a multi-step form, a data-fetching page with loading and error states |
| 7 | Routing, server state with TanStack Query, client state with Zustand, forms, folder architecture | 12 | **Project 1** (Employee Management) frontend scaffold with routing and a mock API |
| 8 | Browser storage, cookies, CORS, DevTools, performance, Lighthouse, accessibility audits; React Testing Library | 14, 29 (frontend sections) | Project 1 screens with component tests; a Lighthouse report with fixes applied |
| 9 | Finish Project 1 frontend; Angular overview | 48 (frontend steps), 13 (overview) | Project 1 frontend complete against the mock API |
| | **Checkpoint 2** | | Build a small feature from a written ticket in three hours, with tests |

### Phase 3 · Backend and data (Weeks 10–15)

| Week | Focus | Chapters | Deliverable |
|---|---|---|---|
| 10 | Node.js runtime, Express, layered REST API design, validation, error handling | 15, 16 | Project 1 API skeleton: routes, controllers, services, validation, error format |
| 11 | SQL: joins, aggregation, subqueries, window functions, indexes, transactions, isolation | 21, 22 | Twenty workbook problems solved; query plans read for five of them |
| 12 | Schema design, migrations, ORMs, N+1 queries, connection pools | 24 | Project 1 database: schema, migrations, seed data, repository layer |
| 13 | Authentication and authorisation: sessions, JWT, OAuth 2.0, OIDC, RBAC; API testing | 26, 27 | Project 1 complete end to end: login, roles, protected routes, API tests |
| 14 | NestJS: modules, dependency injection, guards, pipes, interceptors | 17 | **Project 2** (Inventory) started in NestJS: items, locations, stock ledger |
| 15 | MongoDB, Redis, caching patterns, invalidation | 23 | Project 2 concurrency-safe stock movements; one cached read path with invalidation |
| | **Checkpoint 3** | | A mock company task: an unclear ticket in an unfamiliar codebase (Chapter 53) |

### Phase 4 · Engineering practice and delivery (Weeks 16–20)

| Week | Focus | Chapters | Deliverable |
|---|---|---|---|
| 16 | Test strategy: unit, integration with real databases, end-to-end with Playwright | 29 | Project 2 test suite: unit, integration (Testcontainers) and two E2E flows |
| 17 | Debugging, profiling, memory leaks, code quality, refactoring; Linux for developers | 30, 32 | Three planted bugs found with debugger and profiler; a refactoring PR with before-and-after notes |
| 18 | Docker, Compose, CI/CD pipelines | 33, 35 | Project 2 containerised, with a CI pipeline that lints, tests, builds and scans |
| 19 | Requirements engineering, domain modelling; ticket-to-production workflow | 31, 53 | Project 2 complete; a requirements document and domain model for Project 3 |
| 20 | Application security: OWASP risks, threat modelling, secure coding, security testing | 38 | Threat model and security fixes for Projects 1 and 2; security test checklist completed |
| | **Checkpoint 4** | | Code review exercise: find bugs and security issues in a pull request |

### Phase 5 · Enterprise software (Weeks 21–25)

| Week | Focus | Chapters | Deliverable |
|---|---|---|---|
| 21 | ERP, MES, WMS, procurement, quality and maintenance processes | 45 | **Project 3** (Workflow Management) requirements and architecture |
| 22 | Workflows, maker–checker, RBAC and segregation of duties, audit trails; object-oriented design and patterns | 46, 39 | Project 3 workflow engine with state machine, approvals and audit log |
| 23 | Backend architecture: layers, clean architecture, modular monolith, idempotency, outbox | 20 | Project 3 notifications through an outbox; architecture decision records |
| 24 | Java and Spring Boot, or C# and ASP.NET Core (whichever is likelier at work) | 7, 18 or 19 | One Project 3 module re-implemented in the second stack |
| 25 | Finish Project 3; integration with an external system (simulated ERP) | 50, 46 | Project 3 complete, including reconciliation with the simulated ERP |
| | **Checkpoint 5** | | Design and implement an approval workflow from a business description |

### Phase 6 · Production, real-time and scale (Weeks 26–30)

| Week | Focus | Chapters | Deliverable |
|---|---|---|---|
| 26 | Cloud: IAM, networking, managed databases, deployment, secrets | 36 | Project 2 or 3 deployed to a cloud free tier (or a local equivalent) |
| 27 | Observability: structured logs, metrics, traces, alerts; Kubernetes essentials | 37, 34 | OpenTelemetry, Prometheus and Grafana on a project; a local Kubernetes deployment |
| 28 | Concurrency; messaging with RabbitMQ and Kafka | 40, 41 | **Project 4** (Production Monitoring Dashboard): simulator publishing machine events |
| 29 | Time-series storage, OEE calculation, real-time UI over WebSockets | 51 | Project 4 complete with live dashboard and alerting |
| 30 | High-level system design, distributed systems, microservices trade-offs | 42, 43, 44 | Two written system designs reviewed against the chapter's rubric |
| | **Checkpoint 6** | | A 60-minute design review of an internal enterprise system |

### Phase 7 · Integration and capstone (Weeks 31–36)

| Week | Focus | Chapters | Deliverable |
|---|---|---|---|
| 31 | LLM APIs, embeddings, retrieval-augmented generation, vector databases | 47 | A document question-answering prototype over sample procedures, with citations |
| 32 | Capstone: requirements, architecture, data model, API contracts | 52 | Architecture and ADRs for **Project 5** |
| 33 | Capstone: core modules and frontend | 52 | Working vertical slice |
| 34 | Capstone: integration, tests, security checks | 52 | Feature complete with test suite |
| 35 | Capstone: containers, pipeline, deployment, observability, runbooks | 52 | Deployed and monitored |
| 36 | Stack adaptation, final assessment, portfolio | 54, Appendices B–D | Final assessment; portfolio README for all five projects |

## Where the backend competencies fit — 🟡 P2

The eleven backend competencies and the supporting skills from Chapter 2 are woven into the plan rather than studied in isolation.

| Competency | First taught | Applied again | Depth target |
|---|---|---|---|
| API design (REST, OpenAPI, versioning, gRPC awareness) | Weeks 4, 10 | Weeks 13, 23, 32 | Deep |
| Authentication (sessions, JWT, OAuth 2.0, OIDC, RBAC) | Week 13 | Weeks 20, 22, 32 | Deep |
| Databases | Weeks 11–12 | Weeks 14–15, 22, 29 | Deep |
| Caching (Redis, HTTP, CDN, invalidation, TTL) | Week 15 | Weeks 26, 30 | Working |
| Event-driven systems (Kafka, RabbitMQ) | Week 28 | Weeks 29, 33 | Working |
| Concurrency | Week 28 (with early exposure in Weeks 2 and 15) | Week 29 | Working |
| Distributed systems | Week 30 | Weeks 33–35 | Working |
| Security (hashing, encryption, TLS, OWASP, Zero Trust) | Week 20 (with basics in Week 13) | Every project | Deep |
| Observability | Week 27 | Weeks 29, 35 | Working |
| Cloud and DevOps (Docker, Kubernetes, CI/CD) | Week 18 | Weeks 26–27, 35 | Working to deep |
| AI integration (LLM APIs, embeddings, RAG, vector databases) | Week 31 | Capstone (optional feature) | Awareness to working |
| DSA | Week 4 | Two problems a week in the Friday slot, Weeks 5–20 | Maintenance |
| OOP, SOLID, design patterns | Week 22 | Weeks 23–25, capstone | Working |
| Testing and automation | Weeks 8, 16 | Every project from Week 13 | Deep |
| Git and code review | Weeks 1–2 | Every week (all projects in Git with PRs) | Deep |
| Debugging and profiling | Week 17 | Every project | Deep |
| Requirements and domain modelling | Week 19 | Weeks 21, 32 | Working |

## Checkpoints — 🔴 P1

Each checkpoint is a timed assessment that mixes four kinds of task, at three difficulty levels.

| Part | Format | Pass mark |
|---|---|---|
| Concepts | 10 questions answered aloud or in writing, without notes, 30 minutes | 8 of 10 correct and clearly explained |
| Coding | 2 to 3 tasks (easy, medium, hard), 60–90 minutes | Easy and medium fully correct with tests |
| Debugging | A broken program or failing test; find and fix the cause, 30 minutes | Root cause identified and explained, not just patched |
| Implementation | A small feature from a written ticket, 2–3 hours | Works, tested, readable, sensible commits |

After each checkpoint, write down your **weakest three areas** and schedule revision for them in the next two Friday slots. A failed checkpoint is information, not a judgement. It means one or two weeks of the phase need repeating, which is far cheaper than discovering the gap at work.

Periodically, a checkpoint is replaced by a **mock company task**: an ambiguous ticket in an unfamiliar codebase, where you must ask clarifying questions, estimate, implement, open a pull request and respond to review. Chapter 53 describes the format.

## The core track: when time is short — 🔴 P1

If you are joining in fewer than three months, follow this 16-week core track first. It covers the minimum job-ready skill set from Chapter 2. Return to the full plan afterwards.

| Weeks | Core track content |
|---|---|
| 1–2 | JavaScript core and async (Chapters 4–5); Git (Chapter 28) |
| 3 | TypeScript (Chapter 6) |
| 4 | HTTP, REST, CORS, cookies (Chapters 25, 14 selected sections) |
| 5–6 | React fundamentals and data fetching (Chapters 11–12) |
| 7 | Node.js and Express (Chapters 15–16) |
| 8–9 | SQL and database engineering (Chapters 21, 22, 24) |
| 10 | Authentication and authorisation (Chapter 26) |
| 11–12 | Project 1 end to end (Chapter 48) |
| 13 | Testing and debugging (Chapters 29–30, core sections) |
| 14 | Docker and CI/CD (Chapters 33, 35) |
| 15 | Security essentials (Chapter 38, core sections) |
| 16 | Enterprise context and professional workflow (Chapters 45, 53) |

## Adapting the plan when the stack is known — 🔴 P1

When you learn your team's stack (Chapter 1's discovery checklist), change the plan with these rules:

| You discover… | Change |
|---|---|
| **Angular** on the frontend | Swap Week 7 (advanced React) for Chapter 13 (Angular); build Project 1's frontend in Angular. Keep Week 6 (React fundamentals): the concepts transfer. |
| **Java / Spring Boot** on the backend | Move Chapters 7 and 18 into Week 14 in place of NestJS; build Project 2 in Spring Boot. |
| **C# / ASP.NET Core** on the backend | Move Chapters 7 and 19 into Week 14 in place of NestJS; build Project 2 in ASP.NET Core. |
| **SAP Fiori/UI5 or SAP CAP** | Keep JavaScript and TypeScript deep; add SAP's official UI5 and CAP tutorials in Weeks 7 and 14; keep Chapter 46 (integration) early. |
| **SQL Server or Oracle** | Use the dialect sections of Chapter 21 and do the workbook in that database. |
| **Azure** rather than AWS | Use the Azure mappings in Chapter 36; the concepts are identical. |
| **GitLab CI or Jenkins** | Use the matching sections of Chapter 35 in Week 18. |
| **Heavy reporting or dashboard work** | Bring Chapter 46's reporting sections and Project 4 forward. |
| **Mostly maintenance of legacy code** | Bring Chapters 30 and 53 (debugging, reading unfamiliar code) forward to Week 10. |

> **Professional note:** once you have joined, your real tickets are the best practice material. Use the book to fill the gaps that the tickets reveal, and keep at least a third of your study time for the long-term plan so you keep growing beyond the immediate work.

## How we will use this handbook in our sessions — 🟡 P2

The book is designed for interactive study. A typical session follows this loop:

1. **Recall** (5 minutes): answer two or three questions on the previous topic without notes.
2. **Teach** (15–20 minutes): the concept, its internals, a diagram and an example, with questions as we go.
3. **Practise** (30+ minutes): you write the code or solve the exercise; I review it as a senior engineer would review a pull request.
4. **Assess** (10 minutes): a short check that decides whether the tracker status changes.
5. **Plan** (2 minutes): what to do before the next session.

Nothing is marked complete because it was explained. It is marked complete when you have shown that you can use it.

## Revision notes

- 15 hours a week: 1.5 hours on weekdays, 4 on Saturday, 3.5 on Sunday; 10.5 practical, 3 conceptual, 1.5 revision.
- 36 weeks in seven phases, each ending with a checkpoint; a 16-week core track when time is short.
- Foundations first: JavaScript and TypeScript, then frontend, backend, data, practices, enterprise, production and scale.
- Projects carry the learning: Project 1 in Phases 2–3, Project 2 in Phases 3–4, Project 3 in Phase 5, Project 4 in Phase 6, capstone in Phase 7.
- Change the plan once the real stack is known; never skip foundations to chase a framework.

## Exercises

1. **[Professional, Easy]** Put the weekly rhythm into your calendar for the next four weeks as recurring blocks. Identify which blocks are most at risk, and decide in advance what you will drop if a week goes badly.
2. **[Professional, Medium]** Using your self-assessment from Chapter 2, decide whether you should follow the full plan or the core track, and list the weeks you can compress because you already have evidence of Level 3.
3. **[Design, Medium]** Suppose you learn in your first week that the team uses Angular, ASP.NET Core and SQL Server, deployed on-premises with Jenkins. Rewrite Weeks 5–20 of the plan accordingly.
4. **[Professional, Hard]** Design your own Checkpoint 1: ten concept questions, three coding tasks of increasing difficulty, one debugging task and one small implementation ticket. Write the marking scheme before attempting it.

<!-- SOLUTIONS -->

### Exercise 1 — Calendar blocks

The blocks most at risk are usually the weekday evenings after demanding workdays, especially Thursday and Friday. Decide the fallback rules in advance:

- If a weekday block is lost, keep the **practical** half and drop the reading. Reading can move to the weekend.
- If a whole weekend day is lost, move the project increment to the next week and keep Friday's revision. Never skip the Sunday review: it is the mechanism that keeps the plan honest.
- If two weeks in a row go badly, the plan is too ambitious. Switch to the core track rather than falling further behind.

### Exercise 2 — Full plan or core track (approach)

Use these rules:

- If your joining date is within 12 weeks, or more than three core areas are below Level 3, use the **core track**.
- A week can be compressed when you already have *evidence* of Level 3 for its content, for example the Chapter 2 practical check done unaided within the time limit. Compress, but do not skip: do the week's exercises at speed and the deliverable in less time, so your evidence covers the whole topic.
- Never compress Weeks 1–2 (JavaScript) without passing the practical check. Most later difficulties trace back to them.

### Exercise 3 — Plan for Angular, ASP.NET Core, SQL Server, Jenkins

| Week | Revised focus |
|---|---|
| 5 | HTML, CSS, accessibility (unchanged) |
| 6 | React fundamentals compressed into three days, then the Angular overview (component model, templates, RxJS basics) |
| 7 | Angular in depth: modules or standalone components, routing, services and dependency injection, reactive forms, HttpClient, interceptors (Chapter 13) |
| 8 | Browser engineering (Chapter 14); Angular testing with the team's test runner |
| 9 | Project 1 frontend in Angular |
| 10 | C# fundamentals (Chapter 7) and ASP.NET Core Web API basics (Chapter 19) |
| 11 | SQL (Chapters 21, 22) practised in SQL Server: T-SQL dialect, `TOP`, `OUTPUT`, execution plans in SSMS |
| 12 | EF Core: migrations, `DbContext`, change tracking, N+1 and `Include` (Chapters 19, 24) |
| 13 | ASP.NET Core authentication and authorisation; likely Entra ID or Active Directory integration (Chapter 26) |
| 14–15 | Project 2 in ASP.NET Core with SQL Server; caching with `IMemoryCache` or Redis |
| 16 | Testing with xUnit, Moq or NSubstitute, Testcontainers for .NET; Angular component tests |
| 17 | Debugging in Visual Studio or Rider; profiling .NET; Windows Server and IIS basics alongside Linux |
| 18 | Jenkins pipelines (Chapter 35), building and publishing .NET and Angular artefacts; IIS or Docker deployment on-premises |
| 19–20 | Unchanged (requirements, security), with ASP.NET Core and Angular security specifics |

The structure stays the same: foundations, frontend, backend, data, quality, security. Only the tools change.

### Exercise 4 — Designing Checkpoint 1 (sample)

- **Concepts (10):** closures; `this` binding rules; event-loop ordering; promise error propagation; `==` versus `===`; `interface` versus `type`; `unknown` versus `any`; discriminated unions; HTTP idempotency; 401 versus 403.
- **Coding:** easy, `groupBy` with types; medium, a typed `retry(fn, { retries, backoffMs })` with exponential backoff; hard, a concurrency-limited `mapLimit(items, limit, fn)` that preserves result order.
- **Debugging:** a function using `forEach` with `async` callbacks that returns before the work finishes; the fix uses `for…of` with `await`, or `Promise.all` over `map`.
- **Implementation:** a typed client for a paginated REST API that fetches all pages, handles 429 responses with `Retry-After`, and has tests with a mocked `fetch`.
- **Marking:** each concept is worth 1 point (correct and explained); each coding task is worth 2–4 points (correctness, tests, clarity); debugging is worth 3 points (root cause, fix, explanation); implementation is worth 5 points. The pass mark is 75%, with no zero in any part.
