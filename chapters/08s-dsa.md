## Exercises

All exercises use TypeScript. State the complexity of your solution in each case.

1. **[Build, Easy]** *Reconciliation.* Given `payments: { ref: string; amount: number }[]` and `invoices: { ref: string; amount: number }[]` (amounts in paise), return three lists: matched (same reference and amount), amount mismatches (same reference, different amount), and unmatched on each side. Aim for O(n + m).
2. **[Build, Medium]** *Bill of materials explosion.* A BOM is a list of edges `{ parent: string; child: string; qty: number }`. Write `explode(root, edges)` returning the total quantity of every **leaf** material needed to build one `root`, multiplying quantities along each path and summing over shared sub-assemblies.
3. **[Build, Medium]** *Circular BOM detection.* Extend Exercise 2 to detect cycles and report one cycle path, such as `A → B → C → A`, instead of recursing forever.
4. **[Build, Medium]** *Step ordering.* Workflow steps declare dependencies: `{ id: string; dependsOn: string[] }[]`. Return a valid execution order (topological sort), or throw an error naming the steps involved in a cycle.
5. **[Build, Easy]** *Total downtime.* Given downtime intervals `[startMinute, endMinute)` for one machine, possibly overlapping and unsorted, return the total downtime in minutes and the merged intervals.
6. **[Build, Medium]** *Rolling average.* Implement `class RollingAverage { constructor(windowMs: number); add(timestamp: number, value: number): number }` that returns the average of readings in the last `windowMs` milliseconds. Each `add` should take amortised O(1) time.
7. **[Build, Medium]** *LRU cache.* Implement `LruCache<K, V>` with `get` and `set` in O(1) and a fixed capacity, evicting the least recently used entry.
8. **[Build, Medium]** *Effective price.* Given price records `{ effectiveFrom: string (YYYY-MM-DD); price: number }[]` sorted by date, return the price effective on a given date using binary search, or `undefined` if the date is before the first record.

<!-- SOLUTIONS -->

### Exercise 1 — Reconciliation in O(n + m)

```ts
type Line = { ref: string; amount: number };

export function reconcile(payments: Line[], invoices: Line[]) {
  const invByRef = new Map(invoices.map((i) => [i.ref, i]));
  const matched: Line[] = [], mismatched: { ref: string; paid: number; invoiced: number }[] = [];
  const unmatchedPayments: Line[] = [];
  const seen = new Set<string>();
  for (const p of payments) {
    const inv = invByRef.get(p.ref);
    if (!inv) { unmatchedPayments.push(p); continue; }
    seen.add(p.ref);
    if (inv.amount === p.amount) matched.push(p);
    else mismatched.push({ ref: p.ref, paid: p.amount, invoiced: inv.amount });
  }
  const unmatchedInvoices = invoices.filter((i) => !seen.has(i.ref));
  return { matched, mismatched, unmatchedPayments, unmatchedInvoices };
}
```

O(n + m) time and O(m) extra space. Real reconciliation also handles duplicate references, partial payments and reference typos; this is where the business rules live, so confirm them before coding.

### Exercise 2 — BOM explosion

```ts
type Edge = { parent: string; child: string; qty: number };

export function explode(root: string, edges: Edge[]): Map<string, number> {
  const children = new Map<string, Edge[]>();
  for (const e of edges) (children.get(e.parent) ?? children.set(e.parent, []).get(e.parent)!).push(e);

  const totals = new Map<string, number>();
  const visit = (item: string, multiplier: number) => {
    const kids = children.get(item);
    if (!kids || kids.length === 0) {                       // leaf: a purchased material
      totals.set(item, (totals.get(item) ?? 0) + multiplier);
      return;
    }
    for (const e of kids) visit(e.child, multiplier * e.qty);
  };
  visit(root, 1);
  return totals;
}

// Bicycle: 2 wheels; each wheel has 36 spokes and 1 rim; frame has 4 bolts; wheel also uses 2 bolts
explode('BIKE', [
  { parent: 'BIKE', child: 'WHEEL', qty: 2 }, { parent: 'BIKE', child: 'FRAME', qty: 1 },
  { parent: 'WHEEL', child: 'SPOKE', qty: 36 }, { parent: 'WHEEL', child: 'RIM', qty: 1 },
  { parent: 'WHEEL', child: 'BOLT', qty: 2 }, { parent: 'FRAME', child: 'BOLT', qty: 4 },
]);   // SPOKE 72, RIM 2, BOLT 8
```

