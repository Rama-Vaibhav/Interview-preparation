# Backend Architecture: Layers, Boundaries and the Modular Monolith

> **Chapter goal:** structure a backend so that it is still easy to change after five years and fifty developers. You will learn where each kind of code belongs (layers, and ports and adapters); how to draw module boundaries and enforce them with tests; where transactions start and end; and how to make side effects reliable with idempotency keys and a transactional outbox. You will also learn to record decisions as architecture decision records and to draw C4 diagrams. The ideas apply in every stack. The running example is a TypeScript modular monolith, and the end of the chapter maps it to NestJS, Spring Boot and ASP.NET Core.

## Why architecture matters — 🔴 P1

Software architecture is the set of decisions that are expensive to change later. They include how the code is divided, what may depend on what, where data lives, how the parts communicate, and what happens when something fails. Frameworks come and go every few years; these decisions outlive them. An internal business system at a manufacturing company is commonly in service for ten or twenty years, and over that time many developers who never met its authors will change it.

At a manufacturer, a backend rarely stands alone. Chapter 1 verified from Solar Industries' annual reports that the group runs a customised SAP S/4HANA and that "all data is maintained in SAP". Anything you build is therefore likely to read from or post to the ERP. *How* Solar's applications integrate with SAP is not public (hypothesis H1 in Chapter 1). Approvals, audit trails, several plants and many user roles add rules that must hold in every part of the system.

Without deliberate architecture, a codebase drifts into what Brian Foote and Joseph Yoder called a *big ball of mud*. You can recognise it by its symptoms:

- A change to the purchase-requisition screen breaks the stock report, because both go through the same 3,000-line service and read the same tables.
- The tests need a full database and take twenty minutes, so people stop running them.
- Nobody can say which code sends emails, so a refactoring sends them twice or not at all.
- An ERP outage takes down the whole portal, because every screen calls the ERP synchronously and nothing has a timeout.

Architecture is mainly about managing dependencies so that a change stays local. Diagrams and folder names only help to the extent that they do that.

> **Professional note:** in your first weeks you will not choose the architecture; you will discover it. Five steps help. (1) List the deployable units (repositories, services, scheduled jobs, databases) and draw them as boxes. (2) Pick one feature and trace a request from the screen to the database and back, noting every file it passes through. (3) Find where database transactions begin and end. (4) Find where emails, messages and ERP calls are made. (5) Read the architecture decision records or wiki pages, then ask a senior engineer what they would change if they could. Steps 1 and 4 give you a C4 container diagram (described later in this chapter), which is a useful first contribution.

> **Note:** every listing in this chapter comes from one TypeScript project. It was type-checked with TypeScript 7.1.2 (`strict`, `erasableSyntaxOnly`) and its 24 Vitest 5.1.2 tests were run on Node.js 24.12, with Express 5.3.0, node-postgres 8.23.1 and Zod 4.6.7. Twelve of the tests run against PostgreSQL 19 (PGlite 0.6.3, PostgreSQL compiled to WebAssembly) through the same `pg` driver that production code uses. PGlite serves one connection at a time. Behaviour that needs two concurrent transactions (row locks, `SKIP LOCKED`, a duplicate request waiting on a unique key) is therefore explained from PostgreSQL's documented behaviour rather than tested. Every response, row and error message shown is real output from the project.

## Quality attributes: what the architecture is for — 🔴 P1

Functional requirements say *what* a system does. Quality attributes, also called non-functional requirements, say *how well* it does it. Architecture is driven mostly by quality attributes. They conflict with one another, so every architecture is a set of trade-offs.

| Attribute | The question it answers | Typical tactics | What the tactics cost |
|---|---|---|---|
| Maintainability | Can a developer change one feature without breaking others? | Modules with clear boundaries, dependency rules, tests | Some indirection; discipline |
| Testability | Can the business rules be tested in milliseconds, without a database? | Domain code without I/O; ports with fakes | Interfaces and wiring code |
| Reliability | Does a crash or timeout lose work, or do it twice? | Transactions, idempotency keys, an outbox, retries with backoff | Extra tables and background processes |
| Availability | Does an ERP outage stop the plant portal? | Timeouts, circuit breakers, asynchronous integration | Eventual consistency; more moving parts |
| Performance and scalability | Does month-end closing still respond in time? | Indexes, caching, read models, more instances | Complexity; stale data |
| Security | Can users approve their own purchases, or see another plant's data? | Authorization rules in the domain, least privilege, input validation | Development time |
| Auditability | Can we prove who changed what, when and why? | Append-only history, domain events, immutable logs | Storage; care with personal data |
| Operability | Can the on-call engineer see what is wrong at 2 a.m.? | Structured logs, metrics, traces, health checks, runbooks | Instrumentation work |
| Deployability | Can we release a fix on a Tuesday afternoon without fear? | Automated tests, CI/CD, backward-compatible migrations, feature flags | Pipeline work |
| Cost | What does the system cost to run and to change? | Fewer moving parts; managed services where they fit | — |

Rank the attributes for each system. A plant approval workflow puts auditability, security and reliability above raw speed. A machine-data dashboard (Project 4) puts throughput and freshness higher.

The organisation shapes the architecture as well. In 1968 Melvin Conway observed that the structure of a system tends to mirror the communication structure of the organisation that builds it. This is now called **Conway's law**. If one team owns procurement and another owns inventory, module boundaries that match the teams will hold up. Boundaries that cut across teams will erode.

## Layered architecture — 🔴 P1

The most common structure in enterprise code is a stack of horizontal layers. Each layer has one kind of responsibility and calls the layer below it.

```mermaid
flowchart LR
    PR["Presentation<br/>controllers, routes,<br/>views"] --> BL["Business logic<br/>services, entities,<br/>rules"]
    BL --> DA["Data access<br/>repositories, SQL,<br/>ORM mappings"]
    DA --> DB[("Database")]
```

Modern descriptions split the business layer into two, which gives four layers:

| Layer | Responsible for | Must not |
|---|---|---|
| Presentation (the edge) | HTTP: routes, checking the shape of input, status codes, serialisation | Contain business rules, open transactions or run SQL |
| Application | Use cases: load data, call the domain, save, publish events; the transaction boundary; coarse authorization | Know about HTTP: no request objects, no status codes |
| Domain | Business concepts, rules and invariants | Know about HTTP, SQL, frameworks or the system clock |
| Infrastructure | Database access, ERP and email clients, message brokers | Make business decisions |

Under *strict* layering, each layer may call only the one directly below it. Under *relaxed* layering, a layer may skip a level; a read-only report, for example, may go from the application layer straight to a SQL view. Most teams relax the rule for reads and keep it strict for writes.

### Transaction script or domain model?

In *Patterns of Enterprise Application Architecture* (2002), Martin Fowler describes two ways to organise business logic:

| | Transaction script | Domain model |
|---|---|---|
| Shape | One procedure per request: read data, apply rules with `if` statements, write data | Objects that hold data and enforce their own rules: `requisition.approve(approver)` |
| Strength | Simple and obvious; little design up front | Each rule lives in one place; rules can interact without chaos |
| Weakness | Rules get duplicated across procedures as they multiply | More design and more code to start with |
| Use for | Maintenance screens, simple CRUD, reports | The core workflows: approvals, stock movements, quality decisions |

Most real codebases mix the two, and that is fine. The skill is to notice when a transaction script has grown enough rules to deserve a domain model.

> **Common mistake:** the *anemic domain model*: entity classes with nothing but getters and setters, and every rule in 2,000-line "service" classes. The rules end up scattered and duplicated. The approval-limit check then exists in the web controller, the bulk-upload job and the mobile API, each slightly different. If you find the same `if` in three places, it belongs on the entity.

The naive layered design has four common problems:

1. **Dependencies point toward the database.** The business code imports the ORM, so its tests need a database, and schema details leak upward.
2. **Sinkhole layers.** Requests pass through layers that only forward calls. A layer that never adds anything is not earning its keep.
3. **Entities double as API contracts.** When the entity is serialised straight to JSON, adding a column changes the public API (Chapter 25).
4. **Package by layer.** With folders named `controllers/`, `services/` and `repositories/` of eighty files each, one feature is spread across all of them, and any service may call any repository.

The next sections fix the first and the last.

## Ports and adapters: pointing dependencies inward — 🔴 P1

The dependency inversion principle (the D in SOLID; Chapter 39) says that high-level policy should not depend on low-level details; both should depend on abstractions. Applied to a whole application, it gives this rule. The business code defines interfaces for what it needs from the outside world. These interfaces are called **ports**. Infrastructure code implements them; the implementations are called **adapters**. Source-code dependencies then point *inward*, toward the business rules, even though at run time the calls still go out to the database.

```mermaid
flowchart TB
    DRV["Driving adapters: they call the core<br/>HTTP routes, scheduled jobs, message consumers, tests"]
    subgraph Core["Application core"]
        UC["Use cases<br/>raiseRequisition, approveRequisition"]
        DM["Domain<br/>PurchaseRequisition"]
        PO["Ports (interfaces)<br/>RequisitionRepository, ApprovalLimits,<br/>publish events, Clock"]
        UC --> DM
        UC --> PO
    end
    DRN["Driven adapters: the core calls them through its ports<br/>PostgreSQL repositories, outbox writer, in-memory fakes, ERP client"]
    DRV -- "call" --> UC
    PO -. "implemented by" .-> DRN
```

The dotted arrow reads "implemented by". In the source code, each adapter imports the port it implements, so the dependency points inward. *Driving* (primary) adapters call the core: HTTP routes, scheduled jobs, message consumers and tests. *Driven* (secondary) adapters are called by the core through its ports: repositories, the ERP client, the mail sender. Because the core depends only on its own ports, you can test it with fakes and swap an adapter without touching business code. That might mean an ERP sandbox in the test environment and the real ERP in production.

The idea has several names, and in conversation engineers use them almost interchangeably:

| Style | Picture | Distinctive idea |
|---|---|---|
| Layered (n-tier) | Horizontal layers, top to bottom | Separation by technical concern; dependencies point down, toward the database |
| Hexagonal, or ports and adapters (Alistair Cockburn, 2005) | A core with ports, surrounded by adapters | Driving and driven sides; the core runs and is tested without any adapter |
| Onion (Jeffrey Palermo, 2008) | Rings: domain model at the centre, then domain services, application services, and infrastructure and UI outside | The domain model depends on nothing |
| Clean architecture (Robert C. Martin, 2012) | Rings: entities, use cases, interface adapters, frameworks and drivers | "The dependency rule": source-code dependencies point only inward |
| Vertical slices (Jimmy Bogard, 2018) | Feature folders, each a thin slice through all the layers | Organise by feature, and share as little as possible between slices |

What matters is the dependency rule and its consequences, not which diagram a team draws.

### The running example: purchase requisitions

The rest of this chapter builds one small system. A **purchase requisition** is an internal request to buy materials; once approved, purchasing turns it into a purchase order, often in the ERP. The rules are:

1. A requisition has one or more lines (material, quantity, unit price). It is submitted when it is raised.
2. Someone other than the requester must approve or reject it. This is the *maker–checker* principle (Chapter 46).
3. The approver's approval limit at that plant must cover the total.
4. Once a requisition has been decided, it cannot be decided again.
5. When a requisition is approved, the requester gets an email.
6. Retrying a request must never create a second requisition.

```text
src/
  main.ts                            composition root: wires everything together
  app.ts                             the Express app and the one error-to-HTTP mapping
  platform/                          shared technical code, no business rules
    db.ts  clock.ts  errors.ts  auth.ts  outbox.ts  idempotency.ts
  modules/
    procurement/
      index.ts                       the module's public API
      domain/requisition.ts          entity, rules and events; no I/O
      application/ports.ts           what the use cases need from outside
      application/use-cases.ts       raiseRequisition, approveRequisition
      infrastructure/pg-unit-of-work.ts   PostgreSQL adapters
      http/routes.ts                 the Express adapter
    notifications/
      index.ts  ports.ts  requisition-approved.ts  adapters.ts
migrations/001_initial.sql
test/
  requisition.test.ts  use-cases.test.ts  outbox.test.ts  http.test.ts  architecture.test.ts
```

Read the tree from the top. A newcomer sees *procurement* and *notifications* before any technical word. Robert C. Martin calls this a *screaming architecture*: the structure shouts what the system does, not which framework it uses. Inside each module, the folders follow the layers from the previous section.

## The domain: rules without I/O — 🔴 P1

Eric Evans' *Domain-Driven Design* (2003) gives a vocabulary for this layer. You need only a few terms at first:

| Term | Meaning | In the example |
|---|---|---|
| Entity | Has an identity that stays the same while its data changes | `PurchaseRequisition`, identified by its `id` |
| Value object | Defined only by its values; immutable and replaceable | `Line`, `Approver`, an amount in paise |
| Aggregate | A cluster of objects that change together, with one root that guards the invariants. It is the unit of consistency, and of transactions | The requisition with its lines |
| Invariant | A rule that must always hold | "The approver is not the requester"; "the total is within the limit" |
| Domain event | A fact that has happened, named in the past tense, that others may react to | `RequisitionApproved` |
| Repository | Loads and saves whole aggregates, as if they were in a collection | `RequisitionRepository` |
| Domain service | A rule that belongs to no single entity | Choosing an approver by plant and amount |
| Application service (use case) | Coordinates one user action: load, call the domain, save, publish | `approveRequisition` |

The requisition aggregate:

