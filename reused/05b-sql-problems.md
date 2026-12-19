# Module 5B · SQL Interview Problems — explained line by line

> All queries are PostgreSQL syntax and were run against the sample data below (outputs shown are real). Practise writing each one **by hand** before looking. Say your logic out loud: interviewers grade the reasoning.

## Sample data

```
departments                employees
id | name                  id | name  | salary | department_id | manager_id
1  | Engineering           1  | Asha  | 200000 | 1             | NULL   (CEO)
2  | Sales                 2  | Ravi  | 150000 | 1             | 1
3  | HR                    3  | Kiran | 150000 | 1             | 1
                           4  | Meera |  90000 | 1             | 2
                           5  | John  | 120000 | 2             | 1
                           6  | Priya | 130000 | 2             | 5      ← earns more than manager John
                           7  | Sam   |  80000 | 2             | 5
                           8  | Neha  |  70000 | 3             | 1
                           9  | Arjun |  85000 | 1             | 2
                           10 | Zara  |  60000 | 2             | 5

customers                          orders                                    order_items
id | name   | email                id  | customer_id | total | created_at    order_id | product_id | qty | unit_price
1  | Asha   | asha@x.com           101 | 1           | 500   | 2025-01-01    101      | 1 (Shoes)  | 1   | 2000
2  | Ravi   | ravi@x.com           102 | 1           | 300   | 2025-01-02    101      | 3 (Shirt)  | 2   | 800
3  | Meera  | meera@x.com          103 | 2           | 900   | 2025-01-02    102      | 2 (Watch)  | 1   | 5000
4  | Ravi K | RAVI@x.com  ← dup    104 | 4           | 200   | 2025-01-03    103      | 1 (Shoes)  | 2   | 2000
5  | Dev    | dev@x.com            105 | 1           | 100   | 2025-01-05    104      | 3 (Shirt)  | 1   | 800
                                                                             105      | 2 (Watch)  | 1   | 4500
```

### Problem-solving template (say this structure out loud)
1. **Clarify:** ties? NULL if not found? distinct values? case sensitivity?
2. **Grain:** what does one output row represent?
3. **Build up:** FROM/JOIN → WHERE → GROUP BY → HAVING → SELECT → ORDER BY.
4. **Edge cases:** empty tables, NULLs, duplicates.
5. **Performance:** what index would this need?

---

## Q1. Second-highest salary 🔴

**Ask first:** "If two people share the top salary, is the second-highest the next *distinct* value? And should I return NULL if there isn't one?" (Usually yes and yes.)

### Solution A: MAX below the MAX (portable, NULL-safe)
```sql
SELECT MAX(salary) AS second_highest        -- 3. highest of what's left
FROM employees
WHERE salary < (                             -- 2. keep only salaries strictly below...
  SELECT MAX(salary) FROM employees          -- 1. ...the top salary (200000)
);
```
| Line | Explanation |
|---|---|
| 1 (inner) | Finds the top salary: 200000 |
| 2 | Filters out every row with the top salary (handles ties at the top) |
| 3 | The max of the remaining rows is the 2nd highest distinct salary. If nothing remains, `MAX` of an empty set = **NULL** (desired) |

**Result:** `150000`

### Solution B: DISTINCT + OFFSET (wrapped so it returns NULL, not empty)
```sql
SELECT (
  SELECT DISTINCT salary          -- distinct: ties count once
  FROM employees
  ORDER BY salary DESC            -- highest first
  LIMIT 1 OFFSET 1                -- skip 1, take 1
) AS second_highest;              -- outer SELECT turns "no rows" into NULL
```

### Solution C: DENSE_RANK (generalizes to N)
```sql
SELECT DISTINCT salary AS second_highest
FROM (
  SELECT salary, DENSE_RANK() OVER (ORDER BY salary DESC) AS rnk   -- 200000→1, 150000→2, 150000→2, 130000→3
  FROM employees
) ranked
WHERE rnk = 2;
```
**Why DENSE_RANK and not RANK/ROW_NUMBER:** with salaries 200, 150, 150, 130: ROW_NUMBER gives 150 rank 2 *and* 3 (one of them arbitrary); RANK gives 130 rank **4** (gap); DENSE_RANK gives 1, 2, 2, **3**: exactly "Nth distinct".

