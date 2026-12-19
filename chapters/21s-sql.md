## SQL at work: read first, change carefully — 🔴 P1

The first half of this chapter taught the language. This half is about how SQL is used in a job, where three things are different from coursework.

- **The schema is not yours.** It has hundreds of tables designed by people who have moved on, names that made sense to them, and years of history in the data.
- **The database is shared.** Your query runs next to the plant's live transactions. A slow query or a long lock slows down people who are trying to receive goods or close a shift.
- **Changes are permanent.** Nothing undoes a committed `UPDATE`. The only remedy is a restore from backup, which also throws away everyone else's work since that backup.

> **Note:** every SQL listing in this half of the chapter was run on PostgreSQL 19 (PGlite 0.6.3, which is PostgreSQL compiled to WebAssembly). Every result, error message and query plan shown is real output, formatted the way `psql` prints it, except that lines too long for the page are wrapped, with the continuation indented. `psql` shows NULL as an empty cell. The TypeScript listings come from a small project whose 13 Vitest tests run against the same database through node-postgres 8.23.1. The SQL Server, Oracle and MySQL notes are taken from those products' documentation and were not run.

### Reading a schema you did not design

Before you write a query against an unfamiliar database, find out how its tables connect. ER-diagram tools such as DBeaver or pgAdmin draw the picture. The catalog answers the same questions in SQL, which works even on a server where you only have a query window. The examples below run against a simplified version of the procurement schema from Chapter 20.

Which tables point at `requisitions`, and what happens to them when a requisition is deleted?

```sql
SELECT c.conrelid::regclass AS referencing_table,
       a.attname           AS column_name,
       c.confdeltype       AS on_delete      -- a = no action, r = restrict, c = cascade
FROM pg_constraint c
JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY (c.conkey)
WHERE c.contype = 'f'
  AND c.confrelid = 'procurement.requisitions'::regclass
ORDER BY 1, 2;
```

```text
       referencing_table       |  column_name   | on_delete
-------------------------------+----------------+-----------
 procurement.requisition_lines | requisition_id | a
 procurement.purchase_orders   | requisition_id | a
(2 rows)
```

Where does a `plant` column appear? This is a quick way to find every table that is split by plant:

```sql
SELECT table_schema, table_name, data_type
FROM information_schema.columns
WHERE column_name = 'plant'
ORDER BY table_schema, table_name;
```

```text
 table_schema |   table_name    | data_type
--------------+-----------------+-----------
 procurement  | purchase_orders | text
 procurement  | requisitions    | text
(2 rows)
```

Which foreign keys have no index? PostgreSQL indexes the referenced primary key, but not the referencing column. Every delete of a requisition (and every join from purchase orders to requisitions) then scans `purchase_orders`:

```sql
SELECT c.conrelid::regclass AS table_name, c.conname AS foreign_key
FROM pg_constraint c
WHERE c.contype = 'f'
  AND NOT EXISTS (
    SELECT 1 FROM pg_index i
    WHERE i.indrelid = c.conrelid
      -- the FK columns must be the leading columns of some index
      AND (i.indkey::int2[])[0:cardinality(c.conkey) - 1] @> c.conkey
  )
ORDER BY 1;
```

```text
         table_name          |             foreign_key
-----------------------------+-------------------------------------
 procurement.purchase_orders | purchase_orders_requisition_id_fkey
(1 row)
```

> **In the enterprise:** ERP schemas are the extreme case. SAP's tables have short German-derived names, such as `MARA` for material master data and `EKKO`/`EKPO` for purchase order headers and items. Chapter 1 found that Solar Industries runs SAP S/4HANA. Developers outside the SAP team normally reach that data through released interfaces rather than tables, as the dialect section explains. The habit transfers all the same: find the data dictionary or the team that owns the data before you guess what a column means.

### Changing production data safely

Sooner or later a ticket asks you to fix data by hand: cancel some requisitions stuck in draft, correct a wrong plant code. Treat it as a small deployment, not a quick edit.

```sql
BEGIN;
SET LOCAL lock_timeout = '3s';          -- give up instead of queueing behind a long lock
SET LOCAL statement_timeout = '60s';

-- 1. Look at exactly the rows the ticket is about.
SELECT id, plant, status FROM procurement.requisitions
WHERE plant = 'NGP1' AND status = 'DRAFT' AND created_by = 'k.rao';
```

```text
 id  | plant | status
-----+-------+--------
 103 | NGP1  | DRAFT
(1 row)
```

```sql
-- 2. Change them with the same WHERE clause and see what changed.
UPDATE procurement.requisitions
SET status = 'CANCELLED'
WHERE plant = 'NGP1' AND status = 'DRAFT' AND created_by = 'k.rao'
RETURNING id, old.status AS was, new.status AS now;
```

```text
 id  |  was  |    now
-----+-------+-----------
 103 | DRAFT | CANCELLED
(1 row)
```

```sql
-- 3. The ticket said one requisition and RETURNING shows one: commit. Otherwise ROLLBACK.
COMMIT;
```

The script reads before it writes and uses the same `WHERE` clause for both. It sets `lock_timeout` so that it gives up rather than queueing behind a long lock, because while it waits every later transaction that needs those rows queues behind it. `SET LOCAL` keeps both settings inside this transaction. `RETURNING` with `old` and `new` (PostgreSQL 18 and later) shows exactly what changed before you decide. Around the script, a professional team adds a few more habits:

- the script is attached to the ticket and reviewed by a second person before it runs;
- it runs first on a recent copy of production (a staging or restore-test database);
- it runs in production with your own named account, not a shared one, so the database's audit log and the ticket agree;
- the output (row counts, `RETURNING` rows) is pasted back into the ticket.

> **Production failure:** a developer selects the first line of a two-line `UPDATE` in a GUI tool and presses Execute. The tool runs exactly what was selected, `UPDATE requisitions SET status = 'CANCELLED'`, with no `WHERE` clause, in auto-commit mode. Every requisition in every plant is cancelled. The fix takes a point-in-time restore into a separate database and a careful copy of the old statuses back, while purchasing waits. The defences are cheap. Turn off auto-commit in your SQL client for production connections, and always start with `BEGIN`. MySQL also has a `sql_safe_updates` setting that rejects `UPDATE` and `DELETE` statements whose `WHERE` clause does not use a key.

## Dialects: PostgreSQL, SQL Server, Oracle and MySQL — 🔴 P1

Chapter 1 could not verify which databases Solar Group's own applications use. The ERP runs on SAP HANA, and anything else could be PostgreSQL, SQL Server, Oracle or MySQL. The examples in this book use PostgreSQL, so this section is your translation table. The core of SQL is standard and works the same everywhere: `SELECT` with joins, `GROUP BY`, `CASE`, `COALESCE`, common table expressions and window functions. The differences cluster in a predictable set of places.

| Task | PostgreSQL | SQL Server (T-SQL) | Oracle | MySQL |
|---|---|---|---|---|
| First *n* rows | `LIMIT 10` or `FETCH FIRST 10 ROWS ONLY` | `SELECT TOP (10)`, or `OFFSET 0 ROWS FETCH NEXT 10 ROWS ONLY` after `ORDER BY` | `FETCH FIRST 10 ROWS ONLY` (12c+); `ROWNUM` in older code | `LIMIT 10` |
| Auto-numbered key | `GENERATED ALWAYS AS IDENTITY`; `serial` in older code | `IDENTITY(1,1)` | `GENERATED AS IDENTITY` (12c+); sequence plus trigger in older code | `AUTO_INCREMENT` |
| Insert or update | `INSERT … ON CONFLICT … DO UPDATE`; `MERGE` (15+) | `MERGE`, with `HOLDLOCK` for concurrent upserts | `MERGE` | `INSERT … ON DUPLICATE KEY UPDATE` |
| See the rows a write changed | `RETURNING`, with `old` and `new` from 18 | `OUTPUT inserted.*, deleted.*` | `RETURNING … INTO` in PL/SQL and drivers | not available: read again |
| Join inside `UPDATE` | `UPDATE t SET … FROM s WHERE …` | `UPDATE t SET … FROM t JOIN s ON …` | `MERGE`, or a correlated subquery | `UPDATE t JOIN s ON … SET …` |
| Recursive CTE | `WITH RECURSIVE` | `WITH` (no keyword); `OPTION (MAXRECURSION n)`, default 100 | `WITH` (11g R2+), or `CONNECT BY` | `WITH RECURSIVE` (8.0+); `cte_max_recursion_depth`, default 1000 |
| Lateral join | `LATERAL` | `CROSS APPLY`, `OUTER APPLY` | `LATERAL`, `CROSS`/`OUTER APPLY` (12c+) | `LATERAL` (8.0.14+) |
| Truncate a time | `date_trunc('hour', ts)` | `DATETRUNC(hour, ts)` (2022+) | `TRUNC(ts, 'HH')` | no function: `DATE_FORMAT` tricks |
| Procedural language | PL/pgSQL | T-SQL | PL/SQL | stored procedures in SQL |

The second table lists the differences that change results, not just syntax. These are the ones that cause bugs when code or people move between databases.

| Behaviour | PostgreSQL | SQL Server | Oracle | MySQL |
|---|---|---|---|---|
| `'abc' = 'ABC'` | false | usually true: the common default collations are case-insensitive | false | true with the default `utf8mb4_0900_ai_ci` collation |
| Unquoted identifiers | folded to lower case | kept as written; matching follows the collation | folded to UPPER case | table-name case depends on the operating system and `lower_case_table_names` |
| Empty string `''` | a value | a value | **is NULL** in `VARCHAR2` | a value |
| Concatenation | `\|\|`, or `concat()`, which skips NULLs | `+` or `CONCAT()`; `\|\|` from SQL Server 2025 | `\|\|` | `CONCAT()`: `\|\|` means OR by default |
| Boolean column | `boolean` | `bit` (0 or 1) | `BOOLEAN` from 23ai; `NUMBER(1)` or `'Y'`/`'N'` in older schemas | `BOOLEAN` is a synonym for `TINYINT(1)` |
| NULLs in `ORDER BY … ASC` | last | first | last | first |
| Default isolation level | Read Committed | Read Committed with locking reads; snapshot-based reads (RCSI) optional, and on by default in Azure SQL Database | Read Committed | Repeatable Read (InnoDB) |
| Temporary table | `CREATE TEMP TABLE` | `#name` | `GLOBAL TEMPORARY` (the definition is permanent); private temporary tables from 18c | `CREATE TEMPORARY TABLE` |

> **Common mistake:** testing a query on one database and running it on another. A `WHERE status = 'draft'` that matched `'DRAFT'` on SQL Server returns nothing on PostgreSQL. An Oracle query that checks `col = ''` never matches anything, because `''` is NULL there. Run integration tests against the same database engine and major version as production (Chapter 29), not against an in-memory substitute.

### SAP HANA

If the ERP is SAP S/4HANA, as the annual report quoted in Chapter 1 says, its database is SAP HANA. HANA has its own SQL dialect, and its own procedure language, SQLScript. Do not plan on querying ERP tables directly from a new application, for three reasons.

- Direct table access bypasses the ERP's business logic, authorisations and change documents.
- Table structures can change between releases without notice. Released APIs, such as OData services and BAPIs, are kept stable for exactly this reason.
- Licences for HANA bought with SAP applications may restrict direct access by other software.

Integration usually goes through those released APIs or through data replicated into a reporting store. Chapter 46 covers the patterns. Ask the SAP team what is allowed before you connect anything.

## Hierarchies: exploding a bill of materials — 🔴 P1

A **bill of materials** (BOM) lists what an item is made of and how many of each. A pump is made of a motor, an impeller, a casing, bolts and cable. The motor and the casing have BOMs of their own. Chapter 45 covers the manufacturing context. Here the BOM is the classic example of data that is a graph rather than a list, and of the recursive query that walks it. It is also the `WITH RECURSIVE` example promised in Chapter 3.

```mermaid
flowchart TD
  P["PUMP-100<br/>pump (make)"] -->|"1"| M["MOTOR-5KW<br/>motor (make)"]
  P -->|"1"| I["IMPELLER-200"]
  P -->|"1"| C["CASING-200<br/>casing (make)"]
  P -->|"2.5 m"| W["CABLE-4C"]
  M -->|"1"| S["STATOR-5KW"]
  M -->|"1"| R["ROTOR-5KW"]
  C -->|"1"| K["CASTING-200"]
  C -->|"2"| G["GASKET-200"]
  P -->|"8"| B["BOLT-M10"]
  M -->|"4"| B
  C -->|"6"| B
  classDef make fill:#dbeafe,stroke:#1d4ed8,stroke-width:2px
  classDef buy fill:#ffffff,stroke:#94a3b8
  class P,M,C make
  class I,W,S,R,K,G,B buy
```

Items in blue boxes are made in the plant; items in white boxes are bought. `BOLT-M10` appears in three places. A BOM is a directed acyclic graph, not a tree: one component can have many parents. The tables store one row per parent–child pair:

```sql
CREATE TABLE items (
  item_code   text PRIMARY KEY,
  description text NOT NULL,
  uom         text NOT NULL,                      -- unit of measure: EA = each, M = metre
  procurement text NOT NULL CHECK (procurement IN ('MAKE', 'BUY'))
);

CREATE TABLE bom_lines (
  parent_code text NOT NULL REFERENCES items,
  child_code  text NOT NULL REFERENCES items,
  qty_per     numeric(12,3) NOT NULL CHECK (qty_per > 0),  -- per ONE parent
  PRIMARY KEY (parent_code, child_code),
  CHECK (parent_code <> child_code)
);
CREATE INDEX bom_lines_child ON bom_lines (child_code);    -- for where-used queries
```

```sql
INSERT INTO items VALUES
  ('PUMP-100',     'Centrifugal pump 100 mm',  'EA', 'MAKE'),
  ('MOTOR-5KW',    'Motor 5 kW',               'EA', 'MAKE'),
  ('CASING-200',   'Pump casing, machined',    'EA', 'MAKE'),
  ('STATOR-5KW',   'Stator 5 kW',              'EA', 'BUY'),
  ('ROTOR-5KW',    'Rotor 5 kW',               'EA', 'BUY'),
  ('IMPELLER-200', 'Impeller 200 mm',          'EA', 'BUY'),
  ('CASTING-200',  'Casing casting, raw',      'EA', 'BUY'),
  ('GASKET-200',   'Casing gasket',            'EA', 'BUY'),
  ('BOLT-M10',     'Hex bolt M10 x 40',        'EA', 'BUY'),
  ('CABLE-4C',     'Power cable, 4 core',      'M',  'BUY');

INSERT INTO bom_lines VALUES
  ('PUMP-100',   'MOTOR-5KW',    1),
  ('PUMP-100',   'IMPELLER-200', 1),
  ('PUMP-100',   'CASING-200',   1),
  ('PUMP-100',   'BOLT-M10',     8),
  ('PUMP-100',   'CABLE-4C',     2.5),
  ('MOTOR-5KW',  'STATOR-5KW',   1),
  ('MOTOR-5KW',  'ROTOR-5KW',    1),
  ('MOTOR-5KW',  'BOLT-M10',     4),
  ('CASING-200', 'CASTING-200',  1),
  ('CASING-200', 'GASKET-200',   2),
  ('CASING-200', 'BOLT-M10',     6);
```

### The explosion

To build 10 pumps, how much of everything is needed, level by level?

```sql
WITH RECURSIVE explosion AS (
  -- anchor: the direct components of the top item, for an order of 10 pumps
  SELECT b.child_code AS item_code, 1 AS level,
         b.qty_per * 10 AS qty,
         ARRAY[b.child_code] AS path
  FROM bom_lines b
  WHERE b.parent_code = 'PUMP-100'
  UNION ALL
  -- recursive member: the components of every row found so far
  SELECT b.child_code, e.level + 1,
         e.qty * b.qty_per,                       -- quantities multiply down the tree
         e.path || b.child_code
  FROM explosion e
  JOIN bom_lines b ON b.parent_code = e.item_code
)
SELECT repeat('  ', e.level - 1) || e.item_code AS item, e.level,
       round(e.qty, 3) AS qty, i.uom
FROM explosion e
JOIN items i USING (item_code)
ORDER BY e.path;
```

```text
     item      | level |  qty   | uom
---------------+-------+--------+-----
 BOLT-M10      |     1 | 80.000 | EA
 CABLE-4C      |     1 | 25.000 | M
 CASING-200    |     1 | 10.000 | EA
   BOLT-M10    |     2 | 60.000 | EA
   CASTING-200 |     2 | 10.000 | EA
   GASKET-200  |     2 | 20.000 | EA
 IMPELLER-200  |     1 | 10.000 | EA
 MOTOR-5KW     |     1 | 10.000 | EA
   BOLT-M10    |     2 | 40.000 | EA
   ROTOR-5KW   |     2 | 10.000 | EA
   STATOR-5KW  |     2 | 10.000 | EA
(11 rows)
```

A recursive CTE has two parts joined by `UNION ALL`.

1. **The anchor** runs once and returns the pump's direct components, with quantities for 10 pumps.
2. **The recursive member** joins the rows found so far to `bom_lines`, to find *their* components. Each child's quantity is its parent's quantity times `qty_per`. Ten motors need 10 × 4 = 40 bolts.

PostgreSQL repeats step 2, each time feeding in only the rows produced by the previous round. Round one returns the five level-1 rows. Round two finds the six level-2 rows. Round three finds no children of stators, rotors, castings, gaskets or bolts, so it returns nothing and the query stops. Sorting by `path`, the array of codes from the top, prints each item directly under its parent. PostgreSQL (14 and later) can also produce that order itself with the standard `SEARCH DEPTH FIRST BY item_code SET ordering` clause, written after the CTE.

Purchasing does not want the tree. It wants one line per bought item, with the bolts from all three places added together:

```sql
WITH RECURSIVE explosion AS (
  SELECT b.child_code AS item_code, b.qty_per * 10 AS qty
  FROM bom_lines b
  WHERE b.parent_code = 'PUMP-100'
  UNION ALL
  SELECT b.child_code, e.qty * b.qty_per
  FROM explosion e
  JOIN bom_lines b ON b.parent_code = e.item_code
)
SELECT e.item_code, i.description, round(sum(e.qty), 3) AS required, i.uom
FROM explosion e
JOIN items i USING (item_code)
WHERE i.procurement = 'BUY'
GROUP BY e.item_code, i.description, i.uom
ORDER BY e.item_code;
```