```ts
// src/modules/procurement/domain/requisition.ts
import { DomainError } from '../../../platform/errors.js';

export type Status = 'submitted' | 'approved' | 'rejected';

export interface Line {
  readonly materialId: string;
  readonly quantity: number;          // whole units of the material's base unit
  readonly unitPricePaise: number;    // money as an integer count of paise, never a float
}

export interface Approver {
  readonly userId: string;
  readonly limitPaise: number;        // the largest total this person may approve
}

/** Published when a requisition is approved. Other modules rely on this shape. */
export interface RequisitionApproved {
  readonly type: 'procurement.requisition-approved';
  readonly requisitionId: string;
  readonly plantCode: string;
  readonly totalPaise: number;
  readonly requestedBy: string;
  readonly approvedBy: string;
  readonly approvedAt: string;        // ISO 8601, UTC
}

export interface RequisitionState {
  readonly id: string;
  readonly plantCode: string;
  readonly requestedBy: string;
  readonly lines: readonly Line[];
  readonly status: Status;
  readonly decidedBy: string | null;
  readonly version: number;           // for optimistic concurrency; repositories manage it
}

const rupees = (paise: number) =>
  `₹${(paise / 100).toLocaleString('en-IN', { minimumFractionDigits: 2 })}`;

export class PurchaseRequisition {
  #state: RequisitionState;

  private constructor(state: RequisitionState) {
    this.#state = state;
  }

  /** A new requisition, submitted for approval. */
  static raise(id: string, plantCode: string, requestedBy: string, lines: readonly Line[]) {
    if (lines.length === 0) {
      throw new DomainError('invalid', 'no-lines', 'A requisition needs at least one line');
    }
    for (const { quantity, unitPricePaise } of lines) {
      if (!Number.isSafeInteger(quantity) || quantity <= 0
        || !Number.isSafeInteger(unitPricePaise) || unitPricePaise < 0) {
        throw new DomainError('invalid', 'bad-line',
          'Quantities must be positive whole numbers and prices whole paise');
      }
    }
    return new PurchaseRequisition({ id, plantCode, requestedBy, lines: [...lines],
      status: 'submitted', decidedBy: null, version: 0 });
  }

  /** Rebuilds a requisition from storage. Only repositories call this. */
  static restore(state: RequisitionState) {
    return new PurchaseRequisition(state);
  }

  get id() { return this.#state.id; }
  get status() { return this.#state.status; }
  get state() { return this.#state; }          // an immutable snapshot, for repositories

  get totalPaise() {
    return this.#state.lines.reduce((sum, l) => sum + l.quantity * l.unitPricePaise, 0);
  }

  approve(approver: Approver, now: Date): RequisitionApproved {
    this.#checkCanDecide(approver.userId);
    if (this.totalPaise > approver.limitPaise) {
      const [total, limit] = [rupees(this.totalPaise), rupees(approver.limitPaise)];
      throw new DomainError('forbidden', 'over-approval-limit',
        `The total of ${total} is above your approval limit of ${limit}`);
    }
    this.#state = { ...this.#state, status: 'approved', decidedBy: approver.userId };
    return {
      type: 'procurement.requisition-approved',
      requisitionId: this.id,
      plantCode: this.#state.plantCode,
      totalPaise: this.totalPaise,
      requestedBy: this.#state.requestedBy,
      approvedBy: approver.userId,
      approvedAt: now.toISOString(),
    };
  }

  reject(userId: string): void {
    this.#checkCanDecide(userId);
    this.#state = { ...this.#state, status: 'rejected', decidedBy: userId };
  }

  #checkCanDecide(userId: string) {
    if (this.#state.status !== 'submitted') {
      throw new DomainError('conflict', 'already-decided',
        `Requisition ${this.id} is already ${this.#state.status}`);
    }
    if (userId === this.#state.requestedBy) {
      throw new DomainError('forbidden', 'self-approval',
        'Nobody may approve or reject their own requisition');
    }
  }
}
```

Five decisions in this file are worth copying:

- **No I/O and no framework.** The file imports only `DomainError`. It does not even read the clock: `approve` receives `now`, so tests can pass a fixed time.
- **Private state, changed only by methods that check the rules.** `#state` is a JavaScript private field, so no other code can set the status to `approved` directly. The `state` getter hands repositories a snapshot whose fields are all `readonly`. That is a pragmatic compromise; purists map to a separate persistence model instead.
- **Commands return events.** `approve` returns a `RequisitionApproved` event that describes what happened, and the use case decides what to do with it. A common alternative is for the entity to collect events in a list that the repository picks up. Both work.
- **Errors carry a kind and a code, not an HTTP status.** The domain says `forbidden` or `conflict`; only the edge maps kinds to status codes. The same domain can then serve a message consumer or a batch job.
- **Money as integers.** In floating point, `0.1 + 0.2` is `0.30000000000000004`. Store money as whole minor units (paise), or use a decimal type: `numeric` in PostgreSQL, `BigDecimal` in Java, `decimal` in C#. `Number.isSafeInteger` rejects values that a JavaScript number cannot hold exactly. The error message formats paise as rupees with Indian digit grouping: `₹2,250.00`, or `₹1,00,00,000.00` for one crore.

The tests need nothing but the language:

```ts
// test/requisition.test.ts
import { describe, expect, it } from 'vitest';
import { PurchaseRequisition } from '../src/modules/procurement/domain/requisition.js';

const lines = [
  { materialId: 'BOLT-M8', quantity: 500, unitPricePaise: 450 },     // ₹4.50 each
  { materialId: 'NUT-M8', quantity: 500, unitPricePaise: 120 },
];
const raise = () => PurchaseRequisition.raise('pr-1', 'NGP1', 'asha', lines);
const now = new Date('2026-12-18T09:30:00Z');

describe('PurchaseRequisition', () => {
  it('totals its lines in paise', () => {
    expect(raise().totalPaise).toBe(285_000);                          // ₹2,850.00
  });

  it('is approved by someone else within their limit', () => {
    const requisition = raise();
    const event = requisition.approve({ userId: 'ravi', limitPaise: 500_000 }, now);
    expect(requisition.status).toBe('approved');
    expect(event).toEqual({
      type: 'procurement.requisition-approved', requisitionId: 'pr-1', plantCode: 'NGP1',
      totalPaise: 285_000, requestedBy: 'asha', approvedBy: 'ravi',
      approvedAt: '2026-12-18T09:30:00.000Z',
    });
  });

  it.each([
    ['its requester', { userId: 'asha', limitPaise: 10_000_000 }, 'self-approval'],
    ['someone whose limit is too low', { userId: 'ravi', limitPaise: 100_000 },
      'over-approval-limit'],
  ])('cannot be approved by %s', (_who, approver, code) => {
    const requisition = raise();
    expect(() => requisition.approve(approver, now)).toThrow(expect.objectContaining({ code }));
    expect(requisition.status).toBe('submitted');      // a refused command changes nothing
  });

  it('is decided only once', () => {
    const requisition = raise();
    requisition.reject('ravi');
    expect(() => requisition.approve({ userId: 'meera', limitPaise: 500_000 }, now))
      .toThrow(expect.objectContaining({ kind: 'conflict', code: 'already-decided' }));
  });

  it('needs at least one line, with whole positive quantities', () => {
    expect(() => PurchaseRequisition.raise('pr-2', 'NGP1', 'asha', []))
      .toThrow('at least one line');
    const half = { materialId: 'CABLE-2C', quantity: 0.5, unitPricePaise: 9_000 };
    expect(() => PurchaseRequisition.raise('pr-3', 'NGP1', 'asha', [half]))
      .toThrow(expect.objectContaining({ code: 'bad-line' }));
  });
});
```

These six tests run in a few milliseconds. Each business rule has a test that names it. The `it.each` test also checks that a refused command leaves the requisition unchanged. That property is easy to break when someone "optimises" the order of the checks.

> **In the enterprise:** keep cheap rules in the database as well. The migration later in this chapter contains `CONSTRAINT no_self_decision CHECK (decided_by <> requested_by)`. If a bulk-update script, or a bug in another module, bypasses the domain, the database refuses the change: `new row for relation "requisitions" violates check constraint "no_self_decision"` (SQLSTATE 23514). The domain gives users the friendly message; the database is the last line of defence.

### Aggregates and transactions

A widely used rule of thumb, from Vaughn Vernon's essays on aggregate design (2011), is to **change one aggregate per transaction**. Other aggregates are referenced by ID and brought into line through events, which makes them *eventually consistent*. Small aggregates mean short transactions and few lock conflicts. Approving a requisition does not need to lock the budget, the material master and the supplier at the same time.

Break the rule when the business truly needs two changes to be atomic and both live in the same database. A stock transfer between two plants must debit one and credit the other together; Exercise 3 of Chapter 19 did exactly that in one transaction. When you can, a plain transaction beats an elaborate saga (Chapter 43).

> **Pitfall:** large aggregates. "The Plant aggregate contains all its materials, stock and orders" means that every change loads and locks far too much. Draw aggregate boundaries around invariants, by asking what must be consistent *immediately*.

## The application layer: use cases and units of work — 🔴 P1

The application layer coordinates. It loads aggregates through ports, calls domain methods, saves the results and publishes events, all inside one transaction. It is also where the decision about what forms one transaction is made. The use cases first declare what they need:

```ts
// src/modules/procurement/application/ports.ts
import type { RequestKey } from '../../../platform/idempotency.js';
import type { PurchaseRequisition, RequisitionApproved } from '../domain/requisition.js';

export interface RequisitionRepository {
  add(requisition: PurchaseRequisition): Promise<void>;
  find(id: string): Promise<PurchaseRequisition | null>;
  /** Saves changes. Fails with a conflict if someone else saved the requisition first. */
  update(requisition: PurchaseRequisition): Promise<void>;
}

export interface ApprovalLimits {
  /** The most a user may approve at a plant, in paise; 0 if they may not approve. */
  limitFor(userId: string, plantCode: string): Promise<number>;
}

export type ProcurementEvent = RequisitionApproved;

/** One database transaction, seen through the ports the use cases need. */
export interface ProcurementTx {
  readonly requisitions: RequisitionRepository;
  readonly approvalLimits: ApprovalLimits;
  /** Records events for other modules. They are delivered only if this transaction commits. */
  publish(events: readonly ProcurementEvent[]): Promise<void>;
  /** Runs `work` once per request key. A repeat gets the first result back. */
  once<T>(key: RequestKey | undefined, work: () => Promise<T>):
    Promise<{ result: T; replayed: boolean }>;
}

export interface UnitOfWork {
  /** Runs `work` in one transaction: commits if it returns, rolls back if it throws. */
  run<T>(work: (tx: ProcurementTx) => Promise<T>): Promise<T>;
}
```

`UnitOfWork` is the key port. It runs a piece of work in one transaction and gives it a `ProcurementTx`: repositories and other ports that all use that transaction. The use case can say "these steps are atomic" without knowing how atomicity is achieved. This is Fowler's *unit of work* pattern. ORMs implement a richer form of it: the persistence context in JPA (Chapter 18) and the `DbContext` in EF Core (Chapter 19).

The use cases:

```ts
// src/modules/procurement/application/use-cases.ts
import { randomUUID } from 'node:crypto';
import type { Clock } from '../../../platform/clock.js';
import { DomainError } from '../../../platform/errors.js';
import type { RequestKey } from '../../../platform/idempotency.js';
import { PurchaseRequisition, type Line } from '../domain/requisition.js';
import type { UnitOfWork } from './ports.js';

export interface RaiseRequisition {
  readonly plantCode: string;
  readonly lines: readonly Line[];
  readonly requestedBy: string;
  readonly requestKey?: RequestKey | undefined;
}

export interface ApproveRequisition {
  readonly requisitionId: string;
  readonly approverId: string;
}

export interface RequisitionSummary {
  readonly id: string;
  readonly status: string;
  readonly totalPaise: number;
}

export interface ProcurementDeps {
  readonly uow: UnitOfWork;
  readonly clock: Clock;
  readonly newId?: () => string;
}

export function makeProcurementUseCases({ uow, clock, newId = randomUUID }: ProcurementDeps) {
  async function raiseRequisition(command: RaiseRequisition) {
    const { plantCode, requestedBy, lines, requestKey } = command;
    return uow.run((tx) => tx.once(requestKey, async () => {
      const requisition = PurchaseRequisition.raise(newId(), plantCode, requestedBy, lines);
      await tx.requisitions.add(requisition);
      return summarize(requisition);
    }));
  }

  async function approveRequisition({ requisitionId, approverId }: ApproveRequisition) {
    return uow.run(async (tx) => {
      const requisition = await tx.requisitions.find(requisitionId);
      if (!requisition) {
        throw new DomainError('not-found', 'requisition-not-found',
          `There is no requisition ${requisitionId}`);
      }
      const limitPaise = await tx.approvalLimits.limitFor(approverId,
        requisition.state.plantCode);
      const approved = requisition.approve({ userId: approverId, limitPaise }, clock.now());
      await tx.requisitions.update(requisition);
      await tx.publish([approved]);   // same transaction: both happen, or neither does
      return summarize(requisition);
    });
  }

  return { raiseRequisition, approveRequisition };
}

export type ProcurementUseCases = ReturnType<typeof makeProcurementUseCases>;

function summarize(r: PurchaseRequisition): RequisitionSummary {
  return { id: r.id, status: r.status, totalPaise: r.totalPaise };
}
```

- **One function per use case, with an explicit input type.** The names come from the business (*raise*, *approve*), not from the database (*updateStatus*).
- **Dependencies are passed in.** `uow`, `clock` and `newId` arrive as parameters. This is dependency injection without a container.
- **The transaction boundary is here.** A controller should not open transactions, because it would mix HTTP and persistence. A repository cannot, because it does not know that two saves belong together.
- **`tx.publish([approved])` runs in the same transaction as the approval,** so both happen or neither does. The outbox section shows why that matters.
- **`tx.once` wraps the raise.** It makes the operation idempotent, as explained in the section on idempotent APIs.

The PostgreSQL adapter implements every port with one database client:

```ts
// src/modules/procurement/infrastructure/pg-unit-of-work.ts
import type pg from 'pg';
import { withTransaction, type Queryable } from '../../../platform/db.js';
import { DomainError } from '../../../platform/errors.js';
import { once } from '../../../platform/idempotency.js';
import { appendToOutbox } from '../../../platform/outbox.js';
import { PurchaseRequisition, type Status } from '../domain/requisition.js';
import type { ProcurementTx, RequisitionRepository, UnitOfWork } from '../application/ports.js';

export function pgUnitOfWork(pool: pg.Pool): UnitOfWork {
  return { run: (work) => withTransaction(pool, (client) => work(procurementTx(client))) };
}

function procurementTx(db: Queryable): ProcurementTx {
  return {
    requisitions: pgRequisitions(db),
    approvalLimits: {
      async limitFor(userId, plantCode) {
        const { rows } = await db.query<{ limit_paise: string }>(
          `SELECT limit_paise FROM procurement.approval_limits
            WHERE user_id = $1 AND plant_code = $2`, [userId, plantCode]);
        return rows[0] ? Number(rows[0].limit_paise) : 0;
      },
    },
    publish: (events) => appendToOutbox(db, events),
    once: (key, work) => once(db, key, work),
  };
}

interface HeadRow {
  id: string; plant_code: string; requested_by: string;
  status: Status; decided_by: string | null; version: number;
}
interface LineRow { material_id: string; quantity: number; unit_price_paise: string }

function pgRequisitions(db: Queryable): RequisitionRepository {
  return {
    async add({ state: s }) {
      await db.query(
        `INSERT INTO procurement.requisitions (id, plant_code, requested_by, status)
         VALUES ($1, $2, $3, $4)`, [s.id, s.plantCode, s.requestedBy, s.status]);
      for (const [i, line] of s.lines.entries()) {
        await db.query(
          `INSERT INTO procurement.requisition_lines
             (requisition_id, line_no, material_id, quantity, unit_price_paise)
           VALUES ($1, $2, $3, $4, $5)`,
          [s.id, i + 1, line.materialId, line.quantity, line.unitPricePaise]);
      }
    },

    async find(id) {
      const head = await db.query<HeadRow>(
        `SELECT id, plant_code, requested_by, status, decided_by, version
           FROM procurement.requisitions WHERE id = $1`, [id]);
      const row = head.rows[0];
      if (!row) return null;
      const lines = await db.query<LineRow>(
        `SELECT material_id, quantity, unit_price_paise
           FROM procurement.requisition_lines WHERE requisition_id = $1
          ORDER BY line_no`, [id]);
      return PurchaseRequisition.restore({
        id: row.id, plantCode: row.plant_code, requestedBy: row.requested_by,
        status: row.status, decidedBy: row.decided_by, version: row.version,
        lines: lines.rows.map((l) => ({ materialId: l.material_id, quantity: l.quantity,
          unitPricePaise: Number(l.unit_price_paise) })),
      });
    },

    async update({ state: s }) {
      const result = await db.query(
        `UPDATE procurement.requisitions
            SET status = $2, decided_by = $3, version = version + 1
          WHERE id = $1 AND version = $4`, [s.id, s.status, s.decidedBy, s.version]);
      if (result.rowCount !== 1) {
        throw new DomainError('conflict', 'concurrent-change',
          'Someone else changed this requisition. Reload it and try again.');
      }
    },
  };
}
```

