# Module 5A · SQL & Relational Databases (PostgreSQL syntax)

> Must-know: **joins**, **GROUP BY/HAVING**, **indexes (B-tree, composite)**, **ACID + transactions**, **normalization**. Should-know: window functions, isolation levels, locking, EXPLAIN. Classic SQL problems are in `05b`.

---

## 10.1 Relational Database Fundamentals — 🔴 P1

**Relational database:** data stored in **tables** (relations) of **rows** (records/tuples) and **columns** (attributes with fixed types), linked through **keys**. Queried with **SQL** (declarative: you say *what* you want; the query planner decides *how*). Examples: PostgreSQL, MySQL, SQL Server, Oracle, SQLite.

### Sample schema used throughout (e-commerce + HR)

```mermaid
erDiagram
    DEPARTMENTS ||--o{ EMPLOYEES : employs
    EMPLOYEES |o--o{ EMPLOYEES : manages
    CUSTOMERS ||--o{ ORDERS : places
    ORDERS ||--|{ ORDER_ITEMS : contains
    PRODUCTS ||--o{ ORDER_ITEMS : "appears in"

    DEPARTMENTS {
        int id PK
        varchar name UK
    }
    EMPLOYEES {
        int id PK
        varchar name
        numeric salary
        int department_id FK
        int manager_id FK "self reference"
    }
    CUSTOMERS {
        int id PK
        varchar name
        varchar email UK
    }
    ORDERS {
        int id PK
        int customer_id FK
        varchar status
        numeric total
        timestamptz created_at
    }
    ORDER_ITEMS {
        int order_id PK,FK
        int product_id PK,FK
        int quantity
        numeric unit_price
    }
    PRODUCTS {
        int id PK
        varchar name
        numeric price
        int stock
    }
```

**Cardinality notation:** `||--o{` = one-to-many (one customer, zero or more orders). `||--|{` = one-to-at-least-one. Many-to-many (orders ↔ products) is modelled with a **junction table** (`order_items`).

### Keys and constraints

```sql
CREATE TABLE customers (
  id         BIGSERIAL PRIMARY KEY,                   -- PK: unique + NOT NULL, identifies each row
  email      VARCHAR(255) NOT NULL UNIQUE,            -- UNIQUE: no duplicates (NULLs allowed unless NOT NULL)
  name       VARCHAR(100) NOT NULL,                   -- NOT NULL: value required
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()       -- DEFAULT
);

CREATE TABLE orders (
  id          BIGSERIAL PRIMARY KEY,
  customer_id BIGINT NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,  -- FK: must exist in customers
  status      VARCHAR(20) NOT NULL CHECK (status IN ('PENDING','PAID','SHIPPED','CANCELLED')),
  total       NUMERIC(12,2) NOT NULL CHECK (total >= 0),                    -- NUMERIC for money, never FLOAT
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE order_items (
  order_id   BIGINT REFERENCES orders(id) ON DELETE CASCADE,  -- delete order → delete its items
  product_id BIGINT REFERENCES products(id),
  quantity   INT NOT NULL CHECK (quantity > 0),
  unit_price NUMERIC(10,2) NOT NULL,                         -- price snapshot at purchase time
  PRIMARY KEY (order_id, product_id)                         -- composite PK
);
```