```text
  item_code   |     description     | required | uom
--------------+---------------------+----------+-----
 BOLT-M10     | Hex bolt M10 x 40   |  180.000 | EA
 CABLE-4C     | Power cable, 4 core |   25.000 | M
 CASTING-200  | Casing casting, raw |   10.000 | EA
 GASKET-200   | Casing gasket       |   20.000 | EA
 IMPELLER-200 | Impeller 200 mm     |   10.000 | EA
 ROTOR-5KW    | Rotor 5 kW          |   10.000 | EA
 STATOR-5KW   | Stator 5 kW         |   10.000 | EA
(7 rows)
```

The 180 bolts are 80 for the pumps, 40 for the motors and 60 for the casings.

> **In the enterprise:** this is the core of **material requirements planning** (MRP). An ERP's MRP run starts from such an explosion, then subtracts stock and open orders, and adds lead times, lot sizes, scrap allowances and BOMs that change on a given date. Do not rebuild MRP. You will still write explosions for reports, cost roll-ups and integrations, and you need to read ones that others wrote.

### Where-used: walking up

When a supplier says the M10 bolt will be late, the question is which products are affected. That means walking the graph upwards, from child to parent:

```sql
WITH RECURSIVE where_used AS (
  SELECT b.parent_code, b.qty_per::numeric AS qty,           -- the cast matters: see below
         b.child_code || ' > ' || b.parent_code AS chain
  FROM bom_lines b
  WHERE b.child_code = 'BOLT-M10'
  UNION ALL
  SELECT b.parent_code, w.qty * b.qty_per,
         w.chain || ' > ' || b.parent_code
  FROM where_used w
  JOIN bom_lines b ON b.child_code = w.parent_code
)
SELECT chain, round(qty, 3) AS bolts_per_unit
FROM where_used
ORDER BY chain;
```

```text
              chain               | bolts_per_unit
----------------------------------+----------------
 BOLT-M10 > CASING-200            |          6.000
 BOLT-M10 > CASING-200 > PUMP-100 |          6.000
 BOLT-M10 > MOTOR-5KW             |          4.000
 BOLT-M10 > MOTOR-5KW > PUMP-100  |          4.000
 BOLT-M10 > PUMP-100              |          8.000
(5 rows)
```

Without the `::numeric` cast in the anchor, the query fails:

```text
ERROR:  recursive query "where_used" column 2 has type numeric(12,3) in non-recursive term but
    type numeric overall
HINT:  Cast the output of the non-recursive term to the correct type.
```

> **Pitfall:** the anchor returned `qty_per` as `numeric(12,3)`, but the multiplication in the recursive member produces plain `numeric`. Every column must have the same type in both parts. SQL Server enforces the same rule ("Types don't match between the anchor and the recursive part"), which is why T-SQL recursive CTEs are full of `CAST`s.

### Cycles

BOM data is typed in by people. Suppose someone enters, by mistake, that a rotor contains a motor:

```sql
INSERT INTO bom_lines VALUES ('ROTOR-5KW', 'MOTOR-5KW', 1);   -- a data-entry mistake
```

Now the motor contains a rotor that contains a motor, and the explosion above never stops. Each round finds more rows, until the query is cancelled or the server runs out of memory. The SQL-standard `CYCLE` clause (PostgreSQL 14 and later) tracks the items visited on each path and marks the row where one repeats:

```sql
WITH RECURSIVE explosion AS (
  SELECT b.child_code AS item_code, 1 AS level
  FROM bom_lines b
  WHERE b.parent_code = 'PUMP-100'
  UNION ALL
  SELECT b.child_code, e.level + 1
  FROM explosion e
  JOIN bom_lines b ON b.parent_code = e.item_code
) CYCLE item_code SET is_cycle USING visited
SELECT level, item_code, visited
FROM explosion
WHERE is_cycle;
```

```text
 level | item_code |                visited
-------+-----------+---------------------------------------
     3 | MOTOR-5KW | {(MOTOR-5KW),(ROTOR-5KW),(MOTOR-5KW)}
(1 row)
```

The `visited` column shows the loop: motor, rotor, motor. A portable alternative works in any database. Carry the path yourself, refuse to revisit an item on it, and cap the depth as a second safety net:

```sql
WITH RECURSIVE explosion AS (
  SELECT b.child_code AS item_code, 1 AS level, ARRAY[b.child_code] AS path
  FROM bom_lines b
  WHERE b.parent_code = 'PUMP-100'
  UNION ALL
  SELECT b.child_code, e.level + 1, e.path || b.child_code
  FROM explosion e
  JOIN bom_lines b ON b.parent_code = e.item_code
  WHERE b.child_code <> ALL (e.path)              -- never revisit an item on this path
    AND e.level < 25                              -- and never go deeper than any real BOM
)
SELECT count(*) AS rows_returned, max(level) AS deepest FROM explosion;
```

```text
 rows_returned | deepest
---------------+---------
            11 |       2
(1 row)
```

Both protect the query, but neither fixes the data. The real fix is to refuse the bad line when it is written. Before inserting the pair (parent P, child C), check that P cannot already be reached by walking down from C. That check is a recursive query, run in the same transaction as the insert.

### The same query in SQL Server and Oracle

You will meet both in existing systems. These versions follow the vendors' documentation and were not run for this book.

```sql
-- SQL Server (T-SQL)
WITH explosion (item_code, lvl, qty, path) AS (
  SELECT b.child_code, 1,
         CAST(b.qty_per * 10 AS decimal(18, 3)),
         CAST(b.child_code AS varchar(400))
  FROM bom_lines AS b
  WHERE b.parent_code = 'PUMP-100'
  UNION ALL
  SELECT b.child_code, e.lvl + 1,
         CAST(e.qty * b.qty_per AS decimal(18, 3)),   -- must match the anchor's type exactly
         CAST(e.path + '/' + b.child_code AS varchar(400))
  FROM explosion AS e
  JOIN bom_lines AS b ON b.parent_code = e.item_code
)
SELECT REPLICATE('  ', lvl - 1) + item_code AS item, lvl, qty
FROM explosion
ORDER BY path
OPTION (MAXRECURSION 50);        -- the default limit is 100; 0 removes it (never do that)
```

```sql
-- Oracle: CONNECT BY, the older syntax that fills existing PL/SQL code
SELECT LPAD(' ', 2 * (LEVEL - 1)) || child_code AS item,
       LEVEL AS lvl,
       qty_per,
       SYS_CONNECT_BY_PATH(child_code, '/') AS path
FROM bom_lines
START WITH parent_code = 'PUMP-100'
CONNECT BY NOCYCLE PRIOR child_code = parent_code
ORDER SIBLINGS BY child_code;
```

`CONNECT BY` walks the tree easily, but it cannot multiply quantities down the path. Oracle has supported recursive `WITH` since 11g Release 2, with its own `SEARCH` and `CYCLE` clauses. Use it for explosions.

## Window functions for operational data — 🔴 P1

Section 21.6 introduced `ROW_NUMBER`, `RANK`, `LAG`, `LEAD` and running totals. Operational data (stock ledgers, sensor readings, machine status events) uses them all the time. It also exposes their less obvious rules.

### A running balance, and the trap in the default frame

A stock ledger records every receipt (+) and issue (−). The balance after each movement is a running sum.

```sql
SET TIME ZONE 'Asia/Kolkata';
CREATE TABLE stock_movements (
  id        bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  item_code text NOT NULL,
  moved_at  timestamptz NOT NULL,
  qty       numeric(12,3) NOT NULL,             -- + receipt, - issue
  reference text NOT NULL
);
INSERT INTO stock_movements (item_code, moved_at, qty, reference) VALUES
  ('BOLT-M10',   '2026-12-14 09:00', 500, 'GRN-1001'),
  ('BOLT-M10',   '2026-12-15 11:30', -120, 'ISS-2001'),
  ('BOLT-M10',   '2026-12-16 10:00', -80, 'ISS-2002'),
  ('BOLT-M10',   '2026-12-16 10:00', -60, 'ISS-2003'),   -- posted in the same batch
  ('BOLT-M10',   '2026-12-17 15:45', 300, 'GRN-1002'),
  ('GASKET-200', '2026-12-14 09:00', 40, 'GRN-1001'),
  ('GASKET-200', '2026-12-16 14:00', -24, 'ISS-2004');
```

The obvious query gives a wrong answer:

```sql
SELECT reference, to_char(moved_at, 'DD Mon HH24:MI') AS moved, qty,
       sum(qty) OVER (PARTITION BY item_code ORDER BY moved_at) AS balance
FROM stock_movements
WHERE item_code = 'BOLT-M10'
ORDER BY moved_at, id;
```

```text
 reference |    moved     |   qty    | balance
-----------+--------------+----------+---------
 GRN-1001  | 14 Dec 09:00 |  500.000 | 500.000
 ISS-2001  | 15 Dec 11:30 | -120.000 | 380.000
 ISS-2002  | 16 Dec 10:00 |  -80.000 | 240.000
 ISS-2003  | 16 Dec 10:00 |  -60.000 | 240.000
 GRN-1002  | 17 Dec 15:45 |  300.000 | 540.000
(5 rows)
```

Issues ISS-2002 and ISS-2003 were posted in the same batch, with the same timestamp, and both show 240. The 300 that existed between them never appears. The cause is the default **window frame**. With an `ORDER BY`, the default frame is `RANGE BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW`, and `RANGE` includes every **peer**: every row with the same `ORDER BY` value as the current one. Both rows therefore sum the same set of rows. Fix it by making the order unique and saying which frame you mean:

```sql
SELECT reference, to_char(moved_at, 'DD Mon HH24:MI') AS moved, qty,
       sum(qty) OVER (PARTITION BY item_code ORDER BY moved_at, id
                      ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW) AS balance
FROM stock_movements
WHERE item_code = 'BOLT-M10'
ORDER BY moved_at, id;
```

```text
 reference |    moved     |   qty    | balance
-----------+--------------+----------+---------
 GRN-1001  | 14 Dec 09:00 |  500.000 | 500.000
 ISS-2001  | 15 Dec 11:30 | -120.000 | 380.000
 ISS-2002  | 16 Dec 10:00 |  -80.000 | 300.000
 ISS-2003  | 16 Dec 10:00 |  -60.000 | 240.000
 GRN-1002  | 17 Dec 15:45 |  300.000 | 540.000
(5 rows)
```

> **Pitfall:** a ledger whose running balance differs from the auditors' recalculation is worse than one that is simply wrong everywhere: nobody trusts any of it afterwards. Whenever a window has an `ORDER BY`, ask whether the order is unique. If it is not, add a tie-breaker, usually the primary key, and write the frame explicitly with `ROWS`.

### The latest reading per machine

Dashboards ask for "the current value of everything" all the time. There are three common ways to write it.

```sql
CREATE TABLE machines (
  machine text PRIMARY KEY,
  line    text NOT NULL
);
CREATE TABLE sensor_readings (
  machine       text NOT NULL REFERENCES machines,
  read_at       timestamptz NOT NULL,
  temperature_c numeric(5,1) NOT NULL,
  PRIMARY KEY (machine, read_at)          -- also serves "latest reading per machine"
);
INSERT INTO machines VALUES ('PRESS-1', 'LINE-A'), ('PRESS-2', 'LINE-A'), ('LATHE-1', 'LINE-B');
INSERT INTO sensor_readings VALUES
  ('PRESS-1', '2026-12-18 08:00', 61.0), ('PRESS-1', '2026-12-18 08:05', 62.0),
  ('PRESS-1', '2026-12-18 08:10', 63.0), ('PRESS-1', '2026-12-18 08:15', 75.0),
  ('PRESS-1', '2026-12-18 08:40', 64.0), ('PRESS-1', '2026-12-18 08:45', 65.0),
  ('PRESS-2', '2026-12-18 08:00', 58.5), ('PRESS-2', '2026-12-18 08:30', 59.0);
```

PostgreSQL's `DISTINCT ON` keeps the first row of each group in `ORDER BY` order:

```sql
SELECT DISTINCT ON (machine) machine, read_at, temperature_c
FROM sensor_readings
ORDER BY machine, read_at DESC;
```

```text
 machine |          read_at          | temperature_c
---------+---------------------------+---------------
 PRESS-1 | 2026-12-18 08:45:00+05:30 |          65.0
 PRESS-2 | 2026-12-18 08:30:00+05:30 |          59.0
(2 rows)
```

`ROW_NUMBER` is portable to every database, and it extends to the latest *three* readings (`rn <= 3`):

```sql
SELECT machine, read_at, temperature_c
FROM (
  SELECT r.*, row_number() OVER (PARTITION BY machine ORDER BY read_at DESC) AS rn
  FROM sensor_readings r
) ranked
WHERE rn = 1
ORDER BY machine;
```

```text
 machine |          read_at          | temperature_c
---------+---------------------------+---------------
 PRESS-1 | 2026-12-18 08:45:00+05:30 |          65.0
 PRESS-2 | 2026-12-18 08:30:00+05:30 |          59.0
(2 rows)
```

A `LATERAL` join runs a small subquery once per machine. With an index on `(machine, read_at)`, here the primary key, each run is a single index lookup:

```sql
SELECT m.machine, r.read_at, r.temperature_c
FROM machines m
LEFT JOIN LATERAL (
  SELECT s.read_at, s.temperature_c
  FROM sensor_readings s
  WHERE s.machine = m.machine
  ORDER BY s.read_at DESC
  LIMIT 1
) r ON true
ORDER BY m.machine;
```

```text
 machine |          read_at          | temperature_c
---------+---------------------------+---------------
 LATHE-1 |                           |
 PRESS-1 | 2026-12-18 08:45:00+05:30 |          65.0
 PRESS-2 | 2026-12-18 08:30:00+05:30 |          59.0
(3 rows)
```

| Approach | Strength | Weakness |
|---|---|---|
| `DISTINCT ON` | shortest to write | PostgreSQL only; only the top 1 per group |
| `ROW_NUMBER()` | every database; top *n* per group | numbers every reading before filtering, which is slow when there are millions |
| `LATERAL` / `OUTER APPLY` | one index probe per machine; keeps machines with no readings (`LATHE-1`) | needs a table of machines to drive it |

Only the `LATERAL` version shows `LATHE-1`, which has never reported. On a dashboard, the missing machine is often the most important row.

### Moving averages: rows or time?

A moving average smooths noisy sensor data. There are two kinds of frame, and they answer different questions:

```sql
SELECT to_char(read_at, 'HH24:MI') AS at, temperature_c AS temp,
       round(avg(temperature_c) OVER (ORDER BY read_at
             ROWS BETWEEN 2 PRECEDING AND CURRENT ROW), 1) AS last_3_readings,
       round(avg(temperature_c) OVER (ORDER BY read_at
             RANGE BETWEEN interval '10 minutes' PRECEDING AND CURRENT ROW), 1) AS last_10_min
FROM sensor_readings
WHERE machine = 'PRESS-1'
ORDER BY read_at;
```

```text
  at   | temp | last_3_readings | last_10_min
-------+------+-----------------+-------------
 08:00 | 61.0 |            61.0 |        61.0
 08:05 | 62.0 |            61.5 |        61.5
 08:10 | 63.0 |            62.0 |        62.0
 08:15 | 75.0 |            66.7 |        66.7
 08:40 | 64.0 |            67.3 |        64.0
 08:45 | 65.0 |            68.0 |        64.5
(6 rows)
```

The sensor was silent between 08:15 and 08:40. At 08:40, "the last three readings" still includes the 75.0 spike from 25 minutes earlier, so the value is 67.3. "The last ten minutes" includes only the new reading, 64.0. A `RANGE` frame with an interval offset (PostgreSQL 11 and later) measures distance in time, not rows. For irregular sensor data, that is almost always what an engineer means.

### Gaps and islands: from status events to downtime

Machines report status *changes*, not durations. Each event is valid until the next one, and repeated events with the same status (a controller re-sending DOWN) must merge. Grouping consecutive rows like this is the **gaps-and-islands** problem.

```sql
CREATE TABLE machine_events (
  machine text NOT NULL,
  at      timestamptz NOT NULL,
  status  text NOT NULL CHECK (status IN ('RUNNING', 'IDLE', 'DOWN')),
  PRIMARY KEY (machine, at)
);
INSERT INTO machine_events VALUES
  ('PRESS-1', '2026-12-18 06:00', 'RUNNING'),
  ('PRESS-1', '2026-12-18 07:10', 'DOWN'),
  ('PRESS-1', '2026-12-18 07:25', 'DOWN'),      -- the controller re-sent its status
  ('PRESS-1', '2026-12-18 07:40', 'RUNNING'),
  ('PRESS-1', '2026-12-18 09:05', 'IDLE'),
  ('PRESS-1', '2026-12-18 09:20', 'RUNNING'),
  ('PRESS-1', '2026-12-18 10:00', 'DOWN'),
  ('PRESS-1', '2026-12-18 10:45', 'RUNNING');
```

First, `LEAD` turns each event into a period that ends when the next event begins. The last period ends at the report's cut-off, 12:00:

```sql
SELECT status, to_char(at, 'HH24:MI') AS started,
       to_char(lead(at, 1, timestamptz '2026-12-18 12:00')
               OVER (PARTITION BY machine ORDER BY at), 'HH24:MI') AS ended
FROM machine_events
WHERE machine = 'PRESS-1'
ORDER BY at;
```

```text
 status  | started | ended
---------+---------+-------
 RUNNING | 06:00   | 07:10
 DOWN    | 07:10   | 07:25
 DOWN    | 07:25   | 07:40
 RUNNING | 07:40   | 09:05
 IDLE    | 09:05   | 09:20
 RUNNING | 09:20   | 10:00
 DOWN    | 10:00   | 10:45
 RUNNING | 10:45   | 12:00
(8 rows)
```

Next, flag each row whose status differs from the previous row's. A running sum of those flags numbers the islands, and grouping by island merges the two DOWN rows:

```sql
WITH periods AS (
  SELECT machine, status, at AS started_at,
         lead(at, 1, timestamptz '2026-12-18 12:00')
           OVER (PARTITION BY machine ORDER BY at) AS ended_at,
         CASE WHEN status IS DISTINCT FROM
                   lag(status) OVER (PARTITION BY machine ORDER BY at)
              THEN 1 ELSE 0 END AS starts_island
  FROM machine_events
  WHERE at >= '2026-12-18 06:00' AND at < '2026-12-18 12:00'
),
islands AS (
  SELECT *, sum(starts_island) OVER (PARTITION BY machine ORDER BY started_at) AS island
  FROM periods
)
SELECT machine, status,
       to_char(min(started_at), 'HH24:MI') AS from_time,
       to_char(max(ended_at), 'HH24:MI') AS to_time,
       max(ended_at) - min(started_at) AS duration
FROM islands
GROUP BY machine, island, status
ORDER BY machine, min(started_at);
```

```text
 machine | status  | from_time | to_time | duration
---------+---------+-----------+---------+----------
 PRESS-1 | RUNNING | 06:00     | 07:10   | 01:10:00
 PRESS-1 | DOWN    | 07:10     | 07:40   | 00:30:00
 PRESS-1 | RUNNING | 07:40     | 09:05   | 01:25:00
 PRESS-1 | IDLE    | 09:05     | 09:20   | 00:15:00
 PRESS-1 | RUNNING | 09:20     | 10:00   | 00:40:00
 PRESS-1 | DOWN    | 10:00     | 10:45   | 00:45:00
 PRESS-1 | RUNNING | 10:45     | 12:00   | 01:15:00
(7 rows)
```

```mermaid
gantt
  title PRESS-1 on 18 December: the islands as a timeline
  dateFormat HH:mm
  axisFormat %H:%M
  section Status
  RUNNING   :done, 06:00, 07:10
  DOWN      :crit, 07:10, 07:40
  RUNNING   :done, 07:40, 09:05
  IDLE      :active, 09:05, 09:20
  RUNNING   :done, 09:20, 10:00
  DOWN      :crit, 10:00, 10:45
  RUNNING   :done, 10:45, 12:00
```

For the total downtime you do not even need the islands, because durations simply add up. `FILTER` (covered in the next section) picks out one status:

```sql
WITH periods AS (
  SELECT machine, status,
         lead(at, 1, timestamptz '2026-12-18 12:00')
           OVER (PARTITION BY machine ORDER BY at) - at AS lasted
  FROM machine_events
  WHERE at >= '2026-12-18 06:00' AND at < '2026-12-18 12:00'
)
SELECT machine,
       sum(lasted) FILTER (WHERE status = 'DOWN') AS downtime,
       round(100 * extract(epoch FROM sum(lasted) FILTER (WHERE status = 'RUNNING'))
                 / extract(epoch FROM sum(lasted)), 1) AS running_pct
FROM periods
GROUP BY machine;
```

```text
 machine | downtime | running_pct
---------+----------+-------------
 PRESS-1 | 01:15:00 |        75.0
(1 row)
```

> **Professional note:** the query treats the first event at or after 06:00 as the start of the window. If the machine was already DOWN at 06:00 because of an event at 05:50, that time is lost. Real reports also fetch the last event *before* the window (a `LATERAL … ORDER BY at DESC LIMIT 1`) and clip its period to start at 06:00. Exercise 2 practises clipping with range types.

## Reports: time buckets, empty hours, shifts and time zones — 🔴 P1

Production reports group events by hour, shift and day, and every one of those groupings hides a trap. These listings use a table of production counts that a line controller posts a few times an hour:

```sql
SET TIME ZONE 'Asia/Kolkata';
CREATE TABLE production_counts (
  line       text NOT NULL,
  counted_at timestamptz NOT NULL,
  good       integer NOT NULL CHECK (good >= 0),
  scrap      integer NOT NULL CHECK (scrap >= 0),
  PRIMARY KEY (line, counted_at)
);
INSERT INTO production_counts VALUES
  ('LINE-A', '2026-12-18 06:40', 52, 1), ('LINE-A', '2026-12-18 07:15', 30, 0),
  ('LINE-A', '2026-12-18 07:50', 28, 2), ('LINE-A', '2026-12-18 08:30', 55, 1),
  -- no counts between 09:00 and 10:00: a die change on LINE-A
  ('LINE-A', '2026-12-18 10:20', 41, 3), ('LINE-A', '2026-12-18 11:05', 57, 0),
  ('LINE-A', '2026-12-18 15:00', 60, 2), ('LINE-A', '2026-12-18 23:30', 44, 1),
  ('LINE-A', '2026-12-19 02:30', 39, 4),
  ('LINE-B', '2026-12-18 07:00', 20, 2), ('LINE-B', '2026-12-18 16:10', 25, 0),
  ('LINE-B', '2026-12-19 01:00', 18, 3);
```

The first statement sets the session's time zone. Timestamps written without an offset, such as `'2026-12-18 06:40'`, are read in that zone, and results are displayed in it. More on that at the end of this section.

### Every hour, including the empty ones

A plant manager wants output per hour, and an hour with no output is the most interesting row. `GROUP BY date_trunc('hour', counted_at)` cannot produce a row for an hour that has no data. So generate the hours first and join the data to them:

```sql
SELECT to_char(h.hour_start, 'HH24:MI') AS hour,
       coalesce(sum(p.good), 0)  AS good,
       coalesce(sum(p.scrap), 0) AS scrap
FROM generate_series(timestamptz '2026-12-18 06:00',
                     timestamptz '2026-12-18 11:00',
                     interval '1 hour') AS h(hour_start)
LEFT JOIN production_counts p
       ON p.line = 'LINE-A'                     -- in ON, not WHERE: keep empty hours
      AND p.counted_at >= h.hour_start
      AND p.counted_at <  h.hour_start + interval '1 hour'
GROUP BY h.hour_start
ORDER BY h.hour_start;
```

```text
 hour  | good | scrap
-------+------+-------
 06:00 |   52 |     1
 07:00 |   58 |     2
 08:00 |   55 |     1
 09:00 |    0 |     0
 10:00 |   41 |     3
 11:00 |   57 |     0
(6 rows)
```

The 09:00 row is there with zeros: the die change. Notice where the line filter sits. Move it from `ON` to `WHERE` and the empty hour disappears again:

```sql
SELECT to_char(h.hour_start, 'HH24:MI') AS hour, coalesce(sum(p.good), 0) AS good
FROM generate_series(timestamptz '2026-12-18 06:00', timestamptz '2026-12-18 11:00',
                     interval '1 hour') AS h(hour_start)
LEFT JOIN production_counts p
       ON p.counted_at >= h.hour_start AND p.counted_at < h.hour_start + interval '1 hour'
WHERE p.line = 'LINE-A'
GROUP BY h.hour_start
ORDER BY h.hour_start;
```

```text
 hour  | good
-------+------
 06:00 |   52
 07:00 |   58
 08:00 |   55
 10:00 |   41
 11:00 |   57
(5 rows)
```

For the empty hour, the `LEFT JOIN` produces a row with `p.line` NULL, and `WHERE p.line = 'LINE-A'` removes it. Conditions on the optional side of an outer join belong in `ON` (Section 21.4). For buckets that are not whole hours, `date_bin` (PostgreSQL 14 and later) rounds a timestamp down to any interval, counted from an origin you choose:

```sql
SET TIME ZONE 'Asia/Kolkata';
SELECT to_char(date_bin(interval '15 minutes', counted_at, timestamptz '2026-12-18 06:00'),
               'HH24:MI') AS slot,
       sum(good) AS good
FROM production_counts
WHERE line = 'LINE-A' AND counted_at < '2026-12-18 08:00'
GROUP BY 1
ORDER BY 1;
```

```text
 slot  | good
-------+------
 06:30 |   52
 07:15 |   30
 07:45 |   28
(3 rows)
```

### Shifts that cross midnight

This plant runs three shifts: A from 06:00 to 14:00, B from 14:00 to 22:00, and C from 22:00 to 06:00. Shift C crosses midnight, so its counts after midnight belong to the *previous* production day. Keep the shift calendar in a table, because plants change it, and do the assignment once, in a view:

```sql
CREATE TABLE shifts (
  shift  text PRIMARY KEY,
  starts time NOT NULL,
  ends   time NOT NULL,            -- earlier than starts when the shift crosses midnight
  CHECK (starts <> ends)
);
INSERT INTO shifts VALUES
  ('A', '06:00', '14:00'), ('B', '14:00', '22:00'), ('C', '22:00', '06:00');

CREATE VIEW counts_by_shift AS
SELECT p.line, p.counted_at,
       -- the plant's production day starts at 06:00 local time
       ((p.counted_at AT TIME ZONE 'Asia/Kolkata') - interval '6 hours')::date
         AS production_day,
       s.shift, p.good, p.scrap
FROM production_counts p
JOIN shifts s
  ON CASE WHEN s.starts < s.ends
          THEN (p.counted_at AT TIME ZONE 'Asia/Kolkata')::time >= s.starts
           AND (p.counted_at AT TIME ZONE 'Asia/Kolkata')::time <  s.ends
          ELSE (p.counted_at AT TIME ZONE 'Asia/Kolkata')::time >= s.starts
            OR (p.counted_at AT TIME ZONE 'Asia/Kolkata')::time <  s.ends
     END;

SELECT line, to_char(counted_at, 'DD Mon HH24:MI') AS counted, production_day, shift, good
FROM counts_by_shift
WHERE line = 'LINE-A' AND counted_at >= '2026-12-18 14:00'
ORDER BY counted_at;
```

The view's join has to handle two cases. For a normal shift, the time must fall between start and end. For a shift that crosses midnight, it must be after the start *or* before the end. The production day is the local date after subtracting six hours, because the plant's day starts at 06:00. The count at 02:30 on 19 December lands in shift C of 18 December:

```text
  line  |   counted    | production_day | shift | good
--------+--------------+----------------+-------+------
 LINE-A | 18 Dec 15:00 | 2026-12-18     | B     |   60
 LINE-A | 18 Dec 23:30 | 2026-12-18     | C     |   44
 LINE-A | 19 Dec 02:30 | 2026-12-18     | C     |   39
(3 rows)
```

### Subtotals with ROLLUP

`GROUP BY ROLLUP (line, shift)` produces the per-shift rows, a subtotal per line and a grand total, all in one query. In the subtotal rows the rolled-up column is NULL. `grouping(column)` returns 1 in exactly those rows, so it can label them, and unlike a test for NULL it is not confused by real NULLs in the data:

```sql
SELECT CASE WHEN grouping(line) = 1 THEN 'All lines' ELSE line END AS line,
       CASE WHEN grouping(shift) = 1 THEN 'All' ELSE shift END AS shift,
       sum(good) AS good, sum(scrap) AS scrap,
       round(100.0 * sum(scrap) / nullif(sum(good) + sum(scrap), 0), 2) AS scrap_pct
FROM counts_by_shift
WHERE production_day = '2026-12-18'
GROUP BY ROLLUP (line, shift)
ORDER BY grouping(line), line, grouping(shift), shift;
```

```text
   line    | shift | good | scrap | scrap_pct
-----------+-------+------+-------+-----------
 LINE-A    | A     |  263 |     7 |      2.59
 LINE-A    | B     |   60 |     2 |      3.23
 LINE-A    | C     |   83 |     5 |      5.68
 LINE-A    | All   |  406 |    14 |      3.33
 LINE-B    | A     |   20 |     2 |      9.09
 LINE-B    | B     |   25 |     0 |      0.00
 LINE-B    | C     |   18 |     3 |     14.29
 LINE-B    | All   |   63 |     5 |      7.35
 All lines | All   |  469 |    19 |      3.89
(9 rows)
```

`GROUPING SETS ((line, shift), (shift), ())` lets you choose exactly which subtotals you want, and `CUBE (line, shift)` gives every combination. Notice `nullif(…, 0)` in the scrap percentage: it turns a zero divisor into NULL, so a shift with no output shows an empty cell instead of failing the whole report with "division by zero".

### Shifts as columns: conditional aggregation

To put shifts side by side, aggregate with a condition. PostgreSQL has the standard `FILTER` clause:

```sql
SELECT line,
       sum(good) FILTER (WHERE shift = 'A') AS a,
       sum(good) FILTER (WHERE shift = 'B') AS b,
       sum(good) FILTER (WHERE shift = 'C') AS c,
       sum(good) AS total
FROM counts_by_shift
WHERE production_day = '2026-12-18'
GROUP BY line
ORDER BY line;
```

Every database can do the same with `CASE` inside the aggregate. This is the version to use in SQL Server, Oracle and MySQL, and both versions give the same result:

```sql
SELECT line,
       sum(CASE WHEN shift = 'A' THEN good ELSE 0 END) AS a,
       sum(CASE WHEN shift = 'B' THEN good ELSE 0 END) AS b,
       sum(CASE WHEN shift = 'C' THEN good ELSE 0 END) AS c,
       sum(good) AS total
FROM counts_by_shift
WHERE production_day = '2026-12-18'
GROUP BY line
ORDER BY line;
```

```text
  line  |  a  | b  | c  | total
--------+-----+----+----+-------
 LINE-A | 263 | 60 | 83 |   406
 LINE-B |  20 | 25 | 18 |    63
(2 rows)
```

(Oracle and SQL Server also have a `PIVOT` operator, but the `CASE` form is portable and easier to extend.)

Window functions can run over the *result* of a `GROUP BY`. `sum(sum(scrap)) OVER ()` is the total of the per-line totals, which gives each line's share of the plant's scrap:

```sql
SELECT line, sum(scrap) AS scrap,
       round(100.0 * sum(scrap) / sum(sum(scrap)) OVER (), 1) AS pct_of_plant_scrap
FROM counts_by_shift
WHERE production_day = '2026-12-18'
GROUP BY line
ORDER BY line;
```

```text
  line  | scrap | pct_of_plant_scrap
--------+-------+--------------------
 LINE-A |    14 |               73.7
 LINE-B |     5 |               26.3
(2 rows)
```

### Time zones

PostgreSQL's `timestamptz` stores an absolute instant, internally in UTC. It is converted to the session's time zone only for display and for date arithmetic. `timestamp` (without time zone) stores a wall-clock reading with no zone, which is right for a shift's start time but wrong for an event. Most servers and containers run in UTC. Here is what happens to a count recorded at 02:30 in Nagpur when a report runs on such a server:

```sql
SET TIME ZONE 'UTC';                      -- what most cloud servers and containers use
SELECT ts::date                                AS date_in_session_zone,
       (ts AT TIME ZONE 'Asia/Kolkata')::date  AS date_in_plant_zone,
       date_trunc('day', ts, 'Asia/Kolkata')   AS plant_day_starts
FROM (VALUES (timestamptz '2026-12-18 02:30+05:30')) AS v(ts);
```

```text
 date_in_session_zone | date_in_plant_zone |    plant_day_starts
----------------------+--------------------+------------------------
 2026-12-17           | 2026-12-18         | 2026-12-17 18:30:00+00
(1 row)
```

In UTC that instant is 21:00 on 17 December, so `ts::date` and a plain `date_trunc('day', ts)` put it on the wrong day. The plant's day, which began at 18:30 UTC, is the right answer. Three rules prevent the whole class of bug:

- store events as `timestamptz` (or the equivalent: `datetimeoffset` in SQL Server, `TIMESTAMP WITH TIME ZONE` in Oracle);
- in reports, convert to the plant's zone explicitly, with `AT TIME ZONE 'Asia/Kolkata'` or the three-argument `date_trunc`, and never rely on the server's setting;
- name time zones, as in `'Asia/Kolkata'`, rather than writing fixed offsets such as `+05:30`. India has no daylight saving time, but a company with sites abroad will have zones that do.

## Writing data safely: upserts, MERGE and RETURNING — 🔴 P1

### Insert or update: ON CONFLICT

A summary table keeps one row per line per day:

```sql
CREATE TABLE daily_output (
  line  text NOT NULL,
  day   date NOT NULL,
  good  integer NOT NULL,
  scrap integer NOT NULL,
  PRIMARY KEY (line, day)
);
```

`INSERT … ON CONFLICT` inserts the row, or updates the existing one if a row with the same key is already there, as a single atomic statement. That stays correct even when two sessions run it at the same moment. Inside `DO UPDATE`, `excluded` is the row you tried to insert:

```sql
INSERT INTO daily_output AS d (line, day, good, scrap)
VALUES ('LINE-A', '2026-12-18', 120, 3)
ON CONFLICT (line, day) DO UPDATE
   SET good  = d.good  + excluded.good,           -- excluded = the row we tried to insert
       scrap = d.scrap + excluded.scrap
RETURNING old.good AS good_before, new.good AS good_after;
```

```text
 good_before | good_after
-------------+------------
             |        120
(1 row)
```

Run exactly the same statement again:

```text
 good_before | good_after
-------------+------------
         120 |        240
(1 row)
```

The first run inserted 120. The second found the row and added another 120. An *additive* upsert like this is not idempotent, so if a message is delivered twice, production is counted twice. Chapter 20 covered idempotent processing. Exercise 4 builds the other approach: recompute the total from the source and *replace* the value.

A batch with the same key twice is refused:

```sql
INSERT INTO daily_output AS d (line, day, good, scrap)
VALUES ('LINE-B', '2026-12-18', 50, 1),
       ('LINE-B', '2026-12-18', 70, 2)
ON CONFLICT (line, day) DO UPDATE
   SET good = d.good + excluded.good, scrap = d.scrap + excluded.scrap;
```

```text
ERROR:  ON CONFLICT DO UPDATE command cannot affect row a second time
HINT:  Ensure that no rows proposed for insertion within the same command have duplicate
    constrained values.
```

PostgreSQL will not update one row twice in a single statement, because the result would depend on the order of the rows. Combine the batch first:

```sql
INSERT INTO daily_output AS d (line, day, good, scrap)
SELECT line, day, sum(good), sum(scrap)
FROM (VALUES ('LINE-B', date '2026-12-18', 50, 1),
             ('LINE-B', date '2026-12-18', 70, 2)) AS batch(line, day, good, scrap)
GROUP BY line, day
ON CONFLICT (line, day) DO UPDATE
   SET good = d.good + excluded.good, scrap = d.scrap + excluded.scrap
RETURNING line, good, scrap;
```

```text
  line  | good | scrap
--------+------+-------
 LINE-B |  120 |     3
(1 row)
```