- **One client, one transaction.** `withTransaction` (from Chapter 16) issues `BEGIN`, then `COMMIT` or `ROLLBACK`, and releases the client. Every adapter in `procurementTx` uses that same client, so they all share the transaction.
- **Optimistic concurrency.** `update` succeeds only if the row still has the version that was read. Suppose two approvers click at the same moment. Both read version 0, and the first update sets version 1. The second update's `WHERE version = 0` then matches no row, and the second approver gets a `concurrent-change` conflict (409) instead of silently overwriting the first decision. This is the same idea as JPA's `@Version` (Chapter 18) and EF Core's concurrency tokens (Chapter 19).
- **`bigint` arrives as a string.** node-postgres returns `bigint` columns as strings, because JavaScript numbers lose precision above 2<sup>53</sup>. The adapter converts them explicitly.
- **Row-by-row inserts.** The lines are inserted one statement at a time. That is fine for a handful; for hundreds, use one multi-row `INSERT` or `unnest` (Chapter 24).
- **Mapping lives only here.** If a table changes, only this file changes.

Because the use cases depend only on ports, they can be tested with an in-memory fake:

```ts
// test/use-cases.test.ts
import { describe, expect, it } from 'vitest';
import { DomainError } from '../src/platform/errors.js';
import { PurchaseRequisition, type RequisitionState }
  from '../src/modules/procurement/domain/requisition.js';
import type { ProcurementEvent, UnitOfWork }
  from '../src/modules/procurement/application/ports.js';
import { makeProcurementUseCases }
  from '../src/modules/procurement/application/use-cases.js';

/** A fake that keeps the port's promise: changes survive only if the work succeeds. */
function inMemoryUnitOfWork(limits: Record<string, number>) {
  let saved = {
    rows: new Map<string, RequisitionState>(),
    events: [] as ProcurementEvent[],
  };
  const uow: UnitOfWork = {
    async run(work) {
      const draft = { rows: new Map(saved.rows), events: [...saved.events] };
      const result = await work({
        requisitions: {
          async add(r) { draft.rows.set(r.id, r.state); },
          async find(id) {
            const state = draft.rows.get(id);
            return state ? PurchaseRequisition.restore(state) : null;
          },
          async update(r) {
            if (draft.rows.get(r.id)?.version !== r.state.version) {
              throw new DomainError('conflict', 'concurrent-change', 'Changed meanwhile');
            }
            draft.rows.set(r.id, { ...r.state, version: r.state.version + 1 });
          },
        },
        approvalLimits: { limitFor: async (userId) => limits[userId] ?? 0 },
        publish: async (events) => { draft.events.push(...events); },
        once: async (_key, work) => ({ result: await work(), replayed: false }),
      });
      saved = draft;                  // "commit"
      return result;
    },
  };
  return { uow, saved: () => saved };
}

const clock = { now: () => new Date('2026-12-18T09:30:00Z') };
const lines = [{ materialId: 'BOLT-M8', quantity: 500, unitPricePaise: 450 }];

function setup() {
  const store = inMemoryUnitOfWork({ ravi: 500_000 });
  const useCases = makeProcurementUseCases({ uow: store.uow, clock, newId: () => 'pr-1' });
  return { ...store, useCases };
}

describe('procurement use cases', () => {
  it('publishes an event when, and only when, an approval is saved', async () => {
    const { useCases, saved } = setup();
    await useCases.raiseRequisition({ plantCode: 'NGP1', requestedBy: 'asha', lines });

    const byMeera = { requisitionId: 'pr-1', approverId: 'meera' };    // meera has no limit
    await expect(useCases.approveRequisition(byMeera))
      .rejects.toMatchObject({ code: 'over-approval-limit' });
    expect(saved().events).toEqual([]);

    await useCases.approveRequisition({ requisitionId: 'pr-1', approverId: 'ravi' });
    expect(saved().rows.get('pr-1')).toMatchObject({ status: 'approved', version: 1 });
    expect(saved().events).toMatchObject([{ type: 'procurement.requisition-approved' }]);
  });

  it('reports an unknown requisition as not found', async () => {
    const { useCases } = setup();
    await expect(useCases.approveRequisition({ requisitionId: 'pr-9', approverId: 'ravi' }))
      .rejects.toMatchObject({ kind: 'not-found' });
  });
});
```

The fake keeps the port's promise: work happens on a draft copy, which is kept only if the work returns. A fake that ignored rollback would let a test pass that fails in production. These tests need no database, so they check the coordination logic ("no event without the approval") in milliseconds. The PostgreSQL adapter gets its own tests against a real database, later in this chapter.

> **When not to use:** ports, fakes and units of work cost code. For a CRUD screen that edits plant master data, a route that calls a small data-access function (a transaction script) is clearer and good enough; test it through HTTP against a real database. Spend the abstraction budget on the core workflows.

> **Common mistake:** an interface for every class (`IUserService` with exactly one implementation, `UserServiceImpl`), and tests that mock every collaborator, so that all they prove is that the code calls what it calls. Create a port only where there is a real boundary: I/O, time, randomness, another module or an external system.

## The edge: HTTP adapters and errors — 🟡 P2

The HTTP adapter turns requests into use-case calls and results into responses. It is the only part of the module that knows about Express:

```ts
// src/modules/procurement/http/routes.ts
import { Router, type Request } from 'express';
import { z } from 'zod';
import { requirePermission } from '../../../platform/auth.js';
import { DomainError } from '../../../platform/errors.js';
import { fingerprint } from '../../../platform/idempotency.js';
import type { ProcurementUseCases } from '../application/use-cases.js';

const RaiseBody = z.object({
  plantCode: z.string().regex(/^[A-Z0-9]{4}$/),
  lines: z.array(z.object({
    materialId: z.string().min(1).max(40),
    quantity: z.int().positive(),
    unitPricePaise: z.int().nonnegative(),
  })).min(1).max(200),
});

export function procurementRoutes(useCases: ProcurementUseCases) {
  const router = Router();

  router.post('/requisitions', requirePermission('procurement.raise'), async (req, res) => {
    const body = RaiseBody.parse(req.body);
    const userId = req.user!.id;
    const key = idempotencyKey(req);
    const { result, replayed } = await useCases.raiseRequisition({
      ...body,
      requestedBy: userId,
      requestKey: key ? { userId, key, fingerprint: fingerprint(body) } : undefined,
    });
    if (replayed) res.set('Idempotent-Replayed', 'true');    // a convention, not a standard
    res.status(201).location(`/api/requisitions/${result.id}`).json(result);
  });

  router.post('/requisitions/:id/approval', requirePermission('procurement.approve'),
    async (req, res) => {
      const requisitionId = z.uuid().parse(req.params.id);
      res.json(await useCases.approveRequisition({ requisitionId, approverId: req.user!.id }));
    });

  return router;
}

/** The draft standard sends the key as a quoted string; many clients send it bare. */
function idempotencyKey(req: Request): string | undefined {
  const raw = req.get('Idempotency-Key')?.trim();
  if (!raw) return undefined;
  const key = /^"(.*)"$/.exec(raw)?.[1] ?? raw;
  if (!/^[\x21-\x7e]{1,255}$/.test(key)) {
    throw new DomainError('invalid', 'bad-idempotency-key',
      'Idempotency-Key must be 1 to 255 visible ASCII characters');
  }
  return key;
}
```

The app installs the routes behind authentication and maps errors to HTTP in exactly one place:

```ts
// src/app.ts
import express from 'express';
import type { ErrorRequestHandler, RequestHandler, Router } from 'express';
import { ZodError } from 'zod';
import { DomainError, type ErrorKind } from './platform/errors.js';

const STATUS: Record<ErrorKind, number> = {
  invalid: 400, forbidden: 403, 'not-found': 404, conflict: 409, unprocessable: 422,
};

export function createApp(deps: { authenticate: RequestHandler; routers: Router[] }) {
  const app = express();
  app.use(express.json({ limit: '100kb' }));
  app.use('/api', deps.authenticate, ...deps.routers);
  app.use(problemDetails);
  return app;
}

/** The one place where business errors become HTTP responses (RFC 9457 problem details). */
const problemDetails: ErrorRequestHandler = (err, _req, res, _next) => {
  const send = (status: number, type: string, title: string, extra: object = {}) => res
    .status(status).type('application/problem+json').json({ type, title, status, ...extra });

  if (err instanceof ZodError) {
    send(400, 'https://errors.example.com/validation', 'The request is not valid', {
      errors: err.issues.map((i) => ({ field: i.path.join('.'), message: i.message })),
    });
  } else if (err instanceof DomainError) {
    send(STATUS[err.kind], `https://errors.example.com/${err.code}`, err.message);
  } else if (err?.type === 'entity.parse.failed') {
    send(400, 'https://errors.example.com/malformed-json', 'The body is not valid JSON');
  } else {
    console.error(err);               // Chapter 37: a structured log with the request ID
    send(500, 'about:blank', 'Internal Server Error');
  }
};
```

Validation and authorization each happen at two levels, and it helps to name them:

| Concern | At the edge (routes) | In the domain |
|---|---|---|
| Validation | Shape and format: types, required fields, lengths, a four-character plant code, a UUID | Business invariants: at least one line, positive quantities, totals within limits |
| Authorization | Coarse: does this user have the `procurement.approve` permission at all? | Fine-grained: is this user the requester? Does this approver's limit at this plant cover the total? |

These responses come from the project's tests (the requisition total is ₹2,250.00):

| Request | Status | Problem `type` and title |
|---|---|---|
| Body `{"plantCode": "ngp1", "lines": []}` | 400 | `validation`, with errors for `plantCode` ("Invalid string: must match pattern /^[A-Z0-9]{4}$/") and `lines` ("Too small: expected array to have >=1 items") |
| A body that is not valid JSON | 400 | `malformed-json`: "The body is not valid JSON" |
| `not-a-uuid` as the requisition ID | 400 | `validation`: "Invalid UUID" |
| An approver with no limit at the plant | 403 | `over-approval-limit`: "The total of ₹2,250.00 is above your approval limit of ₹0.00" |
| The requester approves their own requisition | 403 | `self-approval`: "Nobody may approve or reject their own requisition" |
| An unknown requisition ID | 404 | `requisition-not-found` |
| A second approval | 409 | `already-decided`: "Requisition 4f4d621a-… is already approved" |
| The same `Idempotency-Key` with a different body | 422 | `idempotency-key-reused` |

Checking the ID's format at the edge matters for more than tidiness. Without it, PostgreSQL rejects `not-a-uuid` with error 22P02 (invalid input syntax for type uuid), and the user gets a 500 for what is really a bad request.

> **Security:** the last branch of `problemDetails` logs the error and returns a generic body. Never put `err.message` into a 500 response: it may contain SQL, host names or personal data (Chapter 38).

## The composition root — 🟡 P2

Something must create the concrete adapters and pass them to the code that needs them. Mark Seemann calls that place the **composition root**. It is the only file that knows every concrete class:

```ts
// src/main.ts: the composition root, the one file that knows every concrete class
import { createApp } from './app.js';
import { bearerAuthentication } from './platform/auth.js';
import { systemClock } from './platform/clock.js';
import { createPool } from './platform/db.js';
import { dispatchTo, runRelay } from './platform/outbox.js';
import { consoleMailer, createNotificationsModule, recipientsTable }
  from './modules/notifications/index.js';
import { createProcurementModule } from './modules/procurement/index.js';

function setting(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`The ${name} environment variable is not set`);
  return value;
}

const pool = createPool(setting('DATABASE_URL'));
const procurement = createProcurementModule({ pool, clock: systemClock });
const notifications = createNotificationsModule({
  pool, mailer: consoleMailer, users: recipientsTable(pool),
});

const app = createApp({
  authenticate: bearerAuthentication({
    issuer: setting('OIDC_ISSUER'),
    audience: setting('OIDC_AUDIENCE'),
    jwksUri: setting('OIDC_JWKS_URI'),
  }),
  routers: [procurement.routes],
});
const server = app.listen(Number(process.env.PORT ?? 8080));

const stopping = new AbortController();
const relay = runRelay(pool, dispatchTo(notifications.handlers), stopping.signal);

process.once('SIGTERM', () => {
  stopping.abort();                   // the relay finishes its batch, then returns
  server.close(async () => {          // stop accepting connections; finish open requests
    await relay;
    await pool.end();
  });
});
```

- Everything else receives its dependencies; nothing reaches for a global. That is why the tests could wire the same modules to a test database and a fake mailer.
- `bearerAuthentication` checks the access token's signature, issuer and audience, and turns its `roles` claim into permissions. Chapter 26 explains each check.
- On `SIGTERM`, which Kubernetes sends before it stops a pod (Chapter 34), the process shuts down gracefully. The relay finishes its batch, the server stops accepting connections and completes open requests, and then the pool closes.
- The relay runs in the same process as the API here. At larger scale, run it as a separate process from the same image with a different start command.

Frameworks automate this wiring with a dependency injection container: NestJS modules and providers (Chapter 17), Spring's application context (Chapter 18) and ASP.NET Core's service collection (Chapter 19). The principle is the same; the container saves wiring code and adds lifetimes and scopes.

## Organising code: by layer, by feature, or both — 🟡 P2

| Layout | Looks like | Strength | Weakness |
|---|---|---|---|
| Package by layer | `controllers/`, `services/`, `repositories/`, `entities/` | Familiar; most framework tutorials use it | A feature is spread over every folder; nothing stops any service from calling any repository; boundaries are invisible |
| Package by feature (modules) | `procurement/`, `inventory/`, `notifications/`, each with its own layers inside | Changes stay local; boundaries are visible and can be enforced; a module can be extracted later | Needs discipline about what each module makes public |
| Vertical slices | `procurement/approve-requisition/` holding its endpoint, handler and queries | Each use case is independent; little shared abstraction | Duplication between slices; rules shared by several slices are harder to see |

The example is organised by feature on the outside and in layers on the inside. A quick test of any layout: to add one field to the approval screen, how many folders do you touch? With package by layer it is four or five, all over the codebase. Here it is mostly one module.

## The modular monolith — 🔴 P1

A **modular monolith** is one deployable unit (one process type, one database) divided into modules whose boundaries are as strict as if the modules were separate services. The difference is that the modules call each other in-process.

```mermaid
flowchart TB
    subgraph APP["One deployable unit: the plant portal backend"]
        direction LR
        INV["inventory module<br/>(illustrative)<br/>public API: index.ts"]
        PROC["procurement module<br/>public API: index.ts<br/>internals: domain, application,<br/>infrastructure, http"]
        NOTE["notifications module<br/>public API: index.ts"]
        PLAT["platform<br/>db, outbox, idempotency,<br/>auth, errors"]
        INV -- "calls the<br/>public API" --> PROC
        PROC -- "RequisitionApproved,<br/>via the outbox" --> NOTE
    end
    subgraph DB["One PostgreSQL database: a schema per module"]
        direction LR
        S2[("inventory")]
        S1[("procurement")]
        S3[("notifications")]
        S4[("platform")]
    end
    INV --> S2
    PROC --> S1
    NOTE --> S3
    PLAT --> S4
