## HTTP APIs at work — 🔴 P1

The first half of this chapter covered HTTP and REST the way interviews ask about them. This half covers what changes when other people depend on your API for years. A React screen, a mobile app on a supervisor's phone, another team's service and an integration with the ERP all call it, often in versions you cannot update. Your job is to design an API that is easy to use correctly. It must tell clients exactly what went wrong, survive retries and concurrent edits, and change over the years without breaking its callers.

The running example is a small **maintenance work-order API**. A planner creates a work order for a piece of equipment ("replace the mechanical seal on pump PUMP-104"), releases it to the shop floor, and a technician starts and completes it. The workflow is common to every plant, whatever it produces, and it has everything an API design needs: a lifecycle, concurrent editors, money, dates, lists that grow, and a slow report.

> **Note:** every HTTP exchange in this half is real output from curl 8.7.1 against the chapter's Express 5.3.0 service on Node.js 24.12, with zod 4.6.7 for validation. The `Date` header is removed, and so are `Connection` and `Keep-Alive` except in the debugging section; JSON bodies are indented for print. The service's 67 Vitest tests, including the exercise solutions, all pass. The OpenAPI description was linted with Redocly CLI 2.97.0, and the contract test uses Ajv 8.20.0. The facts about standards come from the RFCs and specifications named in the text, read in December 2026. Logs inside exercise statements are invented scenarios.

> **Hypothesis:** none of the public sources examined in Chapter 1 says which API styles, gateways or frameworks Solar Industries' applications use, or whether they publish OpenAPI descriptions. Read this half as general practice. In your first weeks, collect the API guidelines your team follows. If there are none, the checklist at the end of this half is a good start for one.

The service has these parts:

```mermaid
flowchart LR
  C["Clients<br/>React, mobile,<br/>other services"] --> M["Request ID, CORS,<br/>authentication,<br/>JSON parsing"]
  M --> W["/api/v1/work-orders<br/>list, read, create,<br/>replace, patch"]
  M --> T["/work-orders/{id}/transitions<br/>status changes"]
  M --> R["/api/v1/reports/backlog<br/>202 Accepted"]
  R --> O["/api/v1/operations/{id}<br/>poll for the result"]
  M --> L["/api/v1/workorders<br/>old URL, deprecated"]
  W & T & O & L --> E["Problem Details<br/>for every error"]
```

## Designing resources for a business workflow — 🔴 P1

Start from the business process, not from the database tables. A work order moves through a fixed set of states, and the rules about who may change what depend on the state:

```mermaid
stateDiagram-v2
    [*] --> DRAFT: planner creates
    DRAFT --> RELEASED: planner releases
    DRAFT --> CANCELLED
    RELEASED --> IN_PROGRESS: technician starts
    RELEASED --> CANCELLED
    IN_PROGRESS --> COMPLETED: technician completes
    COMPLETED --> [*]
    CANCELLED --> [*]
```

The API exposes these resources:

| Resource | Methods | Purpose |
|---|---|---|
| `/api/v1/work-orders` | `GET`, `POST` | List work orders, filtered and paged; create one with an ID chosen by the server |
| `/api/v1/work-orders/{id}` | `GET`, `PUT`, `PATCH` | Read one; create it with an ID chosen by the client, or replace it; change some fields |
| `/api/v1/work-orders/{id}/transitions` | `POST` | Move a work order to another status |
| `/api/v1/reports/backlog` | `POST` | Start a report that may take minutes |
| `/api/v1/operations/{id}` | `GET` | Poll a long-running operation for its result |

Three design decisions are worth explaining.

**Status changes are not field edits.** A client could send `PATCH {"status": "COMPLETED"}`, but a status change is a business event with its own rules. Only certain transitions are allowed, they may need different permissions, they are audited, and they may trigger work: completing a work order books the technician's hours and tells the stores to return unused spare parts. A dedicated resource, `POST /work-orders/{id}/transitions` with `{"to": "COMPLETED"}`, gives that event a place for its rules, and lets the API answer "not allowed from DRAFT" with the transitions that are allowed. Google's API design guide calls such operations *custom methods* and writes them as `POST /workOrders/123:complete`. Whatever style you choose, use it consistently.

**The JSON is a contract, not a copy of the table.** Chapter 20 warned that serialising entities directly makes every new column part of the public API. Here the stored row has a `version` column for optimistic locking, but no client ever sees it. The version travels in the `ETag` header instead, as the next sections show:

```ts
// src/workOrders.ts (excerpt)
/** The fields a client controls, without the ones the server manages. */
function clientFields(wo: WorkOrder): WorkOrderInput {
  const { id: _id, status: _s, createdAt: _c, updatedAt: _u, version: _v, ...fields } = wo;
  return fields;
}

/** The JSON a client sees: everything except the version, which travels in the ETag. */
function toJson(wo: WorkOrder) {
  const { version: _version, ...json } = wo;
  return json;
}
```

**Clients send only what they control.** The input schema lists the fields a client may set. The server owns the ID, the status and the timestamps, and a client that sends them, or misspells a field, gets a 400 instead of silent loss:

```ts
// src/schemas.ts: what clients may send. openapi.yaml describes the same contract for others.
import { z } from 'zod';

export const Priority = z.enum(['LOW', 'NORMAL', 'HIGH']);
export const Status = z.enum(['DRAFT', 'RELEASED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED']);
export type Status = z.infer<typeof Status>;

const PlantCode = z.string().regex(/^[A-Z0-9]{4}$/, 'must be a four-character plant code');

/** Money is a decimal string with its currency, never a binary floating-point number. */
const Money = z.strictObject({
  amount: z.string().regex(/^\d{1,10}\.\d{2}$/, 'must be a decimal string such as "1250.00"'),
  currency: z.string().regex(/^[A-Z]{3}$/, 'must be an ISO 4217 code such as "INR"'),
});

/** The fields a client controls: the body of POST and PUT, and the result of a PATCH. */
export const WorkOrderInput = z.strictObject({
  plant: PlantCode,
  equipmentId: z.string().regex(/^[A-Z0-9-]{3,40}$/, 'must be an equipment number'),
  title: z.string().trim().min(1).max(120),
  priority: Priority.default('NORMAL'),
  dueDate: z.iso.date(),
  estimatedCost: Money.optional(),
});
export type WorkOrderInput = z.infer<typeof WorkOrderInput>;

export const IdParams = z.object({ id: z.uuid() });

export const ListQuery = z.strictObject({
  plant: PlantCode.optional(),
  status: Status.optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  cursor: z.string().max(200).optional(),
});

export const TransitionRequest = z.strictObject({ to: Status });

export const BacklogReportRequest =
  z.strictObject({ plant: PlantCode, dueBefore: z.iso.date() });
```

A valid `POST` gets 201 Created, with the new work order's URL in `Location` and its version in an `ETag`, which the later sections put to work. The first lines set two shell variables that the other transcripts use:

```text
$ API=http://localhost:3000/api/v1
$ curl -si -X POST $API/work-orders \
    -H 'Content-Type: application/json' \
    -d '{"plant": "NGP1", "equipmentId": "PUMP-104", "title": "Replace the mechanical seal",
         "priority": "HIGH", "dueDate": "2026-12-24",
         "estimatedCost": {"amount": "18500.00", "currency": "INR"}}'
HTTP/1.1 201 Created
X-Request-Id: 9a1414fe-5ef3-49e2-a834-84dcc688fef9
Vary: Origin
Location: /api/v1/work-orders/eb66c623-572f-4a2a-a167-ce017dee0541
ETag: "v1-f1"
Content-Type: application/json; charset=utf-8
Content-Length: 314

{
  "id": "eb66c623-572f-4a2a-a167-ce017dee0541",
  "plant": "NGP1",
  "equipmentId": "PUMP-104",
  "title": "Replace the mechanical seal",
  "priority": "HIGH",
  "dueDate": "2026-12-24",
  "estimatedCost": {
    "amount": "18500.00",
    "currency": "INR"
  },
  "status": "DRAFT",
  "createdAt": "2026-12-19T04:00:00.000Z",
  "updatedAt": "2026-12-19T04:00:00.000Z"
}

$ URL=http://localhost:3000/api/v1/work-orders/eb66c623-572f-4a2a-a167-ce017dee0541
```

The same conventions apply to every field in every resource. Agree on them once, write them down, and check them in code review:

| Concern | Convention in this API | Why |
|---|---|---|
| Field names | `camelCase`, the same in requests, responses and error pointers | JavaScript clients use the names directly; one spelling everywhere |
| IDs | UUIDs as strings | Opaque to clients; safe to create on the client (see `PUT` below) |
| Dates | RFC 3339 full dates: `"2026-12-24"` | A due date is a calendar day at the plant, not an instant |
| Timestamps | RFC 3339 in UTC with `Z`: `"2026-12-19T04:00:00.000Z"` | Unambiguous; clients convert to the plant's time zone for display |
| Money | `{"amount": "18500.00", "currency": "INR"}` | Binary floating point cannot represent most decimal fractions exactly |
| Fixed sets of values | Upper-case strings: `"IN_PROGRESS"` | Readable in logs; numeric codes need a lookup |
| Optional fields | Absent when unknown, never `""` | `""` and "unknown" mean different things |
| Units | In the name when not obvious: `durationMinutes` | `duration: 90` is a bug waiting for a reader |

> **Common mistake:** sending money as a JSON number. JavaScript reads every JSON number as a 64-bit binary floating-point value, so `0.1 + 0.2` gives `0.30000000000000004`, and sums of many amounts drift by paise. The service checks the shape, and a client that sends `"amount": 18500` gets a precise error pointing at `#/estimatedCost/amount`. When the server adds amounts, as the backlog report does later, it adds them as integers of the smallest unit.

## Errors clients can act on — 🔴 P1

Chapter 16 introduced **Problem Details** (RFC 9457): every error is an `application/problem+json` body with `type`, `title`, `status`, `detail` and `instance`, plus any extension members the API defines. This chapter's handler keeps that design and tightens three things that matter once many clients depend on the format:

1. **`type` is the identifier clients branch on.** RFC 9457 says consumers must use `type` as the primary identifier for the problem type. It is a URI such as `https://errors.example.com/precondition-failed`, ideally pointing to a page that explains the problem and what to do. `type` must never change for an existing problem.
2. **`title` is fixed for each type; `detail` describes this occurrence.** The RFC says `title` should not change from occurrence to occurrence, except for localisation. "Work order 3f0b… does not exist" is therefore a `detail`; the `title` is "The resource does not exist". The RFC also says clients should not parse `detail`. Chapter 16's handler put occurrence-specific text in `title`, which is a common slip.
3. **Field errors say where the problem is, in the client's terms.** Chapter 19 found that ASP.NET Core reports C# property names (`Quantity`), while the JSON said `quantity`. Here every field error carries a JSON Pointer (RFC 6901) into the request body, in the URI-fragment form that RFC 9457's own example uses: `"#/estimatedCost/amount"`. Errors in query or path parameters name the parameter instead. A client can map a pointer to the form field that shows it, without guessing.

When `type` is `about:blank`, used for plain HTTP errors such as malformed JSON, RFC 9457 says the `title` should be the standard status phrase ("Bad Request"). The handler takes it from Node's `STATUS_CODES`:

```ts
// src/problem.ts: errors as RFC 9457 problem details. Chapter 16's handler with three changes:
// `title` is fixed for each problem type, `detail` describes this occurrence, and each field
// error says where it is: a JSON Pointer into the body, or the name of a parameter.
import { STATUS_CODES } from 'node:http';
import type { ErrorRequestHandler, RequestHandler, Response } from 'express';
import type { ZodError, ZodType, output } from 'zod';

export const PROBLEM_BASE = 'https://errors.example.com/';

/** An error the client can act on. `code` becomes the problem type that clients branch on. */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly extra: Record<string, unknown>;
  /** `title` must be the same for every occurrence of `code`; put specifics in `detail`. */
  constructor(status: number, code: string, title: string,
              extra: Record<string, unknown> = {}) {
    super(title);
    this.status = status;
    this.code = code;
    this.extra = extra;
  }
}

export const notFound = (detail: string) =>
  new ApiError(404, 'not-found', 'The resource does not exist', { detail });

/** JSON Pointer (RFC 6901) to a member of the body, as a fragment: "#/estimatedCost/amount". */
function pointer(path: readonly PropertyKey[]): string {
  const escape = (p: PropertyKey) => String(p).replaceAll('~', '~0').replaceAll('/', '~1');
  return ['#', ...path.map(escape)].join('/');
}

type Where = 'body' | 'query' | 'path';

function fieldErrors(err: ZodError, where: Where) {
  const locate = (path: readonly PropertyKey[]) =>
    where === 'body' ? { pointer: pointer(path) } : { parameter: String(path[0] ?? '') };
  return err.issues.flatMap((issue) =>
    issue.code === 'unrecognized_keys'
      ? issue.keys.map((key) => ({ ...locate([...issue.path, key]),
                                   detail: 'is not a field that clients can set' }))
      : [{ ...locate(issue.path), detail: issue.message }]);
}

/** Parses one part of the request, or throws a 400 that lists every problem found. */
export function validate<S extends ZodType>(schema: S, value: unknown,
                                             where: Where): output<S> {
  const result = schema.safeParse(value);
  if (result.success) return result.data;
  throw new ApiError(400, 'validation', 'The request is not valid',
    { errors: fieldErrors(result.error, where) });
}

/** Refuses a body of another media type (415). A request with no body goes on to validation. */
export function bodyType(type: string): RequestHandler {
  return (req, res, next) => {
    if (req.is(type) !== false) return next();
    if (req.method === 'PATCH') res.set('Accept-Patch', type);     // RFC 5789, section 2.2
    next(new ApiError(415, 'unsupported-media-type', 'The body has an unsupported media type',
      { detail: `Send the body as ${type}` }));
  };
}

export function sendProblem(res: Response, status: number, body: Record<string, unknown>) {
  const { type, title, detail, instance, ...extensions } = body;      // the usual order
  res.status(status).type('application/problem+json').json(
    { type, title, status, detail, instance, ...extensions, requestId: res.locals.requestId });
}

function isClientHttpError(e: unknown): e is { status: number; message: string } {
  // errors from express.json(): malformed JSON (400), body too large (413)
  return typeof e === 'object' && e !== null && 'status' in e && typeof e.status === 'number'
    && e.status < 500 && 'expose' in e && e.expose === true;
}

export const notFoundRoute: RequestHandler = (req, _res, next) =>
  next(notFound(`There is no ${req.method} ${req.path} in this API`));

export const problemDetails: ErrorRequestHandler = (err, req, res, next) => {
  if (res.headersSent) return next(err);
  const instance = req.originalUrl;
  if (err instanceof ApiError) {
    sendProblem(res, err.status,
      { type: PROBLEM_BASE + err.code, title: err.message, instance, ...err.extra });
  } else if (isClientHttpError(err)) {
    sendProblem(res, err.status,                  // about:blank: the title is the status phrase
      { type: 'about:blank', title: STATUS_CODES[err.status], detail: err.message, instance });
  } else {
    console.error(err);                           // details go to the log, not to the client
    sendProblem(res, 500, { type: 'about:blank', title: STATUS_CODES[500], instance });
  }
};
```

A request with three mistakes gets all three back, so the user fixes everything in one round:

```text
$ curl -si -X POST $API/work-orders \
    -H 'Content-Type: application/json' \
    -d '{"plant": "ngp1", "equipmentId": "PUMP-104", "title": "Replace the mechanical seal",
         "dueDate": "2026-12-24", "estimatedCost": {"amount": 18500, "currency": "INR"},
         "colour": "red"}'
HTTP/1.1 400 Bad Request
X-Request-Id: 70d2779b-807b-4b71-bc58-e527cca0ac79
Vary: Origin
Content-Type: application/problem+json; charset=utf-8
Content-Length: 426

{
  "type": "https://errors.example.com/validation",
  "title": "The request is not valid",
  "status": 400,
  "instance": "/api/v1/work-orders",
  "errors": [
    {
      "pointer": "#/plant",
      "detail": "must be a four-character plant code"
    },
    {
      "pointer": "#/estimatedCost/amount",
      "detail": "Invalid input: expected string, received number"
    },
    {
      "pointer": "#/colour",
      "detail": "is not a field that clients can set"
    }
  ],
  "requestId": "70d2779b-807b-4b71-bc58-e527cca0ac79"
}
```

The `requestId` extension appears in every problem. A user who reports "the save failed" can quote it, and support staff find the request in the logs; the debugging section returns to it. Write it down in the API contract so that clients know it exists: RFC 9457 says clients must ignore extensions they do not recognise, so adding one never breaks a client.

> **Production failure:** a mobile app showed "Please reload" whenever an error's `title` contained the word "changed". A developer reworded a `title` for clarity, and from the next release the app silently lost users' edits instead of asking them to reload. **Fix:** branch on `type` and `status`; show `detail` to people, but never parse it; treat `title` as text for humans.

### Choosing status codes

The first half listed the common status codes. In a business API, choose by asking what the client can do next. Here are this service's choices:

| Situation | Status | `type` | What the client does |
|---|---|---|---|
| Invalid fields or parameters | 400 | `validation` | Show each error next to its field |
| Malformed JSON | 400 | `about:blank` | Fix the client: it is a bug |
| No or invalid credentials | 401 | (from the authentication layer) | Sign in again |
| Valid user, but not for this plant | 403 | `plant-not-permitted` | Explain; do not retry |
| Unknown ID, or a work order of a plant the caller may not see | 404 | `not-found` | Show "not found" |
| Status change the workflow forbids | 409 | `invalid-transition` | Show the allowed transitions (`allowed`) |
| Change to a completed or cancelled order | 409 | `work-order-closed` | Reload; the order is closed |
| URL retired after its sunset date | 410 | `endpoint-retired` | Use the successor URL |
| The work order changed since the client read it | 412 | `precondition-failed` | Reload, reapply, retry |
| Body too large | 413 | `about:blank` | Send less |
| Body in an unsupported format | 415 | `unsupported-media-type` | Fix the client: it is a bug |
| Change without `If-Match` | 428 | `precondition-required` | Read first, then send `If-Match` |
| Too many requests | 429 | (from the rate limiter) | Wait for `Retry-After` |
| Unexpected failure | 500 | `about:blank` | Retry later if the request was safe to repeat; report the `requestId` |

**400 or 422 for validation?** RFC 9110 defines 422 Unprocessable Content for a request that is syntactically correct but semantically wrong, and RFC 9457's own validation example uses 422. Spring Boot and ASP.NET Core answer validation failures with 400 by default (Chapters 18 and 19), and so does this service. Both are defensible. What matters is that one API never mixes them, and that the choice is in the contract.

**404 or 403 for someone else's data?** A planner at PUN1 who asks for a work order of NGP1 gets exactly the 404 that an unknown ID gets. Answering 403 would confirm that the ID exists. For a request that names something the caller already knows, such as creating a work order at a plant, refusing openly with 403 is fine. The security section shows the test.

**409 or 412?** RFC 5789 draws the line for a conflicting change: when the client sent a precondition such as `If-Match` and it failed, 412 Precondition Failed "is most helpful"; without a precondition, 409 Conflict. Chapter 16's endpoint compared a version number in the body and answered 409. This service moves the version into HTTP headers and answers 412. 409 remains the answer for conflicts with the resource's *state*, such as completing a draft.

## Lists that page correctly — 🔴 P1

The first half compared offset and cursor pagination, and Chapter 21 wrote the keyset query in SQL and showed with a test that `OFFSET` repeats a row when one arrives between pages. Turning a keyset query into an API adds four decisions:

1. **A total order.** The list is sorted by due date, then by ID. The ID breaks ties, so work orders due on the same day always come back in the same order, and a cursor can name an exact position. If the cursor held only a due date, the next page's `due_date > $1` would skip the other work orders due that day.
2. **An opaque cursor, tied to its query.** The cursor holds the last row's sort key and a short fingerprint of the filters. A client that sends a cursor with different filters would silently skip or repeat rows, so the service refuses it with 400 and asks for the first page again. Clients treat the cursor as opaque text, which leaves its format to the server.
3. **One extra row instead of a count.** The service asks the store for `limit + 1` rows; if the extra row exists, there is a next page. A `COUNT(*)` over a large filtered table can cost more than the page itself, and it is out of date by the time the user scrolls. Offer "Load more" instead of "page 3 of 57".
4. **A capped page size.** `limit` defaults to 20 and may not exceed 100, so no client fetches the whole table in one request.

The response carries the cursor in the body, for clients that build URLs themselves, and the complete next URL in a `Link` header with `rel="next"` (RFC 8288), for clients that just follow links:

```text
$ curl -si "$API/work-orders?plant=NGP1&limit=2"
HTTP/1.1 200 OK
X-Request-Id: 4ec8d1b9-0746-4d42-b7d5-da74ea7f4b12
Vary: Origin
Link: </api/v1/work-orders?plant=NGP1&limit=2&cursor=eyJrIjpbIjIwMjYtMTItMjgiLCJkNWQ1YjFjOC0wZT
    k0LTRlMjMtYTBkYi03YmMwNTZlMDY0OTciXSwiZiI6IlB5QmtEbzFDIn0>; rel="next"
Cache-Control: private, no-cache
Content-Type: application/json; charset=utf-8
Content-Length: 690

{
  "items": [
    {
      "id": "eb66c623-572f-4a2a-a167-ce017dee0541",
      "plant": "NGP1",
      "equipmentId": "PUMP-104",
      "title": "Replace the mechanical seal",
      "priority": "NORMAL",
      "dueDate": "2026-12-24",
      "status": "DRAFT",
      "createdAt": "2026-12-19T04:00:00.000Z",
      "updatedAt": "2026-12-19T04:00:01.000Z"
    },
    {
      "id": "d5d5b1c8-0e94-4e23-a0db-7bc056e06497",
      "plant": "NGP1",
      "equipmentId": "FAN-310",
      "title": "Check the drive",
      "priority": "HIGH",
      "dueDate": "2026-12-28",
      "estimatedCost": {
        "amount": "12000.00",
        "currency": "INR"
      },
      "status": "DRAFT",
      "createdAt": "2026-12-19T04:00:03.000Z",
      "updatedAt": "2026-12-19T04:00:03.000Z"
    }
  ],
  "nextCursor": "eyJrIjpbIjIwMjYtMTItMjgiLCJkNWQ1YjFjOC0wZTk0LTRlMjMtYTBkYi03YmMwNTZlMDY0OTciXS
    wiZiI6IlB5QmtEbzFDIn0"
}
```

Decoded, this cursor is `{"k":["2026-12-28","d5d5b1c8-…"],"f":"PyBkDo1C"}`: the last row's due date and ID, and the fingerprint of the filter `plant=NGP1`. The route and the cursor code:

```ts
// src/workOrders.ts (excerpt)
router.get('/', (req, res) => {
  const q = validate(ListQuery, req.query, 'query');
  if (q.plant !== undefined) requirePlant(res, q.plant);
  const filter = { plant: q.plant, status: q.status };
  const after = q.cursor === undefined ? undefined : decodeCursor(q.cursor, filter);
  const plants = q.plant === undefined ? callerOf(res).plants : [q.plant];
  const rows = deps.store.page({ plants, status: q.status }, after, q.limit + 1);
  const items = rows.slice(0, q.limit);               // one extra row says whether more exist
  const last = items.at(-1);
  const nextCursor = rows.length > q.limit && last ? encodeCursor(last, filter) : null;
  if (nextCursor !== null) {
    const next = new URLSearchParams();
    if (q.plant !== undefined) next.set('plant', q.plant);
    if (q.status !== undefined) next.set('status', q.status);
    next.set('limit', String(q.limit));
    next.set('cursor', nextCursor);
    res.set('Link', `<${BASE}?${next}>; rel="next"`);
  }
  res.set('Cache-Control', 'private, no-cache')
    .json({ items: items.map(toJson), nextCursor });
});
```

```ts
// src/cursor.ts: an opaque cursor that records where a page ended, and for which query
import { createHash } from 'node:crypto';
import { ApiError } from './problem.ts';
import type { Key } from './store.ts';

type Filter = Record<string, string | undefined>;

/** A short fingerprint of the filter: the same query always gives the same text. */
const fingerprint = (f: Filter) => createHash('sha256')
  .update(JSON.stringify(Object.entries(f).filter(([, v]) => v !== undefined).sort()))
  .digest('base64url').slice(0, 8);

export function encodeCursor(key: Key, filter: Filter): string {
  const body = JSON.stringify({ k: [key.dueDate, key.id], f: fingerprint(filter) });
  return Buffer.from(body).toString('base64url');
}

function isCursor(v: unknown): v is { k: [string, string]; f: string } {
  if (typeof v !== 'object' || v === null || !('k' in v) || !('f' in v)) return false;
  const { k, f } = v;
  return Array.isArray(k) && k.length === 2 && typeof k[0] === 'string'
    && typeof k[1] === 'string' && typeof f === 'string';
}

/** A cursor is accepted only with the query that produced it. */
export function decodeCursor(raw: string, filter: Filter): Key {
  let value: unknown;
  try {
    value = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8'));
  } catch {
    value = undefined;
  }
  if (isCursor(value) && value.f === fingerprint(filter)) {
    return { dueDate: value.k[0], id: value.k[1] };
  }
  throw new ApiError(400, 'invalid-cursor', 'The cursor is not valid for this query',
    { detail: 'Request the first page again, with the same filters as before' });
}
```

Lists need authorization as much as single reads do. A planner who names a plant they may not use gets 403, because they named it. A planner who names no plant gets only the work orders of their own plants, never all of them.

> **Trade-off:** a keyset list cannot jump to page 40. For work-order screens that is rarely a loss, because users filter and search instead of paging deep. Where page numbers are a real requirement, such as a short list that changes slowly, offset pagination with a capped page number is fine.

## Concurrency and idempotency over HTTP — 🔴 P1

Two planners open the same work order. Planner A lowers its priority; a minute later Planner B, still looking at the old copy, corrects the title and saves. Without protection, B's save writes back A's old priority as well, and A's change is lost without anyone noticing. Chapter 24 solved this in the database with a version column and `UPDATE … WHERE version = ?`. Over HTTP, the version travels in standard headers:

```mermaid
sequenceDiagram
    participant A as Planner A
    participant API as Work-order API
    participant B as Planner B
    A->>API: GET the work order
    API-->>A: 200 with ETag v1-f1
    B->>API: GET the work order
    API-->>B: 200 with ETag v1-f1
    A->>API: PATCH priority, If-Match v1-f1
    API-->>A: 200 with ETag v2-f1
    B->>API: PATCH title, If-Match v1-f1
    API-->>B: 412 Precondition Failed
    B->>API: GET again, reapply the title, PATCH with If-Match v2-f1
```

The server sends an **entity tag** in the `ETag` header of every response that carries the work order. The client sends it back in `If-Match` when it changes the work order. If the work order has changed in between, the tags differ and the server refuses with **412 Precondition Failed** instead of overwriting. A client that sends no `If-Match` at all gets **428 Precondition Required** (RFC 6585). That status code exists so that a server can insist on conditional requests, and RFC 6585 says its response should explain how to resubmit successfully.

Here is the whole exchange against the service. The first `PATCH` forgets `If-Match`; the second sends the tag from the `POST` response shown earlier:

```text
$ curl -si -X PATCH $URL \
    -H 'Content-Type: application/merge-patch+json' \
    -d '{"priority": "NORMAL"}'
HTTP/1.1 428 Precondition Required
X-Request-Id: d2485403-d182-45b5-bd21-bb94c2dc4686
Vary: Origin
Content-Type: application/problem+json; charset=utf-8
Content-Length: 312

{
  "type": "https://errors.example.com/precondition-required",
  "title": "The request must be conditional",
  "status": 428,
  "detail": "Send If-Match with the ETag from your last GET of this work order",
  "instance": "/api/v1/work-orders/eb66c623-572f-4a2a-a167-ce017dee0541",
  "requestId": "d2485403-d182-45b5-bd21-bb94c2dc4686"
}

$ curl -si -X PATCH $URL \
    -H 'Content-Type: application/merge-patch+json' -H 'If-Match: "v1-f1"' \
    -d '{"priority": "NORMAL", "estimatedCost": null}'
HTTP/1.1 200 OK
X-Request-Id: 11ccad4e-2bfa-4e6d-99ad-ee29210619b4
Vary: Origin
ETag: "v2-f1"
Content-Location: /api/v1/work-orders/eb66c623-572f-4a2a-a167-ce017dee0541
Content-Type: application/json; charset=utf-8
Content-Length: 261

{
  "id": "eb66c623-572f-4a2a-a167-ce017dee0541",
  "plant": "NGP1",
  "equipmentId": "PUMP-104",
  "title": "Replace the mechanical seal",
  "priority": "NORMAL",
  "dueDate": "2026-12-24",
  "status": "DRAFT",
  "createdAt": "2026-12-19T04:00:00.000Z",
  "updatedAt": "2026-12-19T04:00:01.000Z"
}
```

Planner B's save, still carrying the first tag, is refused:

```text
$ curl -si -X PATCH $URL \
    -H 'Content-Type: application/merge-patch+json' -H 'If-Match: "v1-f1"' \
    -d '{"title": "Replace the seal and both bearings"}'
HTTP/1.1 412 Precondition Failed
X-Request-Id: 4d3a4ef8-d614-4a6d-9c67-5366d214f279
Vary: Origin
Content-Type: application/problem+json; charset=utf-8
Content-Length: 328

{
  "type": "https://errors.example.com/precondition-failed",
  "title": "A precondition of the request failed",
  "status": 412,
  "detail": "The work order has changed since you read it. Fetch it and reapply your change",
  "instance": "/api/v1/work-orders/eb66c623-572f-4a2a-a167-ce017dee0541",
  "requestId": "4d3a4ef8-d614-4a6d-9c67-5366d214f279"
}
```

Entity tags are opaque to clients: a client stores the value and sends it back, and never builds or parses one. This service derives its tags from the row version, plus a format number whose purpose the caching section explains:

```ts
// src/etag.ts: entity tags and conditional request headers (RFC 9110, sections 8.8.3 and 13.1)

/** Raise it when a release changes a work order's JSON, so that cached copies stop matching. */
const FORMAT = 1;

/** A strong entity tag from the row version: "v3-f1" is version 3 in format 1. */
export const etagOf = (version: number) => `"v${version}-f${FORMAT}"`;

/** The entity tags in an If-Match or If-None-Match value, or '*' for "any representation". */
function parse(header: string): '*' | string[] {
  if (header.trim() === '*') return '*';
  return header.match(/(?:W\/)?"[^"]*"/g) ?? [];     // a tag may contain a comma: no split()
}

const opaque = (tag: string) => tag.replace(/^W\//, '');

/**
 * If-Match passes when the current tag is listed, compared strongly: a weak tag never matches.
 * A missing header passes; with no current representation, the header fails, even '*'.
 */
export function ifMatchPasses(header: string | undefined, current: string | undefined) {
  if (header === undefined) return true;
  if (current === undefined) return false;
  const tags = parse(header);
  return tags === '*' || tags.some((t) => !t.startsWith('W/') && t === current);
}

/**
 * If-None-Match passes when the current tag is NOT listed, compared weakly: W/"x" matches "x".
 * '*' fails whenever a representation exists: a client's way to say "create, never replace".
 */
export function ifNoneMatchPasses(header: string | undefined, current: string | undefined) {
  if (header === undefined || current === undefined) return true;
  const tags = parse(header);
  return tags !== '*' && !tags.some((t) => opaque(t) === opaque(current));
}
```

Two comparison functions exist (RFC 9110, section 8.8.3.2). A **weak** tag (`W/"…"`) promises only that two representations are equivalent for the purpose at hand; a **strong** tag promises that they are identical byte for byte. `If-Match` protects writes, so RFC 9110 requires the strong comparison: a weak tag never matches. `If-None-Match` serves caching, where equivalence is enough, so it uses the weak comparison. The unit tests check both functions against the RFC's own table:

| Tag 1 | Tag 2 | Strong comparison | Weak comparison |
|---|---|---|---|
| `W/"1"` | `W/"1"` | no match | match |
| `W/"1"` | `W/"2"` | no match | no match |
| `W/"1"` | `"1"` | no match | match |
| `"1"` | `"1"` | match | match |

RFC 9110, section 13.2.2, fixes the order in which a server evaluates the preconditions: first `If-Match`, then `If-None-Match`, and only then the method itself. The service's version of that order:

```ts
// src/workOrders.ts (excerpt)
/** The preconditions of a write, in the order of RFC 9110, section 13.2.2. `same` says that
 *  the stored fields already equal the requested ones. A stale If-Match is then no error: the
 *  change was made already, usually by this client's attempt whose response was lost (13.1.1).
 */
function checkPreconditions(req: Request, current: WorkOrder | undefined, same: boolean,
                            required = true) {
  const tag = current && etagOf(current.version);
  const ifMatch = req.get('If-Match');
  if (!ifMatchPasses(ifMatch, tag) && !same) {
    throw new ApiError(412, 'precondition-failed', 'A precondition of the request failed', {
      detail: current === undefined ? 'The work order does not exist'
        : 'The work order has changed since you read it. Fetch it and reapply your change' });
  }
  if (!ifNoneMatchPasses(req.get('If-None-Match'), tag)) {
    throw new ApiError(412, 'precondition-failed', 'A precondition of the request failed',
      { detail: 'The work order already exists' });
  }
  if (required && ifMatch === undefined && current !== undefined && !same) {
    throw new ApiError(428, 'precondition-required', 'The request must be conditional',
      { detail: 'Send If-Match with the ETag from your last GET of this work order' });
  }
}
```

The `same` argument handles a case that every client meets eventually. A client sends a `PATCH` with `If-Match: "v1-f1"`; the server applies it, but the response is lost on the plant's Wi-Fi. The client retries with the same tag, which is now stale. A strict server answers 412, and the client wrongly concludes that someone else changed the work order. RFC 9110, section 13.1.1, allows a better answer: when a state-changing request appears to have been applied already, the server may respond with a 2xx instead. The service compares the requested fields with the stored ones, and a test proves that the retry gets 200 and changes nothing twice.

### Creating with an ID the client chooses

Chapters 20 and 21 promised a second way to make creation safe to retry: the client generates the UUID and sends `PUT /work-orders/{id}`. `PUT` is idempotent by definition (RFC 9110), so a client that is unsure whether its request arrived simply sends it again. An offline-capable app can also create work orders without a connection and send them later, because it does not need the server to hand out IDs. RFC 9110 requires 201 Created when a `PUT` creates the resource, and 200 or 204 when it replaces an existing one:

```text
$ curl -si -X PUT $API/work-orders/3f0b9a52-6c1e-4d7a-9b8e-2a5c4e1d7f60 \
    -H 'Content-Type: application/json' \
    -d '{"plant": "NGP1", "equipmentId": "VALVE-221", "title": "Repack the gland",
         "dueDate": "2027-01-08"}'
HTTP/1.1 201 Created
X-Request-Id: 9ea88789-ed91-47c5-9551-f50649ed8d3c
Vary: Origin
Content-Type: application/json; charset=utf-8
Content-Length: 251

{
  "id": "3f0b9a52-6c1e-4d7a-9b8e-2a5c4e1d7f60",
  "plant": "NGP1",
  "equipmentId": "VALVE-221",
  "title": "Repack the gland",
  "priority": "NORMAL",
  "dueDate": "2027-01-08",
  "status": "DRAFT",
  "createdAt": "2026-12-19T04:00:02.000Z",
  "updatedAt": "2026-12-19T04:00:02.000Z"
}

$ curl -si -X PUT $API/work-orders/3f0b9a52-6c1e-4d7a-9b8e-2a5c4e1d7f60 \
    -H 'Content-Type: application/json' \
    -d '{"plant": "NGP1", "equipmentId": "VALVE-221", "title": "Repack the gland",
         "dueDate": "2027-01-08"}'
HTTP/1.1 200 OK
X-Request-Id: 8954e5f8-640d-4522-9768-4a511335b2eb
Vary: Origin
Content-Type: application/json; charset=utf-8
Content-Length: 251

{
  "id": "3f0b9a52-6c1e-4d7a-9b8e-2a5c4e1d7f60",
  "plant": "NGP1",
  "equipmentId": "VALVE-221",
  "title": "Repack the gland",
  "priority": "NORMAL",
  "dueDate": "2027-01-08",
  "status": "DRAFT",
  "createdAt": "2026-12-19T04:00:02.000Z",
  "updatedAt": "2026-12-19T04:00:02.000Z"
}
```

The second response is identical to the first, including `updatedAt`: an identical repeat changes nothing. The service's full rules for `PUT`, each proved by a test:

| Request | Work order exists? | Answer |
|---|---|---|
| No conditional headers | No | 201 Created |
| No conditional headers, same fields as stored | Yes | 200, nothing changes |
| No conditional headers, different fields | Yes | 428: send `If-Match` |
| `If-Match` with the current tag | Yes | 200, replaced |
| `If-Match` with an old tag, different fields | Yes | 412 |
| `If-Match` with any tag | No | 412: there is nothing to match |
| `If-None-Match: *` | Yes | 412: "create, never replace" |

`If-None-Match: *` is how a client says "create this only if nothing exists at this URL" (RFC 9110, section 13.1.2). Notice a consequence. If the response to such a request is lost, the retry gets 412, because the work order now exists. The client must then `GET` it and compare. With random UUIDs, collisions with other clients are practically impossible, so this service's own client simply omits the header and relies on the identical-repeat rule.

**Why does the `PUT` response carry no `ETag`?** RFC 9110, section 9.3.4, says a server must not send a validator in a successful response to `PUT` unless it stored the request's content without any transformation. This server adds the ID, the status and the timestamps, and fills in the default priority. A tag on the response would tell the client that the representation *it sent* is current, which is false. The client gets a tag from its next `GET`. The `201` to `POST` and the `200` to `PATCH` do carry tags: for those methods the RFC says a validator describes the new representation that the request produced. This rule is widely ignored, so a client should not count on a tag in a `PUT` response from any API.

> **Pitfall:** Express adds a weak `ETag`, a hash of the body, to every response that has one, whatever the method or status. In a small experiment, a `201` to a `PUT` and even a `412` error got tags:

```text
PUT   -> 201 Created             ETag: W/"10-ju0Vq2LhzqCpUdFfQvRH05Q289s"
PATCH -> 412 Precondition Failed ETag: W/"41-ZiCnQkKjdIWmv6df4Xa0IngLJn8"
```

A client that reads `ETag` from that 412 and retries with it will be refused again, because the tag describes the error body, not the work order. This service turns the feature off with `app.set('etag', false)` and sets every tag itself, only where it is true.

### Partial changes with JSON Merge Patch

`PATCH` applies a *patch document*, and the patch document's media type defines what it means (RFC 5789). A plain `application/json` body has no defined patch semantics, so this service accepts **JSON Merge Patch** (RFC 7396), with `Content-Type: application/merge-patch+json`. Its rules fit on one line: the patch looks like the resource, a member set to `null` is removed, an object is merged recursively, and anything else, including an array, replaces the old value. The implementation is the RFC's algorithm, line for line, and the unit tests run all 15 example cases from the RFC's Appendix A:

```ts
// src/mergePatch.ts: JSON Merge Patch, RFC 7396, section 2, line for line

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * A member set to null is removed; an object is merged recursively; anything else,
 * including an array, replaces the target's value whole.
 */
export function mergePatch(target: unknown, patch: unknown): unknown {
  if (!isObject(patch)) return patch;
  const result: Record<string, unknown> = isObject(target) ? { ...target } : {};
  for (const [name, value] of Object.entries(patch)) {
    if (value === null) delete result[name];
    else result[name] = mergePatch(result[name], value);
  }
  return result;
}
```

The `PATCH` handler merges the stored client fields with the patch and validates the result with the same schema as `POST` and `PUT`, so a patch can never produce a work order that a full write would refuse:

```ts
// src/workOrders.ts (excerpt)
router.patch('/:id', bodyType('application/merge-patch+json'), (req, res) => {
  const { id } = validate(IdParams, req.params, 'path');
  const current = visible(deps, res, id);
  const input = validate(WorkOrderInput, mergePatch(clientFields(current), req.body), 'body');
  requirePlant(res, input.plant);
  const same = isDeepStrictEqual(clientFields(current), input);
  checkPreconditions(req, current, same);
  if (!same) assertOpen(current);
  const wo = same ? current : save(current, input);
  res.set({ ETag: etagOf(wo.version), 'Content-Location': `${BASE}/${id}` }).json(toJson(wo));
});
```

A client that sends `application/json` gets 415 and an `Accept-Patch` header that names the format the server takes, as RFC 5789 recommends:

```text
$ curl -si -X PATCH $URL \
    -H 'Content-Type: application/json' -H 'If-Match: "v2-f1"' \
    -d '{"priority": "LOW"}'
HTTP/1.1 415 Unsupported Media Type
X-Request-Id: 5981abb9-2f65-4d71-bcf0-643fe2fd63fb
Vary: Origin
Accept-Patch: application/merge-patch+json
Content-Type: application/problem+json; charset=utf-8
Content-Length: 300

{
  "type": "https://errors.example.com/unsupported-media-type",
  "title": "The body has an unsupported media type",
  "status": 415,
  "detail": "Send the body as application/merge-patch+json",
  "instance": "/api/v1/work-orders/eb66c623-572f-4a2a-a167-ce017dee0541",
  "requestId": "5981abb9-2f65-4d71-bcf0-643fe2fd63fb"
}
```

Merge Patch cannot express everything. It cannot set a member to `null` (null means "remove"), and it cannot change one element of an array. **JSON Patch** (RFC 6902, `application/json-patch+json`) is a list of operations instead:

| | JSON Merge Patch (RFC 7396) | JSON Patch (RFC 6902) |
|---|---|---|
| Looks like | The resource itself: `{"priority": "LOW"}` | Operations: `[{"op": "replace", "path": "/priority", "value": "LOW"}]` |
| Remove a field | `{"estimatedCost": null}` | `{"op": "remove", "path": "/estimatedCost"}` |
| Change one array element | No: send the whole array | Yes: `"path": "/tasks/2/done"` |
| Conditional steps | No | `test` operations: the patch fails unless a value matches |
| Easy to write by hand and in forms | Yes | Less so |
| Typical use | Most business APIs | Long arrays, precise edits, collaborative editing |

### Which requests may a client retry?

Timeouts are ambiguous: the request may or may not have been processed. Clients need a rule, and the API decides what that rule can be:

| Request | Safe to retry after a timeout? | Why |
|---|---|---|
| `GET`, `HEAD` | Yes | Safe methods change nothing |
| `PUT` with a client-chosen ID | Yes | Idempotent; an identical repeat answers 200 |
| `PATCH` with `If-Match` | Yes | A repeat gets 2xx if it was applied, 412 if someone else changed the order |
| `POST /transitions` | Yes, in this API | A transition to the status the order already has succeeds and changes nothing |
| `POST` that creates, with an `Idempotency-Key` | Yes | The server returns the stored result of the first attempt (Chapter 20) |
| `POST` that creates, without a key | **No** | A repeat creates a duplicate |
| `DELETE` | Yes | Idempotent, though a repeat may answer 404 |

The transitions endpoint shows a design habit worth copying: make actions idempotent by defining them as "reach this state", not "do this step". "Move to RELEASED" can be repeated safely; "advance to the next status" cannot.

For `POST` requests that create something, Chapter 20 built the **`Idempotency-Key`** header in full. The client generates one key for each business operation, sends it with every attempt, and the server stores the key together with the result, in the same transaction as the work. A repeat gets the stored result; the same key with a different body gets 422; a repeat that arrives while the first attempt is still running gets 409. Chapter 20 also covers the IETF draft that standardises the header, and expiry. Chapter 13 explained where an Angular client must create the key so that every retry reuses it; the same holds for React and for server-side clients. Create it once for each user action, not once for each attempt.

## HTTP caching for API responses — 🟡 P2

Chapter 14 covered the browser's side of HTTP caching: the `Cache-Control` directives, revalidation with `ETag` and `If-None-Match`, and a strategy for a single-page application. This section covers the server's side: how to answer a revalidation cheaply and correctly.

A work order is user-specific, frequently changing data, so the service marks it `Cache-Control: private, no-cache`. The browser may store it, only in its private cache, and must revalidate before every use. Revalidation is cheap when the server decides "not modified" from the version alone, before it builds the body:

```ts
// src/workOrders.ts (excerpt)
router.get('/:id', (req, res) => {
  const { id } = validate(IdParams, req.params, 'path');
  const wo = visible(deps, res, id);
  const etag = etagOf(wo.version);
  res.set({ ETag: etag, 'Cache-Control': 'private, no-cache' });
  if (!ifNoneMatchPasses(req.get('If-None-Match'), etag)) {
    res.status(304).end();                          // decided from the version: no body built
    return;
  }
  res.json(toJson(wo));
});
```

```text
$ curl -si $URL -H 'If-None-Match: "v1-f1"'
HTTP/1.1 304 Not Modified
X-Request-Id: b8c2cf2e-a7ce-4156-8ead-6339edd85c80
Vary: Origin
ETag: "v1-f1"
Cache-Control: private, no-cache
```

The 304 carries the `ETag` and `Cache-Control` headers that a 200 would have carried, as RFC 9110 requires, and no body. With a database, the check still needs the version, but that is one indexed lookup. The server skips the joins, the serialisation and most of the bytes.

Express's built-in `ETag` works differently. It hashes the body *after* the handler has built it, so a 304 saves bandwidth but no work. It also answers 200 whenever the request carries `Cache-Control: no-cache`. Node's `fetch`, following the Fetch standard, adds exactly that header, and `Pragma: no-cache`, when you set `If-None-Match` yourself. This experiment compares the two approaches, with curl and with `fetch`:

```text
Express default        ETag W/"30-ONgY1AlEo/2+/prZz05gx8Sh3kA" curl 304  fetch 200  handler
    ran 3 times
Version-based (ours)   ETag "v1-f1"                            curl 304  fetch 304
```

The Express handler ran three times: once for the first request and once for each revalidation. The version-based check answered 304 to both clients. RFC 9110, section 13.1.2, requires an origin server to answer 304 to a `GET` whose `If-None-Match` matches.

Choose the directives per kind of data:

| Data | `Cache-Control` | Notes |
|---|---|---|
| A user's or plant's business records | `private, no-cache` with an `ETag` | Always current; revalidation is cheap |
| Long-running operations being polled | `no-store` | Must never be answered from a cache |
| Reference data: units, plants, failure codes | `public, max-age=300, stale-while-revalidate=60` | Fewer requests; a briefly stale list is acceptable |
| The same, if an outage of the API should not stop the screens | add `stale-if-error=86400` | A cache may serve a stale copy when the server fails (RFC 5861) |
| Anything with secrets or personal data | `no-store` | Not even the browser may keep it |

Three rules keep shared caches, such as a CDN or a reverse proxy, from serving the wrong thing:

1. **Every input that changes the response must be in the URL or in `Vary`.** This service's responses depend on the `Origin` header through CORS, so every response carries `Vary: Origin`. A localised API needs `Vary: Accept-Language`.
2. **Authenticated responses are not shared by default.** RFC 9111 forbids a shared cache to store a response to a request with an `Authorization` header unless the response explicitly allows it, for example with `public` or `s-maxage`. Add those only to data that is the same for every user.
3. **A validator must change whenever the body would change.** That includes changes made by a deployment, not only by data.

> **Production failure:** a release added `assignedTo` to the work-order JSON. For days, the new screen showed "unassigned" for most orders. The browser held each work order with `ETag: "v7"` and revalidated before every use. The server compared its row version, saw `"v7"` again, and answered 304, so the browser kept serving the JSON from before the release. **Fix:** make the tag cover the representation's format as well as the data. This service's tags contain a format number (`"v7-f1"`) that is raised whenever a release changes the JSON. Hashing the body would also work, but costs the work that the version check saves.

## Long-running work: 202 Accepted and operation resources — 🟡 P2

Some requests take longer than any client, proxy or user wants to wait: a backlog report across a year of work orders, an import of 20,000 maintenance plans, a recalculation of spare-part reorder levels. Holding the HTTP request open fails in several ways. A load balancer or gateway closes it after its own timeout (60 seconds by default on an AWS Application Load Balancer). The user's laptop goes to sleep. A deployment restarts the instance halfway through. And the client cannot tell whether the work happened.

The standard answer is to accept the request, return at once, and let the client poll an **operation resource**:

```mermaid
sequenceDiagram
    participant C as Client
    participant API as API
    participant Q as Job runner
    C->>API: POST /reports/backlog
    API->>Q: enqueue the job
    API-->>C: 202 Accepted, Location /operations/8a0f..., Retry-After 2
    C->>API: GET /operations/8a0f... after 2 s
    API-->>C: 200, status running, Retry-After 2
    Q->>API: job finished, result stored
    C->>API: GET /operations/8a0f... after 2 s
    API-->>C: 200, status succeeded, with the result
```

The real exchange:

```text
$ curl -si -X POST $API/reports/backlog \
    -H 'Content-Type: application/json' \
    -d '{"plant": "NGP1", "dueBefore": "2027-01-01"}'
HTTP/1.1 202 Accepted
X-Request-Id: bb9496e1-0735-4d96-a30d-565f78dcb4a5
Vary: Origin
Location: /api/v1/operations/8a0f517a-08ae-4251-a503-aa6b02c4c78a
Retry-After: 2
Content-Type: application/json; charset=utf-8
Content-Length: 127

{
  "id": "8a0f517a-08ae-4251-a503-aa6b02c4c78a",
  "kind": "backlog-report",
  "status": "running",
  "createdAt": "2026-12-19T04:00:05.000Z"
}

$ curl -si $API/operations/8a0f517a-08ae-4251-a503-aa6b02c4c78a
HTTP/1.1 200 OK
X-Request-Id: 3c337cea-e8ab-4312-b4f0-4eb04a8fa556
Vary: Origin
Retry-After: 2
Cache-Control: no-store
Content-Type: application/json; charset=utf-8
Content-Length: 127

{
  "id": "8a0f517a-08ae-4251-a503-aa6b02c4c78a",
  "kind": "backlog-report",
  "status": "running",
  "createdAt": "2026-12-19T04:00:05.000Z"
}

$ curl -si $API/operations/8a0f517a-08ae-4251-a503-aa6b02c4c78a
HTTP/1.1 200 OK
X-Request-Id: 989543f9-3b14-4fd5-a38f-4335819a6e5d
Vary: Origin
Cache-Control: no-store
Content-Type: application/json; charset=utf-8
Content-Length: 329

{
  "id": "8a0f517a-08ae-4251-a503-aa6b02c4c78a",
  "kind": "backlog-report",
  "status": "succeeded",
  "createdAt": "2026-12-19T04:00:05.000Z",
  "result": {
    "plant": "NGP1",
    "dueBefore": "2027-01-01",
    "open": 3,
    "byPriority": {
      "HIGH": 1,
      "NORMAL": 1,
      "LOW": 1
    },
    "estimatedCost": [
      {
        "amount": "13250.50",
        "currency": "INR"
      }
    ]
  },
  "finishedAt": "2026-12-19T04:00:06.000Z"
}
```

The operation is a resource with its own URL, so every client polls it the same way: the React screen, a script or another service. `Retry-After` tells the client how long to wait, and `Cache-Control: no-store` stops any cache from answering the poll. The report adds money as integers of the smallest unit, paise, with `BigInt`, and turns the sum back into a decimal string, so that ₹12,000.00 + ₹1,250.50 is exactly ₹13,250.50. The code:

```ts
// src/operations.ts: long-running work as an operation resource (202 Accepted, then polling)
import { Router } from 'express';
import { callerOf, requirePlant } from './caller.ts';
import { bodyType, notFound, validate } from './problem.ts';
import { BacklogReportRequest, IdParams } from './schemas.ts';
import type { WorkOrderStore } from './store.ts';

export interface Operation {
  id: string;
  kind: string;
  status: 'running' | 'succeeded' | 'failed';
  createdAt: string;
  finishedAt?: string;
  result?: unknown;
  error?: Record<string, unknown>;
}

export interface OperationDeps {
  newId: () => string;
  now: () => Date;
  /** Runs a job later. A real service uses a durable queue (Chapter 41); tests call it. */
  schedule: (job: () => Promise<void>) => void;
}

export class Operations {
  readonly #ops = new Map<string, { owner: string; op: Operation }>();
  readonly #deps: OperationDeps;
  constructor(deps: OperationDeps) { this.#deps = deps; }

  start(kind: string, owner: string, work: () => Promise<unknown>): Operation {
    const op: Operation =
      { id: this.#deps.newId(), kind, status: 'running',
        createdAt: this.#deps.now().toISOString() };
    this.#ops.set(op.id, { owner, op });
    this.#deps.schedule(async () => {
      try {
        op.result = await work();
        op.status = 'succeeded';
      } catch (err) {
        console.error(err);                       // details to the log, a summary to the client
        op.status = 'failed';
        op.error = { type: 'about:blank', title: 'Internal Server Error', status: 500 };
      }
      op.finishedAt = this.#deps.now().toISOString();
    });
    return op;
  }

  /** An operation is visible only to the caller who started it. */
  get(id: string, owner: string): Operation | undefined {
    const entry = this.#ops.get(id);
    return entry?.owner === owner ? entry.op : undefined;
  }
}

const OPEN = new Set(['DRAFT', 'RELEASED', 'IN_PROGRESS']);

/** Open work orders at a plant due before a date: counts by priority and the estimated cost. */
export function backlogReport(store: WorkOrderStore, plant: string, dueBefore: string) {
  const rows = store.all()
    .filter((w) => w.plant === plant && OPEN.has(w.status) && w.dueDate < dueBefore);
  const byPriority = { HIGH: 0, NORMAL: 0, LOW: 0 };
  const minor = new Map<string, bigint>();            // paise, as integers: no rounding errors
  for (const w of rows) {
    byPriority[w.priority] += 1;
    if (w.estimatedCost !== undefined) {
      const { amount, currency } = w.estimatedCost;
      minor.set(currency, (minor.get(currency) ?? 0n) + BigInt(amount.replace('.', '')));
    }
  }
  const decimal = (n: bigint) => {
    const s = n.toString().padStart(3, '0');
    return `${s.slice(0, -2)}.${s.slice(-2)}`;
  };
  return { plant, dueBefore, open: rows.length, byPriority,
    estimatedCost: [...minor].map(([currency, n]) => ({ amount: decimal(n), currency })) };
}

export function operationRoutes(ops: Operations, store: WorkOrderStore): Router {
  const router = Router();

  router.post('/reports/backlog', bodyType('application/json'), (req, res) => {
    const { plant, dueBefore } = validate(BacklogReportRequest, req.body, 'body');
    requirePlant(res, plant);
    const op = ops.start('backlog-report', callerOf(res).id,
      async () => backlogReport(store, plant, dueBefore));
    res.status(202).location(`/api/v1/operations/${op.id}`).set('Retry-After', '2').json(op);
  });

  router.get('/operations/:id', (req, res) => {
    const { id } = validate(IdParams, req.params, 'path');
    const op = ops.get(id, callerOf(res).id);
    if (op === undefined) throw notFound(`Operation ${id} does not exist`);
    if (op.status === 'running') res.set('Retry-After', '2');
    res.set('Cache-Control', 'no-store').json(op);
  });

  return router;
}
```

Decisions to make for every operation resource:

- **Who may see it.** Here only the caller who started it; a request from anyone else gets 404. Results often contain data that the starter was allowed to see and others are not.
- **How long it is kept.** Results need an expiry, and the API documentation states it. A client that comes back a week later gets 404.
- **What a failure looks like.** A failed operation carries an `error` member in Problem Details form, without internal details. The stack trace goes to the log.
- **Where the result lives.** Small results can be embedded, as here. A large result, such as a 30 MB export, gets its own URL, and the operation links to it. Some APIs answer a finished poll with `303 See Other` and a `Location` pointing to the result.

> **Caution:** this service keeps operations in memory and runs jobs with `setTimeout`, which is enough to show the HTTP contract. In production, a restart would lose every running job, and with three instances a poll may reach an instance that never heard of the operation. Store operations in the database, and run jobs from a durable queue (Chapter 41), so that any instance can answer a poll and a crashed job can be retried.

Polling is simple and works through every proxy and firewall, which is why it is the default. When a user is waiting on a screen, the server can push progress instead over Server-Sent Events or WebSockets, which the first half compared. When another *system* is waiting, webhooks reverse the direction.

## Webhooks: telling other systems that something happened — 🟡 P2

A webhook is an HTTP request that your service sends to a URL that another system registered, when an event happens: "work order 3f0b… completed". The other system no longer has to poll. Typical uses are telling an ERP that a work order's costs are final, or telling a vendor's portal that a repair was completed.

Receiving webhooks safely needs three things. The receiver must know that the request came from the sender and was not changed: a **signature**. It must reject an old request that someone recorded and replays: a **timestamp** with a tolerance. And it must not process the same event twice, because the sender retries until it sees a 2xx: an **event ID** to deduplicate on. Every provider used to invent its own headers for these. **Standard Webhooks** (specification 1.0.0) is a common format, with open-source libraries in many languages:

| Item | Standard Webhooks 1.0.0 |
|---|---|
| Headers | `webhook-id`, `webhook-timestamp` (Unix seconds), `webhook-signature` |
| Signed content | `webhook-id` + `.` + `webhook-timestamp` + `.` + the body, byte for byte |
| Symmetric signature | `v1,` followed by the base64 HMAC-SHA256 of the signed content |
| Secret | `whsec_` followed by base64 of a random key of 24 to 64 bytes |
| Several signatures | Separated by spaces, so that a secret can be rotated without downtime |
| Retries | `webhook-id` stays the same on every retry; the timestamp is that of the attempt |
| Success | Any 2xx; anything else is a failure, and `410 Gone` tells the sender to disable the endpoint |
| Retry schedule | Exponential backoff with jitter over several days; the specification's example schedule reaches about 75 hours |

Both sides fit in one module. The sender signs and classifies the response; the receiver verifies the raw body before parsing it, rejects old timestamps, and skips events it has already processed:

```ts
// src/webhooks.ts: signed webhooks, sent and received (Standard Webhooks 1.0.0, symmetric "v1")
import { createHmac, timingSafeEqual } from 'node:crypto';
import express, { Router } from 'express';
import { ApiError } from './problem.ts';

const keyOf = (secret: string) => Buffer.from(secret.replace(/^whsec_/, ''), 'base64');

/** One signature: "v1," + base64 HMAC-SHA256 of "id.timestamp.payload", over exact bytes. */
export function sign(secret: string, id: string, timestamp: number, payload: string | Buffer) {
  const mac = createHmac('sha256', keyOf(secret))
    .update(`${id}.${timestamp}.`).update(payload).digest('base64');
  return `v1,${mac}`;
}

/** The headers of one attempt. While a secret is being rotated, sign with both: old and new. */
export function signedHeaders(secrets: readonly string[], id: string, timestamp: number,
                              payload: string) {
  return {
    'webhook-id': id,                                 // the same on every retry of this event
    'webhook-timestamp': String(timestamp),           // new on every attempt
    'webhook-signature': secrets.map((s) => sign(s, id, timestamp, payload)).join(' '),
  };
}

export class InvalidWebhook extends Error {}

/** Checks a received webhook; `payload` must be the raw body exactly as it arrived. */
export function verify(secrets: readonly string[], header: (name: string) => string | undefined,
                       payload: Buffer, nowSeconds: number, toleranceSeconds = 300) {
  const id = header('webhook-id');
  const ts = header('webhook-timestamp');
  const signatures = header('webhook-signature');
  if (!id || !ts || !signatures) throw new InvalidWebhook('A webhook header is missing');
  const timestamp = Number(ts);
  if (!/^\d+$/.test(ts) || Math.abs(nowSeconds - timestamp) > toleranceSeconds) {
    throw new InvalidWebhook('The timestamp is outside the tolerance');   // stops replays
  }
  const expected = secrets.map((s) => Buffer.from(sign(s, id, timestamp, payload)));
  const valid = signatures.split(' ').some((candidate) => {
    const got = Buffer.from(candidate);
    return expected.some((e) => e.length === got.length && timingSafeEqual(e, got));
  });
  if (!valid) throw new InvalidWebhook('No signature matches');
  return { id, timestamp };
}

export interface ProcessedEvents {
  has(id: string): Promise<boolean>;
  add(id: string): Promise<void>;
}

/**
 * A receiving endpoint. It verifies before parsing, and skips an event it has already handled,
 * because the sender retries until it sees a 2xx and may deliver the same event twice.
 */
export function webhookReceiver(opts: { secrets: readonly string[]; processed: ProcessedEvents;
  handle: (event: unknown) => Promise<void>; nowSeconds: () => number }): Router {
  const router = Router();
  const raw = express.raw({ type: 'application/json', limit: '1mb' });   // bytes, not JSON
  router.post('/', raw, async (req, res) => {
    const payload: Buffer = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    let id: string;
    try {
      ({ id } = verify(opts.secrets, (name) => req.get(name), payload, opts.nowSeconds()));
    } catch (err) {
      if (!(err instanceof InvalidWebhook)) throw err;
      throw new ApiError(400, 'invalid-webhook', 'The webhook could not be verified',
        { detail: err.message });
    }
    if (!(await opts.processed.has(id))) {
      await opts.handle(JSON.parse(payload.toString('utf8')));
      await opts.processed.add(id);
    }
    res.status(204).end();
  });
  return router;
}

export type Outcome =
  | { result: 'delivered' }
  | { result: 'retry'; afterSeconds?: number }
  | { result: 'disable' };

/** One delivery attempt. The caller retries with backoff and jitter over days (Chapter 43). */
export async function deliverOnce(url: string, secrets: readonly string[],
  event: { id: string; type: string; data: unknown }, now: Date): Promise<Outcome> {
  const payload = JSON.stringify({ type: event.type, timestamp: now.toISOString(),
    data: event.data });
  const headers = signedHeaders(secrets, event.id, Math.floor(now.getTime() / 1000), payload);
  try {
    const res = await fetch(url, { method: 'POST', body: payload, redirect: 'manual',
      headers: { 'content-type': 'application/json', ...headers },
      signal: AbortSignal.timeout(15_000) });
    if (res.ok) return { result: 'delivered' };                   // any 2xx
    if (res.status === 410) return { result: 'disable' };         // the receiver wants no more
    const retryAfter = Number(res.headers.get('retry-after'));
    return { result: 'retry', ...(retryAfter > 0 && { afterSeconds: retryAfter }) };
  } catch {
    return { result: 'retry' };                                   // timeout, refused, reset
  }
}
```