`DO NOTHING` is the tool for loading data that may already be there, such as sensor readings re-sent after a network failure. `RETURNING` then reports only the rows that were actually inserted, which is the number a load job should log:

```sql
CREATE TABLE sensor_readings (
  machine       text NOT NULL,
  read_at       timestamptz NOT NULL,
  temperature_c numeric(5,1) NOT NULL,
  PRIMARY KEY (machine, read_at)
);
SET TIME ZONE 'Asia/Kolkata';
INSERT INTO sensor_readings VALUES ('PRESS-1', '2026-12-18 08:00', 61.0);
```

```sql
INSERT INTO sensor_readings (machine, read_at, temperature_c)
VALUES ('PRESS-1', '2026-12-18 08:00', 61.0),       -- already loaded
       ('PRESS-1', '2026-12-18 08:50', 66.0)        -- new
ON CONFLICT (machine, read_at) DO NOTHING
RETURNING machine, read_at;
```

```text
 machine |          read_at
---------+---------------------------
 PRESS-1 | 2026-12-18 08:50:00+05:30
(1 row)
```

### MERGE: synchronising a table with a source

`MERGE` (PostgreSQL 15 and later; standard SQL, and also in SQL Server and Oracle) compares a target with a source and decides per row whether to update, insert or delete. It is the natural tool for applying a supplier's new price list:

```sql
CREATE TABLE supplier_prices (
  supplier_code text NOT NULL,
  item_code     text NOT NULL,
  unit_price    numeric(12,2) NOT NULL CHECK (unit_price > 0),
  PRIMARY KEY (supplier_code, item_code)
);
INSERT INTO supplier_prices VALUES
  ('SUP-17', 'BOLT-M10', 4.50), ('SUP-17', 'GASKET-200', 38.00),
  ('SUP-17', 'CABLE-4C', 92.00), ('SUP-22', 'BOLT-M10', 4.60);

-- the supplier's new price list, already validated and loaded into a staging table
CREATE TABLE price_upload (
  item_code  text PRIMARY KEY,
  unit_price numeric(12,2) NOT NULL
);
INSERT INTO price_upload VALUES
  ('BOLT-M10', 4.75), ('GASKET-200', 38.00), ('IMPELLER-200', 1450.00);
```

```sql
MERGE INTO supplier_prices AS t
USING price_upload AS s
   ON t.supplier_code = 'SUP-17' AND t.item_code = s.item_code
WHEN MATCHED AND t.unit_price <> s.unit_price THEN
  UPDATE SET unit_price = s.unit_price
WHEN NOT MATCHED BY TARGET THEN
  INSERT (supplier_code, item_code, unit_price) VALUES ('SUP-17', s.item_code, s.unit_price)
WHEN NOT MATCHED BY SOURCE AND t.supplier_code = 'SUP-17' THEN
  DELETE
RETURNING merge_action() AS action, t.item_code,
          old.unit_price AS old_price, new.unit_price AS new_price;
```

```text
 action |  item_code   | old_price | new_price
--------+--------------+-----------+-----------
 UPDATE | BOLT-M10     |      4.50 |      4.75
 DELETE | CABLE-4C     |     92.00 |
 INSERT | IMPELLER-200 |           |   1450.00
(3 rows)
```

`merge_action()` (PostgreSQL 17 and later) tells you what happened to each row. Gaskets did not change, so they are not touched. Look at the condition on the `DELETE` branch. `NOT MATCHED BY SOURCE` means "a target row that no source row matched". The upload contains only SUP-17's items, so *every other supplier's* rows are unmatched too. Without the extra condition, this is what the statement would have done:

```sql
BEGIN;
MERGE INTO supplier_prices AS t
USING price_upload AS s
   ON t.supplier_code = 'SUP-17' AND t.item_code = s.item_code
WHEN MATCHED AND t.unit_price <> s.unit_price THEN
  UPDATE SET unit_price = s.unit_price
WHEN NOT MATCHED BY TARGET THEN
  INSERT (supplier_code, item_code, unit_price) VALUES ('SUP-17', s.item_code, s.unit_price)
WHEN NOT MATCHED BY SOURCE THEN                     -- no supplier condition
  DELETE
RETURNING merge_action() AS action, t.supplier_code, t.item_code;
```

```text
 action | supplier_code |  item_code
--------+---------------+--------------
 UPDATE | SUP-17        | BOLT-M10
 DELETE | SUP-17        | CABLE-4C
 DELETE | SUP-22        | BOLT-M10
 INSERT | SUP-17        | IMPELLER-200
(4 rows)
```

The run above was rolled back, so SUP-22's price for BOLT-M10 is safe:

```sql
SELECT * FROM supplier_prices ORDER BY supplier_code, item_code;
```

```text
 supplier_code |  item_code   | unit_price
---------------+--------------+------------
 SUP-17        | BOLT-M10     |       4.75
 SUP-17        | GASKET-200   |      38.00
 SUP-17        | IMPELLER-200 |    1450.00
 SUP-22        | BOLT-M10     |       4.60
(4 rows)
```

> **When not to use:** `MERGE` is not the tool for concurrent upserts. PostgreSQL's documentation warns that if another session inserts a matching row at the same time, `MERGE` can fail with a unique-key violation instead of switching to its update branch. `INSERT … ON CONFLICT` is designed to handle exactly that race. In SQL Server, `MERGE` used for upserts needs `WITH (HOLDLOCK)` on the target to be safe under concurrency, and many teams avoid it for upserts altogether. Use `MERGE` for batch synchronisation that runs alone, and `ON CONFLICT` for upserts that requests run concurrently.

### Updates that join another table

`UPDATE … FROM` updates rows using values from another table, here a standard-cost upload. `IS DISTINCT FROM` skips rows whose value would not change (it treats NULLs as comparable values; see the NULL section), and `RETURNING` shows the difference:

```sql
CREATE TABLE item_costs (
  item_code     text PRIMARY KEY,
  standard_cost numeric(12,2) NOT NULL
);
INSERT INTO item_costs VALUES ('BOLT-M10', 4.40), ('GASKET-200', 36.00);
CREATE TABLE cost_upload (item_code text NOT NULL, standard_cost numeric(12,2) NOT NULL);
INSERT INTO cost_upload VALUES ('BOLT-M10', 4.55), ('GASKET-200', 36.00);
```

```sql
UPDATE item_costs c
SET standard_cost = u.standard_cost
FROM cost_upload u
WHERE u.item_code = c.item_code
  AND c.standard_cost IS DISTINCT FROM u.standard_cost     -- skip rows that would not change
RETURNING c.item_code, old.standard_cost AS was, new.standard_cost AS now;
```

```text
 item_code | was  | now
-----------+------+------
 BOLT-M10  | 4.40 | 4.55
(1 row)
```

Now suppose the upload file contains the same item twice, with two different costs:

```sql
TRUNCATE cost_upload;
INSERT INTO cost_upload VALUES ('BOLT-M10', 4.60), ('BOLT-M10', 4.70);  -- same item twice
```

`MERGE` refuses:

```sql
MERGE INTO item_costs c
USING cost_upload u ON u.item_code = c.item_code
WHEN MATCHED AND c.standard_cost IS DISTINCT FROM u.standard_cost THEN
  UPDATE SET standard_cost = u.standard_cost;
```

```text
ERROR:  MERGE command cannot affect row a second time
HINT:  Ensure that not more than one source row matches any one target row.
```

`UPDATE … FROM` does not:

```sql
UPDATE item_costs c
SET standard_cost = u.standard_cost
FROM cost_upload u
WHERE u.item_code = c.item_code
  AND c.standard_cost IS DISTINCT FROM u.standard_cost
RETURNING c.item_code, old.standard_cost AS was, new.standard_cost AS now;
```

```text
 item_code | was  | now
-----------+------+------
 BOLT-M10  | 4.55 | 4.60
(1 row)
```

The `UPDATE` succeeded. It used *one* of the two matching rows, and PostgreSQL's documentation says plainly that which one is not predictable. Nothing failed, so nobody noticed. Deduplicate sources before joining them into an update, with a unique constraint on the staging table or a `GROUP BY` that rejects conflicts. Alternatively, use `MERGE`, which turns the ambiguity into an error.

In the other dialects, SQL Server returns changed rows with `OUTPUT inserted.col, deleted.col`. MySQL has no `RETURNING`, and its upsert is `INSERT … ON DUPLICATE KEY UPDATE`, which refers to the proposed row as `VALUES(col)` in older code and through a row alias in 8.0.19 and later.

## Constraints that enforce business rules — 🔴 P1

Validation in the application gives users good error messages. Constraints in the database make the rule true for *every* writer: the application, the nightly import, the integration with another system, and the developer with a SQL console. When a rule matters, have both. The database's error codes then map cleanly to HTTP responses (Chapter 20). `23505` (unique violation) and `23P01` (exclusion violation) usually become 409 Conflict. `23514` (check violation) and `23503` (foreign key violation) usually become 422 or 409, depending on whether the request itself was invalid or conflicts with existing data.

### Name your constraints

A constraint's name appears in every error message. `grn_expiry_after_receipt` tells the on-call engineer what went wrong. `goods_receipts_check1` does not:

```sql
CREATE TABLE goods_receipts (
  grn_no      text PRIMARY KEY,
  item_code   text NOT NULL,
  qty         numeric(12,3) NOT NULL CONSTRAINT grn_qty_positive CHECK (qty > 0),
  received_on date NOT NULL,
  expires_on  date,
  CONSTRAINT grn_expiry_after_receipt CHECK (expires_on IS NULL OR expires_on > received_on)
);
INSERT INTO goods_receipts VALUES ('GRN-1003', 'GASKET-200', 50, '2026-12-18', '2026-12-01');
```

```text
ERROR:  new row for relation "goods_receipts" violates check constraint
    "grn_expiry_after_receipt"
DETAIL:  Failing row contains (GRN-1003, GASKET-200, 50.000, 2026-12-18, 2026-12-01).
```

### Partial unique index: "at most one open"

Each line may have many shift runs, but only one *open* run at a time. A unique index with a `WHERE` clause covers only the rows that match it:

```sql
SET TIME ZONE 'Asia/Kolkata';
CREATE TABLE shift_runs (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  line       text NOT NULL,
  opened_at  timestamptz NOT NULL,
  closed_at  timestamptz,
  CHECK (closed_at IS NULL OR closed_at > opened_at)
);
-- at most one OPEN run per line; closed runs are not restricted
CREATE UNIQUE INDEX shift_runs_one_open ON shift_runs (line) WHERE closed_at IS NULL;

INSERT INTO shift_runs (line, opened_at, closed_at)
VALUES ('LINE-A', '2026-12-18 06:00', '2026-12-18 14:00'),
       ('LINE-A', '2026-12-18 14:00', NULL);
```

```sql
INSERT INTO shift_runs (line, opened_at) VALUES ('LINE-A', '2026-12-18 14:05');
```

```text
ERROR:  duplicate key value violates unique constraint "shift_runs_one_open"
DETAIL:  Key (line)=(LINE-A) already exists.
```

The same pattern covers "one default address per customer", "one active price per item and supplier" and "one draft per instrument" (Exercise 5).

### Exclusion constraints: no overlapping periods

A unique index compares values with `=`. An **exclusion constraint** can use any operator. Here two rows conflict when the machine is equal *and* the time ranges overlap (`&&`):

```sql
CREATE EXTENSION IF NOT EXISTS btree_gist;     -- lets a GiST index handle "=" on text
CREATE TABLE maintenance_windows (
  machine text NOT NULL,
  during  tstzrange NOT NULL,                  -- '[start, end)': start included, end excluded
  reason  text NOT NULL,
  CONSTRAINT no_overlapping_maintenance
    EXCLUDE USING gist (machine WITH =, during WITH &&)
);
INSERT INTO maintenance_windows VALUES
  ('PRESS-1', '[2026-12-20 08:00, 2026-12-20 12:00)', 'Hydraulic seal change'),
  ('PRESS-1', '[2026-12-20 12:00, 2026-12-20 13:00)', 'Calibration');  -- touches, no overlap
INSERT INTO maintenance_windows VALUES
  ('PRESS-1', '[2026-12-20 11:00, 2026-12-20 15:00)', 'Die inspection');
```

```text
ERROR:  conflicting key value violates exclusion constraint "no_overlapping_maintenance"
DETAIL:  Key (machine, during)=(PRESS-1, ["2026-12-20 11:00:00+05:30","2026-12-20
    15:00:00+05:30")) conflicts with existing key (machine, during)=(PRESS-1, ["2026-12-20
    08:00:00+05:30","2026-12-20 12:00:00+05:30")).
```

The 08:00–12:00 window and the 12:00–13:00 window are both accepted. The ranges are half-open (`[start, end)`): the start is included and the end is not, so windows that touch do not overlap. The third window conflicts and is refused, and the error names the window it collided with. Doing this check in application code requires locking to be correct under concurrency. As a constraint, it is correct automatically. The `btree_gist` extension lets the index handle the `=` on a text column. It ships with PostgreSQL, and the managed services of the major clouds support it, although Azure Database for PostgreSQL requires adding it to the server's list of allowed extensions first.

### NULLs in unique constraints

By default a unique constraint treats NULLs as *distinct*, so it never stops two NULLs. Stock that is not managed in batches has a NULL batch number, and the constraint does not stop two rows of it:

```sql
CREATE TABLE stock_lots (
  item_code text NOT NULL,
  plant     text NOT NULL,
  batch_no  text,                               -- NULL for items not managed in batches
  qty       numeric(12,3) NOT NULL,
  UNIQUE (item_code, plant, batch_no)
);
INSERT INTO stock_lots VALUES ('BOLT-M10', 'NGP1', NULL, 100), ('BOLT-M10', 'NGP1', NULL, 40);
SELECT * FROM stock_lots;
```

```text
 item_code | plant | batch_no |   qty
-----------+-------+----------+---------
 BOLT-M10  | NGP1  |          | 100.000
 BOLT-M10  | NGP1  |          |  40.000
(2 rows)
```

`NULLS NOT DISTINCT` (PostgreSQL 15 and later) makes NULL count as a value:

```sql
DROP TABLE stock_lots;
CREATE TABLE stock_lots (
  item_code text NOT NULL,
  plant     text NOT NULL,
  batch_no  text,
  qty       numeric(12,3) NOT NULL,
  UNIQUE NULLS NOT DISTINCT (item_code, plant, batch_no)
);
INSERT INTO stock_lots VALUES ('BOLT-M10', 'NGP1', NULL, 100), ('BOLT-M10', 'NGP1', NULL, 40);
```

```text
ERROR:  duplicate key value violates unique constraint "stock_lots_item_code_plant_batch_no_key"
DETAIL:  Key (item_code, plant, batch_no)=(BOLT-M10, NGP1, null) already exists.
```

Other databases differ. SQL Server's unique constraints already allow only one NULL, and the usual workaround to allow many is a filtered index with `WHERE col IS NOT NULL`. Know which behaviour your database has before relying on it.

### Deferred checking: renumbering steps

A routing lists the steps for making an item: 10, 20, 30. Inserting a step before 10 means renumbering all of them:

```sql
CREATE TABLE routing_steps (
  routing   text NOT NULL,
  step_no   integer NOT NULL,
  operation text NOT NULL,
  CONSTRAINT routing_step_unique UNIQUE (routing, step_no)
);
INSERT INTO routing_steps VALUES
  ('R-PUMP', 10, 'Machine casing'), ('R-PUMP', 20, 'Fit impeller'), ('R-PUMP', 30, 'Test');
```

```sql
UPDATE routing_steps SET step_no = step_no + 10 WHERE routing = 'R-PUMP';
```

```text
ERROR:  duplicate key value violates unique constraint "routing_step_unique"
DETAIL:  Key (routing, step_no)=(R-PUMP, 20) already exists.
```

PostgreSQL checks an ordinary unique constraint after *each row*, and when step 10 became 20, step 20 still existed. Declared `DEFERRABLE`, the constraint is checked at the end of the statement instead. That is what the SQL standard specifies, and the renumbering works:

```sql
ALTER TABLE routing_steps DROP CONSTRAINT routing_step_unique;
ALTER TABLE routing_steps ADD CONSTRAINT routing_step_unique
  UNIQUE (routing, step_no) DEFERRABLE INITIALLY IMMEDIATE;   -- checked at end of statement
UPDATE routing_steps SET step_no = step_no + 10 WHERE routing = 'R-PUMP'
RETURNING *;
```

```text
 routing | step_no |   operation
---------+---------+----------------
 R-PUMP  |      20 | Machine casing
 R-PUMP  |      30 | Fit impeller
 R-PUMP  |      40 | Test
(3 rows)
```

`DEFERRABLE INITIALLY DEFERRED`, or `SET CONSTRAINTS … DEFERRED` inside a transaction, postpones the check until `COMMIT`. That is useful when two tables refer to each other.

### Foreign keys: choose the delete behaviour

```sql
CREATE TABLE requisitions (
  id     bigint PRIMARY KEY,
  status text NOT NULL
);
CREATE TABLE requisition_lines (
  requisition_id bigint NOT NULL REFERENCES requisitions ON DELETE CASCADE,  -- owned rows
  line_no        integer NOT NULL,
  item_code      text NOT NULL,
  PRIMARY KEY (requisition_id, line_no)
);
CREATE TABLE purchase_orders (
  po_no          text PRIMARY KEY,
  requisition_id bigint REFERENCES requisitions ON DELETE RESTRICT   -- history: never cascade
);
CREATE INDEX purchase_orders_requisition ON purchase_orders (requisition_id);
INSERT INTO requisitions VALUES (1, 'APPROVED');
INSERT INTO requisition_lines VALUES (1, 1, 'BOLT-M10');
INSERT INTO purchase_orders VALUES ('PO-5001', 1);
```

```sql
DELETE FROM requisitions WHERE id = 1;
```

```text
ERROR:  update or delete on table "requisitions" violates RESTRICT setting of foreign key
    constraint "purchase_orders_requisition_id_fkey" on table "purchase_orders"
DETAIL:  Key (id)=(1) is referenced from table "purchase_orders".
```

Requisition lines belong to their requisition, so deleting the requisition may delete them (`CASCADE`). A purchase order is a separate legal document with its own history. It must stop the delete (`RESTRICT`, or the default `NO ACTION`, which differs only in that its check can be deferred to the end of the transaction). Once the purchase order is gone, the requisition can go, and its lines go with it:

```sql
DELETE FROM purchase_orders WHERE po_no = 'PO-5001';
DELETE FROM requisitions WHERE id = 1;
SELECT count(*) AS lines_left FROM requisition_lines;
```

```text
 lines_left
------------
          0
(1 row)
```

> **In the enterprise:** documents such as orders, receipts and invoices are rarely deleted at all. They are cancelled or reversed with another document, so the history stays auditable. Use `CASCADE` only for rows that are truly part of their parent, and index every foreign-key column, as the catalog query at the start of this half showed.

### Generated columns

A generated column is computed from other columns of the same row, so it can never disagree with them:

```sql
CREATE TABLE po_lines (
  po_no      text NOT NULL,
  line_no    integer NOT NULL,
  qty        numeric(12,3) NOT NULL,
  unit_price numeric(12,2) NOT NULL,
  line_value numeric(14,2) GENERATED ALWAYS AS (round(qty * unit_price, 2)),  -- VIRTUAL
  PRIMARY KEY (po_no, line_no)
);
INSERT INTO po_lines (po_no, line_no, qty, unit_price) VALUES ('PO-5001', 1, 180, 4.75);
SELECT po_no, line_no, qty, unit_price, line_value FROM po_lines;
```

```text
  po_no  | line_no |   qty   | unit_price | line_value
---------+---------+---------+------------+------------
 PO-5001 |       1 | 180.000 |       4.75 |     855.00
(1 row)
```

Since PostgreSQL 18, a generated column is **virtual** by default: it is computed when it is read and takes no storage. A virtual column cannot be indexed:

```sql
CREATE INDEX po_lines_value ON po_lines (line_value);
```

```text
ERROR:  indexes on virtual generated columns are not supported
```

Declare it `STORED` if you need an index. A stored column is computed on write and saved like any other value (`attgenerated` shows `s`):

```sql
ALTER TABLE po_lines DROP COLUMN line_value;
ALTER TABLE po_lines
  ADD COLUMN line_value numeric(14,2) GENERATED ALWAYS AS (round(qty * unit_price, 2)) STORED;
CREATE INDEX po_lines_value ON po_lines (line_value);
SELECT attname, attgenerated FROM pg_attribute
WHERE attrelid = 'po_lines'::regclass AND attname = 'line_value';
```

```text
  attname   | attgenerated
------------+--------------
 line_value | s
(1 row)
```

### Keys: identity or UUID?

An identity column (`bigint GENERATED ALWAYS AS IDENTITY`) is compact, fast and readable. A UUID can be created by any service without asking the database, which suits offline clients, merging data from several plants, and the client-generated IDs of Chapter 25. A random UUID (version 4) scatters inserts across the whole index. A version-7 UUID starts with a millisecond timestamp, so new keys are added at the end of the index. PostgreSQL 18 added a built-in `uuidv7()`:

```sql
SELECT uuidv7() AS id, uuid_extract_version(uuidv7()) AS version
FROM generate_series(1, 3);
```

```text
                  id                  | version
--------------------------------------+---------
 01a28995-dc36-7000-a39a-b9fd67ce0b7e |       7
 01a28995-dc36-7002-8a75-2c56e3667b63 |       7
 01a28995-dc36-7004-b581-346961c89eaa |       7
(3 rows)
```

The three keys share their first eleven hex digits because they were created in the same millisecond. The flip side is that anyone holding the key can read when the row was created:

```sql
SELECT uuid_extract_timestamp(uuidv7()) - now() < interval '1 second' AS carries_creation_time;
```

```text
 carries_creation_time
-----------------------
 t
(1 row)
```

If creation time is sensitive, do not expose v7 keys in URLs; use a separate public identifier.

## NULL: three-valued logic in practice — 🔴 P1

Section 21.3 introduced NULL. In real data NULL means many different things: not assigned yet, not recorded, not applicable, unknown. Every comparison with NULL is *unknown*, not false, and `WHERE` keeps only rows where the condition is *true*. Most NULL bugs follow from those two facts. The examples use work orders whose machine may not be assigned yet:

```sql
CREATE TABLE machines (machine text PRIMARY KEY, line text NOT NULL);
CREATE TABLE work_orders (
  wo_no   text PRIMARY KEY,
  machine text REFERENCES machines,          -- NULL until the planner assigns a machine
  status  text NOT NULL,
  downtime_minutes integer                   -- NULL = not recorded yet
);
INSERT INTO machines VALUES ('PRESS-1', 'LINE-A'), ('PRESS-2', 'LINE-A'), ('LATHE-1', 'LINE-B');
INSERT INTO work_orders VALUES
  ('WO-1', 'PRESS-1', 'OPEN', 30),
  ('WO-2', NULL,      'OPEN', NULL),          -- not assigned yet
  ('WO-3', 'LATHE-1', 'CLOSED', 0),
  ('WO-4', 'PRESS-2', 'CLOSED', NULL);
```

### NOT IN and a single NULL

"Which machines are free, with no open work order?" looks easy:

```sql
-- "Which machines are free (no open work order)?"
SELECT machine FROM machines
WHERE machine NOT IN (SELECT machine FROM work_orders WHERE status = 'OPEN');
```

```text
 machine
---------
(0 rows)
```

No machine is free? WO-2 is open with no machine assigned, so the subquery returns `PRESS-1` and NULL. `machine NOT IN ('PRESS-1', NULL)` means `machine <> 'PRESS-1' AND machine <> NULL`. The second comparison is unknown for every machine, so the whole condition is never true:

```sql
SELECT 'PRESS-2' NOT IN ('PRESS-1', NULL)           AS not_in,
       'PRESS-2' <> 'PRESS-1' AND 'PRESS-2' <> NULL  AS spelled_out,
       ('PRESS-2' NOT IN ('PRESS-1', NULL)) IS NULL  AS is_unknown;
```

```text
 not_in | spelled_out | is_unknown
--------+-------------+------------
        |             | t
(1 row)
```

`NOT EXISTS` asks a different question, "is there a matching row?", which is never unknown:

```sql
SELECT m.machine FROM machines m
WHERE NOT EXISTS (
  SELECT 1 FROM work_orders w
  WHERE w.machine = m.machine AND w.status = 'OPEN'
)
ORDER BY m.machine;
```

```text
 machine
---------
 LATHE-1
 PRESS-2
(2 rows)
```

> **Common mistake:** writing `NOT IN (subquery)` on a column that can be NULL. The query works for months, until the first NULL appears in the data and the report silently goes empty. Use `NOT EXISTS`, or a `LEFT JOIN … WHERE right.key IS NULL`, for "rows with no match" (Section 21.4).

### Aggregates skip NULLs

```sql
SELECT count(*)                                    AS orders,
       count(downtime_minutes)                     AS recorded,
       count(DISTINCT machine)                     AS machines,
       round(avg(downtime_minutes), 1)             AS avg_recorded,
       round(avg(coalesce(downtime_minutes, 0)), 1) AS avg_missing_as_0
FROM work_orders;
```

```text
 orders | recorded | machines | avg_recorded | avg_missing_as_0
--------+----------+----------+--------------+------------------
      4 |        2 |        3 |         15.0 |              7.5
(1 row)
```

`count(*)` counts rows. `count(column)` counts non-NULL values. `avg` averages only the values that are present. Whether the average downtime is 15 or 7.5 minutes is a business question, not a SQL one: does a missing value mean "zero downtime" or "not measured"? Ask, then write the query that says so.

With no rows at all, `sum` returns NULL, not 0. A dashboard tile then shows an empty box, or the application crashes trying to format the value:

```sql
SELECT sum(downtime_minutes) AS plain_sum,
       coalesce(sum(downtime_minutes), 0) AS safe_sum
FROM work_orders WHERE status = 'CANCELLED';
```

```text
 plain_sum | safe_sum
-----------+----------
           |        0
(1 row)
```

### Comparisons that drop NULL rows

```sql
SELECT wo_no, machine FROM work_orders WHERE machine <> 'PRESS-1' ORDER BY wo_no;
```

```text
 wo_no | machine
-------+---------
 WO-3  | LATHE-1
 WO-4  | PRESS-2
(2 rows)
```

"Every work order not on PRESS-1" misses WO-2, whose machine is unknown. Equality with NULL is never true either:

```sql
SELECT count(*) AS with_equals FROM work_orders WHERE machine = NULL;
```

```text
 with_equals
-------------
           0
(1 row)
```

```sql
SELECT count(*) AS with_is_null FROM work_orders WHERE machine IS NULL;
```

```text
 with_is_null
--------------
            1
(1 row)
```

To compare values when either may be NULL (for example, "did this field change?"), use `IS DISTINCT FROM`. It treats NULL as an ordinary value:

```sql
SELECT a, b, a = b AS equals, a IS DISTINCT FROM b AS is_distinct_from
FROM (VALUES (1, 1), (1, NULL), (NULL::int, NULL::int)) AS v(a, b);
```

```text
 a | b | equals | is_distinct_from
---+---+--------+------------------
 1 | 1 | t      | f
 1 |   |        | t
   |   |        | f
(3 rows)
```

SQL Server supports `IS [NOT] DISTINCT FROM` from version 2022. MySQL spells "is not distinct from" as `<=>`.

### Division by zero and concatenation

`nullif(x, 0)` returns NULL when `x` is 0, so a ratio over an empty shift becomes NULL instead of an error:

```sql
SELECT good, scrap,
       round(100.0 * scrap / nullif(good + scrap, 0), 1) AS scrap_pct
FROM (VALUES (98, 2), (0, 0)) AS v(good, scrap);
```

```text
 good | scrap | scrap_pct
------+-------+-----------
   98 |     2 |       2.0
    0 |     0 |
(2 rows)
```

`||` with a NULL operand returns NULL, so one missing field blanks a whole label. `concat()` skips NULLs. `coalesce` substitutes a default value:

```sql
SELECT 'WO-2 on ' || machine AS with_operator,
       concat('WO-2 on ', machine) AS with_concat,
       'WO-2 on ' || coalesce(machine, 'unassigned') AS with_coalesce
FROM work_orders WHERE wo_no = 'WO-2';
```

```text
 with_operator | with_concat |   with_coalesce
---------------+-------------+--------------------
               | WO-2 on     | WO-2 on unassigned
(1 row)
```

### Sorting

PostgreSQL sorts NULLs as if they were larger than every value: last in ascending order, first in descending order. Say what you mean with `NULLS FIRST` or `NULLS LAST`:

```sql
SELECT wo_no, downtime_minutes FROM work_orders ORDER BY downtime_minutes;
```

```text
 wo_no | downtime_minutes
-------+------------------
 WO-3  |                0
 WO-1  |               30
 WO-2  |
 WO-4  |
(4 rows)
```

```sql
SELECT wo_no, downtime_minutes FROM work_orders ORDER BY downtime_minutes DESC NULLS LAST;
```

```text
 wo_no | downtime_minutes
-------+------------------
 WO-1  |               30
 WO-3  |                0
 WO-2  |
 WO-4  |
(4 rows)
```

SQL Server and MySQL sort NULLs first in ascending order and have no `NULLS LAST`. There, sort by a `CASE WHEN col IS NULL THEN 1 ELSE 0 END` expression first.

## Views, materialized views and row-level security — 🔴 P1

### Views

A view is a stored query with a name. It stores no data: every time it is used, its query runs as part of yours.

```sql
SET TIME ZONE 'Asia/Kolkata';
CREATE TABLE stock_movements (
  id        bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  plant     text NOT NULL,
  item_code text NOT NULL,
  moved_at  timestamptz NOT NULL,
  qty       numeric(12,3) NOT NULL
);
INSERT INTO stock_movements (plant, item_code, moved_at, qty) VALUES
  ('NGP1', 'BOLT-M10',   '2026-12-17 09:00',  500),
  ('NGP1', 'BOLT-M10',   '2026-12-17 14:00', -120),
  ('NGP1', 'GASKET-200', '2026-12-17 09:00',   40),
  ('NGP1', 'GASKET-200', '2026-12-17 16:00',  -24),
  ('PUN1', 'BOLT-M10',   '2026-12-17 10:00',  800),
  ('PUN1', 'BOLT-M10',   '2026-12-17 15:00', -300);
```

```sql
CREATE VIEW stock_on_hand AS
SELECT plant, item_code, sum(qty) AS on_hand
FROM stock_movements
GROUP BY plant, item_code;

SELECT * FROM stock_on_hand ORDER BY plant, item_code;
```

```text
 plant | item_code  | on_hand
-------+------------+---------
 NGP1  | BOLT-M10   | 380.000
 NGP1  | GASKET-200 |  16.000
 PUN1  | BOLT-M10   | 500.000
(3 rows)
```

Views earn their place as *contracts*. A reporting team or a BI tool reads `stock_on_hand` and can be granted access to it alone, while you remain free to change the tables underneath as long as the view's columns stay the same. A view does not make a query faster. Chapter 24 covers what does.

### Materialized views

A **materialized view** runs its query once and stores the result, so reads are fast and the data is only as fresh as the last refresh:

```sql
CREATE MATERIALIZED VIEW daily_issues AS
SELECT plant, item_code, (moved_at AT TIME ZONE 'Asia/Kolkata')::date AS day,
       -sum(qty) AS issued
FROM stock_movements
WHERE qty < 0
GROUP BY 1, 2, 3;

INSERT INTO stock_movements (plant, item_code, moved_at, qty)
VALUES ('NGP1', 'BOLT-M10', '2026-12-17 18:00', -60);        -- a late issue
SELECT * FROM daily_issues WHERE plant = 'NGP1' AND item_code = 'BOLT-M10';
```

```text
 plant | item_code |    day     | issued
-------+-----------+------------+---------
 NGP1  | BOLT-M10  | 2026-12-17 | 120.000
(1 row)
```

A late issue of 60 bolts was posted, but the view still says 120. It is stale until refreshed. A plain `REFRESH MATERIALIZED VIEW` locks out readers while it rebuilds. `CONCURRENTLY` lets readers continue, but it needs a way to match old rows to new ones:

```sql
REFRESH MATERIALIZED VIEW CONCURRENTLY daily_issues;
```

```text
ERROR:  cannot refresh materialized view "public.daily_issues" concurrently
HINT:  Create a unique index with no WHERE clause on one or more columns of the materialized
    view.
```

```sql
CREATE UNIQUE INDEX daily_issues_key ON daily_issues (plant, item_code, day);
REFRESH MATERIALIZED VIEW CONCURRENTLY daily_issues;      -- readers are not blocked
SELECT * FROM daily_issues WHERE plant = 'NGP1' AND item_code = 'BOLT-M10';
```

```text
 plant | item_code |    day     | issued
-------+-----------+------------+---------
 NGP1  | BOLT-M10  | 2026-12-17 | 180.000
(1 row)
```

A concurrent refresh computes the new result, compares it with the old one row by row, and applies only the differences. That makes it slower than a plain refresh, but nobody waits. Schedule refreshes as a job (Chapter 34). Show users when the data was last refreshed, so nobody makes a decision on stale figures without knowing it.

### Row-level security: one database, many plants

When several plants share one database, every query must filter by plant. One forgotten `WHERE plant = $1` in one of hundreds of queries leaks another plant's data, and code review is a weak defence against an omission. **Row-level security** (RLS) attaches a policy to the table, and PostgreSQL adds the policy's condition to every query on that table, including the ones you forgot to filter.

```sql
CREATE ROLE inventory_owner;                 -- owns the tables; migrations run as this role
CREATE ROLE inventory_app;                   -- the application connects as this role
ALTER TABLE stock_movements OWNER TO inventory_owner;
GRANT SELECT, INSERT ON stock_movements TO inventory_app;
GRANT SELECT ON stock_on_hand TO inventory_app;

ALTER TABLE stock_movements ENABLE ROW LEVEL SECURITY;
CREATE POLICY plant_isolation ON stock_movements
  USING (plant = current_setting('app.plant', true))          -- which rows are visible
  WITH CHECK (plant = current_setting('app.plant', true));    -- which rows may be written
```

`USING` decides which existing rows a query can see, update or delete. `WITH CHECK` decides which rows may be written. The policy reads the current plant from a setting, `app.plant`, which the application sets at the start of each transaction. `current_setting('app.plant', true)` returns NULL when the setting does not exist (the `true` means "missing is not an error"). NULL never equals anything, so a connection that forgot to set a plant sees nothing, which is the safe failure:

```sql
SET ROLE inventory_app;
SELECT count(*) AS visible_rows FROM stock_movements;         -- app.plant is not set
```

```text
 visible_rows
--------------
            0
(1 row)
```

```sql
BEGIN;
SELECT set_config('app.plant', 'NGP1', true);                 -- true = this transaction only
SELECT plant, item_code, sum(qty) AS on_hand
FROM stock_movements
GROUP BY plant, item_code
ORDER BY item_code;
```

```text
 plant | item_code  | on_hand
-------+------------+---------
 NGP1  | BOLT-M10   | 320.000
 NGP1  | GASKET-200 |  16.000
(2 rows)
```

The query has no `WHERE` clause, yet only Nagpur's rows came back. Writing a row for another plant fails:

```sql
INSERT INTO stock_movements (plant, item_code, moved_at, qty)
VALUES ('PUN1', 'BOLT-M10', now(), -10);
```

```text
ERROR:  new row violates row-level security policy for table "stock_movements"
```

```mermaid
sequenceDiagram
  participant H as Request handler
  participant C as Pooled connection
  participant DB as PostgreSQL
  H->>C: borrow a connection
  C->>DB: BEGIN
  C->>DB: set_config('app.plant', 'NGP1', true)
  C->>DB: SELECT ... FROM stock_movements
  Note over DB: the policy adds plant = 'NGP1'
  DB-->>C: Nagpur rows only
  C->>DB: COMMIT (the setting disappears)
  H->>C: release the connection to the pool
```

In the application, one helper opens the transaction and sets the context. It sets the user as well, for the audit trigger in the next section:

```ts
// src/movements.ts (excerpt)
/** Run `work` in one transaction that row-level security and audit triggers can see. */
export function asPlantUser<T>(
  pool: pg.Pool, ctx: { plant: string; userId: string },
  work: (tx: pg.PoolClient) => Promise<T>,
): Promise<T> {
  return withTransaction(pool, async (tx) => {
    // SET LOCAL cannot take bind parameters; set_config(name, value, is_local) can.
    // is_local = true: both settings disappear when this transaction ends.
    await tx.query(
      `SELECT set_config('app.plant', $1, true), set_config('app.user_id', $2, true)`,
      [ctx.plant, ctx.userId]);
    return work(tx);
  });
}
```

