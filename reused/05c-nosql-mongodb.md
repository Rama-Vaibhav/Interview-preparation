# Module 5C · NoSQL & MongoDB

> Must-know: **SQL vs NoSQL**, **documents/collections/BSON**, **embedding vs referencing**, **CRUD**, **when to pick MongoDB vs PostgreSQL**. Should-know: aggregation pipeline, indexes (ESR), replication, sharding, CAP.

---

## 11.1 What is NoSQL? — 🔴 P1

**NoSQL** ("not only SQL") = databases that **don't use the relational table model**. Usually: flexible schemas, horizontal scaling built in, data modelled around **access patterns**.

```mermaid
flowchart TB
    N["NoSQL families"] --> D["📄 Document<br/>MongoDB, Couchbase, Firestore<br/>JSON-like documents<br/>→ catalogs, CMS, user profiles"]
    N --> K["🔑 Key-Value<br/>Redis, DynamoDB<br/>key → value, extremely fast<br/>→ cache, sessions, carts, rate limits"]
    N --> W["📊 Wide-column<br/>Cassandra, HBase, ScyllaDB<br/>rows with dynamic columns, massive writes<br/>→ time-series, IoT, messaging at scale"]
    N --> G["🕸️ Graph<br/>Neo4j, Neptune<br/>nodes + edges<br/>→ social graphs, recommendations, fraud"]
```

🗣️ **Say:** "NoSQL is an umbrella for non-relational databases: document stores like MongoDB, key-value stores like Redis and DynamoDB, wide-column stores like Cassandra, and graph databases like Neo4j. They typically trade some relational features, like joins and rigid schemas, for flexible data models and easier horizontal scaling, and you design the data model around how the application reads it."

---

## 11.2 MongoDB Fundamentals: Documents, Collections, BSON — 🔴 P1

| SQL term | MongoDB term |
|---|---|
| Database | Database |
| Table | **Collection** |
| Row | **Document** |
| Column | Field |
| Primary key | `_id` (auto `ObjectId` if not provided) |
| JOIN | Embedding, or `$lookup` in aggregation |
| Foreign key | Reference (stored `_id`), **not enforced** by the DB |

```js
// A product document (in the `products` collection)
{
  _id: ObjectId("6750c1f2a1b2c3d4e5f60718"),
  name: "Running Shoes X1",
  slug: "running-shoes-x1",
  price: NumberDecimal("2999.00"),             // Decimal128 for money
  category: "footwear",
  brand: "Stride",
  tags: ["running", "men", "sports"],          // arrays are first-class
  attributes: { color: "blue", sizes: [7, 8, 9, 10], material: "mesh" },  // nested object, varies per category
  stock: 42,
  rating: { avg: 4.4, count: 1289 },           // denormalized summary
  createdAt: ISODate("2025-12-01T10:00:00Z")
}
```

- **Document:** a JSON-like object, max **16 MB**. Can nest objects and arrays.
- **Collection:** group of documents; no enforced schema by default (optional **JSON Schema validation**; **Mongoose** schemas at the app layer).
- **BSON (Binary JSON):** how MongoDB stores and transmits documents. Faster to traverse (length-prefixed), and **richer types** than JSON: `ObjectId`, `Date`, `Decimal128`, `Int32/Int64`, `Binary`, etc.
- **ObjectId** (12 bytes): 4-byte timestamp + 5-byte random + 3-byte counter → roughly time-ordered, generated client-side without coordination.

🗣️ **Say:** "MongoDB stores data as documents, JSON-like objects grouped into collections, physically encoded as BSON, a binary format that's fast to traverse and supports extra types like ObjectId, Date, and Decimal128. Documents can nest objects and arrays, so one document can hold an entity with its related data, and schema is flexible, though in practice I enforce structure with Mongoose or JSON Schema validation."

---

## 11.3 Embedding vs Referencing — 🔴 P1 (the core MongoDB modelling question)

### Visual: realistic e-commerce schema

```mermaid
flowchart LR
    subgraph users["users"]
        U["{ _id, name, email, passwordHash,<br/>addresses: [ {label, line1, city, pin} ]  ← EMBEDDED (few, owned)<br/>}"]
    end
    subgraph products["products"]
        P["{ _id, name, price, category, attributes{},<br/>stock, rating:{avg,count}  ← denormalized summary<br/>}"]
    end
    subgraph reviews["reviews"]
        R["{ _id, productId → products, userId → users,<br/>rating, text, createdAt }  ← REFERENCED (unbounded)"]
    end
    subgraph orders["orders"]
        O["{ _id, userId → users,<br/>items: [ {productId, name, price, qty} ]  ← EMBEDDED SNAPSHOT<br/>shippingAddress: {...}  ← copied at checkout<br/>status, total, payment:{...}, createdAt }"]
    end
    subgraph carts["carts"]
        C["{ _id, userId (unique),<br/>items: [ {productId, qty, addedAt} ], updatedAt }"]
    end
    R -.->|"ref"| P
    R -.->|"ref"| U
    O -.->|"ref"| U
    C -.->|"ref"| U
```

