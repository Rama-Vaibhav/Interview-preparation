## A manufacturing SQL workbook — 🔴 P1

The problems above practised the questions interviewers ask, on employee and shop data. This workbook practises the questions *colleagues* ask, on one plant's data: purchasing, goods receipts, supplier invoices, the stock ledger, work orders, quality defects and approvals. There are fifteen problems, from easy to hard. Each one states a real request, lists the techniques it needs and shows the exact result a correct query returns, so you can check your own answer before you read the solution.

> **Note:** every expected result in this workbook is the real output of the solution in Appendix A, run on PostgreSQL 19 (PGlite 0.6.3) against the dataset below. So is every output shown in the solutions. Output lines too long for the page are wrapped and indented.

Work through it like this:

1. Load the dataset into PostgreSQL 18 or later, or into PGlite in Node.js. The complete script is in this section.
2. Write your own query for a problem, run it, and compare its output with the expected result. Matching rows are not enough. Check that your query would still be right if the data changed: think about NULLs, ties and missing rows.
3. Only then read the solution in Appendix A, and compare the approach, not just the output.
4. If your team uses SQL Server, Oracle or MySQL, do the workbook in that database, as Chapter 3 suggested. Port the setup script with the table at the end of this section and the dialect tables in Chapter 21. Porting is part of the exercise.

### The dataset

```mermaid
erDiagram
  SUPPLIERS ||--o{ PURCHASE_ORDERS : supplies
  PLANTS ||--o{ PURCHASE_ORDERS : "orders for"
  PURCHASE_ORDERS ||--|{ PO_LINES : has
  ITEMS ||--o{ PO_LINES : "ordered as"
  PO_LINES ||--o{ GOODS_RECEIPTS : "received as"
  PO_LINES ||--o{ INVOICES : "billed as"
  ITEMS ||--o{ STOCK_MOVEMENTS : moves
  ITEMS ||--o{ BOM_LINES : "made of"
  ITEMS ||--o{ WORK_ORDERS : "made by"
  WORK_ORDERS ||--o{ INSPECTION_DEFECTS : "found in"
  PLANTS ||--o{ REQUISITIONS : "raised at"
```

The company has two plants, Nagpur (`NGP1`) and Pune (`PUN1`). It makes the pump from Chapter 21 and buys its components from four suppliers. A few conventions hold throughout:

- **Quantities** are in each item's unit of measure. In `stock_movements`, positive quantities go into stock and negative ones come out.
- **Accepted quantity** means received minus rejected. Rejected goods go back to the supplier, who still owes them.
- **The report date** is 18 December 2026. Use the literal date, not `current_date`, so your results match the book whenever you run them.
- **Times** are plant time, Asia/Kolkata. The script sets the session's time zone first.

```sql
SET TIME ZONE 'Asia/Kolkata';

CREATE TABLE plants (
  plant_code text PRIMARY KEY,
  city       text NOT NULL
);
CREATE TABLE items (
  item_code     text PRIMARY KEY,
  description   text NOT NULL,
  uom           text NOT NULL,                        -- EA = each, M = metre, L = litre
  procurement   text NOT NULL CHECK (procurement IN ('MAKE', 'BUY')),
  standard_cost numeric(12,2) NOT NULL,               -- rupees per unit of measure
  reorder_level numeric(12,3) NOT NULL DEFAULT 0
);
CREATE TABLE bom_lines (
  parent_code text NOT NULL REFERENCES items,
  child_code  text NOT NULL REFERENCES items,
  qty_per     numeric(12,3) NOT NULL CHECK (qty_per > 0),
  PRIMARY KEY (parent_code, child_code)
);
CREATE TABLE suppliers (
  supplier_code text PRIMARY KEY,
  city          text NOT NULL
);
CREATE TABLE purchase_orders (
  po_no         text PRIMARY KEY,
  supplier_code text NOT NULL REFERENCES suppliers,
  plant_code    text NOT NULL REFERENCES plants,
  ordered_on    date NOT NULL,
  status        text NOT NULL CHECK (status IN ('OPEN', 'CLOSED', 'CANCELLED'))
);
CREATE TABLE po_lines (
  po_no      text NOT NULL REFERENCES purchase_orders,
  line_no    integer NOT NULL,
  item_code  text NOT NULL REFERENCES items,
  qty        numeric(12,3) NOT NULL CHECK (qty > 0),
  unit_price numeric(12,2) NOT NULL,
  due_on     date NOT NULL,
  PRIMARY KEY (po_no, line_no)
);
CREATE TABLE goods_receipts (
  grn_no       text PRIMARY KEY,                      -- goods receipt note
  po_no        text NOT NULL,
  line_no      integer NOT NULL,
  received_on  date NOT NULL,
  qty_received numeric(12,3) NOT NULL,
  qty_rejected numeric(12,3) NOT NULL DEFAULT 0,      -- failed incoming inspection
  FOREIGN KEY (po_no, line_no) REFERENCES po_lines
);
CREATE TABLE invoices (
  invoice_id    bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  supplier_code text NOT NULL REFERENCES suppliers,
  invoice_no    text NOT NULL,                        -- typed in from the supplier's invoice
  po_no         text NOT NULL,
  line_no       integer NOT NULL,
  qty           numeric(12,3) NOT NULL,
  unit_price    numeric(12,2) NOT NULL,
  FOREIGN KEY (po_no, line_no) REFERENCES po_lines
);
CREATE TABLE stock_movements (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  plant_code    text NOT NULL REFERENCES plants,
  item_code     text NOT NULL REFERENCES items,
  moved_at      timestamptz NOT NULL,
  movement_type text NOT NULL
                CHECK (movement_type IN ('RECEIPT', 'ISSUE', 'SCRAP', 'ADJUST')),
  qty           numeric(12,3) NOT NULL,               -- + into stock, - out of stock
  reference     text NOT NULL
);
CREATE TABLE work_orders (
  wo_no         text PRIMARY KEY,
  plant_code    text NOT NULL REFERENCES plants,
  item_code     text NOT NULL REFERENCES items,
  qty_planned   numeric(12,3) NOT NULL,
  planned_start timestamptz NOT NULL,
  actual_start  timestamptz,                          -- NULL until the order starts
  status        text NOT NULL CHECK (status IN ('PLANNED', 'RUNNING', 'DONE'))
);
CREATE TABLE inspection_defects (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  wo_no       text NOT NULL REFERENCES work_orders,
  defect_code text NOT NULL,
  qty         integer NOT NULL CHECK (qty > 0)
);
CREATE TABLE requisitions (
  req_no      text PRIMARY KEY,
  plant_code  text NOT NULL REFERENCES plants,
  raised_at   timestamptz NOT NULL,
  approved_at timestamptz                             -- NULL while waiting for approval
);
```

```sql
INSERT INTO plants VALUES ('NGP1', 'Nagpur'), ('PUN1', 'Pune');

INSERT INTO items VALUES
  ('PUMP-100',     'Centrifugal pump 100 mm',  'EA', 'MAKE', 18500.00,   0),
  ('MOTOR-5KW',    'Motor 5 kW',               'EA', 'MAKE',  9200.00,   0),
  ('CASING-200',   'Pump casing, machined',    'EA', 'MAKE',  3100.00,   0),
  ('STATOR-5KW',   'Stator 5 kW',              'EA', 'BUY',   4100.00,  10),
  ('ROTOR-5KW',    'Rotor 5 kW',               'EA', 'BUY',   3300.00,  10),
  ('IMPELLER-200', 'Impeller 200 mm',          'EA', 'BUY',   1450.00,  10),
  ('CASTING-200',  'Casing casting, raw',      'EA', 'BUY',   2400.00,  10),
  ('GASKET-200',   'Casing gasket',            'EA', 'BUY',     38.00,  50),
  ('GASKET-150',   'Casing gasket, old model', 'EA', 'BUY',     31.00,   0),
  ('BOLT-M10',     'Hex bolt M10 x 40',        'EA', 'BUY',      4.75, 500),
  ('CABLE-4C',     'Power cable, 4 core',      'M',  'BUY',     92.00, 100),
  ('OIL-HYD',      'Hydraulic oil',            'L',  'BUY',    310.00,  20);

INSERT INTO bom_lines VALUES
  ('PUMP-100',   'MOTOR-5KW',    1),   ('PUMP-100',   'IMPELLER-200', 1),
  ('PUMP-100',   'CASING-200',   1),   ('PUMP-100',   'BOLT-M10',     8),
  ('PUMP-100',   'CABLE-4C',     2.5), ('MOTOR-5KW',  'STATOR-5KW',   1),
  ('MOTOR-5KW',  'ROTOR-5KW',    1),   ('MOTOR-5KW',  'BOLT-M10',     4),
  ('CASING-200', 'CASTING-200',  1),   ('CASING-200', 'GASKET-200',   2),
  ('CASING-200', 'BOLT-M10',     6);

INSERT INTO suppliers VALUES
  ('SUP-17', 'Nagpur'), ('SUP-22', 'Pune'), ('SUP-31', 'Chennai'), ('SUP-40', 'Nagpur');
```