The tests check interoperability with the `standardwebhooks` library (version 1.4.2) in both directions, so another team using that library, or its counterpart in another language, can verify this service's webhooks:

```ts
// test/webhooks.test.ts (excerpt)
it('interoperate with the standardwebhooks library in both directions', () => {
  const payload = '{"type":"work_order.completed","data":{"id":"wo-1"}}';
  const ts = nowSeconds();
  const ours = signedHeaders([newSecret], 'msg_1', ts, payload);
  expect(new Webhook(newSecret).verify(payload, ours)).toEqual(JSON.parse(payload));

  const theirs = new Webhook(newSecret).sign('msg_1', new Date(ts * 1000), payload);
  expect(theirs).toBe(sign(newSecret, 'msg_1', ts, payload));
});
```

Delivery tests run a real receiver on a local port. They prove four things: a repeated delivery is handled once; a sender that signs with both the old and the new secret gets through during a rotation; a wrong signature gets 400, so the sender retries and eventually gives up; and 410 and 503 with `Retry-After` are classified correctly.

> **Pitfall:** verifying a re-serialised body. Express's `express.json()` parses the body, and `JSON.stringify(req.body)` does not reproduce the original bytes: spacing, key order and number formats can all differ, and the specification warns that even a stray space breaks the signature. The receiver therefore mounts `express.raw()` on its route and verifies the bytes as they arrived.

> **Pitfall:** deduplicating for too short a time. The specification's own example suggests keeping the IDs in Redis for five minutes, which stops replays within the timestamp tolerance. But a retry carries the same `webhook-id` with a fresh timestamp, and retries continue for days. If your first attempt processed the event but answered too slowly, the sender retries. A retry after the five minutes have passed is processed a second time. Keep processed IDs for longer than the sender's retry schedule, or better, record the ID in the same transaction as the event's effect, as the inbox of Chapter 20 does.

> **Security:** the *sender* makes requests to URLs that customers or other teams typed in. That is server-side request forgery waiting to happen (OWASP API7). An attacker registers `http://169.254.169.254/…` or an internal admin URL, and your server fetches it from inside the network. Validate the destination when it is registered and again when sending: allow HTTPS only, resolve the name, and refuse private and link-local addresses. `deliverOnce` also sets `redirect: 'manual'`, so a harmless URL cannot redirect the request inward. Chapter 38 covers SSRF in depth.

## Evolving an API without breaking clients — 🔴 P1

Once an API has clients, every change must be checked against the question "does any existing client break?". The answer depends on what clients do with the data, so the safe rules assume careful clients and the dangerous cases assume careless ones:

| Change | Breaks existing clients? | Notes |
|---|---|---|
| Add an optional field to a response | No, for tolerant readers | A client that rejects unknown fields breaks |
| Add an optional field to a request | No | A client that never sends it gets the default |
| Add a required field to a request | **Yes** | Every old client is now invalid |
| Rename or remove a response field | **Yes** | Deprecate first; remove after the sunset |
| Change a field's type (`"18500.00"` to `18500`) | **Yes** | Add a new field instead |
| Add a value to an enum in a response | Often | A client with an exhaustive `switch` breaks on `ON_HOLD` |
| Tighten validation (title limited to 80 characters) | **Yes** | Stored data may already violate it |
| Loosen validation | No | |
| Change a default (priority `NORMAL` to `LOW`) | **Yes**, silently | Old clients relying on the default get different data |
| Change a status code or a problem `type` | **Yes** | Clients branch on them |
| Change the meaning of a field, keeping its name | **Yes**, silently | The worst kind: nothing fails, the data is wrong |
| Add an endpoint | No | |

Two habits make most changes safe:

1. **Clients are tolerant readers.** They take the fields they need and ignore the rest, and they treat unknown enum values as "other" instead of crashing. In TypeScript, a zod schema for a *response* should use the default `z.object`, which strips unknown keys, not `z.strictObject`.
2. **Servers are strict about input.** This service rejects unknown fields (`colour`), which catches typos at once. The price is that a new client sending a new field to an old server gets a 400. Deploy servers before the clients that use their new fields, as you must anyway.

The first half covered versioning, with `/api/v1/` in the path. A new major version is expensive for everyone, so use it only when a breaking change cannot be avoided, and retire old versions and endpoints deliberately. Two standard headers announce a retirement in every response, where client developers and their monitoring can see it:

- **`Deprecation`** (RFC 9745, March 2025): the endpoint is deprecated from this moment. The value is a Structured Fields date, a `@` followed by Unix seconds, such as `@1790812800`. A date in the past means "deprecated already".
- **`Sunset`** (RFC 8594): the endpoint may stop answering after this time, written as an HTTP date. RFC 9745 says the sunset must not be earlier than the deprecation.
- **`Link`**: a `rel="deprecation"` link to a page that explains the migration (defined by RFC 9745), and, in this service, a `rel="successor-version"` link to the replacement URL.

This service once used `/api/v1/workorders`, without a hyphen, and now serves the old path with the announcements, until the sunset date:

```ts
// src/deprecation.ts: announcing that an endpoint will go away (RFC 9745 and RFC 8594)
import type { RequestHandler } from 'express';
import { ApiError } from './problem.ts';

export interface Retirement {
  deprecatedAt: Date;                          // from when clients should stop using it
  sunsetAt: Date;                              // when it stops answering
  successor: (url: string) => string;          // the replacement for a request URL
  policy: string;                              // a page that explains the migration
  now: () => Date;
}

export function deprecated(r: Retirement): RequestHandler {
  if (r.sunsetAt < r.deprecatedAt) throw new Error('Sunset must not precede Deprecation');
  return (req, res, next) => {
    const successor = r.successor(req.originalUrl);
    if (r.now() >= r.sunsetAt) {
      res.set('Link', `<${successor}>; rel="successor-version"`);
      next(new ApiError(410, 'endpoint-retired', 'This endpoint has been retired',
        { detail: `Use ${successor}` }));
      return;
    }
    res.set('Deprecation', `@${Math.floor(r.deprecatedAt.getTime() / 1000)}`);  // a Date field
    res.set('Sunset', r.sunsetAt.toUTCString());                                // an HTTP-date
    res.append('Link', `<${successor}>; rel="successor-version"`);
    res.append('Link', `<${r.policy}>; rel="deprecation"; type="text/html"`);
    next();
  };
}
```

```text
$ curl -sI $API/workorders/eb66c623-572f-4a2a-a167-ce017dee0541
HTTP/1.1 200 OK
X-Request-Id: 0ee22944-9e12-4628-b99c-2423d7fdecf6
Vary: Origin
Deprecation: @1790812800
Sunset: Wed, 31 Mar 2027 00:00:00 GMT
Link: </api/v1/work-orders/eb66c623-572f-4a2a-a167-ce017dee0541>; rel="successor-version"
Link: <https://developer.example.com/deprecations/workorders>; rel="deprecation";
    type="text/html"
ETag: "v2-f1"
Cache-Control: private, no-cache
Content-Type: application/json; charset=utf-8
Content-Length: 261
```

After the sunset, the old path answers `410 Gone` with a Problem Details body that names the successor, which a test checks with an injected clock. Headers alone are not a migration plan. Announce the retirement in release notes and wherever the API's consumers meet. Log every call to the deprecated path with the client's identity, chase the remaining callers, and retire the path only when the log is quiet or the sunset has passed.

## OpenAPI: the contract in a file — 🔴 P1

An **OpenAPI** description is a machine-readable contract. It lists every path, parameter, request and response body, header and security scheme. From it you get interactive documentation, generated client types, mock servers, linting and contract tests. The current version is **OpenAPI 3.2.0** (September 2025), with 3.1.2 as a maintenance release of the previous line. Since 3.1, its schemas are JSON Schema 2020-12, so the same schema can validate data in tests.

There are two ways to keep the description and the code in step:

| | Design-first | Code-first |
|---|---|---|
| Source of truth | A hand-written `openapi.yaml` | Annotations or schemas in the code (NestJS decorators, springdoc, ASP.NET Core's OpenAPI support, zod-to-openapi) |
| Strength | Clients and server agree on the contract before anyone builds; reviewable as a document | Cannot drift from the code that serves it |
| Weakness | Can drift from the code unless tests check it | The contract changes whenever someone changes the code, sometimes by accident |
| Guard rail | Contract tests against the running service | Review the generated description in every pull request; diff it in CI |

The first half preferred generating the description from the zod schemas. This half shows design-first, because it makes the contract visible. Either works only if a test fails when code and contract disagree.

The service's description, `openapi.yaml`, declares the contract for every endpoint of this chapter. Two excerpts: the `PATCH` operation, with its conditional header, its media type and every error it can return:

```yaml
# openapi.yaml (excerpt)
patch:
  tags: [Work orders]
  operationId: patchWorkOrder
  summary: Change some fields (JSON Merge Patch)
  description: A member set to null is removed. Arrays are replaced whole.
  parameters:
    - $ref: '#/components/parameters/IfMatch'
  requestBody:
    required: true
    content:
      application/merge-patch+json:
        schema: { $ref: '#/components/schemas/WorkOrderPatch' }
  responses:
    '200':
      description: Changed.
      headers:
        ETag: { $ref: '#/components/headers/ETag' }
      content:
        application/json:
          schema: { $ref: '#/components/schemas/WorkOrder' }
    '400': { $ref: '#/components/responses/BadRequest' }
    '404': { $ref: '#/components/responses/NotFound' }
    '409': { $ref: '#/components/responses/Conflict' }
    '412': { $ref: '#/components/responses/PreconditionFailed' }
    '415': { $ref: '#/components/responses/UnsupportedMediaType' }
    '428': { $ref: '#/components/responses/PreconditionRequired' }
```

and the shared Problem Details schema:

```yaml
# openapi.yaml (excerpt)
Problem:
  type: object
  description: RFC 9457 problem details. Branch on `type`; never parse `detail`.
  required: [type, title, status]
  additionalProperties: true
  properties:
    type: { type: string, format: uri-reference }
    title: { type: string }
    status: { type: integer, minimum: 400, maximum: 599 }
    detail: { type: string }
    instance: { type: string, format: uri-reference }
    requestId: { type: string }
    errors:
      type: array
      items: { $ref: '#/components/schemas/FieldError' }
FieldError:
  type: object
  required: [detail]
  properties:
    pointer:
      type: string
      description: 'A JSON Pointer into the body, such as "#/dueDate".'
    parameter: { type: string, description: The name of a query or path parameter. }
    detail: { type: string }
```

### Linting the contract

A linter checks the description against rules, both the specification's and your team's. Redocly CLI's `recommended` ruleset checks, among other things, that every path parameter is declared and that every security requirement names a defined scheme (errors), and that every operation has an `operationId` (a warning); a quick experiment with a broken copy triggered all three. The service adds one rule and switches one off:

```yaml
# redocly.yaml
extends:
  - recommended
rules:
  operation-4xx-problem-details-rfc7807: error   # every 4xx is application/problem+json
  no-server-example.com: off                     # this book uses example.com on purpose
```

```text
$ npx redocly lint openapi.yaml
validating openapi.yaml...
openapi.yaml: validated in 19ms
Woohoo! Your API description is valid. 🎉
```

To see the added rule work, one 4xx response in a copy of the file was described as plain JSON with an ad hoc `message` field, the way many APIs do it:

```text
$ npx redocly lint openapi.yaml
validating openapi.yaml...
[1] openapi.yaml:295:5 at #/components/responses/Forbidden
Response `4xx` must have content-type `application/problem+json`.
293 |     application/problem+json:
294 |       schema: { $ref: '#/components/schemas/Problem' }
295 | Forbidden:
    | ^^^^^^^^^
296 |   description: Your account may not use this plant.
297 |   content:
Error was generated by the operation-4xx-problem-details-rfc7807 rule.
Reference: https://redocly.com/docs/cli/rules/oas/operation-4xx-problem-details-rfc7807
openapi.yaml: validated in 23ms
❌ Validation failed with 1 error.
```

Run the linter in CI on every pull request, next to the unit tests.

### Contract tests: does the running service keep the promise?

A linted description can still be wrong about the service. The contract test sends real requests through the app and validates each response body against the schema in `openapi.yaml` with Ajv, a JSON Schema validator. One extra trick makes it much stronger. Inside the test, every object schema is *closed* (`additionalProperties: false`), so a field the contract does not mention fails the test. Leaking an internal column such as `version`, or an entity's password hash, is then caught before release. The description itself stays open, as tolerant readers need:

```ts
// test/contract.test.ts: the running API keeps the promises written in openapi.yaml
import { readFileSync } from 'node:fs';
import { Ajv2020 } from 'ajv/dist/2020.js';
import ajvFormats from 'ajv-formats';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { order, testApp } from './support.ts';

const spec = parse(readFileSync(new URL('../openapi.yaml', import.meta.url), 'utf8'));

/** For the tests only, every object is closed: a field the contract does not name fails. */
function closed(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(closed);
  if (typeof node !== 'object' || node === null) return node;
  const copy: Record<string, unknown> =
    Object.fromEntries(Object.entries(node).map(([k, v]) => [k, closed(v)]));
  if (copy.type === 'object' && 'properties' in copy && !('additionalProperties' in copy)) {
    copy.additionalProperties = false;
  }
  return copy;
}

const ajv = new Ajv2020({ allErrors: true, allowUnionTypes: true });
ajvFormats.default(ajv);                     // a CommonJS package, imported from an ES module
const defs = JSON.parse(JSON.stringify(closed(spec.components.schemas))
  .replaceAll('#/components/schemas/', '#/$defs/'));
ajv.addSchema({ $id: 'https://api.example.com/schemas', $defs: defs });

function conforms(schemaName: string, body: unknown) {
  const validate = ajv.getSchema(`https://api.example.com/schemas#/$defs/${schemaName}`);
  if (validate === undefined) throw new Error(`No schema ${schemaName}`);
  return validate(body) ? [] : validate.errors?.map((e) => `${e.instancePath} ${e.message}`);
}

