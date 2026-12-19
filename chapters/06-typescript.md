# TypeScript for Professional Development

> **Chapter goal:** use TypeScript the way professional teams do: strict settings, types at the boundaries, narrowing instead of casting, generics that make APIs safer, and runtime validation where the type system cannot help. By the end you should be able to type a full stack feature end to end, from the database row to the React component.

## What TypeScript is, and what it is not — 🔴 P1

**In plain words:** TypeScript is JavaScript plus a type system that runs **only at compile time**. The compiler checks your code, then removes the types and emits ordinary JavaScript. Nothing about types exists when the program runs.

```mermaid
flowchart LR
    SRC["app.ts<br/>(JavaScript + types)"] --> TSC["Type checker<br/>tsc --noEmit"]
    TSC -->|"errors reported"| DEV["Developer fixes code"]
    SRC --> STRIP["Transpile / strip types<br/>tsc, esbuild, swc, Babel, Node.js"]
    STRIP --> JS["app.js<br/>(plain JavaScript)"]
    JS --> RT["Runtime: browser or Node.js<br/>no type information"]
```

Three consequences follow, and most TypeScript misunderstandings come from forgetting them:

1. **Types are erased.** You cannot check `if (x instanceof User)` when `User` is an interface; interfaces do not exist at runtime.
2. **Types do not validate data.** `const user = await res.json() as User` tells the compiler to trust you. If the server sends something else, nothing stops it. Data crossing a boundary (HTTP, files, databases, `localStorage`) must be validated at runtime.
3. **Type checking and transpiling are separate jobs.** Fast tools such as esbuild, swc and Vite only strip types without checking them. The type check is a separate step (`tsc --noEmit`) that must run in the editor and in CI.

**Structural typing.** TypeScript compares types by **shape**, not by name. Any object with the right properties satisfies a type, whatever it was declared as. This is different from Java or C#, where a class must explicitly implement an interface.

```ts
interface Point { x: number; y: number }
function length(p: Point) { return Math.hypot(p.x, p.y); }

const fromApi = { x: 3, y: 4, label: 'A' };
length(fromApi);            // OK: it has x and y (extra properties are fine for a variable)
// length({ x: 3, y: 4, label: 'A' });  // Error: excess property check applies to object literals
```

> **Analogy:** a nominal type system (Java, C#) checks your ID card: you must *be* a `Point`. A structural one (TypeScript) checks what you can *do*: if you have `x` and `y`, you are accepted.

## Project setup and the compiler options that matter — 🔴 P1

A professional `tsconfig.json` for a modern project:

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "NodeNext",
    "moduleResolution": "NodeNext",
    "strict": true,
    "noUncheckedIndexedAccess": true,
    "noImplicitOverride": true,
    "noFallthroughCasesInSwitch": true,
    "exactOptionalPropertyTypes": true,
    "forceConsistentCasingInFileNames": true,
    "skipLibCheck": true,
    "esModuleInterop": true,
    "verbatimModuleSyntax": true,
    "sourceMap": true,
    "outDir": "dist",
    "rootDir": "src"
  },
  "include": ["src"]
}
```

| Option | What it does | Why it matters |
|---|---|---|
| `strict` | Turns on the strict family: `strictNullChecks`, `noImplicitAny`, `strictFunctionTypes`, `useUnknownInCatchVariables` and others | Without it, `null` and `undefined` can be assigned to anything and most of TypeScript's value is lost. **Always on for new code.** |
| `noUncheckedIndexedAccess` | `arr[i]` and `record[key]` have type `T \| undefined` | Catches the most common runtime crash: reading an element that does not exist |
| `exactOptionalPropertyTypes` | `{ a?: string }` means "absent or string", not "may be set to `undefined`" | Distinguishes "not provided" from "explicitly cleared", which matters in PATCH requests. It can clash with libraries whose optional fields include `undefined` (for example, Zod's `.partial()` produces `a?: string \| undefined`), so some teams leave it off |
| `module` / `moduleResolution` | How imports are resolved | `NodeNext` for Node.js packages; `Bundler` for front-end apps built with Vite or webpack |
| `verbatimModuleSyntax` | Type-only imports must use `import type` | Makes it obvious which imports disappear at runtime |
| `skipLibCheck` | Do not type-check `.d.ts` files in `node_modules` | Faster builds; conflicts in third-party types are not your code's problem |

**Running TypeScript.**

- In applications built with Vite, Next.js, Angular CLI or NestJS CLI, the toolchain is already configured.
- For scripts and backends: `tsx src/index.ts` runs TypeScript directly during development. Recent Node.js versions can also strip types natively (`node src/index.ts`, unflagged from Node 22.18 and 23.6). Type stripping does not type-check, and it supports only syntax that can be erased: enums and constructor parameter properties need a transform step or should be avoided. The `erasableSyntaxOnly` compiler option enforces this.
- In CI, always run `tsc --noEmit` (or `tsc -b` for project references) as a separate step.

> **Professional note:** TypeScript 7, the current major version at the time of writing (7.1), is a native port of the compiler written in Go. Type checking is roughly ten times faster than with the JavaScript-based 5.x and 6.x compilers. TypeScript 6 deprecated long-obsolete options, such as `moduleResolution: node10` and ES5 targets, which TypeScript 7 no longer supports. Everyday code is written the same way, but older projects may still pin 5.x: check the version your team uses before following version-specific advice. The examples in this chapter were compiled with TypeScript 7.1 under the settings above.

## Everyday types — 🔴 P1

```ts
// Primitives
let id: number = 42;
let name: string = 'Asha';
let active: boolean = true;
let big: bigint = 9007199254740993n;

