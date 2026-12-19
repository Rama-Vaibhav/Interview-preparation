# Database Engineering: Plans, Indexes, Concurrency and Safe Change

> **Chapter goal:** make a database fast, correct when many users write at once, and safe to change while it is in use. You will learn how PostgreSQL stores rows and why tables bloat; how to read a query plan and design the index it needs; how to find the queries that matter; which anomalies each isolation level prevents, and four patterns for correct concurrent updates; how locks, deadlocks and timeouts behave, and why one harmless-looking `ALTER TABLE` can stop an application; how to size connection pools; and how to change a schema without downtime. Chapters 21 and 22 taught you to write SQL. This chapter is about running it in production.

> **Note:** every result in this chapter is real output from a PostgreSQL 19.0 server (the conda-forge build, on an Apple-silicon laptop) created for the chapter. Single-session examples are `psql` output. Examples with several sessions come from a script that drives two to four connections, named A, B, C and M (for "monitor"), in a fixed order through node-postgres 8.23.1, and prints what `psql` would print. When a statement has to wait, the transcript says so and names the session it waits for: the script asks the server through `pg_blocking_pids`, as you would during an incident. The replication examples add a second server, a standby streaming from the first with a deliberate two-second replay delay; their prompts are P (primary) and R (replica). The application code is one TypeScript project, type-checked with TypeScript 7.1.2, whose 27 Vitest 5.1.2 tests run on Node.js 24.12 against the same server. Timings come from one laptop and vary from run to run. Compare them with each other, not with your own machine. Chapter 20 had to explain row locks and `SKIP LOCKED` from the documentation, because PGlite serves one connection at a time; here they run.

> **In the enterprise:** Chapter 1 verified that the group's ERP, SAP S/4HANA, runs on the SAP HANA database (V2), and Chapter 21 explained why custom applications must not write to the ERP's tables. Which database the company's own applications use is not public; Chapter 1 lists it as an open question. This chapter teaches with PostgreSQL because it is free, widely used, and shows its internals openly. A section near the end maps every idea to SQL Server, Oracle and MySQL. Row versions, plans, indexes, isolation, locks, pools and online schema changes exist in all of them, even where the syntax differs.

## How PostgreSQL stores rows: MVCC and VACUUM — 🔴 P1

A PostgreSQL table is a file of 8 kB **pages**. Each page holds row **versions**, also called **tuples**. An `UPDATE` never changes a row in place. It writes a new version and marks the old one as superseded. This design is **multiversion concurrency control (MVCC)**, and it explains much of PostgreSQL's behaviour: why readers never wait for writers, why tables grow, why `VACUUM` exists, and why a forgotten transaction can slow a database down.

Every row carries hidden system columns. `ctid` is the version's physical address, as (page, item number). `xmin` is the ID of the transaction that created the version. `xmax` is the ID of the transaction that deleted or superseded it, or 0 if none has. You can select these columns like any other:

```sql
CREATE TABLE bins (
  bin_code  text PRIMARY KEY,
  item_code text NOT NULL,
  qty       numeric(12,3) NOT NULL
);
INSERT INTO bins VALUES ('NGP1-A-01', 'ITM-00010', 40), ('NGP1-A-02', 'ITM-00011', 15);
SELECT ctid, xmin, xmax, bin_code, qty FROM bins;
UPDATE bins SET qty = qty - 5 WHERE bin_code = 'NGP1-A-01';
SELECT ctid, xmin, xmax, bin_code, qty FROM bins;
```

```text
CREATE TABLE
INSERT 0 2
 ctid  | xmin | xmax | bin_code  |  qty
-------+------+------+-----------+--------
 (0,1) |  924 |    0 | NGP1-A-01 | 40.000
 (0,2) |  924 |    0 | NGP1-A-02 | 15.000
(2 rows)

UPDATE 1
 ctid  | xmin | xmax | bin_code  |  qty
-------+------+------+-----------+--------
 (0,2) |  924 |    0 | NGP1-A-02 | 15.000
 (0,3) |  925 |    0 | NGP1-A-01 | 35.000
(2 rows)
```

The update gave bin `NGP1-A-01` a new address, `(0,3)`, and a new `xmin`: transaction 925 created it. The old version is still at `(0,1)`. Its `xmax` now holds 925, so new snapshots skip it. A transaction that started before 925 committed still sees 40 there, without waiting for anything. This is why, in PostgreSQL, **readers never block writers and writers never block readers**. Only two writers of the same row wait for each other.

```mermaid
flowchart LR
    subgraph P["Page 0 of table bins (8 kB)"]
        T1["(0,1) NGP1-A-01, qty 40<br/>xmin 924, xmax 925<br/>dead once no snapshot needs it"]
        T2["(0,2) NGP1-A-02, qty 15<br/>xmin 924, xmax 0<br/>live"]
        T3["(0,3) NGP1-A-01, qty 35<br/>xmin 925, xmax 0<br/>live"]
    end
    T1 -. "UPDATE wrote a new version" .-> T3
```

A superseded version that no running transaction can still see is **dead**. Something must reclaim its space, and that something is `VACUUM`:

```sql
UPDATE bins SET qty = qty + 1;
UPDATE bins SET qty = qty + 1;
SELECT pg_stat_force_next_flush();
SELECT n_live_tup, n_dead_tup, n_tup_upd, n_tup_hot_upd
FROM pg_stat_user_tables WHERE relname = 'bins';
VACUUM bins;
SELECT pg_stat_force_next_flush();
SELECT n_live_tup, n_dead_tup FROM pg_stat_user_tables WHERE relname = 'bins';
```

```text
UPDATE 2
UPDATE 2
 pg_stat_force_next_flush
--------------------------

(1 row)

 n_live_tup | n_dead_tup | n_tup_upd | n_tup_hot_upd
------------+------------+-----------+---------------
          2 |          5 |         5 |             5
(1 row)

VACUUM
 pg_stat_force_next_flush
--------------------------

(1 row)

 n_live_tup | n_dead_tup
------------+------------
          2 |          0
(1 row)
```

The earlier update and two more updates of both rows left five dead versions; `VACUUM` removed them all. `n_tup_hot_upd` shows that all five updates were **HOT** (heap-only tuple) updates. When an update changes no indexed column and the new version fits on the same page, PostgreSQL does not touch the indexes at all. HOT updates are much cheaper, which is one reason not to index columns that change often. (`pg_stat_force_next_flush()` only makes the statistics in this demonstration current at once; you never need it in practice.)

`VACUUM` does four jobs:

- It marks the space of dead versions as reusable, so new versions fill old pages instead of growing the file.
- It updates the **visibility map**, which records pages whose rows are visible to everyone. Index-only scans depend on it, as you will see later in this chapter.
- It **freezes** old rows. Transaction IDs are 32-bit counters that wrap around; freezing marks old rows as visible to all future transactions, so that wraparound never makes them disappear. If freezing falls too far behind, PostgreSQL stops assigning new transaction IDs to protect the data, which means it refuses writes. This is why autovacuum must never be switched off.
- `VACUUM ANALYZE` also refreshes the planner's statistics.

The **autovacuum** daemon runs `VACUUM` and `ANALYZE` automatically. By default it vacuums a table when its dead versions exceed 50 + 20% of its rows (`autovacuum_vacuum_threshold` and `autovacuum_vacuum_scale_factor`), checking every minute. PostgreSQL 19 adds parallel autovacuum workers and a scoring system that decides which tables to process first.

### Bloat

`VACUUM` makes space reusable, but it seldom gives it back to the operating system. This experiment updates every one of the million rows in `stock_movements`:

```sql
\timing on
SELECT pg_size_pretty(pg_table_size('stock_movements')) AS before;
UPDATE stock_movements SET ref_doc = ref_doc;
SELECT pg_size_pretty(pg_table_size('stock_movements')) AS after_update;
VACUUM stock_movements;
SELECT pg_size_pretty(pg_table_size('stock_movements')) AS after_vacuum;
VACUUM FULL stock_movements;
SELECT pg_size_pretty(pg_table_size('stock_movements')) AS after_vacuum_full;
\timing off
VACUUM ANALYZE stock_movements;
```

```text
Timing is on.
 before
--------
 81 MB
(1 row)

Time: 0.092 ms
UPDATE 1000000
Time: 1855.268 ms (00:01.855)
 after_update
--------------
 161 MB
(1 row)

Time: 0.083 ms
VACUUM
Time: 185.097 ms
 after_vacuum
--------------
 161 MB
(1 row)

Time: 0.143 ms
VACUUM
Time: 393.511 ms
 after_vacuum_full
-------------------
 81 MB
(1 row)

Time: 0.099 ms
Timing is off.
VACUUM
```

The update doubled the table from 81 MB to 161 MB, because each row now had two versions. `VACUUM` took 185 ms and did not shrink the file: it marked half of it as free space for future rows. `VACUUM FULL` did shrink it, by copying the live rows into a new file. The extra 80 MB is **bloat**. Some bloat is normal and even useful, because updates can reuse the free space. Too much makes every sequential scan read pages that are mostly empty.

`VACUUM FULL` has a serious cost: it holds an `ACCESS EXCLUSIVE` lock on the table for the whole rewrite. Here session A runs it on a 447 MB table while B tries to update one row:

```text
M=> SELECT pg_size_pretty(pg_table_size('movements')) AS table_size;
 table_size
------------
 447 MB
(1 row)

A=> VACUUM FULL movements;
(A is still running)
B=> UPDATE movements SET qty = 0 WHERE id = 42;
(B waits for A)
(2 seconds pass)
(A's VACUUM completes)
VACUUM
(B's UPDATE completes)
UPDATE 1
M=> SELECT pg_size_pretty(pg_table_size('movements')) AS table_size;
 table_size
------------
 223 MB
(1 row)
```

Nobody could read or write the table until the rewrite finished. On a real table that takes minutes, which is an outage. **PostgreSQL 19 adds `REPACK`**, which replaces `VACUUM FULL` and `CLUSTER` (both remain for compatibility). With the `CONCURRENTLY` option, it holds a weaker `SHARE UPDATE EXCLUSIVE` lock for most of the work and takes `ACCESS EXCLUSIVE` only briefly at the end, to swap in the new files:

```text
M=> SELECT pg_size_pretty(pg_table_size('movements')) AS table_size;
 table_size
------------
 447 MB
(1 row)

A=> REPACK (CONCURRENTLY) movements;
(A is still running)
B=> UPDATE movements SET qty = 0 WHERE id = 42;
UPDATE 1
M=> SELECT command, phase, heap_blks_scanned, heap_blks_total
M-> FROM pg_stat_progress_repack;
 command |       phase       | heap_blks_scanned | heap_blks_total
---------+-------------------+-------------------+-----------------
 REPACK  | seq scanning heap |             44599 |           57143
(1 row)

(2 seconds pass)
(A's REPACK completes)
REPACK
M=> SELECT pg_size_pretty(pg_table_size('movements')) AS table_size;
 table_size
------------
 223 MB
(1 row)
```

B's update completed at once while A was still copying, and the progress view showed how far A had got. The documentation lists conditions for `REPACK (CONCURRENTLY)`:

- the table needs a primary key, or a replica identity index;
- it cannot be partitioned or unlogged;
- the command cannot run inside a transaction block;
- it needs free disk space for a full copy of the table and its indexes;
- it is not MVCC-safe for transactions whose snapshot predates it: to them, the table will appear empty.

On PostgreSQL 18 and earlier, the `pg_repack` extension does the same job.

### The transaction that holds VACUUM back

`VACUUM` may remove a dead version only when no running transaction can still see it. One old transaction therefore protects every version that was alive when it took its snapshot, in every table of the database. In this transcript, A opens a `REPEATABLE READ` transaction and reads; B updates both rows and runs `VACUUM`. `pgstattuple` counts the versions exactly:

```text
A=> BEGIN ISOLATION LEVEL REPEATABLE READ;
BEGIN
A=> SELECT count(*) FROM stock;
 count
-------
     2
(1 row)

B=> UPDATE stock SET qty = qty - 1;
UPDATE 2
B=> VACUUM stock;
VACUUM
B=> SELECT tuple_count, dead_tuple_count FROM pgstattuple('stock');
 tuple_count | dead_tuple_count
-------------+------------------
           2 |                2
(1 row)

M=> SELECT application_name AS session, state, backend_xmin,
M->        age(backend_xmin) AS xids_behind
M-> FROM pg_stat_activity
M-> WHERE backend_xmin IS NOT NULL AND pid <> pg_backend_pid();
 session |        state        | backend_xmin | xids_behind
---------+---------------------+--------------+-------------
 A       | idle in transaction |         4548 |           1
(1 row)

A=> COMMIT;
COMMIT
B=> VACUUM stock;
VACUUM
B=> SELECT tuple_count, dead_tuple_count FROM pgstattuple('stock');
 tuple_count | dead_tuple_count
-------------+------------------
           2 |                0
(1 row)
```

While A was open, `VACUUM` could remove nothing. `pg_stat_activity` named the culprit: a session **idle in transaction**, whose `backend_xmin` is the oldest transaction ID it still needs. Once A committed, the same `VACUUM` removed both dead versions. `VACUUM (VERBOSE)` reports the same situation as "2 are dead but not yet removable".

> **Production failure:** an analyst connected a desktop reporting tool to the production database on Friday evening. The tool opened a transaction, ran one query and kept the connection open, idle in transaction, over the weekend. A table of machine readings receives thousands of updates an hour. Autovacuum ran on schedule but could remove nothing, and by Monday the table had grown from 4 GB to 30 GB. Every scan of it was seven times slower, and the plant dashboard timed out. The fix took a minute: `pg_terminate_backend` on that session, then `VACUUM`. Preventing a repeat took three changes. Set `idle_in_transaction_session_timeout` for every role that people use interactively. Alert when any transaction is older than a few minutes. Give reporting tools a read replica instead of the primary.

This query lists the oldest transactions; it belongs on every database dashboard:

```sql
SELECT pid, application_name, state,
       now() - xact_start AS xact_age,
       age(backend_xmin) AS xids_behind,
       left(query, 60) AS last_query
FROM pg_stat_activity
WHERE xact_start IS NOT NULL
ORDER BY xact_start
LIMIT 10;
```

> **Remember:** keep transactions short. Do the slow work (HTTP calls, file uploads, waiting for a person) outside the transaction, then open it, write and commit. A transaction should last milliseconds, not minutes.

## Reading a query plan — 🔴 P1

The SQL you write says *what* you want. The **planner** decides *how* to get it: which indexes to use, in which order to join tables, how to sort. It chooses the plan with the lowest estimated cost, and the estimates come from statistics about each table. `EXPLAIN` shows the chosen plan; `EXPLAIN ANALYZE` also runs the query and adds what really happened. Reading plans is the core skill of database performance work, and the same ideas apply in every relational database.

### EXPLAIN: the plan and its estimates

```sql
EXPLAIN SELECT * FROM stock_movements WHERE item_code = 'ITM-00042';
```

```text
                                     QUERY PLAN
------------------------------------------------------------------------------------
 Gather  (cost=1000.00..16538.33 rows=200 width=52)
   Workers Planned: 2
   ->  Parallel Seq Scan on stock_movements  (cost=0.00..15518.33 rows=83 width=52)
         Filter: (item_code = 'ITM-00042'::text)
(4 rows)
```

Read the plan as a tree, from the innermost node outwards:

- `Parallel Seq Scan on stock_movements` reads the whole table. `Filter` is the condition applied to each row.
- `Gather` collects rows from two parallel workers. Together with the leader process, three processes share the scan.
- `cost=0.00..15518.33` gives the estimated cost before the first row and up to the last row, in arbitrary units based on reading one page sequentially (`seq_page_cost = 1`). Costs are only useful for comparing plans for the same query.
- `rows=200` is the estimated number of rows; `width=52` is the estimated average row size in bytes.

### EXPLAIN ANALYZE: what actually happened

`EXPLAIN ANALYZE` runs the query and reports real times and row counts next to the estimates. `BUFFERS` adds the number of 8 kB pages each node touched; since PostgreSQL 18 it is included automatically with `ANALYZE`.

```sql
EXPLAIN (ANALYZE, BUFFERS) SELECT * FROM stock_movements WHERE item_code = 'ITM-00042';
```

```text
                                     QUERY PLAN
------------------------------------------------------------------------------------
 Gather  (cost=1000.00..16538.33 rows=200 width=52)
     (actual time=0.235..12.212 rows=200.00 loops=1)
   Workers Planned: 2
   Workers Launched: 2
   Buffers: shared hit=444 read=9866
   ->  Parallel Seq Scan on stock_movements  (cost=0.00..15518.33 rows=83 width=52)
           (actual time=0.185..10.141 rows=66.67 loops=3)
         Filter: (item_code = 'ITM-00042'::text)
         Rows Removed by Filter: 333267
         Buffers: shared hit=444 read=9866
 Planning Time: 0.009 ms
 Execution Time: 12.229 ms
(10 rows)
```

The things to read, in order:

1. **Execution time.** 12.2 ms, to return 200 rows.
2. **Actual versus estimated rows.** The estimate of 200 matched the actual 200: the statistics are good. `rows=66.67 loops=3` is an average per loop: three processes found 66.67 rows each. Multiply by `loops` before you compare. When estimated and actual rows differ by a factor of ten or more, the planner may be choosing a bad plan, as you will see shortly.
3. **Work thrown away.** `Rows Removed by Filter: 333267` per process means that the query read almost a million rows to keep 200. That ratio is the clearest sign of a missing index.
4. **Buffers.** `shared hit=444 read=9866` means 444 pages came from PostgreSQL's cache and 9,866 from the operating system or disk: 10,310 pages of 8 kB, or 81 MB, the whole table. Buffer counts measure work in a way that timings on a warm cache do not.
5. **Time per node.** `actual time=0.185..10.141` is the time to the first row and to the last row, in milliseconds, per loop, and includes the node's children.

> **Caution:** `EXPLAIN ANALYZE` executes the statement. `EXPLAIN ANALYZE DELETE …` deletes the rows. To analyse a data-changing statement, wrap it in `BEGIN; EXPLAIN ANALYZE …; ROLLBACK;`. Run plans against production-sized data, too. The planner chooses differently for 50 rows than for 5 million, so a plan from a developer's laptop proves little about production.

### The node types you will meet

| Node | What it does | Good sign when | Warning sign when |
|---|---|---|---|
| Seq Scan | Reads every page of the table | The query needs a large share of the rows, or the table is small | `Rows Removed by Filter` is large compared with the rows returned |
| Index Scan | Walks an index and fetches each matching row from the table | Few rows match, or the index also provides the order | Thousands of random table fetches |
| Index Only Scan | Answers from the index alone | `Heap Fetches` is 0 or small | `Heap Fetches` is high: the visibility map is stale (run `VACUUM`) |
| Bitmap Index Scan and Bitmap Heap Scan | Collects matching row addresses, sorts them by page, then reads each page once | A moderate number of rows spread over many pages | `lossy` blocks with many rows removed by recheck (except with BRIN, where that is normal) |
| Nested Loop | For each row of the outer input, looks up matches in the inner | The outer side is small and the inner side has an index | Many outer rows (`loops` in the thousands) |
| Hash Join | Builds a hash table from one input, probes it with the other | Joining large sets on equality | `Batches` greater than 1: the hash spilled to disk (raise `work_mem` for that query) |
| Merge Join | Merges two inputs sorted on the join key | Both inputs arrive sorted from indexes | An explicit large sort feeding it |
| Sort, Incremental Sort | Sorts rows | `Memory` sort method | `external merge Disk: …` means the sort spilled to disk |
| HashAggregate, GroupAggregate | `GROUP BY` | — | `Batches` greater than 1 |
| Gather, Gather Merge | Combines the work of parallel workers | Large scans and aggregates | Small queries made parallel |
| Limit | Stops after N rows | Above an index scan that returns rows in order | Above a large sort: everything is sorted to return a few rows |

### When the statistics are wrong

`ANALYZE` (run automatically by autovacuum) samples each table and stores, per column, the fraction of nulls, the number of distinct values, the most common values with their frequencies, and a histogram. To estimate a condition on two columns, the planner multiplies their individual selectivities, which assumes the columns are **independent**. Columns in business data often are not. In this data, every work centre belongs to one plant:

```sql
SET max_parallel_workers_per_gather = 0;
EXPLAIN ANALYZE
SELECT count(*) FROM work_orders WHERE plant_code = 'PUN1' AND work_center = 'PUN1-WC2';
```

```text
SET
                                           QUERY PLAN
------------------------------------------------------------------------------------------------
 Aggregate  (cost=5065.28..5065.29 rows=1 width=8) (actual time=5.594..5.594 rows=1.00 loops=1)
   Buffers: shared hit=2062
   ->  Seq Scan on work_orders  (cost=0.00..5062.00 rows=1311 width=0)
           (actual time=0.003..5.391 rows=9524.00 loops=1)
         Filter: ((plant_code = 'PUN1'::text) AND (work_center = 'PUN1-WC2'::text))
         Rows Removed by Filter: 190476
         Buffers: shared hit=2062
 Planning:
   Buffers: shared hit=3
 Planning Time: 0.021 ms
 Execution Time: 5.599 ms
(10 rows)
```

The planner expected 1,311 orders and found 9,524. It multiplied the probability that `plant_code = 'PUN1'` by the probability that `work_center = 'PUN1-WC2'`, not knowing that the second implies the first. **Extended statistics** tell it:

```sql
CREATE STATISTICS work_orders_plant_wc (dependencies) ON plant_code, work_center
  FROM work_orders;
ANALYZE work_orders;
EXPLAIN ANALYZE
SELECT count(*) FROM work_orders WHERE plant_code = 'PUN1' AND work_center = 'PUN1-WC2';
RESET max_parallel_workers_per_gather;
```

```text
CREATE STATISTICS
ANALYZE
                                           QUERY PLAN
------------------------------------------------------------------------------------------------
 Aggregate  (cost=5085.00..5085.01 rows=1 width=8) (actual time=5.506..5.507 rows=1.00 loops=1)
   Buffers: shared hit=2062
   ->  Seq Scan on work_orders  (cost=0.00..5062.00 rows=9200 width=0)
           (actual time=0.003..5.315 rows=9524.00 loops=1)
         Filter: ((plant_code = 'PUN1'::text) AND (work_center = 'PUN1-WC2'::text))
         Rows Removed by Filter: 190476
         Buffers: shared hit=2062
 Planning:
   Buffers: shared hit=23
 Planning Time: 0.079 ms
 Execution Time: 5.513 ms
(10 rows)

RESET
```

The estimate is now 9,200, close to the truth. The plan did not change here, because a sequential scan was the only sensible plan either way. In a join, an estimate that is seven times too low is what makes the planner choose a nested loop that runs thousands of times instead of one hash join. When a plan looks wrong, look for the first node, reading from the inside out, where estimated and actual rows diverge; the cause is almost always there. Common causes: correlated columns (extended statistics), stale statistics after a bulk load (run `ANALYZE`), conditions the planner cannot estimate, such as functions of columns, and skewed data where one value is far more common than the rest.

> **Professional note:** to capture the plans of slow queries in production, where you cannot rerun them by hand, load the `auto_explain` module and set `auto_explain.log_min_duration` (for example to `'500ms'`). Plans of slow statements then appear in the server log. To stabilise plans that the planner keeps changing, PostgreSQL 19 adds the `pg_plan_advice` module. Treat it as a last resort, after fixing statistics, indexes and the query itself.

> **Security:** online plan visualisers make plans easier to read, but a plan contains literal values from the query, such as customer names, prices and document numbers. Do not paste plans from production into a public website. Use a tool your company has approved, or remove the values first.

## Indexes that earn their place — 🔴 P1

An **index** is a separate structure that maps column values to row addresses (`ctid`s), so that the database can find rows without reading the whole table. The default kind, the **B-tree**, keeps its keys sorted in a balanced tree. Finding a key among millions takes three or four page reads, and a B-tree serves equality (`=`), ranges (`<`, `BETWEEN`), `ORDER BY` and `IN` lists. Indexes are not free. Every `INSERT` must update every index on the table, they take disk and cache space, and the planner uses an index only when the query's conditions fit it. This section is about designing indexes that pay for themselves.

### One index, one query

The query from the previous section read 10,310 pages to return 200 rows. Give it an index:

```sql
\timing on
CREATE INDEX stock_movements_item ON stock_movements (item_code);
\timing off
```

```text
Timing is on.
CREATE INDEX
Time: 238.062 ms
Timing is off.
```

```sql
EXPLAIN (ANALYZE, BUFFERS) SELECT * FROM stock_movements WHERE item_code = 'ITM-00042';
```

```text
                                     QUERY PLAN
-------------------------------------------------------------------------------------
 Bitmap Heap Scan on stock_movements  (cost=5.97..721.53 rows=200 width=52)
     (actual time=0.042..0.251 rows=200.00 loops=1)
   Recheck Cond: (item_code = 'ITM-00042'::text)
   Heap Blocks: exact=200
   Buffers: shared hit=18 read=186
   ->  Bitmap Index Scan on stock_movements_item  (cost=0.00..5.92 rows=200 width=0)
           (actual time=0.015..0.015 rows=200.00 loops=1)
         Index Cond: (item_code = 'ITM-00042'::text)
         Index Searches: 1
         Buffers: shared read=4
 Planning:
   Buffers: shared hit=16 read=1
 Planning Time: 0.096 ms
 Execution Time: 0.262 ms
(12 rows)
```

The time fell from 12.2 ms to 0.26 ms, and the work from 10,310 pages to 204. The plan is a **bitmap scan**: the index scan collects the addresses of the 200 matching rows, the heap scan sorts them by page and reads each page once. The 200 rows lie on 200 different pages (`Heap Blocks: exact=200`), because movements of one item are spread over three years. Building the index took 238 ms. During that time it blocked all writes to the table, as the section on schema changes shows; on a large production table you would build it with `CREATE INDEX CONCURRENTLY`.

