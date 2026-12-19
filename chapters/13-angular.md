# Angular for Enterprise Frontends

> **Chapter goal:** be productive in an Angular codebase within your first weeks if your team uses it. You should be able to read and write standalone components with signals, use dependency injection and services, handle HTTP with RxJS, protect routes with guards, add interceptors, build typed forms and test all of it. The chapter also maps every concept to its React equivalent, so that what you know transfers.

## Why Angular matters in enterprises — 🟡 P2

You do not yet know whether your team uses Angular (Chapter 1). It is worth learning anyway, because Angular is common in large organisations such as banks, insurers, manufacturers and government systems, for reasons that matter to them:

- **One framework, one way.** Routing, forms, HTTP, dependency injection, testing and a CLI ship together. Two Angular teams in different buildings write similar code, so people can move between projects.
- **TypeScript first.** Angular has always been written in and for TypeScript.
- **Predictable upgrades.** A new major version arrives every six months, each supported for 18 months (6 months active, 12 months long-term support). `ng update` runs automatic code migrations.
- **Long-lived applications.** Internal business systems live for ten years or more; an opinionated structure keeps them maintainable as teams change.

> **In the enterprise:** some enterprise frontends use other frameworks that look similar. SAP's Fiori applications, for example, are built with the SAP UI5 framework rather than Angular. Dependency injection, data binding and component trees transfer to UI5, Vue and others.

## The building blocks — 🔴 P1

```mermaid
flowchart TB
    MAIN["main.ts<br/>bootstrapApplication(App, appConfig)"] --> CFG["appConfig providers<br/>router, HttpClient, interceptors"]
    CFG --> ROUTER["Router<br/>routes, guards, lazy loading"]
    ROUTER --> PAGES["Page components<br/>(one per route)"]
    PAGES --> UI["Presentational components<br/>inputs in, outputs out"]
    PAGES -->|"inject()"| SVC["Services<br/>state (signals), API calls"]
    SVC --> HTTP["HttpClient"]
    HTTP --> INT["Interceptors<br/>auth, correlation ID, errors"]
    INT --> API["Backend REST API"]
```

| Building block | What it is | React equivalent |
|---|---|---|
| Component | A TypeScript class with a template and styles | Function component |
| Template | HTML with Angular syntax, compiled ahead of time | JSX |
| Signal | A reactive value; reading it in a template subscribes to it | `useState` value |
| `input()` / `output()` | Data in from the parent, events out to the parent | Props and callback props |
| Directive | Adds behaviour to an existing element (`[appAutofocus]`) | Custom hook plus a ref |
| Pipe | A template formatting function (`date`, `currency`, custom) | A formatting function called in JSX |
| Service | An injectable class holding logic or shared state | Custom hook, module or Context value |
| Dependency injection | The framework creates services and hands them to whoever asks | Context (partially) |
| Router, guards, resolvers | Navigation, access checks and data loading | React Router |
| Interceptor | Middleware for every HTTP request and response | A fetch wrapper |
| RxJS Observable | A stream of values over time (HTTP, events, websockets) | No direct equivalent |

## Versions and project setup — 🟡 P2

At the time of writing, Angular 22 (June 2026) is the current major version. The defaults have changed a lot in recent years, so the version in `package.json` tells you which style of code to expect.

| Version | Change you will see in code |
|---|---|
| v14–v17 | Standalone components arrive (no `NgModule` needed); built-in control flow (`@if`, `@for`) and `@defer` arrive in v17 |
| v19 | Components are standalone by default |
| v20 | Signal APIs such as `linkedSignal` and `effect` are stable; the style guide drops the `Component` suffix (`stock-row.ts` with class `StockRow`) |
| v21 | New projects are **zoneless** (no Zone.js) and use **Vitest** as the default test runner; Signal Forms appear as experimental |
| v22 | **Signal Forms**, `resource` and `httpResource` are stable |

```bash
npm install -g @angular/cli
ng new plant-portal --style=css --ssr=false
cd plant-portal
ng serve                              # development server
ng generate component stock/stock-row # creates stock-row.ts, .html, .css, .spec.ts
ng test                               # unit tests
ng build                              # production build into dist/
ng update @angular/core @angular/cli  # upgrade with automatic migrations
```

> **Professional note:** much enterprise code predates these changes. Expect to see `NgModule`s, `@Input()` decorators, `*ngIf` and `*ngFor`, constructor injection, Zone.js and Karma with Jasmine. You need to read both styles, and you will often migrate one to the other with the CLI's schematics (`ng generate @angular/core:control-flow`, `ng generate @angular/core:signal-input-migration`).

## Components and templates — 🔴 P1

A component is a class decorated with `@Component`. **Signal inputs** (`input()`) receive data, **outputs** (`output()`) emit events, and **computed** signals derive values.

```ts
import { Component, computed, input, output } from '@angular/core';

export interface StockItem {
  materialId: string;
  description: string;
  qty: number;
  reorderLevel: number;
  unit: string;
}

@Component({
  // An attribute selector keeps valid table markup: <tr appStockRow ...>
  selector: 'tr[appStockRow]',
  template: `
    <td>{{ item().materialId }}</td>
    <td>{{ item().description }}</td>
    <td [class.low]="isLow()">{{ item().qty }} {{ item().unit }}</td>
    <td>
      <button type="button" [disabled]="!isLow()" (click)="reorder.emit(item().materialId)">
        Reorder
      </button>
    </td>
  `,
  styles: `.low { color: var(--danger); font-weight: 600; }`,
})
export class StockRow {
  item = input.required<StockItem>();
  reorder = output<string>();
  isLow = computed(() => this.item().qty <= this.item().reorderLevel);
}
```

```ts
import { Component, input, output } from '@angular/core';
import { StockItem, StockRow } from './stock-row';

@Component({
  selector: 'app-stock-table',
  imports: [StockRow],
  template: `
    @if (items().length > 0) {
      <table>
        <caption>Stock at {{ plant() }}</caption>
        <thead>
          <tr><th scope="col">Material</th><th scope="col">Description</th>
              <th scope="col">On hand</th><th scope="col"><span class="visually-hidden">Actions</span></th></tr>
        </thead>
        <tbody>
          @for (item of items(); track item.materialId) {
            <tr appStockRow [item]="item" (reorder)="reorderRequested.emit($event)"></tr>
          }
        </tbody>
      </table>
    } @else {
      <p>No stock records for {{ plant() }}.</p>
    }
  `,
})
export class StockTable {
  plant = input.required<string>();
  items = input<StockItem[]>([]);
  reorderRequested = output<string>();
}
```

