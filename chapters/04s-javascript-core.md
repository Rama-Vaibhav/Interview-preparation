## JavaScript in professional codebases — 🔴 P1

The sections above explain how the language works. This section covers the conventions teams expect, and three areas where enterprise applications often go wrong: money, dates and immutability.

### Team conventions you will meet

| Convention | Why | Enforced by |
|---|---|---|
| `const` by default, `let` when reassigning, never `var` | Block scope, no accidental reassignment | ESLint `prefer-const`, `no-var` |
| `===` everywhere (except the deliberate `x == null`) | No coercion surprises | ESLint `eqeqeq` with the `null: ignore` option |
| No mutation of function arguments or shared state | Predictable code, safe React state | Code review; `Object.freeze` in tests |
| `async`/`await` over raw `.then` chains | Readable error handling with `try`/`catch` | Code review |
| Throw `Error` objects (or subclasses), never strings | Stack traces and `instanceof` checks | ESLint `no-throw-literal` |
| Named exports over default exports | Easier refactoring and auto-imports | ESLint `import/no-default-export` (team choice) |
| Formatting is automatic | No style debates in reviews | Prettier, run on save and in CI |

### Money: never use floating point for amounts

`0.1 + 0.2 === 0.30000000000000004` because JavaScript numbers are IEEE 754 binary floating point, which cannot represent most decimal fractions exactly. Rounding errors are small, but in invoices and ledgers they accumulate and cause reconciliation failures.

```js
// Wrong: floating-point arithmetic on rupees
const total = 0.1 + 0.2;                      // 0.30000000000000004

// Better: integer minor units (paise) for arithmetic, format only for display
const pricePaise = 1999;                      // ₹19.99
const qty = 3;
const totalPaise = pricePaise * qty;          // 5997, exact

const inr = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' });
inr.format(totalPaise / 100);                 // '₹59.97'
inr.format(12345678.9);                       // '₹1,23,45,678.90' (Indian digit grouping)
```

For tax calculations, currency conversion or many decimal places, use a decimal library (decimal.js, big.js) or do the arithmetic in the database with `NUMERIC`/`DECIMAL` columns. Store amounts as `NUMERIC(18,2)` (or as integer minor units), never as `FLOAT`.

### Dates and time zones

Enterprise data crosses time zones: plants, head office, suppliers, cloud servers in UTC. The rules:

1. **Store and transmit instants in UTC** using ISO 8601 strings (`2026-12-18T09:30:00Z`) or database `timestamptz` columns.
2. **Convert to local time only for display**, with an explicit zone.
3. **Business dates are not instants.** A "posting date" or "shift date" is a calendar date in the plant's time zone. Store it as a `DATE`, not as midnight UTC, which can shift by a day.

```js
const instant = new Date('2026-12-18T20:15:00Z');
new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short',
}).format(instant);                            // '19 Dec 2026, 1:45 am'

// The classic bug: a date-only string parsed as UTC, then shown in a negative-offset zone
new Date('2026-12-18').toISOString();           // '2026-12-18T00:00:00.000Z' (UTC midnight)
// In a US time zone this displays as 17 December.
```

The **Temporal** API (`Temporal.PlainDate`, `Temporal.ZonedDateTime`, `Temporal.Instant`) fixes most of `Date`'s design problems and separates these concepts properly. It is rolling out across JavaScript engines; check support in your target browsers and Node.js version, or use a library such as date-fns with `date-fns-tz`, or Luxon.

> **In the enterprise:** in a plant running three shifts, the night shift that starts at 22:00 on 18 December and ends at 06:00 on 19 December usually belongs to the *production date* 18 December. That is a business rule, not a time-zone calculation. Confirm such rules with the business before writing date logic.

### Immutability in practice

Many bugs come from two parts of the code holding the same object, where one of them mutates it.

```js
const order = { id: 1, lines: [{ sku: 'B-100', qty: 2 }] };

// Mutating: every holder of `order` sees the change
order.lines[0].qty = 5;

// Immutable update: new objects along the changed path, shared structure elsewhere
const updated = {
  ...order,
  lines: order.lines.map((l, i) => (i === 0 ? { ...l, qty: 5 } : l)),
};

// Deep copies when you really need them
const copy = structuredClone(order);          // handles nested objects, Dates, Maps, Sets; not functions or class instances
```