```sql
INSERT INTO purchase_orders VALUES
  ('PO-5001', 'SUP-17', 'NGP1', '2026-09-02', 'CLOSED'),
  ('PO-5002', 'SUP-31', 'NGP1', '2026-09-15', 'CLOSED'),
  ('PO-5003', 'SUP-22', 'PUN1', '2026-10-01', 'CLOSED'),
  ('PO-5004', 'SUP-17', 'NGP1', '2026-11-03', 'OPEN'),
  ('PO-5005', 'SUP-31', 'NGP1', '2026-11-20', 'OPEN'),
  ('PO-5006', 'SUP-22', 'NGP1', '2026-12-01', 'OPEN'),
  ('PO-5007', 'SUP-17', 'PUN1', '2026-12-05', 'CANCELLED');

INSERT INTO po_lines VALUES
  ('PO-5001', 1, 'BOLT-M10',     2000, 4.50,    '2026-09-10'),
  ('PO-5001', 2, 'GASKET-200',    200, 38.00,   '2026-09-10'),
  ('PO-5002', 1, 'CASTING-200',    40, 2350.00, '2026-10-05'),
  ('PO-5002', 2, 'IMPELLER-200',   40, 1420.00, '2026-10-05'),
  ('PO-5003', 1, 'STATOR-5KW',     30, 4050.00, '2026-10-20'),
  ('PO-5003', 2, 'ROTOR-5KW',      30, 3280.00, '2026-10-20'),
  ('PO-5004', 1, 'BOLT-M10',     1500, 4.75,    '2026-11-15'),
  ('PO-5004', 2, 'CABLE-4C',      300, 92.00,   '2026-11-15'),
  ('PO-5005', 1, 'CASTING-200',    30, 2400.00, '2026-12-10'),
  ('PO-5005', 2, 'IMPELLER-200',   30, 1450.00, '2026-12-20'),
  ('PO-5006', 1, 'STATOR-5KW',     20, 4100.00, '2026-12-15'),
  ('PO-5006', 2, 'ROTOR-5KW',      20, 3300.00, '2026-12-15'),
  ('PO-5007', 1, 'GASKET-200',    100, 38.00,   '2026-12-12');

INSERT INTO goods_receipts VALUES
  ('GRN-1001', 'PO-5001', 1, '2026-09-09', 2000, 0),
  ('GRN-1002', 'PO-5001', 2, '2026-09-12',  200, 6),
  ('GRN-1003', 'PO-5002', 1, '2026-10-04',   40, 2),
  ('GRN-1004', 'PO-5002', 2, '2026-10-08',   40, 0),
  ('GRN-1005', 'PO-5003', 1, '2026-10-19',   30, 0),
  ('GRN-1006', 'PO-5003', 2, '2026-10-19',   30, 1),
  ('GRN-1007', 'PO-5004', 1, '2026-11-14', 1000, 0),
  ('GRN-1008', 'PO-5004', 2, '2026-11-16',  300, 0),
  ('GRN-1009', 'PO-5005', 1, '2026-12-09',   18, 3),
  ('GRN-1010', 'PO-5006', 1, '2026-12-16',   20, 0);

INSERT INTO invoices (supplier_code, invoice_no, po_no, line_no, qty, unit_price) VALUES
  ('SUP-17', 'INV-0042',   'PO-5001', 1, 2000, 4.50),
  ('SUP-17', 'INV-0042',   'PO-5001', 2,  200, 38.00),
  ('SUP-31', 'C/2026/118', 'PO-5002', 1,   40, 2350.00),
  ('SUP-31', 'C/2026/118', 'PO-5002', 2,   40, 1450.00),
  ('SUP-22', 'P-7781',     'PO-5003', 1,   30, 4050.00),
  ('SUP-22', 'P-7781',     'PO-5003', 2,   30, 3300.00),
  ('SUP-17', 'INV-0057',   'PO-5004', 1, 1000, 4.75),
  ('SUP-17', 'inv 0057',   'PO-5004', 1, 1000, 4.75),
  ('SUP-17', 'INV-0058',   'PO-5004', 2,  300, 92.00),
  ('SUP-22', 'P-7802',     'PO-5006', 1,   20, 4100.00),
  ('SUP-22', 'P-7802',     'PO-5006', 2,   20, 3300.00);
```

```sql
INSERT INTO stock_movements (plant_code, item_code, moved_at, movement_type, qty, reference)
VALUES
  ('NGP1', 'GASKET-150',   '2026-06-10 10:00', 'RECEIPT',   60, 'GRN-0912'),
  ('NGP1', 'GASKET-150',   '2026-07-01 09:00', 'ISSUE',    -12, 'WO-2950'),
  ('NGP1', 'OIL-HYD',      '2026-08-01 10:00', 'RECEIPT',   40, 'GRN-0950'),
  ('NGP1', 'BOLT-M10',     '2026-09-09 15:00', 'RECEIPT', 2000, 'GRN-1001'),
  ('NGP1', 'GASKET-200',   '2026-09-12 11:00', 'RECEIPT',  194, 'GRN-1002'),
  ('NGP1', 'GASKET-200',   '2026-10-02 09:30', 'ISSUE',   -120, 'WO-3001'),
  ('NGP1', 'BOLT-M10',     '2026-10-02 09:30', 'ISSUE',   -720, 'WO-3001'),
  ('NGP1', 'CASTING-200',  '2026-10-04 16:00', 'RECEIPT',   38, 'GRN-1003'),
  ('NGP1', 'IMPELLER-200', '2026-10-08 12:00', 'RECEIPT',   40, 'GRN-1004'),
  ('NGP1', 'GASKET-200',   '2026-10-20 08:00', 'ISSUE',    -60, 'WO-3002'),
  ('NGP1', 'CASTING-200',  '2026-10-20 08:00', 'ISSUE',    -30, 'WO-3002'),
  ('NGP1', 'BOLT-M10',     '2026-11-14 17:00', 'RECEIPT', 1000, 'GRN-1007'),
  ('NGP1', 'CABLE-4C',     '2026-11-16 10:00', 'RECEIPT',  300, 'GRN-1008'),
  ('NGP1', 'GASKET-200',   '2026-11-18 14:00', 'ISSUE',    -24, 'WO-3003'),
  ('NGP1', 'CABLE-4C',     '2026-11-30 16:00', 'ISSUE',    -25, 'MNT-0451'),
  ('NGP1', 'BOLT-M10',     '2026-11-25 09:00', 'SCRAP',    -15, 'SCR-0077'),
  ('NGP1', 'BOLT-M10',     '2026-12-02 10:00', 'ISSUE',   -540, 'WO-3004'),
  ('NGP1', 'CABLE-4C',     '2026-12-02 10:00', 'ISSUE',    -75, 'WO-3004'),
  ('NGP1', 'CASTING-200',  '2026-12-09 13:00', 'RECEIPT',   15, 'GRN-1009'),
  ('NGP1', 'STATOR-5KW',   '2026-12-16 11:00', 'RECEIPT',   20, 'GRN-1010'),
  ('NGP1', 'GASKET-200',   '2026-12-17 09:00', 'ADJUST',    40, 'CC-0012'),
  ('PUN1', 'ROTOR-5KW',    '2026-10-18 08:00', 'ISSUE',     -5, 'WO-4001'),
  ('PUN1', 'ROTOR-5KW',    '2026-10-19 15:00', 'RECEIPT',   29, 'GRN-1006'),
  ('PUN1', 'STATOR-5KW',   '2026-10-19 15:00', 'RECEIPT',   30, 'GRN-1005'),
  ('PUN1', 'STATOR-5KW',   '2026-11-05 10:00', 'ISSUE',    -10, 'WO-4002'),
  ('PUN1', 'ROTOR-5KW',    '2026-11-05 10:00', 'ISSUE',    -10, 'WO-4002');
```

```sql
INSERT INTO work_orders VALUES
  ('WO-3001', 'NGP1', 'PUMP-100',   40, '2026-10-02 08:00', '2026-10-02 08:10', 'DONE'),
  ('WO-3002', 'NGP1', 'CASING-200', 30, '2026-10-20 06:00', '2026-10-20 07:05', 'DONE'),
  ('WO-3003', 'NGP1', 'CASING-200', 12, '2026-11-18 06:00', '2026-11-18 06:20', 'DONE'),
  ('WO-3004', 'NGP1', 'PUMP-100',   30, '2026-12-02 06:00', '2026-12-02 08:30', 'DONE'),
  ('WO-3005', 'NGP1', 'PUMP-100',   25, '2026-12-21 06:00', NULL,               'PLANNED'),
  ('WO-3006', 'NGP1', 'MOTOR-5KW',  10, '2026-12-22 06:00', NULL,               'PLANNED'),
  ('WO-4001', 'PUN1', 'MOTOR-5KW',   5, '2026-10-18 06:00', '2026-10-18 05:50', 'DONE'),
  ('WO-4002', 'PUN1', 'MOTOR-5KW',  10, '2026-11-05 06:00', '2026-11-05 06:25', 'DONE');

INSERT INTO inspection_defects (wo_no, defect_code, qty) VALUES
  ('WO-3001', 'LEAK', 6), ('WO-3001', 'BURR', 4), ('WO-3001', 'DIM', 2),
  ('WO-3002', 'BURR', 3), ('WO-3002', 'PAINT', 2),
  ('WO-3003', 'LEAK', 5), ('WO-3003', 'DIM', 3), ('WO-3003', 'NOISE', 1),
  ('WO-3004', 'LEAK', 3), ('WO-3004', 'BURR', 2), ('WO-3004', 'DIM', 1),
  ('WO-3004', 'PAINT', 1), ('WO-3004', 'NOISE', 1), ('WO-3004', 'LABEL', 1);

INSERT INTO requisitions VALUES
  ('R-101', 'NGP1', '2026-12-01 09:00', '2026-12-01 11:00'),
  ('R-102', 'NGP1', '2026-12-02 10:00', '2026-12-02 15:00'),
  ('R-103', 'NGP1', '2026-12-03 09:00', '2026-12-03 17:00'),
  ('R-104', 'NGP1', '2026-12-04 12:00', '2026-12-05 08:00'),
  ('R-105', 'NGP1', '2026-12-07 10:00', '2026-12-08 16:00'),
  ('R-106', 'NGP1', '2026-12-08 09:00', '2026-12-10 11:00'),
  ('R-107', 'NGP1', '2026-12-15 10:00', NULL),
  ('R-108', 'NGP1', '2026-12-18 09:00', NULL),
  ('R-201', 'PUN1', '2026-12-01 10:00', '2026-12-01 11:00'),
  ('R-202', 'PUN1', '2026-12-02 09:00', '2026-12-02 12:00'),
  ('R-203', 'PUN1', '2026-12-03 14:00', '2026-12-03 18:00'),
  ('R-204', 'PUN1', '2026-12-04 09:00', '2026-12-07 09:00');
```