```ts
// test/movements.test.ts (excerpt)
it('shows each transaction only its own plant, and nothing once it ends', async () => {
  const inNagpur = await asPlantUser(db.pool, { plant: 'NGP1', userId: 'u.sharma' },
    (tx) => onHand(tx, ['BOLT-M10']));
  const afterwards = await onHand(db.pool, ['BOLT-M10']);

  expect(inNagpur).toEqual([{ item_code: 'BOLT-M10', on_hand: '500.000' }]);
  expect(afterwards).toEqual([]);
});
```

### Four ways to bypass RLS by accident

**1. A view runs with its owner's rights.** Through the view from the start of this section, the application role sees every plant again:

```sql
BEGIN;
SELECT set_config('app.plant', 'NGP1', true);
SELECT * FROM stock_on_hand ORDER BY plant, item_code;      -- the view runs as its owner
```

```text
 plant | item_code  | on_hand
-------+------------+---------
 NGP1  | BOLT-M10   | 320.000
 NGP1  | GASKET-200 |  16.000
 PUN1  | BOLT-M10   | 500.000
(3 rows)
```

The view belongs to the user who created it, here a superuser, and superusers are exempt from RLS. Since PostgreSQL 15, `security_invoker` makes a view run with the *caller's* rights:

```sql
ROLLBACK;
RESET ROLE;
ALTER VIEW stock_on_hand SET (security_invoker = true);      -- check as the caller
SET ROLE inventory_app;
BEGIN;
SELECT set_config('app.plant', 'NGP1', true);
SELECT * FROM stock_on_hand ORDER BY plant, item_code;
```

```text
 plant | item_code  | on_hand
-------+------------+---------
 NGP1  | BOLT-M10   | 320.000
 NGP1  | GASKET-200 |  16.000
(2 rows)
```

**2. The table's owner is exempt.** RLS does not apply to the owner of the table:

```sql
ROLLBACK;
RESET ROLE;
SET ROLE inventory_owner;
SELECT count(*) AS rows_seen_by_owner FROM stock_movements;
```

```text
 rows_seen_by_owner
--------------------
                  7
(1 row)
```

If the application connects as the role that owns the tables (common when the same account runs migrations), RLS silently does nothing. Connect the application as a separate role, as above. Alternatively, apply the policies to the owner too with `FORCE ROW LEVEL SECURITY`:

```sql
RESET ROLE;
ALTER TABLE stock_movements FORCE ROW LEVEL SECURITY;
SET ROLE inventory_owner;
SELECT count(*) AS rows_seen_by_owner FROM stock_movements;
```

```text
 rows_seen_by_owner
--------------------
                  0
(1 row)
```

**3. Superusers and roles with `BYPASSRLS` always skip policies.** Keep those for administrators and break-glass access, never for the application.

**4. A session-level setting outlives the request.** `set_config(…, false)`, or a plain `SET app.plant = …`, lasts for the whole *connection*. Connections are pooled, so the next request on that connection, possibly for another user, starts with the old plant:

```sql
RESET ROLE;
SELECT set_config('app.plant', 'PUN1', false);       -- false = the whole session
BEGIN;
COMMIT;                                               -- "request" over; connection back in pool
SELECT current_setting('app.plant', true) AS next_request_on_this_connection_sees;
```

```text
 next_request_on_this_connection_sees
--------------------------------------
 PUN1
(1 row)
```

With `true` (or `SET LOCAL`), the setting ends with the transaction. (Once a setting has existed in a session, it reads as an empty string afterwards, not NULL. That still matches no plant.)

```sql
RESET app.plant;
BEGIN;
SELECT set_config('app.plant', 'NGP1', true);
COMMIT;
SELECT current_setting('app.plant', true) = '' AS reset_after_commit;
```

```text
 reset_after_commit
--------------------
 t
(1 row)
```

> **Security:** RLS is a second line of defence, not a replacement for checking permissions in the application (Chapter 26). Test the policies the way the exercises do: as the application's role, with the wrong plant, and through every view. SQL Server has the same feature as *Row-Level Security* (2016 and later), with `SESSION_CONTEXT` playing the part of `app.plant`. Oracle's equivalent is called *Virtual Private Database*.

## Functions, procedures and triggers — 🟡 P2

Databases run code too: PL/pgSQL in PostgreSQL, T-SQL in SQL Server, PL/SQL in Oracle. Older enterprise systems often keep much of their business logic in stored procedures, and you will maintain some of it even if you write little of it.

### An audit trigger

Who changed this stock balance, and what was it before? A trigger answers that for every writer, including the ones that bypass the application:

```sql
SET TIME ZONE 'Asia/Kolkata';
CREATE TABLE stock_balances (
  plant      text NOT NULL,
  item_code  text NOT NULL,
  qty        numeric(12,3) NOT NULL CHECK (qty >= 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (plant, item_code)
);
INSERT INTO stock_balances (plant, item_code, qty) VALUES
  ('NGP1', 'BOLT-M10', 380), ('NGP1', 'GASKET-200', 16);
```

```sql
CREATE TABLE audit_log (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  table_name text NOT NULL,
  action     text NOT NULL,                       -- INSERT, UPDATE or DELETE
  old_row    jsonb,
  new_row    jsonb,
  changed_by text NOT NULL,
  changed_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE FUNCTION audit_row_change() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO audit_log (table_name, action, old_row, new_row, changed_by)
  VALUES (TG_TABLE_NAME, TG_OP,
          CASE WHEN TG_OP <> 'INSERT' THEN to_jsonb(OLD) END,
          CASE WHEN TG_OP <> 'DELETE' THEN to_jsonb(NEW) END,
          -- the application sets app.user_id in each transaction (see RLS above)
          coalesce(nullif(current_setting('app.user_id', true), ''), session_user));
  RETURN NULL;                     -- the return value of an AFTER trigger is ignored
END $$;

CREATE TRIGGER stock_balances_audit
AFTER INSERT OR UPDATE OR DELETE ON stock_balances
FOR EACH ROW EXECUTE FUNCTION audit_row_change();
```

A second trigger keeps `updated_at` honest. A `BEFORE` trigger can change the row before it is stored; an `AFTER` trigger sees the final row:

```sql
CREATE FUNCTION touch_updated_at() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at := clock_timestamp();
  RETURN NEW;                      -- a BEFORE trigger returns the row to store
END $$;

CREATE TRIGGER stock_balances_touch
BEFORE UPDATE ON stock_balances
FOR EACH ROW EXECUTE FUNCTION touch_updated_at();
```

The application sets the user in the transaction, as `asPlantUser` does, and makes its change:

```sql
BEGIN;
SELECT set_config('app.user_id', 'u.sharma', true);
UPDATE stock_balances SET qty = qty - 60 WHERE plant = 'NGP1' AND item_code = 'BOLT-M10';
COMMIT;
SELECT id, action, changed_by, old_row ->> 'qty' AS old_qty, new_row ->> 'qty' AS new_qty
FROM audit_log;
```

```text
 id | action | changed_by | old_qty | new_qty
----+--------+------------+---------+---------
  1 | UPDATE | u.sharma   | 380.000 | 320.000
(1 row)
```

Because whole rows are stored as JSON, one query can list every field that changed:

```sql
SELECT a.id, k.key AS field, a.old_row -> k.key AS old_value, a.new_row -> k.key AS new_value
FROM audit_log a
CROSS JOIN LATERAL jsonb_object_keys(a.new_row) AS k(key)
WHERE a.action = 'UPDATE'
  AND a.old_row -> k.key IS DISTINCT FROM a.new_row -> k.key
ORDER BY a.id, k.key;
```

```text
 id |   field    |            old_value            |            new_value
----+------------+---------------------------------+---------------------------------
  1 | qty        | 380.000                         | 320.000
  1 | updated_at | "2026-12-18T20:07:11.366+05:30" | "2026-12-18T20:07:11.375+05:30"
(2 rows)
```

Both triggers use `clock_timestamp()`, the actual time, rather than `now()`, which is fixed at the start of the transaction. That is why `updated_at` moved by a few milliseconds within the same transaction.

### A function that enforces a rule

```sql
CREATE FUNCTION issue_stock(p_plant text, p_item text, p_qty numeric)
RETURNS numeric                                    -- the balance after the issue
LANGUAGE plpgsql AS $$
DECLARE
  v_left numeric;
BEGIN
  IF p_qty <= 0 THEN
    RAISE EXCEPTION 'Quantity must be positive, got %', p_qty
      USING ERRCODE = 'check_violation';
  END IF;

  UPDATE stock_balances
  SET qty = qty - p_qty
  WHERE plant = p_plant AND item_code = p_item AND qty >= p_qty   -- atomic check-and-set
  RETURNING qty INTO v_left;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Not enough % in % to issue %', p_item, p_plant, p_qty
      USING ERRCODE = 'P0001',
            DETAIL = 'Available: ' || coalesce((SELECT qty::text FROM stock_balances
                                               WHERE plant = p_plant AND item_code = p_item),
                                              'no stock record'),
            HINT = 'Check open reservations before issuing.';
  END IF;
  RETURN v_left;
END $$;

SELECT issue_stock('NGP1', 'GASKET-200', 10) AS left_after_issue;
```

```text
 left_after_issue
------------------
            6.000
(1 row)
```

The `UPDATE` checks and changes the balance in one statement, so two concurrent issues cannot both take the last ten gaskets: the second waits for the first's row lock, then finds too little stock (Section 21.14). When the stock is short, the function raises an error with a code, a detail and a hint:

```sql
SELECT issue_stock('NGP1', 'GASKET-200', 10);
```

```text
ERROR:  Not enough GASKET-200 in NGP1 to issue 10
DETAIL:  Available: 6.000
HINT:  Check open reservations before issuing.
CONTEXT:  PL/pgSQL function issue_stock(text,text,numeric) line 16 at RAISE
```

Drivers expose each part separately (`err.code`, `err.detail` and `err.hint` in node-postgres), so the application can map `P0001` to a 409 response with the detail as its message.

### A procedure that commits in batches

Deleting a year of sensor readings in one statement holds its locks and builds up dead rows for the whole run. A procedure (PostgreSQL 11 and later) can `COMMIT` between batches, which a function cannot:

```sql
CREATE PROCEDURE purge_readings(p_before timestamptz, p_batch integer DEFAULT 1000)
LANGUAGE plpgsql AS $$
DECLARE
  v_deleted integer;
  v_total   integer := 0;
BEGIN
  LOOP
    DELETE FROM sensor_readings
    WHERE (machine, read_at) IN (SELECT machine, read_at FROM sensor_readings
                                 WHERE read_at < p_before
                                 LIMIT p_batch);
    GET DIAGNOSTICS v_deleted = ROW_COUNT;
    EXIT WHEN v_deleted = 0;
    v_total := v_total + v_deleted;
    COMMIT;                          -- each batch is its own transaction: short locks
  END LOOP;
  RAISE NOTICE 'purged % readings', v_total;
END $$;
```

```sql
CALL purge_readings(timestamptz '2026-01-01', 2000);
```

```text
NOTICE:  purged 8760 readings
```

```sql
SELECT count(*) AS rows_left, min(read_at) AS oldest FROM sensor_readings;
```

```text
 rows_left |          oldest
-----------+---------------------------
      3241 | 2026-01-01 00:00:00+05:30
(1 row)
```

A procedure can commit only when it is called on its own. Called inside a transaction, it cannot end that transaction:

```sql
BEGIN;
CALL purge_readings(timestamptz '2026-02-01', 2000);
```

```text
ERROR:  invalid transaction termination
CONTEXT:  PL/pgSQL function purge_readings(timestamp with time zone,integer) line 14 at COMMIT
```

For very large tables, partitioning by month and dropping old partitions removes data far more cheaply than any `DELETE` (Chapter 24).

### Where should the logic live?

| | Logic in the database | Logic in the application |
|---|---|---|
| Applies to | every writer, including imports and consoles | only code that goes through the application |
| Performance | no network round trips for set-based work | data travels to the application and back |
| Testing | needs a database; fewer tools | ordinary unit tests (Chapter 29) |
| Deployment | migrations; harder to roll back | ordinary releases |
| Visibility | hidden: "why did this column change?" | in the code that reviewers read |
| Portability | tied to one database's language | moves with the application |

A sensible split: constraints and audit triggers in the database, because they must hold for every writer. Business workflows in the application (Chapter 20), because they change often and need tests and review. When you inherit a database full of procedures, do not rewrite them in a burst of enthusiasm. Cover them with tests first (Chapter 30).

### Triggers in SQL Server and Oracle

The biggest trap when moving between databases: a SQL Server trigger fires **once per statement**, not once per row. The changed rows arrive in two pseudo-tables, `inserted` and `deleted`. This version follows Microsoft's documentation and was not run for this book:

```sql
-- SQL Server (T-SQL): one firing per statement, however many rows it changed
CREATE TRIGGER stock_balances_audit ON dbo.stock_balances
AFTER UPDATE
AS
BEGIN
  SET NOCOUNT ON;
  INSERT INTO dbo.audit_log (table_name, action, old_qty, new_qty, changed_by)
  SELECT 'stock_balances', 'UPDATE', d.qty, i.qty,
         COALESCE(CAST(SESSION_CONTEXT(N'user_id') AS nvarchar(100)), SUSER_SNAME())
  FROM inserted AS i
  JOIN deleted AS d ON d.plant = i.plant AND d.item_code = i.item_code;
END;
```

> **Common mistake:** writing `SELECT @qty = qty FROM inserted` in a T-SQL trigger. That handles only one row. When a statement updates 500 balances, 499 changes go unaudited and nothing reports an error. Always treat `inserted` and `deleted` as tables. Oracle's row-level triggers (`FOR EACH ROW`, with `:OLD` and `:NEW`) behave like PostgreSQL's.

## SQL from application code — 🔴 P1

### Parameters, always

Values reach SQL as bind parameters, never by building SQL strings. Chapter 38 covers injection itself. Each driver has its own placeholder style:

| Driver | Placeholder |
|---|---|
| node-postgres (`pg`) | `$1`, `$2` |
| JDBC (Java), `mysql2` (Node.js) | `?` |
| ADO.NET / `Microsoft.Data.SqlClient` (.NET) | `@name` |
| Oracle drivers | `:name` |
| psycopg (Python) | `%s` or `%(name)s` |

A list of values is one parameter too. Do not build `IN ('a', 'b', …)` from strings: pass an array and use `= ANY`:

```ts
// src/movements.ts (excerpt)
/** Stock on hand for a list of items: one array parameter, not a hand-built IN (...). */
export async function onHand(db: Queryable, itemCodes: string[]) {
  const { rows } = await db.query<{ item_code: string; on_hand: string }>(
    `SELECT item_code, sum(qty) AS on_hand
       FROM stock_movements
      WHERE item_code = ANY($1::text[])
      GROUP BY item_code
      ORDER BY item_code`,
    [itemCodes]);
  return rows;
}
```

```ts
// test/movements.test.ts (excerpt)
it('passes a list as one array parameter, never as SQL text', async () => {
  await insert([['NGP1', 'BOLT-M10', '2026-12-18 09:00+05:30', 500],
                ['NGP1', 'GASKET-200', '2026-12-18 09:00+05:30', 40]]);

  const rows = await onHand(db.pool, ['BOLT-M10', "GASKET-200' OR '1'='1"]);

  expect(rows).toEqual([{ item_code: 'BOLT-M10', on_hand: '500.000' }]);
});
```

The quote characters in the second value are just characters in a string that matches no item.

### What cannot be a parameter

Parameters stand for *values*. Three things cannot be parameters.

- **Utility statements such as `SET`.** Use the equivalent function:

```ts
// test/movements.test.ts (excerpt)
it('cannot bind a parameter in SET LOCAL, but can in set_config', async () => {
  const client = await db.pool.connect();
  try {
    await client.query('BEGIN');
    await expect(client.query('SET LOCAL app.plant = $1', ['NGP1']))
      .rejects.toMatchObject({ code: '42601', message: 'syntax error at or near "$1"' });
    await client.query('ROLLBACK');
  } finally {
    client.release();
  }
});
```

- **Identifiers**: table names, column names and sort directions. A sort chosen by the user must come from an allow-list that maps the names the API accepts to SQL text you wrote yourself:

```ts
// src/movements.ts (excerpt)
// Identifiers (column names, ASC/DESC) cannot be bind parameters. Map the names a caller
// may use to SQL text we wrote ourselves, and refuse everything else.
const SORTABLE = { movedAt: 'moved_at', itemCode: 'item_code', qty: 'qty' } as const;

export function orderByClause(sort: string, direction: string): string {
  if (!Object.hasOwn(SORTABLE, sort)) throw new RangeError(`Cannot sort by "${sort}"`);
  if (direction !== 'asc' && direction !== 'desc') {
    throw new RangeError(`Sort direction must be asc or desc, not "${direction}"`);
  }
  const dir = direction.toUpperCase();
  return `ORDER BY ${SORTABLE[sort as keyof typeof SORTABLE]} ${dir}, id ${dir}`;
}
```

```ts
// test/movements.test.ts (excerpt)
it('is not fooled by names every object inherits', () => {
  expect('constructor' in { movedAt: 'moved_at' }).toBe(true);   // why `in` is wrong here
  expect(() => orderByClause('constructor', 'asc')).toThrow('Cannot sort by "constructor"');
});
```

`Object.hasOwn` matters here. `sort in SORTABLE` would also accept `'constructor'`, `'toString'` and every other name that a JavaScript object inherits.

- **Keywords and SQL fragments.** Build the statement from fixed alternatives in your code, as `movementsPage` does below with its optional `WHERE` clause.

### Pagination: OFFSET or keyset?

`LIMIT 50 OFFSET 100000` asks the database to produce 100,050 rows and throw away all but the last 50:

```sql
EXPLAIN (ANALYZE, COSTS OFF, TIMING OFF, BUFFERS OFF, SUMMARY OFF)
SELECT id, item_code, moved_at, qty
FROM stock_movements
ORDER BY moved_at DESC, id DESC
LIMIT 50 OFFSET 100000;                                   -- page 2,001
```