**Complexity:** A is two passes (or two index lookups with an index on salary). Index on `salary` makes all fast.

---

## Q2. Nth-highest salary 🔴

```sql
-- Parameterized query (from Node: pool.query(sql, [n]))
SELECT DISTINCT salary
FROM (
  SELECT salary, DENSE_RANK() OVER (ORDER BY salary DESC) AS rnk
  FROM employees
) ranked
WHERE rnk = $1;                    -- n = 3 → 130000
```

```sql
-- As a PostgreSQL function returning NULL when N exceeds distinct salaries
CREATE OR REPLACE FUNCTION nth_highest_salary(n INT) RETURNS INT AS $$
  SELECT DISTINCT salary FROM employees
  ORDER BY salary DESC
  LIMIT 1 OFFSET n - 1;            -- skip N-1 distinct salaries
$$ LANGUAGE sql;

SELECT nth_highest_salary(3);      -- 130000
```

**Result (N=3):** `130000` (distinct salaries: 200000, 150000, **130000**, 120000, …)

**Edge cases to mention:** N ≤ 0 (validate), N larger than the count (return NULL), ties (DENSE_RANK).

---

## Q3. Find duplicate records 🔴

```sql
-- Table with exact duplicate rows (e.g., a bad CSV import)
-- users_import(id, name, email, phone)

-- 3a. Which value combinations are duplicated, and how many times?
SELECT name, email, phone, COUNT(*) AS copies
FROM users_import
GROUP BY name, email, phone        -- group by every column that defines "same record"
HAVING COUNT(*) > 1;               -- keep groups with more than one row

-- 3b. Show every duplicate ROW (with ids) using a window count
SELECT *
FROM (
  SELECT u.*, COUNT(*) OVER (PARTITION BY name, email, phone) AS copies
  FROM users_import u
) t
WHERE copies > 1
ORDER BY email, id;

-- 3c. DELETE duplicates, keep the lowest id of each group
DELETE FROM users_import
WHERE id IN (
  SELECT id FROM (
    SELECT id,
           ROW_NUMBER() OVER (PARTITION BY name, email, phone ORDER BY id) AS rn  -- 1 = keeper
    FROM users_import
  ) t
  WHERE rn > 1                     -- everything after the first is a duplicate
);
```
**Line-by-line (3c):** PARTITION BY the duplicate-defining columns → each group numbered 1, 2, 3 ordered by id → rows with rn > 1 are extra copies → delete those ids.

**Prevent it:** add a `UNIQUE` constraint/index after cleanup.

---

## Q4. Employees earning more than their managers 🔴 (self join)

```sql
SELECT e.name   AS employee,
       e.salary,
       m.name   AS manager,
       m.salary AS manager_salary
FROM employees e                   -- e = the employee "copy" of the table
JOIN employees m                   -- m = the manager "copy" of the SAME table
  ON m.id = e.manager_id           -- link each employee to their manager's row
WHERE e.salary > m.salary;         -- compare across the two copies
```

| Line | Explanation |
|---|---|
| `FROM employees e JOIN employees m` | Self join: the table plays two roles via aliases |
| `ON m.id = e.manager_id` | INNER JOIN drops the CEO (no manager), which is what we want here |
| `WHERE e.salary > m.salary` | Row-level comparison between employee and manager |

**Result:**
| employee | salary | manager | manager_salary |
|---|---|---|---|
| Priya | 130000 | John | 120000 |

**Index:** `employees(manager_id)` (FK column).

---

## Q5. Highest salary in each department 🔴

**Clarify:** return *the employees* who earn the max (ties → all of them), with department name.