Time is proportional to the number of root-to-leaf paths, which can exceed the number of edges when sub-assemblies are shared many times. Memoising the leaf totals per sub-assembly (computed once for quantity 1, then scaled) reduces it to O(V + E). In production, BOM explosion is usually done by the ERP (for example, SAP's BOM explosion functions) or with a recursive SQL query (`WITH RECURSIVE`), shown in Chapter 21.

### Exercise 3 — Cycle detection with a path

```ts
export function findCycle(edges: Edge[]): string[] | null {
  const children = new Map<string, string[]>();
  for (const e of edges) (children.get(e.parent) ?? children.set(e.parent, []).get(e.parent)!).push(e.child);
  const state = new Map<string, 'visiting' | 'done'>();
  const stack: string[] = [];

  const dfs = (node: string): string[] | null => {
    state.set(node, 'visiting');
    stack.push(node);
    for (const next of children.get(node) ?? []) {
      if (state.get(next) === 'visiting') return [...stack.slice(stack.indexOf(next)), next];
      if (!state.has(next)) { const c = dfs(next); if (c) return c; }
    }
    stack.pop();
    state.set(node, 'done');
    return null;
  };
  for (const node of children.keys()) if (!state.has(node)) { const c = dfs(node); if (c) return c; }
  return null;
}
// findCycle([{parent:'A',child:'B',qty:1},{parent:'B',child:'C',qty:1},{parent:'C',child:'A',qty:1}]) -> ['A','B','C','A']
```

The three-colour DFS (unvisited, visiting, done) finds a back edge to a node on the current path, which is exactly a cycle. O(V + E). Very deep BOMs could exceed the call stack; an iterative version with an explicit stack avoids that.

### Exercise 4 — Topological sort (Kahn's algorithm)

```ts
type Step = { id: string; dependsOn: string[] };

export function executionOrder(steps: Step[]): string[] {
  const indegree = new Map<string, number>(steps.map((s) => [s.id, 0]));
  const dependents = new Map<string, string[]>();
  for (const s of steps) {
    for (const d of s.dependsOn) {
      if (!indegree.has(d)) throw new Error(`Step ${s.id} depends on unknown step ${d}`);
      indegree.set(s.id, indegree.get(s.id)! + 1);
      (dependents.get(d) ?? dependents.set(d, []).get(d)!).push(s.id);
    }
  }
  const ready = [...indegree].filter(([, n]) => n === 0).map(([id]) => id);
  const order: string[] = [];
  while (ready.length) {
    const id = ready.shift()!;
    order.push(id);
    for (const next of dependents.get(id) ?? []) {
      const n = indegree.get(next)! - 1;
      indegree.set(next, n);
      if (n === 0) ready.push(next);
    }
  }
  if (order.length !== steps.length) {
    const stuck = [...indegree].filter(([, n]) => n > 0).map(([id]) => id);
    throw new Error(`Cycle among steps: ${stuck.join(', ')}`);
  }
  return order;
}
```

O(V + E). The steps left with a positive in-degree are those in, or downstream of, a cycle. `ready.shift()` is O(n) on arrays; for very large graphs use an index pointer instead.

### Exercise 5 — Merging downtime intervals

```ts
export function totalDowntime(intervals: [number, number][]) {
  const sorted = intervals.filter(([s, e]) => e > s).toSorted((a, b) => a[0] - b[0]);
  const merged: [number, number][] = [];
  for (const [s, e] of sorted) {
    const last = merged.at(-1);
    if (last && s <= last[1]) last[1] = Math.max(last[1], e);   // overlapping or touching
    else merged.push([s, e]);
  }
  return { merged, minutes: merged.reduce((sum, [s, e]) => sum + (e - s), 0) };
}
// totalDowntime([[30, 45], [0, 10], [5, 20], [40, 50]]) -> merged [[0,20],[30,50]], minutes 40
```

O(n log n) for the sort. Note the half-open intervals: `[0, 10)` and `[10, 20)` touch, and merging them is harmless because they share no minute.

### Exercise 6 — Rolling average with a queue

```ts
export class RollingAverage {
  private readings: { t: number; v: number }[] = [];
  private head = 0;
  private sum = 0;
  constructor(private readonly windowMs: number) {}

  add(timestamp: number, value: number): number {
    this.readings.push({ t: timestamp, v: value });
    this.sum += value;
    while (this.readings[this.head]!.t <= timestamp - this.windowMs) {
      this.sum -= this.readings[this.head]!.v;
      this.head++;
    }
    if (this.head > 1024 && this.head * 2 > this.readings.length) {    // compact occasionally
      this.readings = this.readings.slice(this.head);
      this.head = 0;
    }
    return this.sum / (this.readings.length - this.head);
  }
}
```

Each reading is added once and removed once, so `add` is amortised O(1). The head index avoids O(n) `shift()` calls. Floating-point sums drift slightly over millions of readings; recompute the sum from the window periodically if exactness matters. The loop always stops because the reading just added is inside the window.

### Exercise 7 — LRU cache with `Map`

```ts
export class LruCache<K, V> {
  private map = new Map<K, V>();
  constructor(private readonly capacity: number) {
    if (capacity < 1) throw new Error('capacity must be at least 1');
  }
  get(key: K): V | undefined {
    if (!this.map.has(key)) return undefined;
    const value = this.map.get(key)!;
    this.map.delete(key);          // move to the most-recent end
    this.map.set(key, value);
    return value;
  }
  set(key: K, value: V): void {
    if (this.map.has(key)) this.map.delete(key);
    this.map.set(key, value);
    if (this.map.size > this.capacity) {
      const oldest = this.map.keys().next().value as K;   // first key = least recently used
      this.map.delete(oldest);
    }
  }
}
```

A JavaScript `Map` iterates in insertion order, so deleting and re-inserting a key moves it to the end, giving O(1) operations. In other languages the classic implementation is a hash map plus a doubly linked list (Java's `LinkedHashMap` with access order does this for you).

### Exercise 8 — Effective price by binary search

```ts
type PriceRecord = { effectiveFrom: string; price: number };

export function priceOn(records: PriceRecord[], date: string): number | undefined {
  let lo = 0, hi = records.length - 1, found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (records[mid]!.effectiveFrom <= date) { found = mid; lo = mid + 1; }   // candidate; look for a later one
    else hi = mid - 1;
  }
  return found === -1 ? undefined : records[found]!.price;
}
```

ISO dates in `YYYY-MM-DD` form compare correctly as strings, which avoids time-zone conversions. This is the "last element less than or equal to the target" variant of binary search. In a database, the same lookup is `WHERE effective_from <= :date ORDER BY effective_from DESC LIMIT 1` with an index on `(material_id, effective_from)`.