### Composite indexes: the order of the columns

A typical screen shows an item's latest movements:

```sql
EXPLAIN (ANALYZE, BUFFERS, COSTS OFF)
SELECT moved_at, qty, reason FROM stock_movements
WHERE item_code = 'ITM-00042' AND moved_at >= '2026-11-18'
ORDER BY moved_at DESC LIMIT 5;
```

```text
                                          QUERY PLAN
----------------------------------------------------------------------------------------------
 Limit (actual time=0.049..0.049 rows=5.00 loops=1)
   Buffers: shared hit=204
   ->  Sort (actual time=0.048..0.049 rows=5.00 loops=1)
         Sort Key: moved_at DESC
         Sort Method: quicksort  Memory: 25kB
         Buffers: shared hit=204
         ->  Bitmap Heap Scan on stock_movements (actual time=0.044..0.045 rows=6.00 loops=1)
               Recheck Cond: (item_code = 'ITM-00042'::text)
               Filter: (moved_at >= '2026-11-18 00:00:00+05:30'::timestamp with time zone)
               Rows Removed by Filter: 194
               Heap Blocks: exact=200
               Buffers: shared hit=204
               ->  Bitmap Index Scan on stock_movements_item
                       (actual time=0.006..0.006 rows=200.00 loops=1)
                     Index Cond: (item_code = 'ITM-00042'::text)
                     Index Searches: 1
                     Buffers: shared hit=4
 Planning:
   Buffers: shared read=3
 Planning Time: 0.037 ms
 Execution Time: 0.054 ms
(20 rows)
```

The single-column index found all 200 movements of the item, the heap scan read 200 pages, 194 rows failed the date filter, and the remaining 6 were sorted to return 5. That is fast here, but the work grows with the item's history. An index on `(item_code, moved_at)` stores each item's movements next to each other, in time order:

```sql
CREATE INDEX stock_movements_item_time ON stock_movements (item_code, moved_at);
EXPLAIN (ANALYZE, BUFFERS, COSTS OFF)
SELECT moved_at, qty, reason FROM stock_movements
WHERE item_code = 'ITM-00042' AND moved_at >= '2026-11-18'
ORDER BY moved_at DESC LIMIT 5;
```

```text
CREATE INDEX
                                      QUERY PLAN
--------------------------------------------------------------------------------------
 Limit (actual time=0.009..0.013 rows=5.00 loops=1)
   Buffers: shared hit=5 read=3
   ->  Index Scan Backward using stock_movements_item_time on stock_movements
           (actual time=0.009..0.012 rows=5.00 loops=1)
         Index Cond: ((item_code = 'ITM-00042'::text)
             AND (moved_at >= '2026-11-18 00:00:00+05:30'::timestamp with time zone))
         Index Searches: 1
         Buffers: shared hit=5 read=3
 Planning:
   Buffers: shared hit=19 read=1
 Planning Time: 0.124 ms
 Execution Time: 0.020 ms
(10 rows)
```

`Index Scan Backward` jumps to the item's newest entry and reads backwards, and stops after 5 rows. No sort and no filter: 8 pages, 0.02 ms, however long the item's history. The same two columns in the other order are much worse (the experiment runs in a transaction that is rolled back):

```sql
BEGIN;
DROP INDEX stock_movements_item, stock_movements_item_time;
CREATE INDEX stock_movements_time_item ON stock_movements (moved_at, item_code);
EXPLAIN (ANALYZE, BUFFERS, COSTS OFF)
SELECT moved_at, qty, reason FROM stock_movements
WHERE item_code = 'ITM-00042' AND moved_at >= '2026-11-18'
ORDER BY moved_at DESC LIMIT 5;
ROLLBACK;
```

```text
BEGIN
DROP INDEX
CREATE INDEX
                                        QUERY PLAN
------------------------------------------------------------------------------------------
 Limit (actual time=0.712..1.135 rows=5.00 loops=1)
   Buffers: shared hit=8 read=103
   ->  Index Scan Backward using stock_movements_time_item on stock_movements
           (actual time=0.712..1.134 rows=5.00 loops=1)
         Index Cond: ((moved_at >= '2026-11-18 00:00:00+05:30'::timestamp with time zone)
             AND (item_code = 'ITM-00042'::text))
         Index Searches: 1
         Buffers: shared hit=8 read=103
 Planning:
   Buffers: shared hit=5 read=1
 Planning Time: 0.095 ms
 Execution Time: 1.141 ms
(10 rows)

ROLLBACK
```

With `moved_at` first, matching entries are scattered among the entries of all 5,000 items for the same period. The scan walked backwards through a month of everyone's movements until it had found five for this item: 111 pages instead of 8, and 1.1 ms, more than fifty times as long. The cost grows with the number of items. The rules for a composite B-tree index:

1. **Put the columns compared with `=` first.** Their order among themselves matters less; put the one that every query uses first.
2. **Then the column for the range or the sort.** An index can serve one range condition well; columns after it are only checked, not searched.
3. **A composite index also serves its leading columns.** `(item_code, moved_at)` answers `WHERE item_code = $1` as well. A separate index on `item_code` alone is then redundant.

### Covering indexes and index-only scans

To sum one item's movements this year, the database needs only `item_code`, `moved_at` and `qty`:

```sql
EXPLAIN (ANALYZE, BUFFERS, COSTS OFF)
SELECT sum(qty) FROM stock_movements
WHERE item_code = 'ITM-00042' AND moved_at >= '2026-01-01';
```

```text
                                         QUERY PLAN
--------------------------------------------------------------------------------------------
 Aggregate (actual time=0.056..0.056 rows=1.00 loops=1)
   Buffers: shared hit=71
   ->  Bitmap Heap Scan on stock_movements (actual time=0.013..0.047 rows=68.00 loops=1)
         Recheck Cond: ((item_code = 'ITM-00042'::text)
             AND (moved_at >= '2026-01-01 00:00:00+05:30'::timestamp with time zone))
         Heap Blocks: exact=68
         Buffers: shared hit=71
         ->  Bitmap Index Scan on stock_movements_item_time
                 (actual time=0.006..0.006 rows=68.00 loops=1)
               Index Cond: ((item_code = 'ITM-00042'::text)
                   AND (moved_at >= '2026-01-01 00:00:00+05:30'::timestamp with time zone))
               Index Searches: 1
               Buffers: shared hit=3
 Planning:
   Buffers: shared hit=46 read=5
 Planning Time: 0.126 ms
 Execution Time: 0.064 ms
(14 rows)
```

The index found the 68 rows, but the heap scan still read 68 table pages to get `qty`. `INCLUDE` stores extra columns in the index's leaf pages without making them part of the key:

```sql
CREATE INDEX stock_movements_item_time_qty ON stock_movements (item_code, moved_at)
  INCLUDE (qty);
EXPLAIN (ANALYZE, BUFFERS, COSTS OFF)
SELECT sum(qty) FROM stock_movements
WHERE item_code = 'ITM-00042' AND moved_at >= '2026-01-01';
```

```text
CREATE INDEX
                                      QUERY PLAN
--------------------------------------------------------------------------------------
 Aggregate (actual time=0.032..0.032 rows=1.00 loops=1)
   Buffers: shared hit=1 read=3
   ->  Index Only Scan using stock_movements_item_time_qty on stock_movements
           (actual time=0.024..0.026 rows=68.00 loops=1)
         Index Cond: ((item_code = 'ITM-00042'::text)
             AND (moved_at >= '2026-01-01 00:00:00+05:30'::timestamp with time zone))
         Heap Fetches: 0
         Index Searches: 1
         Buffers: shared hit=1 read=3
 Planning:
   Buffers: shared hit=22 read=1
 Planning Time: 0.105 ms
 Execution Time: 0.042 ms
(11 rows)
```

**Index Only Scan**: the answer came from the index alone, in 4 pages instead of 71. `Heap Fetches: 0` depends on the visibility map that `VACUUM` maintains. For rows on pages changed since the last `VACUUM`, PostgreSQL must still check the table, and `Heap Fetches` rises. The cost of covering is size: this index is 47 MB, against 39 MB without `qty`. Cover the few queries that run thousands of times a minute, not every query.

### Write conditions the index can use

An index on `moved_at` can only find rows by `moved_at`. Wrap the column in a function or a cast, and the index cannot be used. A condition that can use an index is called **sargable** (from "search argument").

```sql
CREATE INDEX stock_movements_moved_at ON stock_movements (moved_at);
EXPLAIN (ANALYZE, COSTS OFF)
SELECT count(*) FROM stock_movements WHERE moved_at::date = '2026-12-17';
EXPLAIN (ANALYZE, COSTS OFF)
SELECT count(*) FROM stock_movements
WHERE moved_at >= '2026-12-17' AND moved_at < '2026-12-18';
```

```text
CREATE INDEX
                                  QUERY PLAN
------------------------------------------------------------------------------
 Finalize Aggregate (actual time=17.862..18.612 rows=1.00 loops=1)
   Buffers: shared hit=1848 read=8462
   ->  Gather (actual time=17.814..18.610 rows=3.00 loops=1)
         Workers Planned: 2
         Workers Launched: 2
         Buffers: shared hit=1848 read=8462
         ->  Partial Aggregate (actual time=16.469..16.469 rows=1.00 loops=3)
               Buffers: shared hit=1848 read=8462
               ->  Parallel Seq Scan on stock_movements
                       (actual time=16.434..16.461 rows=320.00 loops=3)
                     Filter: ((moved_at)::date = '2026-12-17'::date)
                     Rows Removed by Filter: 333013
                     Buffers: shared hit=1848 read=8462
 Planning:
   Buffers: shared hit=19 read=4
 Planning Time: 0.117 ms
 Execution Time: 18.626 ms
(16 rows)

                                        QUERY PLAN
------------------------------------------------------------------------------------------
 Aggregate (actual time=0.060..0.060 rows=1.00 loops=1)
   Buffers: shared hit=3 read=4
   ->  Index Only Scan using stock_movements_moved_at on stock_movements
           (actual time=0.003..0.042 rows=960.00 loops=1)
         Index Cond: ((moved_at >= '2026-12-17 00:00:00+05:30'::timestamp with time zone)
             AND (moved_at < '2026-12-18 00:00:00+05:30'::timestamp with time zone))
         Heap Fetches: 0
         Index Searches: 1
         Buffers: shared hit=3 read=4
 Planning:
   Buffers: shared hit=5 read=3
 Planning Time: 0.080 ms
 Execution Time: 0.068 ms
(11 rows)
```

Both queries count the 960 movements of 17 December. The first casts every row's `moved_at` to a date and compares: a parallel scan of the whole table, 18.6 ms. The second states the same day as a range on the column itself: an index-only scan, 0.07 ms, nearly three hundred times faster. One might try an index on the expression instead:

```sql
CREATE INDEX ON stock_movements ((moved_at::date));
```

```text
ERROR:  functions in index expression must be marked IMMUTABLE
LINE 1: CREATE INDEX ON stock_movements ((moved_at::date));
                                         ^
```

PostgreSQL refuses, and it is right to. The date of a `timestamptz` depends on the session's `TimeZone` setting: 23:00 on 17 December in Nagpur is already 18 December in Tokyo. An index must give the same answer forever, so its expressions must be `IMMUTABLE`. Write the range, using an explicit time zone if the business day is not the session's (Chapter 21 shows how). Other conditions that hide the column from its index:

| Condition | Why the index cannot help | Sargable alternative |
|---|---|---|
| `lower(email) = $1` | The index holds `email`, not `lower(email)` | An expression index on `lower(email)` (`lower` is immutable), or a case-insensitive collation |
| `qty * 1000 > $1` | Arithmetic on the column | `qty > $1 / 1000` |
| `coalesce(closed_at, now()) > $1` | A function of the column | `(closed_at > $1 OR closed_at IS NULL)` |
| `description LIKE '%gasket%'` | A B-tree finds prefixes, not substrings | A trigram GIN index (`pg_trgm`), or full-text search |
| `code = 42` on a `text` column | The cast is applied to the column, or the comparison fails | Compare with the column's own type: `code = '42'` |
| `item_code = $1 OR supplier_code = $1` | One index cannot serve two columns | Separate indexes (PostgreSQL can combine bitmaps), or a `UNION` |

### Partial indexes

Of 200,000 work orders, only the newest 1,000 are open, and the planning screens query only open ones:

```sql
EXPLAIN (ANALYZE, BUFFERS, COSTS OFF)
SELECT wo_number, item_code, due_date FROM work_orders
WHERE status <> 'CLOSED' AND plant_code = 'NGP1'
ORDER BY due_date LIMIT 20;
```

```text
                                        QUERY PLAN
------------------------------------------------------------------------------------------
 Limit (actual time=4.575..5.311 rows=20.00 loops=1)
   Buffers: shared hit=37 read=2063
   ->  Gather Merge (actual time=4.574..5.310 rows=20.00 loops=1)
         Workers Planned: 1
         Workers Launched: 1
         Buffers: shared hit=37 read=2063
         ->  Sort (actual time=3.697..3.698 rows=20.00 loops=2)
               Sort Key: due_date
               Sort Method: top-N heapsort  Memory: 26kB
               Buffers: shared hit=37 read=2063
               Worker 0:  Sort Method: top-N heapsort  Memory: 26kB
               ->  Parallel Seq Scan on work_orders
                       (actual time=3.611..3.642 rows=428.50 loops=2)
                     Filter: ((status <> 'CLOSED'::text) AND (plant_code = 'NGP1'::text))
                     Rows Removed by Filter: 99572
                     Buffers: shared read=2062
 Planning:
   Buffers: shared hit=12
 Planning Time: 0.027 ms
 Execution Time: 5.318 ms
(19 rows)
```

The scan read 2,062 pages and threw away 99.6% of the rows. A **partial index** contains only the rows that satisfy its `WHERE` clause:

```sql
CREATE INDEX work_orders_open ON work_orders (plant_code, due_date) WHERE status <> 'CLOSED';
CREATE INDEX work_orders_plant_due ON work_orders (plant_code, due_date);
SELECT indexrelid::regclass AS index, pg_size_pretty(pg_relation_size(indexrelid)) AS size
FROM pg_index WHERE indrelid = 'work_orders'::regclass ORDER BY pg_relation_size(indexrelid);
DROP INDEX work_orders_plant_due;
EXPLAIN (ANALYZE, BUFFERS, COSTS OFF)
SELECT wo_number, item_code, due_date FROM work_orders
WHERE status <> 'CLOSED' AND plant_code = 'NGP1'
ORDER BY due_date LIMIT 20;
```

```text
CREATE INDEX
CREATE INDEX
         index         |  size
-----------------------+---------
 work_orders_open      | 16 kB
 work_orders_plant_due | 1528 kB
 work_orders_pkey      | 4408 kB
(3 rows)

DROP INDEX
                       QUERY PLAN
---------------------------------------------------------
 Limit (actual time=0.005..0.007 rows=20.00 loops=1)
   Buffers: shared hit=1 read=1
   ->  Index Scan using work_orders_open on work_orders
           (actual time=0.005..0.006 rows=20.00 loops=1)
         Index Cond: (plant_code = 'NGP1'::text)
         Index Searches: 1
         Buffers: shared hit=1 read=1
 Planning:
   Buffers: shared hit=6 read=1
 Planning Time: 0.082 ms
 Execution Time: 0.011 ms
(10 rows)
```

The partial index is 16 kB, against 1,528 kB for the same columns over all rows, and the query took 0.011 ms. It also costs almost nothing to maintain: closed orders, the vast majority, never touch it. The planner uses a partial index only when it can **prove** that the query's condition implies the index's. It proves simple cases itself:

```sql
EXPLAIN (COSTS OFF)
SELECT wo_number, item_code, due_date FROM work_orders
WHERE status IN ('PLANNED', 'RELEASED') AND plant_code = 'NGP1'
ORDER BY due_date LIMIT 20;
```

```text
                          QUERY PLAN
---------------------------------------------------------------
 Limit
   ->  Index Scan using work_orders_open on work_orders
         Index Cond: (plant_code = 'NGP1'::text)
         Filter: (status = ANY ('{PLANNED,RELEASED}'::text[]))
(4 rows)
```

`status IN ('PLANNED', 'RELEASED')` implies `status <> 'CLOSED'`, so the index applies, and the remaining condition on `status` becomes a filter. The proof happens when the plan is made, so the condition must be visible then. A prepared statement that sends the status as a parameter (`status <> $1`) may get a generic plan that cannot use the partial index. Write the partial index's condition literally in the query. Partial unique indexes ("at most one open count per bin", in Chapter 21) use the same mechanism.

### Skip scan: an index without its leading column

What if no index starts with `moved_at`? Since PostgreSQL 18, a B-tree **skip scan** can use an index whose leading column the query does not constrain, by searching the index once for each distinct leading value:

```sql
BEGIN;
DROP INDEX stock_movements_moved_at;
EXPLAIN (ANALYZE, BUFFERS, COSTS OFF)
SELECT count(*) FROM stock_movements
WHERE moved_at >= '2026-12-17' AND moved_at < '2026-12-18';
ROLLBACK;
```

```text
BEGIN
DROP INDEX
                                        QUERY PLAN
------------------------------------------------------------------------------------------
 Aggregate (actual time=8.782..8.783 rows=1.00 loops=1)
   Buffers: shared hit=9969 read=5097
   ->  Index Only Scan using stock_movements_item_time_qty on stock_movements
           (actual time=0.045..8.744 rows=960.00 loops=1)
         Index Cond: ((moved_at >= '2026-12-17 00:00:00+05:30'::timestamp with time zone)
             AND (moved_at < '2026-12-18 00:00:00+05:30'::timestamp with time zone))
         Heap Fetches: 0
         Index Searches: 5001
         Buffers: shared hit=9969 read=5097
 Planning:
   Buffers: shared hit=9
 Planning Time: 0.072 ms
 Execution Time: 8.791 ms
(11 rows)

ROLLBACK
```

`Index Searches: 5001` shows the price: one search per item, plus one. At 8.8 ms, this is better than reading the whole table, and about 130 times slower than the right index. Skip scan shines when the leading column has few distinct values, such as a plant code with three plants. It does not replace an index designed for the query.

### BRIN: tiny indexes for data written in order

Movements, machine readings, audit logs and telemetry are inserted in time order and never updated. For such data, a **BRIN** (block range index) stores only the minimum and maximum value of each range of pages:

```sql
CREATE INDEX stock_movements_moved_brin ON stock_movements USING brin (moved_at);
SELECT indexrelid::regclass AS index, pg_size_pretty(pg_relation_size(indexrelid)) AS size
FROM pg_index WHERE indrelid = 'stock_movements'::regclass
ORDER BY pg_relation_size(indexrelid) DESC;
```

```text
CREATE INDEX
             index             |  size
-------------------------------+---------
 stock_movements_item_time_qty | 47 MB
 stock_movements_item_time     | 39 MB
 stock_movements_pkey          | 21 MB
 stock_movements_moved_at      | 21 MB
 stock_movements_item          | 6736 kB
 stock_movements_moved_brin    | 24 kB
(6 rows)
```

24 kB against 21 MB for a B-tree on the same column: nearly a thousand times smaller. With the B-trees on `moved_at` dropped (inside a transaction that is rolled back), the planner uses it:

```sql
BEGIN;
DROP INDEX stock_movements_moved_at, stock_movements_item_time, stock_movements_item_time_qty;
EXPLAIN (ANALYZE, BUFFERS, COSTS OFF)
SELECT count(*) FROM stock_movements
WHERE moved_at >= '2026-12-17' AND moved_at < '2026-12-18';
ROLLBACK;
```

```text
BEGIN
DROP INDEX
                                           QUERY PLAN
-----------------------------------------------------------------------------------------------
    --
 Aggregate (actual time=0.255..0.255 rows=1.00 loops=1)
   Buffers: shared hit=75
   ->  Bitmap Heap Scan on stock_movements (actual time=0.190..0.236 rows=960.00 loops=1)
         Recheck Cond: ((moved_at >= '2026-12-17 00:00:00+05:30'::timestamp with time zone)
             AND (moved_at < '2026-12-18 00:00:00+05:30'::timestamp with time zone))
         Rows Removed by Index Recheck: 5760
         Heap Blocks: lossy=70
         Buffers: shared hit=75
         ->  Bitmap Index Scan on stock_movements_moved_brin
                 (actual time=0.012..0.012 rows=700.00 loops=1)
               Index Cond: ((moved_at >= '2026-12-17 00:00:00+05:30'::timestamp with time
                   zone) AND (moved_at < '2026-12-18 00:00:00+05:30'::timestamp with time zone))
               Index Searches: 1
               Buffers: shared hit=5
 Planning:
   Buffers: shared hit=6
 Planning Time: 0.067 ms
 Execution Time: 0.264 ms
(15 rows)

ROLLBACK
```

The BRIN index pointed to the block ranges whose minimum and maximum overlap the day. The heap scan read their 70 pages (`lossy=70`) and rechecked every row in them, discarding 5,760 to keep 960. At 0.26 ms it is slower than the B-tree's 0.07 ms, and far faster than a full scan, at a fraction of the B-tree's size and maintenance cost. BRIN works only when the column's values follow the physical order of the rows. On a table where rows for the same time are scattered, every range spans everything, and the index is useless.

### Other index types

| Type | Use it for | Example |
|---|---|---|
| B-tree | The default: equality, ranges, sorting, uniqueness | Almost everything |
| GIN | Values that contain many keys: `jsonb`, arrays, full-text documents, trigrams | `attrs @> '{"material": "brass"}'`, `description ILIKE '%gasket%'` with `pg_trgm` |
| GiST | Ranges, geometry, nearest-neighbour searches, exclusion constraints | The no-overlap maintenance windows of Chapter 21 |
| BRIN | Huge tables whose values follow the insertion order | Time-stamped readings and logs |
| Hash | Equality only, on long values | Rarely better than a B-tree |
| SP-GiST | Space-partitioned data: IP ranges, some geometric data | Specialised cases |

