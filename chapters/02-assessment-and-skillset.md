# Skills Assessment and the Job-Ready Skill Set

> **Chapter goal:** measure where you stand today with observable evidence rather than impressions, define the minimum skill set a team can rely on before and after you join, and set up the learning tracker that the rest of the book uses.

## Why assess before learning — 🔴 P1

Strong academic backgrounds create a specific risk: you recognise almost every topic, so everything *feels* familiar. Familiarity is not proficiency. Teams do not ask whether you have heard of database indexes. They ask you to find out why the purchase-order screen takes eight seconds to load and fix it without breaking anything.

An honest assessment does three things:

1. It finds the **foundational gaps** that slow everything else down. Weak JavaScript makes React, Node.js and testing all harder.
2. It stops you **re-studying what you already know**, which feels productive but is not.
3. It gives a **baseline** so that progress is visible after four, eight and twelve weeks.

> **Analogy:** a doctor orders tests before prescribing. Studying without an assessment is like taking medicine for symptoms you have not checked.

## The proficiency scale — 🔴 P1

Rate every skill on this five-level scale. Each level is defined by what you can **do**, not by what you have read.

| Level | Name | Observable behaviour |
|---|---|---|
| 0 | **Unaware** | Cannot explain what the tool or concept is for. |
| 1 | **Aware** | Can explain what it is and when it is used, but cannot use it without step-by-step guidance. |
| 2 | **Guided** | Can complete a small task with documentation, examples and some help. Makes typical beginner mistakes. |
| 3 | **Independent** | Can complete normal team tasks alone, with documentation but without help. Recognises and fixes common mistakes. Code passes review with minor comments. |
| 4 | **Fluent** | Works quickly and correctly, debugs non-obvious problems, reviews others' work, and explains trade-offs. |
| 5 | **Expert** | Designs systems around it, knows its internals and failure modes, and teaches it. |

**Target for a job-ready junior to mid-level full stack developer:** Level 3 in the core skills, Level 2 in secondary skills, Level 1 in the rest. Level 4 comes with months of real work.

> **Common mistake:** rating yourself by the hardest thing you have *read about* rather than the hardest thing you have *done unaided*. If you needed a tutorial open to build your last React app, you are at Level 2 in React, whatever you know about the virtual DOM.

## How academic knowledge transfers — 🟡 P2

Your degrees are a real advantage, but each piece of theory needs a practical counterpart before it becomes useful at work.

| Academic foundation | Professional counterpart | Where in this book |
|---|---|---|
| Operating systems: processes, threads, scheduling, memory | Node.js event loop and libuv thread pool, Java/C# thread pools, memory leaks, containers as isolated processes, Linux debugging | Chapters 5, 15, 32, 40 |
| Computer networks: TCP/IP, DNS, TLS | HTTP semantics, CORS, cookies, reverse proxies, load balancers, timeouts and retries, TLS certificates | Chapters 25, 26, 36 |
| DBMS: relational algebra, normalisation, transactions | SQL fluency, indexes and query plans, isolation anomalies in real code, migrations, connection pools, N+1 queries | Chapters 21–24 |
| DSA | Choosing data structures in everyday code, complexity of database queries and loops, caching | Chapter 8 |
| Computer architecture | Latency numbers, caches, why I/O dominates, serialization costs | Chapters 23, 42 |
| Information security (M.Tech) | OWASP risks in real frameworks, secure session handling, secrets management, threat modelling, code review for security | Chapters 26, 38 |
| Software engineering coursework | Git workflows, code review, testing strategy, CI/CD, requirements, estimation | Chapters 28–31, 53 |

> **Professional note:** your information-security background is a genuine differentiator in a security-sensitive company. Most junior developers treat security as someone else's job. A developer who writes secure code by default, and can review others' code for security issues, earns trust quickly.

## The self-assessment — 🔴 P1

Work through each area below. For each one:

1. Answer the **diagnostic questions** out loud or in writing, **without looking anything up**.
2. Do the **practical check**, timed and without tutorials. Documentation for exact API names is allowed.
3. Assign your level using the scale above.

Be strict. Answers with "I think" or "something like" count as Level 1 or 2.

### Area 1: JavaScript

Diagnostic questions:

- What is a closure? Show one bug closures cause and one feature they make possible.
- Predict the output order of `console.log`, `setTimeout(…, 0)`, `Promise.resolve().then(…)` and `queueMicrotask(…)` in one script, and explain why.
- What does `this` refer to in a method passed as a callback, and how do you fix it?
- What is the difference between `==` and `===`, between `null` and `undefined`, and between shallow and deep copies?