describe('responses match openapi.yaml', () => {
  it('for work orders and pages of them', async () => {
    const { app } = testApp();
    const created = await request(app).post('/api/v1/work-orders').send(order).expect(201);
    expect(conforms('WorkOrder', created.body)).toEqual([]);
    const page = await request(app).get('/api/v1/work-orders?limit=1').expect(200);
    expect(conforms('WorkOrderPage', page.body)).toEqual([]);
  });

  it('for problems, including validation errors', async () => {
    const { app } = testApp();
    const bad = await request(app).post('/api/v1/work-orders').send({ plant: 'x' }).expect(400);
    expect(conforms('Problem', bad.body)).toEqual([]);
    const missing = await request(app)
      .get('/api/v1/operations/1b4e28ba-2fa1-41d2-883f-0016d3cca427').expect(404);
    expect(conforms('Problem', missing.body)).toEqual([]);
  });

  it('for operations, while running and when finished', async () => {
    const { app, runJobs } = testApp();
    const started = await request(app).post('/api/v1/reports/backlog')
      .send({ plant: 'NGP1', dueBefore: '2027-01-01' }).expect(202);
    expect(conforms('Operation', started.body)).toEqual([]);
    await runJobs();
    const done = await request(app).get(started.headers.location!).expect(200);
    expect(conforms('Operation', done.body)).toEqual([]);
  });

  it('and would catch a field that leaks out', () => {
    expect(conforms('WorkOrder', { ...order, id: '3f0b9a52-6c1e-4d7a-9b8e-2a5c4e1d7f60',
      status: 'DRAFT', createdAt: '2026-12-19T04:00:00Z', updatedAt: '2026-12-19T04:00:00Z',
      version: 3 })).toEqual([' must NOT have additional properties']);
  });
});
```

> **Professional note:** generated client types are the other half of contract-first development. `openapi-typescript` turns `openapi.yaml` into TypeScript types for the React client, and an incompatible change then shows up as a compile error. When this chapter's project was set up with TypeScript 7.1, `npm install openapi-typescript@7.13.0` failed with `ERESOLVE`: that release declares a peer dependency on TypeScript 5. Tooling often lags a major release of the compiler by weeks or months. Check peer dependencies before upgrading, and do not silence the error with `--force` in a team project. Keep the older compiler for generation, or wait for a release that supports the new one.

## Rate limits, quotas and gateways — 🟡 P2

Every API needs limits, for fairness and for survival. A script with a bug that creates work orders in a loop, a partner's integration that retries without backoff, or an attacker who tries passwords must not slow the API down for the plant. Chapter 23 built fixed-window, sliding-window and token-bucket limiters in Redis. This section is about the contract and about where limits belong.

A refused request gets **429 Too Many Requests**, with `Retry-After` saying how many seconds to wait. Well-behaved clients wait that long. Without the header they back off exponentially, with jitter. The IETF is standardising `RateLimit-Policy` and `RateLimit` headers that tell clients their quota *before* they hit it. In December 2026 they are still an Internet-Draft, whose twelfth revision dates from November 2026, and their syntax has changed between revisions. Chapter 16's middleware sends the draft-8 form. If clients start to rely on these headers, pin the library version and record in the contract which draft you follow.

Limits belong in two places:

| Where | What it limits well | Examples |
|---|---|---|
| API gateway or reverse proxy | Traffic by client, API key or IP address, before it costs the service anything | 100 requests per second per API key; 10 login attempts per minute per IP address; 1 MB per request body |
| The application | Rules that depend on the user, the data or the business operation | Three password-reset emails per account per hour; 50 work orders per planner per minute; one running backlog report per user |

An **API gateway**, such as Kong, Azure API Management, AWS API Gateway or Apigee, sits in front of many services and handles their common concerns. Know what yours does, so that the service neither repeats it nor relies on it for things it does not do:

| Usually in the gateway | Always in the service |
|---|---|
| TLS termination and certificates | Authorization of each object and action (the gateway cannot know that this planner may see NGP1 but not PUN1) |
| Checking that a token is valid | Validation of the request body against business rules |
| Coarse rate limits and quotas by client | Business limits, and idempotency |
| Request size limits, IP allow lists | Problem Details errors for the service's own failures |
| Routing, versioned paths, canary releases | The OpenAPI contract of the service |
| Request IDs and access logs | Structured application logs that carry the same request ID |

A **quota** is a limit over a long period, often tied to a contract: "a partner integration may create 10,000 work orders per day". Quotas usually live in the gateway's product plans, and exceeding one also gets 429, with a `Retry-After` that can be hours long.

## Choosing an integration style — 🟡 P2

REST with JSON is the default for most new business APIs, but enterprise systems speak many styles, and a full stack developer in manufacturing meets most of them:

| Style | Contract | Strengths | Weaknesses | Typical use |
|---|---|---|---|---|
| REST with JSON | OpenAPI | Universal; cacheable; easy to debug with curl | Many round trips for nested screens; the URL design is up to you | Most web and mobile backends; public and partner APIs |
| GraphQL | GraphQL schema | The client asks for exactly the fields it needs, in one request | HTTP caching is harder; authorization per field; query cost limits needed | Screens that combine data from many sources |
| gRPC | Protocol Buffers | Fast and compact; generated clients; streaming over HTTP/2 | Browsers need gRPC-Web or a proxy; binary payloads are harder to inspect | Calls between internal services |
| OData | Metadata document (CSDL) | Standard query options: `$filter`, `$select`, `$expand`, `$top`; generic tools | Verbose; clients can write expensive queries | Microsoft Dynamics 365, SAP S/4HANA and other ERP platforms |
| SOAP | WSDL | Strict contracts; WS-Security; long-established tooling | XML-heavy and verbose | Older ERP, banking and government integrations |
| Messages and events | AsyncAPI, schemas in a registry | Loose coupling; absorbs load peaks; many consumers | Eventual consistency; harder to trace (Chapter 41) | Plant events, notifications, data replication |
| File transfer | A file layout document | Simple, and works with systems that have no API | Batches cause delays; partial files and failed reruns need care | Bank statements, supplier price lists, nightly exports |

The choice is rarely yours alone. An ERP decides how you talk to it, and Chapter 46 covers integration with such systems, including SAP. For a new API between your own services, prefer REST with JSON unless you have a measured reason to choose something else, such as gRPC for high-volume internal calls.

> **Hypothesis:** which of these styles the company's systems use is not public. Expect a mix: plant systems that export files, an ERP with its own API style, and newer web applications with REST APIs. In your first weeks, draw the integration map of the systems your team touches, with each connection's style, owner and failure behaviour.

## Debugging HTTP in production — 🔴 P1

When a screen fails, look at the HTTP exchange before you look at the code. The browser's Network panel (Chapter 14) shows it for browser clients. For everything else, `curl -v` shows each step of a request:

```text
$ curl -v -s -o /dev/null $URL
* Host localhost:3000 was resolved.
* IPv6: ::1
* IPv4: 127.0.0.1
*   Trying [::1]:3000...
* Connected to localhost (::1) port 3000
> GET /api/v1/work-orders/eb66c623-572f-4a2a-a167-ce017dee0541 HTTP/1.1
> Host: localhost:3000
> User-Agent: curl/8.7.1
> Accept: */*
> 
* Request completely sent off
< HTTP/1.1 200 OK
< X-Request-Id: 763d9e1b-f947-448c-9347-d0b19ab2bbda
< Vary: Origin
< ETag: "v2-f1"
< Cache-Control: private, no-cache
< Content-Type: application/json; charset=utf-8
< Content-Length: 261
< Connection: keep-alive
< Keep-Alive: timeout=5
< 
{ [261 bytes data]
* Connection #0 to host localhost left intact
```

Read it from the top. curl resolved `localhost` to both IPv6 and IPv4 addresses and tried IPv6 first. Lines starting with `>` are what it sent, and lines starting with `<` are what came back. The response says `Keep-Alive: timeout=5`: the server announces that it will close an idle connection after about five seconds. The last line says that curl kept the connection open, ready for another request. (This transcript keeps the `Connection` and `Keep-Alive` headers that the others leave out.) Each line answers a question you will one day need to ask. Did name resolution pick the right address? Did the request carry the headers I think it did? Which server answered? Did a proxy add or strip something?

**Correlate with a request ID.** The service gives every request an ID and returns it in `X-Request-Id`, and every problem body repeats it as `requestId`. A gateway or a calling service can send its own ID, and the service keeps it if it looks safe to log, so that one ID follows the request through every log:

```ts
// src/app.ts (excerpt)
const SAFE_ID = /^[A-Za-z0-9._-]{1,64}$/;

/** Keeps the caller's X-Request-Id if it is safe to log, so one ID follows the request. */
const requestId: RequestHandler = (req, res, next) => {
  const incoming = req.get('X-Request-Id');
  const id = incoming !== undefined && SAFE_ID.test(incoming) ? incoming : randomUUID();
  res.locals.requestId = id;
  res.set('X-Request-Id', id);
  next();
};
```

Validating the incoming ID matters. A value with line breaks or control characters could forge entries in a plain-text log, and an unbounded one wastes log space. For requests that cross several services, the W3C Trace Context `traceparent` header does the same job with more structure, and OpenTelemetry propagates it automatically (Chapter 37).

### 502 and 504: which hop failed?

A request usually passes several hops, and each hop has its own timeouts:

```mermaid
flowchart LR
  B["Browser"] --> LB["Load balancer<br/>idle timeout 60 s<br/>(AWS ALB default)"]
  LB --> N["Node.js<br/>keepAliveTimeout 5 s<br/>requestTimeout 300 s"]
  N --> P["PostgreSQL<br/>statement_timeout"]
```

| The client sees | From | Usual causes |
|---|---|---|
| 502 Bad Gateway | The proxy or load balancer | The service crashed, refused the connection, or closed or reset a connection while the proxy was using it |
| 503 Service Unavailable | The proxy, or the service itself | No healthy instance; overload; maintenance |
| 504 Gateway Timeout | The proxy or load balancer | The service did not answer within the proxy's timeout: a slow query, a deadlock, a stuck call to another system |
| No status at all: a timeout or a reset | The client, or the network before the first proxy | The client's own timeout is shorter than the server's work; a firewall dropped an idle connection |

A 504 usually means slowness: find the slow hop in the traces. An *intermittent* 502 at low traffic, which nobody can reproduce, is often caused by keep-alive timeouts. To see the mechanism, two small experiments ran against a plain Node.js server on Node.js 24.12. The first measures how long the server keeps an idle connection:

```js
// explore/keepalive.mjs: how long does Node.js keep an idle keep-alive connection open?
import http from 'node:http';
import net from 'node:net';

async function idleCloseAfter(configure) {
  const server = http.createServer((req, res) => res.end('ok'));
  configure(server);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const ms = await new Promise((resolve) => {
    const socket = net.connect(server.address().port, '127.0.0.1');
    let answered;
    socket.on('data', () => { answered ??= performance.now(); });
    socket.on('close', () => resolve(Math.round(performance.now() - answered)));
    socket.write('GET / HTTP/1.1\r\nHost: plant\r\nConnection: keep-alive\r\n\r\n');
  });
  server.close();
  return ms;
}

console.log('defaults: closed', await idleCloseAfter(() => {}), 'ms after the response');
console.log('keepAliveTimeout 2000: closed',
  await idleCloseAfter((s) => { s.keepAliveTimeout = 2000; }), 'ms');
console.log('keepAliveTimeout 3000, headersTimeout 1000: closed',
  await idleCloseAfter((s) => { s.keepAliveTimeout = 3000; s.headersTimeout = 1000; }), 'ms');
```

```text
defaults: closed 6004 ms after the response
keepAliveTimeout 2000: closed 3000 ms
keepAliveTimeout 3000, headersTimeout 1000: closed 4002 ms
```

The default `keepAliveTimeout` is 5,000 ms, and since Node.js 24.6 and 22.19 the server waits an extra `keepAliveTimeoutBuffer` of 1,000 ms beyond it. A client that honours the announced five seconds therefore stops using the connection a second before the server closes it. Older articles also tell you to raise `headersTimeout` above `keepAliveTimeout`; on Node.js 24, as the third line shows, `headersTimeout` did not cut the idle wait short.

The second experiment opened a connection, sent a request, and sent a second request on the same connection after a chosen delay. A load balancer that pools connections can do exactly that: if its own idle timeout is longer than the server's, it reuses a connection that has been idle for six seconds. The results, for delays around the six-second mark:

```text
 4000 ms: second response received
 5998 ms: second response received
 5999 ms: second response received
 6000 ms: ECONNRESET after the second request was sent
 6001 ms: server had closed first
 7000 ms: server had closed first
```

Around the six-second mark, the request and the server's close cross on the wire. The server has already decided to close the connection; the request arrives, and the client gets a reset instead of a response. A load balancer that gets that reset answers its own client with 502:

```mermaid
sequenceDiagram
    participant LB as Load balancer
    participant N as Node.js
    LB->>N: request 1 on connection 7
    N-->>LB: 200, Keep-Alive timeout=5
    Note over LB,N: connection 7 idle for about 6 s
    N->>LB: closes connection 7
    LB->>N: request 2 on connection 7, at the same moment
    N-->>LB: connection reset
    Note over LB: answers its client 502 Bad Gateway
```

The fix is to make the *server* keep idle connections open longer than the load balancer does, so that the load balancer, not the server, always closes them. AWS's documentation for Application Load Balancers names this mismatch as a cause of 502 errors, and recommends a keep-alive timeout on the target that is longer than the load balancer's idle timeout:

```ts
// scripts/serve.ts: the API on port 3000, to try with curl. Usage: node scripts/serve.ts
import { createApp } from '../src/app.ts';