Vector indexes for embeddings (`pgvector`'s HNSW and IVFFlat) appear in Chapter 47.

### What indexes cost, and which ones to drop

Each index slows every `INSERT`, makes `UPDATE`s that change an indexed column non-HOT, competes for cache memory, and lengthens `VACUUM`. By the end of these experiments, `stock_movements` had six indexes. Their usage statistics:

```sql
SELECT pg_stat_force_next_flush();
SELECT indexrelid::regclass AS index, idx_scan,
       pg_size_pretty(pg_relation_size(indexrelid)) AS size
FROM pg_stat_user_indexes
WHERE relname = 'stock_movements'
ORDER BY idx_scan, 1;
```

```text
 pg_stat_force_next_flush
--------------------------

(1 row)

             index             | idx_scan |  size
-------------------------------+----------+---------
 stock_movements_pkey          |        0 | 21 MB
 stock_movements_moved_brin    |        1 | 24 kB
 stock_movements_item_time     |        2 | 39 MB
 stock_movements_item          |        3 | 6736 kB
 stock_movements_moved_at      |        3 | 21 MB
 stock_movements_item_time_qty |     5004 | 47 MB
(6 rows)
```

- **`stock_movements_pkey` has never been scanned, and must stay.** It enforces the primary key. Never drop an index that backs a primary key, unique constraint or exclusion constraint because it shows no scans.
- **`stock_movements_item` (6.7 MB) is redundant.** Its only column is the leading column of two other indexes, which serve the same queries.
- **`stock_movements_item_time` (39 MB) is redundant with `stock_movements_item_time_qty`.** The latter has the same key plus an included column.
- **`idx_scan` counts index searches, not queries.** The 5,004 of `item_time_qty` include the skip scan's 5,001 searches. A large number does not prove that an index is valuable.

Before you drop an index, check its statistics over a full business cycle: month-end and year-end jobs run rarely and may depend on it. Check every server: a replica keeps its own statistics, and its reporting queries may be the index's only users. Drop it with `DROP INDEX CONCURRENTLY`, and keep the `CREATE INDEX` statement in the migration in case you need it back.

> **Production failure:** a weekly clean-up job deleted obsolete items, about 2,000 at a time. The first run took nearly three hours and blocked master-data maintenance all morning. `stock_movements` references `items`, so deleting an item makes PostgreSQL check that no movement still refers to it. Nobody had indexed `stock_movements.item_code`, so each of the 2,000 checks scanned 60 million movements, about five seconds each. PostgreSQL does not create indexes on foreign-key columns automatically (MySQL's InnoDB does). Index the referencing column of every foreign key whose parent rows are ever deleted, or whose key ever changes. Joins usually want that index anyway.

## Finding the queries that matter — 🔴 P1

Tuning starts with measurement, not with guessing which query is slow. The method is the same in every database:

```mermaid
flowchart LR
    S["A symptom:<br/>a slow screen, high CPU,<br/>a timeout"] --> F["Find the statements:<br/>pg_stat_statements,<br/>slow-query log, traces"]
    F --> E["Explain one:<br/>EXPLAIN (ANALYZE, BUFFERS)<br/>with real parameters"]
    E --> X["Fix the cause:<br/>query, index, batching,<br/>statistics, schema"]
    X --> V["Verify:<br/>plan and numbers<br/>before and after"]
    V --> W["Watch:<br/>a test or an alert<br/>that catches a regression"]
```

### pg_stat_statements: where the time goes

The `pg_stat_statements` extension records every statement the server runs, with literals replaced by placeholders, and accumulates calls, rows and time per distinct statement. Enable it once per server (`shared_preload_libraries = 'pg_stat_statements'` in the configuration, a restart, then `CREATE EXTENSION pg_stat_statements` in the database). Managed PostgreSQL services usually let you switch it on in their parameter settings. After the N+1 experiment below had run eleven times, this is what the extension showed:

```sql
SELECT calls,
       round(total_exec_time::numeric, 1) AS total_ms,
       round(mean_exec_time::numeric, 3) AS mean_ms,
       rows,
       left(regexp_replace(query, '\s+', ' ', 'g'), 50) AS query
FROM pg_stat_statements
WHERE dbid = (SELECT oid FROM pg_database WHERE datname = current_database())
ORDER BY total_exec_time DESC
LIMIT 5;
```

```text
 calls | total_ms | mean_ms | rows  |                       query
-------+----------+---------+-------+----------------------------------------------------
 11000 |     68.0 |   0.006 | 11000 | SELECT description FROM items WHERE item_code = $1
    11 |     10.7 |   0.971 | 11000 | SELECT w.wo_number, w.item_code, i.description FRO
    11 |     10.4 |   0.943 | 11000 | SELECT item_code, description FROM items WHERE ite
    22 |      5.6 |   0.257 | 22000 | SELECT wo_number, item_code FROM work_orders WHERE
     1 |      1.1 |   1.140 |     5 | SELECT calls, round(total_exec_time::numeric, $1)
(5 rows)
```

The statement that consumed the most time is the cheapest one per call: an item lookup at 0.006 ms, run 11,000 times. Nothing in its plan can be improved. The problem is the loop in the application that calls it. Sort the view three ways, for three questions:

- **By `total_exec_time`:** what loads the database most. Tune from the top.
- **By `mean_exec_time`:** what makes users wait.
- **By `calls`:** what runs in loops. A count close to a multiple of another statement's count is the fingerprint of N+1.

`pg_stat_statements` measures time inside the server only. Network round trips and the time the application spends waiting for a connection do not appear in it; application traces (Chapter 37) show them. To log individual slow statements with their parameters, set `log_min_duration_statement` (for example, to `500ms`; the default, -1, logs none). Logged parameters may contain personal data, so treat the logs accordingly.

### The N+1 problem, measured

Chapter 18 described a supplier screen that issued 3,001 nearly identical queries and took 9 seconds. Here are three ways to load the open work orders with their item descriptions:

```ts
// src/workOrders.ts: open work orders with their item descriptions, three ways
import type { Queryable } from './db.js';

export interface OpenOrder { wo_number: string; item_code: string; description: string }
interface OrderRow { wo_number: string; item_code: string }

const OPEN_ORDERS = `SELECT wo_number, item_code FROM work_orders
                      WHERE status <> 'CLOSED' ORDER BY wo_number`;

/** N+1: one query for the orders, then one more for each order's item. */
export async function openOrdersNPlusOne(db: Queryable): Promise<OpenOrder[]> {
  const orders = await db.query<OrderRow>(OPEN_ORDERS);
  const result: OpenOrder[] = [];
  for (const order of orders.rows) {
    const item = await db.query<{ description: string }>(
      'SELECT description FROM items WHERE item_code = $1', [order.item_code]);
    result.push({ ...order, description: item.rows[0]?.description ?? '' });
  }
  return result;
}

/** Two queries: the orders, then all the items they need in one round trip. */
export async function openOrdersBatched(db: Queryable): Promise<OpenOrder[]> {
  const orders = await db.query<OrderRow>(OPEN_ORDERS);
  const codes = [...new Set(orders.rows.map((o) => o.item_code))];
  const items = await db.query<{ item_code: string; description: string }>(
    'SELECT item_code, description FROM items WHERE item_code = ANY($1::text[])', [codes]);
  const descriptions = new Map(items.rows.map((i) => [i.item_code, i.description]));
  return orders.rows.map((o) => ({ ...o, description: descriptions.get(o.item_code) ?? '' }));
}

/** One query: the database joins. */
export async function openOrdersJoined(db: Queryable): Promise<OpenOrder[]> {
  const { rows } = await db.query<OpenOrder>(
    `SELECT w.wo_number, w.item_code, i.description
       FROM work_orders w JOIN items i USING (item_code)
      WHERE w.status <> 'CLOSED' ORDER BY w.wo_number`);
  return rows;
}
```

A script ran each loader against the 1,000 open work orders. It checked that all three return identical results, then timed each directly and through a small proxy that delays every network packet by 1 ms in each direction, imitating an application server and a database on different machines:

```text
open work orders: 1000

loader    round trips   same machine   1 ms each way
N+1              1001        39.2 ms       2885.2 ms
batched             2         1.2 ms         11.4 ms
join                1         0.7 ms          5.7 ms

pg_stat_statements after one call of each loader:

 calls | rows | exec_ms | query
  1000 | 1000 |    1.25 | SELECT description FROM items WHERE item_code = $1
     2 | 2000 |    0.29 | SELECT wo_number, item_code FROM work_orders WHERE status...
     1 | 1000 |    0.42 | SELECT item_code, description FROM items WHERE item_code ...
     1 | 1000 |    0.55 | SELECT w.wo_number, w.item_code, i.description FROM work_...
```

The database executed all 1,000 item lookups in 1.25 ms in total. Almost all of the N+1 loader's 39 ms on one machine went on round trips: the driver sending a statement, the server parsing it, the result travelling back. Add network latency, and each round trip cost about 2.9 ms. The N+1 loader then took 2.9 seconds against 11 ms for the batched one. At that rate, Chapter 18's 3,001 statements take almost 9 seconds, just as that screen did. Neither number appears in `EXPLAIN` for any single statement, which is why N+1 problems survive code review.

- **The join** is the fastest: one round trip. Use it when each row has one related row, as here.
- **The batched load** is two round trips, independent of the number of rows. Use it when the related rows are many per parent (order lines, for example), where a join would repeat each parent's columns once per child, or when the data comes from two different services or databases.
- **ORMs** produce N+1 through lazy loading. Chapter 18 shows the fixes in JPA (fetch joins, entity graphs); Entity Framework Core uses `Include`, and Prisma uses `include` or a relation query. In every stack, a test that asserts the number of statements catches a regression.

### Writing many rows

The same arithmetic applies to writes. An import of 10,000 stock movements, three ways:

```ts
// src/bulk.ts: many rows, one statement
import type { Queryable } from './db.js';

export interface NewMovement {
  plantCode: string;
  itemCode: string;
  movedAt: Date;
  qty: string;
  reason: string;
}

/** Five array parameters, whatever the number of rows: one round trip, one statement. */
export async function insertMovements(db: Queryable, rows: readonly NewMovement[]) {
  if (rows.length === 0) return 0;
  const result = await db.query(
    `INSERT INTO stock_movements (plant_code, item_code, moved_at, qty, reason)
     SELECT * FROM unnest($1::text[], $2::text[], $3::timestamptz[],
                          $4::numeric[], $5::text[])`,
    [rows.map((r) => r.plantCode), rows.map((r) => r.itemCode), rows.map((r) => r.movedAt),
      rows.map((r) => r.qty), rows.map((r) => r.reason)]);
  return result.rowCount ?? 0;
}

/** A multi-row VALUES list: five parameters per row. Fine for tens of rows; see the test. */
export async function insertMovementsValues(db: Queryable, rows: readonly NewMovement[]) {
  if (rows.length === 0) return 0;
  const params: unknown[] = [];
  const tuples = rows.map((r) => {
    params.push(r.plantCode, r.itemCode, r.movedAt, r.qty, r.reason);
    const n = params.length;
    return `($${n - 4}, $${n - 3}, $${n - 2}, $${n - 1}, $${n})`;
  });
  const result = await db.query(
    `INSERT INTO stock_movements (plant_code, item_code, moved_at, qty, reason)
     VALUES ${tuples.join(', ')}`, params);
  return result.rowCount ?? 0;
}

/** One statement per row: a round trip each. */
export async function insertMovementsOneByOne(db: Queryable, rows: readonly NewMovement[]) {
  for (const r of rows) {
    await db.query(
      `INSERT INTO stock_movements (plant_code, item_code, moved_at, qty, reason)
       VALUES ($1, $2, $3, $4, $5)`, [r.plantCode, r.itemCode, r.movedAt, r.qty, r.reason]);
  }
  return rows.length;
}
```

```text
10,000 rows, one transaction   statements   same machine   1 ms each way
one INSERT per row                  10000         395 ms        28687 ms
VALUES, 1,000 rows each                10          32 ms          105 ms
one INSERT ... unnest                   1          20 ms           36 ms
```

Ten thousand single-row inserts took 0.4 seconds on one machine and 28.7 seconds with network latency. The `unnest` version sends five arrays as five parameters, and PostgreSQL turns them back into rows: one statement, 20 ms, and 36 ms with latency. A multi-row `VALUES` list is nearly as good, but it uses one parameter per value, and the protocol limits a statement to 65,535 parameters. Exceed the limit, and the error does not mention it:

```ts
// test/bulk.test.ts (excerpt)
it('a VALUES list stops working past 65,535 parameters, with a confusing message', async () => {
  expect(await insertMovementsValues(pool, movements(13_107))).toBe(13_107);  // 65,535 params
  await expect(insertMovementsValues(pool, movements(13_108)))                // 65,540 params
    .rejects.toMatchObject({
      code: '08P01', message: 'bind message has 4 parameter formats but 0 parameters',
    });
});
```

13,108 rows × 5 columns = 65,540 parameters. The parameter count travels as a 16-bit number, so 65,540 arrives as 4, and the server reports a malformed message. `unnest` avoids the limit entirely. For very large loads, `COPY` (through `psql`'s `\copy` or your driver's copy support) is faster still. Split huge imports into transactions of a few thousand rows each, so that no single transaction runs for minutes.

### What makes a query fast

Chapter 21 noted that a view does not make a query faster. These are the things that do, in roughly the order to check them:

1. **Fewer round trips.** No queries in loops; batch reads with `= ANY($1)` and writes with `unnest`.
2. **Fewer pages read.** A selective index that matches the conditions and the order, a covering index for the hottest queries, partition pruning for huge tables, and no bloat.
3. **Fewer rows and columns returned.** No `SELECT *` across the network; keyset pagination (Chapter 21) instead of `OFFSET 50000`.
4. **Accurate estimates.** Fresh statistics, extended statistics for correlated columns, and sargable conditions the planner can estimate.
5. **No waiting.** Short transactions, no lock queues, and a connection pool that is not exhausted (both later in this chapter).
6. **No work at all.** Precompute what many users read (materialized views, summary tables), or cache it (Chapter 23).

## Transactions and isolation levels — 🔴 P1

A transaction makes several statements one unit: all of them take effect or none does (atomicity), constraints hold at the end (consistency), and committed changes survive a crash (durability, through the write-ahead log). The fourth property, **isolation**, decides what concurrent transactions see of each other. Perfect isolation, as if transactions ran one after another, costs throughput, so SQL defines **isolation levels**, each of which allows certain anomalies:

| Anomaly | What happens | Plant example |
|---|---|---|
| Dirty read | A transaction reads another's uncommitted change, which may then be rolled back | A report counts a goods receipt that is later cancelled |
| Non-repeatable read | The same row, read twice in one transaction, has changed in between | A valuation reads 100 bolts, then 70, in the same report |
| Phantom read | The same query, run twice, returns a different set of rows | A count of open orders changes during an approval |
| Lost update | Two transactions read a value, compute a new one, and the second write overwrites the first | Two storekeepers each issue bolts; one issue vanishes from the books |
| Write skew | Two transactions read overlapping data and each changes a different row; each change is fine alone, together they break a rule | Two technicians each go off duty because "the other one is on duty" |

PostgreSQL never allows dirty reads; it treats `READ UNCOMMITTED` as `READ COMMITTED`. The transcripts below show the other anomalies on a two-row `stock` table, with 100 units of each item.

### Read Committed: each statement sees the latest committed data

**Read Committed** is the default in PostgreSQL, SQL Server and Oracle. Each statement takes a fresh snapshot, so a transaction sees changes that other transactions commit while it runs:

```text
A=> BEGIN;
BEGIN
A=> SELECT qty FROM stock WHERE item_code = 'BOLT-M10';
 qty
-----
 100
(1 row)

B=> UPDATE stock SET qty = qty - 30 WHERE item_code = 'BOLT-M10';
UPDATE 1
A=> SELECT qty FROM stock WHERE item_code = 'BOLT-M10';
 qty
-----
  70
(1 row)

A=> COMMIT;
COMMIT
```

A read 100 and then 70 in the same transaction: a non-repeatable read. Usually harmless, sometimes a bug, as in a report that reads the same table twice and gets inconsistent totals. The serious anomaly of Read Committed is the lost update. Each session reads the quantity, the application subtracts what it issues, and writes the result back:

```text
A=> BEGIN;
BEGIN
A=> SELECT qty FROM stock WHERE item_code = 'BOLT-M10';
 qty
-----
 100
(1 row)

B=> BEGIN;
BEGIN
B=> SELECT qty FROM stock WHERE item_code = 'BOLT-M10';
 qty
-----
 100
(1 row)

A=> UPDATE stock SET qty = 70 WHERE item_code = 'BOLT-M10';  -- app computed 100 - 30
UPDATE 1
B=> UPDATE stock SET qty = 60 WHERE item_code = 'BOLT-M10';  -- app computed 100 - 40
(B waits for A)
A=> COMMIT;
COMMIT
(B's UPDATE completes)
UPDATE 1
B=> COMMIT;
COMMIT
A=> SELECT qty FROM stock WHERE item_code = 'BOLT-M10';
 qty
-----
  60
(1 row)
```

Thirty bolts issued by A have vanished from the books. B's `UPDATE` did wait for A's row lock, and then wrote 60, a value the application had computed from a stale 100. Row locks protect the row during the write, not the decision made before it. Had B written `qty = qty - 40`, PostgreSQL would have applied the subtraction to the current 70; the next section builds on that.

### Repeatable Read: one snapshot for the whole transaction

**Repeatable Read** gives the transaction one snapshot, taken at its first statement, and refuses to let it overwrite a change it could not see:

```text
A=> BEGIN ISOLATION LEVEL REPEATABLE READ;
BEGIN
A=> SELECT qty FROM stock WHERE item_code = 'BOLT-M10';
 qty
-----
 100
(1 row)

B=> UPDATE stock SET qty = qty - 30 WHERE item_code = 'BOLT-M10';
UPDATE 1
A=> SELECT qty FROM stock WHERE item_code = 'BOLT-M10';
 qty
-----
 100
(1 row)

A=> UPDATE stock SET qty = qty - 40 WHERE item_code = 'BOLT-M10';
ERROR:  could not serialize access due to concurrent update
A=> COMMIT;
ROLLBACK
```

A kept seeing 100 after B's commit: its reads are repeatable. When A tried to update the row that B had changed since A's snapshot, PostgreSQL refused with **SQLSTATE 40001**, `serialization_failure`, rather than lose B's update. A must roll back and run the whole transaction again, which will then see 70. In PostgreSQL, Repeatable Read is **snapshot isolation**. It also prevents phantoms, which the SQL standard does not require at this level. Read-only transactions never fail with this error.

Note the last line. **`COMMIT` on a failed transaction rolls back and reports `ROLLBACK`**, not an error. After any error, PostgreSQL rejects every statement in the transaction with SQLSTATE 25P02 until it ends. A test in this chapter's project shows the consequence of catching an error inside a transaction and carrying on:

```ts
// test/transactions.test.ts (excerpt)
it('after a swallowed error, COMMIT rolls back and the driver reports success', async () => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(`INSERT INTO materials VALUES ('TX-1', 'Saved?', 1, 1)`);
    await client.query('SELECT 1/0').catch(() => {});          // "log it and carry on"
    await expect(client.query('SELECT 1')).rejects.toMatchObject({ code: '25P02' });
    // "current transaction is aborted, commands ignored until end of transaction block"
    const commit = await client.query('COMMIT');                // no exception...
    expect(commit.command).toBe('ROLLBACK');                     // ...and nothing was saved
  } finally {
    client.release();
  }
  const { rows } = await pool.query(
    `SELECT count(*)::int AS n FROM materials WHERE material_code = 'TX-1'`);
  expect(rows).toEqual([{ n: 0 }]);
});
```

The driver reports success, and the insert is gone. Never catch and ignore an error inside a transaction. Let it propagate to the code that rolls back, or use a savepoint (`SAVEPOINT`, `ROLLBACK TO SAVEPOINT`) if part of the work may fail on purpose.

### Write skew, and Serializable

The plant's rule is that at least one maintenance technician is on duty for every shift. Two technicians each check the rule and go off duty:

```text
A=> BEGIN ISOLATION LEVEL REPEATABLE READ;
BEGIN
A=> SELECT count(*) AS on_duty FROM on_call
A-> WHERE shift_date = '2026-12-24' AND on_duty;
 on_duty
---------
       2
(1 row)

B=> BEGIN ISOLATION LEVEL REPEATABLE READ;
BEGIN
B=> SELECT count(*) AS on_duty FROM on_call
B-> WHERE shift_date = '2026-12-24' AND on_duty;
 on_duty
---------
       2
(1 row)

A=> UPDATE on_call SET on_duty = false
A-> WHERE shift_date = '2026-12-24' AND technician = 'Asha';
UPDATE 1
B=> UPDATE on_call SET on_duty = false
B-> WHERE shift_date = '2026-12-24' AND technician = 'Ravi';
UPDATE 1
A=> COMMIT;
COMMIT
B=> COMMIT;
COMMIT
A=> SELECT count(*) AS on_duty FROM on_call
A-> WHERE shift_date = '2026-12-24' AND on_duty;
 on_duty
---------
       0
(1 row)
```

Each transaction read two technicians on duty and changed a different row. No row was written twice, so Repeatable Read saw no conflict, and the shift now has nobody on duty. This is **write skew**. **Serializable** prevents it:

```text
A=> BEGIN ISOLATION LEVEL SERIALIZABLE;
BEGIN
A=> SELECT count(*) AS on_duty FROM on_call
A-> WHERE shift_date = '2026-12-24' AND on_duty;
 on_duty
---------
       2
(1 row)

B=> BEGIN ISOLATION LEVEL SERIALIZABLE;
BEGIN
B=> SELECT count(*) AS on_duty FROM on_call
B-> WHERE shift_date = '2026-12-24' AND on_duty;
 on_duty
---------
       2
(1 row)

A=> UPDATE on_call SET on_duty = false
A-> WHERE shift_date = '2026-12-24' AND technician = 'Asha';
UPDATE 1
B=> UPDATE on_call SET on_duty = false
B-> WHERE shift_date = '2026-12-24' AND technician = 'Ravi';
UPDATE 1
A=> COMMIT;
COMMIT
B=> COMMIT;
ERROR:  could not serialize access due to read/write dependencies among transactions
DETAIL:  Reason code: Canceled on identification as a pivot, during commit attempt.
HINT:  The transaction might succeed if retried.
A=> SELECT count(*) AS on_duty FROM on_call
A-> WHERE shift_date = '2026-12-24' AND on_duty;
 on_duty
---------
       1
(1 row)
```

Both updates succeeded, and the failure came at B's `COMMIT`: under Serializable, any statement, including `COMMIT`, can fail with 40001. PostgreSQL implements Serializable as **serializable snapshot isolation (SSI)**. It tracks which data each serializable transaction read and wrote. When it finds a pattern of dependencies that no serial order of the transactions could produce, it aborts one of them with 40001. The guarantee is strong: if every transaction that touches the data runs at Serializable and is retried on 40001, the result is as if they had run one at a time. The costs are retries (SSI sometimes aborts transactions that would have been fine), memory for tracking reads, and the discipline of retrying everywhere. Long read-only reports can avoid aborts with `BEGIN ISOLATION LEVEL SERIALIZABLE READ ONLY DEFERRABLE`, which waits for a safe snapshot before starting.

| PostgreSQL level | Dirty read | Non-repeatable read | Phantom | Lost update | Write skew |
|---|---|---|---|---|---|
| Read Committed (default) | no | possible | possible | possible when the application computes values | possible |
| Repeatable Read | no | no | no | prevented: the second writer gets 40001 | possible |
| Serializable | no | no | no | prevented (40001) | prevented (40001) |

### Other databases differ

The same level name can mean different behaviour in different products. Chapter 21 listed the defaults; this is what they do:

| Database | Default level | How plain reads behave | What to know |
|---|---|---|---|
| PostgreSQL | Read Committed | A snapshot per statement; readers never wait for writers | Repeatable Read is snapshot isolation; Serializable is SSI |
| SQL Server | Read Committed | Without the `READ_COMMITTED_SNAPSHOT` database option (off by default in SQL Server), reads take shared locks and wait for writers. With it (on by default in Azure SQL Database), each statement reads a snapshot | `SNAPSHOT` is a separate level, allowed only when the database option `ALLOW_SNAPSHOT_ISOLATION` is on. SQL Server 2025 adds *optimized locking*: available but off by default in SQL Server 2025, always on in Azure SQL Database |
| Oracle | Read Committed | A consistent snapshot per statement, from undo data | No Repeatable Read level. `SERIALIZABLE` is snapshot-based: updating a row that another transaction changed and committed after this one began fails with ORA-08177 |
| MySQL (InnoDB) | Repeatable Read | Plain `SELECT`s read a snapshot taken at the transaction's first read | Locking reads (`FOR UPDATE`, `FOR SHARE`), `UPDATE` and `DELETE` read the latest committed rows and lock ranges (next-key locks). Overwriting a change made since the snapshot is not an error, so lost updates are not prevented automatically |

> **In the enterprise:** if you move between products, re-check every piece of code that depends on isolation. A read-modify-write that PostgreSQL's Repeatable Read would reject with 40001 succeeds silently on MySQL's Repeatable Read. A report that never blocked on PostgreSQL may wait behind writers on an on-premises SQL Server without row versioning. The patterns in the next section work the same way on every engine.

Most enterprise applications run at Read Committed and protect each write with one of the patterns below. Use Repeatable Read for reports that must read several tables from one consistent snapshot. Use Serializable for rules across rows that no constraint or lock expresses, and always with retries. A transaction that fails with **40001** (serialization failure) or **40P01** (deadlock, later in this chapter) has already been rolled back. The remedy is to run the whole transaction again, from its first read; Exercise 6 asks you to write the helper that does it.

## Four patterns for correct concurrent updates — 🔴 P1

This is the reservation code that most developers write first. It reads the stock, decides in code, then writes:

```ts
// src/reserve.ts (excerpt)
/** The version that passes every single-user test: read, decide in code, write. */
export function reserveNaive(
  pool: pg.Pool, req: ReserveRequest, afterRead: () => Promise<void> = async () => {},
): Promise<ReserveResult> {
  return withTransaction(pool, async (tx) => {
    const { rows } = await tx.query<{ on_hand: string; reserved: string }>(
      'SELECT on_hand, reserved FROM stock WHERE plant_code = $1 AND item_code = $2',
      [req.plant, req.item]);
    const row = rows[0];
    if (!row) return { status: 'unknown-item' };
    await afterRead();                        // the test uses this to make two requests overlap
    const available = Number(row.on_hand) - Number(row.reserved);
    if (available < Number(req.qty)) return { status: 'insufficient' };
    const reserved = Number(row.reserved) + Number(req.qty);
    await tx.query(
      'UPDATE stock SET reserved = $3 WHERE plant_code = $1 AND item_code = $2',
      [req.plant, req.item, reserved]);
    await tx.query(
      `INSERT INTO reservations (order_ref, plant_code, item_code, qty)
       VALUES ($1, $2, $3, $4)`,
      [req.orderRef, req.plant, req.item, req.qty]);
    return { status: 'reserved', available: String(available - Number(req.qty)) };
  });
}
```

It passes every test with one user. A test that makes two requests overlap shows the problem. The barrier makes both read before either writes; in production, the same overlap needs only two requests for the same item within a few milliseconds:

```ts
// test/reserve.test.ts (excerpt)
it('loses an update when two requests overlap', async () => {
  const bothHaveRead = barrier(2);
  const req = (orderRef: string) => ({ orderRef, plant: 'NGP1', item: 'BOLT-M10', qty: '3' });
  const results = await Promise.all([
    reserveNaive(pool, req('SO-1'), bothHaveRead),
    reserveNaive(pool, req('SO-2'), bothHaveRead),
  ]);
  expect(results.map((r) => r.status)).toEqual(['reserved', 'reserved']);
  expect(await totals()).toEqual({ reserved: '3.000', booked: '6.000' });   // 3 units lost
});
```

Both requests succeeded, and six units are booked against three reserved. The schema's `CHECK (reserved <= on_hand)` did not object, because 3 is a valid value, just the wrong one. Constraints stop impossible states; only concurrency control stops wrong ones. Four patterns fix this, and every serious system uses all four in different places.

### Pattern 1: one conditional UPDATE

Put the check in the `WHERE` clause and the arithmetic in the `SET` clause, so that the database does both on the current row, under its lock:

```text
A=> BEGIN;
BEGIN
A=> UPDATE stock SET qty = qty - 30
A-> WHERE item_code = 'BOLT-M10' AND qty >= 30
A-> RETURNING qty;
 qty
-----
  70
(1 row)

UPDATE 1
B=> UPDATE stock SET qty = qty - 80
B-> WHERE item_code = 'BOLT-M10' AND qty >= 80
B-> RETURNING qty;
(B waits for A)
A=> COMMIT;
COMMIT
(B's UPDATE completes)
 qty
-----
(0 rows)

UPDATE 0
B=> UPDATE stock SET qty = qty - 40
B-> WHERE item_code = 'BOLT-M10' AND qty >= 40
B-> RETURNING qty;
 qty
-----
  30
(1 row)

UPDATE 1
```

B wanted 80 units while A's transaction, which took 30, was still open. B's `UPDATE` waited for A's row lock. When A committed, PostgreSQL re-evaluated B's `WHERE` clause against the new version of the row: 70 is not at least 80, so zero rows were updated, and the application can tell the user there is not enough stock. B's next request, for 40, succeeded against the current 70. The application never computes a quantity from a stale read. The reservation function in the project:

```ts
// src/reserve.ts (excerpt)
/**
 * Reserve stock for one order line. The availability check and the change are one UPDATE,
 * so two concurrent requests cannot both pass the check: the second waits for the first's
 * row lock, then re-evaluates its WHERE clause against the committed new row.
 */
export function reserve(pool: pg.Pool, req: ReserveRequest): Promise<ReserveResult> {
  return withTransaction(pool, async (tx) => {
    const updated = await tx.query<{ available: string }>(
      `UPDATE stock
          SET reserved = reserved + $3
        WHERE plant_code = $1 AND item_code = $2
          AND on_hand - reserved >= $3
        RETURNING on_hand - reserved AS available`,
      [req.plant, req.item, req.qty]);
    const row = updated.rows[0];
    if (!row) {
      const exists = await tx.query(
        'SELECT 1 FROM stock WHERE plant_code = $1 AND item_code = $2', [req.plant, req.item]);
      return { status: exists.rowCount ? 'insufficient' : 'unknown-item' };
    }
    await tx.query(
      `INSERT INTO reservations (order_ref, plant_code, item_code, qty)
       VALUES ($1, $2, $3, $4)`,
      [req.orderRef, req.plant, req.item, req.qty]);
    return { status: 'reserved', available: row.available };
  });
}
```

`RETURNING` reports the new availability without another query. The second `SELECT` runs only when nothing was updated, to tell an unknown item from a shortage. Fifty concurrent requests for 3 units, against 100 on hand:

```ts
// test/reserve.test.ts (excerpt)
it('never reserves more than is on hand, however many requests run at once', async () => {
  const requests = Array.from({ length: 50 }, (_, i) =>
    reserve(pool, { orderRef: `SO-${i}`, plant: 'NGP1', item: 'BOLT-M10', qty: '3' }));
  const results = await Promise.all(requests);

  const count = (s: string) => results.filter((r) => r.status === s).length;
  expect(count('reserved')).toBe(33);            // 33 × 3 = 99 of the 100 on hand
  expect(count('insufficient')).toBe(17);
  expect(await totals()).toEqual({ reserved: '99.000', booked: '99.000' });
});
```

Exactly 33 succeed (99 units), 17 are refused, and the books match. Use this pattern whenever the rule fits in the `WHERE` clause of one statement on one row: quantities, balances, counters, "approve only if still pending" (`UPDATE … SET status = 'APPROVED' WHERE id = $1 AND status = 'PENDING'`). It is the simplest and the fastest of the four.

### Pattern 2: lock the row first

When the decision needs more than one statement can express, such as several reads, a calculation in code, or changes to several tables, lock the rows you depend on before reading them:

```text
A=> BEGIN;
BEGIN
A=> SELECT qty FROM stock WHERE item_code = 'BOLT-M10' FOR UPDATE;
 qty
-----
 100
(1 row)

B=> BEGIN;
BEGIN
B=> SELECT qty FROM stock WHERE item_code = 'BOLT-M10' FOR UPDATE;
(B waits for A)
A=> UPDATE stock SET qty = 70 WHERE item_code = 'BOLT-M10';
UPDATE 1
A=> COMMIT;
COMMIT
(B's SELECT completes)
 qty
-----
  70
(1 row)

B=> UPDATE stock SET qty = 30 WHERE item_code = 'BOLT-M10';
UPDATE 1
B=> COMMIT;
COMMIT
```

B's `SELECT … FOR UPDATE` waited until A committed, and then returned the current value, 70, not the stale 100. B's decision was based on the truth. Keep such transactions short, because every other writer of those rows waits, and lock several rows in a fixed order to avoid deadlocks (later in this section). `FOR UPDATE NOWAIT` fails at once instead of waiting, which suits interactive screens that should say "someone else is editing this" rather than hang. `FOR UPDATE SKIP LOCKED` skips locked rows, which suits work queues (later in this chapter). JPA's `@Lock(PESSIMISTIC_WRITE)` (Chapter 18) is this pattern.

### Pattern 3: optimistic locking with a version number

A person edits a material in a form for five minutes. You cannot hold a database lock for five minutes; you can detect that someone else saved in the meantime. Every row has a `version`, the client receives it with the data and sends it back with the change, and the `UPDATE` succeeds only if the version is unchanged:

```text
A=> SELECT qty, version FROM stock WHERE item_code = 'BOLT-M10';
 qty | version
-----+---------
 100 |       1
(1 row)

B=> SELECT qty, version FROM stock WHERE item_code = 'BOLT-M10';
 qty | version
-----+---------
 100 |       1
(1 row)

A=> UPDATE stock SET qty = 70, version = version + 1
A-> WHERE item_code = 'BOLT-M10' AND version = 1;
UPDATE 1
B=> UPDATE stock SET qty = 60, version = version + 1
B-> WHERE item_code = 'BOLT-M10' AND version = 1;
UPDATE 0
B=> SELECT qty, version FROM stock WHERE item_code = 'BOLT-M10';
 qty | version
-----+---------
  70 |       2
(1 row)
```

No transaction was open while the users thought. B's update matched no row, because the version was no longer 1, and B's application read the current row to show the user what had changed. In the project:

```ts
// src/materials.ts: optimistic locking with a version column
import type { Queryable } from './db.js';

export interface Material {
  material_code: string;
  description: string;
  reorder_level: string;
  version: number;
}
export interface MaterialChanges { description?: string; reorderLevel?: string }

export type UpdateResult =
  | { status: 'updated'; material: Material }
  | { status: 'conflict'; current: Material }     // someone else saved first
  | { status: 'not-found' };

/**
 * Save the user's changes only if the row still has the version the user started from.
 * No lock is held while the user edits: the version check happens in the UPDATE itself.
 */
export async function updateMaterial(
  db: Queryable, code: string, expectedVersion: number, changes: MaterialChanges,
): Promise<UpdateResult> {
  const updated = await db.query<Material>(
    `UPDATE materials
        SET description   = coalesce($3, description),
            reorder_level = coalesce($4, reorder_level),
            version       = version + 1
      WHERE material_code = $1 AND version = $2
      RETURNING material_code, description, reorder_level, version`,
    [code, expectedVersion, changes.description ?? null, changes.reorderLevel ?? null]);
  if (updated.rows[0]) return { status: 'updated', material: updated.rows[0] };

  // Zero rows: either the material does not exist, or its version moved on.
  const current = await db.query<Material>(
    `SELECT material_code, description, reorder_level, version
       FROM materials WHERE material_code = $1`, [code]);
  return current.rows[0] ? { status: 'conflict', current: current.rows[0] }
    : { status: 'not-found' };
}
```

```ts
// test/materials.test.ts (excerpt)
it('refuses a change made from an old version and returns what is stored now', async () => {
  // Asha and Ravi both opened the form at version 1. Asha saves first.
  await updateMaterial(pool, 'GSK-40', 1, { description: 'Gasket 40 mm, nitrile' });
  const ravi = await updateMaterial(pool, 'GSK-40', 1, { reorderLevel: '150' });
  expect(ravi).toEqual({ status: 'conflict', current: {
    material_code: 'GSK-40', description: 'Gasket 40 mm, nitrile', reorder_level: '200.000',
    version: 2,
  } });
});
```

Chapter 16's materials endpoint already answered a stale version with `409 Conflict`. JPA's `@Version` (Chapter 18) and Entity Framework Core's concurrency tokens (Chapter 19) generate exactly this `WHERE version = ?`. Over HTTP, the version travels as an `ETag` header. The client sends it back in `If-Match`, the server answers `412 Precondition Failed` when it no longer matches and `428 Precondition Required` when it is missing; Chapter 25 builds that endpoint. The same version number lets a cache refuse to store stale values (Chapter 23).

### Pattern 4: rules across rows

The on-call rule spans rows, and no single row write conflicts. Three solutions, from strongest to weakest:

1. **A constraint**, when the rule can be stated as one: unique, exclusion, check or foreign key. "No two maintenance windows overlap on one machine" is an exclusion constraint (Chapter 21), correct under any concurrency with no application code at all. "At least one technician on duty" cannot be expressed as a constraint.
2. **Lock a row that stands for the rule.** If every change to a shift's duty roster first runs `SELECT … FROM shifts WHERE shift_date = $1 FOR UPDATE`, the two technicians' transactions queue on the shift row, and the second sees the first's change. This is called *materialising the conflict*.
3. **Serializable with retries**, as shown above. It requires no knowledge of which rows to lock, and it requires every participating transaction to run at Serializable and to retry.

### Choosing a pattern

| Situation | Pattern | Example |
|---|---|---|
| One row; the rule fits in a `WHERE` clause | Conditional `UPDATE` | Issue stock, take a sequence number, approve only if pending |
| A few rows; logic too complex for one statement; milliseconds of work | `SELECT … FOR UPDATE`, rows in a fixed order | Post a goods receipt that updates the order line, the stock and the batch |
| A person edits for minutes | Optimistic version check | Material master, purchase order header |
| A rule across rows | A constraint if possible; otherwise lock a parent row, or Serializable with retries | Overlapping maintenance windows; minimum staffing |

## Locks, deadlocks and timeouts — 🔴 P1

### Table locks

Every statement locks each table it uses, in a **mode** that depends on what it does. Two modes conflict when one would interfere with the other, and a lock is held until the transaction ends. The modes you meet most:

| Mode | Taken by | Waits for, and blocks |
|---|---|---|
| `ACCESS SHARE` | `SELECT` | Only `ACCESS EXCLUSIVE` |
| `ROW SHARE` | `SELECT … FOR UPDATE` or `FOR SHARE` | `EXCLUSIVE`, `ACCESS EXCLUSIVE` |
| `ROW EXCLUSIVE` | `INSERT`, `UPDATE`, `DELETE`, `MERGE` | `SHARE` and stronger |
| `SHARE UPDATE EXCLUSIVE` | `VACUUM`, `ANALYZE`, `CREATE INDEX CONCURRENTLY`, `REPACK (CONCURRENTLY)` for most of its run, `ALTER TABLE … VALIDATE CONSTRAINT` | Itself, `SHARE` and stronger |
| `SHARE` | `CREATE INDEX` (without `CONCURRENTLY`) | `ROW EXCLUSIVE` (every write), `SHARE UPDATE EXCLUSIVE` and the modes stronger than `SHARE`; two index builds can run together |
| `ACCESS EXCLUSIVE` | Most forms of `ALTER TABLE`, `DROP`, `TRUNCATE`, `VACUUM FULL`, `REPACK` without `CONCURRENTLY`, `LOCK TABLE` | Everything, including `SELECT` |

You can see the locks a transaction holds in `pg_locks`:

```sql
BEGIN;
CREATE INDEX work_orders_item ON work_orders (item_code);
SELECT relation::regclass AS relation, mode FROM pg_locks
WHERE relation = 'work_orders'::regclass AND pid = pg_backend_pid();
ROLLBACK;
BEGIN;
ALTER TABLE work_orders ADD COLUMN remarks text;
SELECT relation::regclass AS relation, mode FROM pg_locks
WHERE relation = 'work_orders'::regclass AND pid = pg_backend_pid();
ROLLBACK;
```

```text
BEGIN
CREATE INDEX
  relation   |   mode
-------------+-----------
 work_orders | ShareLock
(1 row)

ROLLBACK
BEGIN
ALTER TABLE
  relation   |        mode
-------------+---------------------
 work_orders | AccessExclusiveLock
(1 row)

ROLLBACK
```

`CREATE INDEX` holds a `SHARE` lock: reads continue, but every `INSERT`, `UPDATE` and `DELETE` waits until the index is built. Adding a column takes `ACCESS EXCLUSIVE`, which blocks even reads, for as long as the transaction stays open, even though the change itself takes a fraction of a millisecond.

### Row locks

Row locks are recorded in the row itself (in `xmax`), not in memory, so a transaction can lock millions of rows. A transaction waiting for a row lock actually waits for the transaction that holds it to end; that is why deadlock messages talk about waiting for "ShareLock on transaction 1234". There are four strengths:

| Row lock | Taken by | Conflicts with |
|---|---|---|
| `FOR UPDATE` | `DELETE`; an `UPDATE` that changes a key column (one with a unique index that a foreign key could use); `SELECT … FOR UPDATE` | All four |
| `FOR NO KEY UPDATE` | Any other `UPDATE`; `SELECT … FOR NO KEY UPDATE` | `FOR SHARE`, `FOR NO KEY UPDATE`, `FOR UPDATE` |
| `FOR SHARE` | `SELECT … FOR SHARE` | `FOR NO KEY UPDATE`, `FOR UPDATE` |
| `FOR KEY SHARE` | Foreign-key checks, on the referenced row | `FOR UPDATE` only |

The last two rows explain an everyday situation. Inserting a row with a foreign key, such as a stock movement that references its item, takes `FOR KEY SHARE` on the referenced item, to keep the item from being deleted before the insert commits. Editing that item's description takes `FOR NO KEY UPDATE`. The two do not conflict, so busy movement inserts do not block master-data edits. Deleting the item, or changing its code, does conflict, and waits.

### Deadlocks

Two transactions each issue ten bolts and ten nuts, in opposite orders: A updates the bolts first, B the nuts first. Each locks its first row, then needs the other's:

```text
A=> BEGIN;
BEGIN
A=> UPDATE stock SET qty = qty - 10 WHERE item_code = 'BOLT-M10';
UPDATE 1
B=> BEGIN;
BEGIN
B=> UPDATE stock SET qty = qty - 10 WHERE item_code = 'NUT-M10';
UPDATE 1
A=> UPDATE stock SET qty = qty - 10 WHERE item_code = 'NUT-M10';
(A waits for B)
B=> UPDATE stock SET qty = qty - 10 WHERE item_code = 'BOLT-M10';
(B waits for A)
(1.5 seconds pass)
(A's UPDATE fails)
ERROR:  deadlock detected
DETAIL:  Process 31310 waits for ShareLock on transaction 4572; blocked by process 31311.
Process 31311 waits for ShareLock on transaction 4571; blocked by process 31310.
HINT:  See server log for query details.
CONTEXT:  while updating tuple (0,2) in relation "stock"
(B's UPDATE completes)
UPDATE 1
A=> ROLLBACK;
ROLLBACK
B=> COMMIT;
COMMIT
```

Each session waited for the other, and neither could ever proceed. PostgreSQL checks for such cycles when a lock wait exceeds `deadlock_timeout` (1 second by default). It then cancels one of the transactions with SQLSTATE **40P01**, here A's, and the other continues. The `DETAIL` names the processes and the transactions they waited for; the server log adds their statements. Deadlocks are not a database malfunction. They are a property of the application's locking order, and the cure is to **always lock rows in the same order**:

```text
A=> BEGIN;
BEGIN
A=> SELECT item_code, qty FROM stock
A-> WHERE item_code IN ('BOLT-M10', 'NUT-M10')
A-> ORDER BY item_code FOR UPDATE;
 item_code | qty
-----------+-----
 BOLT-M10  | 100
 NUT-M10   | 100
(2 rows)

B=> BEGIN;
BEGIN
B=> SELECT item_code, qty FROM stock
B-> WHERE item_code IN ('NUT-M10', 'BOLT-M10')
B-> ORDER BY item_code FOR UPDATE;
(B waits for A)
A=> UPDATE stock SET qty = qty - 10 WHERE item_code IN ('BOLT-M10', 'NUT-M10');
UPDATE 2
A=> COMMIT;
COMMIT
(B's SELECT completes)
 item_code | qty
-----------+-----
 BOLT-M10  |  90
 NUT-M10   |  90
(2 rows)

B=> UPDATE stock SET qty = qty - 10 WHERE item_code IN ('BOLT-M10', 'NUT-M10');
UPDATE 2
B=> COMMIT;
COMMIT
```

Both transactions lock their rows with one `SELECT … ORDER BY item_code FOR UPDATE`. B listed the items in the opposite order, but `ORDER BY` made it lock them in the same order as A, `BOLT-M10` first, so B simply waited for A instead of deadlocking. In application code, sort the keys before locking, as Exercise 3 asks you to do. Deadlocks can still arise in ways that are hard to foresee, such as through foreign keys, triggers and unique-index checks. So also treat 40P01 as retryable, as Exercise 6 does.

### The lock queue: how one ALTER TABLE stops an application

This is the most common way a "harmless" migration causes an outage:

```text
A=> BEGIN;
BEGIN
A=> SELECT description FROM items WHERE item_code = 'BOLT-M10';
 description
--------------
 Hex bolt M10
(1 row)

B=> ALTER TABLE items ADD COLUMN hazmat boolean;
(B waits for A)
C=> SELECT description FROM items WHERE item_code = 'NUT-M10';
(C waits for B)
M=> SELECT a.application_name AS session, a.state, a.wait_event_type AS wait_type,
M->        (SELECT string_agg(b.application_name, ',') FROM pg_stat_activity b
M->          WHERE b.pid = ANY (pg_blocking_pids(a.pid))) AS blocked_by,
M->        left(a.query, 34) AS query
M-> FROM pg_stat_activity a
M-> WHERE a.datname = current_database() AND a.pid <> pg_backend_pid()
M-> ORDER BY a.application_name;
 session |        state        | wait_type | blocked_by |               query
---------+---------------------+-----------+------------+------------------------------------
 A       | idle in transaction | Client    |            | SELECT description FROM items WHER
 B       | active              | Lock      | A          | ALTER TABLE items ADD COLUMN hazma
 C       | active              | Lock      | B          | SELECT description FROM items WHER
(3 rows)

A=> COMMIT;
COMMIT
(B's ALTER TABLE completes)
ALTER TABLE
(C's SELECT completes)
 description
-------------
 Hex nut M10
(1 row)
```

1. A opened a transaction and read from `items`, which takes `ACCESS SHARE`. Then A went idle without committing. In real life, A is a forgotten console session, a report, or code waiting on an HTTP call inside a transaction.
2. B, a migration, asked for `ACCESS EXCLUSIVE` to add a column. That conflicts with A's lock, so B waits. Adding a nullable column would take milliseconds, but B cannot start.
3. C, an ordinary request, asked for `ACCESS SHARE`. That is compatible with A's lock, but **lock requests queue in order**: a new request that conflicts with a *waiting* request waits behind it. C queues behind B, and so does every later query on `items`. The application stops.
4. Only when A committed did B run, finish in a millisecond, and let the queue drain.

```mermaid
flowchart LR
    A["A: idle in transaction<br/>holds ACCESS SHARE"] --> B["B: ALTER TABLE<br/>waits for ACCESS EXCLUSIVE"]
    B --> C["C: SELECT<br/>waits behind B"]
    C --> D["Every later query<br/>on the table waits too"]
```

The monitoring query in the transcript is the one to run in such an incident: it shows each session's state, whether it waits for a lock, and who blocks it (`pg_blocking_pids`). PostgreSQL 19 also enables `log_lock_waits` by default, so the server log records every lock wait longer than `deadlock_timeout`. This is the log of a run of the next scenario:

```text
2026-12-19 15:50:19.451 IST [29024] LOG:  process 29024 still waiting for AccessExclusiveLock
    on relation 18402 of database 18276 after 1002.151 ms
2026-12-19 15:50:19.451 IST [29024] DETAIL:  Process holding the lock: 29023. Wait queue:
    29024, 29025.
2026-12-19 15:50:19.451 IST [29024] CONTEXT:  waiting for AccessExclusiveLock on relation
    18402 of database 18276
2026-12-19 15:50:19.451 IST [29024] STATEMENT:  ALTER TABLE items ADD COLUMN hazmat boolean;
2026-12-19 15:50:19.860 IST [29025] LOG:  process 29025 still waiting for AccessShareLock on
    relation 18402 of database 18276 after 1002.234 ms at character 25
2026-12-19 15:50:19.860 IST [29025] DETAIL:  Process holding the lock: 29023. Wait queue:
    29024, 29025.
2026-12-19 15:50:19.860 IST [29025] CONTEXT:  waiting for AccessShareLock on relation 18402 of
    database 18276
2026-12-19 15:50:19.860 IST [29025] STATEMENT:  SELECT description FROM items WHERE item_code
    = 'NUT-M10';
2026-12-19 15:50:20.451 IST [29025] LOG:  process 29025 acquired AccessShareLock on relation
    18402 of database 18276 after 1592.837 ms at character 25
2026-12-19 15:50:20.451 IST [29025] CONTEXT:  waiting for AccessShareLock on relation 18402 of
    database 18276
2026-12-19 15:50:20.451 IST [29025] STATEMENT:  SELECT description FROM items WHERE item_code
    = 'NUT-M10';
2026-12-19 15:50:20.451 IST [29024] ERROR:  canceling statement due to lock timeout
2026-12-19 15:50:20.451 IST [29024] CONTEXT:  waiting for AccessExclusiveLock on relation
    18402 of database 18276
2026-12-19 15:50:20.451 IST [29024] STATEMENT:  ALTER TABLE items ADD COLUMN hazmat boolean;
```

"Wait queue: 29024, 29025" is the queue in the diagram. Relation 18402 is the table's OID; `SELECT 18402::regclass` gives its name.

The defence is to make the migration give up quickly instead of blocking everyone. Set `lock_timeout` before any DDL:

```text
A=> BEGIN;
BEGIN
A=> SELECT description FROM items WHERE item_code = 'BOLT-M10';
 description
--------------
 Hex bolt M10
(1 row)

B=> SET lock_timeout = '2s';
SET
B=> ALTER TABLE items ADD COLUMN hazmat boolean;
(B waits for A)
C=> SELECT description FROM items WHERE item_code = 'NUT-M10';
(C waits for B)
(2 seconds pass)
(B's ALTER TABLE fails)
ERROR:  canceling statement due to lock timeout
CONTEXT:  waiting for AccessExclusiveLock on relation 20720 of database 20572
(C's SELECT completes)
 description
-------------
 Hex nut M10
(1 row)

A=> COMMIT;
COMMIT
B=> ALTER TABLE items ADD COLUMN hazmat boolean;
ALTER TABLE
```

After two seconds, B gave up, C's query ran, and the application recovered by itself. The migration failed cleanly, and once A had committed, running it again took effect at once. Run every migration with a `lock_timeout` of a few seconds and a retry loop around it.

### Timeouts

| Setting | What it limits | What happens when it expires | Default |
|---|---|---|---|
| `statement_timeout` | The run time of one statement | The statement is cancelled: SQLSTATE 57014 | 0 (no limit) |
| `lock_timeout` | One wait for a lock | The statement is cancelled: SQLSTATE 55P03 | 0 |
| `idle_in_transaction_session_timeout` | Time spent idle inside an open transaction | The session is ended: FATAL, SQLSTATE 25P03 | 0 |
| `transaction_timeout` (PostgreSQL 17 and later) | The whole duration of a transaction | The session is ended: FATAL, SQLSTATE 25P04 | 0 |
| `idle_session_timeout` | Time idle outside a transaction | The session is ended | 0 |
| `deadlock_timeout` | The wait before checking for a deadlock and logging a lock wait | — | 1s |

Every default except `deadlock_timeout` is "no limit", so a new database has no protection until you set these. Set them per role (`ALTER ROLE inventory_app SET statement_timeout = '5s'`), per connection (most drivers and pools accept them as options), or per transaction (`SET LOCAL`), rather than server-wide, where they would also cut off legitimate long work such as index builds, data fixes and administrators' sessions.

```text
A=> BEGIN;
BEGIN
A=> SET LOCAL statement_timeout = '500ms';
SET
A=> SELECT pg_sleep(2);
(A is still running)
(A's SELECT fails)
ERROR:  canceling statement due to statement timeout
A=> ROLLBACK;
ROLLBACK
```

`SET LOCAL` applied the limit to this transaction only. The cancelled statement left the transaction aborted, so it had to be rolled back.

```text
A=> SET idle_in_transaction_session_timeout = '1s';
SET
A=> BEGIN;
BEGIN
A=> SELECT qty FROM stock WHERE item_code = 'BOLT-M10';
 qty
-----
 100
(1 row)

(2 seconds pass)
FATAL:  terminating connection due to idle-in-transaction timeout
B=> UPDATE stock SET qty = qty - 5 WHERE item_code = 'BOLT-M10';
UPDATE 1
A=> COMMIT;
(the driver reports: Client has encountered a connection error and is not queryable)
```

A's session sat idle in its transaction for more than a second, so the server ended the session and rolled back the transaction, which released its locks and its hold on `VACUUM`. Other sessions, such as B, carried on normally. A's next command found its connection gone.

### When the server ends a connection: a Node.js trap

> **Production failure:** after a DBA set `idle_in_transaction_session_timeout` to protect the database, an Express API started crashing a few times a day, each time taking all in-flight requests with it. The cause was a code path that called a slow external service between `BEGIN` and `COMMIT`. When that call took longer than the timeout, the server ended the session. node-postgres reports a connection that dies between queries as an `'error'` event on the client. A client checked out of the pool has no listener for that event, and an unhandled `'error'` event terminates a Node.js process.

The trap is easy to reproduce:

```text
error listeners while checked out: 0
now idle in transaction; waiting 1.5 s (for example, for a slow HTTP call)
node:events:486
      throw er; // Unhandled 'error' event
      ^

error: terminating connection due to idle-in-transaction timeout
```

Two fixes belong together. Move slow calls out of transactions, which is the real cause. And make the transaction helper listen for errors while it holds a client. This is the helper from Chapter 16 with that guard added, and with an optional isolation level:

```ts
// src/db.ts: Chapter 16's transaction helper, with an isolation level and a guard
import pg from 'pg';

/** Anything that runs SQL: the pool, or one client inside a transaction. */
export type Queryable = Pick<pg.ClientBase, 'query'>;

const LEVELS = ['READ COMMITTED', 'REPEATABLE READ', 'SERIALIZABLE'] as const;
export type Isolation = (typeof LEVELS)[number];

export async function withTransaction<T>(
  pool: pg.Pool, work: (tx: pg.PoolClient) => Promise<T>,
  isolation: Isolation = 'READ COMMITTED',
): Promise<T> {
  if (!LEVELS.includes(isolation)) throw new RangeError(`Unknown isolation level ${isolation}`);
  const client = await pool.connect();
  // If the server ends the connection between two queries (a timeout, a restart, a failover),
  // the client emits 'error'. A checked-out client has no listener, and an unhandled 'error'
  // event crashes the whole Node process. Keep the first error and report it instead.
  let lost: Error | undefined;
  const onError = (err: Error) => { lost ??= err; };
  client.on('error', onError);
  let broken = false;
  try {
    await client.query(`BEGIN ISOLATION LEVEL ${isolation}`);
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    try { await client.query('ROLLBACK'); } catch { broken = true; }
    throw lost ?? err;
  } finally {
    client.off('error', onError);
    client.release(broken || lost !== undefined);    // true: destroy it, do not reuse it
  }
}
```

```ts
// test/pool.test.ts (excerpt)
it('idle_in_transaction_session_timeout ends a transaction left waiting', async () => {
  const p = pool({ idle_in_transaction_session_timeout: 500 });
  const slowWork = withTransaction(p, async (tx) => {
    await tx.query(`INSERT INTO materials VALUES ('IDLE-1', 'Idle test', 1, 1)`);
    await sleep(1500);          // say, waiting for a slow HTTP call inside the transaction
    await tx.query('SELECT 1');
  });
  await expect(slowWork).rejects.toMatchObject({
    code: '25P03', message: 'terminating connection due to idle-in-transaction timeout',
  });
  // The process is still alive, the insert was rolled back, and the pool still works.
  const { rows } = await p.query(
    `SELECT count(*)::int AS n FROM materials WHERE material_code = 'IDLE-1'`);
  expect(rows).toEqual([{ n: 0 }]);
});
```

The caller now receives the server's own error (25P03), the process survives, the broken connection is destroyed rather than reused, and the pool carries on. Other drivers fail differently, but the same event happens in every stack: the network drops, the database fails over, or a timeout fires. Test what your application does when the database ends its connection.

## Queues and "only one at a time" in the database — 🟡 P2

Two coordination problems come up in every business application: distributing background jobs among workers, and making sure a job runs on only one server at a time. A message broker (Chapter 41) or a Redis lease (Chapter 23) can solve them, but when the work and its data live in PostgreSQL, the database can do it with transactional guarantees and no extra infrastructure.

### A work queue with SKIP LOCKED

Several workers poll a `jobs` table. With plain `FOR UPDATE`, all of them would try to lock the same first rows and wait for one another. `SKIP LOCKED` makes each worker pass over rows that others have locked:

```text
A=> BEGIN;
BEGIN
A=> SELECT id FROM jobs WHERE status = 'READY'
A-> ORDER BY id LIMIT 2 FOR UPDATE SKIP LOCKED;
 id
----
  1
  2
(2 rows)

B=> BEGIN;
BEGIN
B=> SELECT id FROM jobs WHERE status = 'READY'
B-> ORDER BY id LIMIT 2 FOR UPDATE SKIP LOCKED;
 id
----
  3
  4
(2 rows)

C=> SELECT id FROM jobs WHERE status = 'READY'
C-> ORDER BY id LIMIT 2 FOR UPDATE NOWAIT;
ERROR:  could not obtain lock on row in relation "jobs"
A=> UPDATE jobs SET status = 'DONE' WHERE id IN (1, 2);
UPDATE 2
A=> COMMIT;
COMMIT
B=> UPDATE jobs SET status = 'DONE' WHERE id IN (3, 4);
UPDATE 2
B=> COMMIT;
COMMIT
```

A took jobs 1 and 2, and B, at the same moment, took 3 and 4. C used `NOWAIT` instead, which raises an error at the first locked row; that suits interactive screens, not queues. The project claims jobs in one statement, which locks the rows, marks them as running and returns them:

```ts
// src/jobs.ts: a work queue in a table
import type { Queryable } from './db.js';

export interface Job { id: string; kind: string; payload: unknown }

/**
 * Claim up to `limit` ready jobs for this worker in one statement. SKIP LOCKED makes
 * concurrent workers pass over rows another worker is claiming, instead of waiting for them.
 */
export async function claimJobs(db: Queryable, worker: string, limit: number) {
  const { rows } = await db.query<Job>(
    `WITH next AS (
       SELECT id FROM jobs
        WHERE status = 'READY'
        ORDER BY id
        LIMIT $2
        FOR UPDATE SKIP LOCKED
     )
     UPDATE jobs j
        SET status = 'RUNNING', claimed_by = $1, claimed_at = now()
       FROM next
      WHERE j.id = next.id
     RETURNING j.id, j.kind, j.payload`,
    [worker, limit]);
  return rows;
}

export async function finishJob(db: Queryable, id: string, ok: boolean) {
  await db.query(`UPDATE jobs SET status = $2 WHERE id = $1 AND status = 'RUNNING'`,
    [id, ok ? 'DONE' : 'FAILED']);
}
```

```ts
// test/jobs.test.ts (excerpt)
it('five workers polling at once claim every job exactly once', async () => {
  const claimed: string[] = [];
  const worker = async (name: string) => {
    for (;;) {
      const jobs = await claimJobs(pool, name, 7);
      if (jobs.length === 0) return;
      for (const job of jobs) {
        claimed.push(job.id);
        await finishJob(pool, job.id, true);
      }
    }
  };
  await Promise.all(['w1', 'w2', 'w3', 'w4', 'w5'].map(worker));

  expect(claimed).toHaveLength(200);
  expect(new Set(claimed).size).toBe(200);                       // no job ran twice
  const { rows } = await pool.query(
    'SELECT status, count(DISTINCT claimed_by)::int AS workers, count(*)::int AS jobs ' +
    'FROM jobs GROUP BY status');
  expect(rows).toEqual([{ status: 'DONE', workers: 5, jobs: 200 }]);
});
```

Five workers polling concurrently claimed all 200 jobs, each exactly once. Some points to settle in a real queue:

- **A worker that dies.** After the claim commits, the row says `RUNNING` and is no longer locked. If the worker crashes, the job stays `RUNNING` forever. Add a periodic sweep that returns jobs claimed more than, say, ten minutes ago to `READY`, with an attempt counter that marks a job `FAILED` after a few tries. The alternative, holding the row lock in a transaction while the job runs, recovers automatically, but keeps a transaction and a connection open for the length of every job.
- **Waking workers.** Poll every few seconds, or use `LISTEN`/`NOTIFY` to wake idle workers when a job arrives. `LISTEN` needs its own dedicated connection; it does not work through a transaction-pooling proxy (later in this chapter).
- **The index.** The partial index on `id WHERE status = 'READY'` keeps claiming fast however many finished jobs accumulate. Delete or archive finished jobs regularly.
- **When to switch.** When jobs need routing, fan-out to several consumers, or thousands of messages a second, use a broker (Chapter 41). The *transactional outbox* of Chapter 20 is this same table pattern, used to publish events reliably.

### Only one instance at a time: advisory locks

The nightly MRP calculation must run on only one of the application's instances. An **advisory lock** is a lock on an arbitrary number, which PostgreSQL manages like any other lock but which means whatever the application decides:

```text
A=> BEGIN;
BEGIN
A=> SELECT pg_try_advisory_xact_lock(hashtextextended('mrp-run:NGP1', 0)) AS got_it;
 got_it
--------
 t
(1 row)

B=> BEGIN;
BEGIN
B=> SELECT pg_try_advisory_xact_lock(hashtextextended('mrp-run:NGP1', 0)) AS got_it;
 got_it
--------
 f
(1 row)

B=> ROLLBACK;
ROLLBACK
M=> SELECT l.locktype, l.mode, l.granted, a.application_name AS session
M-> FROM pg_locks l JOIN pg_stat_activity a USING (pid)
M-> WHERE l.locktype = 'advisory';
 locktype |     mode      | granted | session
----------+---------------+---------+---------
 advisory | ExclusiveLock | t       | A
(1 row)

A=> COMMIT;
COMMIT
B=> BEGIN;
BEGIN
B=> SELECT pg_try_advisory_xact_lock(hashtextextended('mrp-run:NGP1', 0)) AS got_it;
 got_it
--------
 t
(1 row)

B=> COMMIT;
COMMIT
```

A got the lock and B did not; B rolled back and could report "already running". The lock appeared in `pg_locks` as an advisory lock held by A. A's `COMMIT` released it, and B's next attempt succeeded. `hashtextextended` turns a readable name into the 64-bit key. In the project:

```ts
// src/exclusive.ts: "only one at a time" across all instances, with an advisory lock
import type pg from 'pg';
import { withTransaction } from './db.js';

/**
 * Run `work` unless another process is running the same `key` right now; then return null
 * at once. The lock belongs to the transaction: COMMIT or ROLLBACK releases it, so it can
 * never stay behind on a pooled connection.
 */
export function runExclusive<T>(
  pool: pg.Pool, key: string, work: (tx: pg.PoolClient) => Promise<T>,
): Promise<{ result: T } | null> {
  return withTransaction(pool, async (tx) => {
    const { rows } = await tx.query<{ ok: boolean }>(
      'SELECT pg_try_advisory_xact_lock(hashtextextended($1, 0)) AS ok', [key]);
    if (!rows[0]?.ok) return null;
    return { result: await work(tx) };
  });
}
```

```ts
// test/exclusive.test.ts (excerpt)
it('runs one of two overlapping calls with the same key and skips the other', async () => {
  const run = (who: string) => runExclusive(pool, 'mrp-run:NGP1', async () => {
    await sleep(300);
    return who;
  });
  const results = await Promise.all([run('first'), run('second')]);
  expect(results.filter((r) => r === null)).toHaveLength(1);
  expect(results.find((r) => r !== null)?.result).toMatch(/first|second/);

  // The lock went with the transaction: the next call runs.
  expect(await run('third')).toEqual({ result: 'third' });
});
```

- **Prefer transaction-level locks** (`pg_try_advisory_xact_lock`). Session-level locks (`pg_try_advisory_lock`) stay with the connection until it is unlocked explicitly or closed. With a pool, a forgotten unlock leaves the lock on a connection that some unrelated request will borrow next. Behind a transaction-pooling proxy, a session lock may be taken on one server connection and released on another.
- **Long jobs.** A transaction-level lock lasts as long as the transaction, and a transaction kept open for a 40-minute MRP run holds back `VACUUM`. For long work, take a session-level lock on a dedicated connection that is not returned to the pool until the job ends, or use a lease row with an expiry time and a fencing token, as in Chapter 23.
- **Correctness still belongs to the data.** An advisory lock prevents wasted duplicate work. Rules that must never be broken still need the patterns of the previous section.

## Connections and pools — 🔴 P1

### Why connections are expensive

Every PostgreSQL connection is a separate server process, with its own memory for caches, sorts and query plans. Opening one takes a few milliseconds: a TCP connection, often TLS, authentication, and a process start. So applications keep a **pool** of open connections and lend them to requests. The server limits connections with `max_connections`, 100 by default, and keeps a few slots for superusers (`superuser_reserved_connections`, 3 by default). This script opens connections as an ordinary role until the server refuses:

```text
max_connections = 100
reserved_connections = 0
superuser_reserved_connections = 3
client connections already open (this script's admin one): 1
connections opened as inventory_app before the failure: 96
connection 97 failed: 53300 remaining connection slots are reserved for roles with the
    SUPERUSER attribute
```

The server reserves 3 of its 100 slots for superusers, so 97 are open to ordinary roles. The script's own administrative connection used one of them, and the 97th connection as `inventory_app` was refused. In production, this error appears at the worst moment:

- **Scaling out.** Four API instances with pools of 10 and two workers with pools of 10 use 60 connections. Scaling the API to ten instances during month-end closing needs 120.
- **Deployments.** A rolling deployment runs old and new instances side by side for a few minutes, briefly doubling the connections.
- **Leaks.** Code that fails to return connections makes each instance open more, up to its pool limit.

Budget connections explicitly. The sum of every pool's maximum, over every instance at peak, plus administrative and reporting connections, must stay below `max_connections` minus the reserved slots. And the application must never connect as a superuser. Besides everything else a superuser can do, its connections use the reserved slots meant for administrators in an emergency.

### How big should a pool be?

Smaller than most people expect. The number of connections that are busy at once is the request rate multiplied by the time each request holds a connection (Little's law). At 200 requests per second, with 5 ms of database work per request, one connection is busy on average; bursts need a few more. A database server cannot do more work at once than it has CPU cores and disks to do it. Beyond that point, extra connections only queue inside the database, competing for locks and memory, instead of queuing politely in the pool. A starting point quoted in HikariCP's pool-sizing guide is about twice the database server's CPU cores plus its number of disks, for all clients together. Then measure the time requests wait to get a connection, and adjust.

The project's pool sets every limit on purpose:

```ts
// src/pool.ts: one pool per process, with every limit chosen on purpose
import pg from 'pg';

export function createPool(connectionString: string, overrides: pg.PoolConfig = {}) {
  const pool = new pg.Pool({
    connectionString,
    application_name: 'inventory-api',   // shown in pg_stat_activity and in the server log
    max: 10,                             // connections this process may hold
    connectionTimeoutMillis: 2_000,      // no free connection within 2 s: fail, don't queue
    idleTimeoutMillis: 30_000,           // close connections that sat idle this long
    statement_timeout: 5_000,            // the server cancels a statement running longer
    lock_timeout: 2_000,                 // ... or waiting longer than this for a lock
    idle_in_transaction_session_timeout: 10_000,  // the server ends a forgotten transaction
    ...overrides,
  });
  // An idle client whose connection drops emits 'error' through the pool. Log it; the pool
  // discards that client and opens a new one when needed.
  pool.on('error', (err) => console.error('idle database client failed', err.message));
  return pool;
}
```

`connectionTimeoutMillis` is the most important of these. Without it, node-postgres waits indefinitely for a free connection, and an exhausted pool shows up as requests that hang until the load balancer gives up. With it, the request fails within two seconds, with a clear error:

```ts
// test/pool.test.ts (excerpt)
it('fails fast when every connection is busy', async () => {
  const p = pool({ max: 2, connectionTimeoutMillis: 300 });
  const held = [await p.connect(), await p.connect()];
  await expect(p.query('SELECT 1')).rejects.toThrow('timeout exceeded when trying to connect');
  held.forEach((c) => c.release());
  expect((await p.query('SELECT 1 AS ok')).rows).toEqual([{ ok: 1 }]);
});
```

### The connection leak

```ts
// test/pool.test.ts (excerpt)
// The bug: an error between connect() and release() leaks the connection.
async function countOrdersLeaky(p: pg.Pool, status: string) {
  const client = await p.connect();
  const { rows } = await client.query(
    'SELECT count(*) FROM work_orders WHERE status = $1', [status]);   // no such table here
  client.release();                     // never reached when the query fails
  return rows[0];
}

it('leaks a connection on every failure until the pool is empty', async () => {
  const p = createPool(url, { max: 2, connectionTimeoutMillis: 300 });
  for (let i = 0; i < 2; i++) {
    await expect(countOrdersLeaky(p, 'OPEN'))
      .rejects.toThrow('relation "work_orders" does not exist');
  }
  // Two failures later, nothing else can get a connection.
  await expect(p.query('SELECT 1')).rejects.toThrow('timeout exceeded when trying to connect');
  expect(p.totalCount).toBe(2);
  expect(p.idleCount).toBe(0);

  // And a graceful shutdown never finishes: end() waits for the leaked clients.
  const ending = p.end().then(() => 'ended');
  expect(await Promise.race([ending, sleep(1000).then(() => 'still waiting')]))
    .toBe('still waiting');

  // Test clean-up only: release what the bug leaked, through the pool's internal list.
  for (const c of (p as unknown as { _clients: pg.PoolClient[] })._clients) c.release();
  expect(await ending).toBe('ended');
});
```

The query failed, the exception skipped `release()`, and the connection never returned. Two failures emptied a pool of two; with a pool of ten, ten failures do the same, perhaps hours apart. Even `pool.end()` then waits forever, so the process also fails to shut down cleanly, and the orchestrator has to kill it (Chapter 34). Release in a `finally` block, or better, never handle clients directly: use `pool.query` for single statements and a helper like `withTransaction` for transactions. Alert on the pool's waiting count, which is `pool.waitingCount` in node-postgres.

### Client-side and server-side timeouts are different

```ts
// test/pool.test.ts (excerpt)
it('query_timeout only stops the client waiting: the server keeps working', async () => {
  const p = pool({ query_timeout: 300, statement_timeout: 0 });
  await expect(p.query('SELECT pg_sleep(2)')).rejects.toThrow('Query read timeout');
  const watch = pool({});
  const { rows } = await watch.query(
    `SELECT state FROM pg_stat_activity WHERE query = 'SELECT pg_sleep(2)'`);
  expect(rows).toEqual([{ state: 'active' }]);
});
```

`query_timeout` is a timer in the driver. When it fires, the application stops waiting, but the server keeps running the query, using CPU, holding its locks and reading pages, until it finishes. `statement_timeout` makes the server cancel the work itself. Use `statement_timeout` as the real limit, and a slightly longer client-side timeout only as a guard against a network that stops responding.

### Session state leaks into the next request

A pooled connection carries its session state, such as settings changed with `SET`, temporary tables, prepared statements and session-level advisory locks, to whichever request borrows it next:

```ts
// test/pool.test.ts (excerpt)
it('a session-level SET stays on the connection for whoever borrows it next', async () => {
  const p = pool({ max: 1 });                       // one connection, so every query shares it
  const timeout = async () => (await p.query('SHOW statement_timeout')).rows[0];
  expect(await timeout()).toEqual({ statement_timeout: '5s' });   // from createPool

  await p.query(`SET statement_timeout = '1s'`);   // meant for this request only...
  expect(await timeout()).toEqual({ statement_timeout: '1s' });   // ...but the next one gets it

  await withTransaction(p, async (tx) => {
    await tx.query(`SET LOCAL statement_timeout = '30s'`);       // ends with the transaction
    expect((await tx.query('SHOW statement_timeout')).rows[0])
      .toEqual({ statement_timeout: '30s' });
  });
  expect(await timeout()).toEqual({ statement_timeout: '1s' });
});
```

A one-second timeout meant for one report was inherited by the next request, which might be a month-end posting that legitimately needs 20 seconds. Make per-request settings transaction-scoped: `SET LOCAL`, or `set_config(name, value, true)` as Chapter 21 does for row-level security. They disappear at `COMMIT` or `ROLLBACK`.

### External poolers: PgBouncer and managed proxies

An application-side pool limits connections per process. When there are many processes, such as dozens of instances or serverless functions, an external pooler multiplexes thousands of client connections onto a few server connections:

```mermaid
flowchart LR
    subgraph Apps["Application instances"]
        A1["API 1"]
        A2["API 2"]
        A3["API ..."]
        W1["Workers"]
    end
    A1 --> PB["PgBouncer<br/>many client connections"]
    A2 --> PB
    A3 --> PB
    W1 --> PB
    PB --> DB[("PostgreSQL<br/>a few server connections")]
```

**PgBouncer** (version 1.26.2, released on 15 December 2026) is the standard one. Its mode decides when a server connection goes back to the pool:

| Mode | A server connection is released | Supports |
|---|---|---|
| `session` (the default) | When the client disconnects | Everything, but only reduces the cost of reconnecting |
| `transaction` | When each transaction ends | High multiplexing; no session state between transactions |
| `statement` | After each statement; multi-statement transactions are refused | Rare, special-purpose setups |

Transaction mode is what makes PgBouncer useful, and it is also what breaks code that relies on session state. From PgBouncer's feature table:

| Feature | Session mode | Transaction mode |
|---|---|---|
| `SET`/`RESET` | Yes | Never |
| `LISTEN` | Yes | Never |
| `WITH HOLD` cursors | Yes | Never |
| SQL `PREPARE`/`DEALLOCATE` | Yes | Never |
| Protocol-level prepared statements | Yes | Yes, since 1.21, when `max_prepared_statements` is above 0 (200 by default since 1.24) |
| Session-level advisory locks | Yes | Never |
| `ON COMMIT DROP` temporary tables | Yes | Yes |
| Temporary tables that outlive a transaction | Yes | Never |

The rules that follow are the ones this chapter has already recommended: transaction-scoped settings (`SET LOCAL`), transaction-level advisory locks, `LISTEN` only on a dedicated direct connection, and no temporary state between transactions. Managed services offer the same idea. Azure Database for PostgreSQL flexible server has an optional built-in PgBouncer on port 6432. Amazon RDS Proxy multiplexes transactions too, but when it sees session state such as a `SET`, it *pins* the client to one server connection, which removes the benefit; `SET LOCAL` does not cause pinning.

## Changing a live schema — 🔴 P1

Every release eventually needs a schema change, and a plant that works three shifts has no quiet hour in which to take the system down. Before you run a DDL statement on a busy table, answer two questions. Which lock does it take? (See the table-lock table earlier in this chapter.) And for how long does it hold it: does the statement change only the catalog, scan the whole table, or rewrite the whole table?

### Catalog change, scan or rewrite?

`pg_relation_filenode()` names the file that holds a table. If a statement changes it, the statement wrote a new copy of the table:

```sql
SELECT pg_relation_filenode('work_orders') AS before;
\timing on
ALTER TABLE work_orders ADD COLUMN priority smallint NOT NULL DEFAULT 3;
\timing off
SELECT pg_relation_filenode('work_orders') AS after_constant_default;
\timing on
ALTER TABLE work_orders ADD COLUMN created_at timestamptz NOT NULL DEFAULT clock_timestamp();
\timing off
SELECT pg_relation_filenode('work_orders') AS after_volatile_default;
```

```text
 before
--------
  17113
(1 row)

Timing is on.
ALTER TABLE
Time: 0.322 ms
Timing is off.
 after_constant_default
------------------------
                  17113
(1 row)

Timing is on.
ALTER TABLE
Time: 121.828 ms
Timing is off.
 after_volatile_default
------------------------
                  17176
(1 row)
```

The column with a constant default took 0.3 ms, and the file did not change. Since PostgreSQL 11, a constant default is stored once in the catalog and supplied for old rows when they are read. A volatile default, here `clock_timestamp()`, has a different value for every row, so PostgreSQL rewrote all 200,000 rows into a new file, under `ACCESS EXCLUSIVE`, in 122 ms. On a table of 200 GB the same statement would block every read and write for a long time, and would need room on disk for a second copy. Note that `DEFAULT now()` is evaluated once per statement, so it behaves like a constant.

```sql
SELECT pg_relation_filenode('work_orders') AS before;
ALTER TABLE work_orders ALTER COLUMN qty TYPE numeric(14,3);
SELECT pg_relation_filenode('work_orders') AS after_more_digits;
ALTER TABLE work_orders ALTER COLUMN qty TYPE numeric(14,4);
SELECT pg_relation_filenode('work_orders') AS after_new_scale;
```

```text
 before
--------
  17176
(1 row)

ALTER TABLE
 after_more_digits
-------------------
             17176
(1 row)

ALTER TABLE
 after_new_scale
-----------------
           17185
(1 row)
```

More digits with the same scale is a catalog change, because every stored value is still valid as it is. A new scale changes how every value is stored, so the table was rewritten. The same rule makes `varchar(20)` to `text` free and `integer` to `bigint` a rewrite.

> **Tip:** run every migration first on a staging copy with production-sized data. Note the time it takes, and compare `pg_relation_filenode()` before and after. A rewrite you did not expect is a migration that needs a different plan.

| Change | What PostgreSQL does | Safe way on a busy table |
|---|---|---|
| Add a nullable column, or one with a constant default | Catalog only, with a brief `ACCESS EXCLUSIVE` lock | Safe, with a `lock_timeout` |
| Add a column with a volatile default (`clock_timestamp()`, `gen_random_uuid()`) | Rewrites the table under `ACCESS EXCLUSIVE` | Add it nullable, backfill in batches, then set the default for new rows |
| Change a column's type | Rewrites the table, unless the stored format stays the same | A new column, a backfill and a switch-over (expand and contract, below) |
| `SET NOT NULL` | Scans the whole table under `ACCESS EXCLUSIVE` | A `NOT NULL` constraint added `NOT VALID` and validated separately (below) |
| Add a foreign key or a `CHECK` constraint | Scans the table to check every row, under a lock that blocks writes (for `CHECK`, reads too) | `NOT VALID`, then `VALIDATE CONSTRAINT` |
| Create an index | Holds `SHARE` for the whole build: writes wait | `CREATE INDEX CONCURRENTLY` |
| Rename or drop a column or a table | Catalog only, but breaks every running instance that uses the old name | Expand and contract, across releases |

### Constraints without long locks

A constraint added `NOT VALID` is checked for new and changed rows at once, but existing rows are not checked, so adding it is instant. `VALIDATE CONSTRAINT` then checks the existing rows under a `SHARE UPDATE EXCLUSIVE` lock, which lets reads and writes continue:

```sql
ALTER TABLE items ADD COLUMN abc_class text;
UPDATE items SET abc_class = attrs ->> 'abc_class';
ALTER TABLE items ADD CONSTRAINT items_abc_class_not_null NOT NULL abc_class NOT VALID;
ALTER TABLE items VALIDATE CONSTRAINT items_abc_class_not_null;
SELECT attname, attnotnull FROM pg_attribute
WHERE attrelid = 'items'::regclass AND attname = 'abc_class';
```

```text
ALTER TABLE
UPDATE 5000
ALTER TABLE
ALTER TABLE
  attname  | attnotnull
-----------+------------
 abc_class | t
(1 row)
```

```sql
ALTER TABLE stock_movements DROP CONSTRAINT stock_movements_item_code_fkey;
ALTER TABLE stock_movements ADD CONSTRAINT stock_movements_item_code_fkey
  FOREIGN KEY (item_code) REFERENCES items NOT VALID;
ALTER TABLE stock_movements VALIDATE CONSTRAINT stock_movements_item_code_fkey;
```

```text
ALTER TABLE
ALTER TABLE
ALTER TABLE
```

`NOT NULL` constraints accept `NOT VALID` in recent versions of PostgreSQL; this chapter's server is 19. On an older version, add `CHECK (abc_class IS NOT NULL) NOT VALID` and validate it. A later `SET NOT NULL` then uses the valid check constraint instead of scanning the table (PostgreSQL 12 and later), and the check constraint can be dropped afterwards.

### Indexes without blocking writes

`CREATE INDEX CONCURRENTLY` builds an index while writes continue. It scans the table twice and waits for older transactions to finish, so it takes longer and works harder than a plain `CREATE INDEX`. It cannot run inside a transaction block:

```sql
BEGIN;
CREATE INDEX CONCURRENTLY work_orders_item ON work_orders (item_code);
ROLLBACK;
```

```text
BEGIN
ERROR:  CREATE INDEX CONCURRENTLY cannot run inside a transaction block
ROLLBACK
```

Migration tools run each migration in a transaction by default. Put each concurrent index build in a migration of its own, and use the tool's documented way to run that migration outside a transaction; Flyway and Entity Framework Core both have one. If a concurrent build fails, it leaves an **invalid index** behind:

```sql
CREATE UNIQUE INDEX CONCURRENTLY stock_movements_ref_doc_key ON stock_movements (ref_doc);
SELECT indexrelid::regclass AS index, indisvalid FROM pg_index WHERE NOT indisvalid;
DROP INDEX CONCURRENTLY stock_movements_ref_doc_key;
```

```text
ERROR:  could not create unique index "stock_movements_ref_doc_key"
DETAIL:  Key (ref_doc)=(DOC-7954) is duplicated.
CONTEXT:  parallel worker
            index            | indisvalid
-----------------------------+------------
 stock_movements_ref_doc_key | f
(1 row)

DROP INDEX
```

The unique index failed because two movements share the document `DOC-7954`; `CONTEXT: parallel worker` says that a parallel worker found the duplicate. The invalid index is never used for reads, but every write still maintains it. Drop it with `DROP INDEX CONCURRENTLY`, fix the data, and build it again. Check for invalid indexes after every deployment that builds one. A unique index built this way can become a constraint without another scan: `ALTER TABLE … ADD CONSTRAINT … UNIQUE USING INDEX …`. The view `pg_stat_progress_create_index` shows how far a running build has got.

### Never queue behind a long transaction

The lock queue earlier in this chapter showed how a migration waiting for its lock stops the application. So every migration that takes a strong lock starts with a lock timeout:

```sql
SET lock_timeout = '3s';     -- give up rather than stop the application behind this statement
ALTER TABLE items ADD COLUMN hazmat boolean;
```

If the statement times out, the migration fails cleanly. Have the deployment pipeline retry it a few times with a pause, and alert a person if it still cannot get the lock. The cause is then a long transaction, which the queries in this chapter find.

### Expand and contract

During a rolling deployment, the old and the new release run at the same time against one database. A migration that renames a column breaks every old instance at once, and rolling back the code does not bring the old name back. **Expand and contract** splits such a change into steps that are each compatible with the release before and the release after:

```mermaid
flowchart LR
    E["1. Expand<br/>add the new column<br/>keep both in sync"] --> B["2. Backfill<br/>copy existing rows<br/>in batches"]
    B --> N["3. New release<br/>uses the new column"]
    N --> C["4. Constrain<br/>NOT NULL NOT VALID<br/>then VALIDATE"]
    C --> K["5. Contract<br/>drop the sync and the old column<br/>once no old instance runs"]
```

1. **Expand.** Add the new structure without removing anything: a new column, table or index. Keep the old and new structures in sync, with a trigger or by writing both from the application.
2. **Backfill.** Copy the existing data in batches (next section).
3. **Switch.** Release the code that reads the new structure. It still writes both, so that rolling back to the previous release stays possible.
4. **Constrain.** Add the constraints the new column needs, without long locks.
5. **Contract.** When no old instance runs and the rollback window has passed, remove the sync and the old structure, in a later release.

A rename becomes four or five deployments, over days or weeks. That is the price of changing a schema with no downtime and a rollback that works at every step. Exercise 5 asks you to rename a column this way; its solution runs every step on the chapter's server, with both releases writing at once.

### Backfilling large tables

One `UPDATE` of fifty million rows is one transaction. It holds row locks on everything it touched until the end, keeps `VACUUM` from removing any row version that became dead after it started, writes a burst of WAL that replicas must replay, and, if it fails after an hour, rolls back the whole hour. Backfill in batches instead:

- **Small batches**, from a few hundred to a few thousand rows each, chosen by key range or by a `LIMIT` on rows that still need the change, and committed one by one. Chapter 21 showed a procedure that commits in batches.
- **Restartable**: select the rows that still need the change (`WHERE new_column IS NULL`), so that a stopped backfill continues where it stopped.
- **Gentle**: pause between batches and watch replication lag and the application's latency; run large backfills outside the peak.
- **Kept in sync**: rows changed by the application during the backfill must not be overwritten with stale values. The sync from step 1 handles them.

## Partitioning large tables — 🟡 P2

A **partitioned table** is one logical table stored as many physical tables, its **partitions**, each holding a range of a key (usually time), a list of values (such as plants) or a hash. Queries address the parent, and PostgreSQL routes rows and prunes partitions. The movements table, rebuilt as one partition per month:

```sql
CREATE TABLE movements_by_month (
  id          bigint NOT NULL,
  plant_code  text NOT NULL,
  item_code   text NOT NULL,
  moved_at    timestamptz NOT NULL,
  qty         numeric(12,3) NOT NULL,
  reason      text NOT NULL,
  ref_doc     text
) PARTITION BY RANGE (moved_at);
DO $$
DECLARE m timestamptz;
BEGIN
  FOR m IN SELECT generate_series(timestamptz '2024-02-01', '2026-12-01', interval '1 month')
  LOOP
    EXECUTE format(
      'CREATE TABLE %I PARTITION OF movements_by_month FOR VALUES FROM (%L) TO (%L)',
                   'movements_' || to_char(m, 'YYYY_MM'), m, m + interval '1 month');
  END LOOP;
END $$;
INSERT INTO movements_by_month SELECT * FROM stock_movements;
CREATE INDEX ON movements_by_month (item_code, moved_at);
ANALYZE movements_by_month;
SELECT count(*) AS partitions FROM pg_inherits
WHERE inhparent = 'movements_by_month'::regclass;
```

```text
CREATE TABLE
DO
INSERT 0 1000000
CREATE INDEX
ANALYZE
 partitions
------------
         35
(1 row)
```

### Pruning: only the partitions a query needs

```sql
CREATE FUNCTION scanned_partitions(query text) RETURNS bigint LANGUAGE plpgsql AS $$
DECLARE
  line text;
  n bigint := 0;
BEGIN
  FOR line IN EXECUTE 'EXPLAIN (COSTS OFF) ' || query LOOP
    IF line ~ 'on movements_\d{4}_\d{2}(\s|$)' THEN n := n + 1; END IF;
  END LOOP;
  RETURN n;
END $$;
SELECT scanned_partitions($q$
         SELECT sum(qty) FROM movements_by_month
         WHERE moved_at >= '2026-11-01' AND moved_at < '2026-12-01' $q$) AS one_month,
       scanned_partitions($q$
         SELECT sum(qty) FROM movements_by_month
         WHERE item_code = 'ITM-00042' $q$) AS no_date_filter,
       scanned_partitions($q$
         SELECT sum(qty) FROM movements_by_month
         WHERE moved_at::date = '2026-11-15' $q$) AS date_cast;
```

```text
CREATE FUNCTION
 one_month | no_date_filter | date_cast
-----------+----------------+-----------
         1 |             35 |        35
(1 row)
```

`scanned_partitions` counts the partitions in each plan. A filter on the partition key read one partition out of 35. A query without a filter on the key read all 35, searching each partition's index separately, which costs more than one search in a single index. Casting the key, as in `moved_at::date`, also prevented pruning, for the same reason it prevents an index from being used. **Partitioning helps only the queries that filter on the partition key.** Choose the key from the queries, not from the data.

### Retention: drop a partition instead of deleting rows

The strongest reason to partition is removing old data. One month deleted with `DELETE`, and the next month removed by detaching and dropping its partition:

```sql
SELECT pg_current_wal_lsn() AS start_lsn \gset
\timing on
DELETE FROM movements_by_month WHERE moved_at >= '2024-03-01' AND moved_at < '2024-04-01';
\timing off
SELECT pg_size_pretty(pg_wal_lsn_diff(pg_current_wal_lsn(), :'start_lsn')) AS wal_written;
SELECT pg_current_wal_lsn() AS start_lsn \gset
\timing on
ALTER TABLE movements_by_month DETACH PARTITION movements_2024_04;
DROP TABLE movements_2024_04;
\timing off
SELECT pg_size_pretty(pg_wal_lsn_diff(pg_current_wal_lsn(), :'start_lsn')) AS wal_written;
SELECT pg_stat_force_next_flush();
SELECT relname, n_live_tup, n_dead_tup, pg_size_pretty(pg_table_size(relid)) AS size
FROM pg_stat_user_tables WHERE relname = 'movements_2024_03';
```

```text
Timing is on.
DELETE 29760
Time: 4.694 ms
Timing is off.
 wal_written
-------------
 1632 kB
(1 row)

Timing is on.
ALTER TABLE
Time: 0.187 ms
DROP TABLE
Time: 0.513 ms
Timing is off.
 wal_written
-------------
 14 kB
(1 row)

 pg_stat_force_next_flush
--------------------------

(1 row)

      relname      | n_live_tup | n_dead_tup |  size
-------------------+------------+------------+---------
 movements_2024_03 |          0 |      29760 | 2496 kB
(1 row)
```

The `DELETE` of 29,760 rows took 4.7 ms, wrote 1,632 kB of WAL that every replica and backup must also process, and left 29,760 dead rows in 2.5 MB that only `VACUUM` reclaims. Detaching and dropping a partition took 0.7 ms and wrote 14 kB of WAL, and the space went back to the operating system at once. With a billion rows a month, the `DELETE` would write tens of gigabytes of WAL and leave a billion dead rows for `VACUUM`, while the `DROP` still takes milliseconds.

A plain `DETACH PARTITION` takes `ACCESS EXCLUSIVE` on the parent table as well as the partition:

```sql
BEGIN;
ALTER TABLE movements_by_month DETACH PARTITION movements_2024_06;
SELECT relation::regclass AS relation, mode FROM pg_locks
WHERE relation IN ('movements_by_month'::regclass, 'movements_2024_06'::regclass)
  AND pid = pg_backend_pid() ORDER BY 1;
ROLLBACK;
```

```text
BEGIN
ALTER TABLE
      relation      |        mode
--------------------+---------------------
 movements_by_month | AccessExclusiveLock
 movements_2024_06  | AccessExclusiveLock
(2 rows)

ROLLBACK
```

With `CONCURRENTLY`, it uses weaker locks in two transactions, so it cannot run inside a transaction block:

```sql
BEGIN;
ALTER TABLE movements_by_month DETACH PARTITION movements_2024_05 CONCURRENTLY;
ROLLBACK;
ALTER TABLE movements_by_month DETACH PARTITION movements_2024_05 CONCURRENTLY;
DROP TABLE movements_2024_05;
```

```text
BEGIN
ERROR:  ALTER TABLE ... DETACH CONCURRENTLY cannot run inside a transaction block
ROLLBACK
ALTER TABLE
DROP TABLE
```

### What partitioning changes

**Unique constraints must include the partition key**, because each partition checks uniqueness on its own:

```sql
ALTER TABLE movements_by_month ADD PRIMARY KEY (id);
ALTER TABLE movements_by_month ADD PRIMARY KEY (id, moved_at);
```

```text
ERROR:  PRIMARY KEY constraint on partitioned table must include all partitioning columns
DETAIL:  PRIMARY KEY constraint on table "movements_by_month" lacks column "moved_at" which is
    part of the partition key.
ALTER TABLE
```

A unique movement number across all partitions cannot be enforced by the database. Identity values are unique by construction, but nothing checks them.

**Every row needs a partition.** Without a partition for its key, an insert fails:

```sql
INSERT INTO movements_by_month (id, plant_code, item_code, moved_at, qty, reason)
VALUES (2000001, 'NGP1', 'ITM-00042', '2027-01-15 08:00', -5, 'ISSUE');
```

```text
ERROR:  no partition of relation "movements_by_month" found for row
DETAIL:  Partition key of the failing row contains (moved_at) = (2027-01-15 08:00:00+05:30).
```

Create partitions ahead of time, for example a month in advance, with the `pg_partman` extension or a scheduled job of your own, and alert when the next partition is missing. A `DEFAULT` partition catches rows that fit nowhere, but a full default partition makes adding new partitions slow, because PostgreSQL must check that none of its rows belong in them.

**Indexes are created per partition.** An index on the parent creates one on every partition, but not concurrently:

```sql
CREATE INDEX CONCURRENTLY movements_by_month_reason ON movements_by_month (reason);
CREATE INDEX movements_by_month_reason ON ONLY movements_by_month (reason);
SELECT indisvalid FROM pg_index WHERE indexrelid = 'movements_by_month_reason'::regclass;
```

```text
ERROR:  cannot create index on partitioned table "movements_by_month" concurrently
CREATE INDEX
 indisvalid
------------
 f
(1 row)
```

The workaround creates the parent's index alone with `ON ONLY`, where it starts invalid, builds each partition's index concurrently, and attaches them. When every partition has one, the parent's index becomes valid. `psql`'s `\gexec` runs each generated statement:

```sql
SELECT format('CREATE INDEX CONCURRENTLY %I ON %I (reason)', c.relname || '_reason', c.relname)
FROM pg_inherits i JOIN pg_class c ON c.oid = i.inhrelid
WHERE i.inhparent = 'movements_by_month'::regclass ORDER BY c.relname \gexec
SELECT format('ALTER INDEX movements_by_month_reason ATTACH PARTITION %I',
              c.relname || '_reason')
FROM pg_inherits i JOIN pg_class c ON c.oid = i.inhrelid
WHERE i.inhparent = 'movements_by_month'::regclass ORDER BY c.relname \gexec
```

```text
 indisvalid
------------
 t
(1 row)
```

| Partition when | Do not partition when |
|---|---|
| A table grows by tens of millions of rows a month, and old data is removed by age | The table is a few gigabytes; good indexes, BRIN and `VACUUM` are enough |
| Most queries filter on one key, usually time or plant | Queries rarely filter on any single key |
| Maintenance (`VACUUM`, index builds, backups of old data) has become slow because of size | You need unique constraints that do not include the key |
| Old partitions can be moved to cheaper storage or archived | The partition count would reach thousands |

## Backups, replicas and failover — 🟡 P2

Application developers rarely run backups, but they design the systems whose data must survive, and they own the code that misbehaves when a replica lags or a primary fails over. Two numbers come first:

- **RPO** (recovery point objective): how much recent data the business can afford to lose, such as five minutes of goods movements.
- **RTO** (recovery time objective): how long the system may be down while it is restored.

They are business decisions, and they decide the technology:

| Method | What it gives you | Typical use |
|---|---|---|
| `pg_dump` | A logical, consistent copy of one database, restored with `pg_restore` | Small databases, copies for development, moving data between versions. It does not include roles: `pg_dumpall --globals-only` saves those |
| Physical base backup (`pg_basebackup`, or tools such as pgBackRest and Barman) plus continuous WAL archiving | The whole server, restorable to any moment covered by the archived WAL: **point-in-time recovery** | Production. Restoring to 10:41, just before a faulty script ran at 10:42, is what this makes possible |
| A managed service's automated backups | Point-in-time recovery within a retention period, run by the provider | Cloud databases; know the retention period and the restore procedure |
| A replica | A live copy, seconds behind | Availability and read scaling. **Not a backup**: a `DELETE` without a `WHERE` reaches the replica within milliseconds |

> **Production failure:** a team's nightly backup job ran and reported success for a year. When a disk failed, they discovered that the job had been copying an empty directory since a server move. A backup is proven only by a restore. Restore a backup regularly to a scratch server, run the application's smoke tests against it, and record how long it took: that measurement is your real RTO.

### Replicas and replication lag

A **streaming replica** (a *standby*) receives the primary's WAL and replays it. It serves read-only queries, takes over if the primary fails, and is asynchronous by default: the primary confirms a commit without waiting for the replica. Reads from a replica therefore see the past, usually milliseconds old, sometimes seconds or more when the replica is busy. This chapter's replica replays with a deliberate two-second delay, so the effect is easy to see:

```mermaid
flowchart LR
    APP["Application"] -->|"writes, and reads that must be current"| P[("Primary")]
    P -->|"WAL stream"| R[("Replica<br/>read-only")]
    APP -->|"reads that may be slightly old"| R
    P -->|"base backups and WAL archive"| B["Backup storage"]
```

```text
P=> UPDATE items SET description = 'Hex bolt M10, zinc plated'
P-> WHERE item_code = 'BOLT-M10';
UPDATE 1
P=> SELECT pg_current_wal_lsn() AS lsn;
    lsn
------------
 3/C646A768
(1 row)

R=> SELECT description FROM items WHERE item_code = 'BOLT-M10';
 description
--------------
 Hex bolt M10
(1 row)

R=> WAIT FOR LSN '3/C646A768' WITH (MODE 'standby_flush', TIMEOUT '5s');
 status
---------
 success
(1 row)

Time: 0.176 ms
R=> SELECT description FROM items WHERE item_code = 'BOLT-M10';
 description
--------------
 Hex bolt M10
(1 row)

R=> WAIT FOR LSN '3/C646A768' WITH (TIMEOUT '5s');
 status
---------
 success
(1 row)

Time: 1950.102 ms (00:01.950)
R=> SELECT description FROM items WHERE item_code = 'BOLT-M10';
        description
---------------------------
 Hex bolt M10, zinc plated
(1 row)

P=> SELECT application_name, state, sync_state, write_lag, replay_lag
P-> FROM pg_stat_replication;
 application_name |   state   | sync_state |    write_lag    |   replay_lag
------------------+-----------+------------+-----------------+-----------------
 walreceiver      | streaming | async      | 00:00:00.000177 | 00:00:02.001542
(1 row)
```

1. The primary committed the new description, and `pg_current_wal_lsn()` returned the position in the WAL just after the change: its **LSN** (log sequence number).
2. The replica still returned the old description. A user who has just saved a change and is shown the old value will save it again, or report a bug.
3. `WAIT FOR LSN` (new in PostgreSQL 19) waits until the replica has reached a position. In mode `standby_flush` it returned at once, because the WAL had arrived and was safely on the replica's disk. The read still returned the old value: **arrived is not applied**.
4. The default mode, `standby_replay`, waits until the change has been applied. It waited 1.95 s, and the next read saw the new value.
5. On the primary, `pg_stat_replication` showed the two-second replay lag, against 0.2 ms for receiving the WAL. Monitor `replay_lag` and alert when it grows.

A replica that cannot catch up in time should not make the request hang:

```text
P=> UPDATE items SET description = 'Hex nut M10, zinc plated'
P-> WHERE item_code = 'NUT-M10';
UPDATE 1
P=> SELECT pg_current_wal_lsn() AS lsn;
    lsn
------------
 3/C646A7F0
(1 row)

R=> WAIT FOR LSN '3/C646A7F0' WITH (TIMEOUT '500ms', NO_THROW);
 status
---------
 timeout
(1 row)

R=> WAIT FOR LSN '3/C646A7F0' WITH (TIMEOUT '500ms');
ERROR:  timed out while waiting for target LSN 3/C646A7F0 to be replayed; current
    standby_replay LSN 3/C646A7C8
R=> UPDATE items SET description = 'Hex nut M10' WHERE item_code = 'NUT-M10';
ERROR:  cannot execute UPDATE in a read-only transaction
```

With `NO_THROW`, a timeout returns the status `timeout` instead of an error, and the application can read from the primary instead. And a replica refuses writes.

The usual rules for reads, in order of preference:

- **Read from the primary when the data must be current**: anything used to make a decision, and the screens a user sees right after a change. Most applications in a plant fit on one primary, with the replica used for failover and reports.
- **Send reports and dashboards to replicas**, where slightly old data is acceptable, and label the data with its time if it matters.
- **For read-your-writes from replicas**, remember the LSN after the user's write, for example in the session, and have the replica `WAIT FOR LSN` with a short timeout, falling back to the primary. Before PostgreSQL 19, compare the LSN with `pg_last_wal_replay_lsn()` on the replica instead. A simpler rule, routing a user to the primary for a few seconds after they write, works with any version.

A long report on a replica can also be cancelled with an error, because replay sometimes needs to remove row versions that the report's snapshot can still see. `max_standby_streaming_delay` (30 seconds by default) is how long replay waits before cancelling such a query. `hot_standby_feedback = on` prevents most of these cancellations by asking the primary to keep the rows, at the cost of bloat on the primary, the same effect as a long transaction there.

### Failover

When the primary fails, a replica is promoted. Managed services do it automatically; on your own servers, a tool such as Patroni does. What developers must handle:

- **Data loss within the RPO.** With asynchronous replication, the last transactions the primary confirmed may not have reached the replica. Synchronous replication (`synchronous_standby_names`) avoids that, at the cost of commit latency.
- **Broken connections.** Every connection to the old primary fails. Pools must discard broken connections, as the transaction helper in this chapter does, and requests in flight fail.
- **Unknown outcomes.** A request whose `COMMIT` was sent but whose answer never came may or may not have committed. Retrying it is safe only if it is idempotent: the idempotency keys of Chapter 20 make it so.
- **Finding the new primary.** Most setups give applications one DNS name or virtual IP that always points to the primary. libpq-based clients and the PostgreSQL JDBC driver can also take a list of hosts and choose the writable one (`target_session_attrs=read-write`, `targetServerType=primary`).

## Database security for application developers — 🔴 P1

Chapter 21 used roles and row-level security to keep each plant's data apart. This section covers the rest of what an application developer decides: which role the application connects as, what it may do, and how its credentials and connections are protected. Chapter 38 covers injection and secrets management across the whole stack.

### Least privilege: separate roles

The application should be able to read and write rows, and nothing else: not create tables, not drop them, not read other applications' schemas. Migrations run with a different role, and reports with a third:

```sql
CREATE ROLE inventory_owner NOLOGIN;   -- owns the schema and tables; migrations SET ROLE to it
CREATE ROLE inventory_app LOGIN;       -- the API: reads and writes rows, nothing else
CREATE ROLE inventory_report LOGIN;    -- reports: reads only
REVOKE ALL ON DATABASE plantdb FROM PUBLIC;
GRANT CONNECT ON DATABASE plantdb TO inventory_app, inventory_report;
CREATE SCHEMA inventory AUTHORIZATION inventory_owner;
GRANT USAGE ON SCHEMA inventory TO inventory_app, inventory_report;
ALTER DEFAULT PRIVILEGES FOR ROLE inventory_owner IN SCHEMA inventory
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO inventory_app;
ALTER DEFAULT PRIVILEGES FOR ROLE inventory_owner IN SCHEMA inventory
  GRANT SELECT ON TABLES TO inventory_report;
ALTER ROLE inventory_app SET statement_timeout = '5s';
ALTER ROLE inventory_app SET lock_timeout = '2s';
ALTER ROLE inventory_app SET idle_in_transaction_session_timeout = '10s';
```

By default, every role may connect to every database and create temporary tables in it; the `REVOKE` and `GRANT CONNECT` limit that to the roles that need it. `ALTER DEFAULT PRIVILEGES` makes every table that `inventory_owner` creates later grant the same rights, so a new table does not depend on someone remembering a `GRANT`. The deployment's migration account is a member of `inventory_owner` and runs `SET ROLE inventory_owner`, so that tables belong to the owner role, not to a person. The timeouts are attached to the application's role, where nobody can forget them. A migration creates a table as the owner:

```sql
SET ROLE inventory_owner;
CREATE TABLE inventory.stock_movements (
  id        bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  item_code text NOT NULL,
  qty       numeric(12,3) NOT NULL
);
RESET ROLE;
```

Then the application's role and the report role try their luck:

```sql
SET ROLE inventory_app;
INSERT INTO inventory.stock_movements (item_code, qty) VALUES ('BOLT-M10', -30) RETURNING id;
CREATE TABLE inventory.scratch (x int);
TRUNCATE inventory.stock_movements;
DROP TABLE inventory.stock_movements;
SET ROLE inventory_report;
SELECT count(*) FROM inventory.stock_movements;
DELETE FROM inventory.stock_movements;
RESET ROLE;
```

```text
SET
 id
----
  1
(1 row)

INSERT 0 1
ERROR:  permission denied for schema inventory
LINE 1: CREATE TABLE inventory.scratch (x int);
                     ^
ERROR:  permission denied for table stock_movements
ERROR:  must be owner of table stock_movements
SET
 count
-------
     1
(1 row)

ERROR:  permission denied for table stock_movements
RESET
```

The application inserted its movement, with no grant on the identity column's sequence needed, and every other attempt failed: creating a table, emptying the table, dropping it, and, for the report role, deleting rows. A bug, or an attacker who finds an injection flaw, can do only what the role can do.

Since PostgreSQL 15, ordinary roles cannot create objects in the `public` schema of a new database:

```sql
SELECT has_schema_privilege('inventory_app', 'public', 'USAGE') AS can_use,
       has_schema_privilege('inventory_app', 'public', 'CREATE') AS can_create;
```

```text
 can_use | can_create
---------+------------
 t       | f
(1 row)
```

> **Security:** never let the application connect as a superuser or as the owner of its tables. A superuser bypasses every permission and row-level security policy, can read files on the server, and uses the connection slots reserved for administrators. A table owner bypasses row-level security on its own tables (Chapter 21) and can drop them. Give people named accounts with the rights their job needs, and keep superuser access for break-glass situations, logged and reviewed.

### Authentication and connections

**Passwords are stored as SCRAM-SHA-256** by default (`password_encryption`). MD5 is deprecated, and PostgreSQL 19 warns when an MD5 password is set:

```sql
CREATE ROLE report_reader LOGIN PASSWORD 'example-only-1';
SET password_encryption = 'md5';
CREATE ROLE legacy_reader LOGIN PASSWORD 'example-only-2';
RESET password_encryption;
SELECT rolname, left(rolpassword, 14) AS stored_as FROM pg_authid
WHERE rolname IN ('report_reader', 'legacy_reader') ORDER BY rolname;
DROP ROLE report_reader, legacy_reader;
```

```text
CREATE ROLE
SET
WARNING:  setting an MD5-encrypted password
DETAIL:  MD5 password support is deprecated and will be removed in a future release of
    PostgreSQL.
HINT:  Refer to the PostgreSQL documentation for details about migrating to another password
    type.
CREATE ROLE
RESET
    rolname    |   stored_as
---------------+----------------
 legacy_reader | md556dbcfad7fc
 report_reader | SCRAM-SHA-256$
(2 rows)

DROP ROLE
```

Roles carried over from older versions may still have MD5 hashes. Setting their passwords again stores SCRAM hashes; then require `scram-sha-256` in `pg_hba.conf`. The rest of the connection rules:

- **Encrypt connections with TLS and verify the server's certificate** (`sslmode=verify-full` in libpq terms; each driver has its equivalent). Without verification, encryption does not stop an attacker who can impersonate the server.
- **Restrict who can connect from where** in `pg_hba.conf`, or with the cloud's network rules and firewalls: the database should accept connections only from the application's network, never from the internet. `trust` authentication, as used on this chapter's private test server, belongs only on a developer's machine.
- **Keep credentials out of code and repositories.** Read them from a secrets manager or the platform's secret store, use different credentials per application and environment, and rotate them. Managed services also offer authentication through the cloud's identity service, such as IAM database authentication on Amazon RDS and Microsoft Entra ID on Azure, which removes stored database passwords altogether.

### Data protection

- **Expose less.** Column privileges (`GRANT SELECT (item_code, description) ON items TO …`), views and row-level security limit what each role can read. Personal data, such as employees' names and phone numbers in a maintenance system, should be visible only to roles that need it.
- **Logs and backups contain data.** Statement logging can capture parameter values, and every backup contains everything. Protect them like the database itself, and keep them only as long as policy requires.
- **Record who changed what.** The audit trigger of Chapter 21 records changes in application tables; the `pgaudit` extension logs statements for auditors. Chapter 46 discusses audit trails as a business requirement.

## The same ideas in SQL Server, Oracle and MySQL — 🟡 P2

Every relational database solves the problems of this chapter. The concepts transfer; the commands, defaults and error codes differ:

| Idea | PostgreSQL | SQL Server | Oracle | MySQL (InnoDB) |
|---|---|---|---|---|
| Where old row versions live | In the table, until `VACUUM` removes them | In the version store (in `tempdb`, or in the database with accelerated database recovery), when row versioning is on | Undo segments | Undo logs, cleaned by purge threads |
| The actual plan of a query | `EXPLAIN (ANALYZE, BUFFERS)` | The actual execution plan; `SET STATISTICS IO ON` | `DBMS_XPLAN.DISPLAY_CURSOR` | `EXPLAIN ANALYZE` |
| The most expensive queries | `pg_stat_statements` | Query Store; `sys.dm_exec_query_stats` | `V$SQL`, `V$SQLSTATS` | `performance_schema`; the `sys` schema's statement views |
| Build an index without blocking writes | `CREATE INDEX CONCURRENTLY` | `WITH (ONLINE = ON)`, in editions that support it | `CREATE INDEX … ONLINE` | Online DDL (`ALGORITHM=INPLACE, LOCK=NONE`) |
| Claim queue rows | `FOR UPDATE SKIP LOCKED` | Table hints `READPAST, UPDLOCK, ROWLOCK` | `FOR UPDATE SKIP LOCKED` | `FOR UPDATE SKIP LOCKED` |
| Application-defined locks | `pg_advisory_xact_lock` and related functions | `sp_getapplock` | `DBMS_LOCK` | `GET_LOCK()` |
| Limit a lock wait | `lock_timeout` | `SET LOCK_TIMEOUT` (default: wait forever) | `FOR UPDATE WAIT n` or `NOWAIT`; `DDL_LOCK_TIMEOUT` | `innodb_lock_wait_timeout` for rows (50 s by default); `lock_wait_timeout` for metadata locks (one year by default) |
| Deadlock victim's error | SQLSTATE 40P01 | Error 1205 | ORA-00060 | Error 1213 |
| Serialization or update conflict | SQLSTATE 40001 | Error 3960 under `SNAPSHOT` isolation | ORA-08177 under `SERIALIZABLE` | None under Repeatable Read: `UPDATE` works on the latest committed row |

> **In the enterprise:** MySQL's default `lock_wait_timeout` means that an `ALTER TABLE` waiting for a metadata lock queues for up to a year, and every query on that table queues behind it: the lock queue of this chapter, with a different name ("Waiting for table metadata lock"). Set a short `lock_wait_timeout` in MySQL migrations, as you set `lock_timeout` in PostgreSQL. Several features in this table also depend on the product edition or on paid options. Check with your DBA or the licence owner before you rely on one.

## Common mistakes and a review checklist — 🔴 P1

| Mistake | What you see | Fix |
|---|---|---|
| Read a value, compute in code, write it back | Lost updates under load; totals that drift from the documents | A conditional `UPDATE`, `SELECT … FOR UPDATE`, or a version check |
| Catch an error inside a transaction and carry on | Changes silently missing: `COMMIT` reported `ROLLBACK` | Let errors reach the transaction helper; use a savepoint for expected failures |
| Call a slow service inside a transaction | Sessions idle in transaction; lock waits; bloat; crashes when a timeout ends the session | Call it before `BEGIN` or after `COMMIT`; use an outbox for messages |
| Lock rows in different orders | Deadlocks (40P01) under load | Sort the keys; lock with one `ORDER BY … FOR UPDATE`; retry 40P01 |
| Use Repeatable Read or Serializable without retries | Random 40001 errors reach users | A retry wrapper around the whole transaction |
| Run DDL without `lock_timeout` | The application stops behind a waiting `ALTER TABLE` | `lock_timeout` in every migration, with retries |
| `CREATE INDEX` without `CONCURRENTLY` on a busy table | Writes blocked for the whole build | `CREATE INDEX CONCURRENTLY`; then check for invalid indexes |
| Add a column with a volatile default, or change a type | A rewrite under `ACCESS EXCLUSIVE`: minutes of downtime | Nullable column, batched backfill; check `pg_relation_filenode` in staging |
| Rename or drop a column in one release | Old instances fail during the rolling deployment | Expand and contract |
| Pool without a connection timeout; clients not released | Requests hang; the process will not shut down | `connectionTimeoutMillis`; release in `finally`, or use helpers |
| `SET` on a pooled connection | Settings leak into other requests | `SET LOCAL` or `set_config(…, true)` |
| Connect the application as a superuser or the table owner | RLS bypassed; reserved slots used up; tables can be dropped | Separate owner, application and report roles |
| Read from a replica right after writing | Users do not see their own change | Read from the primary, or `WAIT FOR LSN` with a fallback |
| Delete old rows from a huge table | Long deletes, bloat, WAL bursts, replica lag | Partition by time and drop partitions |
| No timeouts at all | Runaway queries and abandoned transactions | `statement_timeout`, `lock_timeout` and `idle_in_transaction_session_timeout` on the role |

Before approving a change that touches the database, check that:

- each business operation that writes several rows runs in one transaction, and nothing inside it waits for the network.
- every read-modify-write uses one of the four patterns, and the pull request says which one and why.
- rows that are locked together are locked in a fixed order.
- retries cover only 40001 and 40P01, wrap the whole transaction, and the transaction has no side effects outside the database.
- new queries were checked with `EXPLAIN (ANALYZE, BUFFERS)` on production-sized data; their predicates are sargable; each new index names the queries it serves.
- migrations set `lock_timeout`; no unexpected rewrite (`pg_relation_filenode` in staging); indexes built `CONCURRENTLY` outside a transaction; constraints added `NOT VALID` and then validated; renames and drops done by expand and contract; backfills batched and restartable.
- pool sizes, multiplied by the instances at peak, fit within `max_connections`; the pool has a connection timeout; the role has statement, lock and idle-transaction timeouts.
- the application connects with a least-privilege role, over TLS, with credentials from a secrets store.
- reads that must be current go to the primary.

## Exercises

Exercises 3 and 6 involve code. Write it against a PostgreSQL server of your own and test it with concurrent requests: one connection cannot reveal these bugs. Their solutions were tested against the PostgreSQL 19 server used for this chapter.

1. **[Read, Medium]** The weekly report of movements by ABC class has become slow. This is the query:

```sql
EXPLAIN (ANALYZE, BUFFERS)
SELECT i.abc_class, sum(m.qty) AS net_qty
FROM stock_movements m
JOIN items i USING (item_code)
WHERE m.moved_at::date >= date '2026-12-11'
GROUP BY i.abc_class;
```

and this is its plan:

```text
                                      QUERY PLAN
---------------------------------------------------------------------------------------
 Finalize HashAggregate  (cost=19227.04..19229.54 rows=200 width=64)
     (actual time=21.636..21.650 rows=3.00 loops=1)
   Group Key: i.abc_class
   Batches: 1  Memory Usage: 280kB
   Buffers: shared hit=946 read=9760
   ->  Gather  (cost=18614.91..19189.60 rows=4992 width=64)
           (actual time=19.962..20.903 rows=6608.00 loops=1)
         Workers Planned: 2
         Workers Launched: 2
         Buffers: shared hit=946 read=9760
         ->  Hash Join  (cost=17614.91..17690.40 rows=2080 width=64)
                 (actual time=17.987..18.549 rows=2202.67 loops=3)
               Hash Cond: (m.item_code = i.item_code)
               Buffers: shared hit=946 read=9760
               ->  Partial HashAggregate  (cost=17254.44..17316.83 rows=4991 width=42)
                       (actual time=17.483..17.808 rows=2202.67 loops=3)
                     Group Key: m.item_code
                     Batches: 1  Memory Usage: 1041kB
                     Buffers: shared hit=550 read=9760
                     Worker 0:  Batches: 1  Memory Usage: 1041kB
                     Worker 1:  Batches: 1  Memory Usage: 1041kB
                     ->  Parallel Seq Scan on stock_movements m
                             (cost=0.00..16560.00 rows=138889 width=15)
                             (actual time=16.943..17.162 rows=2320.33 loops=3)
                           Filter: ((moved_at)::date >= '2026-12-11'::date)
                           Rows Removed by Filter: 331013
                           Buffers: shared hit=550 read=9760
               ->  Hash  (cost=233.54..233.54 rows=10154 width=42)
                       (actual time=0.495..0.495 rows=5000.00 loops=3)
                     Buckets: 16384  Batches: 1  Memory Usage: 343kB
                     Buffers: shared hit=396
                     ->  Seq Scan on items i  (cost=0.00..233.54 rows=10154 width=42)
                             (actual time=0.054..0.269 rows=5000.00 loops=3)
                           Buffers: shared hit=396
 Planning:
   Buffers: shared hit=19
 Planning Time: 0.115 ms
 Execution Time: 21.668 ms
(30 rows)
```

(a) Where does the time go, and how many rows were read to return the result? (b) An index on `stock_movements (moved_at)` exists. Why is it not used? Rewrite the condition so that it can be, without changing the result. (c) The planner expected 10,154 rows from `items`, which holds 5,000. Earlier in this chapter, every row of `items` was updated to fill the new `abc_class` column. Explain how that update caused the estimate, and give the command that corrects it.

2. **[Design, Medium]** The `work_orders` table (200,000 orders, of which the newest 1,000 are open) has a primary key on `wo_number` and the partial index `work_orders_open` on `(plant_code, due_date) WHERE status <> 'CLOSED'` from this chapter. For each query below, decide whether it needs a new index. If it does, write the `CREATE INDEX` statement; if not, say which existing index serves it, and why.

```sql
-- (a) open orders for an item, for the planner's item screen
SELECT wo_number, due_date, qty FROM work_orders
WHERE item_code = 'ITM-00042' AND status <> 'CLOSED';
-- (b) a work centre's orders due in a month, in due-date order
SELECT wo_number, item_code, due_date FROM work_orders
WHERE plant_code = 'NGP1' AND work_center = 'NGP1-WC3'
  AND due_date BETWEEN '2026-06-01' AND '2026-06-30'
ORDER BY due_date;
-- (c) released orders in a plant, for a dashboard tile
SELECT count(*) FROM work_orders WHERE plant_code = 'PUN1' AND status = 'RELEASED';
-- (d) one order by its number
SELECT * FROM work_orders WHERE wo_number = 699500;
```

3. **[Write, Hard]** A sales order has several lines, each reserving a quantity of an item in a plant. Using this chapter's `stock` and `reservations` tables, write `reserveOrder(pool, orderRef, lines)`, returning `{ status: 'reserved' }` or `{ status: 'insufficient', item }`. Requirements: (1) all lines are reserved, or none; (2) no item is ever reserved beyond what is on hand, however many orders run at once; (3) two orders that share items never deadlock, whatever the order of their lines; (4) an item that appears twice in one order is reserved once, with the total quantity. Write tests that run 60 random orders concurrently and then check that every order is complete or absent and that `stock.reserved` matches the reservations. Then write a test showing that a version which processes lines in the order given can deadlock.

4. **[Debug, Medium]** Order reservations fail a few times a day with "deadlock detected". The server log of one occurrence:

```text
2026-12-19 15:58:16.935 IST [30449] LOG:  process 30449 detected deadlock while waiting for
    ShareLock on transaction 3801 after 1002.087 ms
2026-12-19 15:58:16.935 IST [30449] DETAIL:  Process holding the lock: 30446. Wait queue: .
2026-12-19 15:58:16.935 IST [30449] CONTEXT:  waiting for ShareLock on transaction 3801
    while updating tuple (0,2) in relation "stock"
2026-12-19 15:58:16.935 IST [30449] STATEMENT:  UPDATE stock SET reserved = reserved + $3
                WHERE plant_code = $1 AND item_code = $2 AND on_hand - reserved >= $3
2026-12-19 15:58:16.935 IST [30446] LOG:  process 30446 still waiting for ShareLock on
    transaction 3800 after 1002.095 ms
2026-12-19 15:58:16.935 IST [30446] DETAIL:  Process holding the lock: 30449. Wait queue: 30446.
2026-12-19 15:58:16.935 IST [30446] CONTEXT:  waiting for ShareLock on transaction 3800
    while updating tuple (0,1) in relation "stock"
2026-12-19 15:58:16.935 IST [30446] STATEMENT:  UPDATE stock SET reserved = reserved + $3
                WHERE plant_code = $1 AND item_code = $2 AND on_hand - reserved >= $3
2026-12-19 15:58:16.935 IST [30449] ERROR:  deadlock detected
2026-12-19 15:58:16.935 IST [30449] DETAIL:  Process 30449 waits for ShareLock on transaction
    3801; blocked by process 30446.
    Process 30446 waits for ShareLock on transaction 3800; blocked by process 30449.
    Process 30449: UPDATE stock SET reserved = reserved + $3
                WHERE plant_code = $1 AND item_code = $2 AND on_hand - reserved >= $3
    Process 30446: UPDATE stock SET reserved = reserved + $3
                WHERE plant_code = $1 AND item_code = $2 AND on_hand - reserved >= $3
2026-12-19 15:58:16.935 IST [30449] HINT:  See server log for query details.
2026-12-19 15:58:16.935 IST [30449] CONTEXT:  while updating tuple (0,2) in relation "stock"
2026-12-19 15:58:16.935 IST [30449] STATEMENT:  UPDATE stock SET reserved = reserved + $3
                WHERE plant_code = $1 AND item_code = $2 AND on_hand - reserved >= $3
2026-12-19 15:58:16.935 IST [30446] LOG:  process 30446 acquired ShareLock on transaction 3800
    after 1002.440 ms
```

(a) Tell the story of the deadlock: which processes, which rows, who waited for whom, and how it ended. (b) What in the application code makes this possible? (c) Give two changes: one that prevents it, and one that makes the remaining cases harmless.

5. **[Design, Hard]** The `items` table's column `uom` must be renamed to `unit_of_measure`. The application runs on several instances with rolling deployments, so during each deployment the old and the new release write to the database at the same time, and every step must allow rolling back to the previous release. (a) List the releases and migrations, in order. (b) Write the SQL of each migration, including how the two columns are kept in sync while both releases run. (c) Show that rows written by either release end up with both columns correct. (d) Say when the old column may finally be dropped.

6. **[Write, Medium]** Write `withRetryingTransaction(pool, work, options)` on top of this chapter's `withTransaction`. It runs `work` in a transaction at the requested isolation level. When the transaction fails with 40001 or 40P01, it runs the whole of `work` again, up to `maxAttempts` (4 by default), after a random delay whose limit doubles with every attempt. Any other error, or the last failure, reaches the caller. Test it with (a) two Serializable transactions that would cause write skew in the on-call table, (b) two transactions that deadlock, (c) an error that must not be retried, and (d) a failure that persists. Then explain why `work` must not send an e-mail.

7. **[Incident, Medium]** At 14:05 on a Saturday, during a planned release, the inventory API stops answering, and its health checks fail. The on-call engineer runs the monitoring query from this chapter and sees this (`A` is a support engineer's `psql` session, `B` the release's migration, `C` one of hundreds of API requests):

```text
 session |        state        | wait_type | blocked_by |               query
---------+---------------------+-----------+------------+------------------------------------
 A       | idle in transaction | Client    |            | SELECT description FROM items WHER
 B       | active              | Lock      | A          | ALTER TABLE items ADD COLUMN hazma
 C       | active              | Lock      | B          | SELECT description FROM items WHER
(3 rows)
```

(a) Explain why the API has stopped although nobody has written to `items`. (b) What do you do in the next minute, and in what order? Write the SQL. (c) What do you do afterwards, so that this cannot happen again?

8. **[Design, Medium]** A new monitoring system will store machine readings: 2,000 sensors, each sending a value and a quality code every 10 seconds. Raw readings are kept for 90 days; hourly averages for five years. The queries are: one sensor's readings over a period, for trend charts; the latest reading of every sensor, for the live dashboard; and the hourly averages, computed once per hour. (a) How many rows arrive per day? Estimate the storage for 90 days, using the measurement in the solution's first step or one of your own. (b) Design the table: columns, partitioning, keys and indexes. (c) How are old readings removed, and new partitions created? (d) How do you serve the dashboard's "latest reading" query and the hourly averages?

<!-- SOLUTIONS -->

### Exercise 1 — The slow ABC report

(a) Almost all of the 21.7 ms goes to the `Parallel Seq Scan` of `stock_movements`, which finishes after about 17 ms. Three processes, the leader and two workers, each read about a third of the table: 331,013 rows removed and 2,320 kept per process, so about a million rows read to keep 6,961. The buffers line shows 10,310 pages touched, 9,760 of them read from outside PostgreSQL's cache. The join and the aggregation take the remaining few milliseconds.

(b) The condition applies a cast to the column, `moved_at::date`. The index holds `moved_at` values, not dates, so the planner cannot use it (the sargability rule from earlier in this chapter). In the session's time zone, a movement's date is on or after 11 December exactly when its timestamp is at or after midnight on 11 December, so this condition returns the same rows:

```sql
EXPLAIN (ANALYZE, BUFFERS, COSTS OFF)
SELECT i.abc_class, sum(m.qty) AS net_qty
FROM stock_movements m
JOIN items i USING (item_code)
WHERE m.moved_at >= timestamptz '2026-12-11 00:00'
GROUP BY i.abc_class;
```

```text
                                          QUERY PLAN
-----------------------------------------------------------------------------------------------
 HashAggregate (actual time=1.699..1.700 rows=3.00 loops=1)
   Group Key: i.abc_class
   Batches: 1  Memory Usage: 32kB
   Buffers: shared hit=208 read=19
   ->  Hash Join (actual time=0.401..1.273 rows=6961.00 loops=1)
         Hash Cond: (m.item_code = i.item_code)
         Buffers: shared hit=208 read=19
         ->  Index Scan using stock_movements_moved_at on stock_movements m
                 (actual time=0.007..0.343 rows=6961.00 loops=1)
               Index Cond: (moved_at >= '2026-12-11 00:00:00+05:30'::timestamp with time zone)
               Index Searches: 1
               Buffers: shared hit=76 read=19
         ->  Hash (actual time=0.391..0.391 rows=5000.00 loops=1)
               Buckets: 16384  Batches: 1  Memory Usage: 343kB
               Buffers: shared hit=132
               ->  Seq Scan on items i (actual time=0.016..0.209 rows=5000.00 loops=1)
                     Buffers: shared hit=132
 Planning:
   Buffers: shared hit=22
 Planning Time: 0.095 ms
 Execution Time: 1.712 ms
(20 rows)
```

An index scan reads the 6,961 recent rows, and the query takes 1.7 ms instead of 21.7. The equivalence depends on the time zone: `::date` uses the session's time zone, which is `Asia/Kolkata` on this server. If sessions might use another time zone, write the zone into the boundary, as in `timestamptz '2026-12-11 00:00 Asia/Kolkata'`.

(c) PostgreSQL stores two numbers about each table: the row count and the page count measured by the last `VACUUM` or `ANALYZE`. When it plans a query, it does not trust the stored row count blindly. It multiplies the stored rows per page by the table's current number of pages. Updating every row of `items` wrote a new version of each row, so the table had about twice as many pages, with half of them full of dead versions. The planner assumed the new pages were as full of live rows as the old ones and expected about twice as many rows. On this chapter's server, the same experiment on a fresh table updated 5,000 rows and the estimate rose to 9,821; after `ANALYZE` it returned to 5,000. The fix is `ANALYZE items;` (and `VACUUM ANALYZE items;` to reclaim the dead versions too). Autovacuum would have done both soon, but a script that changes many rows should run `ANALYZE` itself before the next queries depend on it.

### Exercise 2 — Indexes for four queries

Two new indexes are needed, for (a) and (b):

```sql
CREATE INDEX work_orders_open_item ON work_orders (item_code) WHERE status <> 'CLOSED';
CREATE INDEX work_orders_wc_due ON work_orders (plant_code, work_center, due_date);
```

(a) The query asks for open orders of one item. A partial index on `item_code` for open orders contains only the 1,000 open orders, so it stays tiny however many orders are closed:

```text
                      QUERY PLAN
-------------------------------------------------------
 Index Scan using work_orders_open_item on work_orders
   Index Cond: (item_code = 'ITM-00042'::text)
(2 rows)
```

(b) Two equality conditions and one range, with the result sorted by the range column. Equality columns come first and the range column last, so the matching entries are adjacent and already in due-date order: no sort step.

```text
                                    QUERY PLAN
----------------------------------------------------------------------------------
 Index Scan using work_orders_wc_due on work_orders
   Index Cond: ((plant_code = 'NGP1'::text) AND (work_center = 'NGP1-WC3'::text)
       AND (due_date >= '2026-06-01'::date) AND (due_date <= '2026-06-30'::date))
(2 rows)
```

Since every work centre belongs to one plant, `(work_center, due_date)` would serve equally well; including `plant_code` costs a little space and keeps the index useful if work centre codes are ever reused across plants.

(c) No new index. `status = 'RELEASED'` implies `status <> 'CLOSED'`, and PostgreSQL can prove that, so the existing partial index `work_orders_open` qualifies. It finds the plant's open orders, and a filter keeps the released ones. With 1,000 open orders in all, that is a few hundred entries at most:

```text
                       QUERY PLAN
--------------------------------------------------------
 Aggregate
   ->  Index Scan using work_orders_open on work_orders
         Index Cond: (plant_code = 'PUN1'::text)
         Filter: (status = 'RELEASED'::text)
(4 rows)
```

(d) No new index: the primary key serves it.

```text
                    QUERY PLAN
--------------------------------------------------
 Index Scan using work_orders_pkey on work_orders
   Index Cond: (wo_number = 699500)
(2 rows)
```

The habit behind (c) and (d) matters as much as the indexes: before adding an index, check whether an existing one already serves the query, because every index slows every write.

### Exercise 3 — All lines or none

```ts
// src/exercises/reserveOrder.ts: Exercise 3, all lines of an order or none
import type pg from 'pg';
import { withTransaction } from '../db.js';

export interface OrderLine { plant: string; item: string; qty: number }
export type OrderResult = { status: 'reserved' } | { status: 'insufficient'; item: string };

class Shortage extends Error {
  readonly item: string;
  constructor(item: string) {
    super(`not enough ${item}`);
    this.item = item;
  }
}

/** One line per (plant, item), in one fixed order that every caller uses. */
function normalise(lines: readonly OrderLine[]): OrderLine[] {
  const merged = new Map<string, OrderLine>();
  for (const l of lines) {
    const key = `${l.plant}\u0000${l.item}`;
    const seen = merged.get(key);
    merged.set(key, { ...l, qty: (seen?.qty ?? 0) + l.qty });
  }
  // Plain code-unit comparison: the order only has to be the same for every caller.
  return [...merged.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([, line]) => line);
}

export async function reserveOrder(
  pool: pg.Pool, orderRef: string, lines: readonly OrderLine[],
): Promise<OrderResult> {
  try {
    await withTransaction(pool, async (tx) => {
      for (const line of normalise(lines)) {
        const updated = await tx.query(
          `UPDATE stock SET reserved = reserved + $3
            WHERE plant_code = $1 AND item_code = $2 AND on_hand - reserved >= $3`,
          [line.plant, line.item, line.qty]);
        if (updated.rowCount === 0) throw new Shortage(line.item);   // rolls back every line
        await tx.query(
          `INSERT INTO reservations (order_ref, plant_code, item_code, qty)
           VALUES ($1, $2, $3, $4)`, [orderRef, line.plant, line.item, line.qty]);
      }
    });
    return { status: 'reserved' };
  } catch (err) {
    if (err instanceof Shortage) return { status: 'insufficient', item: err.item };
    throw err;
  }
}

/** The first draft: lines in the order the customer typed them. */
export async function reserveOrderUnsorted(
  pool: pg.Pool, orderRef: string, lines: readonly OrderLine[],
  afterFirstLine: () => Promise<void> = async () => {},
): Promise<OrderResult> {
  try {
    await withTransaction(pool, async (tx) => {
      for (const [i, line] of lines.entries()) {
        const updated = await tx.query(
          `UPDATE stock SET reserved = reserved + $3
            WHERE plant_code = $1 AND item_code = $2 AND on_hand - reserved >= $3`,
          [line.plant, line.item, line.qty]);
        if (updated.rowCount === 0) throw new Shortage(line.item);
        if (i === 0) await afterFirstLine();
      }
    });
    return { status: 'reserved' };
  } catch (err) {
    if (err instanceof Shortage) return { status: 'insufficient', item: err.item };
    throw err;
  }
}
```

- **All or none**: all lines run in one transaction. A line that cannot be reserved throws `Shortage`, and `withTransaction` rolls back every line reserved before it. Catching `Shortage` outside the transaction turns it into a result.
- **Never too much**: each line is one conditional `UPDATE` (Pattern 1). Its `WHERE` clause re-checks availability against the latest committed row after any wait.
- **No deadlocks between orders**: `normalise` sorts the lines by plant and item, so every order locks the rows it shares with another order in the same sequence. Which order does not matter, only that all callers use the same one.
- **Repeated items** are merged into one line with the total quantity, which also prevents an order from waiting for a row lock it already holds.

An equally valid design locks all of the order's rows first with one `SELECT … WHERE (plant_code, item_code) IN (…) ORDER BY plant_code, item_code FOR UPDATE` (Pattern 2), checks every line in code, and then updates. It needs more code but reports every short item at once rather than the first one.

```ts
// test/exercises/reserveOrder.test.ts
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import {
  reserveOrder, reserveOrderUnsorted, type OrderLine,
} from '../../src/exercises/reserveOrder.js';
import { barrier, testPool } from '../helpers.js';

const pool = testPool({ max: 10 });
afterAll(() => pool.end());
const ITEMS = ['BOLT-M10', 'NUT-M10', 'WASHER-10', 'GSK-40', 'PUMP-SEAL'];

beforeEach(async () => {
  await pool.query('TRUNCATE reservations, stock RESTART IDENTITY');
  await pool.query(
    `INSERT INTO stock SELECT 'NGP1', item, 60, 0 FROM unnest($1::text[]) AS item`, [ITEMS]);
});

/** A small deterministic random generator, so that a failure can be reproduced. */
function random(seed: number) {
  return () => ((seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648) / 2_147_483_648);
}

describe('reserveOrder', () => {
  it('keeps every order all-or-nothing and stock consistent, without deadlocks', async () => {
    const rnd = random(42);
    const orders = Array.from({ length: 60 }, (_, n) => {
      const items = [...ITEMS].sort(() => rnd() - 0.5).slice(0, 3);   // any order
      const lines: OrderLine[] = items.map((item) => ({
        plant: 'NGP1', item, qty: 2 + Math.floor(rnd() * 5) }));
      return { ref: `SO-${n}`, lines };
    });
    const results = await Promise.all(orders.map((o) => reserveOrder(pool, o.ref, o.lines)));

    expect(results.some((r) => r.status === 'reserved')).toBe(true);
    expect(results.some((r) => r.status === 'insufficient')).toBe(true);
    const { rows } = await pool.query<{ order_ref: string; lines: number }>(
      'SELECT order_ref, count(*)::int AS lines FROM reservations GROUP BY order_ref');
    const reserved = orders.filter((_, i) => results[i]?.status === 'reserved')
      .map((o) => o.ref);
    expect(rows.map((r) => r.order_ref).sort()).toEqual([...reserved].sort());
    expect(rows.every((r) => r.lines === 3)).toBe(true);            // never a partial order

    const check = await pool.query(
      `SELECT s.item_code FROM stock s
         LEFT JOIN (SELECT item_code, sum(qty) AS qty FROM reservations GROUP BY item_code) r
           USING (item_code)
        WHERE s.reserved <> coalesce(r.qty, 0) OR s.reserved > s.on_hand`);
    expect(check.rows).toEqual([]);
  });

  it('merges repeated items into one line', async () => {
    const lines: OrderLine[] = [
      { plant: 'NGP1', item: 'GSK-40', qty: 30 }, { plant: 'NGP1', item: 'GSK-40', qty: 31 },
    ];
    expect(await reserveOrder(pool, 'SO-1', lines))
      .toEqual({ status: 'insufficient', item: 'GSK-40' });          // 61 > 60 on hand
  });
});

describe('reserveOrderUnsorted', () => {
  it('deadlocks when two orders lock the same rows in opposite orders', async () => {
    const bothHaveOneRow = barrier(2);
    const line = (item: string): OrderLine => ({ plant: 'NGP1', item, qty: 1 });
    const outcomes = await Promise.allSettled([
      reserveOrderUnsorted(pool, 'SO-1', [line('BOLT-M10'), line('NUT-M10')], bothHaveOneRow),
      reserveOrderUnsorted(pool, 'SO-2', [line('NUT-M10'), line('BOLT-M10')], bothHaveOneRow),
    ]);
    const failed = outcomes.filter((o) => o.status === 'rejected');
    expect(failed).toHaveLength(1);
    expect(failed[0]).toMatchObject({
      reason: { code: '40P01', message: 'deadlock detected' },
    });
  });
});
```

The random generator is seeded, so a failure can be reproduced. The first test checks the invariants rather than particular results: whichever orders won, every order is complete or absent, and `stock.reserved` equals the sum of the reservations. The deadlock test uses a barrier so that both transactions hold their first row before asking for the second.

Sorting prevents deadlocks between calls of `reserveOrder`, but other code that locks `stock` rows in another order, such as a goods issue, can still deadlock with it. Exercise 6's retry makes those rare cases harmless.

### Exercise 4 — Reading a deadlock log

(a) Process 30449, in transaction 3800, had updated the `stock` row at tuple (0,1) and was waiting to update the row at (0,2). Process 30446, in transaction 3801, had updated (0,2) and was waiting for (0,1). Each waited for the other's transaction to end (`ShareLock on transaction 3801` and `3800`). After waiting for `deadlock_timeout`, 1 second, process 30449 ran the deadlock check, found the cycle, and cancelled its own statement with "deadlock detected". Its transaction rolled back, which released (0,1), and process 30446 acquired the lock it had waited for after 1002 ms and continued.

The log shows the statements but not their parameters, so it does not say which items were involved. Setting `log_parameter_max_length_on_error`, for example to 64, makes PostgreSQL add the parameter values to the log of a failed statement (`CONTEXT: unnamed portal with parameters: $1 = …`). Check first that the parameters contain nothing confidential.

(b) Both statements are the same parameterized reservation `UPDATE`, so the cycle comes from two transactions that each reserve the same two items, taking them in opposite orders: two orders that share two items, with their lines entered in opposite orders. The code processes order lines in the sequence the user entered them. This is `reserveOrderUnsorted` from Exercise 3, and its test reproduces this exact log.

(c) Prevention: process the lines in a fixed order (sort by plant and item), as `reserveOrder` does. Harmlessness: treat 40P01 as retryable and run the whole transaction again (Exercise 6). With both, users never see a deadlock error, and the retry counter in the logs shows whether a new code path has started locking in another order.

### Exercise 5 — Renaming a column without downtime

(a) Five steps over at least three releases:

| Step | Release running | Database change |
|---|---|---|
| 1. Expand | Old (uses `uom`) | Add `unit_of_measure`; a trigger keeps the two columns in sync |
| 2. Backfill | Old | Copy `uom` into `unit_of_measure` in batches; then add `NOT NULL` without a long lock |
| 3. Switch | Old and new during the rolling deployment, then new | None: the new release reads and writes `unit_of_measure`; the trigger keeps `uom` filled for a rollback |
| 4. Wait | New | None, until the rollback window has passed |
| 5. Contract | Newer, which no longer mentions `uom` | Drop the trigger, its function and `uom` |

(b) Step 1. Each migration sets a lock timeout:

```sql
SET lock_timeout = '2s';
ALTER TABLE items ADD COLUMN unit_of_measure text;
CREATE FUNCTION items_sync_uom() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.unit_of_measure := coalesce(NEW.unit_of_measure, NEW.uom);
    NEW.uom := coalesce(NEW.uom, NEW.unit_of_measure);
  ELSIF NEW.uom IS DISTINCT FROM OLD.uom THEN                  -- written by the old release
    NEW.unit_of_measure := NEW.uom;
  ELSIF NEW.unit_of_measure IS DISTINCT FROM OLD.unit_of_measure THEN   -- by the new one
    NEW.uom := NEW.unit_of_measure;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER items_sync_uom BEFORE INSERT OR UPDATE ON items
FOR EACH ROW EXECUTE FUNCTION items_sync_uom();
```

```text
SET
ALTER TABLE
CREATE FUNCTION
CREATE TRIGGER
```

The trigger handles both writers. On `INSERT`, it copies whichever column was supplied to the other. On `UPDATE`, it compares old and new values to tell which column the writer changed, and copies it to the other. Step 2, the backfill in batches of 2,000 rows, each committed, followed by the constraint:

```sql
DO $$
DECLARE n int;
BEGIN
  LOOP
    UPDATE items SET unit_of_measure = uom
    WHERE item_code IN (SELECT item_code FROM items WHERE unit_of_measure IS NULL
                        ORDER BY item_code LIMIT 2000);
    GET DIAGNOSTICS n = ROW_COUNT;
    RAISE NOTICE 'backfilled % rows', n;
    EXIT WHEN n = 0;
    COMMIT;
  END LOOP;
END $$;
ALTER TABLE items ADD CONSTRAINT items_unit_of_measure_not_null
  NOT NULL unit_of_measure NOT VALID;
ALTER TABLE items VALIDATE CONSTRAINT items_unit_of_measure_not_null;
```

```text
NOTICE:  backfilled 2000 rows
NOTICE:  backfilled 2000 rows
NOTICE:  backfilled 1000 rows
NOTICE:  backfilled 0 rows
DO
ALTER TABLE
ALTER TABLE
```

(c) Rows written by both releases, through both kinds of statement:

```sql
INSERT INTO items (item_code, description, uom, standard_cost, abc_class)
VALUES ('ITM-90001', 'Written by the old release', 'EA', 1.50, 'C');
INSERT INTO items (item_code, description, unit_of_measure, standard_cost, abc_class)
VALUES ('ITM-90002', 'Written by the new release', 'KG', 2.25, 'C');
UPDATE items SET uom = 'M' WHERE item_code = 'ITM-90001';
UPDATE items SET unit_of_measure = 'L' WHERE item_code = 'ITM-90002';
SELECT item_code, uom, unit_of_measure FROM items
WHERE item_code IN ('ITM-00001', 'ITM-90001', 'ITM-90002') ORDER BY item_code;
```

```text
INSERT 0 1
INSERT 0 1
UPDATE 1
UPDATE 1
 item_code | uom | unit_of_measure
-----------+-----+-----------------
 ITM-00001 | M   | M
 ITM-90001 | M   | M
 ITM-90002 | L   | L
(3 rows)
```

The old release inserted and updated `uom`, and the new release `unit_of_measure`; in every row both columns agree, and `ITM-00001` shows the backfilled data.

(d) Only when no instance of the old release can run again: after the new release is fully deployed and the rollback window has passed, and after every other reader of `items`, such as reports, ERP interfaces and ad-hoc queries, has moved to the new name. Then the contract step:

```sql
SET lock_timeout = '2s';
DROP TRIGGER items_sync_uom ON items;
DROP FUNCTION items_sync_uom();
ALTER TABLE items DROP COLUMN uom;
```

```text
SET
DROP TRIGGER
DROP FUNCTION
ALTER TABLE
```

The old `uom` column still had its `NOT NULL` constraint until it was dropped, which is one more reason the trigger must keep it filled while the old release could still be running.

### Exercise 6 — A retry wrapper

```ts
// src/exercises/retry.ts: Exercise 6, run a transaction again when PostgreSQL asks you to
import type pg from 'pg';
import { withTransaction, type Isolation } from '../db.js';

export interface RetryOptions {
  isolation?: Isolation;
  maxAttempts?: number;      // including the first attempt (default 4)
  baseDelayMs?: number;      // the backoff limit before the 2nd attempt; doubles after that
}

// 40001 serialization_failure and 40P01 deadlock_detected: the database has already rolled
// the transaction back, and running all of it again is the documented remedy.
const RETRYABLE = new Set(['40001', '40P01']);

export function isRetryable(err: unknown): boolean {
  if (typeof err !== 'object' || err === null) return false;
  const { code } = err as { code?: unknown };
  return typeof code === 'string' && RETRYABLE.has(code);
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * `work` may run more than once, so it must only touch the database through `tx`: no HTTP
 * calls, e-mails or messages inside it. Do those after the transaction has committed.
 */
export async function withRetryingTransaction<T>(
  pool: pg.Pool, work: (tx: pg.PoolClient, attempt: number) => Promise<T>,
  options: RetryOptions = {},
): Promise<T> {
  const { isolation = 'READ COMMITTED', maxAttempts = 4, baseDelayMs = 25 } = options;
  for (let attempt = 1; ; attempt++) {
    try {
      return await withTransaction(pool, (tx) => work(tx, attempt), isolation);
    } catch (err) {
      if (!isRetryable(err) || attempt >= maxAttempts) throw err;
      // Full jitter: a random wait up to a limit that doubles, so that the transactions
      // that just collided do not collide again in step.
      await sleep(Math.random() * baseDelayMs * 2 ** (attempt - 1));
    }
  }
}
```

The tests:

```ts
// test/exercises/retry.test.ts
import { afterAll, beforeEach, expect, it } from 'vitest';
import { withRetryingTransaction } from '../../src/exercises/retry.js';
import { barrier, testPool } from '../helpers.js';

const pool = testPool({ max: 10 });
afterAll(() => pool.end());

beforeEach(async () => {
  await pool.query('TRUNCATE on_call, stock, reservations');
  await pool.query(`INSERT INTO on_call VALUES ('2026-12-24', 'Asha', true),
                                               ('2026-12-24', 'Ravi', true)`);
  await pool.query(`INSERT INTO stock VALUES ('NGP1', 'BOLT-M10', 100, 0),
                                             ('NGP1', 'NUT-M10', 100, 0)`);
});

it('retries a serialization failure, and the retry sees the other commit', async () => {
  let attempts = 0;
  const bothCounted = barrier(2);
  // "I may go off duty if someone else is still on duty": a write-skew check.
  const goOffDuty = (technician: string) =>
    withRetryingTransaction(pool, async (tx, attempt) => {
      attempts += 1;
      const { rows } = await tx.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM on_call WHERE shift_date = '2026-12-24' AND on_duty`);
      if (attempt === 1) await bothCounted();        // make the two first attempts overlap
      if ((rows[0]?.n ?? 0) < 2) return 'refused: last technician on duty';
      await tx.query(`UPDATE on_call SET on_duty = false
                       WHERE shift_date = '2026-12-24' AND technician = $1`, [technician]);
      return 'off duty';
    }, { isolation: 'SERIALIZABLE' });

  const results = await Promise.all([goOffDuty('Asha'), goOffDuty('Ravi')]);
  expect([...results].sort()).toEqual(['off duty', 'refused: last technician on duty']);
  expect(attempts).toBe(3);                          // two first attempts and one retry
  const { rows } = await pool.query(`SELECT count(*)::int AS n FROM on_call WHERE on_duty`);
  expect(rows).toEqual([{ n: 1 }]);
});