Practical check (30 minutes): write `debounce(fn, ms)`, then a function that fetches three URLs in parallel, returns all results, and still reports which ones failed. *Hint: `Promise.allSettled`.*

### Area 2: TypeScript

Diagnostic questions:

- What is the difference between `interface` and `type`? Between `unknown` and `any`?
- What is a discriminated union, and how does the compiler narrow it?
- Write the type of a function `pick(obj, keys)` that returns only the given keys.

Practical check (30 minutes): type an API response `Result<T>` that is either `{ ok: true; data: T }` or `{ ok: false; error: string }`, and write a function that handles both cases with exhaustive narrowing.

### Area 3: Frontend and React

Diagnostic questions:

- Why does React re-render, and what do `useMemo`, `useCallback` and `React.memo` actually prevent?
- When does `useEffect` run, and what is a cleanup function for? Give a race-condition example.
- Where would you keep server data, form state, and global UI state, and why?

Practical check (60 minutes): build a searchable, paginated list that fetches from a public API, shows loading and error states, debounces the search box, and cancels stale requests.

### Area 4: Backend

Diagnostic questions:

- Walk through what happens between an HTTP request arriving at a Node.js (or Java) server and the response leaving it.
- What is middleware? How would you implement authentication, validation and centralised error handling?
- How do you avoid blocking the Node.js event loop?

Practical check (60 minutes): build a REST API with create, read, update, delete and list (with filtering and pagination) for one resource, with input validation, correct status codes and a consistent error format.

### Area 5: SQL and databases

Diagnostic questions:

- Explain the difference between `WHERE` and `HAVING`, `INNER` and `LEFT JOIN`, and when to use a window function.
- How does a composite index on `(a, b)` help `WHERE a = ? AND b > ?` but not `WHERE b = ?`?
- What happens when two transactions update the same row at once? What is a lost update and how do you prevent it?

Practical check (45 minutes): given `employees(id, name, dept_id, salary, manager_id)` and `departments(id, name)`, write queries for: the top three salaries per department; employees earning more than their manager; departments with no employees; and a running total of salary by hire date.

### Area 6: Git and teamwork

Diagnostic questions:

- What is the difference between merge and rebase? When is rebasing dangerous?
- How do you undo a commit that is already pushed to a shared branch?
- Describe how you would resolve a merge conflict in a file you did not write.

Practical check (20 minutes): in a scratch repository, create a feature branch, make three commits, squash them into one, rebase onto an updated `main`, and resolve a deliberate conflict.

### Area 7: Docker and deployment

Diagnostic questions:

- What is the difference between an image and a container? Why are multi-stage builds used?
- Why does a container that works locally fail in production with "connection refused" to the database?
- What does a reverse proxy do in front of an application server?

Practical check (45 minutes): containerise the API from Area 4 with a multi-stage Dockerfile, and run it with PostgreSQL using Docker Compose.

### Area 8: Cloud

Diagnostic questions:

- What are IAM roles, and why are they better than access keys stored in code?
- What is the difference between a public and a private subnet?
- Where would you store database passwords for an application running in the cloud?

Practical check: explain, with a diagram, how you would deploy a React frontend, an API and a PostgreSQL database on AWS or Azure, including networking and secrets.

### Area 9: Testing

Diagnostic questions:

- What is the difference between unit, integration and end-to-end tests? What does each catch that the others miss?
- When is mocking harmful?
- What makes a test flaky, and how do you fix it?

Practical check (45 minutes): write unit tests for a pure function, an integration test for one API endpoint against a real database in a container, and one React component test that uses user-visible queries.

### Area 10: Debugging and production

Diagnostic questions:

- A page that was fast yesterday is slow today. List, in order, what you would check.
- How do you find a memory leak in a Node.js or browser application?
- What is the difference between logs, metrics and traces?

Practical check: take any small app, introduce a bug, and practise finding it with the debugger and the browser Network tab instead of `console.log`.

## Recording the result — 🔴 P1

Record your levels in a table like this one. The **Evidence** column is mandatory: a level without evidence is a guess.

| Area | Level (0–5) | Evidence (what you did, how long it took, what you needed help with) | Biggest gap |
|---|---|---|---|
| JavaScript | | | |
| TypeScript | | | |
| Frontend / React | | | |
| Backend | | | |
| SQL / databases | | | |
| Git / teamwork | | | |
| Docker / deployment | | | |
| Cloud | | | |
| Testing | | | |
| Debugging / production | | | |