| Constraint | Guarantees | Notes |
|---|---|---|
| **PRIMARY KEY** | Unique, not null; one per table | Auto-indexed. Surrogate (`id`) vs natural (email) keys: prefer surrogate |
| **FOREIGN KEY** | Value exists in referenced table (**referential integrity**) | `ON DELETE CASCADE / RESTRICT / SET NULL`. **Index FK columns** (PG doesn't auto-index them) |
| **UNIQUE** | No duplicate values | Auto-indexed; multiple NULLs allowed in PG (configurable with `NULLS NOT DISTINCT`) |
| **NOT NULL** | Value required | |
| **CHECK** | Custom rule | `price > 0` |
| **DEFAULT** | Value when omitted | |

🗣️ **Say:** "A relational database stores data in tables with typed columns and links them with keys. A primary key uniquely identifies a row; a foreign key enforces that a referenced row exists, which is referential integrity; unique, not-null, and check constraints enforce rules at the database level. I rely on constraints as the last line of defence even when the app validates, because the database sees every write, including concurrent ones and scripts that bypass the API."

---

## 10.2 SQL Query Execution Order — 🔴 P1 (explains many "why doesn't this work?" questions)

```mermaid
flowchart LR
    A["1 FROM + JOIN<br/>build row set"] --> B["2 WHERE<br/>filter rows"] --> C["3 GROUP BY<br/>form groups"] --> D["4 HAVING<br/>filter groups"] --> E["5 SELECT<br/>compute columns,<br/>aggregates, window fns"] --> F["6 DISTINCT"] --> G["7 ORDER BY"] --> H["8 LIMIT / OFFSET"]
```

Consequences:
- You **can't use a SELECT alias in WHERE** (WHERE runs before SELECT). You *can* in ORDER BY.
- You **can't use aggregates in WHERE** → use HAVING.
- Window functions can't appear in WHERE → wrap in a subquery/CTE.

---

## 10.3 Filtering, Grouping, Aggregation: WHERE, GROUP BY, HAVING, ORDER BY — 🔴 P1

```sql
-- Revenue per customer in 2025, only customers with > 5 paid orders, highest first
SELECT   c.id,
         c.name,
         COUNT(o.id)          AS order_count,     -- aggregate per group
         SUM(o.total)         AS revenue,
         ROUND(AVG(o.total),2) AS avg_order
FROM     customers c
JOIN     orders o ON o.customer_id = c.id
WHERE    o.status = 'PAID'                         -- filters ROWS (before grouping)
  AND    o.created_at >= '2025-01-01' AND o.created_at < '2026-01-01'   -- sargable range, not YEAR(created_at)=2025
GROUP BY c.id, c.name                              -- one output row per customer
HAVING   COUNT(o.id) > 5                           -- filters GROUPS (after aggregation)
ORDER BY revenue DESC                              -- alias allowed here
LIMIT    10;
```

| | WHERE | HAVING |
|---|---|---|
| Filters | Individual rows | Groups |
| Runs | Before GROUP BY | After GROUP BY |
| Aggregates allowed | ❌ | ✅ |

Aggregates: `COUNT(*)` (all rows) vs `COUNT(col)` (non-null values) vs `COUNT(DISTINCT col)`; `SUM`, `AVG`, `MIN`, `MAX` **ignore NULLs**. Rule: every non-aggregated column in SELECT must be in GROUP BY (or functionally dependent on the PK).

**NULL rules:** `NULL = NULL` is unknown (not true) → use `IS NULL`; `NOT IN (subquery containing NULL)` returns **no rows** (trap! use `NOT EXISTS`); `COALESCE(x, 0)` substitutes.

🗣️ **Say:** "WHERE filters individual rows before grouping; GROUP BY collapses rows into groups; HAVING filters those groups using aggregates; ORDER BY and LIMIT shape the final output. The logical order (FROM, WHERE, GROUP BY, HAVING, SELECT, ORDER BY, LIMIT) explains why you can't use a SELECT alias or an aggregate in WHERE."

---

## 10.4 Joins — 🔴 P1

### Visual

```mermaid
flowchart LR
    subgraph IJ["INNER JOIN"]
        i1["only rows with a match<br/>in BOTH tables"]
    end
    subgraph LJ["LEFT JOIN"]
        l1["ALL rows from LEFT<br/>+ matches from right<br/>(NULLs where no match)"]
    end
    subgraph RJ["RIGHT JOIN"]
        r1["ALL rows from RIGHT<br/>+ matches from left"]
    end
    subgraph FJ["FULL OUTER JOIN"]
        f1["ALL rows from BOTH<br/>NULLs on whichever side<br/>has no match"]
    end
    subgraph CJ["CROSS JOIN"]
        c1["every combination<br/>(m × n rows)"]
    end
```

### Worked example

```
customers                    orders
id | name                    id  | customer_id | total
1  | Asha                    101 | 1           | 500
2  | Ravi                    102 | 1           | 300
3  | Meera   (no orders)     103 | 2           | 900
                             104 | 9           | 50     (orphan: customer 9 doesn't exist*)
```
*\*Would be prevented by an FK; included to illustrate RIGHT/FULL joins.*

| Join | Rows returned |
|---|---|
| `customers c INNER JOIN orders o ON o.customer_id = c.id` | Asha-101, Asha-102, Ravi-103 → **3 rows** |
| `customers c LEFT JOIN orders o ...` | Asha-101, Asha-102, Ravi-103, **Meera-NULL** → 4 rows |
| `customers c RIGHT JOIN orders o ...` | Asha-101, Asha-102, Ravi-103, **NULL-104** → 4 rows |
| `customers c FULL OUTER JOIN orders o ...` | all of the above: Meera-NULL **and** NULL-104 → 5 rows |
| `customers CROSS JOIN orders` | 3 × 4 = **12 rows** |

```sql
-- Self join: employee with their manager's name (same table, two aliases)
SELECT e.name AS employee, m.name AS manager
FROM employees e
LEFT JOIN employees m ON m.id = e.manager_id;   -- LEFT keeps the CEO (manager_id IS NULL)

-- Anti-join: customers with no orders (LEFT JOIN ... WHERE right.key IS NULL)
SELECT c.* FROM customers c
LEFT JOIN orders o ON o.customer_id = c.id
WHERE o.id IS NULL;
```

### ⚠️ Mistakes
- Putting a right-table filter in WHERE after a LEFT JOIN turns it into an INNER JOIN: `LEFT JOIN orders o ON ... WHERE o.status='PAID'` drops customers with no orders. Put it in the `ON` clause: `LEFT JOIN orders o ON o.customer_id=c.id AND o.status='PAID'`.
- Join fan-out: joining orders → order_items → then `SUM(o.total)` double-counts order totals. Aggregate before joining or sum at the right grain.
- Missing join condition → accidental cross join.

### 🗣️ What to say
**30 sec:** "An INNER JOIN returns only rows that match in both tables. A LEFT JOIN returns all rows from the left table, with NULLs where there's no match on the right; RIGHT is the mirror. A FULL OUTER JOIN returns everything from both sides. A self join joins a table to itself, like employees to their managers. And LEFT JOIN with `WHERE right.id IS NULL` is the classic way to find rows with no match, like customers who never ordered."

**60 sec:** Add the WHERE-vs-ON trap with LEFT JOINs, fan-out double counting, and that join performance depends on indexes on join keys; the planner chooses nested loop (small/indexed), hash join (large unsorted), or merge join (both sorted).

**Deep dive:** Join algorithms. **Nested loop:** for each outer row, look up inner (great with an index on the inner key). **Hash join:** build a hash table on the smaller side, probe with the larger (equality joins, no index needed). **Merge join:** both inputs sorted on the key, walk in step. EXPLAIN shows which was chosen.

---

## 10.5 Subqueries and CTEs — 🟡 P2

```sql
-- Scalar subquery: products priced above average
SELECT name, price FROM products
WHERE price > (SELECT AVG(price) FROM products);

-- IN subquery
SELECT name FROM customers
WHERE id IN (SELECT customer_id FROM orders WHERE total > 10000);

-- Correlated subquery: runs per outer row (references outer alias e)
SELECT e.name, e.salary FROM employees e
WHERE e.salary > (SELECT AVG(salary) FROM employees WHERE department_id = e.department_id);

-- EXISTS: stops at first match; NULL-safe (prefer NOT EXISTS over NOT IN)
SELECT c.name FROM customers c
WHERE NOT EXISTS (SELECT 1 FROM orders o WHERE o.customer_id = c.id);
```

**CTE (Common Table Expression)**: a named temporary result set with `WITH`, scoped to one query. Improves readability, can be referenced multiple times, and can be **recursive**.

```sql
WITH dept_avg AS (                              -- step 1: average per department
  SELECT department_id, AVG(salary) AS avg_sal
  FROM employees GROUP BY department_id
)
SELECT e.name, e.salary, d.avg_sal              -- step 2: use it like a table
FROM employees e
JOIN dept_avg d USING (department_id)
WHERE e.salary > d.avg_sal;

-- Recursive CTE: full reporting chain under manager 1 (org chart / category tree)
WITH RECURSIVE reports AS (
  SELECT id, name, manager_id, 1 AS level FROM employees WHERE id = 1      -- anchor
  UNION ALL
  SELECT e.id, e.name, e.manager_id, r.level + 1                           -- recursive step
  FROM employees e JOIN reports r ON e.manager_id = r.id
)
SELECT * FROM reports;
```

🗣️ **Say:** "Subqueries nest a query inside another. A correlated subquery references the outer row, so conceptually it runs per row. CTEs, written with WITH, name intermediate results so complex queries read as steps, and recursive CTEs handle hierarchies like org charts or category trees. For 'not in another table' I prefer NOT EXISTS over NOT IN, because NOT IN returns nothing if the subquery contains a NULL."

---

## 10.6 Window Functions: ROW_NUMBER, RANK, DENSE_RANK, LAG/LEAD — 🟡 P2 (🔴 for SQL-heavy roles)

### Visual: GROUP BY collapses rows; window functions keep them

```mermaid
flowchart LR
    subgraph G["GROUP BY department"]
        g1["Eng | 3 rows → 1 row (AVG)"]
    end
    subgraph W["AVG(...) OVER (PARTITION BY department)"]
        w1["Eng | Asha | 150 | avg 120"]
        w2["Eng | Ravi | 120 | avg 120"]
        w3["Eng | Kiran | 90 | avg 120"]
    end
```

**Syntax:** `function() OVER (PARTITION BY ... ORDER BY ... [frame])`: compute across a "window" of related rows **without collapsing** them.

```sql
SELECT name, department_id, salary,
  ROW_NUMBER() OVER (PARTITION BY department_id ORDER BY salary DESC) AS row_num,
  RANK()       OVER (PARTITION BY department_id ORDER BY salary DESC) AS rnk,
  DENSE_RANK() OVER (PARTITION BY department_id ORDER BY salary DESC) AS dense_rnk,
  salary - LAG(salary) OVER (PARTITION BY department_id ORDER BY salary DESC) AS diff_from_prev,
  SUM(salary)  OVER (PARTITION BY department_id) AS dept_total,
  ROUND(100.0 * salary / SUM(salary) OVER (PARTITION BY department_id), 1) AS pct_of_dept
FROM employees;
```

| salary | ROW_NUMBER | RANK | DENSE_RANK |
|---|---|---|---|
| 200 | 1 | 1 | 1 |
| 150 | 2 | 2 | 2 |
| 150 | 3 | **2** | **2** |
| 100 | 4 | **4** (gap) | **3** (no gap) |

- **ROW_NUMBER:** unique sequential numbers; ties broken arbitrarily (add a tiebreaker to ORDER BY for determinism). Use for: dedupe "keep latest per X", top-1 per group, pagination.
- **RANK:** ties share a rank, then **skips** (1,2,2,4). Olympic medals.
- **DENSE_RANK:** ties share, **no gaps** (1,2,2,3). Use for "Nth highest *distinct* salary".
- **LAG/LEAD:** previous/next row's value. Day-over-day change, consecutive streaks.
- Aggregates with `ORDER BY` in OVER → **running totals** (`SUM(x) OVER (ORDER BY date)`).
- `NTILE(4)` quartiles; `FIRST_VALUE`/`LAST_VALUE`.

🗣️ **Say:** "Window functions compute values across a set of related rows, defined by PARTITION BY and ORDER BY in an OVER clause, without collapsing rows like GROUP BY. ROW_NUMBER gives unique numbers; RANK gives ties the same rank and then skips; DENSE_RANK doesn't skip. I use them for top-N per group, deduplication, running totals with `SUM OVER ORDER BY`, and comparisons with the previous row using LAG."

---

## 10.7 Indexes and B-Trees — 🔴 P1

### Visual: B+ tree index on `products(price)`

```mermaid
flowchart TB
    R["Root: [ 1000 | 5000 ]"] --> L1["[ 200 | 500 ]"]
    R --> L2["[ 2000 | 3000 ]"]
    R --> L3["[ 8000 | 20000 ]"]
    L1 --> P1["leaf: 99→row ptr, 200→…, 450→…"]
    L2 --> P2["leaf: 1500→…, 2000→…, 2999→…"]
    L3 --> P3["leaf: 7999→…, 15000→…, 49999→…"]
    P1 -. "leaves linked → fast range scans" .-> P2
    P2 -.-> P3
```

### Concept
- Without an index, `WHERE email = 'x'` → **sequential (full table) scan**: read every row: O(n).
- An **index** is a separate data structure (usually a **B+ tree**) storing **sorted key values + pointers to rows**. Lookup is **O(log n)**: a few page reads even for millions of rows (B-trees are wide: hundreds of keys per node → height 3–4 for ~100M rows).
- **Leaves are sorted and linked** → efficient **range queries** (`BETWEEN`, `<`, `>`), **ORDER BY**, prefix `LIKE 'abc%'`.
- **Analogy:** the index at the back of a textbook.

| Index type (PostgreSQL) | Good for |
|---|---|
| **B-tree** (default) | `=`, `<`, `>`, `BETWEEN`, `ORDER BY`, `LIKE 'prefix%'` |
| Hash | Equality only |
| **GIN** | Full-text search, JSONB containment, arrays |
| GiST / SP-GiST | Geospatial (PostGIS), ranges, nearest-neighbour |
| BRIN | Huge append-only tables ordered by time (logs) |

**Trade-offs:** faster reads ↔ **slower writes** (every INSERT/UPDATE/DELETE must maintain each index), extra storage, and the planner may ignore indexes with low **selectivity** (e.g. `status` with 3 values over millions of rows).

### When an index is NOT used
```sql
WHERE LOWER(email) = 'a@b.com'        -- function on column → use expression index: CREATE INDEX ON users (LOWER(email))
WHERE name LIKE '%phone'              -- leading wildcard → can't use B-tree (use trigram GIN / full-text search)
WHERE YEAR(created_at) = 2025         -- not sargable → use range: created_at >= '2025-01-01' AND < '2026-01-01'
WHERE price + 10 > 100                -- arithmetic on column → rewrite: price > 90
WHERE phone = 9876543210              -- type mismatch with VARCHAR column → implicit cast
-- small tables, or queries returning a large % of rows → seq scan is genuinely cheaper
```

### Composite (multi-column) indexes: leftmost prefix rule

```sql
CREATE INDEX idx_orders_customer_status_date ON orders (customer_id, status, created_at);
```

| Query predicate | Uses index? |
|---|---|
| `customer_id = 7` | ✅ |
| `customer_id = 7 AND status = 'PAID'` | ✅ |
| `customer_id = 7 AND status = 'PAID' AND created_at > '2025-01-01'` | ✅ fully |
| `customer_id = 7 ORDER BY status, created_at` | ✅ incl. sort |
| `status = 'PAID'` | ❌ (no leftmost column) |
| `customer_id = 7 AND created_at > ...` | ⚠️ partially (customer_id only, then filter) |

**Column order rule of thumb:** equality columns first, then the range/sort column. It's like a phone book sorted by (last name, first name): useless for finding everyone named "Ravi".

**Covering index / index-only scan:** if the index contains **every column the query needs**, the DB never touches the table: `CREATE INDEX ON orders (customer_id) INCLUDE (total, status);`

**Partial index:** `CREATE INDEX ON orders (created_at) WHERE status = 'PENDING';` small and targeted.

### 🗣️ What to say
**30 sec:** "An index is a separate sorted data structure, usually a B+ tree, that maps column values to row locations, turning full table scans into logarithmic lookups. Because leaves are sorted and linked, it also speeds up range queries and ORDER BY. The trade-off is slower writes and extra storage, since every index must be updated on insert, update, and delete, so I index columns used in WHERE, JOIN, and ORDER BY of frequent queries, not everything."

**60 sec:** "For composite indexes, column order matters because of the leftmost-prefix rule: an index on (customer_id, status, created_at) helps queries filtering by customer_id, or by customer_id and status, but not status alone. I put equality columns first and range or sort columns last. Indexes are ignored when the query wraps the column in a function, uses a leading wildcard LIKE, or has low selectivity. I verify with EXPLAIN ANALYZE rather than guessing, and I use covering indexes for hot queries so they can be answered from the index alone."

**Deep dive:** B+ tree internals: internal nodes hold separator keys, leaves hold keys + row pointers (PG: TID = page + offset into the heap); fan-out of hundreds means height ~3–4; page splits on insert; random UUIDv4 primary keys cause scattered inserts and index bloat vs sequential IDs or UUIDv7; index-only scans in PG need the visibility map, so VACUUM matters.

---

## 10.8 Clustered vs Non-Clustered Indexes (DB-specific!) — 🟡 P2

```mermaid
flowchart LR
    subgraph InnoDB["MySQL InnoDB"]
        CI["Clustered index = the TABLE itself<br/>B+ tree ordered by PRIMARY KEY,<br/>leaves contain FULL ROWS"]
        SI["Secondary index on email<br/>leaves contain email → PRIMARY KEY value"]
        SI -->|"2nd lookup by PK"| CI
    end
    subgraph PG["PostgreSQL"]
        HEAP["Heap table<br/>(rows in insertion order, unordered)"]
        IDX1["PK index (B-tree)<br/>key → TID (page, offset)"]
        IDX2["email index<br/>key → TID"]
        IDX1 --> HEAP
        IDX2 --> HEAP
    end
```

| | **Clustered** | **Non-clustered (secondary)** |
|---|---|---|
| What | Table rows are **physically stored in index order**; leaf = the row | Separate structure; leaf = key + pointer to row |
| How many | **One** per table | Many |
| Range scans on key | Very fast (data contiguous) | Need lookups per row |

| Database | Behaviour |
|---|---|
| **MySQL InnoDB** | **Always clustered on the PRIMARY KEY** (or first UNIQUE NOT NULL, or a hidden row ID). Secondary indexes store the **PK value**, so a secondary lookup = secondary index → PK → clustered index. ⇒ keep PKs short, prefer sequential PKs (random UUIDs cause page splits). |
| **PostgreSQL** | **No clustered indexes** in the maintained sense. Tables are **heaps**; **all indexes are secondary**, pointing to physical tuple IDs. `CLUSTER table USING idx` reorders **once**; it isn't maintained on later writes. |
| **SQL Server** | You choose: one clustered index (defaults to PK), plus non-clustered indexes pointing to the clustered key (or RID for heaps). |

🗣️ **Say:** "A clustered index determines the physical order of the table: the table itself is the index, so there can be only one. Non-clustered indexes are separate structures pointing to rows. It's database-specific: in MySQL InnoDB, the table is always clustered by primary key, and secondary indexes store the primary key, so lookups go through two trees, which is why short, sequential PKs matter. PostgreSQL doesn't maintain clustered indexes at all: tables are heaps and every index is secondary, pointing to a tuple's physical location. The CLUSTER command just reorders once."

---

## 10.9 Query Optimization & EXPLAIN — 🟡 P2

```sql
EXPLAIN ANALYZE
SELECT * FROM orders WHERE customer_id = 42 AND status = 'PAID' ORDER BY created_at DESC LIMIT 10;
```

```
-- BEFORE index:
Limit  (actual time=180.4..180.4 rows=10)
  -> Sort  (Sort Key: created_at DESC)
       -> Seq Scan on orders  (rows=1,000,000 scanned)  Filter: (customer_id = 42 AND status = 'PAID')
          Rows Removed by Filter: 999,880
Execution Time: 180.6 ms

-- AFTER: CREATE INDEX ON orders (customer_id, status, created_at DESC);
Limit  (actual time=0.03..0.05 rows=10)
  -> Index Scan using orders_customer_id_status_created_at_idx on orders
       Index Cond: (customer_id = 42 AND status = 'PAID')
Execution Time: 0.07 ms
```

Read EXPLAIN for: **Seq Scan** on large tables (missing index?), **Rows Removed by Filter** (wasted work), estimated vs actual rows far apart (stale statistics → `ANALYZE`), expensive **Sort** (index could provide order), **Nested Loop** with huge outer side.

### Optimization checklist
1. Find slow queries: `pg_stat_statements`, slow query log, APM.
2. `EXPLAIN (ANALYZE, BUFFERS)` it.
3. Add/adjust indexes (composite order, covering, partial).
4. Select only needed columns (no `SELECT *` in hot paths).
5. Make predicates **sargable** (no functions on indexed columns).
6. Fix **N+1 queries**: one query per list item from an ORM loop → use a JOIN or `WHERE id = ANY($1)` batch (DataLoader).
7. Keyset pagination instead of deep OFFSET.
8. Cache hot reads (Redis); materialized views for heavy reports.
9. Read replicas for read-heavy load; connection pooling (PgBouncer).
10. Archive/partition huge tables (by date).

```js
// N+1 problem (ORM example): 1 query for orders + N queries for customers
const orders = await Order.findAll();                 // 1 query
for (const o of orders) o.customer = await Customer.findByPk(o.customerId); // N queries 😱
// Fix: eager load / JOIN — 1 or 2 queries total
const orders2 = await Order.findAll({ include: Customer });
```

🗣️ **Say:** "I start by finding the slow queries from pg_stat_statements or APM, then run EXPLAIN ANALYZE to see the actual plan: sequential scans on big tables, rows removed by filters, bad row estimates, expensive sorts. The usual fixes are the right composite or covering index, rewriting non-sargable predicates, selecting fewer columns, fixing N+1 query patterns from ORMs, and keyset pagination. Beyond single queries, I add caching, read replicas, and connection pooling."

---

## 10.10 Normalization (1NF, 2NF, 3NF) and Denormalization — 🔴 P1

**Normalization** = organizing tables to **eliminate redundancy and update anomalies** (insert, update, delete anomalies).

### Walkthrough with one bad table

```
❌ orders_raw
order_id | customer_name | customer_city | products              | product_prices
1        | Asha          | Pune          | Shoes, Watch          | 2999, 4999
2        | Asha          | Pune          | Shoes                 | 2999
```

| Normal form | Rule | Fix applied |
|---|---|---|
| **1NF** | **Atomic values** (no lists in a cell), no repeating groups, each row unique (has a PK) | One row per (order, product): split "Shoes, Watch" into rows |
| **2NF** | 1NF + every non-key column depends on the **whole** primary key (no **partial dependency** on part of a composite key) | With PK (order_id, product_id): `product_price` depends only on product_id → move to `products`; `customer_name` depends only on order_id → move to `orders` |
| **3NF** | 2NF + no **transitive dependency** (non-key → non-key) | `customer_city` depends on customer, not on the order → move to `customers` |
| BCNF | Every determinant is a candidate key (stricter 3NF) | Rarely discussed in full stack interviews |

```
✅ customers(id, name, city)
✅ products(id, name, price)
✅ orders(id, customer_id → customers, created_at)
✅ order_items(order_id → orders, product_id → products, quantity, unit_price)   ← unit_price is a deliberate SNAPSHOT
```

Mnemonic: *"The key, the whole key, and nothing but the key."*

| Anomaly (in unnormalized table) | Example |
|---|---|
| Update | Asha moves to Mumbai → must update every order row; miss one → inconsistent |
| Insert | Can't add a new product until someone orders it |
| Delete | Delete Asha's only order → lose that customer's data entirely |

### Denormalization
Deliberately **adding redundancy** to speed up reads: e.g. storing `order.total`, `product.review_count`, `avg_rating`, or a customer's name on a reporting table, to avoid expensive joins/aggregations.

| Normalized | Denormalized |
|---|---|
| ✅ No redundancy, consistent, smaller, easy writes | ✅ Faster reads, fewer joins |
| ❌ More joins on reads | ❌ Redundant data must be kept in sync (triggers, app logic, jobs) → risk of inconsistency |
| OLTP (transactions: orders, payments) | Read-heavy views, analytics/OLAP, caches, NoSQL document models |

🗣️ **30 sec:** "Normalization structures tables to remove redundancy and update anomalies. First normal form means atomic values and a primary key; second means no non-key column depends on only part of a composite key; third means no non-key column depends on another non-key column. So customer details live in customers, product details in products, and orders reference them by foreign key."

🗣️ **60 sec:** "I normalize transactional data to about 3NF by default, then denormalize deliberately where reads dominate: for example, storing an order's total or a product's average rating instead of recomputing it every time, and keeping the price snapshot in order_items, because the order must remember what the customer actually paid even if the product price changes later. Denormalization trades write complexity and consistency risk for read speed, so I keep the redundant data updated in the same transaction or via events."

---

## 10.11 ACID Properties & Transactions — 🔴 P1

### Visual: a bank transfer transaction

```mermaid
sequenceDiagram
    participant App
    participant DB
    App->>DB: BEGIN
    App->>DB: UPDATE accounts SET balance = balance - 500 WHERE id = A
    App->>DB: UPDATE accounts SET balance = balance + 500 WHERE id = B
    alt both succeed
        App->>DB: COMMIT (durably written to WAL)
    else any error or crash
        App->>DB: ROLLBACK (A is never debited without B being credited)
    end
```

| Property | Meaning | Banking example | How DBs implement it |
|---|---|---|---|
| **Atomicity** | All-or-nothing | Debit and credit both happen or neither | Undo/rollback, WAL |
| **Consistency** | Transaction moves DB from one **valid** state to another; all constraints hold | Balance can't go negative (CHECK), FK valid | Constraints, triggers |
| **Isolation** | Concurrent transactions don't see each other's partial work (to the degree of the isolation level) | Two simultaneous withdrawals don't both see the old balance | Locks, MVCC |
| **Durability** | Once committed, survives crashes/power loss | Confirmed transfer isn't lost | **Write-Ahead Log** (WAL/redo log) flushed to disk before commit returns; replication |

```js
// Transaction in Node (pg): MUST use the same client for every statement
async function transfer(fromId, toId, amount) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows } = await client.query(
      'SELECT balance FROM accounts WHERE id = $1 FOR UPDATE', [fromId]);   // lock the row
    if (rows[0].balance < amount) throw new AppError(422, 'Insufficient funds');
    await client.query('UPDATE accounts SET balance = balance - $1 WHERE id = $2', [amount, fromId]);
    await client.query('UPDATE accounts SET balance = balance + $1 WHERE id = $2', [amount, toId]);
    await client.query('COMMIT');
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();                    // ⚠️ always return the connection to the pool
  }
}
```

> ⚠️ Using `pool.query()` for each statement sends them on **different connections**, so they're not in the same transaction.

### 🗣️ What to say
**30 sec:** "ACID describes reliable transactions. Atomicity: all operations succeed or none do. Consistency: constraints always hold before and after. Isolation: concurrent transactions don't interfere, to the degree set by the isolation level. Durability: once committed, data survives crashes because it's written to the write-ahead log first. The classic example is a money transfer, where the debit and credit must happen together."

**60 sec:** Add the Node implementation details (same client, BEGIN/COMMIT/ROLLBACK, release in finally, `FOR UPDATE` row lock) and keeping transactions short (no external API calls like payment gateways inside a DB transaction, since that holds locks for seconds).

**Deep dive:** WAL: changes are appended to a sequential log and fsynced at commit; data pages are written later (checkpoints); crash recovery replays the WAL. Replication ships the WAL to replicas. `synchronous_commit` trades durability for latency.

---

## 10.12 Isolation Levels & Read Anomalies — 🟡 P2

### The anomalies

```mermaid
sequenceDiagram
    participant T1 as Transaction 1
    participant DB as Database
    participant T2 as Transaction 2
    Note over T1,T2: DIRTY READ (reading uncommitted data)
    T2->>DB: UPDATE price = 100 (not committed)
    T1->>DB: SELECT price, sees 100
    T2->>DB: ROLLBACK, so T1 used a value that never existed
    Note over T1,T2: NON-REPEATABLE READ (same row, different value)
    T1->>DB: SELECT stock WHERE id=1, gets 10
    T2->>DB: UPDATE stock = 5 WHERE id=1, COMMIT
    T1->>DB: SELECT stock WHERE id=1, gets 5
    Note over T1,T2: PHANTOM READ (same query, new rows)
    T1->>DB: SELECT COUNT(*) WHERE status=PENDING, gets 3
    T2->>DB: INSERT order status PENDING, COMMIT
    T1->>DB: SELECT COUNT(*) WHERE status=PENDING, gets 4
```

| Isolation level | Dirty read | Non-repeatable read | Phantom read | Notes |
|---|---|---|---|---|
| **Read Uncommitted** | possible | possible | possible | PG treats it as Read Committed |
| **Read Committed** | ❌ | possible | possible | **PostgreSQL default**; each *statement* sees a fresh snapshot |
| **Repeatable Read** | ❌ | ❌ | possible (SQL standard) | **MySQL InnoDB default** (gap/next-key locks prevent most phantoms); **PG RR = snapshot isolation → no phantoms** either, but may raise serialization errors |
| **Serializable** | ❌ | ❌ | ❌ | As if transactions ran one at a time; PG uses SSI → **retry on serialization failure** |

Higher isolation = more correctness, less concurrency (more blocking or more retries).

**MVCC (Multi-Version Concurrency Control):** PG and InnoDB keep **multiple versions of rows**; readers see a consistent **snapshot** without blocking writers, and writers don't block readers. (PG stores old versions in the table → needs VACUUM; InnoDB uses undo logs.)

🗣️ **Say:** "Isolation levels trade consistency for concurrency. A dirty read is seeing uncommitted data; a non-repeatable read is re-reading a row and getting a different value because another transaction committed; a phantom read is re-running a query and getting new rows. Read Committed, PostgreSQL's default, prevents dirty reads; Repeatable Read, MySQL's default, also prevents non-repeatable reads; Serializable prevents all anomalies but requires retry logic. Both databases use MVCC so readers work from snapshots and don't block writers. For something like inventory, I don't rely on a high isolation level alone; I use atomic conditional updates or row locks."

---

## 10.13 Deadlocks — 🟡 P2

```mermaid
flowchart LR
    T1["T1: locked row A<br/>waiting for row B"] -->|waits for| T2["T2: locked row B<br/>waiting for row A"]
    T2 -->|waits for| T1
    D["DB deadlock detector<br/>kills one transaction<br/>(PG error 40P01)"] -.-> T2
```

```sql
-- T1: transfer A → B                -- T2: transfer B → A (at the same time)
UPDATE accounts ... WHERE id = 'A';  UPDATE accounts ... WHERE id = 'B';
UPDATE accounts ... WHERE id = 'B';  UPDATE accounts ... WHERE id = 'A';   -- 💥 deadlock
```

**Prevention:** acquire locks in a **consistent order** (e.g. always lock the lower account ID first: `ORDER BY id FOR UPDATE`); keep transactions **short**; lock only what's needed; use appropriate indexes (so updates lock fewer rows); set `lock_timeout`; **retry** the aborted transaction (it's safe because it rolled back).