it('retries the victim of a deadlock', async () => {
  let attempts = 0;
  const bothHaveOne = barrier(2);
  const transfer = (first: string, second: string) =>
    withRetryingTransaction(pool, async (tx, attempt) => {
      attempts += 1;
      const take = `UPDATE stock SET on_hand = on_hand - 1 WHERE item_code = $1`;
      await tx.query(take, [first]);
      if (attempt === 1) await bothHaveOne();
      await tx.query(take, [second]);
    });
  await Promise.all([transfer('BOLT-M10', 'NUT-M10'), transfer('NUT-M10', 'BOLT-M10')]);
  expect(attempts).toBe(3);
  const { rows } = await pool.query('SELECT item_code, on_hand FROM stock ORDER BY item_code');
  expect(rows).toEqual([
    { item_code: 'BOLT-M10', on_hand: '98.000' }, { item_code: 'NUT-M10', on_hand: '98.000' },
  ]);
});

it('does not retry other errors', async () => {
  let attempts = 0;
  await expect(withRetryingTransaction(pool, async (tx) => {
    attempts += 1;
    await tx.query(`UPDATE stock SET on_hand = -1 WHERE item_code = 'BOLT-M10'`);
  })).rejects.toMatchObject({ code: '23514' });      // check_violation
  expect(attempts).toBe(1);
});