// Arrays and tuples
const tags: string[] = ['urgent', 'qa'];
const pair: [string, number] = ['qty', 10];                 // fixed length and positions
const rgb: readonly [number, number, number] = [255, 128, 0];

// Objects, optional and readonly properties
interface Employee {
  readonly id: number;
  name: string;
  email: string;
  managerId?: number;          // may be absent
  department: { id: number; name: string };
}

// Literal types and unions of literals
type Status = 'draft' | 'submitted' | 'approved' | 'rejected';
let s: Status = 'draft';
// s = 'done';                 // Error: not assignable to Status

// as const freezes a value into its literal type
const ROLES = ['admin', 'manager', 'operator'] as const;
type Role = (typeof ROLES)[number];   // 'admin' | 'manager' | 'operator'
```

**Inference.** TypeScript infers most types. Annotate at **boundaries** (function parameters, exported functions' return types, public APIs, data from outside), and let inference handle local variables.

```ts
const total = items.reduce((sum, it) => sum + it.qty, 0);    // inferred: number

export function findEmployee(id: number): Employee | undefined {   // explicit at the boundary
  return employees.find((e) => e.id === id);
}
```

**Enums versus literal unions.** TypeScript `enum` generates runtime code and has surprising behaviour (numeric enums accept any number in older versions; reverse mappings). Most teams prefer string literal unions with an `as const` object when they need runtime values:

```ts
export const OrderStatus = {
  Pending: 'PENDING',
  Shipped: 'SHIPPED',
  Cancelled: 'CANCELLED',
} as const;
export type OrderStatus = (typeof OrderStatus)[keyof typeof OrderStatus];  // 'PENDING' | 'SHIPPED' | 'CANCELLED'
```

Use whatever your codebase already uses. Angular and NestJS projects often use enums; that is acceptable, but prefer string enums over numeric ones.

## Functions — 🔴 P1

```ts
// Parameters, optional and default values, rest parameters
function formatName(first: string, last?: string, ...titles: string[]): string {
  return [...titles, first, last].filter(Boolean).join(' ');
}

// Function types
type Comparator<T> = (a: T, b: T) => number;
const bySalary: Comparator<{ salary: number }> = (a, b) => a.salary - b.salary;

// void vs undefined vs never
function log(msg: string): void { console.log(msg); }          // return value is ignored
function fail(msg: string): never { throw new Error(msg); }    // never returns normally

// Overloads: different call signatures, one implementation
function parse(input: string): number;
function parse(input: string[]): number[];
function parse(input: string | string[]): number | number[] {
  return Array.isArray(input) ? input.map(Number) : Number(input);
}
const one = parse('5');          // number
const many = parse(['1', '2']);  // number[]
```

> **Common mistake:** writing overloads when a union or a generic would do. Overloads are hard to maintain; use them only when the return type genuinely depends on the argument type in a way generics cannot express.

## Unions, narrowing and exhaustiveness — 🔴 P1

A **union** (`A | B`) is a value that is one of several types. Before using it, you **narrow** it: prove to the compiler which member you have.

```ts
function describe(x: string | number | Date | null) {
  if (x === null) return 'nothing';                  // equality narrowing
  if (typeof x === 'string') return x.toUpperCase(); // typeof narrowing
  if (typeof x === 'number') return x.toFixed(2);
  return x.toISOString();                            // only Date remains
}

function area(shape: { kind: 'circle'; r: number } | { kind: 'rect'; w: number; h: number }) {
  if ('r' in shape) return Math.PI * shape.r ** 2;   // `in` narrowing
  return shape.w * shape.h;
}
```

### Discriminated unions

The most useful pattern in TypeScript: each member has a common **discriminant** property with a literal type. Switching on it narrows the whole object.

```ts
type ApiState<T> =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'success'; data: T }
  | { status: 'error'; error: string };

function render(state: ApiState<Employee[]>): string {
  switch (state.status) {
    case 'idle':    return 'Search to begin';
    case 'loading': return 'Loading…';
    case 'success': return `${state.data.length} employees`;   // data exists only here
    case 'error':   return `Failed: ${state.error}`;
    default:        return assertNever(state);                  // compile error if a case is missing
  }
}