### Solution A: GROUP BY in a subquery + tuple IN
```sql
SELECT d.name AS department, e.name AS employee, e.salary
FROM employees e
JOIN departments d ON d.id = e.department_id                  -- department name
WHERE (e.department_id, e.salary) IN (                         -- employee's (dept, salary) pair...
  SELECT department_id, MAX(salary)                            -- ...must match that dept's max
  FROM employees
  GROUP BY department_id
)
ORDER BY d.name;
```

### Solution B: window function (also easy to switch to "top N")
```sql
SELECT department, employee, salary
FROM (
  SELECT d.name AS department, e.name AS employee, e.salary,
         RANK() OVER (PARTITION BY e.department_id ORDER BY e.salary DESC) AS rnk  -- restart per dept
  FROM employees e
  JOIN departments d ON d.id = e.department_id
) ranked
WHERE rnk = 1                       -- RANK keeps ties for first place
ORDER BY department;
```

**Result:**
| department | employee | salary |
|---|---|---|
| Engineering | Asha | 200000 |
| HR | Neha | 70000 |
| Sales | Priya | 130000 |

> ⚠️ Common wrong answer: `SELECT department_id, name, MAX(salary) FROM employees GROUP BY department_id`: `name` isn't grouped/aggregated (error in PG; arbitrary value in old MySQL).

---

## Q6. Top 3 salaries per department 🔴 (LeetCode "Department Top Three Salaries")

**Clarify:** "top 3 *distinct* salaries" (ties included) → DENSE_RANK. If they want exactly 3 *people*, use ROW_NUMBER.

```sql
WITH ranked AS (                                                   -- 1. CTE for readability
  SELECT d.name AS department,
         e.name AS employee,
         e.salary,
         DENSE_RANK() OVER (
           PARTITION BY e.department_id                            -- 2. rank restarts per department
           ORDER BY e.salary DESC                                  -- 3. highest salary = rank 1
         ) AS rnk
  FROM employees e
  JOIN departments d ON d.id = e.department_id
)
SELECT department, employee, salary, rnk
FROM ranked
WHERE rnk <= 3                                                     -- 4. filter AFTER ranking (can't use window fn in WHERE directly)
ORDER BY department, salary DESC;
```

**Result:**
| department | employee | salary | rnk |
|---|---|---|---|
| Engineering | Asha | 200000 | 1 |
| Engineering | Ravi | 150000 | 2 |
| Engineering | Kiran | 150000 | 2 |
| Engineering | Meera | 90000 | 3 |
| HR | Neha | 70000 | 1 |
| Sales | Priya | 130000 | 1 |
| Sales | John | 120000 | 2 |
| Sales | Sam | 80000 | 3 |

Note Engineering returns **4 people** because Ravi and Kiran tie: that's the "distinct salary" interpretation. Arjun (85000) is 4th distinct → excluded.

**Why the CTE/subquery?** Window functions are computed in the SELECT step, after WHERE, so you must filter in an outer query.

---

## Q7. Customers who never placed an order 🔴

```sql
-- A. LEFT JOIN anti-join
SELECT c.id, c.name
FROM customers c
LEFT JOIN orders o ON o.customer_id = c.id     -- keep ALL customers; o.* NULL when no order
WHERE o.id IS NULL;                             -- only those with no matching order

-- B. NOT EXISTS (often the clearest, and NULL-safe)
SELECT c.id, c.name
FROM customers c
WHERE NOT EXISTS (
  SELECT 1 FROM orders o WHERE o.customer_id = c.id   -- correlated: any order for this customer?
);

-- C. NOT IN (works only if orders.customer_id can never be NULL!)
SELECT id, name FROM customers
WHERE id NOT IN (SELECT customer_id FROM orders);
```

**Result:** `(3, Meera)`, `(5, Dev)`

**Explain the NOT IN trap:** if the subquery returns any NULL, `id NOT IN (1, 2, NULL)` evaluates to UNKNOWN for every row → **zero rows returned**. NOT EXISTS doesn't have this problem. Modern planners execute A and B as the same anti-join.