it('gives up after maxAttempts and reports the last error', async () => {
  let attempts = 0;
  await expect(withRetryingTransaction(pool, async () => {
    attempts += 1;
    throw Object.assign(new Error('could not serialize access'), { code: '40001' });
  }, { maxAttempts: 3, baseDelayMs: 1 })).rejects.toMatchObject({ code: '40001' });
  expect(attempts).toBe(3);
});
```

- **Write skew**: both transactions counted two technicians on duty, because the barrier made their first attempts overlap. Serializable aborted one of them with 40001. Its retry counted again, found only one technician on duty, and refused. Three attempts in all, and exactly one technician went off duty.
- **Deadlock**: one transaction was chosen as the victim and retried, and both transfers completed.
- **Other errors**: the check violation (23514) reached the caller after one attempt. Retrying it could never succeed.
- **Persistent failure**: after `maxAttempts`, the last error reaches the caller, so a real problem is not hidden.

`work` must not send an e-mail because it may run several times: two attempts mean two e-mails, and a transaction that finally fails would still have sent one about a change that never happened. Collect the side effects during the transaction, and perform them after `COMMIT`, or write them to an outbox table in the same transaction (Chapter 20) so that they happen exactly when the transaction commits.

### Exercise 7 — The Saturday lock queue

(a) `A` has an open transaction that read from `items` and is now idle, holding an `ACCESS SHARE` lock. `B`, the migration, needs `ACCESS EXCLUSIVE` to add a column and waits for `A`. `C`, and every other request that touches `items`, asks for a lock that conflicts with `B`'s request, so it queues behind `B`, even though it does not conflict with `A`. Nothing is writing to `items`; everything is waiting.

(b) In the next minute, in this order:

1. **Cancel the migration**, `B`, which empties the queue at once and harms nothing, since its transaction rolls back cleanly. Cancel it by process ID (add `pid` to the monitoring query), or, as here, by its application name and the fact that it is waiting for a lock:

```sql
SELECT pg_cancel_backend(pid) FROM pg_stat_activity
WHERE application_name = 'B' AND wait_event_type = 'Lock';
```

2. **Confirm** that the API recovers: health checks pass and sessions stop waiting for locks.
3. **Find out what `A` is** before killing it. It may be someone's half-finished data correction:

```sql
SELECT pid, usename, application_name, client_addr, now() - xact_start AS open_for,
       state, left(query, 60) AS last_statement