```

Four rules make it work:

1. **Each module has a public API.** Other modules import only its `index.ts`. In Java the equivalent is the module's public package; in .NET, the public types of its project. Everything else is internal.
2. **Each module owns its tables, in its own schema.** No other module reads or writes them: no joins across schemas and no foreign keys across schemas. If a module needs another module's data, it asks through the API, or it keeps a local copy that events keep up to date. The notifications module does the latter with its `recipients` table.
3. **Modules communicate by calling the public API or by events.** A call is synchronous and can share the caller's transaction. An event is asynchronous and decouples the modules in time.
4. **Shared code goes into a platform module, and only if it contains no business rules.** A "common" module that collects business logic quietly couples everything to everything.

This gives most of the benefits people want from microservices: independent change, clear ownership, and the option to extract a module later. It avoids their costs: network calls, distributed transactions and many deployments.

| | Modular monolith | Microservices |
|---|---|---|
| Deployment | One unit; all modules are released together | Each service is released independently |
| Calls between parts | Function calls: nanoseconds, no partial failure | Network calls: milliseconds, timeouts, retries, partial failure |
| Transactions | One transaction may span modules when truly needed | No shared transactions; sagas and eventual consistency (Chapter 43) |
| Data | One database, a schema per module | A database per service |
| Scaling | Scale the whole application | Scale each service separately |
| Failure isolation | A memory leak in one module brings down all of them | Failures stay inside one service, if it is designed for that |
| Technology | One language and runtime | Each service may differ |
| Team fit | One team, or a few | Many teams that must release independently |
| Operating cost | One pipeline, one set of dashboards | Many pipelines, service discovery, distributed tracing, versioned APIs |
| Moving a boundary | Move code and run the tests | Coordinate API changes and data migrations across services |

In 2015 Martin Fowler summarised industry experience as **monolith first**. Most successful microservice systems started as monoliths. Teams that start with microservices often draw the boundaries in the wrong places, and moving a boundary between services is far harder than moving one between modules.

Real reasons to extract a module into a service:

- Very different scaling needs. Ingesting machine data at thousands of events a second is not like approving a few requisitions a minute.
- A different release cadence, or ownership by a separate team.
- Isolation of faults or of security exposure, such as a component that suppliers reach over the internet.
- A genuinely different technology, such as Python for a machine-learning model.

"Microservices are modern" is not a reason. Neither is "the code is messy": a mess spread across a network is worse than a mess in one process.

> **Production failure:** the *distributed monolith*. A team splits an application into eight services that share one database and call each other synchronously in chains. Every release still needs all eight deployed together. One slow service makes every request time out, and one schema change breaks three services at once. The team pays the costs of both architectures and gets the benefits of neither. If services cannot be deployed independently, they are not microservices.

### Enforcing boundaries with tests

Conventions erode under deadline pressure. Someone imports another module's repository "just this once", and after a year the boundaries exist only in the wiki. Make the rules executable:

```ts
// test/architecture.test.ts
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const SRC = fileURLToPath(new URL('../src', import.meta.url));
const unix = (path: string) => path.replaceAll('\\', '/');

/** Every import in src as [importing file, imported file or package]. */
function imports(): [string, string][] {
  const edges: [string, string][] = [];
  for (const file of readdirSync(SRC, { recursive: true, encoding: 'utf8' })) {
    if (!file.endsWith('.ts')) continue;
    const text = readFileSync(join(SRC, file), 'utf8');
    for (const [, spec = ''] of text.matchAll(/\bfrom\s+'([^']+)'/g)) {
      const target = spec.startsWith('.')
        ? unix(relative(SRC, resolve(SRC, dirname(file), spec))).replace(/\.js$/, '.ts')
        : spec;                                       // a package such as 'pg' or 'node:fs'
      edges.push([unix(file), target]);
    }
  }
  return edges;
}

const moduleOf = (path: string) => /^modules\/([^/]+)\//.exec(path)?.[1];
const layerOf = (path: string) => /^modules\/[^/]+\/([^/]+)\//.exec(path)?.[1];
const edges = imports();
const violations = (rule: (from: string, to: string) => boolean) =>
  edges.filter(([from, to]) => rule(from, to)).map(([from, to]) => `${from} -> ${to}`);

describe('architecture rules', () => {
  it('modules use each other only through index.ts', () => {
    expect(violations((from, to) => {
      const [a, b] = [moduleOf(from), moduleOf(to)];
      return !!a && !!b && a !== b && to !== `modules/${b}/index.ts`;
    })).toEqual([]);
  });

  it('domain code imports only domain code and platform errors', () => {
    expect(violations((from, to) => layerOf(from) === 'domain'
      && layerOf(to) !== 'domain' && to !== 'platform/errors.ts')).toEqual([]);
  });

  it('application code knows nothing of databases or HTTP', () => {
    expect(violations((from, to) => layerOf(from) === 'application'
      && (['infrastructure', 'http'].includes(layerOf(to) ?? '')
        || ['pg', 'express'].includes(to)))).toEqual([]);
  });

  it('platform code does not depend on any module', () => {
    expect(violations((from, to) => from.startsWith('platform/') && to.startsWith('modules/')))
      .toEqual([]);
  });
});
```

To check that the rules bite, the project was given three deliberate violations. The notifications handler imported the procurement domain directly; the domain imported Zod; and a use case imported the PostgreSQL adapter. Three tests failed, each naming the offending import (long lines are wrapped here to fit the page):

```text
 FAIL  test/architecture.test.ts > architecture rules >
       modules use each other only through index.ts
+   "modules/notifications/requisition-approved.ts
       -> modules/procurement/domain/requisition.ts",

 FAIL  test/architecture.test.ts > architecture rules >
       domain code imports only domain code and platform errors
+   "modules/procurement/domain/requisition.ts -> zod",

 FAIL  test/architecture.test.ts > architecture rules >
       application code knows nothing of databases or HTTP
+   "modules/procurement/application/use-cases.ts
       -> modules/procurement/infrastructure/pg-unit-of-work.ts",
```

The test reads `import` and `export … from` statements with a regular expression. That is deliberately simple. It misses dynamic `import()` calls and `require`, and a codebase with path aliases would need them resolved. For a larger codebase, use a tool:

| Stack | Tools for module boundaries |
|---|---|
| TypeScript and JavaScript | dependency-cruiser; ESLint's `no-restricted-imports` rule or eslint-plugin-boundaries; Nx module-boundary rules in monorepos |
| Java | ArchUnit; Spring Modulith, whose `ApplicationModules.of(Application.class).verify()` treats each top-level package as a module and checks access and cycles |
| .NET | One project per module, with `internal` types; NetArchTest or ArchUnitNET tests |

In *Building Evolutionary Architectures* (2017), Neal Ford, Rebecca Parsons and Patrick Kua call automated checks like these **fitness functions**: tests that protect an architectural characteristic on every change. Other examples are a performance budget test, a check that every endpoint requires authentication, and a linter for database migrations.

## Side effects and the dual-write problem — 🔴 P1

Take the requirement "when a requisition is approved, email the requester". Each obvious implementation fails in its own way:

| Implementation | How it fails |
|---|---|
| Send the email inside the transaction, then commit | The commit fails after the email has gone, through a deadlock, a constraint or a database restart. The requester is told the requisition was approved, but it was not |
| Commit, then send the email | The process crashes or is redeployed after the commit, or the mail server is down. The approval is saved, nobody is told, and nothing retries |
| Commit, then publish to a message broker | The same: if the broker is unreachable for a moment, the message is lost. Publishing first and committing second is no better: if the commit fails, consumers act on something that never happened |

The underlying problem is that a write to two systems (the database, and the mail server or broker) cannot be atomic without a distributed transaction. Distributed transactions (two-phase commit, XA) are slow and fragile. Most message brokers do not support them, and no email or HTTP API does. This is the **dual-write problem**.

The solution is to write to only one system, the database, in one transaction: the business change *and* a record of the message to send. A separate process sends the message later and retries until it succeeds. This is the **transactional outbox**.

```mermaid
sequenceDiagram
    participant U as Approver
    participant API as Procurement use case
    participant DB as PostgreSQL
    participant R as Outbox relay
    participant N as Notifications handler
    participant M as Mail server
    U->>API: POST approval
    API->>DB: BEGIN
    API->>DB: UPDATE requisitions SET status = approved
    API->>DB: INSERT INTO outbox (RequisitionApproved)
    API->>DB: COMMIT
    API-->>U: 200 OK
    loop every second
        R->>DB: claim due messages (lease, SKIP LOCKED)
        R->>N: handle(message)
        N->>DB: INSERT processed message ID, skip if present
        N->>M: send email
        N->>DB: COMMIT
        R->>DB: SET published_at = now()
    end
```

The schema shows the outbox next to the tables of each module. Each module has its own schema:

```sql
-- migrations/001_initial.sql: one schema per module; no module touches another's tables
CREATE SCHEMA procurement;
CREATE SCHEMA notifications;
CREATE SCHEMA platform;

CREATE TABLE procurement.requisitions (
  id           uuid PRIMARY KEY,
  plant_code   char(4) NOT NULL,
  requested_by text NOT NULL,
  status       text NOT NULL CHECK (status IN ('submitted', 'approved', 'rejected')),
  decided_by   text,
  version      integer NOT NULL DEFAULT 0,
  created_at   timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT no_self_decision CHECK (decided_by <> requested_by)   -- maker–checker, again
);

CREATE TABLE procurement.requisition_lines (
  requisition_id   uuid NOT NULL REFERENCES procurement.requisitions (id),
  line_no          integer NOT NULL,
  material_id      text NOT NULL,
  quantity         integer NOT NULL CHECK (quantity > 0),
  unit_price_paise bigint NOT NULL CHECK (unit_price_paise >= 0),
  PRIMARY KEY (requisition_id, line_no)
);

CREATE TABLE procurement.approval_limits (
  user_id     text NOT NULL,
  plant_code  char(4) NOT NULL,
  limit_paise bigint NOT NULL CHECK (limit_paise >= 0),
  PRIMARY KEY (user_id, plant_code)
);

CREATE TABLE platform.outbox (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  message_id   uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
  type         text NOT NULL,
  payload      jsonb NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  available_at timestamptz NOT NULL DEFAULT now(),          -- next attempt, or end of a lease
  attempts     integer NOT NULL DEFAULT 0,
  last_error   text,
  published_at timestamptz                                 -- NULL until delivered
);
CREATE INDEX outbox_pending ON platform.outbox (id) WHERE published_at IS NULL;

CREATE TABLE platform.idempotency_keys (
  user_id     text NOT NULL,
  key         text NOT NULL,
  fingerprint text NOT NULL,
  result      jsonb,
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, key)
);

CREATE TABLE notifications.processed_messages (
  consumer     text NOT NULL,
  message_id   uuid NOT NULL,
  processed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (consumer, message_id)
);

CREATE TABLE notifications.recipients (                    -- a local copy of directory data
  user_id text PRIMARY KEY,
  email   text NOT NULL
);
```

The outbox code:

```ts
// src/platform/outbox.ts
import { setTimeout as sleep } from 'node:timers/promises';
import type { Queryable } from './db.js';

export interface OutboxEvent {
  readonly type: string;
}

export interface Message {
  readonly messageId: string;         // the same on every redelivery; consumers dedupe on it
  readonly type: string;
  readonly payload: unknown;
  readonly attempts: number;          // failed attempts so far
}

export type Handler = (message: Message) => Promise<void>;

/** Call inside the business transaction: the rows commit, or roll back, with it. */
export async function appendToOutbox(tx: Queryable, events: readonly OutboxEvent[]) {
  for (const event of events) {
    await tx.query('INSERT INTO platform.outbox (type, payload) VALUES ($1, $2)',
      [event.type, JSON.stringify(event)]);
  }
}

// Claims a batch by pushing available_at into the future (a lease). SKIP LOCKED lets
// several relay processes claim different rows at the same time without waiting.
const CLAIM = `
  WITH claimed AS (
    UPDATE platform.outbox
       SET available_at = now() + make_interval(secs => $2)
     WHERE id IN (SELECT id FROM platform.outbox
                   WHERE published_at IS NULL AND available_at <= now() AND attempts < $3
                   ORDER BY id
                   LIMIT $1
                   FOR UPDATE SKIP LOCKED)
    RETURNING id, message_id, type, payload, attempts)
  SELECT * FROM claimed ORDER BY id`;

interface OutboxRow {
  id: string;                         // bigint arrives as a string
  message_id: string;
  type: string;
  payload: unknown;
  attempts: number;
}

export interface RelayOptions {
  batchSize?: number;
  leaseSeconds?: number;              // after this, a claim by a crashed process expires
  maxAttempts?: number;               // then the message is parked for a person to look at
}

/** Delivers one batch and returns how many messages it claimed. */
export async function relayOutbox(db: Queryable, handle: Handler, options: RelayOptions = {}) {
  const { batchSize = 20, leaseSeconds = 60, maxAttempts = 10 } = options;
  const { rows } = await db.query<OutboxRow>(CLAIM, [batchSize, leaseSeconds, maxAttempts]);
  for (const row of rows) {
    const { message_id: messageId, type, payload, attempts } = row;
    try {
      await handle({ messageId, type, payload, attempts });
      await db.query('UPDATE platform.outbox SET published_at = now() WHERE id = $1',
        [row.id]);
    } catch (err) {
      const delay = Math.min(5 * 2 ** attempts, 3600);       // 5 s, 10 s, 20 s … at most 1 h
      await db.query(
        `UPDATE platform.outbox
            SET attempts = attempts + 1, last_error = $2,
                available_at = now() + make_interval(secs => $3)
          WHERE id = $1`, [row.id, String(err).slice(0, 1000), delay]);
    }
  }
  return rows.length;
}

/** Calls every handler for the message's type. A retry calls them all again. */
export function dispatchTo(handlers: Readonly<Record<string, readonly Handler[]>>): Handler {
  return async (message) => {
    const forType = handlers[message.type];
    if (!forType?.length) throw new Error(`No handler for ${message.type}`);
    for (const handle of forType) await handle(message);
  };
}

/** Relays until the signal aborts, sleeping when there is nothing to send. */
export async function runRelay(db: Queryable, handle: Handler, signal: AbortSignal,
  idleMs = 1_000) {
  while (!signal.aborted) {
    let claimed = 0;
    try {
      claimed = await relayOutbox(db, handle);
    } catch (err) {
      console.error('Outbox relay failed', err);          // database down: try again later
    }
    if (claimed === 0) await sleep(idleMs, undefined, { signal }).catch(() => {});
  }
}
```

- **Writing.** `appendToOutbox` takes the transaction's client, so the rows commit or roll back with the business change.
- **Claiming with a lease.** One `UPDATE` picks up to 20 due messages and pushes their `available_at` 60 seconds into the future. That is a lease: until it ends, no other relay takes those messages. If the process dies in the middle of a batch, the lease expires and another relay takes over. The messages are handled outside any long transaction, so a slow mail server does not hold row locks.
- **`FOR UPDATE SKIP LOCKED`** lets several relay processes, say one per application instance, claim different rows at the same moment instead of queuing behind each other's locks. PostgreSQL has supported it since 9.5, and MySQL 8.0 and Oracle support it too; SQL Server's equivalent is the `READPAST` table hint.
- **Failure and backoff.** On success the message is marked published. On failure, the attempt count goes up, the error is stored, and the next attempt is pushed back exponentially: 5 s, 10 s, 20 s, and so on, up to an hour. In production, add random jitter so that many failed messages do not all retry at the same instant (Chapter 43).
- **Parking.** After `maxAttempts`, the claim query skips the message. It stays in the table, unpublished: a *parked* message, called a *dead letter* in messaging systems. Alert on the number of parked messages, and give operators a way to retry them once the cause is fixed.
- **Several handlers.** `dispatchTo` calls every handler registered for a type. If the second handler fails, the retry calls the first one again. Each handler must therefore be idempotent on its own.
- **The loop.** `runRelay` relays until shutdown and sleeps when there is nothing to send. A one-second sleep means up to a second of delay. If that matters, PostgreSQL's `LISTEN`/`NOTIFY` can wake the relay at once.

The claim query uses the partial index `outbox_pending`, which contains only unpublished rows. It therefore stays small however many millions of delivered messages the table holds. This is the plan PostgreSQL chose for the inner `SELECT`:

```text
Limit
  ->  LockRows
        ->  Sort
              Sort Key: id
              ->  Bitmap Heap Scan on outbox
                    Recheck Cond: (published_at IS NULL)
                    Filter: ((attempts < 10) AND (available_at <= now()))
                    ->  Bitmap Index Scan on outbox_pending