---

## Q8. Running totals 🟡

```sql
SELECT id,
       customer_id,
       created_at,
       total,
       SUM(total) OVER (
         ORDER BY created_at, id                                -- order defines "so far"; id breaks ties
         ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW       -- explicit frame: all prior rows + this one
       ) AS running_total,
       SUM(total) OVER (
         PARTITION BY customer_id                               -- separate running total per customer
         ORDER BY created_at, id
       ) AS customer_running_total
FROM orders
ORDER BY created_at, id;
```

**Result:**
| id | customer_id | created_at | total | running_total | customer_running_total |
|---|---|---|---|---|---|
| 101 | 1 | 2025-01-01 | 500 | 500 | 500 |
| 102 | 1 | 2025-01-02 | 300 | 800 | 800 |
| 103 | 2 | 2025-01-02 | 900 | 1700 | 900 |
| 104 | 4 | 2025-01-03 | 200 | 1900 | 200 |
| 105 | 1 | 2025-01-05 | 100 | 2000 | 900 |

**Why `ROWS` explicitly?** The default frame with ORDER BY is `RANGE ... CURRENT ROW`, which treats **ties in the ORDER BY value as one group** (both 2025-01-02 orders would get 1700 if ordered only by date). Adding `id` and/or `ROWS` makes it row-by-row.

**Daily revenue with cumulative sum:**
```sql
SELECT day, revenue, SUM(revenue) OVER (ORDER BY day) AS cumulative
FROM (SELECT created_at::date AS day, SUM(total) AS revenue FROM orders GROUP BY 1) d;
```

**Without window functions (old-school, O(n²)):** correlated subquery `SELECT o.*, (SELECT SUM(total) FROM orders o2 WHERE o2.created_at <= o.created_at) ...`. Mention it only to show why window functions are better.

---

## Q9. Consecutive records 🟡

### 9a. Numbers that appear at least 3 times consecutively (LeetCode 180)
```
logs: id 1..7 → num 1, 1, 1, 2, 1, 2, 2
```
```sql
SELECT DISTINCT num AS consecutive_num
FROM (
  SELECT num,
         LAG(num, 1) OVER (ORDER BY id) AS prev1,   -- value 1 row before
         LAG(num, 2) OVER (ORDER BY id) AS prev2    -- value 2 rows before
  FROM logs
) t
WHERE num = prev1 AND num = prev2;                  -- 3 in a row
```
**Result:** `1` (ids 1–3). The two 2s at ids 6–7 are only 2 in a row.
**Assumes** ids are gap-free and define order; if not, use `ROW_NUMBER() OVER (ORDER BY id)` first.

### 9b. Users who logged in on 3+ consecutive days: "gaps and islands" 🔵
```
logins: user 1 → Mar 1, 2, 3, 5     user 2 → Mar 1, 3     user 3 → Mar 10, 11, 12, 13
```
**Trick:** for consecutive dates, `date − row_number` is **constant**. Each constant = one streak ("island").

| user | login_date | row_number | login_date − rn (grp) |
|---|---|---|---|
| 1 | Mar 1 | 1 | Feb 28 |
| 1 | Mar 2 | 2 | Feb 28 |
| 1 | Mar 3 | 3 | Feb 28 |
| 1 | Mar 5 | 4 | **Mar 1** ← new island |

```sql
WITH numbered AS (
  SELECT user_id,
         login_date,
         login_date - (ROW_NUMBER() OVER (PARTITION BY user_id ORDER BY login_date))::int AS grp
  FROM (SELECT DISTINCT user_id, login_date FROM logins) d      -- one row per user per day
),
streaks AS (
  SELECT user_id, grp,
         MIN(login_date) AS streak_start,
         MAX(login_date) AS streak_end,
         COUNT(*)        AS days
  FROM numbered
  GROUP BY user_id, grp                                          -- each grp = one consecutive run
)
SELECT user_id, streak_start, streak_end, days
FROM streaks
WHERE days >= 3
ORDER BY user_id;
```
**Result:**
| user_id | streak_start | streak_end | days |
|---|---|---|---|
| 1 | 2025-03-01 | 2025-03-03 | 3 |
| 3 | 2025-03-10 | 2025-03-13 | 4 |