FROM pg_stat_activity
WHERE state LIKE 'idle in transaction%'
ORDER BY xact_start;
```

If the owner cannot be reached, or the session was abandoned, end it with `SELECT pg_terminate_backend(pid)`, which rolls back its transaction. Then run the migration again.

(c) Afterwards:

- Every migration sets `lock_timeout`, and the pipeline retries it, so a blocked migration fails in seconds without stopping anything.
- Set `idle_in_transaction_session_timeout` for people's accounts and for the application, so that forgotten transactions end by themselves.
- Run support sessions in autocommit mode, as `psql` does by default, or read-only. Never leave a transaction open in a console.
- Alert on transactions open longer than a few minutes and on sessions waiting for locks longer than a few seconds. With `log_lock_waits`, on by default in PostgreSQL 19, the server log records the waits for the post-incident review.

### Exercise 8 — Machine readings

(a) Each sensor sends 6 readings a minute, so 8,640 a day; 2,000 sensors send **17,280,000 rows a day**, about 200 per second. A million rows of this shape, measured on this chapter's server:

```sql
CREATE TABLE readings_sample (
  sensor_id integer          NOT NULL,
  read_at   timestamptz      NOT NULL,
  value     double precision NOT NULL,
  quality   smallint         NOT NULL
);
INSERT INTO readings_sample
SELECT 1 + i % 2000, timestamptz '2026-12-18 00:00' + (i / 2000) * interval '10 seconds',
       round((random() * 100)::numeric, 2), 192