const app = createApp({
  authenticate: (_req, res, next) => {     // DEMO ONLY: everyone is a planner at both plants
    res.locals.caller = { id: 'planner-7', plants: ['NGP1', 'PUN1'] };
    next();
  },
  allowedOrigins: ['http://localhost:5173'],
});
const server = app.listen(Number(process.env.PORT ?? 3000));
// Behind a load balancer with a 60-second idle timeout, idle connections must outlive it
server.keepAliveTimeout = 65_000;
console.log('work-order API on http://localhost:3000/api/v1/work-orders');
```

With that setting, the server announces `Keep-Alive: timeout=65`. Check the timeout of every proxy in the chain, not only the outermost one: nginx, a Kubernetes ingress and a service mesh each keep their own connection pools.

> **Production failure:** after the platform team enabled on-the-fly compression in the reverse proxy, every save in the maintenance screen failed with 412. The API sent `ETag: "v7-f1"`, but the browser received `ETag: W/"v7-f1"`. nginx's changelog for version 1.7.3 records the behaviour: "weak entity tags are now preserved on response modifications, and strong ones are changed to weak". `If-Match` uses the strong comparison, so the weakened tag never matched. **Diagnosis:** compare the headers the service sends, with `curl -v` directly against an instance, with the headers the client receives through the proxy. **Fix:** exclude the API's paths from the proxy's compression. Work-order JSON is a few hundred bytes, so compressing it gains little. Where large API responses must be compressed, test conditional requests end to end, through every proxy, before the release.

## API security essentials — 🔴 P1

Chapter 26 builds authentication and authorization, and Chapter 38 covers application security in depth. The **OWASP API Security Top 10** (2023 edition) lists the risks that are specific to APIs. Here is where each one is handled, in this chapter's service or later in the book:

| Risk | What it means | Where it is handled |
|---|---|---|
| API1 Broken Object Level Authorization | A user reads or changes another user's object by changing an ID | Every lookup goes through `visible()`; another plant's work order is a 404, and a test proves it |
| API2 Broken Authentication | Weak or missing checks of who is calling | An authentication middleware in front of every `/api` route; Chapter 26 builds it |
| API3 Broken Object Property Level Authorization | Clients set fields they should not (mass assignment), or see fields they should not | Strict input schemas; the ID, status and timestamps belong to the server; the contract test fails on any undocumented response field |
| API4 Unrestricted Resource Consumption | Requests that cost too much: huge pages, bodies, reports | `limit` at most 100; a 100 kB body limit; slow work becomes an operation; rate limits (Chapter 16) |
| API5 Broken Function Level Authorization | A user calls an operation their role must not use | Chapter 26 adds roles: for example, only planners release work orders, and only technicians complete them |
| API6 Unrestricted Access to Sensitive Business Flows | Automation abuses a legitimate flow | Business limits in the application, such as work orders per planner per minute; not in this example |
| API7 Server Side Request Forgery | The server fetches a URL that an attacker chose | The webhook sender follows no redirects; destinations are checked when registered and when sending |
| API8 Security Misconfiguration | Defaults and leaks: verbose errors, open CORS, framework banners | Generic 500s; an explicit CORS allow list; no `X-Powered-By` header |
| API9 Improper Inventory Management | Forgotten, undocumented or old versions stay online | Every endpoint, deprecated ones included, is in `openapi.yaml`; the old URL has a sunset date |
| API10 Unsafe Consumption of APIs | Trusting data from other APIs more than user input | Webhooks are verified before they are parsed; validate other systems' responses like user input |

Object-level authorization is first on the list because it is easy to forget in a single handler, and tests rarely check it. A user is signed in and allowed to call the endpoint, so everything looks fine, until they change the ID in the URL. Write a test for every endpoint that takes an ID:

```ts
// test/workOrders.test.ts (excerpt)
it("answers 404 for another plant's work order, exactly as for a missing one", async () => {
  const { app } = testApp();
  const { id } = await createOne(app);                     // created at NGP1 by a manager
  const theirs = await request(app).get(`${URL}/${id}`).set('X-Test-User', 'planner-pun')
    .expect(404);
  const missing = await request(app).get(`${URL}/1b4e28ba-2fa1-41d2-883f-0016d3cca427`)
    .set('X-Test-User', 'planner-pun').expect(404);
  expect(Object.keys(theirs.body).sort()).toEqual(Object.keys(missing.body).sort());
  expect(theirs.body.title).toBe(missing.body.title);
});
```

CORS appears in this list only as a misconfiguration risk, because **CORS is not access control**. It tells *browsers* which other origins' scripts may read your responses. curl, scripts and servers ignore it. In this test, a request from an origin that is not on the list still creates a work order. It simply gets no CORS headers, so a browser would hide the response from the calling script:

```ts
// test/edges.test.ts (excerpt)
it('exposes ETag and Location to the allowed origin only', async () => {
  const { app } = testApp();
  const ok = await request(app).post('/api/v1/work-orders').set('Origin', SPA).send(order)
    .expect(201);
  expect(ok.headers['access-control-allow-origin']).toBe(SPA);
  expect(ok.headers['access-control-expose-headers']).toContain('ETag, Location');
  const other = await request(app).post('/api/v1/work-orders')
    .set('Origin', 'https://evil.example').send(order).expect(201);   // CORS is no lock
  expect(other.headers['access-control-allow-origin']).toBeUndefined();
});
```

Authorization must happen on the server for every request, whatever its origin.

Within those limits, configure CORS precisely. List the allowed origins explicitly, and add `Vary: Origin`. Answer preflights before authentication, because a preflight never carries credentials. Allow the request headers your clients send, such as `If-Match` and `Idempotency-Key`. And expose the response headers they must read: browsers let scripts read only a few safelisted response headers, and `ETag` and `Location` are not among them. The service's middleware:

```ts
// src/cors.ts: which browser origins may call the API, and which response headers they may read
import type { RequestHandler } from 'express';

/** Not CORS-safelisted, so a browser script cannot read them unless they are exposed. */
const EXPOSED = 'ETag, Location, Link, Retry-After, Deprecation, Sunset, X-Request-Id';
const ALLOWED_HEADERS =
  'Authorization, Content-Type, If-Match, If-None-Match, Idempotency-Key, X-Request-Id';

export function cors(allowedOrigins: readonly string[]): RequestHandler {
  const allowed = new Set(allowedOrigins);
  return (req, res, next) => {
    res.vary('Origin');                       // the answer depends on Origin: tell every cache
    const origin = req.get('Origin');
    if (origin === undefined || !allowed.has(origin)) return next();  // the browser will block
    res.set({ 'Access-Control-Allow-Origin': origin,
              'Access-Control-Expose-Headers': EXPOSED });
    if (req.method === 'OPTIONS' && req.get('Access-Control-Request-Method') !== undefined) {
      res.set({                    // a preflight has no credentials: answer it before auth
        'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH',
        'Access-Control-Allow-Headers': ALLOWED_HEADERS,
        'Access-Control-Max-Age': '600',
      });
      res.status(204).end();
      return;
    }
    next();
  };
}
```

```text
$ curl -si -X OPTIONS $URL \
    -H 'Origin: https://maintenance.example.com' \
    -H 'Access-Control-Request-Method: PATCH' \
    -H 'Access-Control-Request-Headers: content-type, if-match'
HTTP/1.1 204 No Content
X-Request-Id: c73eb876-c95a-4ed4-97e3-98b47924ce28
Vary: Origin
Access-Control-Allow-Origin: https://maintenance.example.com
Access-Control-Expose-Headers: ETag, Location, Link, Retry-After, Deprecation, Sunset,
    X-Request-Id
Access-Control-Allow-Methods: GET, POST, PUT, PATCH
Access-Control-Allow-Headers: Authorization, Content-Type, If-Match, If-None-Match,
    Idempotency-Key, X-Request-Id