Real-world uses: login streaks (Duolingo), consecutive failed payments, server downtime windows.

---

## Q10. Find duplicate emails 🔴

```sql
-- 10a. Which emails are duplicated? (case-insensitive: 'ravi@x.com' vs 'RAVI@x.com')
SELECT LOWER(email) AS email, COUNT(*) AS cnt
FROM customers
GROUP BY LOWER(email)
HAVING COUNT(*) > 1;
-- Result: ravi@x.com | 2

-- 10b. Which rows are the extra copies (keep the oldest id)?
SELECT id, email
FROM (
  SELECT id, email, ROW_NUMBER() OVER (PARTITION BY LOWER(email) ORDER BY id) AS rn
  FROM customers
) t
WHERE rn > 1;
-- Result: 4 | RAVI@x.com

-- 10c. Delete duplicates keeping the lowest id (PostgreSQL DELETE ... USING self-join)
DELETE FROM customers a
USING customers b
WHERE a.id > b.id                              -- a is a later copy
  AND LOWER(a.email) = LOWER(b.email);         -- of the same email

-- 10d. Prevent it forever (case-insensitive uniqueness)
CREATE UNIQUE INDEX uq_customers_email_lower ON customers (LOWER(email));
```
**Talking point:** in production, "deleting duplicates" usually means **merging** (re-pointing their orders to the kept customer first), otherwise FKs block the delete or you lose data.

---

## Q11. Joins across multiple tables 🔴

### 11a. Order summary: customer, item count, computed total, product list
```sql
SELECT o.id                               AS order_id,
       c.name                             AS customer,
       COUNT(oi.product_id)               AS line_items,     -- distinct products in the order
       SUM(oi.quantity)                   AS units,
       SUM(oi.quantity * oi.unit_price)   AS items_total,    -- price snapshot × qty
       STRING_AGG(p.name, ', ' ORDER BY p.name) AS products  -- MySQL: GROUP_CONCAT
FROM orders o
JOIN customers   c  ON c.id = o.customer_id       -- order → customer (many-to-one)
JOIN order_items oi ON oi.order_id = o.id         -- order → lines (one-to-many: rows multiply here)
JOIN products    p  ON p.id = oi.product_id       -- line → product
GROUP BY o.id, c.name                             -- collapse back to one row per order
ORDER BY o.id;
```
**Result:**
| order_id | customer | line_items | units | items_total | products |
|---|---|---|---|---|---|
| 101 | Asha | 2 | 3 | 3600 | Shirt, Shoes |
| 102 | Asha | 1 | 1 | 5000 | Watch |
| 103 | Ravi | 1 | 2 | 4000 | Shoes |
| 104 | Ravi K | 1 | 1 | 800 | Shirt |
| 105 | Asha | 1 | 1 | 4500 | Watch |

**Key insight to say out loud:** joining `order_items` **multiplies** rows (one per line). If I also did `SUM(o.total)` here, order 101's total would be counted twice (fan-out bug). Aggregate at the right grain.

### 11b. Top 5 best-selling products by revenue in the last 30 days
```sql
SELECT p.id, p.name,
       SUM(oi.quantity)                 AS units_sold,
       SUM(oi.quantity * oi.unit_price) AS revenue
FROM order_items oi
JOIN orders   o ON o.id = oi.order_id
JOIN products p ON p.id = oi.product_id
WHERE o.created_at >= now() - INTERVAL '30 days'          -- sargable range on indexed column
  AND o.status IN ('PAID', 'SHIPPED')
GROUP BY p.id, p.name
ORDER BY revenue DESC
LIMIT 5;
```
(On the sample data without the date/status filter: Watch 9500, Shoes 6000, Shirt 2400.)