```text
                                         QUERY PLAN
--------------------------------------------------------------------------------------------
 Limit (actual rows=50.00 loops=1)
   ->  Index Scan using movements_newest on stock_movements (actual rows=100050.00 loops=1)
         Index Searches: 1
(3 rows)
```

A **keyset** (or "seek") query instead says where the previous page ended, "older than this row", and the index jumps straight there:

```sql
PREPARE next_page(timestamptz, bigint) AS
  SELECT id, item_code, moved_at, qty
  FROM stock_movements
  WHERE (moved_at, id) < ($1, $2)                -- the last row of the previous page
  ORDER BY moved_at DESC, id DESC
  LIMIT 50;
SET plan_cache_mode = force_generic_plan;        -- show the plan with $1 and $2 in it
EXPLAIN (ANALYZE, COSTS OFF, TIMING OFF, BUFFERS OFF, SUMMARY OFF)
EXECUTE next_page('2026-03-12 10:40:00+05:30', 101440);
```

```text
                                       QUERY PLAN
----------------------------------------------------------------------------------------
 Limit (actual rows=50.00 loops=1)
   ->  Index Scan using movements_newest on stock_movements (actual rows=50.00 loops=1)
         Index Cond: (ROW(moved_at, id) < ROW($1, $2))
         Index Searches: 1
(4 rows)
```

The same 50 rows cost 50 index entries instead of 100,050. The row comparison `(moved_at, id) < ($1, $2)` handles ties correctly: it means "older, or at the same time with a smaller id". That is why the order needs the unique `id` as a tie-breaker, as in the running-balance section. In application code:

```ts
// src/movements.ts (excerpt)
export interface Movement {
  id: string;           // bigint arrives as a string: a JS number loses precision past 2^53
  item_code: string;
  moved_at: Date;
  qty: string;          // numeric arrives as a string: no binary floating-point rounding
}

/** Newest first, keyset-paginated. The cursor is the last row's (moved_at, id). */
export async function movementsPage(db: Queryable, limit: number, cursor?: string) {
  const after = cursor ? decodeCursor(cursor) : null;
  const { rows } = await db.query<Movement & { cursor_at: string }>(
    `SELECT id, item_code, moved_at, qty,
            moved_at::text AS cursor_at        -- full microsecond precision, unlike Date
       FROM stock_movements
      ${after ? 'WHERE (moved_at, id) < ($2::timestamptz, $3::bigint)' : ''}
      ORDER BY moved_at DESC, id DESC
      LIMIT $1`,
    after ? [limit + 1, after.at, after.id] : [limit + 1]);   // one extra: is there more?

  const items = rows.slice(0, limit).map(({ cursor_at, ...movement }) => movement);
  const last = rows[limit - 1];
  const next = rows.length > limit && last
    ? Buffer.from(JSON.stringify({ at: last.cursor_at, id: last.id })).toString('base64url')
    : null;
  return { items, next };
}
```

```ts
// src/movements.ts (excerpt)
const Cursor = z.object({ at: z.string().min(1), id: z.string().regex(/^\d+$/) });

function decodeCursor(text: string) {
  try {
    return Cursor.parse(JSON.parse(Buffer.from(text, 'base64url').toString('utf8')));
  } catch {
    throw new RangeError('Invalid page cursor');      // the HTTP layer answers 400
  }
}
```

The client gets an opaque cursor and sends it back for the next page. A real response from this code looks like this. `id` and `qty` are strings, for reasons shown at the end of this section:

```json
{
  "items": [
    { "id": "3", "item_code": "BOLT-M10", "moved_at": "2026-12-18T03:40:00.000Z",
      "qty": "300.000" },
    { "id": "2", "item_code": "GASKET-200", "moved_at": "2026-12-18T03:35:00.000Z",
      "qty": "-24.000" }
  ],
  "next": "eyJhdCI6IjIwMjYtMTItMTggMDM6MzU6MDArMDAiLCJpZCI6IjIifQ"
}
```

Keyset pages are also *stable*. With `OFFSET`, a row posted between two requests pushes everything down by one, and the user sees a row twice:

```ts
// test/movements.test.ts (excerpt)
it('OFFSET repeats a row if one arrives between pages; a keyset does not', async () => {
  const offsetPage = async (offset: number) => (await db.pool.query<{ qty: string }>(
    'SELECT qty FROM stock_movements ORDER BY moved_at DESC, id DESC LIMIT 2 OFFSET $1',
    [offset])).rows.map((r) => r.qty);

  const firstByOffset = await offsetPage(0);
  const firstByKeyset = await movementsPage(db.pool, 2);
  await insert([['NGP1', 'BOLT-M10', '2026-12-18 09:06+05:30', 6]]);   // someone posts
  const secondByOffset = await offsetPage(2);
  const secondByKeyset = await movementsPage(db.pool, 2, firstByKeyset.next ?? undefined);

  expect(firstByOffset).toEqual(['5.000', '4.000']);
  expect(secondByOffset).toEqual(['4.000', '3.000']);                // 4 shown twice
  expect(secondByKeyset.items.map((m) => m.qty)).toEqual(['3.000', '2.000']);
});
```

> **Pitfall:** the cursor carries `moved_at::text`, not the `Date` that the driver returns. PostgreSQL keeps microseconds and a JavaScript `Date` keeps milliseconds. A cursor built from the `Date` falls *before* rows from the same millisecond, and those rows are never shown.

This test inserts three movements within one millisecond. Paging with the `Date` cursor loses two of them; the text cursor returns all three:

```ts
// test/movements.test.ts (excerpt)
it('keeps microseconds in the cursor', async () => {
  await db.pool.query('TRUNCATE stock_movements RESTART IDENTITY');
  await insert([['NGP1', 'BOLT-M10', '2026-12-18 09:00:00.123400+05:30', 1],
                ['NGP1', 'BOLT-M10', '2026-12-18 09:00:00.123300+05:30', 2],
                ['NGP1', 'BOLT-M10', '2026-12-18 09:00:00.123200+05:30', 3]]);

  // A cursor built from the JavaScript Date (milliseconds only) loses rows:
  const first = await movementsPage(db.pool, 1);
  const last = first.items[0]!;
  const naive = await db.pool.query(
    `SELECT qty FROM stock_movements WHERE (moved_at, id) < ($1, $2)
      ORDER BY moved_at DESC, id DESC`, [last.moved_at, last.id]);
  expect(naive.rows).toEqual([]);                    // rows 2 and 3 were skipped

  const seen = [...first.items];
  for (let c = first.next; c; ) {
    const page = await movementsPage(db.pool, 1, c);
    seen.push(...page.items);
    c = page.next;
  }
  expect(seen.map((m) => m.qty)).toEqual(['1.000', '2.000', '3.000']);
});
```

Keyset pagination has one cost: no "jump to page 37". For feeds, logs and infinite scrolling, that is fine. An admin screen that needs page numbers over a small table can use `OFFSET`.

### One query instead of N + 1

Loading 50 requisitions and then their lines one requisition at a time is 51 round trips: the **N + 1 problem**, which ORMs produce by default with lazy loading (Chapters 18 and 19). PostgreSQL can return the parent rows with their children already nested as JSON:

```ts
// src/requisitions.ts
import type { Queryable } from './db.js';

export interface RequisitionWithLines {
  id: string;
  status: string;
  lines: Array<{ line: number; item: string; qty: number }>;
}

/** Requisitions and their lines in ONE round trip, instead of 1 + N queries. */
export async function requisitionsWithLines(db: Queryable, plant: string) {
  const { rows } = await db.query<RequisitionWithLines>(
    `SELECT r.id, r.status,
            coalesce((SELECT json_agg(json_build_object('line', l.line_no,
                                                        'item', l.item_code,
                                                        'qty',  l.qty) ORDER BY l.line_no)
                        FROM requisition_lines l
                       WHERE l.requisition_id = r.id), '[]') AS lines
       FROM requisitions r
      WHERE r.plant = $1
      ORDER BY r.id`,
    [plant]);
  return rows;
}
```

The driver parses the JSON column, so the application receives ready-made objects. The test asserts exactly this result:

```json
[
  { "id": "101", "status": "APPROVED",
    "lines": [ { "line": 1, "item": "BOLT-M10", "qty": 180 },
               { "line": 2, "item": "GASKET-200", "qty": 20 } ] },
  { "id": "102", "status": "DRAFT", "lines": [] }
]
```

`coalesce(…, '[]')` matters: `json_agg` over zero rows returns NULL, not an empty array.

### Types across the boundary

Database types do not map one-to-one onto JavaScript's. These two tests pin down what node-postgres actually returns:

```ts
// test/movements.test.ts (excerpt)
it('converts PostgreSQL values the way the driver documents', async () => {
  const { rows: [row] } = await db.pool.query(`SELECT 9007199254740993::bigint AS big,
    0.1::numeric + 0.2::numeric AS exact,
    '2026-12-18 09:00:00.123456+05:30'::timestamptz AS at,
    '{"qty": 0.1}'::jsonb AS doc`);

  expect(row.big).toBe('9007199254740993');         // a string: no precision lost
  expect(row.exact).toBe('0.3');                     // a string: exact decimal
  expect(row.at.toISOString()).toBe('2026-12-18T03:30:00.123Z');   // microseconds gone
  expect(row.doc.qty).toBe(0.1);                     // JSON numbers become JS numbers
});
```

```ts
// test/movements.test.ts (excerpt)
it('reads a date as local midnight of the Node.js process', async () => {
  const previous = process.env.TZ;
  try {
    process.env.TZ = 'Asia/Kolkata';
    const { rows: [row] } = await db.pool.query(`SELECT date '2026-12-18' AS day`);
    expect(row.day).toBeInstanceOf(Date);
    expect(row.day.toISOString()).toBe('2026-12-17T18:30:00.000Z');
  } finally {
    process.env.TZ = previous;
  }
});
```

| PostgreSQL type | Arrives in JavaScript as | Watch out for |
|---|---|---|
| `bigint` | a string | `Number()` silently rounds above 2<sup>53</sup> |
| `numeric` | a string | do money arithmetic with integers (paise) or a decimal library, never JS numbers |
| `timestamptz` | a `Date` | microseconds are cut to milliseconds |
| `date` | a `Date` at local midnight of the Node.js process | in Nagpur, 18 December becomes `2026-12-17T18:30:00.000Z`; return dates as text (`day::text`) or register a type parser |
| `json`, `jsonb` | parsed objects | numbers inside become JS numbers: cast money to text in SQL |

## Common mistakes and a review checklist — 🔴 P1

| Mistake | What happens | Instead |
|---|---|---|
| `NOT IN (subquery)` on a nullable column | the result silently becomes empty | `NOT EXISTS` |
| a window `ORDER BY` that is not unique | equal rows share a running total | add the primary key; write `ROWS BETWEEN …` |
| a filter on the optional side of a `LEFT JOIN` in `WHERE` | empty buckets vanish | put the condition in `ON` |
| grouping by day on a UTC server | night-shift output lands on the wrong day | `AT TIME ZONE 'Asia/Kolkata'`; name zones |
| an additive upsert of events that can repeat | totals double on redelivery | recompute and replace, or deduplicate by message ID |
| `UPDATE … FROM` a source with duplicate keys | an arbitrary row wins, with no error | a unique key on the source, or `MERGE` |
| `MERGE … NOT MATCHED BY SOURCE THEN DELETE` without a scope condition | other suppliers' rows deleted | add the condition to the `DELETE` branch |
| unindexed foreign keys | slow deletes and joins | index every referencing column |
| the application connects as the table owner | RLS silently does nothing | a separate role, or `FORCE ROW LEVEL SECURITY` |
| `SET` instead of `SET LOCAL` with pooled connections | the next request inherits the last user's context | `set_config(…, true)` inside the transaction |
| `OFFSET` over a large, live table | slow deep pages; rows repeat | keyset pagination |
| `Date`-based keyset cursors | rows in the same millisecond skipped | carry the timestamp as text |

Before approving SQL in a pull request, check:

- every value is a bind parameter, and every identifier comes from an allow-list;
- every `ORDER BY` that paginates or feeds a window function is unique;
- every nullable column used in `NOT IN`, `<>`, `=` or arithmetic has been thought about;
- time-zone conversion happens explicitly, at the edge;
- writes that may be retried are idempotent (Chapter 20);
- the rule the code relies on is also a constraint, if every writer must obey it;
- a new query on a large table has an index to use, with the plan checked (Chapter 24);
- data fixes run in a transaction, with timeouts, and return the changed rows.

## Exercises

All exercises use the tables from this half of the chapter. Run them in any PostgreSQL 18 or later. PGlite in Node.js works too, as used for this book.

1. **[Write, Medium]** The production plan for next week is 25 `PUMP-100` and 10 `MOTOR-5KW` as spare motors. Write one query that returns the total quantity of every *bought* item needed for the whole plan. Then extend it to subtract the stock on hand from a table `stock_on_hand(item_code, qty)`, never returning a negative requirement.

2. **[Write, Hard]** Using the `shifts` table and these status events, compute the total downtime of PRESS-1 in each shift of production day 18 December. A period that crosses a shift boundary must be split between the two shifts. Hint: PostgreSQL's range types have an intersection operator, `*`.

```sql
SET TIME ZONE 'Asia/Kolkata';
CREATE TABLE shifts (
  shift  text PRIMARY KEY,
  starts time NOT NULL,
  ends   time NOT NULL
);
INSERT INTO shifts VALUES
  ('A', '06:00', '14:00'), ('B', '14:00', '22:00'), ('C', '22:00', '06:00');
CREATE TABLE machine_events (
  machine text NOT NULL,
  at      timestamptz NOT NULL,
  status  text NOT NULL,
  PRIMARY KEY (machine, at)
);
INSERT INTO machine_events VALUES
  ('PRESS-1', '2026-12-18 06:00', 'RUNNING'),
  ('PRESS-1', '2026-12-18 13:30', 'DOWN'),
  ('PRESS-1', '2026-12-18 14:20', 'RUNNING'),
  ('PRESS-1', '2026-12-18 21:50', 'DOWN'),
  ('PRESS-1', '2026-12-18 22:30', 'RUNNING'),
  ('PRESS-1', '2026-12-19 03:00', 'DOWN'),
  ('PRESS-1', '2026-12-19 03:30', 'RUNNING');
```

3. **[Debug, Easy]** A purchasing report has two queries, and both give wrong answers. For each one, explain why and write a correct version. For the on-time percentage, decide (and state) what a delivery that has not arrived yet should count as. Use 18 December 2026 as the report date.

```sql
CREATE TABLE suppliers (supplier_code text PRIMARY KEY);
CREATE TABLE deliveries (
  delivery_no   text PRIMARY KEY,
  supplier_code text REFERENCES suppliers,   -- NULL for cash purchases from local shops
  promised_on   date NOT NULL,
  delivered_on  date,                        -- NULL while the goods are on the way
  result        text                         -- ACCEPTED or REJECTED; NULL until inspected
);
INSERT INTO suppliers VALUES ('SUP-17'), ('SUP-22'), ('SUP-31');
INSERT INTO deliveries VALUES
  ('D-1', 'SUP-17', '2026-12-01', '2026-12-01', 'ACCEPTED'),
  ('D-2', 'SUP-17', '2026-12-05', '2026-12-08', 'ACCEPTED'),
  ('D-3', 'SUP-22', '2026-12-03', '2026-12-03', 'REJECTED'),
  ('D-4', NULL,     '2026-12-04', '2026-12-04', 'REJECTED'),
  ('D-5', 'SUP-31', '2026-12-20', NULL, NULL),
  ('D-6', 'SUP-31', '2026-12-02', '2026-12-02', 'ACCEPTED'),
  ('D-7', 'SUP-22', '2026-12-12', NULL, NULL);
```

```sql
SELECT supplier_code FROM suppliers
WHERE supplier_code NOT IN (SELECT supplier_code FROM deliveries WHERE result = 'REJECTED');
```

```text
 supplier_code
---------------
(0 rows)
```

```sql
SELECT supplier_code,
       round(100.0 * avg(CASE WHEN delivered_on <= promised_on THEN 1 ELSE 0 END), 1)
         AS on_time_pct
FROM deliveries
GROUP BY supplier_code
ORDER BY supplier_code;
```

```text
 supplier_code | on_time_pct
---------------+-------------
 SUP-17        |        50.0
 SUP-22        |        50.0
 SUP-31        |        50.0
               |       100.0
(4 rows)
```

4. **[Write, Medium]** Write one statement that fills `daily_output` for a production day from the `counts_by_shift` view. Running it twice must change nothing the second time, and must say so. When a late count arrives, running it again must update only the affected line. Make the statement return what it changed.

5. **[Design, Medium]** Measuring instruments (gauges, micrometers) need valid calibration certificates. Design the table `calibration_certificates` so that the database itself enforces these rules, and show each rule rejecting a bad row:
    - a certificate number is unique per calibration lab;
    - the validity end date is not before the start date (both days are included);
    - two *issued* certificates of the same instrument never overlap (drafts and withdrawn certificates may);
    - an instrument has at most one draft certificate at a time.

6. **[Build, Medium]** Maintenance windows are planned per plant. Using the table below, add row-level security so that the application role sees and changes only its own plant's windows, cannot move a window to another plant, and gets no exemption from owning the table. Then show what the application sees, what happens when it updates another plant's window, and what the owner sees.

```sql
SET TIME ZONE 'Asia/Kolkata';
CREATE TABLE maintenance_windows (
  id      bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  plant   text NOT NULL,
  machine text NOT NULL,
  during  tstzrange NOT NULL,
  reason  text NOT NULL
);
INSERT INTO maintenance_windows (plant, machine, during, reason) VALUES
  ('NGP1', 'PRESS-1', '[2026-12-20 08:00, 2026-12-20 12:00)', 'Hydraulic seal change'),
  ('PUN1', 'LATHE-4', '[2026-12-21 09:00, 2026-12-21 11:00)', 'Spindle inspection');
```

7. **[Port, Medium]** Rewrite two queries from this chapter for SQL Server 2022: "the latest reading per machine" in its `LATERAL` form, keeping machines with no readings, and "every hour, including the empty ones". State any version requirements.

<!-- SOLUTIONS -->