The ES2023 array methods `toSorted`, `toReversed`, `toSpliced` and `with` return new arrays instead of mutating, which removes a whole class of bugs. For example, `items.sort()` used to sort the original array that React state held.

```js
const sorted = employees.toSorted((a, b) => a.name.localeCompare(b.name));   // original untouched
const replaced = statuses.with(2, 'approved');                                // copy with index 2 replaced
```

## Exercises

1. **[Concept, Easy]** Predict the output, then explain each line using the execution-context model:
   ```js
   console.log(typeof hoisted, typeof notHoisted);
   function hoisted() {}
   var notHoisted = () => {};
   let counter = 0;
   const inc = () => ++counter;
   inc(); inc();
   console.log(counter);
   ```
2. **[Concept, Medium]** Predict the output and explain the `this` binding in each call:
   ```js
   const plant = {
     name: 'Nagpur',
     regular() { return this?.name; },
     arrow: () => typeof this,
     delayed() { return [1].map(function () { return this?.name; }); },
     delayedArrow() { return [1].map(() => this.name); },
   };
   const { regular } = plant;
   console.log(plant.regular(), regular(), plant.arrow(), plant.delayed(), plant.delayedArrow());
   ```
   Assume the code runs as an ES module (strict mode, where top-level `this` is `undefined`).
3. **[Build, Easy]** Write `memoize(fn)` for single-argument functions, using a closure and a `Map`. Then explain why memoizing a function that reads the current time or a database is a bug.
4. **[Build, Medium]** Write `createCounterStore()` returning `{ increment, decrement, subscribe }`, where `subscribe(listener)` returns an unsubscribe function and listeners are called with the new value. Use closures, not classes.
5. **[Debug, Medium]** A report sums invoice amounts and shows `₹1,00,000.01` when the expected total is `₹1,00,000.00`. The amounts come from the API as strings such as `"333.33"`. Explain the cause and fix it without a library.
6. **[Build, Medium]** Write `formatShiftDate(isoInstant, timeZone)` that returns the production date (`YYYY-MM-DD`) for a three-shift plant where the night shift runs from 22:00 to 06:00 and belongs to the date on which it started.
7. **[Concept, Hard]** Explain, with a diagram of references, why this leaks memory in a long-running single-page application, and fix it:
   ```js
   const cache = {};
   export function attach(el, data) {
     cache[el.id] = { el, data };
     el.addEventListener('click', () => console.log(data.length));
   }
   ```

<!-- SOLUTIONS -->

### Exercise 1 — Hoisting and closures

Output: `function undefined`, then `2`.

- In the creation phase, `hoisted` is created with its full function body, so `typeof hoisted` is `'function'`.
- `notHoisted` is a `var`, created and set to `undefined`; the arrow function is assigned only during execution, after the `console.log`.
- `inc` closes over `counter` (the same binding, not a copy), so two calls leave it at 2.

### Exercise 2 — `this` in five calls

Output: `Nagpur undefined undefined [ undefined ] [ 'Nagpur' ]`