FROM generate_series(0, 999999) AS i;
ALTER TABLE readings_sample ADD PRIMARY KEY (sensor_id, read_at);
CREATE INDEX readings_sample_brin ON readings_sample USING brin (read_at);
VACUUM ANALYZE readings_sample;
SELECT pg_size_pretty(pg_table_size('readings_sample')) AS heap,
       pg_size_pretty(pg_relation_size('readings_sample_pkey')) AS primary_key,
       pg_size_pretty(pg_relation_size('readings_sample_brin')) AS brin,
       round(pg_table_size('readings_sample') / 1e6) AS heap_bytes_per_row,
       round(pg_relation_size('readings_sample_pkey') / 1e6) AS pk_bytes_per_row;
DROP TABLE readings_sample;
```

```text
CREATE TABLE
INSERT 0 1000000
ALTER TABLE
CREATE INDEX
VACUUM
 heap  | primary_key | brin  | heap_bytes_per_row | pk_bytes_per_row
-------+-------------+-------+--------------------+------------------
 57 MB | 30 MB       | 24 kB |                 60 |               32
(1 row)

DROP TABLE
```

The heap takes 60 bytes per row and the primary key 32, so a day takes about 1.0 GB of heap and 0.55 GB of index, roughly **1.6 GB a day and 140 GB for 90 days**, before WAL and backups. Column order matters: PostgreSQL aligns an 8-byte value to a multiple of 8 bytes, so a 4-byte `integer` followed by a `timestamptz` wastes 4 bytes of padding. With the 8-byte columns first:

```text
CREATE TABLE
CREATE TABLE
INSERT 0 1000000
INSERT 0 1000000
VACUUM
 table_name | heap  | bytes_per_row