**Choosing what to study first.** Start with the **lowest-scored area that other areas depend on**. Dependencies run roughly like this:

```mermaid
flowchart TB
    JS["JavaScript"] --> TS["TypeScript"]
    JS --> FE["Frontend / React"]
    JS --> BE["Backend (Node.js)"]
    HTTP["HTTP and REST"] --> FE
    HTTP --> BE
    SQL["SQL"] --> BE
    TS --> FE
    TS --> BE
    GIT["Git"] --> TEAM["Team delivery"]
    BE --> TEST["Testing"]
    FE --> TEST
    BE --> DOCKER["Docker and deployment"]
    DOCKER --> CLOUD["Cloud and production"]
    TEST --> TEAM
    CLOUD --> TEAM
```

If JavaScript is at Level 2, fix that before React or Node.js, even if React feels more urgent. Every hour spent on JavaScript fundamentals pays back in every later chapter.

## The minimum job-ready skill set — 🔴 P1

"Job-ready" means a team can give you a normal ticket and expect a correct, reviewed, tested change within a reasonable time, with questions but without hand-holding.

### Before joining (or in the first two weeks)

These are the **non-negotiables**: they apply whatever the stack turns out to be.

| Skill | Target level | Concretely, you can… |
|---|---|---|
| JavaScript (ES2015+) | 3 | Use closures, promises, async/await, modules, array methods and error handling correctly; explain the event loop |
| TypeScript basics | 2–3 | Type functions, objects, unions, generics; read compiler errors and fix them |
| HTML, CSS, accessibility basics | 3 | Build a responsive form and layout with Flexbox and Grid; semantic markup and labels |
| One frontend framework (React) | 3 | Build components with state, effects, forms, routing and data fetching; avoid common hook bugs |
| HTTP and REST | 3 | Choose methods and status codes, design resource URLs, debug requests in the Network tab, explain CORS |
| One backend framework (Node.js/Express or NestJS) | 3 | Build a validated, layered REST API with error handling and authentication |
| SQL | 3 | Write joins, aggregates, subqueries and window functions; design a normalised schema; read a basic query plan |
| Git | 3 | Branch, commit well, rebase, resolve conflicts, open and respond to pull requests |
| Testing | 2 | Write unit and integration tests with Jest or Vitest; one component test |
| Debugging | 2–3 | Use the browser DevTools and the Node.js/IDE debugger, read stack traces, bisect a problem |
| Security basics | 3 | Prevent injection and XSS, hash passwords, handle tokens and cookies safely, never commit secrets |

### First 90 days after joining

Once the actual stack is known, these become the priorities:

| Skill | Target level | Notes |
|---|---|---|
| **The team's actual stack** | 3 | Use Chapter 54 to map your skills onto it. Expect two to four weeks per new framework at full-time pace. |
| The company's domain processes | 2 | Procurement, inventory, production, quality, maintenance, approvals (Chapter 45) |
| Integration with core systems (likely SAP) | 2 | Reading and posting data through approved APIs, idempotency, reconciliation (Chapters 1, 46) |
| Docker and the team's deployment process | 2–3 | Build, run and debug the team's containers or deployment scripts |
| CI/CD | 2 | Read and modify the pipeline; fix failing builds |
| Logging and monitoring | 2 | Find a request in the logs, read dashboards, add useful log lines |
| Code review | 2–3 | Give and receive actionable review comments |

### Six to twelve months