function assertNever(x: never): never {
  throw new Error(`Unexpected value: ${JSON.stringify(x)}`);
}
```

If someone later adds `{ status: 'partial'; ... }`, every `switch` with `assertNever` stops compiling until it handles the new case. This turns a class of runtime bugs into compile errors.

> **In the enterprise:** workflow states (draft → submitted → approved → rejected), message types from a queue, and API results are all natural discriminated unions. Modelling them this way makes impossible states, such as "approved with no approver", unrepresentable.

### Custom type guards and assertion functions

```ts
interface ApiError { code: string; message: string }

function isApiError(x: unknown): x is ApiError {      // type predicate
  return typeof x === 'object' && x !== null && 'code' in x && 'message' in x;
}

function assertDefined<T>(value: T, msg: string): asserts value is NonNullable<T> {
  if (value === null || value === undefined) throw new Error(msg);
}

const row = rows[0];                       // Row | undefined (noUncheckedIndexedAccess)
assertDefined(row, 'expected at least one row');
row.id;                                    // Row from here on
```

Since TypeScript 5.5, simple predicates are inferred: `items.filter((x) => x !== undefined)` has type `T[]` without an explicit guard.

## `any`, `unknown`, `never`, assertions and `satisfies` — 🔴 P1

| Type | Meaning | Use it when |
|---|---|---|
| `any` | Turns off type checking for that value, and spreads | Almost never. Temporary migration code only, with a comment |
| `unknown` | "Some value; prove what it is before using it" | Data from outside: `JSON.parse`, `catch (e)`, untyped libraries |
| `never` | "This cannot happen" | Exhaustiveness checks, functions that always throw |

```ts
function safeParse(json: string): unknown {
  return JSON.parse(json);
}
const data = safeParse('{"qty": 5}');
// data.qty;                         // Error: 'data' is of type 'unknown'
if (typeof data === 'object' && data !== null && 'qty' in data && typeof data.qty === 'number') {
  console.log(data.qty + 1);         // OK after narrowing
}
```

**Type assertions** (`value as T`) and the **non-null assertion** (`value!`) override the compiler. They are sometimes needed (for example, a DOM element you know exists), but each one is a place where a runtime crash can hide. Prefer narrowing.

**`satisfies`** checks that a value matches a type **without widening** it, so you keep the precise inferred type:

```ts
type Route = { path: string; roles: Role[] };

const routes = {
  dashboard: { path: '/', roles: ['admin', 'manager', 'operator'] },
  approvals: { path: '/approvals', roles: ['manager'] },
} satisfies Record<string, Route>;

routes.approvals.path;        // OK, and the keys 'dashboard' | 'approvals' are preserved
// routes.reports;            // Error: property does not exist (would be allowed with a plain annotation)
```

## Interfaces and type aliases — 🟡 P2

Both describe object shapes. The practical differences:

| | `interface` | `type` |
|---|---|---|
| Object shapes | Yes | Yes |
| Unions, tuples, primitives, mapped and conditional types | No | Yes |
| Extending | `interface B extends A` | Intersection `A & B` |
| Declaration merging (same name declared twice merges) | Yes: used to augment library types | No: duplicate name is an error |
| Error messages | Often shorter (shows the name) | Can expand into the full structure |

A common team convention: **`interface` for object shapes that may be extended, `type` for everything else.** Consistency matters more than the choice.

```ts
interface Entity { id: number; createdAt: Date }
interface PurchaseOrder extends Entity {
  supplierId: number;
  lines: PurchaseOrderLine[];
  status: 'open' | 'partially-received' | 'closed';
}

type Money = { amount: number; currency: 'INR' | 'USD' | 'EUR' };
type Audited<T> = T & { createdBy: string; updatedBy: string };

// Index signatures and Record
type StockByLocation = Record<string, number>;        // { [location: string]: number }
const stock: StockByLocation = { 'WH-1': 120, 'WH-2': 40 };
const qty = stock['WH-3'];                            // number | undefined with noUncheckedIndexedAccess
```

## Generics — 🔴 P1

Generics let one piece of code work with many types **while keeping the relationship between them**. Without generics, you choose between losing type information (`any`) and duplicating code.

```ts
// The relationship: the return type is the element type of the input array
function first<T>(items: readonly T[]): T | undefined {
  return items[0];
}
const e = first(employees);   // Employee | undefined
const n = first([1, 2, 3]);   // number | undefined

// Constraints: T must have an id
function byId<T extends { id: number }>(items: T[]): Map<number, T> {
  return new Map(items.map((it) => [it.id, it]));
}

// keyof and indexed access: K must be a key of T, and the result has T[K]'s type
function pluck<T, K extends keyof T>(items: T[], key: K): T[K][] {
  return items.map((it) => it[key]);
}
const emails = pluck(employees, 'email');      // string[]
// pluck(employees, 'salary');                 // Error if Employee has no 'salary'

// Generic types for API results
type Page<T> = { items: T[]; total: number; page: number; pageSize: number };