1. `plant.regular()`: method call, `this` is `plant`, so `'Nagpur'`.
2. `regular()`: plain function call in strict mode, so `this` is `undefined` and `this?.name` is `undefined`.
3. `plant.arrow()`: arrow functions take `this` from where they are defined. In a module's top level that is `undefined`, so `typeof this` is `'undefined'`.
4. `plant.delayed()`: the inner `function` is called by `map` as a plain function, so its `this` is `undefined` and the result is `[undefined]`. (Passing `this` as `map`'s second argument would fix it.)
5. `plant.delayedArrow()`: the arrow inherits `this` from `delayedArrow`, which was called as a method, so `['Nagpur']`.

In CommonJS (non-strict) scripts the answers for 2–4 differ, because top-level `this` is `module.exports` and sloppy-mode functions get the global object. This is one more reason to use modules and strict mode.

### Exercise 3 — memoize

```js
export function memoize(fn) {
  const cache = new Map();
  return (arg) => {
    if (cache.has(arg)) return cache.get(arg);
    const value = fn(arg);
    cache.set(arg, value);
    return value;
  };
}

const slowSquare = (n) => { for (let i = 0; i < 1e7; i++); return n * n; };
const fastSquare = memoize(slowSquare);
fastSquare(9); fastSquare(9);    // second call is instant
```

Memoization is only correct for **pure** functions, whose output depends only on their input. A function reading the clock or a database returns different results over time, so a cached value becomes stale and wrong. An unbounded `Map` also grows forever; production caches need a size limit (LRU) or a time-to-live.

### Exercise 4 — Store with subscriptions

```js
export function createCounterStore(initial = 0) {
  let value = initial;
  const listeners = new Set();
  const emit = () => listeners.forEach((l) => l(value));
  return {
    increment() { value += 1; emit(); },
    decrement() { value -= 1; emit(); },
    get value() { return value; },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);      // unsubscribe
    },
  };
}

const store = createCounterStore();
const off = store.subscribe((v) => console.log('value', v));
store.increment();   // value 1
off();
store.increment();   // no output
```

This is the core idea behind state libraries such as Zustand and Redux: private state in a closure, mutation through functions, and a set of subscribers.

### Exercise 5 — The extra paisa

Each amount parsed with `parseFloat` (or `Number`) is a binary approximation, and adding hundreds of them accumulates error. The rounding at display time then occasionally goes the wrong way.

Fix: convert each amount to integer paise **once**, exactly, then add integers.

```js
function toPaise(amount) {
  const [rupees, paise = ''] = String(amount).trim().split('.');
  if (!/^-?\d+$/.test(rupees) || !/^\d{0,2}$/.test(paise)) throw new Error(`Bad amount: ${amount}`);
  const sign = rupees.startsWith('-') ? -1 : 1;
  return sign * (Math.abs(Number(rupees)) * 100 + Number(paise.padEnd(2, '0')));
}
const totalPaise = invoices.reduce((sum, inv) => sum + toPaise(inv.amount), 0);
const display = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(totalPaise / 100);
```

The division by 100 happens only once, at display time, where a tiny representation error cannot change the rounded result. Better still, ask the backend to send amounts as integers in minor units, or as decimal strings computed by the database.

### Exercise 6 — Production date for shifts

```js
export function formatShiftDate(isoInstant, timeZone = 'Asia/Kolkata') {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date(isoInstant));
  const get = (type) => Number(parts.find((p) => p.type === type).value);
  let y = get('year'), m = get('month'), d = get('day');
  if (get('hour') < 6) {                                  // 00:00–05:59 belongs to the previous day's night shift
    const prev = new Date(Date.UTC(y, m - 1, d - 1));
    y = prev.getUTCFullYear(); m = prev.getUTCMonth() + 1; d = prev.getUTCDate();
  }
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

formatShiftDate('2026-12-18T20:00:00Z');   // 01:30 IST on 19 Dec -> '2026-12-18'
formatShiftDate('2026-12-19T03:00:00Z');   // 08:30 IST on 19 Dec -> '2026-12-19'
```

Two details matter. The wall-clock hour is taken **in the plant's time zone**, not the server's. Day arithmetic is done with `Date.UTC`, which handles month and year boundaries. The `en-CA` locale is used only because it formats with leading zeros; the code reads the parts by type, not by position.

### Exercise 7 — The leaking cache

```mermaid
flowchart LR
    ROOT["Module scope (lives for the whole app)"] --> CACHE["cache object"]
    CACHE --> ENTRY["cache[el.id]"]
    ENTRY --> EL["DOM element<br/>(removed from page)"]
    ENTRY --> DATA["data (large array)"]
    EL --> LISTENER["click listener closure"]
    LISTENER --> DATA
```

When the element is removed from the page, the module-level `cache` still references it and its data, so neither can be garbage-collected. Every navigation adds another entry.

Fixes, from best to simplest:

```js
const cache = new WeakMap();                 // entries disappear when the element is collected
export function attach(el, data) {
  const controller = new AbortController();
  cache.set(el, { data });
  el.addEventListener('click', () => console.log(data.length), { signal: controller.signal });
  return () => { controller.abort(); cache.delete(el); };   // explicit cleanup for the caller
}
```

A `WeakMap` keyed by the element does not keep the element alive. The returned cleanup function (the same idea as a React effect's cleanup) removes the listener deterministically.