| **Embed** (store inside the parent document) when… | **Reference** (store `_id`, separate collection) when… |
|---|---|
| Data is **read together** with the parent (order + its items) | Data is accessed **independently** (reviews page, admin product list) |
| **One-to-few**, bounded size (user's 3 addresses) | **One-to-many unbounded** (a product's 100k reviews) → would hit 16 MB / bloat every read |
| Child is **owned** by parent, no meaning alone | **Many-to-many** (products ↔ categories, students ↔ courses) |
| You want **atomic** updates (single-document writes are atomic) | Child is **updated frequently** by itself, or shared by many parents (duplicating would need many updates) |
| A **snapshot** at a point in time (price at purchase) | You need the **latest** value always |

**Patterns worth naming:**
- **Extended reference / snapshot:** order items copy `name` and `price` → order history stays correct even if the product changes later.
- **Computed/summary pattern:** `rating.avg`, `rating.count` stored on product; updated when a review is added.
- **Subset pattern:** embed the 10 most recent reviews in the product for the product page; keep all in `reviews`.
- **Bucket pattern:** group time-series readings per hour into one document.

🗣️ **30 sec:** "In MongoDB I model data around access patterns. I embed when the data is read together, is bounded in size, and belongs to the parent, like an order's line items or a user's few addresses; that gives one read and atomic updates. I reference when the related data is unbounded, accessed on its own, or shared and frequently updated, like product reviews, which could grow to thousands per product."

🗣️ **60 sec:** "A good e-commerce example: orders embed a snapshot of each item's name and price at purchase time, plus the shipping address, because an order must not change if the catalog changes. Reviews live in their own collection referencing productId and userId, and the product stores a denormalized rating summary for fast listing pages. The trade-off with embedding is duplication and document growth; with referencing it's extra queries or `$lookup`, which is slower than relational joins."

---

## 11.4 CRUD Operations — 🔴 P1

```js
// ---------- CREATE ----------
await db.collection('products').insertOne({ name: 'Watch', price: 4999, stock: 10, tags: ['smart'] });
await db.collection('products').insertMany([{...}, {...}]);

// ---------- READ ----------
// Filter + projection + sort + pagination
await db.collection('products')
  .find(
    { category: 'footwear', price: { $gte: 1000, $lte: 5000 }, stock: { $gt: 0 } },  // filter
    { projection: { name: 1, price: 1, rating: 1 } }                                    // only these fields
  )
  .sort({ price: 1 })
  .skip(20).limit(20)
  .toArray();

await db.collection('products').findOne({ slug: 'running-shoes-x1' });
// Operators: $eq $ne $gt $gte $lt $lte $in $nin $and $or $not $exists $regex $elemMatch $size
await db.collection('products').find({ tags: 'running' });                 // matches if ARRAY contains 'running'
await db.collection('products').find({ 'attributes.color': 'blue' });      // dot notation into nested fields

// ---------- UPDATE ----------
await db.collection('products').updateOne(
  { _id: productId },
  { $set: { price: 2499 }, $currentDate: { updatedAt: true } }
);
// Atomic stock decrement ONLY if enough stock (prevents overselling; single-document atomicity)
const res = await db.collection('products').updateOne(
  { _id: productId, stock: { $gte: qty } },
  { $inc: { stock: -qty } }
);
if (res.modifiedCount === 0) throw new Error('Out of stock');

// Add to cart (cart doc created at signup; userId has a unique index):
// 1) push the item if it's NOT already in the array, 2) otherwise increment its qty
await db.collection('carts').updateOne(
  { userId, 'items.productId': { $ne: productId } },
  { $push: { items: { productId, qty: 1, addedAt: new Date() } } }
);
await db.collection('carts').updateOne(
  { userId, 'items.productId': productId },
  { $inc: { 'items.$.qty': 1 } }                                           // positional $ operator
);
// Other update operators: $unset $push $pull $addToSet $rename $min $max; { upsert: true }

// ---------- DELETE ----------
await db.collection('carts').updateOne({ userId }, { $pull: { items: { productId } } }); // remove array element
await db.collection('sessions').deleteMany({ expiresAt: { $lt: new Date() } });
```