🗣️ **Say:** "A deadlock happens when two transactions each hold a lock the other needs: T1 locks A and wants B, T2 locks B and wants A. The database detects the cycle and aborts one of them. I prevent them by always acquiring locks in a consistent order, like sorting IDs before locking, keeping transactions short, and having retry logic for deadlock and serialization errors."

---

## 10.14 Optimistic vs Pessimistic Locking — 🟡 P2

```mermaid
flowchart TB
    subgraph Pess["PESSIMISTIC: lock first"]
        P1["BEGIN"] --> P2["SELECT ... FOR UPDATE<br/>(others WAIT)"] --> P3["UPDATE"] --> P4["COMMIT (lock released)"]
    end
    subgraph Opt["OPTIMISTIC: detect conflict at write"]
        O1["read row (version = 7)"] --> O2["user edits for 2 minutes<br/>(no locks held)"]
        O2 --> O3["UPDATE ... SET ..., version = 8<br/>WHERE id = 1 AND version = 7"]
        O3 --> O4{"rows affected?"}
        O4 -->|"1"| O5["success"]
        O4 -->|"0"| O6["someone else changed it<br/>→ 409 Conflict / reload / retry"]
    end
```

```sql
-- Pessimistic: checkout locks the stock row
BEGIN;
SELECT stock FROM products WHERE id = 7 FOR UPDATE;   -- other checkouts for product 7 wait here
UPDATE products SET stock = stock - 1 WHERE id = 7;
COMMIT;

-- Optimistic: admin edits a product in a form
UPDATE products SET price = 2499, version = version + 1
WHERE id = 7 AND version = 12;                          -- 0 rows → conflict

-- Often best for counters: atomic conditional update (no read-modify-write at all)
UPDATE products SET stock = stock - 2 WHERE id = 7 AND stock >= 2;  -- 0 rows → out of stock
```