------------+-------+---------------
 readings_a | 57 MB |            60
 readings_b | 50 MB |            52
(2 rows)

DROP TABLE
```

52 bytes instead of 60: 13% less, about 12 GB over 90 days, for no change in meaning.

(b) The design:

```sql
CREATE TABLE readings (
  read_at   timestamptz      NOT NULL,
  value     double precision NOT NULL,
  sensor_id integer          NOT NULL,
  quality   smallint         NOT NULL,
  PRIMARY KEY (sensor_id, read_at)
) PARTITION BY RANGE (read_at);

CREATE TABLE readings_2026_12_19 PARTITION OF readings
  FOR VALUES FROM ('2026-12-19 00:00+05:30') TO ('2026-12-20 00:00+05:30');
CREATE INDEX readings_read_at ON readings USING brin (read_at);
```

- **Daily partitions** by `read_at`: about 1.6 GB each, and 90 of them, plus a few created in advance. Retention is then accurate to a day. Monthly partitions would keep up to four months of data to honour a 90-day rule.
- **The primary key `(sensor_id, read_at)`** includes the partition key, as PostgreSQL requires. It serves the trend chart, one sensor over a period, with an index range scan in each partition the period covers. It also rejects duplicates when a gateway resends readings after a network outage: insert with `ON CONFLICT DO NOTHING`.
- **A BRIN index on `read_at`** costs kilobytes per partition and serves time-range queries across all sensors, because readings arrive in time order. A B-tree on `read_at` would take about 21 bytes per row, as the index on `stock_movements (moved_at)` did earlier in this chapter: 21 MB for a million rows.
- **Insert in batches**, a few seconds of readings per statement with `unnest` arrays as shown earlier in this chapter, not one statement per reading.

(c) Each night, a job creates the partitions for the coming days, or `pg_partman` does it, and an alert fires if tomorrow's partition is missing. The same job detaches and drops the partition that has passed 90 days: `ALTER TABLE readings DETACH PARTITION readings_2026_09_20 CONCURRENTLY`, then `DROP TABLE readings_2026_09_20`. That takes milliseconds and writes almost no WAL. Deleting the same 17 million rows would, extrapolating the retention measurement earlier in this chapter, write close to a gigabyte of WAL and leave every row for `VACUUM`.

(d) The latest reading per sensor should not be computed from 17 million rows a day each time the dashboard refreshes. Keep a small table with one row per sensor, `sensor_latest`, updated by the ingest code in the same transaction as each batch (`INSERT … ON CONFLICT (sensor_id) DO UPDATE … WHERE excluded.read_at > sensor_latest.read_at`), or keep it in a cache (Chapter 23). The hourly averages go into their own table, `readings_hourly`, keyed by `(sensor_id, hour)`. A job runs a few minutes after each hour closes and writes that hour with an upsert, so that running it twice gives the same result, as in Chapter 21's summary-job exercise. Five years of hourly rows is 2,000 × 24 × 365 × 5, about 88 million rows: small enough for one table with ordinary indexes, or yearly partitions if it is to be archived by year.