**Mongoose** (ODM for Node) adds schemas, validation, middleware, population:
```js
const productSchema = new mongoose.Schema({
  name:     { type: String, required: true, trim: true, maxlength: 200 },
  price:    { type: Number, required: true, min: 0 },
  category: { type: String, required: true, index: true },
  stock:    { type: Number, default: 0, min: 0 },
}, { timestamps: true });
const Product = mongoose.model('Product', productSchema);

const reviews = await Review.find({ productId }).populate('userId', 'name').lean(); // populate = app-side "join"
```

---

## 11.5 Aggregation Pipeline — 🟡 P2

### Visual

```mermaid
flowchart LR
    S["orders collection"] --> M["$match<br/>status: DELIVERED,<br/>last 30 days<br/>(use index, filter EARLY)"]
    M --> U["$unwind<br/>items array → one doc per item"]
    U --> G["$group<br/>by items.productId<br/>units: $sum qty<br/>revenue: $sum price×qty"]
    G --> SO["$sort<br/>revenue: -1"]
    SO --> L["$limit 5"]
    L --> LK["$lookup<br/>products → name, brand"]
    LK --> P["$project<br/>shape output"]
```

Documents flow through **stages**; each stage transforms the stream (like Unix pipes / SQL clauses).

```js
// Top 5 products by revenue in the last 30 days
db.orders.aggregate([
  { $match: { status: 'DELIVERED', createdAt: { $gte: new Date(Date.now() - 30 * 864e5) } } }, // WHERE
  { $unwind: '$items' },                                                         // explode array
  { $group: {                                                                     // GROUP BY
      _id: '$items.productId',
      units:   { $sum: '$items.qty' },
      revenue: { $sum: { $multiply: ['$items.price', '$items.qty'] } },
  } },
  { $sort: { revenue: -1 } },                                                     // ORDER BY
  { $limit: 5 },                                                                  // LIMIT
  { $lookup: {                                                                    // LEFT OUTER JOIN
      from: 'products', localField: '_id', foreignField: '_id', as: 'product',
  } },
  { $unwind: '$product' },
  { $project: { _id: 0, productId: '$_id', name: '$product.name', units: 1, revenue: 1 } }, // SELECT
]);
```

| SQL | Aggregation stage |
|---|---|
| `WHERE` | `$match` |
| `GROUP BY` + aggregates | `$group` with `$sum`, `$avg`, `$min`, `$max`, `$push`, `$addToSet` |
| `HAVING` | `$match` after `$group` |
| `SELECT` columns/expressions | `$project`, `$addFields`/`$set` |
| `ORDER BY` / `LIMIT` / `OFFSET` | `$sort` / `$limit` / `$skip` |
| `JOIN` | `$lookup` (+ `$unwind`) |
| multiple aggregations at once | `$facet` (e.g. search results + category counts for filters) |

**Performance tips:** `$match` and `$sort` **first** so they can use indexes; `$project` away unneeded fields early; `$lookup` on large collections is expensive (index `foreignField`); stages have a 100 MB memory limit unless `allowDiskUse`.

🗣️ **Say:** "The aggregation pipeline processes documents through stages: `$match` filters like WHERE, `$group` aggregates like GROUP BY, `$sort`, `$limit`, `$project` reshapes like SELECT, `$unwind` flattens arrays, and `$lookup` does a left outer join with another collection. I put `$match` and `$sort` at the start so they can use indexes and reduce the data early. It's how I'd build things like sales reports or faceted search counts."

---

## 11.6 MongoDB Indexes — 🟡 P2

```js
db.products.createIndex({ slug: 1 }, { unique: true });                         // single field, unique
db.products.createIndex({ category: 1, price: 1 });                            // compound
db.products.createIndex({ tags: 1 });                                          // MULTIKEY: indexes each array element
db.products.createIndex({ name: 'text', description: 'text' });                // text search (or use Atlas Search)
db.sessions.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });          // TTL: auto-delete expired docs
db.orders.createIndex({ userId: 1, createdAt: -1 });                           // "my orders, newest first"

db.products.find({ category: 'footwear', price: { $lt: 3000 } }).sort({ rating: -1 }).explain('executionStats');
// Look for IXSCAN (index scan) vs COLLSCAN (full collection scan), totalDocsExamined vs nReturned
```

**ESR rule for compound indexes:** order fields **E**quality → **S**ort → **R**ange.
Query `{ category: 'footwear', price: { $lt: 3000 } }` sorted by `rating` → index `{ category: 1, rating: -1, price: 1 }`.
Same B-tree trade-offs as SQL: faster reads, slower writes, RAM usage (the working set of indexes should fit in memory).