```

### At least once, so consumers must be idempotent

The relay guarantees **at-least-once delivery**: every message is delivered, possibly more than once. A duplicate happens when the relay crashes after a handler succeeded but before the message was marked published. It also happens when a lease expires while a slow handler is still working. *Exactly-once delivery* between independent systems cannot be built. What you can build is *effectively-once processing*: at-least-once delivery plus consumers that ignore duplicates.

```ts
// src/modules/notifications/requisition-approved.ts
import type pg from 'pg';
import { withTransaction } from '../../platform/db.js';
import type { Message } from '../../platform/outbox.js';
import type { RequisitionApproved } from '../procurement/index.js';
import type { Mailer, UserDirectory } from './ports.js';

export interface NotificationDeps {
  readonly pool: pg.Pool;
  readonly mailer: Mailer;
  readonly users: UserDirectory;
}

const CONSUMER = 'notifications.requisition-approved';

/** Emails the requester. Safe to repeat: a second delivery of a message does nothing. */
export async function tellRequester(deps: NotificationDeps, message: Message) {
  const event = message.payload as RequisitionApproved;
  const to = await deps.users.emailOf(event.requestedBy);   // before the transaction starts
  await withTransaction(deps.pool, async (tx) => {
    const first = await tx.query(
      `INSERT INTO notifications.processed_messages (consumer, message_id)
       VALUES ($1, $2) ON CONFLICT DO NOTHING`, [CONSUMER, message.messageId]);
    if (first.rowCount === 0) return;                       // seen before: a redelivery
    await deps.mailer.send({
      to,
      subject: `Requisition ${event.requisitionId} approved`,
      text: `Your requisition for plant ${event.plantCode} `
        + `was approved by ${event.approvedBy}.`,
    });
  });
}
```

`processed_messages` is the consumer's **inbox**. The handler records the message ID in the same transaction as its own work. The first delivery inserts the row and sends the email. A redelivery finds the row, inserts nothing (`rowCount` is 0), and does nothing.

One window remains. The email is sent inside the transaction, so if sending succeeds and the `COMMIT` then fails, the next delivery sends it again. For effects in the database, the inbox gives exactly-once processing. For effects outside it (an email, a posting to the ERP) you also need either a receiver that deduplicates, or acceptance of a rare duplicate. A receiver can deduplicate through an idempotency key, or through a business reference it refuses to accept twice. A rare duplicate is acceptable for an email; it is not acceptable for a payment.

Two more details:

- The email address is looked up *before* the transaction starts. A handler should never hold one pool connection while it waits for another: under load, that pattern can exhaust the pool and deadlock.
- `message.payload as RequisitionApproved` trusts the payload. Within one codebase that is acceptable, but outbox rows outlive deployments: a message written by last week's version may be read by today's. Treat event shapes as contracts. Add fields, but never rename or remove them without a migration plan, and validate payloads with a schema when producer and consumer are deployed separately (Chapter 41).

These tests run against PostgreSQL:

```ts
// test/outbox.test.ts
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { dispatchTo, relayOutbox, runRelay } from '../src/platform/outbox.js';
import { createProcurementModule } from '../src/modules/procurement/index.js';
import { createNotificationsModule, recipientsTable, type Mail }
  from '../src/modules/notifications/index.js';
import { startDatabase, type TestDatabase } from './support/database.js';

let db: TestDatabase;
beforeAll(async () => { db = await startDatabase(55471); });
afterAll(async () => { await db.stop(); });
beforeEach(async () => {
  await db.reset();
  await db.pool.query(
    `INSERT INTO procurement.approval_limits VALUES ('ravi', 'NGP1', 500000)`);
  await db.pool.query(
    `INSERT INTO notifications.recipients VALUES ('asha', 'asha@example.com')`);
});

const clock = { now: () => new Date('2026-12-18T09:30:00Z') };
const lines = [{ materialId: 'BOLT-M8', quantity: 500, unitPricePaise: 450 }];

/** Wires both modules to the test database; `failures` makes the mailer fail that often. */
function system(failures = 0) {
  const sent: Mail[] = [];
  const mailer = {
    async send(mail: Mail) {
      if (failures-- > 0) throw new Error('SMTP 421 Service not available');
      sent.push(mail);
    },
  };
  const procurement = createProcurementModule({ pool: db.pool, clock });
  const notifications = createNotificationsModule({
    pool: db.pool, mailer, users: recipientsTable(db.pool),
  });
  const handle = dispatchTo(notifications.handlers);
  const approveOne = async () => {
    const { result } = await procurement.useCases.raiseRequisition(
      { plantCode: 'NGP1', requestedBy: 'asha', lines });
    await procurement.useCases.approveRequisition(
      { requisitionId: result.id, approverId: 'ravi' });
    return result.id;
  };
  return { sent, handle, procurement, approveOne, relay: () => relayOutbox(db.pool, handle) };
}

async function outbox() {
  const { rows } = await db.pool.query(
    `SELECT type, attempts, last_error, published_at IS NOT NULL AS published,
            available_at > now() AS waiting
       FROM platform.outbox ORDER BY id`);
  return rows;
}

describe('transactional outbox', () => {
  it('records the event in the same transaction as the approval', async () => {
    const { procurement } = system();
    const { result } = await procurement.useCases.raiseRequisition(
      { plantCode: 'NGP1', requestedBy: 'asha', lines });

    const byMeera = { requisitionId: result.id, approverId: 'meera' };  // meera has no limit
    await expect(procurement.useCases.approveRequisition(byMeera))
      .rejects.toThrow('above your approval limit');
    expect(await outbox()).toEqual([]);              // rolled back together

    await procurement.useCases.approveRequisition(
      { requisitionId: result.id, approverId: 'ravi' });
    expect(await outbox()).toEqual([{ type: 'procurement.requisition-approved', attempts: 0,
      last_error: null, published: false, waiting: false }]);
  });

  it('delivers at least once, and the consumer ignores a redelivery', async () => {
    const { sent, approveOne, relay } = system();
    const id = await approveOne();
    expect(await relay()).toBe(1);
    expect(sent).toEqual([{ to: 'asha@example.com', subject: `Requisition ${id} approved`,
      text: 'Your requisition for plant NGP1 was approved by ravi.' }]);

    // The relay crashed after handling the message but before marking it published:
    await db.pool.query('UPDATE platform.outbox SET published_at = NULL, available_at = now()');
    expect(await relay()).toBe(1);                   // delivered again…
    expect(sent).toHaveLength(1);                    // …but not emailed again
  });

  it('does not hand out a claimed message twice while the lease lasts', async () => {
    const { approveOne, handle } = system();
    await approveOne();
    let claimedMeanwhile = -1;
    await relayOutbox(db.pool, async (message) => {
      claimedMeanwhile = await relayOutbox(db.pool, handle);      // a second relay process
      await handle(message);
    });
    expect(claimedMeanwhile).toBe(0);
  });

  it('retries a failed delivery later, with a growing delay', async () => {
    const { sent, approveOne, relay } = system(1);   // the first send fails
    await approveOne();
    expect(await relay()).toBe(1);
    expect(await outbox()).toEqual([{ type: 'procurement.requisition-approved', attempts: 1,
      last_error: 'Error: SMTP 421 Service not available', published: false, waiting: true }]);
    expect(await relay()).toBe(0);                   // not due yet

    await db.pool.query('UPDATE platform.outbox SET available_at = now()');   // time passes
    expect(await relay()).toBe(1);
    expect(sent).toHaveLength(1);
    expect(await outbox()).toMatchObject([{ attempts: 1, published: true }]);
  });

  it('parks a message that keeps failing', async () => {
    const { approveOne, handle } = system(99);
    await approveOne();
    for (let i = 0; i < 3; i++) {
      await relayOutbox(db.pool, handle, { maxAttempts: 3 });
      await db.pool.query('UPDATE platform.outbox SET available_at = now()');
    }
    expect(await relayOutbox(db.pool, handle, { maxAttempts: 3 })).toBe(0);
    const { rows } = await db.pool.query(
      `SELECT count(*)::int AS parked FROM platform.outbox
        WHERE published_at IS NULL AND attempts >= 3`);
    expect(rows).toEqual([{ parked: 1 }]);           // alert on this number (Chapter 37)
  });

  it('runs until stopped', async () => {
    const { sent, approveOne, handle } = system();
    const stop = new AbortController();
    const running = runRelay(db.pool, handle, stop.signal, 20);
    await approveOne();
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    stop.abort();
    await running;                                   // returns promptly once aborted
  });
});
```

| Test | What it proves |
|---|---|
| Records the event in the same transaction | A refused approval leaves no message; a successful one leaves exactly one |
| Delivers at least once… | A redelivery reaches the handler, but no second email is sent |
| Does not hand out a claimed message twice | A second relay finds nothing to do while the lease lasts |
| Retries a failed delivery later | The failed attempt is recorded with its error and a backoff; the message is retried when due |
| Parks a message that keeps failing | After three failures the message waits for a person, and the alert query finds it |
| Runs until stopped | The loop delivers, then exits promptly on shutdown |

> **In the enterprise:** an outbox needs operating. Monitor the backlog (unpublished messages older than a few minutes), the number of parked messages and the age of the oldest pending one (Chapter 37). Delete published messages after a retention period (Exercise 5), or partition the table by month and drop old partitions. Remember that ordering is not guaranteed: messages are claimed in ID order, but a failed message does not hold back later ones. A consumer may therefore see a later event for a requisition before an earlier one; Exercise 6 adds ordering per requisition.

Other ways to get the same guarantee:

| Approach | How it works | Use it when |
|---|---|---|
| Polling outbox (this chapter) | A relay queries the outbox table | You want the simplest option; it works with any relational database |
| Change data capture (CDC) | A tool such as Debezium reads the database's write-ahead log and publishes the outbox rows to Kafka | Volumes are high, latency must be low, and Kafka is already in place (Chapter 41) |
| Framework support | Spring Modulith 2.x records each event publication in a table and keeps incomplete ones for resubmission. In .NET, Wolverine, MassTransit and NServiceBus provide outboxes | You already use that framework. Check the licence: MassTransit v9 is commercial (v8 remains open source), and NServiceBus is commercial |
| In-process events after commit | Spring's `@TransactionalEventListener`, which runs after the commit by default, or a hook after `SaveChanges` | Losing the side effect on a crash is acceptable, as with clearing a cache. Not for ERP postings |

## Idempotent APIs — 🔴 P1

Networks lose responses. A client sends "create requisition", and the server creates it. The response then times out on a plant's patchy Wi-Fi, so the client, or an impatient user, tries again. Now there are two requisitions. HTTP defines `GET`, `PUT` and `DELETE` as idempotent (RFC 9110): repeating them has the same effect as sending them once. `POST` and `PATCH` are not idempotent.

There are three ways to make a create safe to retry:

1. **Identifiers chosen by the client.** The client generates the UUID and sends `PUT /requisitions/{id}`; a repeat writes the same content again (Chapter 25).
2. **Business keys with a unique constraint.** For example, a supplier's invoice number can be posted only once per supplier, and a duplicate gets 409.
3. **Idempotency keys.** The client sends a unique key with a `POST`. The server stores the key with the result and returns the stored result for any repeat.

The `Idempotency-Key` header is being standardised by the IETF's HTTP APIs working group. As of December 2026 it is still an Internet-Draft (draft-ietf-httpapi-idempotency-key-header-09, November 2026), not an RFC, but many payment and business APIs already work this way. Its main points:

| Topic | What the draft says |
|---|---|
| Value | A structured-field string, so it is sent in quotes: `Idempotency-Key: "8e03978e-40d5-43e8-bc93-6894a57f9324"`. Many existing APIs also accept it without quotes |
| Uniqueness | The key must be unique; a UUID or a similarly random value is recommended |
| Fingerprint | The server may store a fingerprint (a hash) of the request with the key, and compare it on repeats |
| Key missing on an endpoint that requires one | 400 Bad Request |
| Same key, different request | 422 Unprocessable Content |
| Same key while the first request is still being processed | 409 Conflict |
| Expiry | The server should define how long it keeps keys, and document it |
| Marking a replay | Not defined. Some APIs add their own header; this chapter uses `Idempotent-Replayed: true` |

The example stores the key and the result in the same transaction as the work itself:

```mermaid
flowchart TB
    A["POST with an Idempotency-Key"] --> B["BEGIN"]
    B --> C["INSERT the key<br/>ON CONFLICT DO NOTHING"]
    C -->|"inserted: the first time"| D["Do the work<br/>and store its result with the key"]
    D --> E["COMMIT and return 201"]
    C -->|"the key already exists"| F{"Same fingerprint?"}
    F -->|yes| G["Return the stored result<br/>with Idempotent-Replayed: true"]
    F -->|no| H["422 idempotency-key-reused"]
    C -.->|"the first request is still running"| W["Wait on the key<br/>until the first transaction ends"]
    W -.-> C
```

```ts
// src/platform/idempotency.ts
import { createHash } from 'node:crypto';
import type { Queryable } from './db.js';
import { DomainError } from './errors.js';

export interface RequestKey {
  readonly userId: string;
  readonly key: string;               // the client's Idempotency-Key
  readonly fingerprint: string;       // detects a key reused for a different request
}

/** Hash of a validated body. Validation rebuilds objects in schema order, so it is stable. */
export function fingerprint(body: unknown): string {
  return createHash('sha256').update(JSON.stringify(body)).digest('hex');
}

/**
 * Runs `work` once per key, inside the caller's transaction, and stores its result.
 * Key, work and result commit together, so a crash cannot separate them. A concurrent
 * duplicate waits on the primary key until the first transaction commits, then replays.
 */
export async function once<T>(tx: Queryable, key: RequestKey | undefined,
  work: () => Promise<T>): Promise<{ result: T; replayed: boolean }> {
  if (!key) return { result: await work(), replayed: false };

  const claim = await tx.query(
    `INSERT INTO platform.idempotency_keys (user_id, key, fingerprint)
     VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`, [key.userId, key.key, key.fingerprint]);
  if (claim.rowCount === 1) {
    const result = await work();
    await tx.query(
      'UPDATE platform.idempotency_keys SET result = $3 WHERE user_id = $1 AND key = $2',
      [key.userId, key.key, JSON.stringify(result)]);
    return { result, replayed: false };
  }

  const { rows } = await tx.query<{ fingerprint: string; result: T }>(
    'SELECT fingerprint, result FROM platform.idempotency_keys WHERE user_id = $1 AND key = $2',
    [key.userId, key.key]);
  const first = rows[0];
  if (!first) {                       // deleted by the expiry job a moment ago
    throw new DomainError('conflict', 'idempotency-key-expired', 'Please retry the request');
  }
  if (first.fingerprint !== key.fingerprint) {
    throw new DomainError('unprocessable', 'idempotency-key-reused',
      'This Idempotency-Key was already used for a different request');
  }
  return { result: first.result, replayed: true };
}
```

- **Key, work and result commit together.** The use case wraps its work in `tx.once`. A crash at any moment leaves either nothing, so a retry does the work, or everything, so a retry replays. Compare a middleware that stores the response after the handler has committed: a crash between the two steps leaves a requisition with no record of its key, and the retry creates a second one.
- **Concurrent duplicates wait.** If the duplicate arrives while the first request is still running, its `INSERT` waits on the uncommitted key in the primary-key index. When the first transaction commits, `ON CONFLICT DO NOTHING` inserts nothing, and the duplicate replays the stored result. If the first transaction rolls back, the duplicate's `INSERT` succeeds and it does the work itself. No 409 is needed, but a database connection is held while waiting. For long-running operations, use the draft's 409 instead: record the key as "in progress" in a separate, committed transaction.
- **A failed attempt does not use up the key.** The key rolls back with the work. The test "does not use up a key when the first attempt fails" checks this.
- **Keys belong to a user.** The primary key is `(user_id, key)`, so one user can never replay, or discover, another user's result.
- **The fingerprint covers the validated body.** It is a SHA-256 hash of the body after validation. Zod builds a new object in schema order, so `{"lines": …, "plantCode": …}` and `{"plantCode": …, "lines": …}` give the same fingerprint, and unknown fields are dropped. Hashing the raw body instead would treat a reordered or re-indented body as a different request.
- **Expiry races are handled.** If the expiry job deletes a key between the `INSERT` and the `SELECT`, the function returns a 409 that asks the client to retry, instead of crashing on a missing row. Keep keys for longer than any client keeps retrying (Exercise 5).

The HTTP tests cover replays, reuse, per-user keys, failed attempts and the error mapping:

```ts
// test/http.test.ts
import type { RequestHandler } from 'express';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { withTransaction } from '../src/platform/db.js';
import { once } from '../src/platform/idempotency.js';
import { createProcurementModule } from '../src/modules/procurement/index.js';
import { startDatabase, type TestDatabase } from './support/database.js';