The data contains the problems a real database has: a duplicate invoice, a price that drifted, stock that went negative, an order that started late. Finding them is the point.

### Porting the setup script

| PostgreSQL | SQL Server | Oracle | MySQL |
|---|---|---|---|
| `text` | `nvarchar(100)` | `VARCHAR2(100)` | `varchar(100)` |
| `numeric(12,3)` | `decimal(12,3)` | `NUMBER(12,3)` | `decimal(12,3)` |
| `timestamptz` | `datetimeoffset` | `TIMESTAMP WITH TIME ZONE` | `datetime`, with all values in plant time |
| `GENERATED ALWAYS AS IDENTITY` | `IDENTITY(1,1)` | the same as PostgreSQL | `AUTO_INCREMENT` |
| `SET TIME ZONE 'Asia/Kolkata'` | none: write offsets in literals, as in `'2026-10-02 08:00 +05:30'` | `ALTER SESSION SET TIME_ZONE = 'Asia/Kolkata'` | `SET time_zone = '+05:30'` |
| multi-row `INSERT … VALUES` | the same (up to 1,000 rows per statement) | the same from 23ai; before that, one row per statement or `INSERT ALL` | the same |

### The problems at a glance

| # | Problem | Level | Techniques |
|---|---|---|---|
| 1 | Order value per supplier | Easy | outer joins, aggregation, the fan-out trap |
| 2 | Overdue deliveries | Easy | pre-aggregation, outer joins, date arithmetic |
| 3 | Supplier quality | Medium | weighted ratios, `rank()` |
| 4 | Three-way match | Medium | cumulative comparison, `bool_or`, `concat_ws` |
| 5 | Duplicate invoices | Medium | text normalisation, `string_agg`, expression indexes |
| 6 | Monthly spend | Medium | generated months, `LAG`, safe division |
| 7 | Approval turnaround | Medium | `percentile_cont`, median against mean |
| 8 | Dead stock | Easy | ledger aggregation, `max`, date cut-offs |
| 9 | Stock at month end | Medium | as-of queries, half-open time ranges |
| 10 | The first negative balance | Medium | running sums, `DISTINCT ON` |
| 11 | Stock ageing | Hard | FIFO layers, descending running sums, `FILTER` |
| 12 | Schedule adherence | Medium | interval arithmetic, `FILTER` |
| 13 | Defect Pareto | Medium | cumulative percentages, ties |
| 14 | Material cost roll-up | Hard | recursion with a carried root, weighted sums |
| 15 | Reorder check | Hard | everything at once |

## Purchasing problems — 🔴 P1

### Problem 1 — Order value per supplier

**Easy.** The purchasing manager wants, for *every* supplier, the number of purchase orders placed in 2026 and their total value (quantity × unit price, over all lines). Cancelled orders do not count. A supplier with no orders appears with zeros. Highest value first.

```text
 supplier_code | orders | order_value
---------------+--------+-------------
 SUP-22        |      2 |   367900.00
 SUP-31        |      2 |   266300.00
 SUP-17        |      2 |    51325.00
 SUP-40        |      0 |        0.00
(4 rows)
```

### Problem 2 — Overdue deliveries

**Easy.** Which lines of *open* purchase orders are overdue on 18 December 2026? A line is overdue when its due date has passed and its accepted quantity, over all its receipts, is less than the quantity ordered. Show what is outstanding and how many days late, most overdue first.

```text
  po_no  | line_no |  item_code  | ordered  | accepted | outstanding | days_late
---------+---------+-------------+----------+----------+-------------+-----------
 PO-5004 |       1 | BOLT-M10    | 1500.000 | 1000.000 |     500.000 |        33
 PO-5005 |       1 | CASTING-200 |   30.000 |   15.000 |      15.000 |         8
 PO-5006 |       2 | ROTOR-5KW   |   20.000 |        0 |      20.000 |         3
(3 rows)
```

### Problem 3 — Supplier quality

**Medium.** Rank suppliers by the share of received goods that passed incoming inspection. Weight each receipt by its value at the purchase order price, so a rejected casting counts for more than a rejected bolt. Show received and rejected value, the accepted percentage and the rank.

```text
 supplier_code | received_value | rejected_value | accepted_pct | rank
---------------+----------------+----------------+--------------+------
 SUP-17        |       48950.00 |         228.00 |        99.53 |    1
 SUP-22        |      301900.00 |        3280.00 |        98.91 |    2
 SUP-31        |      194000.00 |       11900.00 |        93.87 |    3
(3 rows)
```

### Problem 4 — Three-way match

**Medium.** Accounts payable pays a supplier only when three documents agree: the purchase order (what was agreed), the goods receipts (what arrived and passed inspection) and the invoices (what the supplier bills). List the purchase order lines where the total invoiced quantity exceeds the accepted quantity, or where any invoice's unit price differs from the order price by more than 2%. Say which check failed.

```text
  po_no  | line_no | accepted | invoiced | problem
---------+---------+----------+----------+----------
 PO-5001 |       2 |  194.000 |  200.000 | quantity
 PO-5002 |       1 |   38.000 |   40.000 | quantity
 PO-5002 |       2 |   40.000 |   40.000 | price
 PO-5003 |       2 |   29.000 |   30.000 | quantity
 PO-5004 |       1 | 1000.000 | 2000.000 | quantity
 PO-5006 |       2 |        0 |   20.000 | quantity
(6 rows)
```

### Problem 5 — Duplicate invoices

**Medium.** Invoice numbers are typed in by hand, so the same invoice can be entered twice with different spacing, case or punctuation. Find invoices from the same supplier whose numbers are equal after ignoring case and every character that is not a letter or digit, and that bill the same purchase order line. (One invoice may legitimately bill several lines.) List the entries involved.

```text
 supplier_code | normalised_no |  po_no  | line_no |         entries
---------------+---------------+---------+---------+--------------------------
 SUP-17        | INV0057       | PO-5004 |       1 | 7: INV-0057, 8: inv 0057
(1 row)
```

Then make the database refuse such duplicates in future.

### Problem 6 — Monthly spend

**Medium.** Show each plant's purchase spend (orders placed, excluding cancelled ones) for every month from September to December 2026, *including months with no orders*, and the percentage change from the previous month. A change from zero cannot be a percentage, so leave it empty.

```text
 plant_code |  month   |   spend   | change_pct
------------+----------+-----------+------------
 NGP1       | Sep 2026 | 167400.00 |
 NGP1       | Oct 2026 |      0.00 |     -100.0
 NGP1       | Nov 2026 | 150225.00 |
 NGP1       | Dec 2026 | 148000.00 |       -1.5
 PUN1       | Sep 2026 |      0.00 |
 PUN1       | Oct 2026 | 219900.00 |
 PUN1       | Nov 2026 |      0.00 |     -100.0
 PUN1       | Dec 2026 |      0.00 |
(8 rows)
```

### Problem 7 — Approval turnaround

**Medium.** How long do purchase requisitions wait for approval? For each plant, show the number approved, the median and the 90th percentile of hours from raised to approved, and how many are *still* waiting after more than 48 hours at 12:00 on 18 December.

```text
 plant_code | approved | median_h | p90_h | waiting_over_48h
------------+----------+----------+-------+------------------
 NGP1       |        6 |     14.0 |  40.0 |                1
 PUN1       |        4 |      3.5 |  51.6 |                0
(2 rows)
```

## Inventory problems — 🔴 P1

### Problem 8 — Dead stock

**Easy.** The stores manager at Nagpur wants the items with stock on hand that have not moved at all in the 90 days before 18 December, with their value at standard cost, most valuable first.

```text
 item_code  | on_hand | last_moved |  value
------------+---------+------------+----------
 OIL-HYD    |  40.000 | 2026-08-01 | 12400.00
 GASKET-150 |  48.000 | 2026-07-01 |  1488.00
(2 rows)
```

### Problem 9 — Stock at month end

**Medium.** Finance needs Nagpur's stock as it stood at the end of 30 November 2026, plant time: the quantity and the value at standard cost of every item with a non-zero balance.

```text
  item_code   | on_hand  |  value
--------------+----------+----------
 BOLT-M10     | 2265.000 | 10758.75
 CABLE-4C     |  275.000 | 25300.00
 CASTING-200  |    8.000 | 19200.00
 GASKET-150   |   48.000 |  1488.00
 GASKET-200   |  -10.000 |  -380.00
 IMPELLER-200 |   40.000 | 58000.00
 OIL-HYD      |   40.000 | 12400.00
(7 rows)
```

One of these rows is a problem. Problem 10 finds out how it happened.

### Problem 10 — The first negative balance

**Medium.** Stock cannot physically be negative, so a negative balance in the ledger is a data error. For every plant and item whose running balance ever went below zero, show the *first* movement that took it there and the balance after it.

```text
 plant_code | item_code  |    moved     | reference |   qty   | balance
------------+------------+--------------+-----------+---------+---------
 NGP1       | GASKET-200 | 18 Nov 14:00 | WO-3003   | -24.000 | -10.000
 PUN1       | ROTOR-5KW  | 18 Oct 08:00 | WO-4001   |  -5.000 |  -5.000
(2 rows)
```

### Problem 11 — Stock ageing

**Hard.** How old is the stock at Nagpur? Assume first in, first out (FIFO): issues consume the oldest stock, so what is on hand now comes from the newest receipts. For each item with stock on hand, split the quantity into the receipts it came from, newest first, and total it by age on 18 December: up to 30 days, 31 to 90 days, and over 90 days. Only `RECEIPT` movements count as layers.