---

## 11.7 Replication — 🟡 P2

```mermaid
flowchart LR
    APP["App (driver)"] -->|"writes (w: majority)"| PRI["PRIMARY"]
    PRI -->|"oplog replication (async)"| S1["SECONDARY 1"]
    PRI -->|"oplog replication"| S2["SECONDARY 2"]
    APP -.->|"reads (readPreference: secondaryPreferred)<br/>may be slightly stale"| S1
    S1 <-.->|"heartbeats; if primary dies → ELECTION<br/>(~10-12s) → a secondary becomes primary"| S2
```

- **Replica set:** 1 **primary** (accepts all writes) + **secondaries** that replay the primary's **oplog** (operation log). Typically 3 members (odd number for majority elections).
- **Automatic failover:** if the primary is unreachable, members **elect** a new primary; the driver reconnects automatically.
- **Write concern** `w: 'majority'` → write acknowledged only after a majority has it → survives failover (no rollback).
- **Read preference:** `primary` (default, strongly consistent) vs `secondary`/`secondaryPreferred` (offload reads, but **eventually consistent**, may read stale data).
- Purpose: **high availability + data redundancy** (+ read scaling, backups from a secondary). **Not** a backup by itself: a bad `deleteMany` replicates too.

## 11.8 Sharding — 🟡 P2

```mermaid
flowchart TB
    APP["App"] --> MS["mongos (query router)"]
    MS --> CFG[("Config servers<br/>(which chunk lives where)")]
    MS -->|"userId hash 0-33%"| SH1["Shard 1 (replica set)"]
    MS -->|"33-66%"| SH2["Shard 2 (replica set)"]
    MS -->|"66-100%"| SH3["Shard 3 (replica set)"]
```

- **Sharding = horizontal partitioning**: split a collection's data across multiple **shards** (each a replica set) by a **shard key**.
- **mongos** routes queries: a query containing the shard key → **targeted** to one shard; without it → **scatter-gather** to all shards (slow).
- **Shard key choice is critical:**
  - High **cardinality**, even **distribution**, matches common queries.
  - ❌ Monotonically increasing key (timestamp, ObjectId) with **ranged** sharding → all inserts hit the last shard (**hot shard**). Use **hashed** sharding for even writes, or a compound key.
  - ✅ e.g. `{ userId: 'hashed' }` for orders (queries are "orders for user X").
- Data is split into **chunks**; the **balancer** migrates chunks to keep shards even. Since MongoDB 5.0 you can reshard.

🗣️ **Say (replication + sharding):** "Replication copies the same data to multiple nodes for high availability: a replica set has one primary for writes and secondaries replaying its oplog, with automatic election if the primary fails. Sharding splits data across nodes for horizontal scale: a router sends each query to the shard owning that shard-key range. Choosing the shard key is the critical decision: it needs high cardinality and even distribution and should match the main query pattern. A monotonically increasing key like a timestamp creates a hot shard, which is why hashed keys are common. Usually you use both: each shard is itself a replica set."

---

## 11.9 SQL vs NoSQL — 🔴 P1

| | **SQL (PostgreSQL/MySQL)** | **NoSQL (MongoDB as example)** |
|---|---|---|
| Data model | Tables, rows, fixed schema | Documents (JSON/BSON), flexible schema |
| Schema changes | Migrations (`ALTER TABLE`) | Add fields anytime (app must handle old shapes) |
| Relationships | **Joins**, foreign keys enforced | Embedding; `$lookup`; no FK enforcement |
| Transactions | ACID, multi-row/multi-table, mature | Single-document atomic; multi-document ACID transactions since 4.0 (with overhead) |
| Query language | SQL (standard, powerful ad-hoc queries) | MQL + aggregation pipeline |
| Scaling | Vertical first; read replicas; sharding is harder (Citus, Vitess) | **Horizontal sharding built in** |
| Consistency | Strong by default | Tunable (write concern / read preference) |
| Best for | Financial data, orders/payments, complex relationships & reporting, strict integrity | Catalogs with varied attributes, content, user profiles, event/IoT data, rapid iteration, very high write scale |

**Myth-busting:** "NoSQL is faster" / "SQL doesn't scale" are oversimplifications. PostgreSQL handles huge workloads and has **JSONB** (indexed JSON documents), so it covers many "document" needs. MongoDB has transactions and schema validation. Choose based on **data shape and access patterns**.

## 11.10 When to choose MongoDB over PostgreSQL — 🔴 P1