| Skill | Target level |
|---|---|
| Second backend language (Java/Spring Boot or C#/.NET, whichever the company uses less) | 2 |
| System design for internal applications | 2–3 |
| Performance tuning (database and frontend) | 3 |
| Cloud services used by the team | 2–3 |
| Event-driven integration (queues, Kafka) if used | 2 |
| Mentoring and estimation | 2 |

> **In the enterprise:** in an SAP-centred manufacturing company, the developers who become indispensable are rarely the ones who know the newest framework. They understand both the business process (for example, how a purchase requisition becomes a purchase order, then a goods receipt, then an invoice) and the systems that implement it, and they can build reliable software between the two.

## The extended competency map — 🟡 P2

Beyond the core stack, backend and full stack engineers are increasingly expected to understand the following competencies. The roadmap in Chapter 3 schedules them by priority; not all deserve equal depth at the start of your career.

| Competency | Priority for you | Target in 6 months | Main chapters |
|---|---|---|---|
| API design (REST, OpenAPI, versioning; gRPC awareness) | High | 3 | 25, 27 |
| Authentication and authorisation (sessions, JWT, OAuth 2.0, OIDC, RBAC) | High | 3 | 26 |
| Databases (modelling, indexing, transactions, migrations) | High | 3 | 21–24 |
| Caching (Redis, HTTP caching, CDN, invalidation, TTL) | Medium | 2–3 | 23, 25 |
| Security (OWASP, hashing, encryption, TLS, Zero Trust) | High | 3 | 26, 38 |
| Observability (logs, metrics, traces, alerts) | Medium | 2 | 37 |
| Testing and test automation | High | 3 | 29 |
| Git workflows and code review | High | 3 | 28, 53 |
| Debugging and profiling | High | 3 | 30 |
| Requirements engineering and domain modelling | Medium–High | 2–3 | 31, 45 |
| OOP, SOLID and design patterns | Medium | 3 | 39 |
| DSA (practical) | Medium | 3 | 8 |
| Concurrency | Medium | 2 | 40 |
| Event-driven systems (Kafka, RabbitMQ) | Medium–Low | 2 | 41 |
| Distributed systems | Medium–Low | 2 | 43 |
| Cloud and DevOps (Docker, Kubernetes, CI/CD) | Medium | 2–3 | 33–36 |
| AI integration (LLM APIs, embeddings, RAG, vector databases) | Low–Medium | 2 | 47 |

## The learning tracker — 🔴 P1

The tracker in Appendix E lists every topic in the book. Each topic moves through these states:

| Status | Meaning | What moves it forward |
|---|---|---|
| **Not started** | Not studied yet | Begin studying |
| **Learning** | Reading, running examples | Finish the chapter's examples yourself |
| **Practised** | Did some exercises with help or solutions | Solve the exercises unaided |
| **Demonstrated** | Solved exercises unaided, or built something that uses it, or explained it correctly in a review session | Use it in a project or real ticket |
| **Solid** | Used it in a project or at work, and can debug problems with it | Keep it fresh with spaced revision |

Two rules make the tracker useful:

1. **A topic is never marked complete because it was explained or read.** It reaches *Demonstrated* only after you show understanding through exercises, implementation or a correct explanation under questioning.
2. **Every status change records evidence**: a link to code, the exercise numbers solved, or notes from a review session.

> **Professional note:** this is also how good teams work. A ticket is not done because code was written. It is done when it is reviewed, tested, merged and verified, and the evidence is visible to others.

## Revision notes

- Assess with **observable behaviour**: questions answered without lookup and practical tasks done unaided.
- Use the 0–5 scale. Target Level 3 in core skills before or soon after joining.
- Study the **lowest-scored foundational area first**. JavaScript, HTTP and SQL underpin almost everything.
- The minimum job-ready set is stack-independent: JavaScript/TypeScript, HTML/CSS, one frontend framework, HTTP/REST, one backend framework, SQL, Git, testing, debugging and security basics.
- Topics in the tracker move to *Demonstrated* only with evidence.

## Exercises

1. **[Professional, Easy]** Complete the full self-assessment in this chapter, including every practical check, and fill in the results table with evidence. Note how long each practical check took.
2. **[Concept, Easy]** For each of your three lowest-rated areas, write one sentence explaining which later skills it blocks, using the dependency diagram.
3. **[Concept, Medium]** Choose three academic topics from your degrees and, for each, describe a production problem where that knowledge would help you diagnose the cause. Be specific: name the symptom, the tool you would use, and the concept that explains it.
4. **[Professional, Medium]** Write a one-page "skills statement" you could share with your new manager: current levels, evidence, and your plan for the first 90 days. Keep it factual and avoid inflated claims.
5. **[Build, Medium]** Turn the tracker states into a small TypeScript module: a `Topic` type, a `Status` union, and a function `advance(topic, evidence)` that refuses to move a topic to `Demonstrated` or `Solid` without evidence. Write three unit tests.

<!-- SOLUTIONS -->

### Exercise 1 — Completing the self-assessment

There is no single correct answer. A good result has these properties:

- Every level has **evidence** next to it, for example: "SQL: 3. Wrote all four queries in 35 minutes; needed to look up window function syntax for the running total."
- Practical checks were done **without tutorials**. If you used one, the level drops by one.
- The time taken is recorded. Speed matters in team settings, and timing makes improvement measurable when you repeat the assessment in eight weeks.
- At least one area is rated **lower than you expected**. An assessment with no surprises was probably not strict enough.

### Exercise 2 — Blocked skills (example)

- *JavaScript at Level 2* blocks TypeScript (which is JavaScript plus types), React (closures cause stale-state bugs) and Node.js (async error handling). It is the first priority.
- *SQL at Level 2* blocks backend work, because most backend bugs in data-heavy applications are query bugs (N+1 queries, missing indexes, wrong joins), and it blocks reporting and dashboard work.
- *Docker at Level 1* blocks local development of multi-service systems and understanding of deployment. It can wait until the backend is solid, because it depends on having something to containerise.

### Exercise 3 — Theory to production (sample answers)

1. **Operating systems, thread pools.** Symptom: a Node.js API's latency spikes when users export reports, although CPU looks moderate. Tools: event-loop lag metrics, `--prof` or the Inspector profiler. Concept: the export does synchronous CPU work (or uses many `fs` or `crypto` calls that saturate libuv's default four-thread pool), so the single event-loop thread cannot serve other requests. Fix: stream the work, move it to a worker thread or job queue, or increase `UV_THREADPOOL_SIZE` when the pool is the bottleneck.
2. **Networks, TCP and TLS.** Symptom: intermittent 502 errors behind a load balancer. Tools: load-balancer logs, `curl -v`, server keep-alive settings. Concept: the application server's keep-alive timeout is shorter than the load balancer's idle timeout, so the balancer reuses a connection the server has just closed. Fix: set the server's keep-alive timeout longer than the balancer's.
3. **DBMS, isolation levels.** Symptom: stock occasionally goes negative although the code checks the quantity before deducting it. Tools: application logs with request IDs, database logs. Concept: a lost update or write skew under concurrent transactions (check-then-act). Fix: an atomic conditional update (`UPDATE … SET qty = qty - ? WHERE id = ? AND qty >= ?`), row locks (`SELECT … FOR UPDATE`), or optimistic version checks.