```text
  item_code   | d0_30  |  d31_90  | over_90
--------------+--------+----------+---------
 BOLT-M10     |      0 | 1000.000 | 725.000
 CABLE-4C     |      0 |  200.000 |       0
 CASTING-200  | 15.000 |    8.000 |       0
 GASKET-150   |      0 |        0 |  48.000
 GASKET-200   |      0 |        0 |  30.000
 IMPELLER-200 |      0 |   40.000 |       0
 OIL-HYD      |      0 |        0 |  40.000
 STATOR-5KW   | 20.000 |        0 |       0
(8 rows)
```

## Production and quality problems — 🔴 P1

### Problem 12 — Schedule adherence

**Medium.** Per plant, for the work orders that have started: how many started, how many started on time (no more than 30 minutes after the planned start, or earlier), the on-time percentage, and the average delay in minutes of the late ones.

```text
 plant_code | started | on_time | on_time_pct | avg_minutes_late
------------+---------+---------+-------------+------------------
 NGP1       |       4 |       2 |        50.0 |            107.5
 PUN1       |       2 |       2 |       100.0 |
(2 rows)
```

### Problem 13 — Defect Pareto

**Medium.** Quality wants the defect codes sorted from most to least frequent, with the cumulative percentage of all defects, and a flag on the "vital few": the smallest set of codes, taken from the top, that accounts for at least 80% of defects.

```text
 defect_code | defects | cumulative_pct | vital_few
-------------+---------+----------------+-----------
 LEAK        |      14 |           40.0 | t
 BURR        |       9 |           65.7 | t
 DIM         |       6 |           82.9 | t
 PAINT       |       3 |           91.4 | f
 NOISE       |       2 |           97.1 | f
 LABEL       |       1 |          100.0 | f
(6 rows)
```

## Planning problems — 🟡 P2

### Problem 14 — Material cost roll-up

**Hard.** For every item the plant makes, compute its material cost: the cost of all the *bought* components at every level of its BOM, at standard cost. Compare it with the item's standard cost. The difference is what the standard cost allows for labour and overhead.

```text
 item_code  | material_cost | standard_cost | labour_and_overhead
------------+---------------+---------------+---------------------
 CASING-200 |       2504.50 |       3100.00 |              595.50
 MOTOR-5KW  |       7419.00 |       9200.00 |             1781.00
 PUMP-100   |      11641.50 |      18500.00 |             6858.50
(3 rows)
```

### Problem 15 — Reorder check

**Hard.** The planner at Nagpur asks: after the planned work orders consume their components, which bought items fall below their reorder level? For each bought item, compute stock on hand, plus the quantity still outstanding on open purchase orders (ordered minus accepted), minus the demand from `PLANNED` work orders exploded through the BOM. List the items whose projected stock is below the reorder level, and by how much.

```text
 item_code  | on_hand | on_order | demand | projected | reorder_level | short_by
------------+---------+----------+--------+-----------+---------------+----------
 GASKET-200 |  30.000 |        0 | 50.000 |   -20.000 |        50.000 |   70.000
 ROTOR-5KW  |       0 |   20.000 | 35.000 |   -15.000 |        10.000 |   25.000
 STATOR-5KW |  20.000 |    0.000 | 35.000 |   -15.000 |        10.000 |   25.000
(3 rows)
```

## Patterns to remember — 🔴 P1

Fifteen problems, but far fewer ideas. When you have finished the workbook, check that you can explain each of these patterns without looking.

| Pattern | Problems | What goes wrong without it |
|---|---|---|
| Start from the table that defines the rows; outer-join the rest, with their conditions in `ON` | 1, 2, 15 | rows the reader expects are missing |
| Aggregate each one-to-many side to the right grain before joining | 1, 2, 4, 15 | sums and counts are multiplied |
| Generate the full grid (months, hours, plants), then join the facts to it | 6 | empty periods disappear |
| Half-open time ranges with an explicit offset | 1, 9 | the last day vanishes; the server's time zone changes the answer |
| Compute a window in a CTE, filter outside it | 10, 11, 13 | window functions are not allowed in `WHERE` |
| A unique `ORDER BY` and a `ROWS` frame in running totals | 10, 11, 13 | results change between runs; tied rows share a total |
| `FILTER`, or `CASE` inside an aggregate | 7, 8, 11, 12 | one query per number |
| `nullif` before dividing; NULL, not 0, for "no data" | 6, 12 | division by zero; an average of nothing reported as zero |
| Median and percentiles beside the mean | 7 | one outlier decides the result |
| Carry the root through a recursive CTE; price only bought parts | 14, 15 | totals cannot be grouped; costs are counted twice |
| Normalise before comparing, then enforce with a unique index | 5 | duplicates that differ only in case or punctuation |
| Compare totals, not individual documents | 4 | a duplicate that matches the receipt on its own |

Before you send a report query to anyone, ask yourself seven questions:

1. **Grain.** What does one row represent, and is every row the reader expects there?
2. **Fan-out.** Does any join multiply rows before a sum or a count?
3. **NULLs.** What happens to a row with a missing value: in `WHERE`, in an aggregate, in a division?
4. **Time.** Are the ranges half-open, is the time zone explicit, and is the report date a parameter rather than `current_date`?
5. **Ties.** Is every ordering in a window, or in a "first row per group" query, unique?
6. **Definitions.** Does the report say which definition it uses: value or quantity, any movement or issues only, calendar hours or working hours?
7. **Reconciliation.** Does at least one total match a number someone already trusts, such as the ERP's own report or a physical count?

<!-- SOLUTIONS -->
Each solution starts with the *grain* from the problem-solving template at the start of the chapter: what one output row represents. The expected results are printed under the problems themselves, so only new output is shown here.

### Problem 1 — Order value per supplier

**Grain:** one row per supplier, including suppliers with no orders.

```sql
SELECT s.supplier_code,
       count(DISTINCT po.po_no) AS orders,
       round(coalesce(sum(l.qty * l.unit_price), 0), 2) AS order_value
FROM suppliers s
LEFT JOIN purchase_orders po
       ON po.supplier_code = s.supplier_code
      AND po.status <> 'CANCELLED'
      AND po.ordered_on >= date '2026-01-01' AND po.ordered_on < date '2027-01-01'
LEFT JOIN po_lines l ON l.po_no = po.po_no
GROUP BY s.supplier_code
ORDER BY order_value DESC, s.supplier_code;
```

Three decisions make this query correct.

1. **Start from `suppliers` and outer-join the rest.** The request says *every* supplier, so the table that defines the rows comes first, and orders and lines are optional. SUP-40 has no orders and still appears.
2. **Put conditions on the optional tables in `ON`, not in `WHERE`.** For SUP-40 the outer join produces one row whose order columns are all NULL. `WHERE po.status <> 'CANCELLED'` compares that NULL with a string, gets *unknown*, and discards the row, which quietly turns the outer join back into an inner join:

```sql
SELECT s.supplier_code, count(DISTINCT po.po_no) AS orders
FROM suppliers s
LEFT JOIN purchase_orders po ON po.supplier_code = s.supplier_code
WHERE po.status <> 'CANCELLED'
GROUP BY s.supplier_code
ORDER BY s.supplier_code;
```

```text
 supplier_code | orders
---------------+--------
 SUP-17        |      2
 SUP-22        |      2
 SUP-31        |      2
(3 rows)
```

3. **Count distinct orders.** Joining the lines repeats each order once per line: the fan-out from Q11 earlier in this chapter. That is what `sum` needs, because the value lives on the lines, but `count(po.po_no)` now counts lines:

```sql
SELECT s.supplier_code, count(po.po_no) AS orders
FROM suppliers s
LEFT JOIN purchase_orders po
       ON po.supplier_code = s.supplier_code AND po.status <> 'CANCELLED'
LEFT JOIN po_lines l ON l.po_no = po.po_no
GROUP BY s.supplier_code
ORDER BY s.supplier_code;
```

```text
 supplier_code | orders
---------------+--------
 SUP-17        |      4
 SUP-22        |      4
 SUP-31        |      4
 SUP-40        |      0
(4 rows)
```

Every order here has exactly two lines, so every count is exactly double: wrong in a way that survives a quick glance.

Two smaller points. `coalesce(sum(…), 0)` turns SUP-40's NULL into 0.00, because `sum` over no rows is NULL, not zero (Chapter 21's section on NULL). And the year is a half-open range, `>= '2026-01-01'` and `< '2027-01-01'`, rather than `extract(year FROM po.ordered_on) = 2026`. Both select the same rows, but only the range can use an ordinary index on `ordered_on`, because it compares the column as stored instead of passing it through a function.

### Problem 2 — Overdue deliveries

**Grain:** one row per overdue line of an open purchase order.

```sql
WITH accepted AS (
  SELECT po_no, line_no, sum(qty_received - qty_rejected) AS qty
  FROM goods_receipts
  GROUP BY po_no, line_no
)
SELECT l.po_no, l.line_no, l.item_code, l.qty AS ordered,
       coalesce(a.qty, 0) AS accepted,
       l.qty - coalesce(a.qty, 0) AS outstanding,
       date '2026-12-18' - l.due_on AS days_late
FROM purchase_orders po
JOIN po_lines l ON l.po_no = po.po_no
LEFT JOIN accepted a ON a.po_no = l.po_no AND a.line_no = l.line_no
WHERE po.status = 'OPEN'
  AND l.due_on < date '2026-12-18'
  AND l.qty > coalesce(a.qty, 0)
ORDER BY days_late DESC;
```

- **Pre-aggregate the receipts.** A line can arrive in several deliveries, so the `accepted` CTE first reduces the receipts to one row per line. Joining the raw receipts and grouping afterwards gives the same answer here, but it breaks as soon as a second one-to-many table, such as invoices, joins the same line: every receipt is then repeated once per invoice. Aggregating each side to the line before joining is the habit that prevents it.
- **Outer-join the receipts,** so that PO-5006 line 2, where nothing has arrived, still appears. Its accepted quantity is NULL until `coalesce` makes it 0.
- **Rejected goods are not delivered.** PO-5005 line 1 received 18 castings, but 3 failed inspection and went back, so the supplier still owes 15, not 12.
- **Only open orders, only past due dates.** The cancelled PO-5007 and the closed orders drop out, and so does PO-5005 line 2, which is not due until 20 December.