```mermaid
flowchart TB
    Q1{"Strong relationships, multi-entity<br/>transactions, complex joins/reporting?<br/>(orders, payments, inventory, banking)"} -->|yes| PG["PostgreSQL"]
    Q1 -->|no| Q2{"Data naturally hierarchical / self-contained,<br/>schema varies per record,<br/>read as a whole document?"}
    Q2 -->|yes| Q3{"Need massive horizontal write scale<br/>or rapid schema evolution?"}
    Q2 -->|no| PG
    Q3 -->|yes| MG["MongoDB"]
    Q3 -->|"no (moderate scale)"| EITHER["Either works:<br/>PostgreSQL + JSONB is a strong default"]
```

**Pick MongoDB when:** product catalog with wildly different attributes per category (laptops vs shirts vs groceries); CMS/blog content; user activity/event logs; IoT telemetry; real-time analytics; prototypes where the schema is still evolving; geo-distributed scale-out.
**Pick PostgreSQL when:** money, orders, inventory, bookings, anything needing multi-row ACID and integrity constraints; complex reporting with joins; the team knows SQL well. **Many real systems use both** (polyglot persistence): Postgres for orders/payments, MongoDB or Elasticsearch for catalog/search, Redis for cache/sessions.

🗣️ **Say:** "I'd choose based on data shape and access patterns. For an e-commerce system, orders, payments, and inventory belong in PostgreSQL: they're highly relational and need multi-row ACID transactions and constraints. The product catalog, where attributes differ per category and each product is read as a whole, fits MongoDB's document model well, though Postgres JSONB can also handle it. If I had to pick one database for a typical startup, I'd default to PostgreSQL for its integrity guarantees and flexibility, and introduce MongoDB where the document model or scale-out clearly pays off."

---

## 11.11 CAP Theorem — 🟡 P2

```mermaid
flowchart TB
    C["C — Consistency<br/>every read sees the latest write"]
    A["A — Availability<br/>every request gets a (non-error) response"]
    P["P — Partition tolerance<br/>keeps working despite network splits"]
    C --- CP["CP: during a partition, refuse/timeout<br/>rather than return stale data<br/>(MongoDB w/ majority, HBase, etcd, ZooKeeper)"]
    A --- AP["AP: during a partition, answer with<br/>possibly stale data, reconcile later<br/>(Cassandra, DynamoDB default, CouchDB)"]
    P --- CP
    P --- AP
```

- In a distributed system, **network partitions will happen**, so **P is not optional**. The real choice is: **during a partition**, give up **Consistency** (stay available, maybe stale) or **Availability** (reject/timeout until consistent).
- **CP example:** bank balance, inventory count, better to fail the request than show wrong data.
- **AP example:** social feed likes count, shopping cart (Amazon's Dynamo paper: always accept "add to cart", merge later).
- **PACELC** extends it: **if P**artition → choose **A** or **C**; **E**lse (normal operation) → choose **L**atency or **C**onsistency (e.g. reading from async replicas = lower latency, weaker consistency).
- A single-node PostgreSQL isn't really "distributed", so CAP mostly applies to replicated/sharded setups.

🗣️ **Say:** "CAP says that when a network partition happens in a distributed system, you have to choose between consistency, where every read sees the latest write, and availability, where every request gets an answer. Partition tolerance isn't optional, because networks do fail. So for inventory or payments I'd favour consistency: better to reject than oversell. For things like a like counter or a cart, availability with eventual consistency is fine. PACELC adds that even without partitions there's a latency-versus-consistency trade-off, like reading from async replicas."

---

## ⚡ NoSQL Quick Revision
- NoSQL types: document (Mongo), key-value (Redis/Dynamo), wide-column (Cassandra), graph (Neo4j).
- Mongo: database → collections → documents (BSON, 16 MB max, `_id` ObjectId). Flexible schema; validate with Mongoose/JSON Schema.
- **Embed** when read together, bounded, owned, need atomicity, snapshot. **Reference** when unbounded, independent, many-to-many, frequently updated alone.
- Single-document writes are atomic → `$inc` with `stock: { $gte: qty }` prevents overselling.
- Aggregation: `$match → $unwind → $group → $sort → $limit → $lookup → $project`. Match early.
- Indexes: compound with **ESR**, multikey, text, TTL, unique; `explain()` IXSCAN vs COLLSCAN.
- Replica set = HA (primary + secondaries, oplog, elections, `w: majority`). Sharding = scale (shard key, mongos, hashed vs ranged, hot shards).
- SQL for relational + ACID-critical; Mongo for document-shaped, variable schema, scale-out. Postgres JSONB = middle ground. Polyglot persistence is normal.
- CAP: during partition choose C or A; P mandatory. PACELC adds latency vs consistency.