let db: TestDatabase;
beforeAll(async () => { db = await startDatabase(55472); });
afterAll(async () => { await db.stop(); });
beforeEach(async () => {
  await db.reset();
  await db.pool.query(
    `INSERT INTO procurement.approval_limits VALUES ('ravi', 'NGP1', 500000)`);
});

// Tests only: trusts a header. The real app validates an access token instead.
const fakeAuthentication: RequestHandler = (req, _res, next) => {
  req.user = { id: req.get('X-Test-User') ?? 'asha',
    permissions: ['procurement.raise', 'procurement.approve'] };
  next();
};

function app() {
  const clock = { now: () => new Date() };
  const procurement = createProcurementModule({ pool: db.pool, clock });
  return createApp({ authenticate: fakeAuthentication, routers: [procurement.routes] });
}

const body = { plantCode: 'NGP1', lines: [{ materialId: 'BOLT-M8', quantity: 500,
  unitPricePaise: 450 }] };
const count = async () => (await db.pool.query(
  'SELECT count(*)::int AS n FROM procurement.requisitions')).rows[0].n;

describe('POST /api/requisitions with Idempotency-Key', () => {
  it('replays a repeated request instead of raising a second requisition', async () => {
    const server = app();
    const first = await request(server).post('/api/requisitions')
      .set('Idempotency-Key', '"8e03978e-40d5-43e8-bc93-6894a57f9324"').send(body);
    const again = await request(server).post('/api/requisitions')
      .set('Idempotency-Key', '8e03978e-40d5-43e8-bc93-6894a57f9324')  // the bare form
      .send({ lines: body.lines, plantCode: 'NGP1' });             // keys in another order

    expect(first.status).toBe(201);
    expect(first.headers['idempotent-replayed']).toBeUndefined();
    expect(again.status).toBe(201);
    expect(again.headers['idempotent-replayed']).toBe('true');
    expect(again.body).toEqual(first.body);
    expect(again.headers.location).toBe(first.headers.location);
    expect(await count()).toBe(1);
  });

  it('refuses a key reused for a different request', async () => {
    const server = app();
    await request(server).post('/api/requisitions').set('Idempotency-Key', 'k-1').send(body);
    const other = await request(server).post('/api/requisitions').set('Idempotency-Key', 'k-1')
      .send({ ...body, plantCode: 'PUN1' });
    expect(other.status).toBe(422);
    expect(other.body.type).toBe('https://errors.example.com/idempotency-key-reused');
    expect(await count()).toBe(1);
  });

  it('keeps keys separate per user', async () => {
    const server = app();
    await request(server).post('/api/requisitions').set('Idempotency-Key', 'k-1').send(body);
    const res = await request(server).post('/api/requisitions').set('X-Test-User', 'kiran')
      .set('Idempotency-Key', 'k-1').send(body);
    expect(res.headers['idempotent-replayed']).toBeUndefined();
    expect(await count()).toBe(2);
  });

  it('does not use up a key when the first attempt fails', async () => {
    const key = { userId: 'asha', key: 'k-2', fingerprint: 'f' };
    await expect(withTransaction(db.pool, (tx) => once(tx, key, async () => {
      throw new Error('deadlock detected');
    }))).rejects.toThrow('deadlock');                 // the key rolled back with the work
    expect(await withTransaction(db.pool, (tx) => once(tx, key, async () => 'done')))
      .toEqual({ result: 'done', replayed: false });
  });

  it('without a key, every request raises a requisition', async () => {
    const server = app();
    await request(server).post('/api/requisitions').send(body);
    await request(server).post('/api/requisitions').send(body);
    expect(await count()).toBe(2);
  });
});

describe('business errors as problem details', () => {
  it('maps each kind of domain error to its status code', async () => {
    const server = app();
    const raised = await request(server).post('/api/requisitions').send(body);
    const approve = (id: string, user: string) => request(server)
      .post(`/api/requisitions/${id}/approval`).set('X-Test-User', user);

    const own = await approve(raised.body.id, 'asha');
    expect([own.status, own.body.type])
      .toEqual([403, 'https://errors.example.com/self-approval']);
    expect((await approve('5b0f2b8e-0d7b-4a4e-9a51-3c1f0e6f9d10', 'ravi')).status).toBe(404);
    expect((await approve('not-a-uuid', 'ravi')).status).toBe(400);
    expect((await approve(raised.body.id, 'ravi')).body).toMatchObject({ status: 'approved' });
    const twice = await approve(raised.body.id, 'ravi');
    expect([twice.status, twice.headers['content-type']])
      .toEqual([409, 'application/problem+json; charset=utf-8']);
  });
});
```

After the first test's two requests, the database holds one requisition and one key:

```text
 user_id | key                                  | fingerprint       | result
---------+--------------------------------------+-------------------+------------------------
 asha    | 8e03978e-40d5-43e8-bc93-6894a57f9324 | eaab1580…ddfb4d2a | {"id": "4f4d621a-…",
         |                                      |                   |  "status": "submitted",
         |                                      |                   |  "totalPaise": 225000}
```

> **Pitfall:** a client that generates a new key for every attempt defeats the whole mechanism. Generate the key once per user intention, for example when the form is opened or first submitted. Keep it with the form's state, and send the same key on every retry, including a manual retry after a page reload. Chapter 14's offline drafts store it in IndexedDB.

## Integrating external systems: the anti-corruption layer — 🟡 P2

When a module talks to the ERP, the ERP's model is not yours. Its names, codes, units and rules differ, and they were designed for a different purpose. Eric Evans calls the translating adapter an **anti-corruption layer**: it stops the external model from leaking into your domain.

```mermaid
flowchart TB
    UC["Use case<br/>postGoodsReceipt"] --> P["Port: ErpGateway<br/>in your own terms: material,<br/>plant, quantity, reason"]
    P -. "implemented by" .-> A["Adapter: ERP client<br/>translates names, codes, units<br/>handles login, timeouts, retries"]
    P -. "implemented by" .-> F["Fake ERP<br/>for tests and local development"]
    A --> E["ERP API<br/>its own field names, codes<br/>and error formats"]
```

- **The port speaks your domain's language.** In SAP, for example, a goods receipt for a purchase order is posted with movement type 101. That code belongs inside the adapter, not in your use cases.
- **The adapter owns the ERP's failure modes.** It sets timeouts, retries only when the call is idempotent (for instance through an external reference number that the ERP checks for duplicates), and maps ERP errors to domain errors.
- **Integrate asynchronously where you can.** The use case records "goods receipt to post" in the outbox; a handler posts it to the ERP with retries, and failures are parked for a person. The plant keeps working while the ERP is down for maintenance, and a reconciliation job catches anything that slipped through (Chapter 46).
- **At Solar, the integration route is not public.** Chapter 1's hypothesis H1 is that OData APIs or middleware are used, as they commonly are. Learn your team's approved integration route before writing any ERP call, and never post to a production ERP from a development machine.

## Cross-cutting concerns: where each one lives — 🟡 P2

| Concern | Where it lives | In the example |
|---|---|---|
| Input validation (shape and format) | The edge | Zod schemas in `routes.ts` |
| Business rules and invariants | The domain | `PurchaseRequisition` |
| Authentication | Edge middleware | `bearerAuthentication` |
| Authorization to use a feature | The edge | `requirePermission` |
| Authorization rules about one record | The domain or the application layer | No self-approval; approval limits |
| Transactions | The application layer, through a unit of work | `uow.run` |
| Idempotency | The application layer, in the work's transaction | `tx.once` |
| Errors to HTTP responses | The edge, in one place | `problemDetails` in `app.ts` |
| Logging and correlation IDs | Middleware and adapters | Chapter 16's `pino-http`; Chapter 37 |
| Time and randomness | Ports passed in | `Clock`, `newId` |
| Audit trail | Domain events or append-only history tables | Chapter 46 |
| Caching | A decorator around an adapter | Chapter 23 |
| Configuration | The composition root | `setting()` in `main.ts` |

## Recording and communicating architecture — 🔴 P1

### The C4 model

Simon Brown's C4 model describes software at four levels of zoom:

| Level | Shows | For |
|---|---|---|
| 1. System context | Your system as one box, with its users and the systems it talks to | Everyone, including the business |
| 2. Containers | The parts that run or store data separately: web app, API, database, queues, jobs | Engineers and operations |
| 3. Components | The main modules inside one container | The engineers who work on it |
| 4. Code | Classes and functions | Rarely drawn by hand; generate it if you need it |

A container diagram for the example:

```mermaid
flowchart TB
    USERS["Plant employees and approvers"]
    IDP["Identity provider<br/>for example Microsoft Entra ID"]
    subgraph PORTAL["Plant portal: the system"]
        SPA["Web front end<br/>Angular or React single-page app"]
        API["Backend API<br/>Node.js modular monolith"]
        DB[("PostgreSQL<br/>a schema per module")]
        RELAY["Outbox relay<br/>same image, its own process"]
    end
    MAIL["Mail server"]
    ERP["ERP<br/>for example SAP S/4HANA"]
    USERS --> SPA
    USERS -. "sign in with OpenID Connect" .-> IDP
    SPA -- "HTTPS and JSON,<br/>bearer token" --> API
    API -- "SQL" --> DB
    RELAY -- "SQL" --> DB
    RELAY -- "SMTP" --> MAIL
    RELAY -. "later: posts approved<br/>requisitions" .-> ERP
```

The API also fetches the identity provider's public keys to validate tokens; that arrow is left out to keep the diagram readable. The labels say "for example" deliberately. Chapter 1 verified that Solar runs SAP S/4HANA; which identity provider its applications use is a hypothesis.

### Architecture decision records

In 2011 Michael Nygard proposed **architecture decision records** (ADRs): one short text file for each significant decision, numbered and kept with the code. A complete example:

```text
# ADR-0004: Deliver notifications through a transactional outbox

Status: Accepted, 18 December 2026

## Context
Requesters and approvers must be told by email when a requisition is decided. Today the
service sends mail directly after saving. Twice last quarter the mail server was down
during a release: approvals were saved, nobody was told, and requesters phoned purchasing.
We run one PostgreSQL database and no message broker. Volumes are low: about 2,000
requisitions a month across all plants.

## Decision
Write each event to a platform.outbox table in the same transaction as the business
change. A relay delivers due messages to in-process handlers every second, retries with
exponential backoff, and parks a message after 10 failures. Handlers record the IDs of
the messages they have processed, so a redelivery does nothing.

## Consequences
+ No approval is saved without its notification, and no notification is sent for a
  change that rolled back.
+ A mail-server outage delays email instead of losing it.
- Delivery is at least once, so every handler must be idempotent.
- Email may arrive a few seconds later than today.
- We must monitor the backlog and parked messages, and purge old rows.