Date arithmetic is where dialects differ most:

| Database | Days from `due_on` to the report date |
|---|---|
| PostgreSQL | `date '2026-12-18' - due_on` (an integer) |
| SQL Server | `DATEDIFF(day, due_on, '2026-12-18')` |
| Oracle | `DATE '2026-12-18' - due_on` (a number) |
| MySQL | `DATEDIFF('2026-12-18', due_on)` |

The argument orders are opposite: SQL Server's `DATEDIFF` takes the earlier date first, MySQL's the later one.

> **In the enterprise:** Buyers call this an expediting list, and work down it phoning suppliers. Sorted by days late, the bolts come first. Sorted by the value still outstanding at the order price, the list reverses: ₹66,000 of rotors, ₹36,000 of castings, ₹2,375 of bolts. Ask the buyer how they want it sorted. That is a business question, not a technical one.

### Problem 3 — Supplier quality

**Grain:** one row per supplier that has delivered something.

```sql
WITH quality AS (
  SELECT po.supplier_code,
         sum(g.qty_received * l.unit_price) AS received_value,
         sum(g.qty_rejected * l.unit_price) AS rejected_value
  FROM goods_receipts g
  JOIN po_lines l USING (po_no, line_no)
  JOIN purchase_orders po USING (po_no)
  GROUP BY po.supplier_code
)
SELECT supplier_code,
       round(received_value, 2) AS received_value,
       round(rejected_value, 2) AS rejected_value,
       round(100 * (1 - rejected_value / received_value), 2) AS accepted_pct,
       rank() OVER (ORDER BY rejected_value / received_value) AS rank
FROM quality
ORDER BY rank;
```

- A receipt's value is its quantity at the order line's price, so the receipts join `po_lines` for the price and `purchase_orders` for the supplier.
- `rank()` orders the suppliers by their rejection ratio, lowest first. Ranking on the exact ratio rather than on the rounded percentage avoids false ties; truly equal ratios would share a rank.
- SUP-40 has delivered nothing, so it has no row. That is correct: with no receipts there is no quality record, and showing 100% would claim something the data cannot support.

**The real question is the weighting.** The problem asked for value. Weighted by quantity, the figures change:

```sql
SELECT po.supplier_code,
       round(100 * (1 - sum(g.qty_rejected) / sum(g.qty_received)), 2) AS accepted_pct_by_qty
FROM goods_receipts g
JOIN purchase_orders po USING (po_no)
GROUP BY po.supplier_code
ORDER BY accepted_pct_by_qty DESC;
```

```text
 supplier_code | accepted_pct_by_qty
---------------+---------------------
 SUP-17        |               99.83
 SUP-22        |               98.75
 SUP-31        |               94.90
(3 rows)
```

SUP-17's figure is now dominated by 3,000 cheap bolts, and it adds metres of cable to pieces, which means nothing. A third definition counts lots: the share of deliveries with no rejections at all.

```sql
SELECT po.supplier_code,
       count(*) AS receipts,
       count(*) FILTER (WHERE g.qty_rejected = 0) AS clean,
       round(100.0 * count(*) FILTER (WHERE g.qty_rejected = 0) / count(*), 1) AS clean_pct
FROM goods_receipts g
JOIN purchase_orders po USING (po_no)
GROUP BY po.supplier_code
ORDER BY clean_pct DESC;
```

```text
 supplier_code | receipts | clean | clean_pct
---------------+----------+-------+-----------
 SUP-17        |        4 |     3 |      75.0
 SUP-22        |        3 |     2 |      66.7
 SUP-31        |        3 |     1 |      33.3
(3 rows)
```

The ranking survives all three definitions, but SUP-31 scores 93.87%, 94.90% or 33.3% depending on which one you choose. Choosing is a business decision, not an SQL one. Engineering industries also measure suppliers in ppm, parts rejected per million received, usually per item. Agree the definition with the quality team before you build the report, and print it on the report.

### Problem 4 — Three-way match

**Grain:** one row per purchase order line that fails at least one check.

```sql
WITH accepted AS (
  SELECT po_no, line_no, sum(qty_received - qty_rejected) AS qty
  FROM goods_receipts
  GROUP BY po_no, line_no
),
invoiced AS (
  SELECT i.po_no, i.line_no, sum(i.qty) AS qty,
         bool_or(abs(i.unit_price - l.unit_price) > 0.02 * l.unit_price) AS price_off
  FROM invoices i
  JOIN po_lines l USING (po_no, line_no)
  GROUP BY i.po_no, i.line_no
)
SELECT v.po_no, v.line_no, coalesce(a.qty, 0) AS accepted, v.qty AS invoiced,
       concat_ws(', ',
                 CASE WHEN v.qty > coalesce(a.qty, 0) THEN 'quantity' END,
                 CASE WHEN v.price_off THEN 'price' END) AS problem
FROM invoiced v
LEFT JOIN accepted a USING (po_no, line_no)
WHERE v.qty > coalesce(a.qty, 0) OR v.price_off
ORDER BY v.po_no, v.line_no;
```

- **Aggregate each side, then join.** Accepted quantities come from the receipts, invoiced quantities from the invoices. Joining receipts directly to invoices would pair every receipt with every invoice of the line: Problem 2's habit, applied twice.
- **Compare totals, not invoices.** The duplicate on PO-5004 line 1 is invisible one invoice at a time:

```sql
SELECT i.invoice_id, i.invoice_no, i.qty AS invoiced, a.qty AS accepted
FROM invoices i
JOIN (SELECT po_no, line_no, sum(qty_received - qty_rejected) AS qty
      FROM goods_receipts
      GROUP BY po_no, line_no) a USING (po_no, line_no)
WHERE i.po_no = 'PO-5004' AND i.line_no = 1
ORDER BY i.invoice_id;
```

```text
 invoice_id | invoice_no | invoiced | accepted
------------+------------+----------+----------
          7 | INV-0057   | 1000.000 | 1000.000
          8 | inv 0057   | 1000.000 | 1000.000
(2 rows)
```

Each invoice on its own matches the 1,000 bolts received. Only the total, 2,000 invoiced against 1,000 accepted, shows that the same delivery was billed twice.

- **`bool_or`** is true when *any* invoice on the line is more than 2% away from the order price. SUP-31 billed impellers at 1,450.00 against an order price of 1,420.00, 2.1% over, so PO-5002 line 2 fails on price. SUP-22 billed rotors at 3,300.00 against 3,280.00, only 0.6% over, so PO-5003 line 2 fails only on quantity: 30 billed, 29 accepted. Outside PostgreSQL, write `max(CASE WHEN … THEN 1 ELSE 0 END) = 1`.
- **`concat_ws` skips NULLs.** Each `CASE` without an `ELSE` returns NULL when its check passes, so the problem column lists only the checks that failed, with no stray commas. SQL Server (2017 and later) and MySQL have `CONCAT_WS` too.

Read the six lines as a payables clerk would:

| Line | What happened |
|---|---|
| PO-5001/2 | 200 gaskets billed; 6 failed inspection and went back |
| PO-5002/1 | the same, with 2 castings |
| PO-5002/2 | billed above the agreed price |
| PO-5003/2 | billed for a rotor that was rejected |
| PO-5004/1 | one delivery billed twice (Problem 5 finds the duplicate entry) |
| PO-5006/2 | billed before anything arrived |

> **In the enterprise:** ERP systems run this check when an invoice is entered (SAP calls the process logistics invoice verification) and block the invoice for payment when a difference exceeds the tolerance. You still write queries like this one: to review blocked invoices, to reconcile data after a migration, or for a payables dashboard.

### Problem 5 — Duplicate invoices

**Grain:** one row per set of entries that bill the same line under the same normalised number.

```sql
SELECT supplier_code,
       upper(regexp_replace(invoice_no, '[^A-Za-z0-9]', '', 'g')) AS normalised_no,
       po_no, line_no,
       string_agg(invoice_id || ': ' || invoice_no, ', ' ORDER BY invoice_id) AS entries
FROM invoices
GROUP BY 1, 2, 3, 4
HAVING count(*) > 1;
```

- `regexp_replace(invoice_no, '[^A-Za-z0-9]', '', 'g')` deletes every character that is not a letter or a digit (the `'g'` flag means all of them, not only the first), and `upper` removes the case. `INV-0057` and `inv 0057` both become `INV0057`.
- The group includes the order line. SUP-17's `INV-0042` legitimately appears twice, because one invoice billed two lines of PO-5001; grouping by supplier and number alone would flag it, and SUP-31's `C/2026/118` as well.
- `string_agg(… ORDER BY invoice_id)` lists the entries in a fixed order, so whoever corrects the data sees which entry came first. SQL Server writes `STRING_AGG(…) WITHIN GROUP (ORDER BY …)`; Oracle has `LISTAGG` and MySQL `GROUP_CONCAT`.

**Prevention.** Finding duplicates every month is worse than refusing them once. A unique index on the normalised expression makes the database refuse them:

```sql
DELETE FROM invoices WHERE invoice_id = 8;            -- remove the duplicate first
CREATE UNIQUE INDEX invoices_no_duplicates ON invoices (
  supplier_code,
  upper(regexp_replace(invoice_no, '[^A-Za-z0-9]', '', 'g')),
  po_no, line_no);
INSERT INTO invoices (supplier_code, invoice_no, po_no, line_no, qty, unit_price)
VALUES ('SUP-17', 'Inv/0057', 'PO-5004', 1, 1000, 4.75);
```