Access-Control-Max-Age: 600
```

## Common mistakes and a review checklist — 🔴 P1

| Mistake | What happens | Instead |
|---|---|---|
| Serialising database entities as responses | Every new column becomes public; internal fields leak | Separate response types; a contract test that fails on unknown fields |
| Money as JSON numbers | Rounding errors in sums and in clients | Decimal strings with a currency; integer arithmetic in minor units |
| `200 OK` with `{"success": false}` | Monitoring, caches and clients treat errors as successes | Real status codes and Problem Details |
| Occurrence details in `title`, or clients parsing `detail` | Clients break when the text changes | Fixed `title` per `type`; branch on `type` |
| Field errors that use internal names | The UI cannot show errors next to fields | JSON Pointers in the request's own names |
| Writes without `If-Match` | Silent lost updates | `ETag` and `If-Match`; 412 and 428 |
| `POST` without idempotency, retried by clients | Duplicate work orders, payments, emails | Client-chosen IDs with `PUT`, or `Idempotency-Key` |
| Express's automatic `ETag` left on | Tags on errors and `PUT` responses; handlers run for every 304 | Turn it off; set validators where they are true |
| Validators that ignore the representation's format | Clients keep old JSON after a release | Include a format number in the tag |
| Long work inside the request | 504s from the load balancer, duplicate work on retries | 202 and an operation resource |
| Webhook signatures checked on re-serialised JSON | Valid webhooks are rejected | Verify the raw body |
| Breaking changes without notice | Other teams' systems fail on release day | Additive changes; `Deprecation` and `Sunset`; contract tests |
| `keepAliveTimeout` shorter than the load balancer's idle timeout | Intermittent 502s at low traffic | Server idle timeout longer than every proxy's |
| Checking only that the user is signed in | One user reads another's data by changing an ID | Object-level authorization in every handler, with tests |

Before approving a pull request that adds or changes an endpoint, check:

- the endpoint is in the OpenAPI description, and the description is linted;
- request bodies are validated strictly, and responses are built from response types, not entities;
- every error is Problem Details, with a stable `type` and field pointers;
- every lookup by ID enforces object-level authorization, and a test proves it;
- writes to existing resources are conditional, and creation is safe to retry;
- lists are paged with a capped `limit`, a stable order and an opaque cursor;
- `Cache-Control` is set deliberately, and `Vary` covers every input that changes the response;
- slow work returns 202 with an operation resource;
- the change is backward compatible, or it is deprecated with dates and a migration path;
- logs carry the request ID, and the change does not log secrets or personal data.

## Exercises

Exercises 2, 4 and 6 involve code. Their solutions are part of the chapter's project, and their tests pass with the rest.

1. **[Design, Easy]** Choose the status code, and where relevant the problem `type`, for each request to the work-order API. Explain each choice in one sentence. (a) `GET /api/v1/work-orders?limit=0`. (b) A `PATCH` with `If-Match` whose tag was current a minute ago, before a colleague's change. (c) `POST /transitions` with `{"to": "IN_PROGRESS"}` for a draft. (d) A `GET` for a work order of a plant the user cannot see. (e) A `PUT` that creates a work order with a new client-chosen ID. (f) A `POST` whose body is `{"plant": "NGP1",` (the JSON stops there). (g) A `GET` of the old URL `/api/v1/workorders/…` in May 2027. (h) A `GET` with `If-None-Match` carrying the current tag.

2. **[Build, Medium]** Add `DELETE /api/v1/work-orders/{id}`. Only a `DRAFT` may be deleted; any other status gets 409, because released work must be cancelled, so that it stays visible in reports. The request must carry `If-Match`, with the same 428 and 412 rules as `PATCH`. A second `DELETE` of the same work order answers 404. Another plant's draft answers 404 too. Add the operation to `openapi.yaml`, and write the tests.

3. **[Debug, Medium]** The maintenance screen, served from `https://maintenance.example.com`, calls the API at `https://api.example.com`. Every save fails with 428 Precondition Required, although the same requests work from curl. The client code is below. The API's CORS configuration allows the origin, the methods and the request headers, `If-Match` included, and the browser's Network panel shows `ETag: "v4-f1"` in the response to the `GET`. Explain the failure, and fix it on the server.

```ts
const auth = { Authorization: `Bearer ${token}` };
const res = await fetch(`${API}/work-orders/${id}`, { headers: auth });
const etag = res.headers.get('ETag');                     // kept for the save
const workOrder = await res.json();
// ...the user edits a field...
const headers: Record<string, string> = {
  ...auth, 'Content-Type': 'application/merge-patch+json',
};
if (etag) headers['If-Match'] = etag;
await fetch(`${API}/work-orders/${id}`, {
  method: 'PATCH', headers, body: JSON.stringify(change),
});
```

4. **[Build, Medium]** This chapter's cursors are base64 text that any client can decode and edit. That is harmless here, because the server applies the filters itself. Other cursors carry values that must not change, such as a snapshot time or a tenant. Write `sealCursor(secret, data, now)` and `openCursor(secret, cursor, now, maxAgeMs)`. A sealed cursor is readable but signed with HMAC-SHA256, and `openCursor` returns `undefined` for an edited body, an edited signature, another key, or a cursor older than an hour. Compare signatures in constant time.

5. **[Design, Medium]** For each change to the work-order API, say whether it breaks existing clients, and why. (a) Add `assignedTo` to responses. (b) Rename `equipmentId` to `assetId`. (c) Add the status `ON_HOLD`. (d) Make `estimatedCost` required in requests. (e) Accept titles up to 200 characters instead of 120. (f) Change the default priority from `NORMAL` to `LOW`. (g) Return 422 instead of 400 for validation errors. (h) Add `GET /api/v1/work-orders/{id}/history`. Then plan the rename in (b) so that no client breaks, with dates for each step.

6. **[Build, Hard]** Write `nextStep(outcome, attempt, random)` for the webhook sender. It returns `done` after a delivery, `disable` after a 410, `give-up` after the 16th failed attempt, and otherwise `retry` with a wait in seconds. The wait uses exponential backoff with full jitter: a random number of seconds between 1 and a ceiling that starts at 5 and doubles with each attempt, up to six hours. A `Retry-After` from the receiver is honoured, but never beyond six hours. Test it with an injected random function, and work out the longest possible total wait.

7. **[Debug, Hard]** A Node.js API runs behind an AWS Application Load Balancer with default settings. Users report rare "Bad Gateway" errors, mostly early in the morning and at weekends, never under load. Nobody can reproduce them. The load balancer's access log, reduced to four fields, shows:

```text
time (UTC)                request                              lb_status  target_status
2026-12-14T05:42:17.512Z  GET /api/v1/work-orders?plant=NGP1   502        -
2026-12-14T05:42:18.044Z  GET /api/v1/work-orders?plant=NGP1   200        200
```

The application log has no entry for the first request. The service starts with `app.listen(3000)` and no other settings. Explain the failure, say why it happens at quiet times, fix it, and say how you would confirm the fix.

8. **[Review, Medium]** Review this pull request. List every problem you find, and say which part of this chapter's design fixes it. Find at least seven.

```ts
// src/exercises/reviewMe.ts: a pull request to review (Exercise 8). Do not copy this code.
import { Router } from 'express';

interface Db { one(sql: string, params: unknown[]): Promise<Record<string, unknown>> }

export function reviewMe(db: Db): Router {
  const router = Router();
  router.get('/api/workorder/:id', async (req, res) => {
    try {
      const wo = await db.one('SELECT * FROM work_orders WHERE id = $1', [req.params.id]);
      res.json({ ...wo, estimated_cost: Number(wo.estimated_cost) });
    } catch (err) {
      res.status(200).json({ success: false,
        error: { title: `Work order ${req.params.id} not found: ${(err as Error).message}` } });
    }
  });
  return router;
}
```

<!-- SOLUTIONS -->

### Exercise 1 — Status codes

(a) **400**, type `validation`, with `{"parameter": "limit", "detail": "Too small: expected number to be >=1"}`. The request is invalid, and the client can fix it.

(b) **412**, type `precondition-failed`. The precondition failed; the client must fetch the work order again and reapply the change. If the colleague's change happened to produce exactly the requested fields, the service answers 200 instead (RFC 9110, section 13.1.1).

(c) **409**, type `invalid-transition`, with `"allowed": ["RELEASED", "CANCELLED"]`. The request is well-formed, but the resource's state does not allow it.

(d) **404**, type `not-found`, identical to an unknown ID. A 403 would confirm that the work order exists.

(e) **201 Created**, without `ETag` (the server transformed the body) and without `Location` (the target URI already names the work order).

(f) **400**, type `about:blank`, title "Bad Request": the body is not JSON at all. This is a bug in the client, not a user error.

(g) **410 Gone**, type `endpoint-retired`, naming the successor URL. The sunset was 31 March 2027.

(h) **304 Not Modified**, with the same `ETag` and `Cache-Control`, and no body.

### Exercise 2 — Deleting a draft

The handler reuses `visible()` for object-level authorization and `checkPreconditions()` with `same = false`, because a delete always changes something. So a missing `If-Match` gets 428 and a stale one gets 412. Note the order: a missing or invisible work order is a 404 before any precondition is evaluated. RFC 9110, section 13.2.1, requires this order: a server must ignore preconditions when, without them, the response would have been something other than 2xx or 412. So a second `DELETE` gets 404, not 412.

```ts
// src/workOrders.ts (excerpt)
router.delete('/:id', (req, res) => {            // Exercise 2: only drafts, only conditionally
  const { id } = validate(IdParams, req.params, 'path');
  const current = visible(deps, res, id);
  checkPreconditions(req, current, false);
  if (current.status !== 'DRAFT') {
    throw new ApiError(409, 'not-a-draft', 'Only a draft work order can be deleted',
      { detail: `A ${current.status} work order must be cancelled instead` });
  }
  deps.store.delete(id);
  res.status(204).end();
});
```

```ts
// test/exercises/deleteDraft.test.ts: Exercise 2
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { order, testApp } from '../support.ts';

const URL = '/api/v1/work-orders';

describe('DELETE /work-orders/{id}', () => {
  it('needs If-Match, deletes a draft once, and then answers 404', async () => {
    const { app } = testApp();
    const created = await request(app).post(URL).send(order).expect(201);
    const one = `${URL}/${created.body.id}`;
    await request(app).delete(one).expect(428);
    await request(app).delete(one).set('If-Match', '"v9-f1"').expect(412);
    await request(app).delete(one).set('If-Match', created.headers.etag!).expect(204);
    await request(app).delete(one).set('If-Match', created.headers.etag!).expect(404);
    await request(app).get(one).expect(404);
  });

  it('refuses a released work order: it must be cancelled', async () => {
    const { app } = testApp();
    const created = await request(app).post(URL).send(order).expect(201);
    const one = `${URL}/${created.body.id}`;
    const released = await request(app).post(`${one}/transitions`).send({ to: 'RELEASED' })
      .expect(200);
    const res = await request(app).delete(one).set('If-Match', released.headers.etag!)
      .expect(409);
    expect(res.body.type).toBe('https://errors.example.com/not-a-draft');
  });

  it("answers 404 for another plant's draft", async () => {
    const { app } = testApp();
    const created = await request(app).post(URL).send(order).expect(201);
    await request(app).delete(`${URL}/${created.body.id}`).set('X-Test-User', 'planner-pun')
      .set('If-Match', created.headers.etag!).expect(404);
  });
});
```

The OpenAPI operation, which passes the linter with the rest of the file:

```yaml
# openapi.yaml (excerpt)
delete:
  tags: [Work orders]
  operationId: deleteWorkOrder
  summary: Delete a draft work order
  description: Only a DRAFT can be deleted. Cancel a released work order instead.
  parameters:
    - $ref: '#/components/parameters/IfMatch'
  responses:
    '204':
      description: Deleted.
    '404': { $ref: '#/components/responses/NotFound' }
    '409': { $ref: '#/components/responses/Conflict' }
    '412': { $ref: '#/components/responses/PreconditionFailed' }
    '428': { $ref: '#/components/responses/PreconditionRequired' }
```

**204 or 200?** 204 No Content suits a delete that returns nothing. Some APIs answer 200 with the deleted representation, which helps an "undo" button. Either is fine if the contract says which.

### Exercise 3 — 428 from the browser only

The browser received the `ETag`, but it did not let the script read it. In a cross-origin response, scripts can read only the CORS-safelisted response headers: `Cache-Control`, `Content-Language`, `Content-Length`, `Content-Type`, `Expires`, `Last-Modified` and `Pragma`. Every other header must be listed in `Access-Control-Expose-Headers`. Without that, `res.headers.get('ETag')` returns `null`, even though the Network panel shows the header. The client code then skips `If-Match`, and the server rightly answers 428. curl has no same-origin policy, so it worked there.

**Fix on the server:** add `Access-Control-Expose-Headers: ETag, Location, …` to the responses for allowed origins, as this chapter's `cors()` middleware does. The client code has a second weakness: it silently sends an unconditional request when the tag is missing. Better is to fail loudly ("cannot save safely: no ETag"), so that the cause shows up in development rather than as a confusing 428.

### Exercise 4 — Sealed cursors

The cursor is the base64url text of the JSON, a dot, and an HMAC-SHA256 of that text. `openCursor` checks the signature first, comparing in constant time, and only then parses the JSON and checks the age. A cursor with an edited body fails the signature check, so the server never parses it.

```ts
// src/exercises/signedCursor.ts: cursors that a client can read but not forge (Exercise 4)
import { createHmac, timingSafeEqual } from 'node:crypto';

const macOf = (secret: string, body: string) =>
  createHmac('sha256', secret).update(body).digest('base64url');

/** base64url(JSON) + "." + HMAC of that text. The issue time lets old cursors expire. */
export function sealCursor(secret: string, data: unknown, now: Date): string {
  const body = Buffer.from(JSON.stringify({ d: data, t: now.getTime() })).toString('base64url');
  return `${body}.${macOf(secret, body)}`;
}

/** The data, or undefined if the cursor was changed, signed with another key, or is too old. */
export function openCursor(secret: string, cursor: string, now: Date,
                           maxAgeMs = 60 * 60 * 1000): unknown {
  const [body, mac, extra] = cursor.split('.');
  if (body === undefined || mac === undefined || extra !== undefined) return undefined;
  const expected = Buffer.from(macOf(secret, body));
  const got = Buffer.from(mac);
  if (expected.length !== got.length || !timingSafeEqual(expected, got)) return undefined;
  const { d, t } = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
  return typeof t === 'number' && now.getTime() - t <= maxAgeMs ? d : undefined;
}
```

```ts
// test/exercises/signedCursor.test.ts: Exercise 4
import { describe, expect, it } from 'vitest';
import { openCursor, sealCursor } from '../../src/exercises/signedCursor.ts';

const secret = 'cursor-key-from-the-secret-store';
const at = new Date('2026-12-19T04:00:00Z');
const key = { dueDate: '2026-12-28', id: 'd5d5b1c8-0e94-4e23-a0db-7bc056e06497' };

describe('sealed cursors', () => {
  it('open with the same key', () => {
    expect(openCursor(secret, sealCursor(secret, key, at), at)).toEqual(key);
  });

  it('refuse an edited body, an edited signature and another key', () => {
    const cursor = sealCursor(secret, key, at);
    const [body, mac] = cursor.split('.') as [string, string];
    const edited = Buffer.from(Buffer.from(body, 'base64url').toString()
      .replace('2026-12-28', '2027-06-01')).toString('base64url');
    expect(openCursor(secret, `${edited}.${mac}`, at)).toBeUndefined();
    expect(openCursor(secret, `${body}.${mac.slice(0, -2)}AA`, at)).toBeUndefined();
    expect(openCursor('another-key', cursor, at)).toBeUndefined();
    expect(openCursor(secret, 'not-a-cursor', at)).toBeUndefined();
  });

  it('expire after an hour', () => {
    const cursor = sealCursor(secret, key, at);
    expect(openCursor(secret, cursor, new Date(at.getTime() + 3_600_000))).toEqual(key);
    expect(openCursor(secret, cursor, new Date(at.getTime() + 3_600_001))).toBeUndefined();
  });
});
```

Keep the key in the secret store, not in the code. A key rotation makes every outstanding cursor invalid. That is acceptable if clients know that an `invalid-cursor` problem means "start from the first page", as this chapter's error says.

### Exercise 5 — Breaking or not?

(a) **Not breaking** for tolerant readers. A client that validates responses strictly breaks; that is a bug in the client, but find out before you release.

(b) **Breaking**: every client reads `equipmentId`.

(c) **Breaking for many clients**: an exhaustive `switch`, a status filter in a UI or a generated enum type may fail on an unknown value. Announce it, and make sure clients have an "other" branch before you release.

(d) **Breaking**: old clients that omit it get 400.

(e) **Not breaking** for requests. But clients that display titles may have layouts built for 120 characters, and other systems that receive the title may have a column of 120. Check consumers of the data, not only callers of the API.

(f) **Breaking, silently**: clients that omit `priority` now create low-priority work orders, and nothing fails.

(g) **Breaking**: clients branch on the status code.

(h) **Not breaking**: a new endpoint.

**Plan for the rename:**

1. **Release 1, on 1 March 2027.** Responses carry both `equipmentId` and `assetId`, with the same value. Requests accept either field, and get 400 if both are given with different values. The OpenAPI description marks `equipmentId` as `deprecated: true`. Announce the change, with a sunset date at least one release cycle of your slowest client away.
2. **Until the sunset.** Log every request that sends `equipmentId`, with the client's identity, and contact the owners of those clients.
3. **Sunset, on 1 September 2027.** Requests with `equipmentId` get 400, with a `detail` naming `assetId`. Responses stop carrying `equipmentId`.

If the field had been central to most clients, a new version (`/api/v2/`) running alongside `v1` might be cheaper than this dance. The rule is the same: never surprise a client.

### Exercise 6 — A retry schedule

```ts
// src/exercises/retrySchedule.ts: when to try a webhook delivery again (Exercise 6)
import type { Outcome } from '../webhooks.ts';

export interface RetryPolicy { baseSeconds: number; capSeconds: number; maxAttempts: number }
export const POLICY: RetryPolicy = { baseSeconds: 5, capSeconds: 6 * 3600, maxAttempts: 16 };

export type Step =
  | { action: 'done' | 'disable' | 'give-up' }
  | { action: 'retry'; afterSeconds: number };

/**
 * What to do after attempt number `attempt` (1, 2, ...) ended with `outcome`. The wait grows
 * exponentially, and "full jitter" picks it at random below that ceiling, so that receivers
 * recovering from an outage are not hit by every sender at the same moment.
 */
export function nextStep(outcome: Outcome, attempt: number, random: () => number = Math.random,
                         policy: RetryPolicy = POLICY): Step {
  if (outcome.result === 'delivered') return { action: 'done' };
  if (outcome.result === 'disable') return { action: 'disable' };
  if (attempt >= policy.maxAttempts) return { action: 'give-up' };
  const ceiling = Math.min(policy.capSeconds, policy.baseSeconds * 2 ** (attempt - 1));
  const jittered = Math.max(1, Math.ceil(random() * ceiling));
  const wanted = Math.max(jittered, outcome.afterSeconds ?? 0);     // honour Retry-After
  return { action: 'retry', afterSeconds: Math.min(wanted, policy.capSeconds) };
}
```

```ts
// test/exercises/retrySchedule.test.ts: Exercise 6
import { describe, expect, it } from 'vitest';
import { nextStep, POLICY } from '../../src/exercises/retrySchedule.ts';

const retry = { result: 'retry' } as const;
const highest = () => 1 - 2 ** -53;                  // the largest value Math.random returns

describe('the retry schedule', () => {
  it('stops on success and on 410', () => {
    expect(nextStep({ result: 'delivered' }, 1)).toEqual({ action: 'done' });
    expect(nextStep({ result: 'disable' }, 1)).toEqual({ action: 'disable' });
  });

  it('waits at random below a ceiling that doubles, up to six hours', () => {
    const ceilings = Array.from({ length: 15 }, (_, i) => nextStep(retry, i + 1, highest));
    expect(ceilings.map((s) => ('afterSeconds' in s ? s.afterSeconds : 0))).toEqual(
      [5, 10, 20, 40, 80, 160, 320, 640, 1280, 2560, 5120, 10240, 20480, 21600, 21600]);
    expect(nextStep(retry, 4, () => 0.5)).toEqual({ action: 'retry', afterSeconds: 20 });
    expect(nextStep(retry, 4, () => 0)).toEqual({ action: 'retry', afterSeconds: 1 });
  });

  it("honours the receiver's Retry-After, within the cap", () => {
    expect(nextStep({ result: 'retry', afterSeconds: 120 }, 1, () => 0.5))
      .toEqual({ action: 'retry', afterSeconds: 120 });
    expect(nextStep({ result: 'retry', afterSeconds: 999_999 }, 1, () => 0.5))
      .toEqual({ action: 'retry', afterSeconds: POLICY.capSeconds });
  });

  it('gives up after the last attempt; the worst case spans about a day', () => {
    expect(nextStep(retry, POLICY.maxAttempts)).toEqual({ action: 'give-up' });
    let total = 0;
    for (let attempt = 1; attempt < POLICY.maxAttempts; attempt++) {
      const step = nextStep(retry, attempt, highest);
      if (step.action === 'retry') total += step.afterSeconds;
    }
    expect(total).toBe(84_155);                         // 23 hours 22 minutes 35 seconds
  });
});
```

The ceilings for the 15 waits are 5, 10, 20, … 20,480 seconds, then 21,600 twice. Their sum, 84,155 seconds, is the longest possible total: 23 hours, 22 minutes and 35 seconds. Full jitter halves the expected total, to about 11.7 hours. Standard Webhooks recommends a schedule over several days. To reach that, raise the cap, or make the later attempts more widely spaced. The jitter matters more than the exact numbers. After an outage, a thousand senders that all wait exactly five minutes hit the recovering receiver at the same moment, and knock it over again.

### Exercise 7 — 502s at quiet times

The 502 came from the load balancer, and the target status `-` means that the service never answered. The service never even read the request, which is why the application log is empty. The Node.js server closes idle keep-alive connections after about 6 seconds (`keepAliveTimeout` 5,000 ms plus the 1,000 ms buffer). The load balancer keeps them for 60 seconds and reuses them whenever it has a new request. At some point, a request goes out on a connection at the same moment as the server closes it. That is this chapter's race experiment. The load balancer gets a reset and answers 502. The retry a second later used a fresh connection and succeeded.

**Why at quiet times:** under load, connections are reused every few milliseconds and never sit idle for 6 seconds. At night, gaps of 5 to 7 seconds between requests are common, so the race happens.

**Fix:** keep idle connections open longer than the load balancer does, with `server.keepAliveTimeout = 65_000`. The load balancer then always closes first. Do the same for every proxy between the load balancer and the service. Do not "fix" it by lowering the load balancer's idle timeout below 5 seconds: that throws away most connection reuse.

**Confirm:** run `curl -v` against an instance and check that it announces `Keep-Alive: timeout=65`. Then watch the load balancer's metrics, such as the 502 count and target connection errors, for a few quiet nights. A 502 that persists after the fix has another cause; look for crashes or restarts at the same time.

### Exercise 8 — A review

1. **No object-level authorization.** Any signed-in user reads any work order by its ID (OWASP API1). Use `visible()`, and answer 404.
2. **`SELECT *` sent to the client.** Every column, including internal ones and future ones, becomes public (API3). Build the response from an explicit response type.
3. **Database names in the API.** `estimated_cost` and other snake_case columns leak the table design into the contract. Use the API's camelCase names.
4. **Money as a number.** `Number(wo.estimated_cost)` produces a binary floating-point value. Send a decimal string with a currency.
5. **`200 OK` for errors, in a home-made format.** Monitoring counts the failures as successes, caches may store them, and clients must look inside every body. Use 404 for a missing work order and 500 for failures, as Problem Details.
6. **`err.message` sent to the client.** Database errors can contain SQL, table names and values (API8). Log the error; send a generic 500 with a request ID. The `title` also carries the ID, so it changes with every occurrence; that text belongs in `detail`.
7. **Every error reported as "not found".** During a database outage, users are told that their work orders do not exist. Only "no row" means not found; any other failure is a 500.
8. **The ID is not validated.** `abc` reaches PostgreSQL and fails with an error, which the `catch` reports as "not found". Validate it as a UUID and answer 400.
9. **No `Cache-Control`, and no version-based `ETag`.** Clients cannot make conditional writes, and browsers and caches fall back to their defaults.
10. **An unversioned, singular path** (`/api/workorder/`) that differs from the rest of the API. Use `/api/v1/work-orders/{id}`.