| | Pessimistic | Optimistic |
|---|---|---|
| Assumption | Conflicts are **likely** | Conflicts are **rare** |
| Mechanism | Row locks (`SELECT … FOR UPDATE`) | Version/timestamp column checked at write |
| Waiting | Others block | No blocking; loser retries |
| Risks | Deadlocks, reduced throughput, long locks | Retry storms under high contention |
| Use for | Inventory during flash sales, seat booking, balances | User-edited records (profile, product admin, documents), long "think time" |

🗣️ **Say:** "Pessimistic locking assumes conflicts will happen and locks rows up front with SELECT FOR UPDATE, so other transactions wait. Good for high-contention short operations like decrementing stock. Optimistic locking assumes conflicts are rare: there are no locks; each row has a version number, and the update includes `WHERE version = the one I read`. If zero rows are affected, someone else changed it, and I return a 409 or retry. Good for forms where a user may take minutes. For simple counters, an atomic conditional update like `stock = stock - 1 WHERE stock >= 1` avoids both problems."

---

## ⚡ SQL Quick Revision
- PK (unique+not null), FK (referential integrity, index it!), UNIQUE, NOT NULL, CHECK. Money = NUMERIC.
- Logical order: **FROM → WHERE → GROUP BY → HAVING → SELECT → DISTINCT → ORDER BY → LIMIT**.
- WHERE filters rows; HAVING filters groups. `COUNT(*)` vs `COUNT(col)`. NULL ≠ NULL; NOT IN + NULL trap → NOT EXISTS.
- INNER (both), LEFT (all left), RIGHT, FULL, SELF, CROSS. Anti-join: LEFT JOIN … WHERE r.id IS NULL. Right-table filters in ON for LEFT JOIN.
- CTE = named step; recursive CTE for hierarchies.
- ROW_NUMBER unique; RANK gaps; DENSE_RANK no gaps. LAG/LEAD. `SUM() OVER (ORDER BY)` running total.
- B+ tree index: O(log n), sorted linked leaves → ranges/sorts. Costs writes. Leftmost prefix; equality then range. Functions/leading `%` kill index use. Covering & partial indexes.
- InnoDB clustered by PK; PG heap + all secondary indexes.
- EXPLAIN ANALYZE: seq scans, rows removed, estimates; fix N+1.
- 1NF atomic, 2NF no partial dependency, 3NF no transitive dependency. Denormalize for reads deliberately.
- ACID: atomic, consistent, isolated, durable (WAL). Transactions on ONE client.
- Dirty / non-repeatable / phantom. RC (PG default), RR (MySQL default), Serializable (retry). MVCC.
- Deadlock: consistent lock order + retry. Pessimistic `FOR UPDATE` vs optimistic `version`. Atomic conditional UPDATE for stock.