### Exercise 4 — Skills statement (outline)

A good statement is short and evidence-based:

- **Current strengths:** CS fundamentals; security background; JavaScript at Level 3 (with evidence); SQL at Level 3.
- **Developing:** React at Level 2 (built X with guidance); Docker at Level 1.
- **First 90 days:** learn the team's stack to Level 3 by the end of month two; learn the main business processes; ship small tickets from week two; pair with a senior for the first code reviews.
- **What I need:** access to architecture documentation, a buddy for the first month, and feedback after early reviews.

Avoid adjectives such as "expert" or "proficient" without evidence. Managers trust accurate self-assessment more than confident claims.

### Exercise 5 — Tracker module

```ts
export type Status = 'not-started' | 'learning' | 'practised' | 'demonstrated' | 'solid';
export interface Evidence { kind: 'exercise' | 'project' | 'review' | 'work'; ref: string; date: string }
export interface Topic { id: string; title: string; status: Status; evidence: Evidence[] }

const ORDER: Status[] = ['not-started', 'learning', 'practised', 'demonstrated', 'solid'];

export function advance(topic: Topic, evidence?: Evidence): Topic {
  const i = ORDER.indexOf(topic.status);
  if (i === ORDER.length - 1) return topic;                  // already solid
  const next = ORDER[i + 1];
  const needsEvidence = next === 'demonstrated' || next === 'solid';
  if (needsEvidence && !evidence) {
    throw new Error(`Moving "${topic.title}" to ${next} requires evidence`);
  }
  if (next === 'solid' && evidence && !['project', 'work'].includes(evidence.kind)) {
    throw new Error('Solid requires use in a project or at work');
  }
  return { ...topic, status: next, evidence: evidence ? [...topic.evidence, evidence] : topic.evidence };
}
```

```ts
import { describe, it, expect } from 'vitest';
import { advance, type Topic } from './tracker';

const t = (status: Topic['status']): Topic => ({ id: 'js-closures', title: 'Closures', status, evidence: [] });

describe('advance', () => {
  it('moves learning -> practised without evidence', () => {
    expect(advance(t('learning')).status).toBe('practised');
  });
  it('refuses practised -> demonstrated without evidence', () => {
    expect(() => advance(t('practised'))).toThrow(/requires evidence/);
  });
  it('requires project or work evidence for solid', () => {
    const ev = { kind: 'exercise' as const, ref: 'Ex 4.3', date: '2026-12-20' };
    expect(() => advance(t('demonstrated'), ev)).toThrow(/project or at work/);
  });
});
```

The design choice worth noticing: `advance` returns a new object instead of mutating its input, which makes it easy to test and safe to use in React state.