## Alternatives considered
Sending after commit: loses mail when the process crashes. Adding RabbitMQ: another system
to run, and publishing to it reliably would still need an outbox.
```

Good ADRs follow a few rules:

- One decision per record.
- An accepted ADR is not edited. To change the decision, write a new ADR that supersedes it, and mark the old one as superseded.
- Write the context so that a newcomer understands *why*, and include the alternatives you rejected.
- Keep ADRs in the repository (for example under `docs/adr/`) and review them in pull requests like code.

arc42 is a template for complete architecture documentation, and its section 9 is for decisions. For many teams, ADRs plus a C4 container diagram are enough.

> **Professional note:** writing ADRs is one of the best ways for a new engineer to contribute to architecture. When your team makes a decision in a meeting, offer to write it up. You will learn the reasoning, and the next new joiner will thank you.

## Twelve-factor apps — 🔵 P3

The Twelve-Factor App, published by engineers at Heroku in 2011, lists practices for services that deploy cleanly to cloud platforms. Most of them are now simply standard practice:

| Factor | Meaning | In the example |
|---|---|---|
| I. Codebase | One codebase in version control, deployed many times | One repository; test and production deploy the same code |
| II. Dependencies | Declare every dependency; never rely on system-wide packages | `package.json` and its lock file |
| III. Config | Keep configuration in the environment | `DATABASE_URL` and the `OIDC_*` variables read in `main.ts` |
| IV. Backing services | Databases and mail servers are attached resources, swapped by configuration | The pool and the mailer are passed in |
| V. Build, release, run | Keep the stages strictly separate | CI builds an image; a release combines it with configuration (Chapter 35) |
| VI. Processes | Processes are stateless; state lives in backing services | No session state in memory; the outbox lives in the database |
| VII. Port binding | The service exposes HTTP by binding to a port | `app.listen(PORT)` |
| VIII. Concurrency | Scale out by running more processes | More API instances, and more relays thanks to `SKIP LOCKED` |
| IX. Disposability | Start fast; shut down gracefully | The `SIGTERM` handler |
| X. Dev/prod parity | Keep environments alike | PostgreSQL in the tests too (PGlite here; Testcontainers at work) |
| XI. Logs | Write logs as an event stream to standard output | Chapter 37 |
| XII. Admin processes | Run one-off tasks, such as migrations, as processes with the same code | Migrations run as a separate step |

## Evolving the architecture you inherit — 🟡 P2

You will improve existing structures far more often than you design new ones. A safe sequence for carving a module out of a tangled codebase:

1. **Draw the current dependencies.** Use dependency-cruiser, ArchUnit or your IDE's dependency diagram.
2. **Write characterisation tests** around the behaviour you are about to move (Chapter 30).
3. **Introduce a seam.** Create the public interface, the future `index.ts`, and move callers onto it one at a time.
4. **Add the architecture test with a baseline.** At first, list the known violations and allow the list only to shrink. ArchUnit calls this "freezing" a rule.
5. **Move the tables into the module's schema** with expand-and-contract migrations (Chapter 24). Replace cross-module joins with API calls or local copies.
6. **Extract only for a real reason.** If you later need a separate service, put it behind the same interface and move traffic over gradually. This is the strangler fig approach (Chapter 46).

## Architecture across stacks — 🟡 P2

| Idea | TypeScript (this chapter) | NestJS (Chapter 17) | Spring Boot (Chapter 18) | ASP.NET Core (Chapter 19) |
|---|---|---|---|---|
| Module boundary | A folder with an `index.ts`, checked by a test or dependency-cruiser | `@Module` with `exports`; TypeScript imports are still unrestricted, so add the same checks | A top-level package; Spring Modulith verifies access and cycles | One project per module with `internal` types; NetArchTest or ArchUnitNET |
| Wiring | A hand-written composition root | Nest's injector | The application context | `IServiceCollection` |
| Transaction boundary | `withTransaction` around a use case | The ORM's or query builder's transaction (TypeORM, Prisma, MikroORM) | `@Transactional` on a service method | `SaveChangesAsync`, or an explicit transaction |
| Optimistic concurrency | A version column in the `UPDATE` | The ORM's version column | JPA `@Version` | An EF Core concurrency token |
| Reliable events | The outbox in this chapter | An outbox table, as here | Spring Modulith's event publication registry, or an outbox table | An outbox table, or a library's outbox (Wolverine, MassTransit, NServiceBus) |
| Architecture tests | The test in this chapter; dependency-cruiser | The same | ArchUnit; Spring Modulith | NetArchTest; ArchUnitNET |

Many .NET "clean architecture" templates send every command through a mediator library, usually MediatR. Since July 2025, MediatR has been dual-licensed: under the Reciprocal Public License 1.5, or under a paid commercial licence. AutoMapper changed the same way, and MassTransit's version 9 is commercial. A use-case function or class called directly, as in this chapter, needs no library at all. Before adding any library to a company codebase, check its licence (Chapter 38 covers supply-chain risk).

## Common mistakes and professional practice — 🔴 P1

- Choosing microservices for a team of five because they are modern.
- Business rules in controllers, SQL in services, and HTTP status codes in the domain.
- A "common" or "utils" module that every module imports and that slowly collects business logic.
- Cross-module joins and foreign keys "for convenience", which make modules impossible to separate later.
- Sending emails or calling the ERP inside the database transaction, or right after the commit, without an outbox.
- Retrying `POST` requests without idempotency keys.
- Interfaces with one implementation and no real boundary behind them, and mocks everywhere.
- Architecture decided in meetings and recorded nowhere.

Review checklist for a pull request:

- Is the logic in the right place: shape checks at the edge, rules in the domain, coordination and transactions in use cases?
- Does any module import another module's internals or touch its tables?
- Does every new side effect (email, message, ERP call) go through the outbox, or is it explicitly acceptable to lose it?
- Is every new consumer idempotent?
- Can every new `POST` endpoint be retried safely?
- Does a decision that is hard to reverse have an ADR?
- Do the architecture tests still pass without new exceptions?

## Explain it

**30 seconds:** "I keep business rules in a domain layer with no I/O, put each use case and its transaction in an application layer, and keep HTTP, the database and other systems in adapters, with dependencies pointing inward. I organise by feature, as a modular monolith with a schema per module and tests that enforce the boundaries, until there is a real reason for a separate service."

**60 seconds, add:** "For reliability, side effects go through a transactional outbox. The event is written in the same transaction as the change, a relay delivers it with retries and backoff, and consumers deduplicate on the message ID, because delivery is at least once. `POST` endpoints accept an `Idempotency-Key`, stored with the result in the same transaction, so a retry replays the result instead of repeating the action. Decisions go into ADRs, and the structure into a C4 container diagram."

## Discussion questions

- *What is the difference between layered and hexagonal architecture?* → Both separate concerns. In a layered design, business code depends on the data-access layer below it. In a hexagonal design, the business core defines ports and infrastructure implements them, so dependencies point inward and the core can be tested without a database.
- *Where should a database transaction start and end?* → In the application layer, around one use case, because that is where you know which changes belong together. Not in controllers, which deal with HTTP, and not in repositories, which cannot see the whole use case.
- *Why not just send the email after the commit?* → A crash or a mail outage after the commit loses the email for good, with nothing to retry it. An outbox records the intention in the same transaction and retries until the message is delivered.
- *Can an outbox deliver a message twice? What do you do about it?* → Yes: after a crash between handling and marking, or when a lease expires. Each consumer records processed message IDs in the same transaction as its own effects, so a duplicate does nothing.
- *What does `FOR UPDATE SKIP LOCKED` do, and why does a relay use it?* → It locks the selected rows and skips rows that another transaction has locked. Several relay processes can then claim different messages at the same time, without waiting and without claiming the same message twice.
- *How does an `Idempotency-Key` make a `POST` safe to retry?* → The server stores the key with the result of the first request. A repeat with the same key and the same body gets the stored result; a repeat with a different body gets 422.
- *Modular monolith or microservices for a new plant portal?* → Usually a modular monolith: one deployment, in-process calls, local transactions and boundaries enforced by tests. Extract a service later if a module needs separate scaling, its own release cadence, a separate owning team or isolation.
- *What is an anti-corruption layer?* → An adapter that translates between an external system's model, such as an ERP's codes and field names, and your domain's model, so that the external model does not spread through your code.
- *What is an ADR, and when do you write one?* → A short record of a significant decision, with its context, the decision, its consequences and the alternatives considered. Write one when a decision would be expensive to reverse or is likely to be questioned later.

## Revision notes

- Architecture is the set of decisions that are expensive to change. It is driven by quality attributes, which trade off against each other. Conway's law: system structure mirrors communication structure.
- Layers: presentation (the edge), application, domain, infrastructure. A transaction script suits simple logic; a domain model suits rich rules. An anemic domain model is a warning sign when the rules are rich.
- Ports and adapters (hexagonal, onion, clean): source-code dependencies point inward. Driving adapters call the core; driven adapters are called through ports. Create ports only at real boundaries.
- Domain: entities, value objects, aggregates (consistency boundaries; one per transaction), domain events, repositories. Money as integers or decimals, never floats.
- Application: one function per use case; a unit of work for the transaction; optimistic concurrency with a version column.
- Edge: check shape, check coarse permissions, and map error kinds to status codes in one place. The composition root wires concrete adapters; DI containers automate it.
- Modular monolith: a public API per module, a schema per module, no cross-module joins, communication by calls or events, and boundary tests as fitness functions. Monolith first; avoid the distributed monolith.
- Dual-write problem → transactional outbox: the event is written in the same transaction; the relay claims with a lease and `SKIP LOCKED`, backs off and parks. Delivery is at least once, so consumers keep an inbox of processed message IDs.
- Idempotency keys (IETF draft-09, not yet an RFC): quoted string value; 400 if missing, 422 if reused for a different request, 409 while in progress. Store the key and result in the work's transaction, fingerprint the validated body, scope keys per user, and expire them.
- Anti-corruption layer for ERP integration. C4 levels; ADRs; twelve-factor. Evolve with characterisation tests, seams, baselines, expand-and-contract migrations and the strangler fig.

## Exercises

1. **[Explain, Easy]** Where does it belong? For each item, name its place in this chapter's structure and give one sentence of reasoning. (a) The plant code must be four upper-case letters or digits. (b) The approver's limit must cover the total. (c) The SQL that loads a requisition's lines. (d) Turning a `conflict` error into status 409. (e) Deciding that the approval and its event commit together. (f) The wording of the approval email. (g) Reading `DATABASE_URL`. (h) Checking that the user has the `procurement.approve` permission.
2. **[Build, Medium]** Rejecting with a reason. Add `POST /api/requisitions/{id}/rejection` with a body `{ "reason": "…" }`. The reason is required and must be 1 to 500 characters after trimming, and requesters cannot reject their own requisitions. Store the reason, publish a `procurement.requisition-rejected` event, and email the requester with the reason. Write the tests first.
3. **[Debug, Medium]** The lost notifications. To stop duplicate emails, a colleague changes the relay's loop, shown below, so that it marks each message as published *before* calling the handler. What delivery guarantee does the relay now give? Describe two concrete ways in which a notification is now lost. When, if ever, is this trade acceptable, and what was the right fix for the duplicates?

```ts
for (const row of rows) {
  await db.query('UPDATE platform.outbox SET published_at = now() WHERE id = $1',
    [row.id]);
  await handle({ messageId: row.message_id, type: row.type, payload: row.payload,
    attempts: row.attempts });
}
```

4. **[Build, Easy]** Two more rules. Add architecture tests checking that (a) HTTP adapters never import infrastructure and (b) domain code never reads the system clock, through `new Date()` without arguments or through `Date.now()`. Prove that each test fails by adding a violation, then remove it.
5. **[Build, Medium]** Housekeeping. Write `purgeExpired(db, retention)`. It deletes idempotency keys older than 24 hours and outbox messages published more than 7 days ago, and returns how many of each it deleted. It must never delete an unpublished (pending or parked) message. Test it against PostgreSQL. Then explain how you would schedule it when three instances of the service are running.
6. **[Design, Hard]** Order per requisition. The ERP must receive "approved" and then "cancelled" for the same requisition, in that order, every time. Explain two ways in which the current relay can deliver them in the wrong order. Change the outbox so that messages for the same requisition are delivered strictly in order, without holding up other requisitions, and test it.
7. **[Design, Medium]** To split or not. The maintenance team asks for procurement to become its own microservice "so that we can deploy independently". The facts: six developers in one team; a release every two weeks; one PostgreSQL server; about 2,000 requisitions a month; the ERP is the system of record for purchase orders; and raising a requisition reserves budget in the finance module in the same transaction. Write an ADR with your decision.

<!-- SOLUTIONS -->

### Exercise 1 — Where does it belong?

| Item | Place | Why |
|---|---|---|
| (a) Plant-code format | The edge: the Zod schema in `routes.ts` | It is about the shape of the input; reject it before any work starts |
| (b) Approver's limit covers the total | The domain: `PurchaseRequisition.approve` | It is a business invariant that must hold however the approval arrives: HTTP, a batch job or a message |
| (c) SQL loading the lines | Infrastructure: the repository in `pg-unit-of-work.ts` | Only adapters know about tables and SQL |
| (d) `conflict` becomes 409 | The edge: `problemDetails` in `app.ts` | HTTP is a delivery detail; the domain names only the kind of error |
| (e) Approval and event commit together | The application layer: `approveRequisition` inside `uow.run` | The use case knows which changes form one unit |
| (f) The approval email's wording | The notifications module's handler | It is notification behaviour; procurement only publishes the fact that an approval happened |
| (g) Reading `DATABASE_URL` | The composition root, `main.ts` | Configuration comes from the environment and is passed in from one place |
| (h) The `procurement.approve` permission | The edge: `requirePermission` | Coarse, per-feature authorization; the finer rules (self-approval, limits) are in the domain |

### Exercise 2 — Rejecting with a reason

The tests came first: a domain test for the reason and the event, an HTTP test for the endpoint, and an outbox test for the email. Then the changes, working inward from the database.

The migration adds a nullable column, because rows rejected before this release have no reason:

```sql
-- migrations/002_rejection_reason.sql
-- Nullable: rows rejected before this release have no reason. A CHECK that every rejected
-- row has one can follow after a backfill (expand, migrate, contract: Chapter 24).
ALTER TABLE procurement.requisitions ADD COLUMN rejection_reason text;
```

The domain gains the event, a `rejectionReason` field in `RequisitionState` (set to `null` by `raise`), and a `reject` method that validates the reason and returns the event:

```ts
// src/modules/procurement/domain/requisition.ts (excerpt)
/** Published when a requisition is rejected. */
export interface RequisitionRejected {
  readonly type: 'procurement.requisition-rejected';
  readonly requisitionId: string;
  readonly plantCode: string;
  readonly requestedBy: string;
  readonly rejectedBy: string;
  readonly reason: string;
  readonly rejectedAt: string;
}
```

```ts
// src/modules/procurement/domain/requisition.ts (excerpt)
reject(userId: string, reason: string, now: Date): RequisitionRejected {
  this.#checkCanDecide(userId);
  const why = reason.trim();
  if (why.length === 0 || why.length > 500) {
    throw new DomainError('invalid', 'bad-reason', 'Give a reason of 1 to 500 characters');
  }
  this.#state = { ...this.#state, status: 'rejected', decidedBy: userId,
    rejectionReason: why };
  return {
    type: 'procurement.requisition-rejected',
    requisitionId: this.id,
    plantCode: this.#state.plantCode,
    requestedBy: this.#state.requestedBy,
    rejectedBy: userId,
    reason: why,
    rejectedAt: now.toISOString(),
  };
}
```

`ProcurementEvent` becomes `RequisitionApproved | RequisitionRejected`. The use case mirrors `approveRequisition`, and both now share a `load` helper. A rejecter needs no approval limit: the limit protects money that would be spent, and a rejection spends nothing.

```ts
// src/modules/procurement/application/use-cases.ts (excerpt)
  async function rejectRequisition({ requisitionId, userId, reason }: RejectRequisition) {
    return uow.run(async (tx) => {
      const requisition = await load(tx, requisitionId);
      const rejected = requisition.reject(userId, reason, clock.now());
      await tx.requisitions.update(requisition);
      await tx.publish([rejected]);
      return summarize(requisition);
    });
  }

  return { raiseRequisition, approveRequisition, rejectRequisition };
}

async function load(tx: ProcurementTx, id: string) {
  const requisition = await tx.requisitions.find(id);
  if (!requisition) {
    throw new DomainError('not-found', 'requisition-not-found',
      `There is no requisition ${id}`);
  }
  return requisition;
}
```

The repository reads and writes `rejection_reason`, and the route validates the body:

```ts
// src/modules/procurement/http/routes.ts (excerpt)
router.post('/requisitions/:id/rejection', requirePermission('procurement.approve'),
  async (req, res) => {
    const requisitionId = z.uuid().parse(req.params.id);
    const { reason } = RejectBody.parse(req.body);
    res.json(await useCases.rejectRequisition({ requisitionId, userId: req.user!.id, reason }));
  });
```

With two handlers that differ only in wording, the deduplication logic moved into one helper:

```ts
// src/modules/notifications/notify-once.ts
import type pg from 'pg';
import { withTransaction } from '../../platform/db.js';
import type { Message } from '../../platform/outbox.js';
import type { Mail, Mailer, UserDirectory } from './ports.js';

export interface NotificationDeps {
  readonly pool: pg.Pool;
  readonly mailer: Mailer;
  readonly users: UserDirectory;
}

/** Sends one mail per message and consumer; a redelivered message is ignored. */
export async function notifyOnce(deps: NotificationDeps, consumer: string, message: Message,
  recipientId: string, mail: Omit<Mail, 'to'>) {
  const to = await deps.users.emailOf(recipientId);
  await withTransaction(deps.pool, async (tx) => {
    const first = await tx.query(
      `INSERT INTO notifications.processed_messages (consumer, message_id)
       VALUES ($1, $2) ON CONFLICT DO NOTHING`, [consumer, message.messageId]);
    if (first.rowCount === 0) return;
    await deps.mailer.send({ to, ...mail });
  });
}
```

```ts
// src/modules/notifications/index.ts: the module's public API
import type { Handler } from '../../platform/outbox.js';
import type { RequisitionApproved, RequisitionRejected } from '../procurement/index.js';
import { notifyOnce, type NotificationDeps } from './notify-once.js';

export type { Mail, Mailer, UserDirectory } from './ports.js';
export { consoleMailer, recipientsTable } from './adapters.js';