### Exercise 1 — Requirements for a production plan

Start the recursion from the plan instead of a single item. `WITH RECURSIVE` applies to the whole `WITH` list, so the plan can be an ordinary CTE in front of the recursive one:

```sql
WITH RECURSIVE plan (item_code, qty) AS (
  VALUES ('PUMP-100', 25::numeric), ('MOTOR-5KW', 10::numeric)   -- 10 motors as spares
),
explosion AS (
  SELECT b.child_code AS item_code, p.qty * b.qty_per AS qty
  FROM plan p
  JOIN bom_lines b ON b.parent_code = p.item_code
  UNION ALL
  SELECT b.child_code, e.qty * b.qty_per
  FROM explosion e
  JOIN bom_lines b ON b.parent_code = e.item_code
)
SELECT e.item_code, round(sum(e.qty), 3) AS required, i.uom
FROM explosion e
JOIN items i USING (item_code)
WHERE i.procurement = 'BUY'
GROUP BY e.item_code, i.uom
ORDER BY e.item_code;
```

```text
  item_code   | required | uom
--------------+----------+-----
 BOLT-M10     |  490.000 | EA
 CABLE-4C     |   62.500 | M
 CASTING-200  |   25.000 | EA
 GASKET-200   |   50.000 | EA
 IMPELLER-200 |   25.000 | EA
 ROTOR-5KW    |   35.000 | EA
 STATOR-5KW   |   35.000 | EA
(7 rows)
```

The 490 bolts are 25 × (8 + 4 + 6) = 450 for the pumps (including their motors and casings), plus 10 × 4 = 40 for the spare motors. For net requirements, name the totals as one more CTE, join them to stock and clamp at zero with `greatest`:

```sql
CREATE TABLE stock_on_hand (item_code text PRIMARY KEY, qty numeric(12,3) NOT NULL);
INSERT INTO stock_on_hand VALUES ('BOLT-M10', 600), ('GASKET-200', 18), ('STATOR-5KW', 5);

WITH RECURSIVE plan (item_code, qty) AS (
  VALUES ('PUMP-100', 25::numeric), ('MOTOR-5KW', 10::numeric)
),
explosion AS (
  SELECT b.child_code AS item_code, p.qty * b.qty_per AS qty
  FROM plan p
  JOIN bom_lines b ON b.parent_code = p.item_code
  UNION ALL
  SELECT b.child_code, e.qty * b.qty_per
  FROM explosion e
  JOIN bom_lines b ON b.parent_code = e.item_code
),
requirements AS (
  SELECT e.item_code, sum(e.qty) AS required
  FROM explosion e
  JOIN items i USING (item_code)
  WHERE i.procurement = 'BUY'
  GROUP BY e.item_code
)
SELECT r.item_code, round(r.required, 3) AS required, coalesce(s.qty, 0) AS in_stock,
       round(greatest(r.required - coalesce(s.qty, 0), 0), 3) AS to_buy
FROM requirements r
LEFT JOIN stock_on_hand s USING (item_code)       -- items with no stock row must stay
ORDER BY r.item_code;
```

```text
  item_code   | required | in_stock | to_buy
--------------+----------+----------+--------
 BOLT-M10     |  490.000 |  600.000 |  0.000
 CABLE-4C     |   62.500 |        0 | 62.500
 CASTING-200  |   25.000 |        0 | 25.000
 GASKET-200   |   50.000 |   18.000 | 32.000
 IMPELLER-200 |   25.000 |        0 | 25.000
 ROTOR-5KW    |   35.000 |        0 | 35.000
 STATOR-5KW   |   35.000 |    5.000 | 30.000
(7 rows)
```

The `LEFT JOIN` and `coalesce` matter: items with no stock row must stay in the list, with nothing in stock. The 600 bolts in stock cover the 490 needed, so none are bought. MRP adds lead times, lot sizes and open orders on top of this. That is why the ERP does it, not your report.

### Exercise 2 — Downtime per shift

Turn each event into a time range (as in the gaps-and-islands section). Turn each shift into a range on the production day, then intersect the two:

```sql
WITH periods AS (
  SELECT machine, status,
         tstzrange(at, lead(at, 1, timestamptz '2026-12-19 06:00')
                         OVER (PARTITION BY machine ORDER BY at)) AS during
  FROM machine_events
  WHERE at >= '2026-12-18 06:00' AND at < '2026-12-19 06:00'
),
shift_windows AS (
  SELECT s.shift,
         tstzrange((day.d + s.starts) AT TIME ZONE 'Asia/Kolkata',
                   (day.d + s.ends + CASE WHEN s.ends <= s.starts THEN interval '1 day'
                                          ELSE interval '0' END) AT TIME ZONE 'Asia/Kolkata')
           AS during
  FROM shifts s
  CROSS JOIN (VALUES (date '2026-12-18')) AS day(d)
)
SELECT p.machine, w.shift,
       sum(upper(p.during * w.during) - lower(p.during * w.during)) AS downtime
FROM periods p
JOIN shift_windows w ON p.during && w.during          -- && = the ranges overlap
WHERE p.status = 'DOWN'
GROUP BY p.machine, w.shift
ORDER BY p.machine, w.shift;
```

```text
 machine | shift | downtime
---------+-------+----------
 PRESS-1 | A     | 00:30:00
 PRESS-1 | B     | 00:30:00
 PRESS-1 | C     | 01:00:00
(3 rows)
```

On its own, the `shift_windows` CTE returns three ranges. The `CASE` adds a day to shift C's end because that shift crosses midnight:

```text
 shift |                          during
-------+-----------------------------------------------------------
 A     | ["2026-12-18 06:00:00+05:30","2026-12-18 14:00:00+05:30")
 B     | ["2026-12-18 14:00:00+05:30","2026-12-18 22:00:00+05:30")
 C     | ["2026-12-18 22:00:00+05:30","2026-12-19 06:00:00+05:30")
(3 rows)
```

`&&` keeps only the pairs that overlap. `p.during * w.during` is the overlap itself, and `upper − lower` is its length. The 13:30–14:20 breakdown contributes 30 minutes to A and 20 to B; the 21:50–22:30 one, 10 minutes to B and 30 to C. Two edge cases remain for a real report. A shift with no downtime is missing from the result: start from `shift_windows` with a `LEFT JOIN` if the report must show zero. A machine already DOWN at 06:00 needs the last event before the window, as noted in the gaps-and-islands section.

### Exercise 3 — The supplier report that lies

The first query returns no suppliers because D-4, a cash purchase, has a NULL supplier and was rejected. The subquery therefore contains a NULL, and `NOT IN` can never be true. `NOT EXISTS` is not affected:

```sql
SELECT s.supplier_code FROM suppliers s
WHERE NOT EXISTS (
  SELECT 1 FROM deliveries d
  WHERE d.supplier_code = s.supplier_code AND d.result = 'REJECTED'
)
ORDER BY s.supplier_code;
```

```text
 supplier_code
---------------
 SUP-17
 SUP-31
(2 rows)
```

The second query has two bugs. Open deliveries count as late, because `delivered_on <= promised_on` is unknown and the `CASE` sends unknown to `ELSE 0`. Cash purchases also appear as a supplier with a NULL code. The rule chosen here: a delivery counts once it has arrived *or* is overdue. An overdue delivery (D-7, promised 12 December, still not here) is late. A delivery not yet due (D-5, promised 20 December) is left out:

```sql
SELECT supplier_code,
       count(*) FILTER (WHERE delivered_on IS NOT NULL
                           OR promised_on < date '2026-12-18') AS due,
       count(*) FILTER (WHERE delivered_on <= promised_on)     AS on_time,
       round(100.0 * count(*) FILTER (WHERE delivered_on <= promised_on)
             / nullif(count(*) FILTER (WHERE delivered_on IS NOT NULL
                                          OR promised_on < date '2026-12-18'), 0), 1)
         AS on_time_pct
FROM deliveries
WHERE supplier_code IS NOT NULL
GROUP BY supplier_code
ORDER BY supplier_code;
```

```text
 supplier_code | due | on_time | on_time_pct
---------------+-----+---------+-------------
 SUP-17        |   2 |       1 |        50.0
 SUP-22        |   2 |       1 |        50.0
 SUP-31        |   1 |       1 |       100.0
(3 rows)
```

The percentages happen to be similar, but they now mean something. SUP-31 is at 100% because its only due delivery came on time, not 50% because of a delivery that is not due yet. Write the rule into the report's description. Someone will ask.

### Exercise 4 — A summary job you can run twice

Recompute from the source and *replace* the stored values. The `WHERE` on `DO UPDATE` skips rows that would not change, and `RETURNING` reports what did change:

```sql
INSERT INTO daily_output AS d (line, day, good, scrap)
SELECT line, production_day, sum(good), sum(scrap)
FROM counts_by_shift
WHERE production_day = date '2026-12-18'
GROUP BY line, production_day
ON CONFLICT (line, day) DO UPDATE
   SET good = excluded.good, scrap = excluded.scrap         -- replace, never add
   WHERE (d.good, d.scrap) IS DISTINCT FROM (excluded.good, excluded.scrap)
RETURNING d.line, old.good AS good_before, new.good AS good_after;
```

```text
  line  | good_before | good_after
--------+-------------+------------
 LINE-A |             |        406
 LINE-B |             |         63
(2 rows)
```

The second run changes nothing and says so:

```text
 line | good_before | good_after
------+-------------+------------
(0 rows)
```

A late count arrives for line B:

```sql
INSERT INTO production_counts VALUES ('LINE-B', '2026-12-19 04:15', 12, 1);
```

```text
  line  | good_before | good_after
--------+-------------+------------
 LINE-B |          63 |         75
(1 row)
```

Because the statement replaces values instead of adding to them, it can be retried after a failure, run again by a scheduler that fired twice, or rerun after a correction, and it always converges on the truth. If counts can also be *deleted*, a line can drop out of the source entirely. A `MERGE` with `WHEN NOT MATCHED BY SOURCE AND t.day = …` (scoped to the day, as the supplier example showed) also removes its stale row.

### Exercise 5 — Calibration certificate rules

```sql
CREATE EXTENSION IF NOT EXISTS btree_gist;
CREATE TABLE calibration_certificates (
  lab_code       text NOT NULL,
  certificate_no text NOT NULL,
  instrument_id  text NOT NULL,
  status         text NOT NULL CHECK (status IN ('DRAFT', 'ISSUED', 'WITHDRAWN')),
  valid_from     date NOT NULL,
  valid_to       date NOT NULL,                       -- the last valid day, inclusive
  CONSTRAINT cert_number_unique UNIQUE (lab_code, certificate_no),
  CONSTRAINT cert_validity_order CHECK (valid_to >= valid_from),
  CONSTRAINT cert_issued_no_overlap EXCLUDE USING gist (
    instrument_id WITH =,
    daterange(valid_from, valid_to, '[]') WITH &&     -- '[]': both ends included
  ) WHERE (status = 'ISSUED')                         -- drafts and withdrawn ones may overlap
);
CREATE UNIQUE INDEX cert_one_draft_per_instrument
  ON calibration_certificates (instrument_id) WHERE status = 'DRAFT';

INSERT INTO calibration_certificates VALUES
  ('LAB-1', 'C-1001', 'GAUGE-7', 'ISSUED',    '2026-01-01', '2026-12-31'),
  ('LAB-1', 'C-0999', 'GAUGE-7', 'WITHDRAWN', '2026-06-01', '2027-05-31'),  -- allowed
  ('LAB-1', 'C-1002', 'GAUGE-7', 'DRAFT',     '2027-01-01', '2027-12-31');
SELECT count(*) AS certificates FROM calibration_certificates;
```

```text
 certificates
--------------
            3
(1 row)
```

An issued certificate that overlaps C-1001 on its last day, 31 December, is refused. The error shows ranges in PostgreSQL's canonical half-open form. `[2026-01-01,2026-12-31]` is stored as `[2026-01-01,2027-01-01)`:

```sql
INSERT INTO calibration_certificates VALUES
  ('LAB-2', 'K-77', 'GAUGE-7', 'ISSUED', '2026-12-31', '2027-12-30');
```

```text
ERROR:  conflicting key value violates exclusion constraint "cert_issued_no_overlap"
DETAIL:  Key (instrument_id, daterange(valid_from, valid_to, '[]'::text))=(GAUGE-7,
    [2026-12-31,2027-12-31)) conflicts with existing key (instrument_id, daterange(valid_from,
    valid_to, '[]'::text))=(GAUGE-7, [2026-01-01,2027-01-01)).
```

```sql
INSERT INTO calibration_certificates VALUES
  ('LAB-1', 'C-1003', 'GAUGE-7', 'DRAFT', '2027-01-01', '2027-12-31');
```

```text
ERROR:  duplicate key value violates unique constraint "cert_one_draft_per_instrument"
DETAIL:  Key (instrument_id)=(GAUGE-7) already exists.
```

```sql
INSERT INTO calibration_certificates VALUES
  ('LAB-1', 'C-1004', 'GAUGE-9', 'ISSUED', '2026-12-31', '2026-01-01');
```

```text
ERROR:  new row for relation "calibration_certificates" violates check constraint
    "cert_validity_order"
DETAIL:  Failing row contains (LAB-1, C-1004, GAUGE-9, ISSUED, 2026-12-31, 2026-01-01).
```

```sql
INSERT INTO calibration_certificates VALUES
  ('LAB-1', 'C-1001', 'GAUGE-9', 'ISSUED', '2026-01-01', '2026-12-31');
```

```text
ERROR:  duplicate key value violates unique constraint "cert_number_unique"
DETAIL:  Key (lab_code, certificate_no)=(LAB-1, C-1001) already exists.
```

Issuing the draft works, because its validity starts the day after C-1001 ends:

```sql
UPDATE calibration_certificates SET status = 'ISSUED' WHERE certificate_no = 'C-1002'
RETURNING certificate_no, status;
```

```text
 certificate_no | status
----------------+--------
 C-1002         | ISSUED
(1 row)
```

The withdrawn certificate C-0999 overlaps both and was accepted, because the exclusion constraint's `WHERE (status = 'ISSUED')` makes it partial. `CHECK (valid_to >= valid_from)` allows one-day certificates. Inclusive date ranges (`'[]'`) match how people talk about validity ("valid until 31 December").

### Exercise 6 — Plant isolation for maintenance windows

```sql
CREATE ROLE maintenance_owner;
CREATE ROLE maintenance_app;
ALTER TABLE maintenance_windows OWNER TO maintenance_owner;
GRANT SELECT, INSERT, UPDATE, DELETE ON maintenance_windows TO maintenance_app;

ALTER TABLE maintenance_windows ENABLE ROW LEVEL SECURITY;
ALTER TABLE maintenance_windows FORCE ROW LEVEL SECURITY;   -- the owner is filtered too
CREATE POLICY plant_isolation ON maintenance_windows
  USING (plant = current_setting('app.plant', true))
  WITH CHECK (plant = current_setting('app.plant', true));
```

As the application, inside a transaction for Nagpur:

```sql
SET ROLE maintenance_app;
BEGIN;
SELECT set_config('app.plant', 'NGP1', true);
SELECT plant, machine, reason FROM maintenance_windows;
```

```text
 plant | machine |        reason
-------+---------+-----------------------
 NGP1  | PRESS-1 | Hydraulic seal change
(1 row)
```

Updating Pune's window does not fail. It *affects no rows*, because RLS hides the row from the `UPDATE` exactly as it hides it from a `SELECT`. Check the affected-row count in the application when a missing row matters:

```sql
UPDATE maintenance_windows SET reason = 'Cancelled' WHERE machine = 'LATHE-4'
RETURNING id;
```

```text
 id
----
(0 rows)
```

Moving Nagpur's own window to Pune is refused by `WITH CHECK`:

```sql
UPDATE maintenance_windows SET plant = 'PUN1' WHERE machine = 'PRESS-1';
```

```text
ERROR:  new row violates row-level security policy for table "maintenance_windows"
```

With `FORCE ROW LEVEL SECURITY`, even the owner sees nothing without a plant setting:

```sql
RESET ROLE;
SET ROLE maintenance_owner;
SELECT count(*) AS owner_sees FROM maintenance_windows;
```

```text
 owner_sees
------------
          0
(1 row)
```

Data-fix scripts that must see every plant then run as a separate administrative role with `BYPASSRLS`, which keeps the exception explicit and visible in the audit log.

### Exercise 7 — Two queries for SQL Server

These follow Microsoft's documentation for SQL Server 2022 and were not run for this book. Run them on a real instance before relying on them.

```sql
-- Latest reading per machine, keeping machines with no readings
SELECT m.machine, r.read_at, r.temperature_c
FROM machines AS m
OUTER APPLY (                                 -- LEFT JOIN LATERAL ... ON true
  SELECT TOP (1) s.read_at, s.temperature_c
  FROM sensor_readings AS s
  WHERE s.machine = m.machine
  ORDER BY s.read_at DESC
) AS r
ORDER BY m.machine;
```

```sql
-- Every hour, including the empty ones (GENERATE_SERIES needs SQL Server 2022
-- and database compatibility level 160)
DECLARE @from datetimeoffset = '2026-12-18T06:00:00+05:30';

SELECT FORMAT(h.hour_start, 'HH:mm') AS [hour],
       COALESCE(SUM(p.good), 0)  AS good,
       COALESCE(SUM(p.scrap), 0) AS scrap
FROM (SELECT DATEADD(hour, value, @from) AS hour_start
      FROM GENERATE_SERIES(0, 5)) AS h
LEFT JOIN production_counts AS p
       ON p.line = 'LINE-A'
      AND p.counted_at >= h.hour_start
      AND p.counted_at <  DATEADD(hour, 1, h.hour_start)
GROUP BY h.hour_start
ORDER BY h.hour_start;
```

Notes on the port:

- `OUTER APPLY` is SQL Server's `LEFT JOIN LATERAL`, and `CROSS APPLY` is the inner version.
- `TOP (1)` with `ORDER BY` replaces `LIMIT 1`.
- `GENERATE_SERIES` in SQL Server produces numbers, not timestamps, so the hours are built with `DATEADD`. On older versions, a small table of numbers or a recursive CTE does the same job.
- `datetimeoffset` is the counterpart of `timestamptz`.
- `FORMAT` is convenient but slow on large result sets. Format in the application if the query returns many rows.