**Template syntax in one table:**

| Syntax | Meaning | Example |
|---|---|---|
| `{{ expr }}` | Interpolation (HTML-escaped text) | `{{ po().number }}` |
| `[prop]="expr"` | Property binding: set a DOM property or component input | `[disabled]="saving()"` |
| `(event)="stmt"` | Event binding | `(click)="save()"` |
| `[(prop)]="sig"` | Two-way binding (with `model()` inputs or forms) | `[(value)]="quantity"` |
| `[class.x]`, `[style.width.px]` | Class and style bindings | `[class.low]="isLow()"` |
| `#ref` | Template reference variable | `<input #q>` then `q.value` |
| `@if` / `@else` | Conditional blocks | `@if (loading()) { … }` |
| `@for (x of xs; track x.id)` with `@empty` | Lists; `track` is required (like React's `key`) | see above |
| `@switch` / `@case` | Multi-way branch | Status badges |
| `@let` | Template-local variable | `@let total = order().total;` |
| `@defer` | Lazy-load part of a template | Heavy charts below the fold |
| `\| pipe` | Formatting | `{{ amount \| currency: 'INR' }}` |
| `<ng-content />` | Content projection | Like React's `children` |

**Lifecycle hooks** you will meet: `ngOnInit` (inputs are set; start work), `ngOnChanges` (input changed; mostly replaced by `computed`), `ngAfterViewInit` (child views exist; DOM measurements), `ngOnDestroy` (clean up; often replaced by `DestroyRef` and `takeUntilDestroyed`). Newer code uses `afterNextRender()` for code that must touch the DOM after rendering.

> **Common mistake:** a component selector such as `app-stock-row` placed inside `<tbody>` creates an invalid table (a custom element between `<tbody>` and `<td>`). It breaks layout and screen reader table navigation. Use an attribute selector on the real element, as shown above.

## Signals — 🔴 P1

**Signals** are Angular's reactive primitive. A signal holds a value; anything that reads it (a template, a `computed`, an `effect`) is recorded as a dependent and updated when the value changes. Angular knows exactly which views to refresh, instead of checking the whole component tree.

```mermaid
flowchart LR
    L["lines = signal([...])"] --> T["total = computed(...)"]
    D["discountPct = signal(0)"] --> T
    T --> V["Template {{ total() }}"]
    T --> E["effect(() => save draft)"]
```

```ts
import { signal, computed, effect, linkedSignal, untracked } from '@angular/core';

interface Line { materialId: string; qty: number; unitPricePaise: number }

const lines = signal<Line[]>([]);
const discountPct = signal(0);

// Derived values: recalculated lazily, only when a dependency changed
const totalPaise = computed(() => {
  const gross = lines().reduce((sum, l) => sum + l.qty * l.unitPricePaise, 0);
  return Math.round(gross * (1 - discountPct() / 100));
});

// Update immutably: create a new array
lines.update((ls) => [...ls, { materialId: 'BOLT-M8', qty: 100, unitPricePaise: 250 }]);
lines.set([]);

// Effects run side effects when dependencies change (rarely needed)
effect(() => {
  const count = lines().length;                   // tracked
  untracked(() => console.log('lines changed', count, discountPct()));   // read without tracking
});
```

**`linkedSignal`** is a writable signal that resets when its source changes, for example the selected plant resetting when the list of plants changes:

```ts
plants = input.required<{ code: string; name: string }[]>();
selectedPlant = linkedSignal(() => this.plants()[0]?.code ?? null);
// The user can selectedPlant.set('NGP2'); a new plants list resets it to the first plant.
```

**Rules of thumb:**

- Use `computed` for anything derivable. Do not copy one signal into another with an effect.
- Use `effect` only to synchronise with something outside Angular's reactivity: `localStorage`, a chart library, logging.
- Never mutate the value inside a signal (`lines().push(x)`): signals compare by reference, so nothing is notified. Use `update` with a new array or object.
- Signals are synchronous values; RxJS is for **events over time** (typing, websockets, retries, cancellation). They work together through `toSignal` and `toObservable`.

## Dependency injection and services — 🔴 P1

**Dependency injection** (DI) means a class declares what it needs and the framework supplies it. It is how Angular shares state and logic, and how tests replace real services with fakes.

```ts
import { Injectable, InjectionToken, inject, signal, computed } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';

export interface Employee { id: number; name: string; departmentId: number }
export interface Page<T> { items: T[]; total: number }

// Configuration through a typed injection token
export interface AppConfig { apiBaseUrl: string; plantCode: string }
export const APP_CONFIG = new InjectionToken<AppConfig>('APP_CONFIG');

@Injectable({ providedIn: 'root' })        // one shared instance for the whole app
export class EmployeeApi {
  private http = inject(HttpClient);
  private config = inject(APP_CONFIG);

  list(filter: { departmentId?: number; page: number }) {
    let params = new HttpParams().set('page', filter.page);
    if (filter.departmentId !== undefined) params = params.set('departmentId', filter.departmentId);
    return this.http.get<Page<Employee>>(`${this.config.apiBaseUrl}/employees`, { params });
  }
}

// A small store: state in private signals, read-only views, methods for changes
interface DraftLine { materialId: string; qty: number }

@Injectable({ providedIn: 'root' })
export class RequisitionDraftStore {
  private readonly _lines = signal<DraftLine[]>([]);
  readonly lines = this._lines.asReadonly();
  readonly count = computed(() => this._lines().length);

  add(line: DraftLine) {
    this._lines.update((ls) => [...ls.filter((l) => l.materialId !== line.materialId), line]);
  }
  remove(materialId: string) {
    this._lines.update((ls) => ls.filter((l) => l.materialId !== materialId));
  }
}
```

**Injector hierarchy.** `providedIn: 'root'` gives one application-wide instance. Listing a service in a component's `providers: [...]` gives each instance of that component its own copy, which is useful for per-screen state such as a wizard. Route-level `providers` scope a service to a lazy-loaded feature.

```ts
// app.config.ts: application-wide providers
import { ApplicationConfig, provideBrowserGlobalErrorListeners } from '@angular/core';
import { provideRouter, withComponentInputBinding } from '@angular/router';
import { provideHttpClient, withFetch, withInterceptors } from '@angular/common/http';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideRouter(routes, withComponentInputBinding()),   // route params bind to inputs
    provideHttpClient(withFetch(), withInterceptors([correlationIdInterceptor, errorInterceptor])),
    { provide: APP_CONFIG, useValue: { apiBaseUrl: '/api', plantCode: 'NGP1' } },
  ],
};

// main.ts
// bootstrapApplication(App, appConfig).catch((err) => console.error(err));
```

> **Common mistake:** putting business rules and HTTP calls in components. Components should handle presentation and user events; services hold logic, state and API calls. That separation keeps components small and makes logic testable without rendering anything.

## Change detection: Zone.js, OnPush and zoneless — 🟡 P2

**Change detection** is how Angular decides to re-render. Older applications load **Zone.js**, which patches every browser async API (`setTimeout`, events, `fetch`) so Angular knows "something might have changed" and checks the component tree. It works automatically, but checks far more than necessary.

| Strategy | How it decides to update | Where you see it |
|---|---|---|
| Default with Zone.js | After every async event, check the whole tree | Older applications |
| `OnPush` with Zone.js | Check a component only when its inputs change (by reference), its events fire or the `async` pipe emits | Performance-conscious older code |
| **Zoneless** with signals | Update exactly the views whose signals changed | Default for new projects since v21 |

Practical consequences in zoneless code: state that the template reads must be a signal (or come through the `async` pipe). Changing a plain class field in a `setTimeout` will not update the screen. This is a common bug when moving code from a Zone.js application.

## HTTP and RxJS — 🔴 P1

`HttpClient` returns **Observables** from the RxJS library. An Observable is a lazy stream: nothing happens until someone subscribes, and it can emit many values over time and be cancelled.

| | Promise | Observable |
|---|---|---|
| Values | One | Zero, one or many |
| Starts | Immediately when created | When subscribed (lazy) |
| Cancellation | Not built in (needs `AbortController`) | `unsubscribe()` cancels, including the HTTP request |
| Composition | `then`, `async`/`await` | Operators: `map`, `filter`, `switchMap`, `retry`, `debounceTime`… |
| Typical use | One-off async results | Events, streams, typeahead, websockets, polling |

**Flattening operators** decide what happens when a new value arrives while the previous inner request is still running. This is the most important RxJS topic in practice and in interviews.

| Operator | Behaviour | Use it for |
|---|---|---|
| `switchMap` | Cancel the previous inner request and switch to the new one | Typeahead search; loading data for the current route parameter |
| `concatMap` | Queue: run one at a time, in order | Saving changes in sequence (autosave), ordered writes |
| `mergeMap` | Run all concurrently (optionally with a limit) | Independent parallel requests |
| `exhaustMap` | Ignore new values while one is running | Submit buttons, login, "Refresh" |

```mermaid
flowchart LR
    I["valueChanges: 'b' 'bo' 'bol' 'bolt'"] --> DB["debounceTime(300)"]
    DB --> DC["distinctUntilChanged()"]
    DC --> SM["switchMap(q => api.search(q))<br/>cancels stale requests"]
    SM --> R["results signal → template"]
```

```ts
import { Component, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { catchError, debounceTime, distinctUntilChanged, finalize, map, of, switchMap } from 'rxjs';

@Component({
  selector: 'app-material-search',
  imports: [ReactiveFormsModule],
  template: `
    <label for="q">Search materials</label>
    <input id="q" [formControl]="query" autocomplete="off" />
    @if (loading()) { <p role="status">Searching…</p> }
    <ul>
      @for (m of results(); track m.id) { <li>{{ m.code }}: {{ m.description }}</li> }
    </ul>
  `,
})
export class MaterialSearch {
  private api = inject(MaterialApi);
  query = new FormControl('', { nonNullable: true });
  loading = signal(false);

  results = toSignal(
    this.query.valueChanges.pipe(
      map((q) => q.trim()),
      debounceTime(300),                 // wait until typing pauses
      distinctUntilChanged(),            // skip if the text did not change
      switchMap((q) => {
        if (q.length < 2) return of([] as Material[]);
        this.loading.set(true);
        return this.api.search(q).pipe(
          catchError(() => of([] as Material[])),   // keep the stream alive after an error
          finalize(() => this.loading.set(false)),
        );
      }),
    ),
    { initialValue: [] as Material[] },
  );
}
```

`catchError` sits **inside** `switchMap`. If it were outside, the first failed request would end the whole stream, and the search box would silently stop working.

**Subjects** are Observables you can push values into: `Subject` (no initial value), `BehaviorSubject` (has a current value; common for state in older services), and `ReplaySubject(n)` (replays the last *n* values to new subscribers). New code usually uses signals for state.

**Avoiding leaks.** Every manual `subscribe` needs an end. In order of preference: the `async` pipe or `toSignal` (Angular unsubscribes for you); `takeUntilDestroyed()` in an injection context; `take(1)` for one value. HTTP observables complete after one response, but unsubscribing on destroy still cancels a slow request the user no longer needs.

```ts
import { DestroyRef, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { interval, switchMap } from 'rxjs';

// inside a component class
private destroyRef = inject(DestroyRef);
ngOnInit() {
  interval(10_000)
    .pipe(switchMap(() => this.api.statuses()), takeUntilDestroyed(this.destroyRef))
    .subscribe((statuses) => this.statuses.set(statuses));
}
```

## `resource` and `httpResource` — 🟡 P2

Since v22, `resource` and `httpResource` are stable. They load async data **into signals**, re-fetching automatically when the signals they read change. For simple "load this record for the current ID" cases, they replace hand-written RxJS.

```ts
import { Component, input } from '@angular/core';
import { httpResource } from '@angular/common/http';

@Component({
  selector: 'app-employee-detail',
  template: `
    @if (employee.isLoading()) {
      <p role="status">Loading…</p>
    } @else if (employee.error()) {
      <p role="alert">Could not load the employee. <button (click)="employee.reload()">Retry</button></p>
    } @else if (employee.hasValue()) {
      <h2>{{ employee.value().name }}</h2>
    }
  `,
})
export class EmployeeDetail {
  id = input.required<string>();                     // bound from the route ':id' parameter
  employee = httpResource<Employee>(() => `/api/employees/${this.id()}`);
}
```

When `id` changes, the previous request is cancelled and a new one starts. For mutations (POST, PUT), keep using `HttpClient` methods.

## Routing, lazy loading and guards — 🔴 P1

```ts
import { Routes } from '@angular/router';

export const routes: Routes = [
  { path: 'login', loadComponent: () => import('./auth/login').then((m) => m.Login) },
  {
    path: '',
    canActivate: [authGuard],                      // everything below needs a session
    children: [
      { path: 'dashboard', loadComponent: () => import('./dashboard/dashboard').then((m) => m.Dashboard) },
      { path: 'employees/:id', loadComponent: () => import('./employees/employee-detail').then((m) => m.EmployeeDetail) },
      {
        path: 'purchase-orders',
        loadChildren: () => import('./purchase-orders/po.routes').then((m) => m.PO_ROUTES),   // lazy feature
      },
      {
        path: 'purchase-orders/:id/approve',
        canActivate: [permissionGuard('po:approve')],
        canDeactivate: [unsavedChangesGuard],
        loadComponent: () => import('./purchase-orders/approve-po').then((m) => m.ApprovePo),
      },
      { path: '', pathMatch: 'full', redirectTo: 'dashboard' },
    ],
  },
  { path: '**', loadComponent: () => import('./shared/not-found').then((m) => m.NotFound) },
];
```

**Guards** are functions that decide whether navigation may continue. They return `true`, `false`, or a `UrlTree` to redirect.

```ts
import { inject } from '@angular/core';
import { CanActivateFn, CanDeactivateFn, Router } from '@angular/router';

export const authGuard: CanActivateFn = (_route, state) => {
  const auth = inject(AuthService);
  return auth.isLoggedIn()
    ? true
    : inject(Router).createUrlTree(['/login'], { queryParams: { returnTo: state.url } });
};

// A guard factory: one function, many permissions
export function permissionGuard(permission: string): CanActivateFn {
  return () => inject(AuthService).hasPermission(permission) || inject(Router).createUrlTree(['/forbidden']);
}

export interface HasUnsavedChanges { hasUnsavedChanges(): boolean }
export const unsavedChangesGuard: CanDeactivateFn<HasUnsavedChanges> = (component) =>
  !component.hasUnsavedChanges() || confirm('You have unsaved changes. Leave this page?');
```

| Guard | Runs when | Typical use |
|---|---|---|
| `canActivate` | Before entering a route | Login and permission checks |
| `canActivateChild` | Before entering any child route | Section-wide checks |
| `canMatch` | While matching routes; a `false` result tries the next route | Role-specific variants, feature flags; also prevents downloading lazy code |
| `canDeactivate` | Before leaving a route | Unsaved changes |
| `resolve` | Before activation, to fetch data | Load a record before showing the page (use sparingly; it delays navigation) |

> **Security:** guards are user experience, not security. The JavaScript runs on the user's machine and can be modified. Every API endpoint must check authentication and permissions on the server (Chapter 26).

## Interceptors — 🔴 P1

**Interceptors** wrap every request made through `HttpClient`, which makes them the place for cross-cutting concerns: authentication headers, correlation IDs, error handling, retries and logging. Modern Angular uses plain functions.

```ts
import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { Router } from '@angular/router';
import { catchError, retry, throwError, timer } from 'rxjs';

// 1. Correlation ID: lets support staff find this request in backend logs (Chapter 37)
export const correlationIdInterceptor: HttpInterceptorFn = (req, next) =>
  next(req.clone({ setHeaders: { 'X-Correlation-Id': crypto.randomUUID() } }));

// 2. Retry idempotent requests on transient failures, with exponential backoff
const TRANSIENT = new Set([0, 502, 503, 504]);
export const retryInterceptor: HttpInterceptorFn = (req, next) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') return next(req);   // never blindly retry writes
  return next(req).pipe(
    retry({
      count: 2,
      delay: (err: unknown, attempt: number) =>
        err instanceof HttpErrorResponse && TRANSIENT.has(err.status)
          ? timer(300 * 2 ** attempt)
          : throwError(() => err),
    }),
  );
};

// 3. Central error handling
export const errorInterceptor: HttpInterceptorFn = (req, next) => {
  const router = inject(Router);
  const notify = inject(NotificationService);
  return next(req).pipe(
    catchError((err: unknown) => {
      if (err instanceof HttpErrorResponse) {
        if (err.status === 401) {
          router.navigate(['/login'], { queryParams: { returnTo: router.url } });
        } else if (err.status === 403) {
          notify.error('You do not have permission for this action.');
        } else if (err.status >= 500 || err.status === 0) {
          notify.error('The service is unavailable. Please try again.');
        }
      }
      return throwError(() => err);        // let the caller react as well
    }),
  );
};
```

Interceptors run **in the order listed** for the request and in **reverse order** for the response. Register them as `withInterceptors([correlationIdInterceptor, retryInterceptor, errorInterceptor])`.

> **In the enterprise:** with cookie-based sessions (the BFF pattern from Chapter 12), `HttpClient` has built-in CSRF protection. It reads a cookie named `XSRF-TOKEN` and sends its value in an `X-XSRF-TOKEN` header on state-changing requests to the same origin. These names match Spring Security's cookie-based CSRF defaults. Use `withXsrfConfiguration({ cookieName, headerName })` if your backend uses other names.

## Forms — 🔴 P1

Angular has three form approaches. Most existing enterprise code uses reactive forms; new code on v22 and later can use Signal Forms.

| Approach | Model | Use for |
|---|---|---|
| Template-driven (`ngModel`) | Logic in the template | Very small, simple forms |
| **Reactive forms** (`FormGroup`, `FormControl`) | Explicit form model in the class, typed since v14, Observables for changes | Complex and dynamic forms; most existing enterprise code |
| **Signal Forms** (`form()`, `[formField]`) | Your data model is a signal; validation is declared in a schema | New code on v22+ |

**Typed reactive form with a cross-field validator:**

```ts
import { Component, inject } from '@angular/core';
import { AbstractControl, NonNullableFormBuilder, ReactiveFormsModule, ValidationErrors, ValidatorFn, Validators } from '@angular/forms';

export const urgentNeedsJustification: ValidatorFn = (group: AbstractControl): ValidationErrors | null => {
  const urgency = group.get('urgency')?.value;
  const justification = String(group.get('justification')?.value ?? '').trim();
  return urgency === 'urgent' && justification.length < 10 ? { justificationRequired: true } : null;
};

@Component({
  selector: 'app-requisition-form',
  imports: [ReactiveFormsModule],
  template: `
    <form [formGroup]="form" (ngSubmit)="submit()" novalidate>
      <label for="material">Material</label>
      <input id="material" formControlName="materialId" />
      @if (form.controls.materialId.touched && form.controls.materialId.hasError('required')) {
        <p class="error" id="material-error">Choose a material.</p>
      }

      <label for="qty">Quantity</label>
      <input id="qty" type="number" formControlName="quantity" />

      <label for="urgency">Urgency</label>
      <select id="urgency" formControlName="urgency">
        <option value="normal">Normal</option>
        <option value="urgent">Urgent</option>
      </select>

      <label for="why">Justification</label>
      <textarea id="why" formControlName="justification"></textarea>
      @if (form.touched && form.hasError('justificationRequired')) {
        <p class="error">Urgent requests need a justification of at least 10 characters.</p>
      }
      <button type="submit">Submit</button>
    </form>
  `,
})
export class RequisitionForm {
  private fb = inject(NonNullableFormBuilder);

  form = this.fb.group(
    {
      materialId: ['', Validators.required],
      quantity: [1, [Validators.required, Validators.min(1)]],
      urgency: this.fb.control<'normal' | 'urgent'>('normal'),
      justification: [''],
    },
    { validators: urgentNeedsJustification },
  );

  submit() {
    if (this.form.invalid) {
      this.form.markAllAsTouched();          // reveal all errors
      return;
    }
    const value = this.form.getRawValue();   // fully typed: { materialId: string; quantity: number; ... }
    console.log('submitting', value);
  }
}
```

**The same form with Signal Forms (v22 and later):**

```ts
import { Component, signal } from '@angular/core';
import { form, FormField, min, required, submit } from '@angular/forms/signals';

interface RequisitionDraft {
  materialId: string;
  quantity: number;
  urgency: 'normal' | 'urgent';
  justification: string;
}

@Component({
  selector: 'app-requisition-signal-form',
  imports: [FormField],
  template: `
    <form (submit)="onSubmit($event)" novalidate>
      <label>Material <input [formField]="reqForm.materialId" /></label>
      <label>Quantity <input type="number" [formField]="reqForm.quantity" /></label>
      <label>Urgency
        <select [formField]="reqForm.urgency">
          <option value="normal">Normal</option><option value="urgent">Urgent</option>
        </select>
      </label>
      <label>Justification <textarea [formField]="reqForm.justification"></textarea></label>
      @if (reqForm.justification().touched()) {
        @for (e of reqForm.justification().errors(); track e.kind) { <p class="error">{{ e.message }}</p> }
      }
      <button type="submit" [disabled]="reqForm().submitting()">Submit</button>
    </form>
  `,
})
export class RequisitionSignalForm {
  model = signal<RequisitionDraft>({ materialId: '', quantity: 1, urgency: 'normal', justification: '' });

  reqForm = form(this.model, (r) => {
    required(r.materialId, { message: 'Choose a material' });
    min(r.quantity, 1, { message: 'Quantity must be at least 1' });
    required(r.justification, {
      when: ({ valueOf }) => valueOf(r.urgency) === 'urgent',
      message: 'Urgent requests need a justification',
    });
  });

  async onSubmit(event: Event) {
    event.preventDefault();
    await submit(this.reqForm, async (f) => {
      console.log('submitting', f().value());   // call the API here; return server errors, if any
      return undefined;
    });
  }
}
```

The form tree mirrors the model: `reqForm.quantity` is the quantity field, and calling it (`reqForm.quantity()`) gives its state (`value`, `valid`, `errors`, `touched`). The model signal is the single source of truth.

## State management — 🟡 P2

| Option | Description | Choose when |
|---|---|---|
| Component signals | State local to one component | Default for UI state |
| Service with signals | The `RequisitionDraftStore` pattern above | Shared state for a feature; most applications need nothing more |
| NgRx SignalStore | A structured, signal-based store library | Larger features wanting conventions for state, computed values and methods |
| NgRx Store | Redux pattern with actions, reducers, effects and selectors | Large applications with complex event flows; common in older enterprise code |

Server data follows the same advice as in React (Chapter 12): load it through services, `httpResource` or a query library, and do not copy it into a global store unless you need offline support or complex client-side manipulation.

## Testing Angular code — 🔴 P1

Angular tests use **TestBed**, which builds a small injector and compiles components for testing. Since v21, new projects run unit tests with **Vitest**; older projects use Karma with Jasmine or Jest. The test code looks almost the same in all three.

```ts
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';

describe('EmployeeApi', () => {
  let api: EmployeeApi;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),                     // replaces the real backend
        { provide: APP_CONFIG, useValue: { apiBaseUrl: '/api', plantCode: 'TEST' } },
      ],
    });
    api = TestBed.inject(EmployeeApi);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());                        // fail on unexpected requests

  it('requests one department page', () => {
    let page: Page<Employee> | undefined;
    api.list({ departmentId: 7, page: 2 }).subscribe((p) => (page = p));

    const req = http.expectOne((r) => r.url === '/api/employees');
    expect(req.request.method).toBe('GET');
    expect(req.request.params.get('departmentId')).toBe('7');
    expect(req.request.params.get('page')).toBe('2');
    req.flush({ items: [{ id: 1, name: 'Asha Rao', departmentId: 7 }], total: 1 });

    expect(page?.total).toBe(1);
  });
});
```

```ts
import { TestBed } from '@angular/core/testing';

describe('StockRow', () => {
  it('marks low stock and emits a reorder request', async () => {
    const fixture = TestBed.createComponent(StockRow);
    fixture.componentRef.setInput('item', {
      materialId: 'BOLT-M8', description: 'Hex bolt M8', qty: 5, reorderLevel: 10, unit: 'pcs',
    });
    await fixture.whenStable();

    const host: HTMLElement = fixture.nativeElement;
    expect(host.querySelectorAll('td')[2].classList).toContain('low');

    let emitted: string | undefined;
    fixture.componentInstance.reorder.subscribe((id) => (emitted = id));
    host.querySelector('button')!.click();
    expect(emitted).toBe('BOLT-M8');
  });
});
```

For user-centred tests in the style of Chapter 12, **Angular Testing Library** offers the same `screen.getByRole` API as React Testing Library. Angular Material components ship **component harnesses**, test APIs that hide their internal DOM. End-to-end tests (Playwright) are framework-independent (Chapter 29).

## Project structure — 🟡 P2

```text
src/app/
├── core/                    # app-wide singletons: auth, interceptors, error handler, layout
│   ├── auth/                # auth.service.ts, auth.guard.ts, permission.guard.ts
│   └── http/                # correlation-id.interceptor.ts, error.interceptor.ts
├── shared/                  # reusable UI: components, directives, pipes (no feature logic)
├── features/
│   ├── employees/
│   │   ├── employee-api.ts
│   │   ├── employee-list.ts / .html / .css / .spec.ts
│   │   └── employees.routes.ts
│   └── purchase-orders/
├── app.config.ts            # providers
├── app.routes.ts            # top-level routes with lazy feature routes
└── app.ts                   # root component
```

The rules match the React layout in Chapter 12: organise by feature, lazy-load features through routes, keep `shared` free of business logic, and do not import one feature's internals from another.

## Performance and security — 🟡 P2

**Performance:**

- Lazy-load features with `loadComponent` and `loadChildren`. Use `@defer (on viewport)` for heavy widgets such as charts.
- Always `track` by a stable ID in `@for`.
- Prefer signals and `computed` over methods called in templates; with Zone.js, use `OnPush`.
- Watch the bundle budgets in `angular.json`; the build fails or warns when bundles grow past them.

```html
@defer (on viewport) {
  <app-production-trend [line]="lineId()" />
} @placeholder {
  <div class="chart-skeleton" aria-hidden="true"></div>
} @loading (minimum 300ms) {
  <p role="status">Loading chart…</p>
}
```

**Security:**

- Interpolation and property bindings are escaped and sanitised automatically. `[innerHTML]` is sanitised: scripts and dangerous attributes are removed.
- `DomSanitizer.bypassSecurityTrustHtml()` and similar functions switch that protection off. Treat any use in a code review as a security finding that needs a justification.
- Never build templates or URLs from user input. Use the built-in XSRF support with cookie sessions, and a Content Security Policy (Angular supports nonces through `ngCspNonce`).

## Angular versus React — 🔴 P1

| Aspect | Angular | React |
|---|---|---|
| Scope | Complete framework: router, forms, HTTP, DI, testing, CLI | UI library; the team chooses router, data fetching and forms libraries |
| Language | TypeScript | JavaScript or TypeScript |
| Views | HTML templates compiled ahead of time | JSX |
| Reactivity | Signals, plus RxJS for streams | State updates trigger re-renders; hooks |
| Shared logic | Services and dependency injection | Custom hooks and Context |
| Consistency between teams | Very high | Varies with library choices |
| Learning curve | Steeper at first (DI, RxJS, decorators) | Gentler at first; harder ecosystem decisions later |
| Upgrades | `ng update` with migrations every six months | Library by library |

**Translating what you know from React:**

| React | Angular |
|---|---|
| Props, callback props | `input()`, `output()` |
| `children` | `<ng-content />` |
| `useState` | `signal()` |
| `useMemo` | `computed()` |
| `useEffect` (syncing with outside systems) | `effect()`, `afterNextRender()`, `DestroyRef` |
| Context | An injected service |
| Conditional `&&` and `.map()` with `key` | `@if`, and `@for` with `track` |
| React Router loaders and protected routes | Resolvers and guards |
| TanStack Query | `httpResource`, services with RxJS, or TanStack Query for Angular |
| React Hook Form with Zod | Reactive Forms or Signal Forms (which can validate with a Zod schema through `validateStandardSchema`) |
| React Testing Library | TestBed, Angular Testing Library |

## Common mistakes and professional practice — 🔴 P1

> **Common mistake:** nested subscriptions: `this.route.params.subscribe(p => this.api.load(p.id).subscribe(...))`. Inner requests are never cancelled and can arrive out of order. Use `switchMap`, `toSignal`, or a route-bound input with `httpResource`.

> **Common mistake:** `catchError` placed after `switchMap` in a long-lived stream. The first error completes the stream, and the feature silently stops working. Catch errors inside the inner Observable.

> **Common mistake:** mutating signal contents (`this.items().push(x)`) or plain fields in zoneless code. The screen does not update. Use `update` with new arrays and objects.

> **Common mistake:** using `effect` to copy one signal into another. Use `computed`, or `linkedSignal` if the derived value must also be writable.

> **Common mistake:** a `SharedModule` (or shared folder) that imports everything. It makes every feature depend on everything. With standalone components, import exactly what each component uses.

**Code review checklist for Angular:**

- Are subscriptions ended (`async` pipe, `toSignal`, `takeUntilDestroyed`)? Any nested `subscribe`?
- Is the right flattening operator used, with `catchError` inside it?
- Does every `@for` track by a stable ID?
- Are components thin, with logic and HTTP in services?
- Are forms typed, with validation messages connected to their fields for accessibility?
- Do guards have matching server-side authorisation?
- Any `bypassSecurityTrust*` or `any`?

## Explain it

**30 seconds:** "Angular is a complete, TypeScript-first framework: components with HTML templates, dependency injection for services, a router with guards, HttpClient with interceptors, and built-in forms and testing. Modern Angular uses standalone components and signals for reactivity, which lets it update exactly the views that changed without Zone.js. RxJS handles streams of events such as typeahead search, where operators like `switchMap` cancel stale requests."

**60 seconds, add:** "In an enterprise app I keep components thin and put logic in injectable services, use functional interceptors for correlation IDs, retries of idempotent requests and central error handling, and protect routes with guards, while remembering the backend must enforce the same permissions. For forms I use typed reactive forms or, on Angular 22, Signal Forms, with cross-field validators for business rules. I test services with HttpTestingController and components through TestBed."

## Discussion questions

- *Observable or Promise?* → Observables are lazy, can emit many values and can be cancelled; Promises are eager and settle once. HttpClient uses Observables so requests can be cancelled and composed.
- *`switchMap` versus `mergeMap` versus `concatMap` versus `exhaustMap`?* → Cancel previous; run all in parallel; queue in order; ignore new while busy. Typeahead, parallel loads, ordered saves, submit buttons.
- *What does zoneless change?* → Angular no longer re-checks after every async event; it updates views when signals they read change. State the template reads must be signals or come through the `async` pipe.
- *Signals or RxJS?* → Signals for state and derived values; RxJS for events over time, cancellation, retries and complex async coordination. Bridge them with `toSignal` and `toObservable`.
- *How do you share state between sibling components?* → A service (often feature-scoped) with private writable signals and public read-only signals, or a store library for larger features.
- *Why are guards not security?* → They run in the browser and can be bypassed; they only improve navigation. Authorisation must be enforced by the API.

## Revision notes

- Standalone components: `input()`, `output()`, `computed()`; built-in control flow `@if`, `@for` (with `track`), `@switch`, `@defer`.
- Signals: `signal`, `computed`, `effect` (rarely), `linkedSignal`; never mutate signal contents.
- DI: `inject()`, `providedIn: 'root'`, component- or route-level providers for scoped state, `InjectionToken` for configuration.
- HttpClient returns Observables. Use `switchMap` for latest-wins, `concatMap` for ordered, `mergeMap` for parallel, `exhaustMap` for ignore-while-busy. `catchError` belongs inside the flattening operator.
- `resource` and `httpResource` (stable in v22) load data into signals and refetch when inputs change.
- Functional guards (`canActivate`, `canMatch`, `canDeactivate`) and interceptors; the server still enforces authorisation.
- Forms: typed reactive forms with cross-field validators; Signal Forms on v22 and later.
- Testing: TestBed, `provideHttpClientTesting` with `HttpTestingController`, `componentRef.setInput`, `whenStable`; Vitest by default since v21.

## Exercises

1. **[Build, Easy]** Modernise this legacy component to signal inputs and outputs, `computed` and built-in control flow:
   ```ts
   @Component({
     selector: 'app-order-lines',
     template: `
       <p *ngIf="lines.length === 0">No lines</p>
       <ul><li *ngFor="let l of lines; trackBy: trackById">{{ l.materialId }} × {{ l.qty }}</li></ul>
       <p>Total quantity: {{ totalQty() }}</p>
       <button (click)="clear.emit()">Clear</button>`,
   })
   export class OrderLinesComponent {
     @Input() lines: { id: number; materialId: string; qty: number }[] = [];
     @Output() clear = new EventEmitter<void>();
     totalQty() { return this.lines.reduce((s, l) => s + l.qty, 0); }
     trackById(_: number, l: { id: number }) { return l.id; }
   }
   ```
2. **[Concept, Medium]** Choose a flattening operator for each scenario and explain what goes wrong with the wrong choice: (a) a supplier typeahead; (b) autosaving a form every time it changes; (c) a "Post goods receipt" button that users double-click; (d) loading stock levels for 30 selected materials, at most 4 requests at a time.
3. **[Build, Medium]** Write an interceptor that adds an `Idempotency-Key` header (a UUID) to every `POST` to `/api/payments` and `/api/goods-receipts`, and explain why this pairs with the retry interceptor in this chapter, which deliberately does not retry `POST`.
4. **[Build, Medium]** A purchase-order edit page must not be left with unsaved changes, and only users with `po:edit` may open it. Write the route configuration and the guards, and list what the backend must still check.
5. **[Build, Medium]** Extend the reactive requisition form: the quantity must not exceed the selected material's `maxOrderQty`, which is loaded from the server when the material changes. Show the validator and how the form reacts to material changes.
6. **[Debug, Medium]** Find the two bugs:
   ```ts
   export class MachineBoard implements OnInit {
     private api = inject(MachineApi);
     statuses = signal<MachineStatus[]>([]);
     ngOnInit() {
       interval(5000).pipe(switchMap(() => this.api.statuses())).subscribe((latest) => {
         for (const s of latest) this.statuses().push(s);
       });
     }
   }
   ```
7. **[Test, Medium]** Write tests for `EmployeeApi.list` covering: no `departmentId` parameter when it is undefined; and a `500` response propagated as an error to the subscriber.

<!-- SOLUTIONS -->

### Exercise 1 — Modernised component

```ts
import { Component, computed, input, output } from '@angular/core';

interface OrderLine { id: number; materialId: string; qty: number }

@Component({
  selector: 'app-order-lines',
  template: `
    @if (lines().length === 0) {
      <p>No lines</p>
    } @else {
      <ul>
        @for (l of lines(); track l.id) { <li>{{ l.materialId }} × {{ l.qty }}</li> }
      </ul>
    }
    <p>Total quantity: {{ totalQty() }}</p>
    <button type="button" (click)="clear.emit()">Clear</button>
  `,
})
export class OrderLines {
  lines = input<OrderLine[]>([]);
  clear = output<void>();
  totalQty = computed(() => this.lines().reduce((s, l) => s + l.qty, 0));
}
```

`computed` caches the total and recalculates only when `lines` changes, whereas the old method ran on every change detection pass. `track l.id` replaces the `trackBy` function. The CLI can do most of this automatically with the control-flow and signal-input migrations, but you should be able to review its output.

### Exercise 2 — Choosing flattening operators

| Scenario | Operator | What goes wrong with the wrong one |
|---|---|---|
| (a) Supplier typeahead | `switchMap` | `mergeMap` lets an older, slower response arrive last and overwrite newer results: the list shows results for "bo" while the box says "bolt" |
| (b) Autosave on change | `concatMap` | `switchMap` cancels in-flight saves (data may be lost or half-applied); `mergeMap` can complete saves out of order, so an older version overwrites a newer one |
| (c) "Post goods receipt" button | `exhaustMap` (and disable the button, and use an idempotency key) | `mergeMap` or `concatMap` post the receipt twice and double the stock |
| (d) 30 materials, at most 4 at a time | `mergeMap(fn, 4)`, with `toArray()` if all results are needed together | `concatMap` is needlessly slow; unlimited `mergeMap` sends 30 requests at once and may trip rate limits |

### Exercise 3 — Idempotency-key interceptor

```ts
const IDEMPOTENT_POSTS = [/^\/api\/payments(\/|$)/, /^\/api\/goods-receipts(\/|$)/];

export const idempotencyKeyInterceptor: HttpInterceptorFn = (req, next) => {
  const path = new URL(req.url, location.origin).pathname;
  if (req.method !== 'POST' || !IDEMPOTENT_POSTS.some((re) => re.test(path)) || req.headers.has('Idempotency-Key')) {
    return next(req);
  }
  return next(req.clone({ setHeaders: { 'Idempotency-Key': crypto.randomUUID() } }));
};
```

A `POST` is not safe to retry blindly: if the first attempt reached the server but the response was lost, a retry creates a second payment or receipt. With an idempotency key, the server stores the result of the first request under that key and returns the same result for a repeat, so the client may safely retry. For true safety, the key must be created **once per user action** and reused for every retry of that action. Generating it in an interceptor works only if this interceptor is registered **before** any interceptor that retries, so that retries resend the already-cloned request. If a retry re-runs this interceptor, each attempt gets a new key and the protection is lost. A stricter design creates the key in the component when the user clicks and passes it in, so even a manual "Try again" reuses it. Chapter 25 covers the server side.

### Exercise 4 — Guarded edit route

```ts
{
  path: 'purchase-orders/:id/edit',
  canActivate: [authGuard, permissionGuard('po:edit')],
  canDeactivate: [unsavedChangesGuard],
  loadComponent: () => import('./purchase-orders/po-edit').then((m) => m.PoEdit),
}

// PoEdit implements HasUnsavedChanges
export class PoEdit implements HasUnsavedChanges {
  form = inject(NonNullableFormBuilder).group({ /* … */ });
  private saved = false;
  hasUnsavedChanges() { return this.form.dirty && !this.saved; }
}
```

Also handle the browser closing or reloading the tab, which guards do not see: listen to `beforeunload` while the form is dirty.

**The backend must still check:** that the user is authenticated; that they have `po:edit` **for this purchase order** (for example, the same plant or purchasing group: object-level authorisation); that the purchase order is still in an editable state (not already approved); and that nobody else changed it in the meantime (optimistic locking with a version number or `ETag`, Chapter 24). It must also validate every field again.

### Exercise 5 — Validator that depends on server data

```ts
interface MaterialInfo { id: string; maxOrderQty: number }

export function maxOrderQty(limit: () => number | null): ValidatorFn {
  return (control) => {
    const max = limit();
    return max !== null && Number(control.value) > max ? { maxOrderQty: { max } } : null;
  };
}

export class RequisitionForm {
  private fb = inject(NonNullableFormBuilder);
  private materials = inject(MaterialApi);
  private material = signal<MaterialInfo | null>(null);

  form = this.fb.group({
    materialId: ['', Validators.required],
    quantity: [1, [Validators.required, Validators.min(1), maxOrderQty(() => this.material()?.maxOrderQty ?? null)]],
  });

  constructor() {
    this.form.controls.materialId.valueChanges
      .pipe(
        debounceTime(200),
        distinctUntilChanged(),
        switchMap((id) => (id ? this.materials.get(id).pipe(catchError(() => of(null))) : of(null))),
        takeUntilDestroyed(),
      )
      .subscribe((m) => {
        this.material.set(m);
        this.form.controls.quantity.updateValueAndValidity();   // re-run with the new limit
      });
  }
}
```

The template shows `form.controls.quantity.getError('maxOrderQty')?.max`. The server must enforce the same limit, because the client check is only a convenience. In Signal Forms, the same rule is `max(r.quantity, () => material()?.maxOrderQty ?? undefined)`, since the limit argument accepts a function.

### Exercise 6 — Leak and mutation

1. **Leak:** the subscription never ends. After the user leaves the page, polling continues every 5 seconds, and each visit adds another poller. Fix with `takeUntilDestroyed(this.destroyRef)` or, better, `toSignal`.
2. **Mutation:** `this.statuses().push(s)` mutates the array inside the signal, so no view updates in zoneless mode. It also appends forever instead of replacing the list.

```ts
export class MachineBoard {
  private api = inject(MachineApi);
  statuses = toSignal(
    timer(0, 5000).pipe(switchMap(() => this.api.statuses().pipe(catchError(() => of(null))))),
    { initialValue: null },
  );
}
```

`timer(0, 5000)` loads immediately instead of waiting 5 seconds. Catching errors inside `switchMap` keeps polling alive after a failed request; the template can show "last update failed" when the value is `null`. For a real plant dashboard, consider server push (Chapter 41 and Project 4) instead of polling.

### Exercise 7 — More EmployeeApi tests

```ts
it('omits departmentId when not given', () => {
  api.list({ page: 1 }).subscribe();
  const req = http.expectOne((r) => r.url === '/api/employees');
  expect(req.request.params.has('departmentId')).toBe(false);
  expect(req.request.params.get('page')).toBe('1');
  req.flush({ items: [], total: 0 });
});

it('propagates a server error', () => {
  let error: HttpErrorResponse | undefined;
  api.list({ page: 1 }).subscribe({ error: (e: HttpErrorResponse) => (error = e) });
  http.expectOne((r) => r.url === '/api/employees')
    .flush({ message: 'boom' }, { status: 500, statusText: 'Server Error' });
  expect(error?.status).toBe(500);
});
```

`http.verify()` in `afterEach` makes each test fail if the service makes an extra, unexpected request, which catches accidental double fetching.