async function getJson<T>(url: string, parse: (x: unknown) => T): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return parse(await res.json());
}
```

Notice that `getJson` takes a `parse` function instead of asserting `as T`. The caller supplies a validator (for example a Zod schema's `parse`), so the type is backed by a runtime check.

**Generic classes and defaults:**

```ts
class Repository<T extends { id: K }, K = number> {
  private rows = new Map<K, T>();
  save(row: T): void { this.rows.set(row.id, row); }
  find(id: K): T | undefined { return this.rows.get(id); }
  all(): T[] { return [...this.rows.values()]; }
}
const repo = new Repository<Employee>();          // K defaults to number
```

> **Common mistake:** a type parameter that appears only once, as in `function log<T>(x: T): void`. It adds nothing: `x: unknown` says the same. A type parameter earns its place when it **links** two positions, such as an input and an output.

## Utility types — 🔴 P1

The standard library includes generic types that transform other types. These cover most everyday needs.

| Utility | Result | Typical use |
|---|---|---|
| `Partial<T>` | All properties optional | PATCH request bodies, form state |
| `Required<T>` | All properties required | Configuration after defaults are applied |
| `Readonly<T>` | All properties readonly | Immutable state, constants |
| `Pick<T, K>` | Only keys `K` | Public views of an entity |
| `Omit<T, K>` | All keys except `K` | Create DTOs (omit `id`, timestamps) |
| `Record<K, V>` | Object with keys `K` and values `V` | Lookup tables |
| `Exclude<U, M>` / `Extract<U, M>` | Remove or keep union members | Narrowing status unions |
| `NonNullable<T>` | Removes `null` and `undefined` | After validation |
| `ReturnType<F>` / `Parameters<F>` | A function's return or parameter types | Typing wrappers around existing functions |
| `Awaited<T>` | The resolved type of a promise | Results of async functions |

```ts
type CreateEmployeeDto = Omit<Employee, 'id'>;
type UpdateEmployeeDto = Partial<Omit<Employee, 'id'>>;
type EmployeeSummary = Pick<Employee, 'id' | 'name'>;
type OpenStatus = Exclude<Status, 'approved' | 'rejected'>;     // 'draft' | 'submitted'

async function loadDashboard() { return { orders: 12, alerts: ['Low stock: M8 bolts'] }; }
type Dashboard = Awaited<ReturnType<typeof loadDashboard>>;    // { orders: number; alerts: string[] }
```

## Mapped, conditional and template literal types — 🟡 P2

These power the utility types. You will read them in library code more often than you write them.

```ts
// Mapped type: transform each property
type Nullable<T> = { [K in keyof T]: T[K] | null };
type Getters<T> = { [K in keyof T as `get${Capitalize<string & K>}`]: () => T[K] };
type EmployeeGetters = Getters<Pick<Employee, 'name' | 'email'>>;
// { getName: () => string; getEmail: () => string }

// Conditional type with infer: extract the element type of an array
type ElementOf<T> = T extends readonly (infer E)[] ? E : never;
type R = ElementOf<Role[]>;                     // Role

// Template literal types
type HttpMethod = 'GET' | 'POST' | 'PUT' | 'DELETE';
type Permission = `${Lowercase<HttpMethod>}:${'orders' | 'invoices'}`;
// 'get:orders' | 'get:invoices' | 'post:orders' | ...
```

> **When not to use:** type-level programming can become unreadable quickly. If a type needs a comment to explain *how* it works, prefer a simpler, slightly less precise type. Teammates need to maintain it.

## Classes in TypeScript — 🟡 P2

```ts
abstract class Notifier {
  constructor(protected readonly from: string) {}          // parameter property
  abstract send(to: string, body: string): Promise<void>;
  protected format(body: string) { return `[${this.from}] ${body}`; }
}