### 11c. Customers who bought BOTH Shoes and Watch ("relational division")
```sql
SELECT c.id, c.name
FROM customers c
JOIN orders o       ON o.customer_id = c.id
JOIN order_items oi ON oi.order_id = o.id
JOIN products p     ON p.id = oi.product_id
WHERE p.name IN ('Shoes', 'Watch')                -- rows for either product
GROUP BY c.id, c.name
HAVING COUNT(DISTINCT p.name) = 2;                -- must have BOTH
-- Result: (1, Asha)
```

### 11d. Department headcount and payroll, including empty departments
```sql
SELECT d.name,
       COUNT(e.id)                 AS headcount,  -- COUNT(col) ignores the NULL row from LEFT JOIN → 0
       COALESCE(SUM(e.salary), 0)  AS payroll
FROM departments d
LEFT JOIN employees e ON e.department_id = d.id   -- LEFT: keep departments with no employees
GROUP BY d.id, d.name
ORDER BY payroll DESC;
-- Engineering 5 675000 | Sales 4 390000 | HR 1 70000
```
**Why `COUNT(e.id)` not `COUNT(*)`:** an empty department still produces one row (with NULLs) from the LEFT JOIN; `COUNT(*)` would say 1.

---

## Bonus quick ones (often asked as warm-ups)

```sql
-- Employees whose salary is above their department average
SELECT e.name, e.salary FROM employees e
WHERE e.salary > (SELECT AVG(salary) FROM employees WHERE department_id = e.department_id);

-- Count orders per customer including zero
SELECT c.name, COUNT(o.id) AS orders FROM customers c LEFT JOIN orders o ON o.customer_id = c.id GROUP BY c.id, c.name;

-- Latest order per customer (ROW_NUMBER = 1 pattern)
SELECT * FROM (
  SELECT o.*, ROW_NUMBER() OVER (PARTITION BY customer_id ORDER BY created_at DESC, id DESC) AS rn FROM orders o
) t WHERE rn = 1;
-- PostgreSQL shortcut: SELECT DISTINCT ON (customer_id) * FROM orders ORDER BY customer_id, created_at DESC;

-- Month-over-month revenue growth
SELECT month, revenue,
       ROUND(100.0 * (revenue - LAG(revenue) OVER (ORDER BY month)) / LAG(revenue) OVER (ORDER BY month), 1) AS growth_pct
FROM (SELECT date_trunc('month', created_at) AS month, SUM(total) AS revenue FROM orders GROUP BY 1) m;
```

---

## ⚡ SQL Problems Revision
| Problem | Pattern |
|---|---|
| 2nd / Nth highest | `MAX(...) WHERE < MAX`, or `DENSE_RANK() = N`, or `DISTINCT … LIMIT 1 OFFSET N-1` wrapped for NULL |
| Duplicates | `GROUP BY cols HAVING COUNT(*) > 1`; delete with `ROW_NUMBER() … rn > 1` |
| More than manager | Self join `e JOIN e m ON m.id = e.manager_id` |
| Max per group (with ties) | `(dept, salary) IN (SELECT dept, MAX …)` or `RANK() = 1` |
| Top N per group | `DENSE_RANK() OVER (PARTITION BY … ORDER BY … DESC) <= N` in CTE |
| Never ordered | `LEFT JOIN … IS NULL` / `NOT EXISTS` (avoid `NOT IN` with NULLs) |
| Running total | `SUM() OVER (ORDER BY …, id ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW)` |
| Consecutive | `LAG/LEAD`; streaks = gaps & islands (`date − ROW_NUMBER`) |
| Bought both X and Y | `WHERE IN (X,Y) GROUP BY HAVING COUNT(DISTINCT) = 2` |
| Multi-table | Join path follows FKs; watch fan-out; `COUNT(col)` with LEFT JOIN |