export function createNotificationsModule(deps: NotificationDeps) {
  const handlers: Record<string, Handler[]> = {
    'procurement.requisition-approved': [async (message) => {
      const e = message.payload as RequisitionApproved;
      await notifyOnce(deps, 'notifications.requisition-approved', message, e.requestedBy, {
        subject: `Requisition ${e.requisitionId} approved`,
        text: `Your requisition for plant ${e.plantCode} was approved by ${e.approvedBy}.`,
      });
    }],
    'procurement.requisition-rejected': [async (message) => {
      const e = message.payload as RequisitionRejected;
      await notifyOnce(deps, 'notifications.requisition-rejected', message, e.requestedBy, {
        subject: `Requisition ${e.requisitionId} rejected`,
        text: `${e.rejectedBy} rejected your requisition: ${e.reason}`,
      });
    }],
  };
  return { handlers };
}
```

Each handler passes its own consumer name. If both handlers ever reacted to the same message, each would still record and skip its own duplicates. The new tests:

```ts
// test/requisition.test.ts (excerpt)
it('is rejected only with a reason, and says so', () => {
  const requisition = raise();
  expect(() => requisition.reject('ravi', '   ', now))
    .toThrow(expect.objectContaining({ code: 'bad-reason' }));
  expect(requisition.reject('ravi', ' Use the rate contract ', now)).toEqual({
    type: 'procurement.requisition-rejected', requisitionId: 'pr-1', plantCode: 'NGP1',
    requestedBy: 'asha', rejectedBy: 'ravi', reason: 'Use the rate contract',
    rejectedAt: '2026-12-18T09:30:00.000Z',
  });
  expect(requisition.state).toMatchObject({ status: 'rejected',
    rejectionReason: 'Use the rate contract' });
});
```

```ts
// test/http.test.ts (excerpt)
describe('POST /api/requisitions/{id}/rejection', () => {
  it('rejects with a reason, refusing blank reasons and the requester', async () => {
    const server = app();
    const raised = await request(server).post('/api/requisitions').send(body);
    const reject = (user: string, reason: string) => request(server)
      .post(`/api/requisitions/${raised.body.id}/rejection`).set('X-Test-User', user)
      .send({ reason });

    expect((await reject('ravi', '  ')).status).toBe(400);
    expect((await reject('asha', 'Changed my mind')).status).toBe(403);
    const res = await reject('ravi', 'Use the rate contract');
    expect([res.status, res.body.status]).toEqual([200, 'rejected']);
    const { rows } = await db.pool.query(
      'SELECT status, decided_by, rejection_reason, version FROM procurement.requisitions');
    expect(rows).toEqual([{ status: 'rejected', decided_by: 'ravi',
      rejection_reason: 'Use the rate contract', version: 1 }]);
  });
});
```

```ts
// test/outbox.test.ts (excerpt)
it('tells the requester about a rejection, with the reason', async () => {
  const { sent, procurement, relay } = system();
  const { result } = await procurement.useCases.raiseRequisition(
    { plantCode: 'NGP1', requestedBy: 'asha', lines });
  await procurement.useCases.rejectRequisition(
    { requisitionId: result.id, userId: 'ravi', reason: 'Use the rate contract' });
  expect(await relay()).toBe(1);
  expect(sent).toEqual([{ to: 'asha@example.com', subject: `Requisition ${result.id} rejected`,
    text: 'ravi rejected your requisition: Use the rate contract' }]);
});
```

All 27 tests pass: the original 24 plus these 3. Two design notes:

- The reason is trimmed in both places: by Zod at the edge (`.trim().min(1)`) and by the domain. The domain check is not redundant, because a future batch job or message consumer will not pass through the HTTP schema.
- A `CHECK` that every rejected row has a reason must wait. First backfill the old rows (for example with "No reason recorded"), then add the constraint with `NOT VALID` and validate it. This is the expand-and-contract pattern of Chapter 24.

### Exercise 3 — The lost notifications

The relay now gives **at-most-once** delivery: each message is delivered once or not at all. Two ways a notification is lost:

1. **The handler fails.** The mail server returns "421 Service not available". The message has already been marked published, so the claim query never selects it again, and the requester is never told.
2. **The process stops between the two statements.** A deployment, an out-of-memory kill or a pod eviction arrives after the `UPDATE` and before the send. The message is again marked published and never sent.

There is also a third, quieter loss: the error is never recorded, so nobody notices. The `attempts` and `last_error` columns stay empty.

At-most-once is acceptable only for messages whose loss is harmless, typically because a newer message soon supersedes them. A "refresh your dashboard" signal or a stream of telemetry readings are examples. It is not acceptable for approvals, ERP postings or anything an auditor might ask about.

The right fix for duplicate emails is the one already in place: at-least-once delivery plus an idempotent consumer. The `processed_messages` inbox makes a redelivery do nothing. If duplicates still appear, look for a handler that skips the inbox, or one whose side effect happens outside its transaction.

### Exercise 4 — Two more rules

```ts
// test/architecture.test.ts (excerpt)
it('HTTP adapters do not reach into infrastructure', () => {
  expect(violations((from, to) => layerOf(from) === 'http'
    && layerOf(to) === 'infrastructure')).toEqual([]);
});

it('domain code never reads the system clock', () => {
  const readsClock = /\bnew Date\(\s*\)|\bDate\.now\(/;
  const offenders = readdirSync(SRC, { recursive: true, encoding: 'utf8' }).map(unix)
    .filter((file) => layerOf(file) === 'domain' && file.endsWith('.ts'))
    .filter((file) => readsClock.test(readFileSync(join(SRC, file), 'utf8')));
  expect(offenders).toEqual([]);
});
```

To prove the rules work, `routes.ts` was made to import `pgUnitOfWork`, and `approve` was made to use `new Date().toISOString()` instead of the `now` parameter. Both tests failed with the offenders named (the long line is wrapped here):

```text
     × HTTP adapters do not reach into infrastructure
     × domain code never reads the system clock
+   "modules/procurement/http/routes.ts
       -> modules/procurement/infrastructure/pg-unit-of-work.ts",
+   "modules/procurement/domain/requisition.ts",
```

After the violations were removed, all tests passed again. The clock rule protects testability: a domain that reads the system clock cannot be tested for "approved at 09:30", and its behaviour around midnight or month end cannot be tested at all. `new Date(value)` with an argument is allowed, because it parses a value instead of reading the time.

### Exercise 5 — Housekeeping

```ts
// src/platform/housekeeping.ts
import type { Queryable } from './db.js';

export interface Retention {
  readonly keyHours?: number;         // longer than any client keeps retrying
  readonly publishedDays?: number;    // long enough to investigate an incident
}

/** Deletes expired idempotency keys and old delivered messages. Pending ones stay. */
export async function purgeExpired(db: Queryable,
  { keyHours = 24, publishedDays = 7 }: Retention = {}) {
  const keys = await db.query(
    `DELETE FROM platform.idempotency_keys
      WHERE created_at < now() - make_interval(hours => $1)`, [keyHours]);
  const messages = await db.query(
    `DELETE FROM platform.outbox
      WHERE published_at < now() - make_interval(days => $1)`, [publishedDays]);
  return { keys: keys.rowCount ?? 0, messages: messages.rowCount ?? 0 };
}
```

```ts
// test/housekeeping.test.ts
import { afterAll, beforeAll, expect, it } from 'vitest';
import { purgeExpired } from '../src/platform/housekeeping.js';
import { startDatabase, type TestDatabase } from './support/database.js';

let db: TestDatabase;
beforeAll(async () => { db = await startDatabase(55473); });
afterAll(async () => { await db.stop(); });

it('deletes what has expired and nothing else', async () => {
  await db.pool.query(
    `INSERT INTO platform.idempotency_keys (user_id, key, fingerprint, created_at)
     VALUES ('asha', 'old', 'f', now() - interval '25 hours'), ('asha', 'new', 'f', now())`);
  await db.pool.query(
    `INSERT INTO platform.outbox (type, payload, published_at, created_at) VALUES
       ('sent-long-ago', '{}', now() - interval '8 days', now() - interval '8 days'),
       ('sent-yesterday', '{}', now() - interval '1 day', now() - interval '1 day'),
       ('parked', '{}', NULL, now() - interval '30 days')`);

  expect(await purgeExpired(db.pool)).toEqual({ keys: 1, messages: 1 });
  const keys = await db.pool.query('SELECT key FROM platform.idempotency_keys');
  const left = await db.pool.query('SELECT type FROM platform.outbox ORDER BY id');
  expect(keys.rows).toEqual([{ key: 'new' }]);
  expect(left.rows).toEqual([{ type: 'sent-yesterday' }, { type: 'parked' }]);
});
```

The test passes. `published_at < …` is never true for `NULL`, so pending and parked messages cannot match. The test proves this with a 30-day-old parked message that survives.

Scheduling with three instances: if each instance ran the purge on a timer, the deletes would be harmless but wasteful, and the instances would compete for the same rows. Better options:

- A single scheduler: a Kubernetes CronJob (Chapter 34) or the `pg_cron` extension.
- Inside the application, take a PostgreSQL advisory lock first, so that only one instance runs the purge: `SELECT pg_try_advisory_lock(…)`, and skip the run if it returns `false`.

On large tables, delete in batches (`DELETE … WHERE id IN (SELECT id … LIMIT 5000)`, repeated until nothing is left) to avoid long locks and a burst of write-ahead log. Or partition the outbox by month and drop whole partitions. The inbox (`notifications.processed_messages`) also needs purging, but by its own module, and with a retention longer than any message could be redelivered. The platform should not delete another module's tables.

### Exercise 6 — Order per requisition

The current relay can reorder two messages for the same requisition in two ways:

1. **A failure.** "Approved" fails (the ERP is down) and is pushed back by the backoff. "Cancelled", which is now due, is delivered first.
2. **Two relays.** They claim the two messages in different batches at the same moment, and the relay holding "cancelled" finishes first.

The fix: give each message an ordering key, the requisition ID, and let the claim query take a message only if no *older* message with the same key is still unpublished:

```sql
-- migrations/003_outbox_ordering.sql
ALTER TABLE platform.outbox ADD COLUMN aggregate_id text;
CREATE INDEX outbox_pending_by_aggregate
  ON platform.outbox (aggregate_id, id) WHERE published_at IS NULL;
```

```ts
// src/platform/outbox.ts (excerpt)
/** Call inside the business transaction. Events with the same aggregate stay in order. */
export async function appendToOutbox(tx: Queryable, aggregateId: string | null,
  events: readonly OutboxEvent[]) {
  for (const event of events) {
    await tx.query(
      'INSERT INTO platform.outbox (aggregate_id, type, payload) VALUES ($1, $2, $3)',
      [aggregateId, event.type, JSON.stringify(event)]);
  }
}
```

```ts
// src/platform/outbox.ts (excerpt)
const CLAIM = `
  WITH claimed AS (
    UPDATE platform.outbox
       SET available_at = now() + make_interval(secs => $2)
     WHERE id IN (SELECT o.id FROM platform.outbox o
                   WHERE o.published_at IS NULL AND o.available_at <= now()
                     AND o.attempts < $3
                     AND NOT EXISTS (                -- an older message is still pending
                           SELECT 1 FROM platform.outbox older
                            WHERE older.aggregate_id = o.aggregate_id
                              AND older.published_at IS NULL
                              AND older.id < o.id)
                   ORDER BY o.id
                   LIMIT $1
                   FOR UPDATE SKIP LOCKED)
    RETURNING id, message_id, type, payload, attempts)
  SELECT * FROM claimed ORDER BY id`;
```

The procurement adapter passes the requisition ID. Because one transaction changes one aggregate, all the events from one `publish` call share it:

```ts
    // One transaction changes one requisition, so its events share one ordering key.
    publish: (events) => appendToOutbox(db, events[0]?.requisitionId ?? null, events),
```

```ts
// test/ordering.test.ts
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { appendToOutbox, relayOutbox, type Message } from '../src/platform/outbox.js';
import { startDatabase, type TestDatabase } from './support/database.js';

let db: TestDatabase;
beforeAll(async () => { db = await startDatabase(55474); });
afterAll(async () => { await db.stop(); });
beforeEach(async () => {
  await db.reset();
  await appendToOutbox(db.pool, 'pr-A', [{ type: 'a1' }]);
  await appendToOutbox(db.pool, 'pr-B', [{ type: 'b1' }]);
  await appendToOutbox(db.pool, 'pr-A', [{ type: 'a2' }]);
});

it('hands out one message per aggregate at a time, oldest first', async () => {
  const seen: string[] = [];
  const handle = async (m: Message) => { seen.push(m.type); };
  expect(await relayOutbox(db.pool, handle)).toBe(2);
  expect(seen).toEqual(['a1', 'b1']);                // a2 waits for a1
  expect(await relayOutbox(db.pool, handle)).toBe(1);
  expect(seen).toEqual(['a1', 'b1', 'a2']);
});

it('holds back later messages while an earlier one keeps failing', async () => {
  const seen: string[] = [];
  let failA1 = true;
  const handle = async (m: Message) => {
    if (m.type === 'a1' && failA1) throw new Error('ERP unavailable');
    seen.push(m.type);
  };
  await relayOutbox(db.pool, handle);
  expect(seen).toEqual(['b1']);                      // other aggregates carry on
  await db.pool.query('UPDATE platform.outbox SET available_at = now()');
  await relayOutbox(db.pool, handle);
  expect(seen).toEqual(['b1']);                      // a2 still waits behind a1

  failA1 = false;
  await db.pool.query('UPDATE platform.outbox SET available_at = now()');
  await relayOutbox(db.pool, handle);
  await relayOutbox(db.pool, handle);
  expect(seen).toEqual(['b1', 'a1', 'a2']);
});
```

Both tests pass, along with the earlier outbox tests. They show that other aggregates carry on while one is blocked, and that a failing message holds back only the later messages for its own requisition. This works with several relays as well. A claimed message is still unpublished, so it blocks its successors until it is marked published, whichever relay holds it.

The price: messages for one requisition are strictly serial, and one parked message blocks its requisition's later messages until a person resolves it. Here that is the intended behaviour, but alert on it. Kafka offers the same guarantee by partition key: messages with the same key go to the same partition and are read in order (Chapter 41).

### Exercise 7 — To split or not

```text
# ADR-0007: Keep procurement as a module of the plant portal

Status: Accepted

## Context
The maintenance team asked for procurement to become a separate service so that it can be
deployed independently. One team of six develops the whole portal and releases every two
weeks. Raising a requisition reserves budget in the finance module in the same database
transaction. Volumes are low (about 2,000 requisitions a month), and the ERP remains the
system of record for purchase orders. We run one PostgreSQL server.

## Decision
Procurement stays a module of the modular monolith. We make its boundary real: a public
API in index.ts, its own schema, no cross-module joins, architecture tests in CI, and
events to other modules through the outbox. We will reconsider if a separate team takes
over procurement, if its load or availability needs diverge from the portal's, or if it
must be released on a different schedule.

## Consequences
+ The budget reservation stays a local transaction. A separate service would need a saga,
  with compensations for failed reservations and a period in which a requisition exists
  without its reservation.
+ One pipeline, one deployment and one set of dashboards for a team of six.
+ A clean module boundary keeps extraction possible later, behind the same API.
- Procurement changes still ship with the rest of the portal. To release them faster we
  will shorten the release cycle and use feature flags, rather than split the deployment.

## Alternatives considered
A procurement microservice with its own database: independent deployment, but a
distributed budget reservation, network failure modes, and a second deployment for one
team to run. The team does not need independent deployment; it needs faster releases.
```

The reasoning to notice: the request names a *means* (a microservice), and the ADR identifies the *need* behind it (faster, safer releases of procurement changes). It then meets that need more cheaply, and records the conditions under which the decision should be revisited.