class EmailNotifier extends Notifier {
  #sentCount = 0;                                           // runtime-private (JavaScript)
  override async send(to: string, body: string) {          // 'override' checked by noImplicitOverride
    this.#sentCount++;
    console.log(`email to ${to}: ${this.format(body)}`);
  }
  get sent() { return this.#sentCount; }
}

interface Clock { now(): Date }
class SystemClock implements Clock { now() { return new Date(); } }
```

- `private` is a compile-time check only; `#field` is enforced by JavaScript at runtime.
- Parameter properties (`constructor(private x: T)`) are concise but are not "erasable syntax", so code that runs under plain type stripping should avoid them.
- Frameworks such as Angular and NestJS rely on classes and decorators for dependency injection. In React code, plain functions and objects are more common than classes.

## Modules, declaration files and third-party types — 🟡 P2

```ts
import type { Employee } from './types.js';      // erased at runtime
import { z } from 'zod';                          // real runtime import
export type { Employee };
```

- **Declaration files** (`.d.ts`) describe the types of JavaScript code. Most libraries ship their own; others have community types in `@types/...` (DefinitelyTyped).
- **Module augmentation** adds fields to a library's types. A common case is adding the authenticated user to Express's request:

```ts
// src/types/express.d.ts
import 'express';
declare module 'express-serve-static-core' {
  interface Request {
    user?: { id: string; roles: string[] };
  }
}
```

- For a JavaScript library with no types at all, write a minimal declaration (`declare module 'legacy-lib' { export function compute(x: number): number; }`) rather than using `any` everywhere.

## Runtime validation at the boundaries — 🔴 P1

Since types disappear at runtime, every external input needs a runtime check. **Zod** (others include Valibot, ArkType, io-ts, class-validator) lets you define a schema once and derive the static type from it, so the two can never disagree.

```ts
import { z } from 'zod';

export const CreateEmployeeSchema = z.object({
  name: z.string().trim().min(1).max(100),
  email: z.string().email().max(255),
  departmentId: z.number().int().positive(),
  managerId: z.number().int().positive().optional(),
  joinDate: z.coerce.date(),                     // accepts ISO strings, produces Date
});
export type CreateEmployeeInput = z.infer<typeof CreateEmployeeSchema>;

// Backend: validate the request body
const parsed = CreateEmployeeSchema.safeParse(req.body);
if (!parsed.success) {
  return res.status(400).json({ type: 'validation-error', errors: parsed.error.issues });
}
const input: CreateEmployeeInput = parsed.data;  // trusted from here

// Frontend: validate an API response before trusting it
const EmployeeSchema = CreateEmployeeSchema.extend({ id: z.number() });
const employees = z.array(EmployeeSchema).parse(await res.json());
```

**Where validation belongs:**

```mermaid
flowchart LR
    B["Browser form"] -->|"validate for UX<br/>(same schema)"| API["HTTP request"]
    API -->|"validate for SECURITY<br/>(server must re-check)"| S["Service layer<br/>trusted, typed data"]
    S --> DB[("Database<br/>constraints as last line")]
    EXT["External API / SAP / file / queue"] -->|"validate on arrival"| S
```

Client-side validation is for user experience; server-side validation is for correctness and security. Database constraints (NOT NULL, UNIQUE, CHECK, foreign keys) are the last line of defence. Use all three.

> **Security:** never let the type annotation stand in for validation of a request body, query string, header, cookie, uploaded file or message from a queue. "It is typed as `number`" means nothing if an attacker sends `"1 OR 1=1"`.

### Branded types for identifiers

Structural typing means a `CustomerId` and an `OrderId` that are both `number` are interchangeable, so passing the wrong one compiles. **Branding** prevents that:

```ts
type Brand<T, B extends string> = T & { readonly __brand: B };
type CustomerId = Brand<number, 'CustomerId'>;
type OrderId = Brand<number, 'OrderId'>;

const asOrderId = (n: number) => n as OrderId;     // the only place an assertion is allowed

function cancelOrder(id: OrderId) { /* ... */ }
const customer = 7 as CustomerId;
// cancelOrder(customer);                          // Error: CustomerId is not OrderId
cancelOrder(asOrderId(1001));
```

## Typing a feature end to end — 🔴 P1

Full stack type safety means a change to the data shape produces compile errors everywhere it matters. The usual options:

| Approach | How types are shared | Fits when |
|---|---|---|
| **Shared package** in a monorepo (`packages/contracts`) | Zod schemas and inferred types imported by both frontend and backend | Both sides are TypeScript in one repository |
| **OpenAPI-first** | Backend publishes an OpenAPI document; frontend generates types and a client (`openapi-typescript`, Orval) | Backend is Java, C# or Python, or teams are separate |
| **tRPC** or similar | Frontend calls backend procedures with inferred types, no schema file | Small full-TypeScript teams; not for public APIs |
| **GraphQL code generation** | Types generated from the schema and queries | GraphQL APIs |

In mixed-language enterprises, OpenAPI-first is the most portable: it works whatever the backend language is, and it documents the API for other teams.

```ts
// packages/contracts/src/employee.ts — shared by frontend and backend
export const EmployeeSchema = z.object({
  id: z.number(),
  name: z.string(),
  email: z.string().email(),
  departmentId: z.number(),
  status: z.enum(['active', 'on-leave', 'exited']),
});
export type Employee = z.infer<typeof EmployeeSchema>;
export const EmployeePageSchema = z.object({
  items: z.array(EmployeeSchema), total: z.number(), page: z.number(), pageSize: z.number(),
});
export type EmployeePage = z.infer<typeof EmployeePageSchema>;
```

## TypeScript with React, Node.js and Angular — 🔴 P1

### React

```tsx
type ButtonProps = React.ComponentPropsWithoutRef<'button'> & {
  variant?: 'primary' | 'secondary' | 'danger';
};
export function Button({ variant = 'primary', className, ...rest }: ButtonProps) {
  return <button className={`btn btn-${variant} ${className ?? ''}`} {...rest} />;
}

// Generic component: the row type flows from `rows` into `render`
type TableProps<T> = { rows: T[]; rowKey: (row: T) => string | number; render: (row: T) => React.ReactNode };
export function Table<T>({ rows, rowKey, render }: TableProps<T>) {
  return <ul>{rows.map((r) => <li key={rowKey(r)}>{render(r)}</li>)}</ul>;
}

// State, events and refs
const [selected, setSelected] = useState<Employee | null>(null);
const onChange = (e: React.ChangeEvent<HTMLInputElement>) => setQuery(e.target.value);
const inputRef = useRef<HTMLInputElement>(null);
```

### Node.js and Express

```ts
import type { Request, Response, NextFunction } from 'express';

type Params = { id: string };
type Body = CreateEmployeeInput;

export async function updateEmployee(req: Request<Params, unknown, Body>, res: Response, next: NextFunction) {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ message: 'id must be an integer' });
    const body = CreateEmployeeSchema.partial().parse(req.body);     // still validate at runtime
    const updated = await employeeService.update(id, body);
    return res.json(updated);
  } catch (err) {
    next(err);
  }
}
```

Note that `Request<Params, unknown, Body>` only *declares* the shape; the `parse` call is what makes it true.

### Angular

Angular is TypeScript-first: components, services, dependency injection and the HTTP client are all typed. `HttpClient.get<T>()` is an unchecked assertion just like `as T`. Validate responses from systems you do not control, or generate clients from OpenAPI so the types at least match the published contract. Chapter 13 covers Angular in depth.

## Errors and results — 🟡 P2

With `useUnknownInCatchVariables` (part of `strict`), the caught value is `unknown`, because JavaScript can throw anything.

```ts
try {
  await saveOrder(order);
} catch (err) {
  const message = err instanceof Error ? err.message : String(err);
  logger.error({ err, orderId: order.id }, `saveOrder failed: ${message}`);
  throw err;
}
```

For expected failures (validation, "not found", business-rule violations), many teams return a **Result type** instead of throwing, so the compiler forces callers to handle both cases:

```ts
type Result<T, E = string> = { ok: true; value: T } | { ok: false; error: E };

function reserveStock(onHand: number, requested: number): Result<number, 'INSUFFICIENT_STOCK'> {
  return requested <= onHand
    ? { ok: true, value: onHand - requested }
    : { ok: false, error: 'INSUFFICIENT_STOCK' };
}

const r = reserveStock(10, 12);
if (!r.ok) console.warn(r.error);          // error is 'INSUFFICIENT_STOCK'
else console.log(`remaining ${r.value}`);
```

Use exceptions for unexpected failures (database down, programming errors) and results for expected outcomes. Mixing the two without a rule leads to forgotten `try` blocks.

## Common mistakes and professional practice — 🔴 P1

> **Common mistake:** `const data = (await res.json()) as Employee[]`. This is a promise to the compiler that nobody checks. When the backend renames a field, the UI shows `undefined` instead of failing loudly. Validate or generate.

> **Common mistake:** silencing errors with `// @ts-ignore`. If you must suppress an error, use `// @ts-expect-error` with a reason: it fails the build once the error disappears, so stale suppressions do not accumulate.

> **Common mistake:** `any` leaking through a codebase. `any` is contagious: anything derived from it is also unchecked. Use `unknown` and narrow. Turn on ESLint's `@typescript-eslint/no-explicit-any` and the `no-unsafe-*` rules.

> **Common mistake:** optional properties everywhere (`name?: string`) "to be safe". Each one forces every consumer to handle `undefined`. Model what is really optional, and use separate types for "draft" and "saved" states instead.

**Code review checklist for TypeScript:**

- Is `strict` on, and does CI run `tsc --noEmit`?
- Are external inputs validated at runtime, not just typed?
- Are there new `any`, `as`, `!` or `@ts-ignore`? Each needs a justification.
- Are domain states modelled as discriminated unions rather than booleans and optional fields?
- Do exported functions have explicit parameter and return types?
- Are types simple enough for the rest of the team to read?

> **Professional note:** when migrating a JavaScript codebase to TypeScript, go file by file with `allowJs`, start with `strict` on for new files, and tighten older ones over time. A big-bang rewrite is rarely approved in an enterprise and is rarely necessary.

## Explain it

**30 seconds:** "TypeScript adds a static type system to JavaScript that is checked at compile time and erased at runtime. It catches whole classes of bugs, such as calling something that might be undefined, forgetting a case in a state machine, or passing the wrong shape to a function, and it makes refactoring large codebases safe. Because types are erased, data coming from outside still needs runtime validation, which is why I pair TypeScript with a schema library like Zod at API boundaries."

**60 seconds, add:** "The features I use most are discriminated unions with exhaustive switches for states, generics to keep relationships between inputs and outputs, and utility types like `Pick`, `Omit` and `Partial` to derive DTOs from entities. I keep `strict` and `noUncheckedIndexedAccess` on, avoid `any` in favour of `unknown` and narrowing, and share types between frontend and backend through a contracts package or OpenAPI code generation."

## Discussion questions

- *Why can't TypeScript check that a JSON response matches an interface?* → Types are erased at compile time; the response arrives at runtime. Only runtime validation (or trusting a generated client built from the same contract) can check it.
- *`interface` or `type`?* → Both work for object shapes; interfaces support declaration merging and `extends`, type aliases support unions and mapped types. Follow the codebase convention.
- *What does `strictNullChecks` change?* → `null` and `undefined` become separate types that must be handled explicitly, eliminating most "cannot read properties of undefined" errors.
- *When would you use `never`?* → For exhaustiveness checks and functions that never return; it is also the empty union, which is what makes `Exclude` work.
- *How do you share types between a Spring Boot backend and a React frontend?* → Publish an OpenAPI specification from the backend and generate TypeScript types or a client in the frontend build.
- *What is the difference between `as const` and `satisfies`?* → `as const` makes values readonly literals; `satisfies` checks a value against a type without widening it. They are often combined.

## Revision notes

- Types exist only at compile time; validate external data at runtime (Zod) and derive types from schemas.
- Turn on `strict`, `noUncheckedIndexedAccess` and `exactOptionalPropertyTypes`; run `tsc --noEmit` in CI.
- Narrow unions with `typeof`, `instanceof`, `in`, equality and discriminants; enforce exhaustiveness with `never`.
- Prefer `unknown` over `any`; minimise `as`, `!` and `@ts-ignore` (use `@ts-expect-error` with a reason).
- Generics link inputs to outputs; constrain them with `extends`; use `keyof` and `T[K]` for key-safe helpers.
- Utility types (`Partial`, `Pick`, `Omit`, `Record`, `ReturnType`, `Awaited`) derive DTOs and views from entities.
- Share contracts through a monorepo package or OpenAPI code generation.

## Exercises

1. **[Concept, Easy]** Explain why `const user = JSON.parse(text) as User` compiles but can still crash at runtime. Rewrite it safely in two ways: with manual narrowing and with Zod.
2. **[Build, Easy]** Write `groupBy<T, K extends PropertyKey>(items: T[], key: (item: T) => K): Record<K, T[]>` and test it with employees grouped by department ID.
3. **[Build, Medium]** Model a purchase requisition as a discriminated union with states `draft`, `submitted` (with `submittedAt`), `approved` (with `approvedBy` and `approvedAt`), and `rejected` (with `rejectedBy` and `reason`). Write `transition(req, action)` that only allows valid transitions, and make the compiler reject any unhandled state.
4. **[Build, Medium]** Write a typed `fetchJson<T>(url, schema)` that validates the response with a Zod schema, throws a typed `HttpError` on non-2xx responses, and supports a timeout through `AbortController`.
5. **[Debug, Medium]** The following compiles but sometimes crashes. Find the problem and fix it so the compiler would have caught it:
   ```ts
   const prices: Record<string, number> = { bolt: 2.5, nut: 0.8 };
   function lineTotal(item: string, qty: number) { return prices[item].toFixed(2) + ' x ' + qty; }
   lineTotal('washer', 3);
   ```
6. **[Build, Hard]** Write a type `DeepReadonly<T>` that makes nested objects and arrays readonly, and a type `Paths<T>` that produces dotted paths such as `'department.name'` for an object type. Test them with type-level assertions.
7. **[Design, Medium]** A React frontend and a Spring Boot backend are developed by different teams. Propose how types should be shared, what runs in CI, and what happens when the backend changes a field name.

<!-- SOLUTIONS -->

### Exercise 1 — Asserting versus validating

`as User` is a compile-time assertion: it tells the compiler to trust you and emits no code. At runtime, `JSON.parse` can return anything (a string, `null`, an object missing fields), so later code such as `user.email.toLowerCase()` can crash.

```ts
// (a) manual narrowing
interface User { id: number; email: string }
function isUser(x: unknown): x is User {
  return typeof x === 'object' && x !== null
    && 'id' in x && typeof x.id === 'number'
    && 'email' in x && typeof x.email === 'string';
}
const raw: unknown = JSON.parse(text);
if (!isUser(raw)) throw new Error('Invalid user payload');
const user = raw;               // User

// (b) Zod
const UserSchema = z.object({ id: z.number(), email: z.string().email() });
const user2 = UserSchema.parse(JSON.parse(text));     // throws a ZodError with details if invalid
```

Zod scales better: the schema is also the type, and error messages say exactly which field failed.

### Exercise 2 — groupBy

```ts
export function groupBy<T, K extends PropertyKey>(items: readonly T[], key: (item: T) => K): Record<K, T[]> {
  const out = {} as Record<K, T[]>;
  for (const item of items) {
    const k = key(item);
    (out[k] ??= []).push(item);
  }
  return out;
}

const byDept = groupBy(employees, (e) => e.department.id);   // Record<number, Employee[]>
```

The `as Record<K, T[]>` on the empty object is a justified assertion: the object starts empty and is filled in the loop. Modern JavaScript also has `Object.groupBy` (ES2024), which returns a partial record; check that your target runtime supports it.

### Exercise 3 — Requisition state machine

```ts
type Requisition =
  | { state: 'draft'; id: string; items: string[] }
  | { state: 'submitted'; id: string; items: string[]; submittedAt: Date }
  | { state: 'approved'; id: string; items: string[]; submittedAt: Date; approvedBy: string; approvedAt: Date }
  | { state: 'rejected'; id: string; items: string[]; submittedAt: Date; rejectedBy: string; reason: string };

type Action =
  | { type: 'submit' }
  | { type: 'approve'; by: string }
  | { type: 'reject'; by: string; reason: string };

export function transition(req: Requisition, action: Action, now = new Date()): Requisition {
  switch (req.state) {
    case 'draft':
      if (action.type === 'submit') {
        if (req.items.length === 0) throw new Error('Cannot submit an empty requisition');
        return { ...req, state: 'submitted', submittedAt: now };
      }
      break;
    case 'submitted':
      if (action.type === 'approve') return { ...req, state: 'approved', approvedBy: action.by, approvedAt: now };
      if (action.type === 'reject') return { ...req, state: 'rejected', rejectedBy: action.by, reason: action.reason };
      break;
    case 'approved':
    case 'rejected':
      break;                                   // terminal states
    default:
      return assertNever(req);
  }
  throw new Error(`Action ${action.type} is not allowed in state ${req.state}`);
}
```

Each state carries exactly the data that exists in that state, so "approved without an approver" cannot be represented. In a real system, the approver check (the approver must not be the requester, and must hold the right role) belongs here as well; Chapter 46 covers maker–checker rules.

### Exercise 4 — fetchJson with validation and timeout

```ts
import { z } from 'zod';

export class HttpError extends Error {
  constructor(public readonly status: number, public readonly body: string, url: string) {
    super(`HTTP ${status} for ${url}`);
    this.name = 'HttpError';
  }
}

export async function fetchJson<S extends z.ZodTypeAny>(
  url: string, schema: S, opts: { timeoutMs?: number; init?: RequestInit } = {},
): Promise<z.infer<S>> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts.timeoutMs ?? 10_000);
  try {
    const res = await fetch(url, { ...opts.init, signal: controller.signal });
    if (!res.ok) throw new HttpError(res.status, await res.text(), url);
    return schema.parse(await res.json());
  } finally {
    clearTimeout(timer);           // always clear, success or failure
  }
}
```

`AbortSignal.timeout(ms)` is a shorter alternative in modern runtimes, but the manual controller lets you combine a timeout with user cancellation.

### Exercise 5 — The missing key

`prices['washer']` is `undefined` at runtime, so `.toFixed` throws. With `noUncheckedIndexedAccess` enabled, `prices[item]` has type `number | undefined`, and the compiler reports the unsafe call. The fix handles the missing case explicitly:

```ts
function lineTotal(item: string, qty: number): string {
  const price = prices[item];
  if (price === undefined) throw new Error(`Unknown item: ${item}`);
  return `${price.toFixed(2)} x ${qty}`;
}
```

If the item list is fixed, a better design is a literal union for item names (`type Item = 'bolt' | 'nut'`) and `Record<Item, number>`, so unknown items cannot be passed at all.

### Exercise 6 — DeepReadonly and Paths

```ts
type DeepReadonly<T> =
  T extends (...args: any[]) => unknown ? T
  : T extends readonly (infer E)[] ? ReadonlyArray<DeepReadonly<E>>
  : T extends object ? { readonly [K in keyof T]: DeepReadonly<T[K]> }
  : T;

type Paths<T> = T extends object
  ? { [K in keyof T & string]: T[K] extends object ? K | `${K}.${Paths<T[K]>}` : K }[keyof T & string]
  : never;

// type-level tests
type Equal<A, B> = (<X>() => X extends A ? 1 : 2) extends (<X>() => X extends B ? 1 : 2) ? true : false;
type Expect<T extends true> = T;
type E = { name: string; department: { id: number; name: string } };
type _t1 = Expect<Equal<Paths<E>, 'name' | 'department' | 'department.id' | 'department.name'>>;
```

These are good exercises for reading library types. In application code, prefer simpler types unless the precision is really needed. Arrays and dates are objects too, so a production `Paths` type needs extra cases for them.

### Exercise 7 — Sharing types across teams

- The backend publishes an **OpenAPI document** generated from code (springdoc-openapi) and stores it as a versioned build artefact.
- The frontend generates types (and optionally a client) from that document in its build (`openapi-typescript` or Orval). Generated code is never edited by hand.
- **CI on the backend** fails if the OpenAPI document changes in a backward-incompatible way without a version bump (tools such as `oasdiff` detect breaking changes).
- **CI on the frontend** regenerates types and runs `tsc --noEmit`, so a renamed field becomes a compile error in every place that uses it.
- **Process:** a renamed field is a breaking change. The backend adds the new field first, keeps the old one for a deprecation period, the frontend migrates, then the old field is removed. Consumer-driven contract tests (Pact) are an option when many consumers depend on the API.