```text
ERROR:  duplicate key value violates unique constraint "invoices_no_duplicates"
DETAIL:  Key (supplier_code, upper(regexp_replace(invoice_no, '[^A-Za-z0-9]'::text, ''::text,
    'g'::text)), po_no, line_no)=(SUP-17, INV0057, PO-5004, 1) already exists.
```

The `DELETE` comes first because `CREATE UNIQUE INDEX` fails while duplicates exist. In production, never just delete invoice 8: it may already have been paid, so finance must reverse it through their own process. Only then does the index go in, built with `CREATE UNIQUE INDEX CONCURRENTLY` so that it does not block writes while it builds (Chapter 24).

Oracle supports function-based indexes, and MySQL (8.0.13 and later) functional key parts; in SQL Server, index a computed column. The portable alternative is to store the normalised number in a column of its own, filled in by the application, with an ordinary unique constraint.

### Problem 6 — Monthly spend

**Grain:** one row per plant and month, including months without orders.

```sql
WITH months AS (
  SELECT p.plant_code, m::date AS month
  FROM plants p
  CROSS JOIN generate_series(date '2026-09-01', date '2026-12-01', interval '1 month') AS m
),
spend AS (
  SELECT po.plant_code, date_trunc('month', po.ordered_on)::date AS month,
         sum(l.qty * l.unit_price) AS value
  FROM purchase_orders po
  JOIN po_lines l USING (po_no)
  WHERE po.status <> 'CANCELLED'
  GROUP BY 1, 2
),
filled AS (
  SELECT m.plant_code, m.month, coalesce(s.value, 0) AS value
  FROM months m
  LEFT JOIN spend s USING (plant_code, month)
)
SELECT plant_code, to_char(month, 'Mon YYYY') AS month, round(value, 2) AS spend,
       round(100 * (value - lag(value) OVER w) / nullif(lag(value) OVER w, 0), 1)
         AS change_pct
FROM filled
WINDOW w AS (PARTITION BY plant_code ORDER BY month)
ORDER BY plant_code, filled.month;
```

- **Generate the rows that must appear.** Nagpur placed no orders in October, so no grouping of orders can produce an October row for it. The `months` CTE builds the whole grid, every plant against every month, from `generate_series` and a cross join, and the spend is outer-joined onto the grid. Chapter 21 used the same pattern for empty hours.
- **`LAG`** reads the previous month's value for the same plant. The `WINDOW w AS (…)` clause names the window once instead of writing it out twice.
- **Safe division.** `nullif(lag(value) OVER w, 0)` turns a zero previous month into NULL, and dividing by NULL gives NULL. So Nagpur's November, up from nothing, has no percentage, and neither has Pune's December, nothing after nothing. The first month has no previous row at all, so `lag` itself returns NULL.
- **The sort trap.** The query sorts by `filled.month`, not by `month`. The select list gives the formatted text the name `month`, and in PostgreSQL a bare name in `ORDER BY` that matches an output column means that output column, so `ORDER BY month` would sort the text alphabetically:

```sql
SELECT to_char(month, 'Mon YYYY') AS month
FROM generate_series(date '2026-09-01', date '2026-12-01', interval '1 month') AS g(month)
ORDER BY month;
```

```text
  month
----------
 Dec 2026
 Nov 2026
 Oct 2026
 Sep 2026
(4 rows)
```

To truncate a date to its month in other databases, use `DATETRUNC(month, d)` in SQL Server 2022 and later, `TRUNC(d, 'MM')` in Oracle, and `DATE_FORMAT(d, '%Y-%m-01')` in MySQL, which returns text. For the grid, SQL Server's `GENERATE_SERIES` produces only numbers, so add them to a start date with `DATEADD(month, value, '2026-09-01')`; Oracle uses `ADD_MONTHS` with `CONNECT BY LEVEL <= 4`, and MySQL a recursive CTE.

> **Professional note:** Purchase spend is lumpy: PO-5002 alone is 90% of Nagpur's September. Month-on-month percentages of lumpy data jump around and alarm people for no reason. Finance often prefers rolling three-month totals, or a comparison with the same month last year.

### Problem 7 — Approval turnaround

**Grain:** one row per plant.

```sql
SELECT plant_code,
       count(approved_at) AS approved,
       round((percentile_cont(0.5) WITHIN GROUP (ORDER BY hours))::numeric, 1) AS median_h,
       round((percentile_cont(0.9) WITHIN GROUP (ORDER BY hours))::numeric, 1) AS p90_h,
       count(*) FILTER (WHERE approved_at IS NULL
                          AND raised_at < timestamptz '2026-12-18 12:00' - interval '48 hours')
         AS waiting_over_48h
FROM (
  SELECT plant_code, raised_at, approved_at,
         extract(epoch FROM approved_at - raised_at) / 3600 AS hours   -- NULL while waiting
  FROM requisitions
) r
GROUP BY plant_code
ORDER BY plant_code;
```

- `percentile_cont(0.5) WITHIN GROUP (ORDER BY hours)` is the median: half the approvals were faster, half slower. It is an *ordered-set aggregate*: it sorts each group's values and, when their number is even, interpolates between the two middle ones. Nagpur's six approvals took 2, 5, 8, 20, 30 and 50 hours, so its median lies halfway between 8 and 20: 14.0.
- Like other aggregates, it ignores NULLs, so the requisitions still waiting, whose `hours` is NULL, do not distort it. The query counts them separately: only R-107, raised on 15 December, has waited more than 48 hours.
- `count(approved_at)` counts approved requisitions only, where `count(*)` would count every row.
- The cast to `numeric` is needed because `percentile_cont` returns `double precision`, and PostgreSQL's two-argument `round` exists only for `numeric`:

```sql
SELECT round(percentile_cont(0.5) WITHIN GROUP (
         ORDER BY extract(epoch FROM approved_at - raised_at) / 3600), 1) AS median_h
FROM requisitions;
```

```text
ERROR:  function round(double precision, integer) does not exist
DETAIL:  No function of that name accepts the given argument types.
HINT:  You might need to add explicit type casts.
```

Older PostgreSQL versions word this message differently, but the fix is the same cast.

**Median against mean.** Here is the mean:

```sql
SELECT plant_code,
       round(avg(extract(epoch FROM approved_at - raised_at) / 3600), 1) AS mean_h
FROM requisitions
GROUP BY plant_code
ORDER BY plant_code;
```

```text
 plant_code | mean_h
------------+--------
 NGP1       |   19.2
 PUN1       |   20.0
(2 rows)
```

By the mean, Pune (20.0 hours) is slower than Nagpur (19.2). By the median, Pune approves a typical requisition in 3.5 hours, four times faster than Nagpur's 14. One requisition explains the difference: R-204 was raised at 09:00 on Friday 4 December and approved at 09:00 on Monday, 72 hours later. One outlier moves the mean a long way; the median hardly notices it.

Report the median for "typical", and a high percentile for commitments. "90% of requisitions are approved within 40 hours" is the shape of a service-level target, and Pune's 90th percentile, 51.6 hours, shows the weekend problem that its median hides. Should the weekend count at all? Service levels usually count working hours, which needs a calendar table of working periods; these are calendar hours. Ask.

`percentile_disc` is the other variant: it returns a value that actually occurs in the data instead of interpolating. PostgreSQL can also take percentiles of intervals, which reads well in a report:

```sql
SELECT plant_code,
       percentile_cont(0.5) WITHIN GROUP (ORDER BY approved_at - raised_at) AS median_wait
FROM requisitions
GROUP BY plant_code
ORDER BY plant_code;
```

```text
 plant_code | median_wait
------------+-------------
 NGP1       | 14:00:00
 PUN1       | 03:30:00
(2 rows)
```

Oracle has the same `PERCENTILE_CONT … WITHIN GROUP` aggregate, and `MEDIAN`. SQL Server has `PERCENTILE_CONT` only as a window function, so it needs `OVER (PARTITION BY plant_code)` and a `DISTINCT` to collapse the repeated rows. MySQL has no percentile function: number the rows with `ROW_NUMBER()`, count them with `COUNT(*) OVER (…)`, and average the middle one or two.

### Problem 8 — Dead stock

**Grain:** one row per Nagpur item with stock on hand and no movement for 90 days.

```sql
WITH on_hand AS (
  SELECT item_code, sum(qty) AS qty, max(moved_at) AS last_moved
  FROM stock_movements
  WHERE plant_code = 'NGP1'
  GROUP BY item_code
)
SELECT o.item_code, o.qty AS on_hand, o.last_moved::date AS last_moved,
       round(o.qty * i.standard_cost, 2) AS value
FROM on_hand o
JOIN items i USING (item_code)
WHERE o.qty > 0
  AND o.last_moved < timestamptz '2026-12-18' - interval '90 days'
ORDER BY value DESC;
```

- One pass over the ledger gives each item's balance (`sum(qty)`) and its last movement (`max(moved_at)`).
- The cut-off is computed from constants: 90 days before 18 December is 19 September.
- The value is at standard cost, the usual basis for this report.

**What counts as moving?** This solution counts any movement. Many plants define dead stock by consumption instead: no issue in the period, because a receipt or a count adjustment does not mean that anyone used the item. That definition gives a different list:

```sql
WITH per_item AS (
  SELECT item_code, sum(qty) AS on_hand,
         max(moved_at) FILTER (WHERE movement_type = 'ISSUE') AS last_issue
  FROM stock_movements
  WHERE plant_code = 'NGP1'
  GROUP BY item_code
)
SELECT item_code, on_hand, last_issue::date AS last_issue
FROM per_item
WHERE on_hand > 0
  AND (last_issue IS NULL OR last_issue < timestamptz '2026-12-18' - interval '90 days')
ORDER BY item_code;
```

```text
  item_code   | on_hand | last_issue
--------------+---------+------------
 GASKET-150   |  48.000 | 2026-07-01
 IMPELLER-200 |  40.000 |
 OIL-HYD      |  40.000 |
 STATOR-5KW   |  20.000 |
(4 rows)
```

