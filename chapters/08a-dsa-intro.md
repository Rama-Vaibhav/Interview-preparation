# Data Structures and Algorithms for Working Engineers

## How DSA shows up in everyday work — 🟡 P2

You already know the theory. At work, DSA rarely looks like a contest problem. It shows up as **choosing the right structure for data you already have**, and as **noticing when code is quadratic** before production data makes it slow. The problems later in this chapter are the classic interview set; this section connects them to enterprise software.

| Work situation | Structure or algorithm | Why it matters |
|---|---|---|
| Matching 50,000 bank-statement lines against 50,000 invoices | Hash map keyed by reference | Nested loops are 2.5 billion comparisons; a map makes it 100,000 operations |
| "Which materials are used in this product, at every level?" (bill of materials) | Tree or graph traversal (DFS or BFS) with quantity multiplication | Bills of materials are trees, or DAGs when sub-assemblies are shared |
| Detecting a circular bill of materials or circular approval chain | Cycle detection in a directed graph | A cycle makes recursive explosion run forever |
| Ordering tasks or migrations that depend on each other | Topological sort | Build pipelines, workflow steps and data loads all have dependencies |
| Merging overlapping downtime periods or shift bookings | Sort by start, then merge intervals | Total downtime is wrong if overlaps are counted twice |
| "Top 10 defect codes this month" | Hash map count, then a heap or partial sort | Usually done in SQL (`GROUP BY … ORDER BY … LIMIT`), but the same idea |
| Rolling average of sensor readings over the last 5 minutes | Sliding window with a queue | Constant work per reading instead of re-summing the window |
| Autocomplete over material descriptions | Sorted array with binary search, or a trie; in practice, a database index or search engine | Search cost grows with the query, not the catalogue |
| Caching expensive lookups with bounded memory | LRU cache (hash map plus ordering) | Unbounded caches are memory leaks |
| Scheduling jobs by priority and time | Priority queue (heap) | Picking the next job is O(log n) instead of scanning |
| Finding the latest price effective on a given date | Binary search over a sorted list of effective dates | Price lists, tax rates and exchange rates are versioned by date |

### Complexity where it actually hurts

Most real performance problems come from three patterns:

1. **Hidden nested loops.** `orders.filter(o => customers.find(c => c.id === o.customerId))` is O(n × m). Build a `Map` of customers once, and each lookup becomes O(1).
2. **Loops that make network or database calls.** One query per item (the **N+1 problem**) is linear in round trips, and each round trip costs milliseconds, not nanoseconds. Batch the query (`WHERE id IN (…)`) or join in SQL (Chapter 24).
3. **Doing in application code what the database does better.** Sorting, filtering, grouping and paginating 200,000 rows in JavaScript after fetching them all is slower and uses more memory than asking the database, which has indexes.

```js
// O(n × m): fine for 50 rows, painful for 50,000
const enriched = orders.map((o) => ({ ...o, customer: customers.find((c) => c.id === o.customerId) }));

// O(n + m): build the index once
const byId = new Map(customers.map((c) => [c.id, c]));
const enriched2 = orders.map((o) => ({ ...o, customer: byId.get(o.customerId) }));
```

> **Professional note:** the right question in a code review is rarely "what is the big-O?" It is "how big will this data be in production in two years?" A quadratic loop over the 12 months of a year is fine. The same loop over all stock movements is an incident waiting for month-end.

### Latency numbers worth remembering

Approximate orders of magnitude, which explain why I/O dominates application performance:

| Operation | Approximate time |
|---|---|
| Read from CPU L1 cache | 1 ns |
| Read 1 MB sequentially from memory | 10–50 µs |
| Hash map lookup in a running program | 50–100 ns |
| Round trip within a data centre | 0.5 ms |
| Simple indexed database query, including network | 1–5 ms |
| Read 1 MB from an SSD | 0.5–1 ms |
| Round trip India to a European cloud region | 120–180 ms |
| Call to a slow ERP or legacy system | 200 ms to several seconds |

A loop that calls the database 1,000 times at 2 ms each takes two seconds, while the CPU work in the same loop takes microseconds. Reduce round trips first, then optimise algorithms.

### How to practise

- Keep problem-solving fluent with **two problems a week** (the Friday slot in Chapter 3), in TypeScript, timed, explaining your approach aloud.
- For each problem, state the brute-force solution and its complexity first, then improve it. This is also how to discuss performance with colleagues.
- Prefer the enterprise-flavoured exercises at the end of this chapter: they practise the same patterns on data you will meet at work.