Now the 40 impellers, received in October and never used, are on the list, which is probably right: ₹58,000 of stock nobody has touched. But the stators received two days ago are on it too, which is plainly wrong. So the consumption definition also needs the stock to be older than the period, and that is what stock ageing (Problem 11) measures.

Note the `last_issue IS NULL OR` as well. Without it, items that were never issued, the deadest stock of all, would vanish, because comparing NULL with a date gives unknown (Chapter 21's section on NULL).

> **Professional note:** Write the definition on the report itself: "no movement of any kind since 19 September". Otherwise every reader assumes their own definition, and the report gets the blame for the difference.

### Problem 9 — Stock at month end

**Grain:** one row per item with a non-zero balance at Nagpur at the end of 30 November.

```sql
SELECT m.item_code, sum(m.qty) AS on_hand,
       round(sum(m.qty) * i.standard_cost, 2) AS value
FROM stock_movements m
JOIN items i USING (item_code)
WHERE m.plant_code = 'NGP1'
  AND m.moved_at < timestamptz '2026-12-01 00:00+05:30'   -- the end of 30 November, plant time
GROUP BY m.item_code, i.standard_cost
HAVING sum(m.qty) <> 0
ORDER BY m.item_code;
```

- **A ledger stores movements, not balances.** The balance at any moment is the sum of every movement before it, so an as-of query is a sum with a time filter.
- **The upper bound is exclusive.** `< '2026-12-01 00:00+05:30'` takes everything up to the last instant of 30 November and nothing from 1 December. The tempting `<= '2026-11-30'` means "up to midnight at the *start* of 30 November", and silently drops the whole last day:

```sql
SELECT sum(qty) FILTER (WHERE moved_at <= '2026-11-30') AS up_to_and_including_30_nov,
       sum(qty) FILTER (WHERE moved_at <  '2026-12-01') AS before_1_dec
FROM stock_movements
WHERE plant_code = 'NGP1' AND item_code = 'CABLE-4C';
```

```text
 up_to_and_including_30_nov | before_1_dec
----------------------------+--------------
                    300.000 |      275.000
(1 row)
```

The 25 metres of cable issued at 16:00 on 30 November are missing from the first column.

- **The offset is explicit.** `+05:30` pins the boundary to plant time, whatever the session's time zone. Without it, an application server running in UTC would end the month at 05:30 the next morning, plant time.
- **`HAVING sum(m.qty) <> 0`** drops items with no stock but keeps the negative one. Hiding it would hide the problem that Problem 10 investigates.

> **In the enterprise:** ERP systems do not recompute month-end stock from the whole ledger every time. They close the period and store a snapshot of quantities and values, for two reasons: the ledger grows for ever, and a movement posted late with an earlier date would change a figure that finance has already reported. A query like this one is how you check a snapshot. Note also that this solution values the stock at *today's* standard cost; a month-end valuation needs the cost that applied in November, which means a price history with valid-from dates.

### Problem 10 — The first negative balance

**Grain:** one row per plant and item whose balance ever went below zero.

```sql
WITH running AS (
  SELECT id, plant_code, item_code, moved_at, reference, qty,
         sum(qty) OVER (PARTITION BY plant_code, item_code ORDER BY moved_at, id
                        ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW) AS balance
  FROM stock_movements
)
SELECT DISTINCT ON (plant_code, item_code)
       plant_code, item_code, to_char(moved_at, 'DD Mon HH24:MI') AS moved, reference,
       qty, balance
FROM running
WHERE balance < 0
ORDER BY plant_code, item_code, moved_at, id;
```

- **Window first, then filter.** The running balance is a window function, and window functions are computed after `WHERE`, so `WHERE sum(qty) OVER (…) < 0` is not allowed. Compute the balance in a CTE and filter outside it.
- **A unique order and a `ROWS` frame.** Ordered by `moved_at` alone with the default `RANGE` frame, movements that share a timestamp would all show the balance after the last of them: Chapter 21's running-balance trap. Adding `id` makes the order unique, and `ROWS` states the frame you mean.
- **`DISTINCT ON (plant_code, item_code)`** keeps the first row of each group in `ORDER BY` order, here the earliest negative balance; the `id` at the end of the `ORDER BY` makes "first" unambiguous. `DISTINCT ON` is PostgreSQL-only. The portable version numbers the negative rows and keeps number 1:

```sql
WITH running AS (
  SELECT id, plant_code, item_code, moved_at, reference, qty,
         sum(qty) OVER (PARTITION BY plant_code, item_code ORDER BY moved_at, id
                        ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW) AS balance
  FROM stock_movements
),
negative AS (
  SELECT r.*,
         row_number() OVER (PARTITION BY plant_code, item_code ORDER BY moved_at, id) AS n
  FROM running r
  WHERE balance < 0
)
SELECT plant_code, item_code, moved_at, reference, qty, balance
FROM negative
WHERE n = 1
ORDER BY plant_code, item_code;
```

```text
 plant_code | item_code  |         moved_at          | reference |   qty   | balance
------------+------------+---------------------------+-----------+---------+---------
 NGP1       | GASKET-200 | 2026-11-18 14:00:00+05:30 | WO-3003   | -24.000 | -10.000
 PUN1       | ROTOR-5KW  | 2026-10-18 08:00:00+05:30 | WO-4001   |  -5.000 |  -5.000
(2 rows)
```

**What the two rows mean.** The query finds the symptom; people find the cause.

- **Pune, rotors.** Five rotors were issued to WO-4001 at 08:00 on 18 October, but the receipt that brought them in, GRN-1006, was posted at 15:00 on 19 October. The motors were built, so the rotors were physically there: the paperwork ran a day behind the shop floor. The cure is a process one: post receipts when the goods arrive.
- **Nagpur, gaskets.** The ledger issued 204 gaskets from the 194 accepted. The cycle count on 17 December (the `ADJUST` of +40, reference CC-0012) found 40 more gaskets on the shelf than the ledger showed, so the shelf was right and the ledger wrong: either an issue was recorded with too large a quantity, or a receipt was never recorded. To find out which, compare each work order's issues with what its BOM requires, and talk to the stores.

> **In the enterprise:** Most ERP systems can be configured to refuse any posting that would take stock below zero. Some plants allow negative stock anyway, so that late paperwork does not stop production, and review a report like this one every day.

### Problem 11 — Stock ageing

**Grain:** one row per Nagpur item with stock on hand.

```sql
WITH on_hand AS (
  SELECT item_code, sum(qty) AS qty
  FROM stock_movements
  WHERE plant_code = 'NGP1'
  GROUP BY item_code
  HAVING sum(qty) > 0
),
layers AS (                                       -- every receipt, newest first
  SELECT item_code, moved_at::date AS received_on, qty,
         sum(qty) OVER (PARTITION BY item_code ORDER BY moved_at DESC, id DESC
                        ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW) AS up_to_here
  FROM stock_movements
  WHERE plant_code = 'NGP1' AND movement_type = 'RECEIPT'
),
remaining AS (
  SELECT l.item_code, l.received_on,
         least(l.qty, o.qty - (l.up_to_here - l.qty)) AS qty    -- what is left of this layer
  FROM layers l
  JOIN on_hand o USING (item_code)
  WHERE l.up_to_here - l.qty < o.qty              -- newer receipts do not cover all stock
)
SELECT item_code,
       coalesce(sum(qty) FILTER (WHERE date '2026-12-18' - received_on <= 30), 0) AS d0_30,
       coalesce(sum(qty) FILTER (WHERE date '2026-12-18' - received_on BETWEEN 31 AND 90), 0)
         AS d31_90,
       coalesce(sum(qty) FILTER (WHERE date '2026-12-18' - received_on > 90), 0) AS over_90
FROM remaining
GROUP BY item_code
ORDER BY item_code;
```

Under FIFO, the stock on hand consists of the *newest* receipts. So walk an item's receipts from newest to oldest, keeping a running total, until the total covers the stock on hand. Here is BOLT-M10, with 1,725 on hand (3,000 received, 1,260 issued, 15 scrapped):

| Received | Quantity | `up_to_here` | Covered by newer receipts | Left of this receipt |
|---|---|---|---|---|
| 14 Nov | 1,000 | 1,000 | 0 | least(1,000, 1,725 − 0) = 1,000 |
| 9 Sep | 2,000 | 3,000 | 1,000 | least(2,000, 1,725 − 1,000) = 725 |

`up_to_here - qty` is how much of the stock the newer receipts already cover. While that is below the stock on hand, the receipt still contributes: either all of it or just what is needed to reach the stock on hand. On 18 December the November receipt is 34 days old and the September one 100 days old, which gives the BOLT-M10 row: 1,000 in 31–90 days and 725 over 90.

- The window orders by `moved_at DESC, id DESC`, a unique order, with a `ROWS` frame, for the same reasons as in Problem 10.
- `FILTER` sorts the remaining quantities into the three age buckets in one pass. `BETWEEN 31 AND 90` includes both ends, so the buckets neither overlap nor leave gaps.
- Only receipts are layers. Treating GASKET-200's +40 adjustment on 17 December as a layer would make all 30 gaskets look one day old, when they have been on the shelf since September.

> **Caution:** FIFO is how the stores *should* issue, not proof that they did. If the ERP records batches with their receipt dates, age the batches instead: that answer is a fact rather than an assumption.

### Problem 12 — Schedule adherence

**Grain:** one row per plant.

```sql
SELECT plant_code,
       count(*) AS started,
       count(*) FILTER (WHERE actual_start <= planned_start + interval '30 minutes')
         AS on_time,
       round(100.0 * count(*) FILTER (WHERE actual_start <= planned_start
                                                            + interval '30 minutes')
             / count(*), 1) AS on_time_pct,
       round(avg(extract(epoch FROM actual_start - planned_start) / 60)
               FILTER (WHERE actual_start > planned_start + interval '30 minutes'), 1)
         AS avg_minutes_late
FROM work_orders
WHERE actual_start IS NOT NULL
GROUP BY plant_code
ORDER BY plant_code;
```

- `WHERE actual_start IS NOT NULL` keeps the orders that have started. The two planned orders cannot be late yet.
- `FILTER` computes counts and averages over different subsets in one pass. The portable form puts a `CASE` inside the aggregate, as in `count(CASE WHEN … THEN 1 END)`, which works because aggregates skip the NULL that the `CASE` returns otherwise.
- `100.0 *` makes the division decimal. In PostgreSQL and SQL Server, dividing an integer by an integer truncates: `100 * 1 / 3` is 33.
- `extract(epoch FROM …) / 60` turns an interval into minutes. SQL Server uses `DATEDIFF(minute, planned_start, actual_start)`, and MySQL `TIMESTAMPDIFF(MINUTE, planned_start, actual_start)`.
- **Pune's average delay is empty, and it should be.** No Pune order started late, so there is no delay to average. Zero would claim that the late orders were on average zero minutes late; NULL says there were none. Show it as a dash on a dashboard, not as 0.

Nagpur's late orders started 65 and 150 minutes late, which averages 107.5. Pune's WO-4001 started ten minutes *early*, which counts as on time. The 30-minute tolerance appears three times in the query; in an application it would be one parameter, or a column in the plant's settings.

### Problem 13 — Defect Pareto

**Grain:** one row per defect code.

```sql
WITH by_code AS (
  SELECT defect_code, sum(qty) AS defects
  FROM inspection_defects
  GROUP BY defect_code
),
ranked AS (
  SELECT defect_code, defects,
         sum(defects) OVER (ORDER BY defects DESC, defect_code
                            ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW) AS running,
         sum(defects) OVER () AS total
  FROM by_code
)
SELECT defect_code, defects,
       round(100.0 * running / total, 1) AS cumulative_pct,
       100.0 * (running - defects) / total < 80 AS vital_few     -- before this row: under 80%
FROM ranked
ORDER BY defects DESC, defect_code;
```

- Aggregate first, to one row per code, then run windows over the aggregates: `sum(defects) OVER (ORDER BY …)` is the running total and `sum(defects) OVER ()` the grand total, in the same pass.
- The window orders by `defects DESC, defect_code`. Without the tie-breaker, two codes with the same count could swap places between runs, and their cumulative percentages with them.
- **The row that crosses 80% belongs to the vital few.** LEAK and BURR together are 65.7% of the defects; only with DIM does the set reach 80% (82.9%). So the test looks at the percentage *before* each row: a code is vital if the codes above it have not yet reached 80%. Filtering on `cumulative_pct <= 80` would stop at BURR and produce a "vital few" that covers only two-thirds of the defects.

A Pareto chart, bars for the counts with the cumulative line drawn over them, is a standard quality tool. The production dashboard in Chapter 51 draws one from data like this.

### Problem 14 — Material cost roll-up

**Grain:** one row per item the plant makes.

```sql
WITH RECURSIVE explosion AS (
  SELECT b.parent_code AS root, b.child_code AS item_code, b.qty_per::numeric AS qty
  FROM bom_lines b
  JOIN items p ON p.item_code = b.parent_code AND p.procurement = 'MAKE'
  UNION ALL
  SELECT e.root, b.child_code, e.qty * b.qty_per
  FROM explosion e
  JOIN bom_lines b ON b.parent_code = e.item_code
)
SELECT e.root AS item_code,
       round(sum(e.qty * i.standard_cost), 2) AS material_cost,
       r.standard_cost,
       r.standard_cost - round(sum(e.qty * i.standard_cost), 2) AS labour_and_overhead
FROM explosion e
JOIN items i ON i.item_code = e.item_code AND i.procurement = 'BUY'  -- price bought parts only
JOIN items r ON r.item_code = e.root
GROUP BY e.root, r.standard_cost
ORDER BY e.root;
```

- **Carry the root.** The anchor starts one explosion for each made item and records that item as `root`; the recursive step passes `root` down unchanged. Without it, each exploded row would know its own item but not which top-level item it belongs to, and the totals could not be grouped.
- **Quantities multiply down the levels, then add up across paths.** A pump needs 8 bolts itself, 4 inside its motor and 6 inside its casing. The explosion produces three bolt rows for `PUMP-100`, with quantities 8, 4 and 6, and the `sum` adds them.
- **The `::numeric` cast in the anchor** avoids the type mismatch from Chapter 21's where-used query: `qty_per` is `numeric(12,3)`, the recursive product is plain `numeric`, and a recursive CTE needs the same type on both sides of `UNION ALL`.
- **Price only the bought parts.** A made component's standard cost already includes its own components, so pricing every row counts the motor twice: once at its own standard cost, and again through its stator, rotor and bolts:

```sql
WITH RECURSIVE explosion AS (
  SELECT b.child_code AS item_code, b.qty_per::numeric AS qty
  FROM bom_lines b
  WHERE b.parent_code = 'PUMP-100'
  UNION ALL
  SELECT b.child_code, e.qty * b.qty_per
  FROM explosion e
  JOIN bom_lines b ON b.parent_code = e.item_code
)
SELECT round(sum(e.qty * i.standard_cost), 2) AS wrong_material_cost
FROM explosion e
JOIN items i USING (item_code);           -- prices MOTOR-5KW and CASING-200 as well
```

```text
 wrong_material_cost
---------------------
            23941.50
(1 row)
```

That would make the material alone ₹23,941.50 for a pump whose entire standard cost is ₹18,500.00: the kind of number that should make you stop and check before anyone else sees it.

A cost roll-up in an ERP also adds the labour and overhead of each routing operation. This query does only the material part, and the difference from the standard cost is what the standard allows for everything else.

### Problem 15 — Reorder check

**Grain:** one row per bought item whose projected stock falls below its reorder level.

```sql
WITH RECURSIVE demand_tree AS (
  SELECT b.child_code AS item_code, w.qty_planned * b.qty_per AS qty
  FROM work_orders w
  JOIN bom_lines b ON b.parent_code = w.item_code
  WHERE w.plant_code = 'NGP1' AND w.status = 'PLANNED'
  UNION ALL
  SELECT b.child_code, d.qty * b.qty_per
  FROM demand_tree d
  JOIN bom_lines b ON b.parent_code = d.item_code
),
demand AS (
  SELECT item_code, sum(qty) AS qty FROM demand_tree GROUP BY item_code
),
on_hand AS (
  SELECT item_code, sum(qty) AS qty
  FROM stock_movements
  WHERE plant_code = 'NGP1'
  GROUP BY item_code
),
on_order AS (
  SELECT l.item_code, sum(greatest(l.qty - coalesce(g.accepted, 0), 0)) AS qty
  FROM purchase_orders po
  JOIN po_lines l USING (po_no)
  LEFT JOIN (SELECT po_no, line_no, sum(qty_received - qty_rejected) AS accepted
             FROM goods_receipts
             GROUP BY po_no, line_no) g USING (po_no, line_no)
  WHERE po.plant_code = 'NGP1' AND po.status = 'OPEN'
  GROUP BY l.item_code
),
projection AS (
  SELECT i.item_code, i.reorder_level,
         coalesce(h.qty, 0) AS on_hand, coalesce(o.qty, 0) AS on_order,
         coalesce(d.qty, 0) AS demand,
         coalesce(h.qty, 0) + coalesce(o.qty, 0) - coalesce(d.qty, 0) AS projected
  FROM items i
  LEFT JOIN on_hand h USING (item_code)
  LEFT JOIN on_order o USING (item_code)
  LEFT JOIN demand d USING (item_code)
  WHERE i.procurement = 'BUY'
)
SELECT item_code, on_hand, on_order, round(demand, 3) AS demand,
       round(projected, 3) AS projected, reorder_level,
       round(reorder_level - projected, 3) AS short_by
FROM projection
WHERE projected < reorder_level
ORDER BY item_code;
```

Read the query one CTE at a time, in the order you would build it:

1. **`demand_tree`** explodes the planned work orders through the BOM, multiplying quantities: 25 pumps (WO-3005) need 25 motors, which need 25 stators; 10 motors (WO-3006) need 10 more.
2. **`demand`** totals the requirement per item: 35 stators, 35 rotors, and 50 gaskets (2 for each of the 25 pump casings).
3. **`on_hand`** is the current balance from the ledger.
4. **`on_order`** is what the open orders still owe: ordered minus accepted, line by line. `greatest(…, 0)` stops an over-delivered line from reducing the total.
5. **`projection`** starts from `items`, so every bought item appears even with no stock, no orders or no demand, and `coalesce` turns the missing parts into zeros.

Build long queries this way, and look at each CTE's output before writing the next: replace the final `SELECT` with `SELECT * FROM demand` and run it. Mistakes in a long query are found by checking intermediate results, not by staring at the final one.

The `0` and `0.000` in the result are the same number. `0` is the integer literal from `coalesce`, for an item with no open order line at all; `0.000` comes from arithmetic on `numeric(12,3)` values, because the stator line of PO-5006 was ordered 20 and received 20.

A planner would add two observations. The 20 rotors on order are PO-5006 line 2, already overdue (Problem 2), so the real position is worse than the projection. And Pune holds 14 rotors and 20 stators, so a transfer between the plants may be faster than a new purchase order. The query looked only at Nagpur because the planner asked about Nagpur, but a good answer mentions Pune.

> **Caution:** This is MRP reduced to its core. A real planning run also handles *when* supply and demand happen (the impellers due on 20 December arrive before the pump order starts on the 21st; a late delivery would not), lead times, safety stock, lot sizes, scrap, and stock of made sub-assemblies. Chapter 45 describes MRP in an ERP. A query like this is still a useful sanity check on what a planning run produced.
