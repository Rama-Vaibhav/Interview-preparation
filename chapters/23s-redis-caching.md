## Caching and Redis at work — 🔴 P1

The first half of this chapter covered MongoDB. This half covers the most common reason a full stack developer meets a key-value store: making reads cheaper with a cache, and sharing small pieces of state, such as counters, rate limits and leases, between the instances of an application. Caching looks simple, and it causes a remarkable share of production incidents: users who see old data after an edit, a database flattened by a burst of misses, one plant's figures shown to another plant. So this half treats a cache as an engineering decision with costs, not as a free speed-up.

> **Note:** every Redis transcript in this half is real output from Redis 8.12.2, formatted the way `redis-cli` prints it. The same commands were run on Valkey 9.2.2, which answered identically except where the text says otherwise. The TypeScript listings come from one small project whose 40 Vitest tests, including the exercise solutions, pass against both servers. They use node-redis 6.4.0 on Node.js 24. The Spring Boot 4.2.1 and .NET 10 findings come from small programs run against Redis 8.12.2. Logs inside exercise statements are invented scenarios.

> **Hypothesis:** none of the public sources examined in Chapter 1 says whether Solar Industries' applications use Redis, Valkey or any other distributed cache. Read this half as general practice. In your first weeks, find out which cache, if any, each application uses, who operates it, and whether other applications share it.

### What a cache is, and what it costs

A cache is a copy of data kept somewhere faster to read than the original: in memory instead of on disk, in the same process instead of across the network, or already computed instead of computed on every request. The original stays the **source of truth**. The copy may be out of date, and every design decision about a cache is really a decision about how out of date it may be, and for whom.

Reads can be answered at several layers. Each layer that answers a request saves the work of every layer below it:

```mermaid
flowchart LR
  B["Browser<br/>HTTP cache<br/>(Chapter 25)"] --> C["CDN or<br/>reverse proxy<br/>shared HTTP cache"]
  C --> A["Application instance<br/>in-process cache<br/>microseconds"]
  A --> R["Redis or Valkey<br/>shared cache<br/>under a millisecond"]
  R --> D["Database<br/>buffer cache, then disk<br/>milliseconds"]
```

The latencies in the diagram are rough orders of magnitude for servers in one data centre. Measure your own: a Redis server in another region, or behind a busy network, can be slower than a well-indexed database next to the application.

A cache costs more than its memory:

1. **A second copy of the truth.** Every change must now reach two places, or the copy must expire. Most cache bugs are invalidation bugs.
2. **A new way to fail.** The cache can be down, slow, full, or wrong. The application must decide what to do in each case, and the tests must prove it.
3. **Another system to run.** A shared cache needs sizing, patching, credentials, monitoring and an owner.
4. **Behaviour that depends on history.** The same request can take 1 ms or 300 ms, and show old or new data, depending on what happened before it. Such bugs are hard to reproduce.

### The arithmetic of hit ratios

The **hit ratio** is the share of reads the cache answers. Suppose a Redis read takes 0.5 ms and the database query takes 20 ms. A miss costs both, so the average read costs:

```text
average = hit_ratio × 0.5 ms + (1 − hit_ratio) × (0.5 ms + 20 ms)

hit ratio 0.90  →  2.5 ms
hit ratio 0.95  →  1.5 ms
hit ratio 0.99  →  0.7 ms
```

The step from 90% to 99% looks small but cuts the average read time by more than two thirds. It also cuts the database's load tenfold. That second effect matters more. At 2,000 reads per second, a 95% hit ratio sends 100 queries per second to the database. If a deployment lowers the hit ratio to 80%, the database receives 400 per second, four times its usual load, with no change in traffic.

> **Production failure:** a team renames the cache keys from `item:BOLT-M10` to `catalog:v1:item:BOLT-M10` in a routine release. Nothing is wrong with the new keys, but every one of them starts empty. At the morning peak the hit ratio is zero, the database receives twenty times its usual query rate, queries queue, requests time out, clients retry and multiply the load. The database had been sized for the cached load, as most are. Roll out key changes gradually, warm the new keys before the switch, or fall back to the old key while the new one fills. Exercise 1 works through the numbers.

### How stale may it be?

Before caching anything, write down how stale each piece of data may be, and who suffers if it is staler. Here is a staleness budget for a plant's operational applications:

| Data | Changes | Acceptable staleness | Decision |
|---|---|---|---|
| Plants, units of measure, reason codes | A few times a year | Hours | Cache in process; reload on a timer |
| Item master data shown on screens | A few times a day, by master-data staff | Minutes, but an editor expects to see their own edit at once | Shared cache with a TTL, invalidated on edit |
| Dashboard figures: output per line, downtime | Every few seconds | 10 to 60 seconds, if the screen shows "as of 09:15:30" | Shared cache with a short TTL |
| A user's permissions | When an administrator changes them | Seconds; a revoked permission must stop working quickly | Short TTL plus explicit invalidation, or no cache |
| Stock on hand, when deciding whether an issue may proceed | With every movement | None | No cache: read it in the transaction that changes it |
| An approved purchase order's PDF | Never; a change creates a new revision | Not applicable | Cache indefinitely under a key that includes the revision |

The last two rows show the two extremes. Data used to make a decision must come from the source of truth, inside the transaction that acts on it. Immutable data can be cached forever, because no version of it ever becomes wrong.

> **When not to use:** do not cache data that drives a decision which must be correct, such as stock reservations, approval limits or payment status. Do not cache data that is already cheap to read, such as a primary-key lookup on a lightly loaded database, or data that is rarely read twice. And do not cache to hide a slow query you have not analysed: an index or a better query (Chapter 24) fixes the problem for every reader, while a cache hides it until the first miss.

## Cache patterns and invalidation — 🔴 P1

### Four ways to combine a cache with a database

| Pattern | Reads | Writes | Good for | Main risk |
|---|---|---|---|---|
| **Cache-aside** (lazy loading) | The application checks the cache; on a miss it reads the database and stores the result | Go to the database; the application then deletes the cached copy | Most read-heavy data; the default choice | Stale copies when an invalidation is missed or races with a read |
| **Read-through** | Like cache-aside, but a cache library calls a loader function for you | As cache-aside | The same, with less code: Caffeine's `LoadingCache`, .NET's `HybridCache`, Spring's `@Cacheable` | As cache-aside |
| **Write-through** | From the cache, which is always filled | Go through the cache layer, which writes the database and the cache together | Data read soon after it is written | Slower writes; caches data that may never be read |
| **Write-behind** (write-back) | From the cache | Go to the cache; the database is updated later, in batches | Counters and metrics where losing a few seconds of updates is acceptable | Lost writes if the cache fails; harder ordering and auditing |

Cache-aside is the pattern you will meet and write most often. Its read path looks like this:

```mermaid
sequenceDiagram
  participant A as Application
  participant C as Cache
  participant D as Database
  A->>C: GET catalog:v1:item:BOLT-M10
  C-->>A: nil (a miss)
  A->>D: SELECT the item
  D-->>A: the row
  A->>C: SET the key, JSON value, EX 300
  Note over A,C: the next read within 300 s is a hit
```

> **Caution:** never use write-behind for business records such as stock movements, orders or approvals. The cache becomes the only copy of acknowledged changes, and a restart or failover loses them. Write-behind is acceptable for values you could rebuild or afford to lose, such as live counters that are copied to the database every minute.

### Invalidate, do not update

When the source changes, the obvious move is to write the new value into the cache as well. That is fragile. Two requests can update the database in one order and the cache in the other:

```mermaid
sequenceDiagram
  participant W1 as Request 1
  participant W2 as Request 2
  participant D as Database
  participant C as Cache
  W1->>D: UPDATE description to "zinc plated"
  W2->>D: UPDATE description to "stainless"
  W2->>C: SET item to "stainless"
  W1->>C: SET item to "zinc plated"
  Note over D,C: the database says stainless, the cache says zinc plated, until the TTL ends
```

Deleting the cached copy instead avoids this, because deletes do not depend on order: whichever arrives last, the key ends up absent, and the next read loads the current value. Three rules follow:

1. **Change the source of truth first, then delete the cached copy.** If you delete first, a read that arrives between the two steps reloads the old value and stores it again.
2. **Delete after the transaction commits.** Inside the transaction, a concurrent read still sees the old committed row and may cache it. Delete after the commit, or publish an event from the transactional outbox (Chapter 41).
3. **Always set a TTL, even with explicit invalidation.** Invalidation code has bugs, messages get lost, and someone will one day fix data with a SQL script that bypasses the application. A TTL bounds how long any of these mistakes can last.

### The race that deletion does not fix

Even with all three rules, one race remains. A read that missed can load the old value, stall briefly, and store it *after* the writer's delete:

```mermaid
sequenceDiagram
  participant R as Reader on app-2
  participant W as Writer on app-1
  participant D as Database
  participant C as Cache
  R->>C: GET item
  C-->>R: nil (a miss)
  R->>D: SELECT item
  D-->>R: old description
  W->>D: UPDATE item, COMMIT
  W->>C: UNLINK item
  Note over R: a pause, such as garbage collection
  R->>C: SET item to the old description, EX 300
  Note over C: stale until the TTL expires
```

The window is small, from the reader's `SELECT` to its `SET`, but on a busy system small windows are hit every day. The options, from simplest to strongest:

- **Accept it, bounded by the TTL.** For most data, five minutes of rare staleness is fine. Choose the TTL with this race in mind.
- **Delete twice.** Delete again a second or so after the commit. It narrows the window, it does not close it, and it doubles the invalidation traffic.
- **Leases.** On a miss, the reader takes a token for the key. An invalidation cancels outstanding tokens, and a `SET` with a cancelled token is refused. Facebook's memcache paper ("Scaling Memcache at Facebook", NSDI 2013) describes this; it also stops stampedes, which the next sections cover.
- **Versioned values.** Store the row's version with the value and only replace a cached value with a newer version, using a small Lua script. This needs a version column, which optimistic locking already provides (Chapter 24).

The in-process cache later in this chapter closes the race for its own entries with a *generation counter*: a load that started before an invalidation does not store its result.

### Other ways to invalidate

| Approach | How it works | When to use it |
|---|---|---|
| TTL only | Entries expire; nothing deletes them | Data whose staleness budget is longer than the TTL: reference data, dashboards |
| Delete on write | The code that changes the data deletes the key | Data changed only through your application |
| Versioned keys | The key contains a version: `catalog:v2:item:…` for a new format, or `po:4711:rev:3` for an immutable revision | Format changes during rolling deployments; immutable documents |
| Tags | Entries carry tags, and one call invalidates every entry with a tag | Groups of entries that change together, such as "every price list" |
| Change events | After commit, the writer publishes "item changed" and every instance drops its copy; or the database's change log is read with CDC (Chapter 41) | Data changed by several applications, or by the ERP itself |

> **In the enterprise:** much master data in a manufacturing company is changed in the ERP, not in your application. Your application's delete-on-write code never runs for those changes. Ask how changes reach you: a nightly file, an event, an API you poll. Then set the TTL to match the answer. A cached item description that the ERP changed is stale for exactly as long as your TTL.

## In-process caches — 🔴 P1

An in-process cache keeps values in the application's own memory. Reads cost microseconds and involve no network, no serialization and no other server. The costs are that every instance holds its own copy, which uses memory in each instance and starts empty after every deployment, and that the copies disagree after a change until each one expires. That makes in-process caches right for small, hot, rarely changing data: plants, units of measure, reason codes, feature flags, configuration.

A useful in-process cache needs four things: expiry, a size limit, one load per key however many callers miss at once, and protection against storing a value that an invalidation has already made stale. This one has all four:

```ts
// src/ttlCache.ts
export type Clock = () => number;                       // milliseconds

interface Entry<V> { value: V; expiresAt: number }

/** An in-process cache: entries expire after `ttlMs`; beyond `maxEntries`, the least
 *  recently used entry goes. Values must not be `undefined`. */
export class TtlCache<K, V> {
  readonly #entries = new Map<K, Entry<V>>();
  readonly #loading = new Map<K, Promise<V>>();
  readonly #maxEntries: number;
  readonly #ttlMs: number;
  readonly #now: Clock;
  #generation = 0;                                       // bumped by every delete
  #hits = 0;
  #misses = 0;

  constructor(maxEntries: number, ttlMs: number, now: Clock = Date.now) {
    this.#maxEntries = maxEntries;
    this.#ttlMs = ttlMs;
    this.#now = now;
  }

  get(key: K): V | undefined {
    const entry = this.#entries.get(key);
    if (entry === undefined || entry.expiresAt <= this.#now()) {
      this.#entries.delete(key);
      this.#misses++;
      return undefined;
    }
    this.#entries.delete(key);                           // a Map keeps insertion order:
    this.#entries.set(key, entry);                       // re-inserting marks it recently used
    this.#hits++;
    return entry.value;
  }

  set(key: K, value: V): void {
    this.#entries.delete(key);
    this.#entries.set(key, { value, expiresAt: this.#now() + this.#ttlMs });
    if (this.#entries.size > this.#maxEntries) {
      const leastRecent = this.#entries.keys().next();   // the first key in the Map
      if (!leastRecent.done) this.#entries.delete(leastRecent.value);
    }
  }

  delete(key: K): void {
    this.#entries.delete(key);
    this.#loading.delete(key);                           // later callers start a fresh load
    this.#generation++;                                  // loads already running must not store
  }

  /** Return the cached value, or load it. Concurrent callers for one key share one load. */
  getOrLoad(key: K, load: (key: K) => Promise<V>): Promise<V> {
    const cached = this.get(key);
    if (cached !== undefined) return Promise.resolve(cached);
    const running = this.#loading.get(key);
    if (running) return running;
    const generation = this.#generation;
    const pending: Promise<V> = load(key)
      .then((value) => {
        // store it only if no delete happened while it was loading
        if (generation === this.#generation) this.set(key, value);
        return value;
      })
      .finally(() => {
        if (this.#loading.get(key) === pending) this.#loading.delete(key);
      });
    this.#loading.set(key, pending);
    return pending;
  }

  stats() {
    return { hits: this.#hits, misses: this.#misses, size: this.#entries.size };
  }
}
```

Four design points:

- **Expiry with an injected clock.** The constructor takes a `now` function, so tests can move time without waiting. Expired entries are removed when they are read.
- **LRU with a `Map`.** JavaScript's `Map` iterates in insertion order. Re-inserting an entry on every read moves it to the end, so the first key is always the least recently used one, and evicting it is cheap.
- **One load per key.** `getOrLoad` stores the *promise* of a running load. Callers who miss while the load runs receive the same promise. This is called *request coalescing* or *single flight*. A failed load is not stored, so the next caller tries again.
- **The generation counter.** `delete` increments `#generation`. A load that started before the delete sees a different generation when it finishes and returns its value without storing it. This closes, for one process, the race in the previous section.

The tests show each behaviour, including the invalidation race:

```ts
// test/ttlCache.test.ts
import { describe, expect, it } from 'vitest';
import { TtlCache } from '../src/ttlCache.js';
import { slowLoader } from './helpers.js';

describe('TtlCache', () => {
  it('forgets entries after the TTL', () => {
    let now = 0;
    const cache = new TtlCache<string, string>(10, 1_000, () => now);
    cache.set('NGP1', 'Nagpur');
    now = 999;
    expect(cache.get('NGP1')).toBe('Nagpur');
    now = 1_000;
    expect(cache.get('NGP1')).toBeUndefined();
  });

  it('evicts the least recently used entry when full', () => {
    const cache = new TtlCache<string, number>(2, 60_000);
    cache.set('a', 1);
    cache.set('b', 2);
    cache.get('a');                                      // 'b' is now least recently used
    cache.set('c', 3);
    expect([cache.get('a'), cache.get('b'), cache.get('c')]).toEqual([1, undefined, 3]);
  });

  it('runs one load for many concurrent callers', async () => {
    const cache = new TtlCache<string, string>(10, 60_000);
    const load = slowLoader('Nagpur', 20);
    const results = await Promise.all(
      Array.from({ length: 100 }, () => cache.getOrLoad('NGP1', load)));
    expect(load.calls).toBe(1);
    expect(new Set(results)).toEqual(new Set(['Nagpur']));
  });

  it('does not cache a failed load', async () => {
    const cache = new TtlCache<string, string>(10, 60_000);
    let calls = 0;
    const load = async () => {
      if (++calls === 1) throw new Error('database timeout');
      return 'Nagpur';
    };
    await expect(cache.getOrLoad('NGP1', load)).rejects.toThrow('database timeout');
    await expect(cache.getOrLoad('NGP1', load)).resolves.toBe('Nagpur');
    expect(calls).toBe(2);
  });

  it('does not store a load that started before an invalidation', async () => {
    const cache = new TtlCache<string, string>(10, 60_000);
    let description = 'Hex bolt M10 x 40';
    const load = async () => {
      const seen = description;                          // read the "database"...
      await new Promise((resolve) => setTimeout(resolve, 20));
      return seen;                                       // ...and answer a little later
    };
    const early = cache.getOrLoad('BOLT-M10', load);     // starts with the old description
    description = 'Hex bolt M10 x 40, zinc plated';      // someone renames the item
    cache.delete('BOLT-M10');                            // and invalidates
    const late = cache.getOrLoad('BOLT-M10', load);      // starts a fresh load
    expect(await early).toBe('Hex bolt M10 x 40');
    expect(await late).toBe('Hex bolt M10 x 40, zinc plated');
    expect(cache.get('BOLT-M10')).toBe('Hex bolt M10 x 40, zinc plated');
  });
});
```

> **Pitfall:** caching `undefined`, `null` or an error by accident. This class uses `undefined` to mean "absent", so it cannot store `undefined` values, as its comment says. A cache that stores failures turns one database timeout into minutes of errors. Decide explicitly how "not found" is cached (the Redis helper below caches it briefly) and never cache exceptions.

In practice, use a library rather than your own class:

| Stack | In-process cache | Notes |
|---|---|---|
| Node.js | `lru-cache` | Size limits by count or bytes, TTLs, and `fetch()` with coalesced loads |
| Java | Caffeine | Spring's `CaffeineCacheManager` plugs it into `@Cacheable`; `LoadingCache` coalesces loads |
| .NET | `IMemoryCache`, or `HybridCache` | `HybridCache` adds coalesced loads and an optional second level in Redis (later in this chapter) |
| Python | `functools.lru_cache`, `cachetools` | `lru_cache` has no TTL; `cachetools.TTLCache` has one |

> **Remember:** an in-process cache in four instances is four caches. After an edit, a user whose requests reach different instances can see the new value, then the old one, then the new one again. Keep in-process TTLs short for data that users edit, or send an invalidation message to every instance.

## Redis and Valkey — 🔴 P1

Redis is an in-memory data structure server. Clients send commands such as `GET`, `SET`, `HINCRBY` or `ZADD` over TCP, and the server applies them to values held in memory: strings, hashes, lists, sets, sorted sets and streams. It is fast because the data is in memory and because the server does very little per command, not because of any magic. Its design has consequences that every user should know:

- **One command at a time.** The server executes commands on a single main thread. Since Redis 6, optional I/O threads can read and write sockets (`io-threads`, 1 by default), but commands still run one after another. Each command is therefore atomic, and one slow command, such as `KEYS *` over ten million keys, delays every other client.
- **Persistence is optional.** RDB snapshots write the whole dataset periodically; the append-only file (AOF) logs every write. A pure cache often runs with neither, since it can be refilled from the database. Data you cannot rebuild, such as sessions or rate-limit state, needs one of them, and still loses the last second or so of writes in a crash with the usual AOF settings.
- **Replication is asynchronous.** A replica receives writes after the primary has acknowledged them. When the primary fails and a replica is promoted, by Sentinel or by a managed service, the writes not yet replicated are lost. Reads from replicas can be stale.
- **Cluster mode shards by key.** A Redis Cluster splits keys into 16,384 hash slots, by a hash of the key. Commands and scripts that touch several keys need all of them in one slot, otherwise they fail with a `CROSSSLOT` error. A *hash tag*, the part of a key inside braces, decides the slot on its own: `{lease:reorder-run}` and `{lease:reorder-run}:fence` always share a slot.

### Redis, Valkey and the managed services

Until version 7.2, Redis was open source under the BSD licence. In March 2024, the company behind it announced that from version 7.4 Redis would be released under two source-available licences (RSALv2 and SSPLv1), which restrict offering it as a managed service. Cloud providers and former contributors forked the last BSD release as **Valkey**, under the Linux Foundation. In May 2025, Redis 8 added the open-source AGPLv3 as a third licence option. The practical consequences in 2026:

- Both servers speak the same protocol, and the common commands behave identically. Every transcript in this half ran on both.
- AWS ElastiCache and Google Cloud Memorystore offer Valkey, including Valkey 9.0. Microsoft is retiring Azure Cache for Redis, the Enterprise tiers in March 2027 and the Basic, Standard and Premium tiers on 30 September 2028, in favour of Azure Managed Redis.
- Which one your company runs, and on which licence, is a decision for architects and legal reviewers, not for a single developer. Your job is to know which server and version your code talks to.

Newer commands differ. These dates come from each server's own `COMMAND DOCS` output:

| Feature | Redis 8.12.2 | Valkey 9.2.2 |
|---|---|---|
| Expiry for single hash fields: `HEXPIRE`, `HTTL` | since 7.4 | since 9.0 |
| `HGETEX`, `HSETEX` | since 8.0 | since 9.0 |
| Conditional `SET … IFEQ value` (compare-and-set) | since 8.4, with `IFNE`, `IFDEQ`, `IFDNE` | `IFEQ` since 8.1, `IFNE` since 9.2 |
| Delete only if the value matches | `DELEX key IFEQ value`, since 8.4 | `DELIFEQ` since 9.0; `DELEX` since 9.2 |
| `DIGEST` (a hash of a value) | since 8.4 | not available |
| Eviction policies `volatile-lrm`, `allkeys-lrm` (least recently *modified*) | available | not available |
| `DEL` frees large values in the background (`lazyfree-lazy-user-del`) | `no` by default | `yes` by default |

Valkey's `INFO server` reports `valkey_version:9.2.2` and also `redis_version:7.2.4`, the version it was forked from, for clients that check versions. If your code must run on both, stick to commands both support, or use a Lua script, which works everywhere. The lease code later in this section shows both approaches.

### Data types in practice

Strings hold any bytes up to 512 MB: JSON documents, numbers, tokens. `SET` takes options for expiry (`EX` seconds, `PX` milliseconds) and conditions (`NX`: only if absent; `XX`: only if present). `INCR` and `INCRBY` treat the value as an integer and change it atomically:

```text
redis> SET catalog:v1:item:BOLT-M10 '{"code":"BOLT-M10","uom":"EA","standardCost":4.75}' EX 300
OK
redis> GET catalog:v1:item:BOLT-M10
"{\"code\":\"BOLT-M10\",\"uom\":\"EA\",\"standardCost\":4.75}"
redis> TTL catalog:v1:item:BOLT-M10
(integer) 300
redis> SET lease:reorder-run worker-a NX PX 30000
OK
redis> SET lease:reorder-run worker-b NX PX 30000
(nil)
redis> INCR count:NGP1:LINE-1
(integer) 1
redis> INCRBY count:NGP1:LINE-1 24
(integer) 25
```

The second `SET … NX` returned `(nil)` because the key already existed. That one atomic command is the basis of every lease and lock later in this chapter.

**Hashes** map field names to values inside one key, like a small record. Fields can be read and updated individually, and since Redis 7.4 (Valkey 9.0) individual fields can expire:

```text
redis> HSET machine:NGP1:CNC-07 status RUNNING since 2026-12-18T06:02 operator OP-114
(integer) 3
redis> HGET machine:NGP1:CNC-07 status
"RUNNING"
redis> HSET machine:NGP1:CNC-07 status DOWN since 2026-12-18T09:15
(integer) 0
redis> HGETALL machine:NGP1:CNC-07
1) "status"
2) "DOWN"
3) "since"
4) "2026-12-18T09:15"
5) "operator"
6) "OP-114"
redis> HSET machine:NGP1:CNC-07 alarm SPINDLE-OVERHEAT
(integer) 1
redis> HEXPIRE machine:NGP1:CNC-07 600 FIELDS 1 alarm
1) (integer) 1
redis> HTTL machine:NGP1:CNC-07 FIELDS 2 alarm status
1) (integer) 600
2) (integer) -1
```

`HSET` returns the number of *new* fields, so the second call returned 0 although it changed two fields. `HTTL` answers `-1` for a field without an expiry and would answer `-2` for a field that does not exist; `TTL` uses the same codes for keys.

The other types in brief:

| Type | Holds | Typical use | Commands |
|---|---|---|---|
| List | An ordered sequence; push and pop at both ends | Simple queues, recent-activity lists | `LPUSH`, `RPOP`, `LRANGE`, `BLMOVE` |
| Set | Unique members, unordered | Tags, "who is online" | `SADD`, `SISMEMBER`, `SINTER` |
| Sorted set | Unique members, each with a numeric score, kept in score order | Rankings, time-ordered indexes, sliding windows | `ZADD`, `ZINCRBY`, `ZRANGE`, `ZREMRANGEBYSCORE` |
| Stream | An append-only log of entries with IDs; consumer groups with acknowledgements | Event queues with retries | `XADD`, `XREADGROUP`, `XACK`, `XAUTOCLAIM` |
| Pub/Sub channel | Nothing: messages go to whoever is subscribed at that moment | Live notifications where loss is acceptable | `PUBLISH`, `SUBSCRIBE` |

### Naming keys

A Redis server is one flat namespace per database, and in practice several features, and sometimes several applications, share it. A naming convention prevents collisions and makes the keyspace readable:

```text
<area>:<format version>:<entity>:<id>[:<detail>]

catalog:v1:item:BOLT-M10          a cached item, format version 1
count:NGP1:2026-12-18-A           good-part counts for one plant and shift
rl:sliding:login:10.20.0.15       rate-limit state for one client
lease:reorder-run                 a lease for one scheduled job
events:NGP1:machine-status        a stream of machine status events
```

Put everything that changes the value into the key: the plant, the tenant, the language, the user's permission scope where it matters. A key that lacks one of them serves one user's data to another, as Exercise 5 shows. Validate any part of a key that comes from a request, because an identifier such as `NGP1:*` or one containing another prefix can reach keys it should not. Use a version segment such as `v1`, and change it whenever the shape of the value changes. During a rolling deployment, old and new instances then read and write different keys instead of misreading each other's values.

### Expiry and eviction

`TTL` returns the seconds a key has left, `-1` for a key with no expiry and `-2` for a key that does not exist. An expired key behaves exactly like a missing one:

```text
redis> SET otp:OP-114 492817 EX 2
OK
redis> TTL otp:OP-114
(integer) 2
(2.1 seconds later)
redis> GET otp:OP-114
(nil)
redis> TTL otp:OP-114
(integer) -2
```

The most common expiry bug is silent. A plain `SET` on an existing key *removes* its expiry, so code that updates a cached value without repeating `EX` creates a key that lives forever:

```text
redis> SET catalog:v1:item:GASKET-200 '{"code":"GASKET-200"}' EX 300
OK
redis> SET catalog:v1:item:GASKET-200 '{"code":"GASKET-200","uom":"EA"}'
OK
redis> TTL catalog:v1:item:GASKET-200
(integer) -1
redis> SET catalog:v1:item:GASKET-200 '{"code":"GASKET-200"}' EX 300
OK
redis> SET catalog:v1:item:GASKET-200 '{"code":"GASKET-200","uom":"EA"}' KEEPTTL
OK
redis> TTL catalog:v1:item:GASKET-200
(integer) 300
```

`KEEPTTL` keeps the existing expiry. In code, the safest habit is to pass the expiry on every `SET` of a cache key.

Expiry and eviction are different things. **Expiry** removes keys whose TTL has passed. **Eviction** removes keys, expired or not, because memory is full. The limit is `maxmemory`, and what happens at the limit is the `maxmemory-policy`. The default on both servers is `noeviction`, which refuses writes once memory is full. This transcript sets a 2 MB limit, fills it, and then changes the policy:

```text
redis> CONFIG SET maxmemory 2mb
OK
redis> CONFIG GET maxmemory-policy
1) "maxmemory-policy"
2) "noeviction"
redis> EVAL "for i = 1, 20000 do redis.call('SET', 'fill:' .. i, string.rep('x', 100)) end" 0
(nil)
redis> DBSIZE
(integer) 20009
redis> SET catalog:v1:item:CABLE-4C '{"code":"CABLE-4C"}' EX 300
(error) OOM command not allowed when used memory > 'maxmemory'.
redis> CONFIG SET maxmemory-policy allkeys-lru
OK
redis> SET catalog:v1:item:CABLE-4C '{"code":"CABLE-4C"}' EX 300
OK
(1 second later)
redis> DBSIZE
(integer) 5302
redis> INFO stats
evicted_keys:14708
(other lines omitted)
redis> CONFIG SET maxmemory 0
OK
```

With `noeviction`, the server stopped accepting writes, including cache writes that did not matter. With `allkeys-lru`, it made room by evicting about three quarters of the keys. The server counted 20,009 keys before the eviction because 9 keys from the earlier transcripts were still there. (Valkey evicted more aggressively in the same run: 17,919 keys evicted, leaving 2,091.)

| Policy | Evicts | Use for |
|---|---|---|
| `noeviction` | Nothing; writes fail when memory is full | Data you must not lose: sessions, queues, leases |
| `allkeys-lru` | Any key, least recently used first | A pure cache: the usual choice |
| `allkeys-lfu` | Any key, least frequently used first | A pure cache whose popular keys stay popular |
| `volatile-lru`, `volatile-lfu`, `volatile-ttl`, `volatile-random` | Only keys that have a TTL | A mixed server, where keys without a TTL must survive |
| `allkeys-random` | Any key, at random | Rarely the best choice |

LRU and LFU here are approximations: the server samples a few keys (`maxmemory-samples`, 5 by default) and evicts the best candidate among them, which costs far less than tracking exact order.

> **Professional note:** run caches and data you cannot lose on *separate* servers or managed instances. A cache wants `allkeys-lru` and no persistence; sessions, queues and leases want `noeviction`, persistence and alerts on memory. On a shared server, someone eventually chooses a policy that is wrong for half of the keys. Exercise 8 shows what `volatile-lru` does when most keys have no TTL.

### Transactions are not rollbacks

`MULTI` starts queueing commands and `EXEC` runs the queue without any other client's commands in between. That is all it promises. If a command fails while the queue runs, the others still take effect. There is no rollback:

```text
redis> SET plant:NGP1:name Nagpur
OK
redis> MULTI
OK
redis> SET stock:NGP1:GASKET-200 30
QUEUED
redis> INCR plant:NGP1:name
QUEUED
redis> INCRBY stock:NGP1:GASKET-200 40
QUEUED
redis> EXEC
1) OK
2) (error) ERR value is not an integer or out of range
3) (integer) 70
redis> GET stock:NGP1:GASKET-200
"70"
```

The `INCR` failed because the value is not a number, and the two stock commands ran anyway, so the stock is 70. Only an error detected while queueing, such as a wrong number of arguments, discards the whole transaction:

```text
redis> MULTI
OK
redis> SET stock:NGP1:BOLT-M10 1725
QUEUED
redis> INCRBY stock:NGP1:BOLT-M10
(error) ERR wrong number of arguments for 'incrby' command
redis> EXEC
(error) EXECABORT Transaction discarded because of previous errors.
redis> GET stock:NGP1:BOLT-M10
(nil)
```

When a decision depends on a value, you need more than `MULTI`. You have two tools:

- **`WATCH` for optimistic checks.** `WATCH key`, read the value, then `MULTI … EXEC`. If another client changed the key in between, `EXEC` returns nil and you retry. This works, but it needs retry loops under contention.
- **Lua scripts.** `EVAL` runs a script on the server, and the script runs atomically like a single command: read, decide and write with no interleaving. The leases, rate limits and fencing tokens later in this chapter are all short scripts. Pass key names in `KEYS` and values in `ARGV`, never by building the script text from input. Keep scripts short, because while one runs, every other client waits. After 5 seconds (`busy-reply-threshold`), other clients receive `BUSY` errors.

### Commands that hurt in production

| Command | Problem | Use instead |
|---|---|---|
| `KEYS pattern` | Walks every key while every other client waits | `SCAN` with a cursor, in small steps |
| `DEL` on a huge key | Freeing millions of elements blocks the server (Redis's default) | `UNLINK`, which frees memory in a background thread |
| `FLUSHALL`, `FLUSHDB` | Deletes every key | Nothing, in production; block it with ACLs |
| `MONITOR` | Streams every command to the client; heavy on a busy server | `SLOWLOG`, latency tools, short sessions only |
| `HGETALL`, `SMEMBERS`, `LRANGE 0 -1` on a big collection | Returns everything in one reply | `HSCAN`, `SSCAN`, ranges in pages |

`SCAN` returns a cursor and a batch of keys. You call it again with the cursor until it returns `0`:

```text
redis> SCAN 0 MATCH catalog:v1:item:* COUNT 100
1) "0"
2) 1) "catalog:v1:item:GASKET-200"
   2) "catalog:v1:item:BOLT-M10"
```

The order is not defined: Valkey returned the same two keys in the opposite order. A full scan may also return a key twice, and `COUNT` is a hint, not a limit, so code that scans must tolerate duplicates.

Memory per key is larger than the value. `MEMORY USAGE` reports what a key really costs, and `OBJECT ENCODING` shows the compact encodings that make small hashes and sorted sets cheap:

```text
redis> MEMORY USAGE catalog:v1:item:BOLT-M10
(integer) 115
redis> HSET machine:NGP1:PRESS-02 status RUNNING since 2026-12-18T06:00
(integer) 2
redis> OBJECT ENCODING machine:NGP1:PRESS-02
"listpack"
redis> OBJECT ENCODING downtime:NGP1:2026-12-18
"listpack"
```

The 50-byte JSON document costs 115 bytes in Redis (112 in Valkey), once the 24-byte key and the bookkeeping are counted. For a million small values, the overhead is often larger than the data. Grouping small values into hashes, which use the compact `listpack` encoding while they stay small, is a common way to save memory.

### Round trips and pipelining

A command to a server in the same data centre costs a network round trip, typically a fraction of a millisecond, and the command itself costs microseconds. A loop that sends 500 `GET`s one after another and waits for each reply spends almost all its time waiting. Three fixes, from simplest:

- **Multi-key commands.** `MGET` and `MSET` read or write many keys in one command. In a cluster, the keys must share a slot.
- **Pipelining.** Send many commands without waiting, then read all the replies. node-redis pipelines automatically: commands issued in the same event-loop tick, such as those in one `Promise.all`, go out together.
- **Scripts.** When later commands depend on earlier results, a Lua script runs the whole sequence in one round trip.

## Cache-aside with Redis, step by step — 🔴 P1

Chapter 20 promised caching as a decorator around an adapter. This section builds it in three layers: a connection with sensible failure settings, a small cache-aside helper, and a decorator that adds the helper to any implementation of the application's `ItemCatalog` port.

### Connecting so that a slow cache cannot stall requests

```ts
// src/redisClient.ts
import { createClient } from 'redis';

type ErrorHandler = (err: Error) => void;

/** Connect with settings that keep a slow or absent cache from stalling requests. */
export async function connectRedis(url: string,
                                   onError: ErrorHandler = (err) => console.error(err)) {
  const client = createClient({
    url,
    socket: {
      connectTimeout: 2_000,
      reconnectStrategy: (retries) => Math.min(100 * 2 ** retries, 5_000),   // back off
    },
    disableOfflineQueue: true,     // while disconnected, fail at once instead of queueing
  });
  client.on('error', onError);     // an 'error' event with no listener crashes the process
  await client.connect();
  return client;
}

export type Redis = Awaited<ReturnType<typeof connectRedis>>;
```

Each setting answers a failure:

- **`connectTimeout`** stops a connection attempt from hanging when the server's address does not answer at all.
- **`reconnectStrategy`** reconnects after a lost connection, doubling the wait after each failure up to 5 seconds, so that a hundred instances do not hammer a recovering server together.
- **`disableOfflineQueue`** changes what happens to commands sent while disconnected. By default node-redis queues them until the connection returns, which turns a cache outage into requests that hang. With the queue disabled, commands fail at once and the helper below falls back to the database.
- **The `'error'` listener** is required. A node-redis client emits `'error'` events when its connection fails, and an `'error'` event with no listener crashes a Node.js process.

### The helper

```ts
// src/redisCache.ts
import type { Redis } from './redisClient.js';

export interface CachePolicy {
  ttlSeconds: number;
  jitter?: number;               // 0.1 spreads expiries over ±10% of the TTL
  negativeTtlSeconds?: number;   // how long to remember "not found"; 0 = never
  timeoutMs?: number;            // a cache slower than this counts as a miss
}

/** Reject if `promise` does not settle within `ms`. */
function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  promise.catch(() => {});       // a late failure after the timeout must not go unhandled
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`cache timeout after ${ms} ms`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

export function jittered(ttlSeconds: number, jitter: number, random = Math.random): number {
  return Math.max(1, Math.round(ttlSeconds * (1 - jitter + 2 * jitter * random())));
}

/** Cache-aside over Redis. Values are stored as JSON under `<prefix>:<id>`. */
export class RedisCache {
  readonly #redis: Redis;
  readonly #prefix: string;
  readonly counts = { hits: 0, misses: 0, errors: 0 };

  constructor(redis: Redis, prefix: string) {
    this.#redis = redis;
    this.#prefix = prefix;
  }

  key(id: string): string {
    return `${this.#prefix}:${id}`;
  }

  async getOrLoad<T>(id: string, load: () => Promise<T | null>,
                     policy: CachePolicy): Promise<T | null> {
    const key = this.key(id);
    try {
      const cached = await withTimeout(this.#redis.get(key), policy.timeoutMs ?? 50);
      if (cached !== null) {
        this.counts.hits++;
        return JSON.parse(cached) as T | null;           // "null" is a remembered miss
      }
      this.counts.misses++;
    } catch {
      this.counts.errors++;                              // the cache is optional:
      return load();                                     // serve from the source of truth
    }
    const value = await load();
    const ttl = value === null ? (policy.negativeTtlSeconds ?? 0)
                               : jittered(policy.ttlSeconds, policy.jitter ?? 0.1);
    if (ttl > 0) {
      try {
        await withTimeout(this.#redis.set(key, JSON.stringify(value),
                                          { expiration: { type: 'EX', value: ttl } }),
                          policy.timeoutMs ?? 50);
      } catch {
        this.counts.errors++;
      }
    }
    return value;
  }

  /** Forget a cached value after the source changed. */
  async invalidate(id: string): Promise<void> {
    await this.#redis.unlink(this.key(id));
  }
}
```

The helper makes five decisions, and each is worth defending in a code review:

1. **The cache is optional.** Any error or timeout on the cache counts as a miss, and the value comes from the source of truth. The `catch` serves the request; the counts make the failure visible on dashboards (Chapter 37).
2. **A slow cache is a failed cache.** `withTimeout` gives the cache 50 ms by default. A cache that answers in two seconds is worse than no cache, because every request waits for it. The `promise.catch(() => {})` line matters: if the timeout wins and the Redis call fails later, its rejection would otherwise be unhandled.
3. **TTLs are jittered.** `jittered(300, 0.1)` gives a TTL between 270 and 330 seconds. Without jitter, values loaded together, after a deployment or a bulk import, expire together, and the misses arrive together.
4. **"Not found" is cached briefly.** A missing item is stored as the JSON text `null` for `negativeTtlSeconds`. Without this, requests for a code that does not exist, from a typo or a scanner, reach the database every time. Keep the negative TTL short, because a code that does not exist now may be created in a minute.
5. **Invalidation uses `UNLINK`.** It deletes the key at once and frees the memory in the background.

### The decorator

```ts
// src/catalog.ts
import type { RedisCache } from './redisCache.js';

export interface Item {
  code: string;
  description: string;
  uom: string;
  standardCost: number;
}

/** The port the application uses. The SQL adapter implements it; so does the decorator. */
export interface ItemCatalog {
  find(code: string): Promise<Item | null>;
  rename(code: string, description: string): Promise<void>;
}

/** Adds caching to any ItemCatalog without the application or the adapter knowing. */
export class CachedItemCatalog implements ItemCatalog {
  readonly #inner: ItemCatalog;
  readonly #cache: RedisCache;

  constructor(inner: ItemCatalog, cache: RedisCache) {
    this.#inner = inner;
    this.#cache = cache;
  }

  find(code: string): Promise<Item | null> {
    return this.#cache.getOrLoad(code, () => this.#inner.find(code),
                                 { ttlSeconds: 300, negativeTtlSeconds: 30 });
  }

  async rename(code: string, description: string): Promise<void> {
    await this.#inner.rename(code, description);         // change the source of truth first,
    await this.#cache.invalidate(code);                  // then drop the copy
  }
}
```

The application's use cases receive an `ItemCatalog` and never learn whether it caches. The composition root (Chapter 20) decides, by wrapping the SQL adapter in a `CachedItemCatalog`. The SQL adapter does not know about Redis either. Caching can therefore be added, tuned or removed in one place, and the tests for the use cases do not change.

`rename` shows the invalidation rules from earlier in the chapter: change the source first, then drop the copy. In a real adapter the rename runs in a transaction, and the invalidation must happen after the commit. If the decorator wraps a unit of work rather than a single call, register the invalidation to run after commit.

The tests use an in-memory stand-in for the SQL adapter that counts how often it is asked:

```ts
// test/catalog.test.ts (excerpt)
describe('CachedItemCatalog', () => {
  it('answers repeated reads from the cache', async () => {
    const sql = new MemoryCatalog();
    const catalog = new CachedItemCatalog(sql, new RedisCache(redis, 'catalog:v1:item'));
    await catalog.find('BOLT-M10');
    const item = await catalog.find('BOLT-M10');
    expect(item?.standardCost).toBe(4.75);
    expect(sql.finds).toBe(1);
  });

  it('drops the cached copy when the item changes', async () => {
    const sql = new MemoryCatalog();
    const catalog = new CachedItemCatalog(sql, new RedisCache(redis, 'catalog:v1:item'));
    await catalog.find('BOLT-M10');
    await catalog.rename('BOLT-M10', 'Hex bolt M10 x 40, zinc plated');
    const renamed = await catalog.find('BOLT-M10');
    expect(renamed?.description).toBe('Hex bolt M10 x 40, zinc plated');
    expect(sql.finds).toBe(2);
  });

  it('does not ask the database again for an unknown code within 30 seconds', async () => {
    const sql = new MemoryCatalog();
    const catalog = new CachedItemCatalog(sql, new RedisCache(redis, 'catalog:v1:item'));
    expect(await catalog.find('BOLT-M12')).toBeNull();
    expect(await catalog.find('BOLT-M12')).toBeNull();
    expect(sql.finds).toBe(1);
  });
});
```

### Testing the failure modes

The tests that matter most for a cache are the ones in which the cache misbehaves. Two of them follow. The first uses `CLIENT PAUSE`, a real Redis command that stops the server answering clients for a while, to make the cache slow. The second starts a private server and stops it:

```ts
// test/redisCache.test.ts (excerpt)
it('treats a slow cache as a miss', async () => {
  const cache = new RedisCache(redis, 'catalog:v1:item');
  await admin.sendCommand(['CLIENT', 'PAUSE', '200', 'ALL']);   // the server stops answering
  const started = Date.now();
  const value = await cache.getOrLoad('BOLT-M10', slowLoader('from the database'),
                                      { ...policy, timeoutMs: 50 });
  expect(value).toBe('from the database');
  expect(Date.now() - started).toBeLessThan(150);
  expect(cache.counts.errors).toBe(1);
  await sleep(250);                                    // let the pause end
});
```

```ts
// test/redisCache.test.ts (excerpt)
it('keeps working when Redis is down', async () => {
  const kind = process.env.KV === 'valkey' ? 'valkey' : 'redis';
  const server = await startServer(kind, 56383);
  const errors: Error[] = [];
  const doomed = await connectRedis('redis://127.0.0.1:56383',
                                    (err) => { errors.push(err); });
  await server.stop();                                 // the cache server disappears
  await sleep(50);
  const cache = new RedisCache(doomed, 'catalog:v1:item');
  const value = await cache.getOrLoad('BOLT-M10', slowLoader('from the database'), policy);
  expect(value).toBe('from the database');
  expect(cache.counts.errors).toBe(1);
  expect(errors.length).toBeGreaterThan(0);            // reported, not thrown
  doomed.destroy();
});
```

> **Pitfall:** values do not come back as they went in. JSON has no dates, so a `Date` stored in the cache returns as a string, while TypeScript still claims it is a `Date`. The helper's tests show it. The bug appears only on cache hits, so it survives every test that starts with an empty cache. Cache plain data transfer objects whose fields survive JSON, convert dates explicitly, or validate cached values with a schema (Zod, Chapter 6) on the way out.

## Stampedes and other production failures — 🔴 P1

### A cold key under load

A **cache stampede**, also called a thundering herd or dog-piling, happens when a popular key is missing and many requests miss at the same moment. Each of them runs the expensive query. The in-process `TtlCache` coalesces loads within one instance, but with many instances each one still runs its own load. The fix across instances is a short lease on a "loading" key: whoever gets the lease loads, and the others wait for the value to appear:

```ts
// src/sharedLoad.ts
import { setTimeout as sleep } from 'node:timers/promises';
import { acquireLease, releaseLease } from './lease.js';
import type { Redis } from './redisClient.js';

export interface SharedLoadOptions {
  ttlSeconds: number;
  leaseMs?: number;      // longer than a normal load takes
  pollMs?: number;       // how often waiters look for the value
  maxPolls?: number;     // then give up waiting and load it ourselves
}

/** Cache-aside where, on a miss, only the instance holding the lease loads the value.
 *  The others wait for it to appear in the cache. */
export async function getOrLoadShared<T>(redis: Redis, key: string, load: () => Promise<T>,
                                         options: SharedLoadOptions): Promise<T> {
  const { ttlSeconds, leaseMs = 5_000, pollMs = 25, maxPolls = 200 } = options;
  for (let poll = 0; ; poll++) {
    const cached = await redis.get(key);
    if (cached !== null) return JSON.parse(cached) as T;
    const lease = await acquireLease(redis, `${key}:loading`, leaseMs);
    if (lease) {
      try {
        const value = await load();
        await redis.set(key, JSON.stringify(value),
                        { expiration: { type: 'EX', value: ttlSeconds } });
        return value;
      } finally {
        await releaseLease(redis, lease);
      }
    }
    if (poll >= maxPolls) return load();                 // the loader seems stuck
    await sleep(pollMs);
  }
}
```

The test simulates two application instances, each receiving 20 concurrent requests for a dashboard summary that takes 100 ms to compute:

```ts
// test/sharedLoad.test.ts (excerpt)
describe('a cold key under load', () => {
  it('without protection, every request loads', async () => {
    const load = slowLoader({ plants: 2, lines: 9 }, 100);
    await twentyEach((instance) => new RedisCache(instance, 'dashboard:v1')
      .getOrLoad('summary', load, { ttlSeconds: 30 }));
    expect(load.calls).toBe(40);
  });

  it('with a loading lease, one request loads and the rest wait for it', async () => {
    const load = slowLoader({ plants: 2, lines: 9 }, 100);
    const results = await twentyEach((instance) =>
      getOrLoadShared(instance, 'dashboard:v1:summary', load, { ttlSeconds: 30 }));
    expect(load.calls).toBe(1);
    expect(results.every((r) => r.lines === 9)).toBe(true);
  });
});
```

Without protection, all 40 requests ran the query. With the lease, one did, and 39 waited about 100 ms for its result. Notice the safety valves: the lease expires after `leaseMs`, so a loader that crashes does not block everyone, and waiters give up after `maxPolls` and load the value themselves.

### Jitter, early refresh and serving stale

A lease prevents duplicate loads, but every waiter still waits. Three further techniques make expiry invisible to users:

- **Jitter.** Spread TTLs, as the helper does, so that keys loaded together do not expire together.
- **Serve stale while revalidating.** Keep the old value for a while after it expires. The first request after expiry gets the old value at once and starts one background refresh. HTTP has the same idea in the `stale-while-revalidate` directive (Chapter 25). Exercise 4 builds an in-process version.
- **Refresh early, probabilistically.** Each reader refreshes the value slightly before it expires, with a probability that rises as expiry approaches, so that usually exactly one reader refreshes in time. The paper "Optimal Probabilistic Cache Stampede Prevention" (VLDB 2015) derives the formula, often called XFetch.

For a handful of very hot, expensive values, such as the plant summary every supervisor opens at shift change, the simplest design is often a **scheduled refresh**: a job recomputes the value every 30 seconds and writes it with a TTL of a few minutes. Readers never miss, and the database sees one query per period, whatever the traffic.

### A catalogue of cache failures

| Failure | What you see | Cause | Remedy |
|---|---|---|---|
| Cold start | The database is overloaded after a cache restart, a flush or a new key prefix | Every read misses at once | Coalesce loads, warm the cache before the switch, size the database for the miss rate |
| Stampede on expiry | Latency spikes at regular intervals | A popular key expires and many requests load it | Leases, jitter, serving stale, scheduled refresh |
| Hot key | One server's CPU at 100% while the others idle | One key read tens of thousands of times a second | A short in-process cache in front; client-side caching; copies of the key |
| Big key | Slow commands; network spikes; the server freezes on delete | A hash, list or JSON value of many megabytes | Split it; page through it; `UNLINK`; find it with `redis-cli --bigkeys` |
| Memory full | `OOM command not allowed` errors, or a falling hit ratio | Keys without TTLs; a working set larger than memory; the wrong policy | TTLs on every cache key; `allkeys-lru`; more memory |
| Slow or absent cache | Requests hang or fail when the cache does | No timeouts; queueing while disconnected; no fallback | Timeouts, `disableOfflineQueue`, falling back to the source |
| Failover | Recent writes vanish after a primary fails | Asynchronous replication | Acceptable for caches; for leases and counters, see the next section |
| Format change during deployment | Errors or wrong fields on cache hits after a release | Old and new versions share keys with different shapes | A version segment in every key |
| Negative caching too long | A newly created item stays "not found" | "Not found" cached for minutes | A short negative TTL; delete the key on create |
| Unbounded keyspace | Memory grows for weeks | Keys per user or per query without TTLs | A TTL on every cache key; alerts on key count and memory |

> **Production failure:** at 06:00 every day, 400 supervisors and managers open the plant dashboard. Its summary query takes 3 seconds and is cached for 5 minutes. One morning the key expires at 05:59:58. Every request misses, 400 copies of the query run, the database's CPU reaches 100%, the queries now take 40 seconds, the load balancer's timeout fires, browsers retry and add load. The cache that had hidden an expensive query for months has turned it into an outage. The fixes, in order of value: a scheduled job that recomputes the summary every 30 seconds; a lease so that only one request can ever run the query; serving the stale value during a refresh; and a review of the query itself (Chapter 24).

### Client-side caching

For keys read far more often than they change, Redis 6 and later can help clients cache values in their own memory. The client tells the server, through `CLIENT TRACKING`, which keys it has cached, and the server sends an invalidation message when any client changes one of them. node-redis supports this over the RESP3 protocol:

```ts
// test/clientSideCache.test.ts
import { setTimeout as sleep } from 'node:timers/promises';
import { BasicClientSideCache, createClient } from 'redis';
import { afterAll, describe, expect, it } from 'vitest';
import { url } from './helpers.js';

const local = new BasicClientSideCache({ maxEntries: 10_000 });
const reader = createClient({ url, RESP: 3, clientSideCache: local });
const writer = createClient({ url });
await Promise.all([reader.connect(), writer.connect()]);
afterAll(async () => { await reader.close(); await writer.close(); });

describe('client-side caching with server-assisted invalidation', () => {
  it('serves repeat reads locally until the server says the key changed', async () => {
    await writer.set('plant:NGP1:name', 'Nagpur');
    expect(await reader.get('plant:NGP1:name')).toBe('Nagpur');   // from the server
    expect(await reader.get('plant:NGP1:name')).toBe('Nagpur');   // from local memory
    expect(local.stats().hitCount).toBe(1);

    await writer.set('plant:NGP1:name', 'Nagpur Works');          // another client writes
    await sleep(50);                                              // the invalidation arrives
    expect(await reader.get('plant:NGP1:name')).toBe('Nagpur Works');
    expect(local.stats().missCount).toBe(2);
  });
});
```

The second read was served from local memory, and after another client's `SET`, the server's invalidation made the next read go back to the server. This is the strongest form of in-process caching, because the copies do not wait for a TTL to learn about changes. The costs are memory in every client and invalidation traffic. Reserve it for hot keys that change rarely, such as configuration and reference data, and measure the hit and miss counts before and after.

## Beyond caching: shared state for many instances — 🔴 P1

As soon as an application runs as more than one instance, anything kept in one process's memory is wrong for the others: counters count a fraction of the events, rate limits allow several times the limit, and "only one instance should run this job" becomes "every instance runs it". Redis is a common place for this small shared state, because its single-threaded commands and scripts make each update atomic. Be clear about what it is *not*: the system of record. A counter in Redis is a convenience, and the official figures go to the database.

### Counters

Chapter 7 noted that a `LongAdder` counts correctly only within one JVM. Across instances, use an atomic increment on the server:

```ts
// src/counters.ts
import type { Redis } from './redisClient.js';

const KEEP_SECONDS = 3 * 24 * 3600;                      // live counts are kept three days

/** Add good parts to a line's count for one shift; returns the new total. Safe to call
 *  from any number of instances at once. */
export async function addGoodParts(redis: Redis, plant: string, shift: string,
                                   line: string, qty: number): Promise<number> {
  const key = `count:${plant}:${shift}`;                // one hash per plant and shift
  const [total] = await redis.multi()
    .hIncrBy(key, line, qty)
    .expire(key, KEEP_SECONDS, 'NX')                     // only the first call sets it
    .exec();
  return Number(total);
}

export async function shiftCounts(redis: Redis, plant: string,
                                  shift: string): Promise<Record<string, number>> {
  const raw = await redis.hGetAll(`count:${plant}:${shift}`);
  return Object.fromEntries(Object.entries(raw).map(([line, n]) => [line, Number(n)]));
}
```

`HINCRBY` adds to one field of a hash atomically, so concurrent calls from any number of instances never lose an update. `EXPIRE … NX` sets the expiry only if the key has none, which means the first count of a shift starts a three-day clock and later counts do not extend it. Both commands run in one `MULTI`, so the key never exists without its expiry. The test sends 1,000 increments from four clients at once:

```ts
// test/counters.test.ts (excerpt)
it('count exactly across instances', async () => {
  await Promise.all(instances.flatMap((redis) => Array.from({ length: 250 }, () =>
    addGoodParts(redis, 'NGP1', '2026-12-18-A', 'LINE-1', 1))));
  const counts = await shiftCounts(instances[0]!, 'NGP1', '2026-12-18-A');
  expect(counts).toEqual({ 'LINE-1': 1000 });
  const ttl = await instances[0]!.ttl('count:NGP1:2026-12-18-A');
  expect(ttl).toBeGreaterThan(259_000);
  expect(ttl).toBeLessThanOrEqual(259_200);
});
```

> **In the enterprise:** live counts on a shop-floor display are a good fit. Production quantities that are confirmed to the ERP, paid as incentives or reported to auditors are not: they come from the MES or the ERP confirmations, and a Redis counter that lost its last second of updates in a failover must never be the figure anyone signs. Copy the live counts to the database at the end of each shift if you need their history.

### Rate limits

Chapter 16 warned that `express-rate-limit`'s default store counts per process, so four instances allow four times the limit. A shared store fixes that. Here are two algorithms and an Express middleware:

```ts
// src/rateLimit.ts
import { randomUUID } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import type { Redis } from './redisClient.js';

export interface Decision {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;      // meaningful when not allowed
}

/** At most `limit` requests per fixed window of `windowSeconds` (windows start at
 *  multiples of the window length). */
export async function fixedWindow(redis: Redis, id: string, limit: number,
                                  windowSeconds: number,
                                  nowMs = Date.now()): Promise<Decision> {
  const window = Math.floor(nowMs / 1000 / windowSeconds);
  const key = `rl:fixed:${id}:${window}`;
  const [count] = await redis.multi()
    .incr(key)
    .expire(key, windowSeconds, 'NX')        // in the same transaction as the INCR
    .exec();
  const used = Number(count);
  const windowEndsMs = (window + 1) * windowSeconds * 1000;
  return {
    allowed: used <= limit,
    remaining: Math.max(0, limit - used),
    retryAfterSeconds: Math.ceil((windowEndsMs - nowMs) / 1000),
  };
}

// Keep one sorted-set member per accepted request, scored by its time in milliseconds.
const SLIDING = `
local key, now, window, limit = KEYS[1], tonumber(ARGV[1]), tonumber(ARGV[2]), tonumber(ARGV[3])
redis.call('ZREMRANGEBYSCORE', key, '-inf', now - window)
local used = redis.call('ZCARD', key)
if used < limit then
  redis.call('ZADD', key, now, ARGV[4])
  redis.call('PEXPIRE', key, window)
  return {1, used + 1, 0}
end
local oldest = tonumber(redis.call('ZRANGE', key, 0, 0, 'WITHSCORES')[2])
return {0, used, oldest + window - now}`;

/** At most `limit` requests in any period of `windowSeconds`. */
export async function slidingWindow(redis: Redis, id: string, limit: number,
                                    windowSeconds: number,
                                    nowMs = Date.now()): Promise<Decision> {
  const reply = await redis.eval(SLIDING, {
    keys: [`rl:sliding:${id}`],
    arguments: [String(nowMs), String(windowSeconds * 1000), String(limit), randomUUID()],
  });
  const [allowed, used, waitMs] = (reply as number[]).map(Number);
  return {
    allowed: allowed === 1,
    remaining: Math.max(0, limit - (used ?? limit)),
    retryAfterSeconds: Math.ceil((waitMs ?? 0) / 1000),
  };
}

export interface RateLimitOptions {
  limit: number;
  windowSeconds: number;
  keyOf: (req: Request) => string;
  failOpen?: boolean;             // if Redis is unavailable: allow (true) or refuse (false)
}

/** Express middleware: 429 with Retry-After once the limit is reached. */
export function rateLimit(redis: Redis, options: RateLimitOptions) {
  return async (req: Request, res: Response, next: NextFunction) => {
    let decision: Decision;
    try {
      decision = await slidingWindow(redis, options.keyOf(req), options.limit,
                                     options.windowSeconds);
    } catch {
      if (options.failOpen ?? true) return next();
      return res.status(503).json({ title: 'Service unavailable' });
    }
    if (decision.allowed) return next();
    res.setHeader('Retry-After', String(decision.retryAfterSeconds));
    return res.status(429).json({ title: 'Too many requests' });
  };
}
```

The **fixed window** counts requests per clock window: `INCR` a key named after the window, and expire it with the window. It costs one key per client per window and is easy to explain. Its weakness is the boundary. A client can use its whole limit at the end of one window and again at the start of the next. The **sliding window** keeps one sorted-set member per accepted request, scored by its time, and counts only those in the last `windowSeconds`. The Lua script removes old members, counts, and adds the new one in one atomic step, and tells a refused client how long to wait. The tests show the difference with a limit of 5 requests per 10 seconds:

```ts
// test/rateLimit.test.ts (excerpt)
it('a fixed window lets twice the limit through around a boundary', async () => {
  let allowed = 0;
  for (const t of [9.9, 9.9, 9.9, 9.9, 9.9, 10.1, 10.1, 10.1, 10.1, 10.1]) {
    if ((await fixedWindow(redis, 'OP-114', 5, 10, at(t))).allowed) allowed++;
  }
  expect(allowed).toBe(10);                            // 10 requests within 0.2 seconds
});

it('a sliding window does not', async () => {
  const decisions = [];
  for (const t of [9.9, 9.9, 9.9, 9.9, 9.9, 10.1]) {
    decisions.push(await slidingWindow(redis, 'OP-114', 5, 10, at(t)));
  }
  expect(decisions.filter((d) => d.allowed)).toHaveLength(5);
  expect(decisions.at(-1)).toEqual({ allowed: false, remaining: 0, retryAfterSeconds: 10 });
});
```

Ten requests within 0.2 seconds passed the fixed window, twice the limit. The sliding window refused the sixth, and its `Retry-After` of 10 seconds is when the oldest of the five accepted requests leaves the window. The sliding window costs memory proportional to the limit, one sorted-set member per accepted request, which is fine for limits of tens or hundreds per client. For large limits, use a token bucket (Exercise 6) or an approximation that combines two fixed-window counters.

The last decision is what to do when Redis is unavailable:

- **Fail open:** allow the request. The application stays usable, but the protection is gone while Redis is down. This suits general API limits, which exist to protect capacity.
- **Fail closed:** refuse the request with 503. This suits limits that exist for security, such as login attempts, one-time-password checks and password resets, where an outage of the limiter must not become an opening for brute force.

The middleware makes this an explicit option, and the test proves both behaviours with a disconnected client. Many teams rate-limit at the API gateway or reverse proxy instead (Chapter 25), which works for limits by client or IP address. Limits that depend on the user or the business operation, such as "three password-reset emails per account per hour", stay in the application.

### Leases, locks and fencing tokens

"Only one instance may run the nightly reorder calculation" needs mutual exclusion between processes. With Redis, the building block is a **lease**: a key set with `NX` and an expiry. The expiry matters, because without it a crashed holder would hold the lock forever. The value matters too: it must be a random token, so that a holder can prove the lease is still its own:

```ts
// src/lease.ts
import { randomUUID } from 'node:crypto';
import type { Redis } from './redisClient.js';

export interface Lease {
  name: string;
  token: string;        // proves which holder this is
}

export interface FencedLease extends Lease {
  fence: number;        // grows with every grant; the protected resource checks it
}

/** Try to take the lease for `ttlMs`. Returns null if someone else holds it. */
export async function acquireLease(redis: Redis, name: string,
                                   ttlMs: number): Promise<Lease | null> {
  const token = randomUUID();
  const ok = await redis.set(name, token,
                             { condition: 'NX', expiration: { type: 'PX', value: ttlMs } });
  return ok === 'OK' ? { name, token } : null;
}

// Delete the key only if it still holds our token: one atomic step on the server.
const RELEASE = `
if redis.call('GET', KEYS[1]) == ARGV[1] then
  return redis.call('DEL', KEYS[1])
end
return 0`;

/** Release the lease if we still hold it. Works on every Redis and Valkey version. */
export async function releaseLease(redis: Redis, lease: Lease): Promise<boolean> {
  const deleted = await redis.eval(RELEASE, { keys: [lease.name], arguments: [lease.token] });
  return deleted === 1;
}

/** The same in one command: Redis 8.4 or later, Valkey 9.2 or later. */
export async function releaseLeaseWithDelex(redis: Redis, lease: Lease): Promise<boolean> {
  const deleted = await redis.delEx(lease.name, { condition: 'IFEQ', matchValue: lease.token });
  return deleted === 1;
}

// Grant the lease and number the grant in one atomic step, so fences follow grant order.
const ACQUIRE_FENCED = `
if redis.call('SET', KEYS[1], ARGV[1], 'NX', 'PX', ARGV[2]) then
  return redis.call('INCR', KEYS[2])
end
return 0`;

/** Take the lease with a fencing token. In a cluster, put the name in braces,
 *  such as `{lease:reorder-run}`, so that both keys live in the same slot. */
export async function acquireFencedLease(redis: Redis, name: string,
                                         ttlMs: number): Promise<FencedLease | null> {
  const token = randomUUID();
  const fence = Number(await redis.eval(ACQUIRE_FENCED, {
    keys: [name, `${name}:fence`], arguments: [token, String(ttlMs)],
  }));
  return fence === 0 ? null : { name, token, fence };
}
```

Releasing is where naive code goes wrong. If holder A stalls past its TTL, B acquires the lease, and A then runs `DEL`, A deletes *B's* lease and a third holder can start. `releaseLease` therefore deletes the key only if it still holds A's token, in one atomic Lua script. Redis 8.4 and Valkey 9.2 can do the same in one command, `DELEX`:

```text
redis> SET lease:nightly-sync 6f1c-worker-a NX PX 30000
OK
redis> DELEX lease:nightly-sync IFEQ 9b2e-worker-b
(integer) 0
redis> DELEX lease:nightly-sync IFEQ 6f1c-worker-a
(integer) 1
```

The tests check both versions against the stall:

```ts
// test/lease.test.ts (excerpt)
it.each([
  ['a Lua script', releaseLease],
  ['DELEX', releaseLeaseWithDelex],
])('with %s, a late holder cannot release the next holder\'s lease', async (_, release) => {
  const a = await acquireLease(redis, 'lease:reorder-run', 100);
  await sleep(150);                                    // A stalls; its lease expires
  const b = await acquireLease(redis, 'lease:reorder-run', 30_000);
  expect(b).not.toBeNull();
  expect(await release(redis, a!)).toBe(false);        // A's release does nothing...
  expect(await redis.get('lease:reorder-run')).toBe(b!.token);   // ...B still holds it
});
```

A lease with expiry still cannot guarantee mutual exclusion on its own. Holder A can pause after checking that it holds the lease, for a garbage-collection pause, a slow disk, or a virtual machine migration, and resume after B has taken over. Both then believe they hold the lease. Martin Kleppmann's essay "How to do distributed locking" (2016) explains the problem and the remedy: a **fencing token**, a number that increases with every grant, which the protected resource checks:

```mermaid
sequenceDiagram
  participant A as Worker A
  participant R as Redis
  participant B as Worker B
  participant D as Database
  A->>R: acquire lease, fence 1
  Note over A: long pause, the lease expires
  B->>R: acquire lease, fence 2
  B->>D: write with fence 2
  D-->>B: accepted, last fence is now 2
  A->>D: write with fence 1
  D-->>A: refused, 1 is not above 2
```

`acquireFencedLease` grants the lease and increments a counter in one script, so fences follow the order of grants. The database does the checking, with an ordinary conditional `UPDATE`:

```ts
// test/lease.test.ts (excerpt)
it('fencing tokens let the database refuse a stale holder', async () => {
  const db = await PGlite.create();
  await db.exec(`CREATE TABLE job_runs (job text PRIMARY KEY, last_fence bigint NOT NULL);
                 INSERT INTO job_runs VALUES ('reorder-run', 0);`);
  const record = async (fence: number) => (await db.query(
    `UPDATE job_runs SET last_fence = $1 WHERE job = 'reorder-run' AND last_fence < $1`,
    [fence])).affectedRows;

  const a = await acquireFencedLease(redis, '{lease:reorder-run}', 100);
  await sleep(150);                                    // A stalls past its lease
  const b = await acquireFencedLease(redis, '{lease:reorder-run}', 30_000);
  expect([a!.fence, b!.fence]).toEqual([1, 2]);
  expect(await record(b!.fence)).toBe(1);              // B writes
  expect(await record(a!.fence)).toBe(0);              // A wakes up: refused
  await db.close();
});
```

> **Discussion:** Redis's documentation also describes *Redlock*, which takes a lease on a majority of several independent Redis servers to survive the failure of one. Kleppmann's essay argues that Redlock still depends on timing assumptions, and that correctness needs fencing whatever the lock service. The working rule that follows: use Redis leases for **efficiency**, to avoid duplicate work, and make **correctness** depend on the database: a unique constraint on the run, a conditional update with a fence, or a row lock in a transaction (Chapter 24). If a duplicate run would merely waste time, a lease is enough. If it would post stock twice, the database must refuse the second one.

### Sessions

A server-side session store holds each logged-in user's session under a random ID, sent to the browser in a cookie. With several instances, the store must be shared, and Redis is the usual choice: `connect-redis` for `express-session`, Spring Session's Redis module, or ASP.NET Core's distributed cache behind `AddSession`. Treat the session server as data you must not lose: `noeviction`, persistence, and a TTL equal to the idle timeout, renewed on activity. Chapter 26 compares sessions with tokens and covers the security rules, such as issuing a new session ID at login.

### Streams instead of Pub/Sub

Pub/Sub delivers a message to the clients subscribed at that moment, and to nobody else. With no subscriber, the message is simply gone, and `PUBLISH` reports how many clients received it:

```text
redis> PUBLISH alerts:NGP1 "CNC-09 DOWN"
(integer) 0
```

That is fine for "refresh your screen" hints, and wrong for anything that must be processed. **Streams** keep their entries. A consumer group tracks which entries each consumer has read, and an entry stays *pending* until the consumer acknowledges it with `XACK`. If a consumer crashes, another one can claim its pending entries after a timeout:

```ts
// src/machineEvents.ts
import type { Redis } from './redisClient.js';

export interface StatusEvent {
  machine: string;
  status: 'RUNNING' | 'IDLE' | 'DOWN';
  at: string;                                  // ISO timestamp from the machine gateway
}

export const streamOf = (plant: string) => `events:${plant}:machine-status`;

/** Append an event; keep roughly the newest 10,000. */
export function publishStatus(redis: Redis, plant: string, event: StatusEvent) {
  return redis.xAdd(streamOf(plant), '*', { ...event }, {
    TRIM: { strategy: 'MAXLEN', strategyModifier: '~', threshold: 10_000 },
  });
}

/** Create the consumer group (and the stream) unless it exists. */
export async function ensureGroup(redis: Redis, stream: string, group: string) {
  try {
    await redis.xGroupCreate(stream, group, '0', { MKSTREAM: true });
  } catch (err) {
    if (!(err instanceof Error && err.message.startsWith('BUSYGROUP'))) throw err;
  }
}

type Handler = (id: string, event: StatusEvent) => Promise<void>;

/** Read up to `count` new events for this consumer and acknowledge each one handled.
 *  An event whose handler throws stays pending, to be retried or claimed later. */
export async function consumeNew(redis: Redis, stream: string, group: string,
                                 consumer: string, handle: Handler, count = 10) {
  const reply = await redis.xReadGroup(group, consumer, { key: stream, id: '>' },
                                       { COUNT: count, BLOCK: 100 });
  const messages = reply?.[0]?.messages ?? [];
  let handled = 0;
  for (const { id, message } of messages) {
    try {
      await handle(id, message as unknown as StatusEvent);
      await redis.xAck(stream, group, id);
      handled++;
    } catch {
      // not acknowledged: it stays in this consumer's pending list
    }
  }
  return { read: messages.length, handled };
}

/** Take over events that another consumer read but has not acknowledged for `minIdleMs`. */
export async function claimStuck(redis: Redis, stream: string, group: string,
                                 consumer: string, minIdleMs: number, handle: Handler) {
  const { messages } = await redis.xAutoClaim(stream, group, consumer, minIdleMs, '0-0',
                                              { COUNT: 10 });
  let handled = 0;
  for (const entry of messages) {
    if (entry === null) continue;                    // deleted from the stream meanwhile
    await handle(entry.id, entry.message as unknown as StatusEvent);
    await redis.xAck(stream, group, entry.id);
    handled++;
  }
  return handled;
}
```

The test publishes three status events, lets consumer A fail on the third, and lets consumer B claim it:

```ts
// test/machineEvents.test.ts (excerpt)
const seenByA: string[] = [];
const a = await consumeNew(redis, stream, 'dashboard', 'worker-a', async (_id, event) => {
  if (event.machine === 'CNC-09') throw new Error('worker-a crashed');
  seenByA.push(event.machine);
});
expect(a).toEqual({ read: 3, handled: 2 });
expect(seenByA).toEqual(['CNC-07', 'CNC-08']);
expect((await redis.xPending(stream, 'dashboard')).pending).toBe(1);

await sleep(60);
const seenByB: StatusEvent[] = [];
const claimed = await claimStuck(redis, stream, 'dashboard', 'worker-b', 50,
                                 async (_id, event) => { seenByB.push(event); });
expect(claimed).toBe(1);
expect(seenByB.map((e) => e.machine)).toEqual(['CNC-09']);
expect((await redis.xPending(stream, 'dashboard')).pending).toBe(0);
```

Three details matter in production. Handlers must be idempotent, because a claimed entry may already have been partly processed. Trimming with `MAXLEN ~ 10000` keeps memory bounded but deletes old entries whether or not anyone read them, so a stream is not an audit log. And an entry that fails every time will be claimed forever, so count deliveries (`XPENDING` reports them) and move such *poison* entries aside after a few attempts. Chapter 41 compares Redis Streams with RabbitMQ and Kafka. Streams suit modest volumes inside one system. Durable, replayable events shared between many systems belong in a message broker.

### Top-N with sorted sets

A sorted set keeps members ordered by score, and `ZINCRBY` adds to a member's score atomically. That makes live rankings one command each, such as minutes of downtime per machine today:

```text
redis> ZINCRBY downtime:NGP1:2026-12-18 35 CNC-07
"35"
redis> ZINCRBY downtime:NGP1:2026-12-18 12 PRESS-02
"12"
redis> ZINCRBY downtime:NGP1:2026-12-18 50 CNC-09
"50"
redis> ZINCRBY downtime:NGP1:2026-12-18 20 CNC-07
"55"
redis> ZRANGE downtime:NGP1:2026-12-18 0 1 REV WITHSCORES
1) "CNC-07"
2) "55"
3) "CNC-09"
4) "50"
```

`ZRANGE … REV WITHSCORES` returns the top entries with their scores, and the cost grows only with the logarithm of the set's size. For the shift report, the figures still come from the database (the gaps-and-islands query in Chapter 21). The sorted set serves the live screen.

## Caches in Spring Boot and ASP.NET Core — 🟡 P2

Both frameworks offer read-through caching with very little code. Both also have defaults that surprised the authors of this chapter when tested.

### Spring's @Cacheable

```java
// src/main/java/com/example/catalog/CatalogService.java
package com.example.catalog;

import org.springframework.cache.annotation.CacheEvict;
import org.springframework.cache.annotation.Cacheable;
import org.springframework.stereotype.Service;

@Service
public class CatalogService {
    private final ItemRepository items;

    public CatalogService(ItemRepository items) {
        this.items = items;
    }

    // sync = true asks the cache to let one caller load a missing key while the others
    // wait. RedisCacheManager does so only with a locking cache writer: see the tests.
    @Cacheable(cacheNames = "catalog", key = "#code", sync = true)
    public ItemDto find(String code) {
        return items.find(code).orElseThrow(() -> new IllegalArgumentException(code));
    }

    @CacheEvict(cacheNames = "catalog", key = "#code")
    public void rename(String code, String description) {
        items.rename(code, description);
    }
}
```

`@Cacheable` wraps the method: on a hit, the method does not run. `@CacheEvict` removes the entry when the item is renamed, after the method succeeds. With `spring-boot-starter-data-redis` on the class path and `spring.cache.type=redis`, the cache is a `RedisCacheManager`. Four findings from the tests, run with Spring Boot 4.2.1 against Redis 8.12.2:

1. **The default configuration could not store the record.** Without a configured serializer, the first `find` failed with `IllegalStateException: Cannot serialize value of type com.example.catalog.ItemDto without a serializer`. The configuration below fixes it with a JSON serializer bound to the one class.
2. **The stored value is readable JSON** under the key `catalog::BOLT-M10`, with the five-minute TTL.
3. **`sync = true` did not stop concurrent loads by itself.** Twenty threads missing at once ran the slow repository method 20 times. Spring documents `sync` as an optional feature that depends on the cache provider. In these tests, the Redis cache honoured it only with a *locking* cache writer.
4. **With the locking writer, there was 1 load.** But the library derives the lock key from the cache *name* only. While one item loads, loads and writes of every other item in the same cache, on every instance, wait for the lock.

```java
// src/main/java/com/example/catalog/CacheConfig.java
package com.example.catalog;

import java.time.Duration;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.cache.autoconfigure.RedisCacheManagerBuilderCustomizer;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.data.redis.cache.RedisCacheConfiguration;
import org.springframework.data.redis.cache.RedisCacheWriter;
import org.springframework.data.redis.connection.RedisConnectionFactory;
import org.springframework.data.redis.serializer.JacksonJsonRedisSerializer;
import org.springframework.data.redis.serializer.RedisSerializationContext.SerializationPair;

@Configuration
class CacheConfig {
    /** The "catalog" cache stores ItemDto as plain JSON, for five minutes. */
    @Bean
    RedisCacheManagerBuilderCustomizer catalogCache(RedisConnectionFactory connections,
            @Value("${catalog.cache.locking:false}") boolean locking) {
        var catalog = RedisCacheConfiguration.defaultCacheConfig()
            .entryTtl(Duration.ofMinutes(5))
            .serializeValuesWith(SerializationPair.fromSerializer(
                new JacksonJsonRedisSerializer<>(ItemDto.class)));
        return builder -> {
            if (locking) {   // loads and writes for a cache take turns, across all instances
                builder.cacheWriter(RedisCacheWriter.lockingRedisCacheWriter(connections));
            }
            builder.withCacheConfiguration("catalog", catalog);
        };
    }
}
```

The tests printed:

```text
catalog::BOLT-M10 = {"code":"BOLT-M10","description":"Hex bolt M10 x 40","standardCost":4.75}
TTL seconds: 300
default writer, 20 concurrent misses: 20 loads
locking writer, 20 concurrent misses: 1 load(s)
```

So use the locking writer only for small caches with quick loads, or protect expensive keys in the service itself, for example with a lease as in `getOrLoadShared`. For in-process caching, Caffeine's cache manager coalesces loads per key, without these trade-offs.

> **Security:** avoid serializers that store class names in the cached data and use them to choose what to construct on reading, such as Java serialization or JSON with "default typing" switched on. Anyone who can write to the cache can then make every instance instantiate classes of their choice, which has repeatedly led to remote code execution. A serializer bound to one known type, as in `CacheConfig`, cannot be tricked this way.

### .NET's HybridCache

Chapter 19's plant cache never expired. `HybridCache`, generally available since March 2025 in the `Microsoft.Extensions.Caching.Hybrid` package, combines an in-process level (L1) with an optional distributed level (L2), and coalesces concurrent loads of a key. Registration and use:

```csharp
// Program.cs (excerpt)
ServiceProvider NewInstance()
{
    var services = new ServiceCollection();
    services.AddStackExchangeRedisCache(options => options.Configuration = redis);   // L2
    services.AddHybridCache(options => options.DefaultEntryOptions = new HybridCacheEntryOptions
    {
        Expiration = TimeSpan.FromMinutes(5),               // in Redis
        LocalCacheExpiration = TimeSpan.FromMinutes(1),     // in this process
    });
    services.AddSingleton<CatalogQueries>(sp =>
        new CatalogQueries(sp.GetRequiredService<HybridCache>(), LoadFromDatabase));
    return services.BuildServiceProvider();
}
```

```csharp
// Program.cs (excerpt)
public sealed class CatalogQueries(HybridCache cache,
                                   Func<string, CancellationToken, ValueTask<ItemDto?>> load)
{
    public ValueTask<ItemDto?> FindAsync(string code, CancellationToken ct = default) =>
        cache.GetOrCreateAsync(
            $"catalog:v1:item:{code}",
            token => load(code, token),                     // concurrent callers share one load
            tags: ["catalog"],
            cancellationToken: ct);

    public ValueTask RenamedAsync(string code, CancellationToken ct = default) =>
        cache.RemoveByTagAsync("catalog", ct);              // or RemoveAsync for the one key
}
```

The demonstration program creates two service providers, A and B, standing in for two application instances, and a third, C, later. It prints:

```text
A: 50 concurrent reads of a cold key -> 1 database load(s)
B: first read -> 1 database load(s) in total (served from Redis)
Redis: Hash with fields data (146 bytes), absexp (18 bytes), sldexp (2 bytes)
A after RemoveByTagAsync: Hex bolt M10 x 40 (database read 2)
B after A's RemoveByTagAsync: Hex bolt M10 x 40 (database read 1)
C, a new instance: Hex bolt M10 x 40 (database read 2)
```

Line by line:

- **Coalescing works.** Fifty concurrent reads of a cold key ran the database query once.
- **L2 works.** Instance B's first read came from Redis without a query. The entry is stored as a Redis *hash* of three fields: reading it with `GET` fails with `WRONGTYPE`, which matters if other code inspects the keys.
- **Tag invalidation reached Redis but not the other instance's memory.** After A called `RemoveByTagAsync("catalog")`, A and the new instance C both loaded fresh data ("database read 2"). B still served its in-process copy, "database read 1", and would do so until its one-minute `LocalCacheExpiration` passed.

The last point is the general weakness of two-level caches. Keep `LocalCacheExpiration` short for data that users edit, and accept that a change can take that long to appear on every instance. If that is too slow, send an invalidation message to every instance, or skip L1 for that data.

## Observing and debugging a cache — 🔴 P1

A cache without metrics fails silently: the hit ratio drifts down, the database takes the load, and nobody connects the two. Watch these, per cache and per instance where possible (Chapter 37 covers dashboards and alerts):

- **Hit ratio, per cache.** Count hits and misses in the application, as `RedisCache.counts` does, labelled by cache name. The server's own counters mix every kind of key.
- **Latency and errors of cache calls**, including timeouts. A cache whose p99 latency approaches the database's is not saving anything.
- **Memory**: `used_memory` against `maxmemory`, and **evictions** (`evicted_keys`). Rising evictions with a falling hit ratio mean the working set no longer fits.
- **Key count and expiries**, from `INFO keyspace`. A key count that only grows means keys without TTLs.
- **Connections and operations per second**, to spot connection leaks and traffic changes.
- **Replication lag** on replicated setups.

`INFO` reports the server's view. This transcript resets the statistics, reads one existing and one missing key, and shows the counters:

```text
redis> CONFIG RESETSTAT
OK
redis> GET catalog:v1:item:BOLT-M10
"{\"code\":\"BOLT-M10\",\"uom\":\"EA\",\"standardCost\":4.75}"
redis> GET catalog:v1:item:IMPELLER-200
(nil)
redis> INFO stats
expired_keys:0
evicted_keys:0
keyspace_hits:1
keyspace_misses:1
(other lines omitted)
```

`keyspace_hits` and `keyspace_misses` count every key lookup on the server, including leases, counters and rate-limit keys, so compute the cache's hit ratio in the application instead. `expired_keys` and `evicted_keys` show whether keys leave by TTL, which is healthy, or by memory pressure, which is not.

When something is wrong, these tools help:

| Tool | Shows | Notes |
|---|---|---|
| `SLOWLOG GET 10` | The slowest recent commands, with arguments | Commands over 10 ms are logged by default |
| `LATENCY DOCTOR` | A report on latency spikes and likely causes | Needs `latency-monitor-threshold` set above 0 |
| `redis-cli --bigkeys`, `--memkeys` | The largest keys of each type | Uses `SCAN`, so it is safe on a live server, if slow |
| `redis-cli --hotkeys` | The most frequently accessed keys | Works only with an LFU eviction policy; otherwise it reports an error |
| `MEMORY USAGE key`, `OBJECT ENCODING key` | One key's real cost and encoding | As shown earlier in this section |
| `CLIENT LIST` | Every connection: address, age, idle time, last command | Finds connection leaks |

And a table of symptoms:

| Symptom | Likely cause | First check |
|---|---|---|
| Database load jumped after a release | Hit ratio fell: changed keys, a new serializer, shorter TTLs | Hit ratio per cache before and after the release |
| Users see old data after an edit | Missing invalidation, the stale-set race, or in-process copies on other instances | Which code path changed the data; the TTLs at each level |
| Latency spikes at regular intervals | Synchronised expiry: a stampede | TTL distribution of hot keys; whether loads are coalesced |
| `OOM command not allowed` errors | Memory full under `noeviction`, or no evictable keys | Policy, key count, keys without TTLs |
| Requests hang while Redis is down | No timeouts; commands queued while disconnected | Client options and the fallback path |
| One server at 100% CPU | A hot key, a big key, `KEYS`, or a long script | `SLOWLOG`, `--hotkeys`, `--bigkeys` |
| `WRONGTYPE Operation against a key holding the wrong kind of value` | Two features use the same key name for different types | The key naming convention |

## Security — 🔴 P1

A Redis server holds whatever the applications put in it: session IDs, personal data, cached query results. It is also a remote execution engine, since it runs Lua scripts. Exposed Redis servers on the internet have long been attacked automatically. Secure it in layers:

1. **Network.** Only the application's network may reach it: a private subnet, security groups, no public address. Since version 3.2, *protected mode*, on by default, makes a server whose default user has no password accept only local connections. It is a safety net, not a configuration.
2. **Authentication and least privilege.** Since Redis 6, ACLs define users with passwords, allowed key patterns and allowed commands. Give each application its own user, limited to its key prefixes, without the dangerous commands:

```text
redis> ACL SETUSER inventory-app on >change-me-from-the-vault ~catalog:* ~count:* ~rl:*
OK
redis> ACL SETUSER inventory-app +@read +@write -@dangerous
OK
redis> ACL DRYRUN inventory-app GET catalog:v1:item:BOLT-M10
OK
redis> ACL DRYRUN inventory-app GET payroll:2026-12
"User inventory-app has no permissions to access the 'payroll:2026-12' key"
redis> ACL DRYRUN inventory-app FLUSHALL
"User inventory-app has no permissions to run the 'flushall' command"
redis> ACL DRYRUN inventory-app KEYS *
"User inventory-app has no permissions to run the 'keys' command"
```

`ACL DRYRUN` checks a command against a user's permissions without running it, which makes ACLs easy to test before deploying. `-@dangerous` removes the commands the server classifies as dangerous, including `FLUSHALL`, `KEYS`, `MONITOR`, `SHUTDOWN` and `DEBUG`. The password belongs in the secret store, never in the code or the repository (Chapter 38).

3. **Encryption in transit.** Use TLS (`rediss://` URLs) whenever traffic crosses a network you do not fully control. Managed services offer it, and many require it.
4. **Keys that include the scope.** Cache keys must contain everything that determines who may see the value. A dashboard summary cached under one key for every plant shows Nagpur's figures to Pune's supervisors. Check authorization *before* reading the cache, never only inside the loader that runs on a miss. Exercise 5 is exactly this bug.
5. **No injection.** Pass keys and values to Lua through `KEYS` and `ARGV`, never by concatenating them into the script, and validate the parts of keys that come from requests.
6. **Safe serialization.** Store data, not objects: JSON bound to known types, never native serialization formats such as Java serialization, .NET's `BinaryFormatter` or Python's `pickle`.
7. **Less sensitive data.** Do not cache secrets or personal data you do not need. Remember that persistence files, replicas and backups contain everything in memory, and set TTLs on sessions and personal data.

## Choosing: a decision guide — 🔴 P1

| Need | Use | Not |
|---|---|---|
| Small reference data read constantly | An in-process cache with a TTL, or loaded at start-up and refreshed | A network round trip per read |
| Shared read-heavy data across instances | Redis cache-aside with a TTL and invalidation on change | Caching without a TTL |
| Both: very hot data in many instances | Two levels: in-process with a short TTL over Redis (`HybridCache`, Caffeine plus Redis), or client-side caching | Long in-process TTLs for data that users edit |
| An expensive aggregate read by hundreds of users | A scheduled refresh, or a lease plus serving stale | A plain TTL that expires at the peak |
| Counters, rate limits across instances | Redis `INCR`/`HINCRBY`, Lua scripts | Per-process memory |
| Avoiding duplicate work by scheduled jobs | A Redis lease with a token | A bare `SET NX` with `DEL` |
| Correctness under concurrency: stock, money, approvals | Database transactions, constraints, row locks (Chapter 24) | A Redis lock alone |
| Notifications that may be lost | Pub/Sub | Pub/Sub for work that must be done |
| A work queue with acknowledgements, modest volume | Redis Streams with a consumer group | Lists without acknowledgements |
| Durable events shared between systems | A message broker (Chapter 41) | Redis Streams trimmed by length |
| The system of record | The database | Any cache |

## Common mistakes and a review checklist — 🔴 P1

| Mistake | What happens | Instead |
|---|---|---|
| A plain `SET` that updates a cached value | The key loses its TTL and lives forever | Pass the expiry on every `SET`, or `KEEPTTL` |
| Updating the cache on write | Concurrent writes leave the older value cached | Delete on write, after commit |
| Deleting the cache before writing the database | A read in between caches the old value | Database first, then delete |
| Cache keys without the plant, tenant or user scope | Data shown to the wrong users | Every determining input in the key; authorize first |
| No timeout on cache calls | A slow cache stalls every request | A short timeout; treat it as a miss |
| One TTL for everything loaded together | Synchronised expiry; stampedes | Jitter; coalesced loads |
| Caching failures or caching "not found" for long | Errors or missing items persist | Never cache errors; short negative TTLs |
| `KEYS` in application code | The server freezes as data grows | `SCAN` |
| A lock without a token, released with `DEL` | One holder deletes another's lock | Tokens and compare-and-delete; fencing for correctness |
| Caches and must-keep data on one server | Eviction removes sessions, or caches fill memory | Separate servers with their own policies |
| Native serialization of cached objects | Remote code execution if the cache is compromised | JSON bound to known types |

Before approving code that adds or changes a cache, check:

- the staleness budget is written down, and the TTL fits it;
- every cache key has a TTL, a version segment, and every input that determines the value;
- authorization happens before the cache is read;
- writes invalidate after commit, and the source changes first;
- cache errors and timeouts fall back to the source, and are counted;
- concurrent misses are coalesced where a load is expensive;
- cached values survive serialization, and the tests include a cache hit, not only misses;
- leases carry tokens, and correctness does not depend on them alone;
- hit ratio, latency, memory and evictions are visible on a dashboard.

## Exercises

Exercises 4 to 7 involve code. Write and run it against a Redis or Valkey server of your own; a container or a package from your operating system is enough. Their solutions are tested against both servers.

1. **[Calculate, Easy]** The item lookup endpoint receives 1,200 requests per second at the shift-change peak. From the application, a database lookup takes 8 ms and a Redis `GET` 0.4 ms. (a) With a 95% hit ratio, how many lookups per second reach the database, and what is the average lookup time? (b) A release changes every key's prefix, and for several minutes the hit ratio is 0%. What happens to the database load? (c) The database can serve 300 lookups per second at acceptable latency. What is the lowest hit ratio it survives? (d) There are 180,000 items, each costing about 600 bytes in Redis, and 20% of them receive 95% of the reads. How much memory does caching all of them need, and how much the popular 20%?

2. **[Design, Medium]** Plan the caching for the purchase requisition application of Chapter 20. For each item below, decide whether to cache it; if so, where, with what TTL and what invalidation; and what a user sees when the cached copy is stale. (a) The list of plants and cost centres. (b) The count of requisitions waiting for the current user's approval, shown in the page header. (c) An approver's approval limit, used to decide whether they may approve. (d) Item descriptions and units shown on requisition lines. (e) The PDF of an approved purchase order. (f) Currency exchange rates, published by finance once a day at 10:00.

3. **[Debug, Medium]** After a master-data clerk renamed an item, users saw the old description for five more minutes. The cache code follows every rule in this chapter: the database changes first, the key is deleted after the commit, and every key has a 300-second TTL. The logs of the two application instances show:

```text
10:02:11.120  app-2  GET  /items/BOLT-M10  cache miss, SELECT returns "Hex bolt M10 x 40"
10:02:11.135  app-1  PUT  /items/BOLT-M10  UPDATE committed: "Hex bolt M10 x 40, zinc plated"
10:02:11.137  app-1  cache UNLINK catalog:v1:item:BOLT-M10
10:02:11.410  app-2  cache SET catalog:v1:item:BOLT-M10 EX 300 ("Hex bolt M10 x 40")
10:02:11.411  app-2  GC pause of 262 ms reported
```

Explain what happened, why the TTL did not help sooner, and propose two fixes with their costs.

4. **[Write, Medium]** Write an in-process cache with *stale-while-revalidate*. Within its TTL, an entry is served as usual. For `staleMs` after the TTL, it is served at once while a single background load refreshes it. After that, or when the entry is missing, callers wait for a load, and concurrent callers share it. A failed background refresh must not reject any caller's promise or crash the process: report it through a callback and keep serving the stale value. Test all four behaviours with an injected clock.

5. **[Review, Medium]** A colleague's pull request adds a cached plant dashboard. Supervisors may see only the plants listed in `user.plants`. Find three problems, at least one of them a security bug, and write the corrected route with tests that would have caught the security bug.

```ts
// src/exercises/dashboardBuggy.ts
import { Router } from 'express';
import type { RedisCache } from '../redisCache.js';

export interface Dashboards {
  summary(plant: string): Promise<{ plant: string; goodParts: number }>;
}

export function dashboardRoutes(cache: RedisCache, dashboards: Dashboards) {
  const router = Router();
  router.get('/dashboard/summary', async (req, res) => {
    const user = res.locals.user as { plants: string[] };        // set by the auth middleware
    const plant = String(req.query.plant ?? user.plants[0]);
    const summary = await cache.getOrLoad('summary', () => dashboards.summary(plant),
                                          { ttlSeconds: 30 });
    res.json(summary);
  });
  return router;
}
```

6. **[Write, Hard]** Implement a token-bucket rate limiter as a Lua script. Each client has a bucket of `capacity` tokens, refilled with one token every `refillMs` milliseconds, up to the capacity. A request takes a token or is refused with the time until the next token. Return the same `Decision` type as the rate limiters in this chapter, and prove with tests that (a) a bucket of 10 allows a burst of 10 and then one request per second, and (b) four instances sharing one client's bucket allow exactly 10 requests between them.

7. **[Debug, Medium]** This function is meant to run the nightly MRP calculation on only one instance. The calculation usually takes 40 seconds, but at month end it takes up to 3 minutes. Describe, with a timeline, what happens at month end with three instances. Then fix it so that the lease outlives long runs and the work learns when the lease is lost, and say what the database must also do.

```ts
// src/exercises/naiveLock.ts
import type { Redis } from '../redisClient.js';

/** Run the nightly MRP job on one instance only. (It does not always manage that.) */
export async function runMrpOnce(redis: Redis, runMrp: () => Promise<void>,
                                 ttlMs = 60_000): Promise<boolean> {
  const ok = await redis.set('lock:mrp-run', '1',
                             { condition: 'NX', expiration: { type: 'PX', value: ttlMs } });
  if (ok !== 'OK') return false;
  try {
    await runMrp();
  } finally {
    await redis.del('lock:mrp-run');
  }
  return true;
}
```

8. **[Operate, Medium]** A shared Redis server holds both the catalog cache and the web sessions, and its policy is `volatile-lru`, "so that sessions are never evicted". Users complain that pages are slow, and the application log shows cache writes failing. You collect this:

```text
redis> SET catalog:v1:item:BOLT-M12 '{"code":"BOLT-M12"}' EX 300
OK
(3 seconds later)
redis> GET catalog:v1:item:BOLT-M12
(nil)
redis> SET catalog:v1:item:BOLT-M16 '{"code":"BOLT-M16"}' EX 300
(error) OOM command not allowed when used memory > 'maxmemory'.
redis> INFO memory
used_memory_human:4.22M
maxmemory_human:4.00M
maxmemory_policy:volatile-lru
(other lines omitted)
redis> INFO stats
expired_keys:0
evicted_keys:3964
(other lines omitted)
redis> INFO keyspace
# Keyspace
db0:keys=30032,expires=32,avg_ttl=299194,subexpiry=0
```

Explain what is happening, including why the policy made it worse, and what you would change, now and in the design.

<!-- SOLUTIONS -->

### Exercise 1 — Hit-ratio arithmetic

(a) Misses are 5% of 1,200, so **60 lookups per second** reach the database. The average lookup costs 0.95 × 0.4 + 0.05 × (0.4 + 8) = 0.38 + 0.42 = **0.80 ms**, a tenth of the uncached 8 ms.

(b) At 0% every request reaches the database: **1,200 per second, twenty times the usual 60**. In part (c) the database can serve 300, so it saturates. Queries queue, latency climbs far past 8 ms, request timeouts fire, and clients that retry add more load. This is the "Production failure" from earlier in the chapter. Roll out new keys gradually, warm them first, or read the old key when the new one misses.

(c) The misses must stay at or below 300 per second: 1,200 × (1 − h) ≤ 300, so 1 − h ≤ 0.25, and **h ≥ 75%**. Any event that pushes the hit ratio below 75% at the peak is an outage, which tells you what to alert on.

(d) All items: 180,000 × 600 bytes = 108,000,000 bytes, about **103 MiB**. The popular 20%: 36,000 × 600 = 21,600,000 bytes, about **21 MiB**. An LRU cache of roughly 25 MiB would keep the popular items and reach a hit ratio near 95%, if the access pattern is stable. Add headroom above either figure for fragmentation and replication buffers, and check `MEMORY USAGE` on real keys rather than trusting the estimate of 600 bytes.

### Exercise 2 — A caching plan for requisitions

| Data | Decision | Stale copy means |
|---|---|---|
| (a) Plants and cost centres | Cache in process; TTL of an hour, or reload on a timer; invalidate by event if master data offers one | A new cost centre appears up to an hour late: acceptable, and say so to the business |
| (b) Pending-approvals count | Do not cache at first. An index on (approver, status) makes the count cheap. If measurement says otherwise, cache per user for 30 seconds and delete the key when that user approves or receives a requisition | A count that lags by seconds; the inbox itself, read from the database, stays correct |
| (c) Approval limit for the decision | **Never cache for the decision.** Read it inside the approval transaction, together with the requisition. It may be cached for *display* | A user approving beyond a limit that was reduced a minute ago: a control failure that auditors find |
| (d) Item descriptions on lines | Redis cache-aside, TTL 5 to 15 minutes with jitter, delete on edit; but the requisition line should store the description and price it was created with | A screen shows an old description for minutes; the stored line is unaffected |
| (e) Approved PO PDF | Cache indefinitely under a key with the PO number and revision; object storage or a CDN suits large files | Nothing: a revision is immutable, and a new revision has a new key |
| (f) Daily exchange rates | Cache with a key that includes the rate date, such as `fx:v1:2026-12-18`; expire after the next publication | Using yesterday's rate between 10:00 and the refresh: decide with finance whether screens may do that; postings use the ERP's rate |

The principle behind every row: decide per piece of data, and let the data used for decisions come from the transaction that acts on it.

### Exercise 3 — The stale set

This is the race from the section on invalidation. App-2 missed at 11.120 and read the old description before app-1's update committed at 11.135. App-1 then deleted the key at 11.137, correctly, but the key was already absent, so the delete changed nothing. App-2 resumed at 11.410 and stored the value it had read 290 ms earlier. Nothing deletes that copy, so it lives until its TTL ends at about 10:07:11. The TTL did help: without it, the old description would have stayed indefinitely. But it cannot help sooner than its own length.

Fixes, with their costs:

- **Shorter TTLs for data that is edited.** Simple, bounds the damage, but costs hit ratio and database load.
- **A delayed second delete.** App-1 deletes again about a second after the commit. It catches this incident, where the stall lasted 290 ms. It is cheap to add, but it only narrows the window: a longer stall still wins.
- **Versioned values.** Add a `version` column that each update increments, which optimistic locking (Chapter 24) needs anyway. Store `{version, value}` and replace a cached entry only with a higher version, in a Lua script. A slow reader carrying version 6 cannot overwrite version 7. The costs are a schema change and a script, and the race is closed.
- **Leases on misses.** On a miss, the reader stores a token under `catalog:v1:item:BOLT-M10:lease` with `SET … NX PX 2000`. The writer's invalidation deletes the lease key along with the value. The reader's final `SET` runs in a script that writes the value only if its token is still there. App-2's token would have been gone at 11.410, so its stale value would not have been stored. It costs one more key per miss and a script, and it also limits stampedes, as in Facebook's design.

### Exercise 4 — Stale-while-revalidate

```ts
// src/exercises/swrCache.ts
import type { Clock } from '../ttlCache.js';

interface Entry<V> { value: V; freshUntil: number; usableUntil: number }

type ErrorReporter<K> = (key: K, err: unknown) => void;

/** An in-process cache with stale-while-revalidate: for `staleMs` after an entry
 *  expires, readers get the old value at once while one background load refreshes it. */
export class SwrCache<K, V> {
  readonly #entries = new Map<K, Entry<V>>();
  readonly #loading = new Map<K, Promise<V>>();
  readonly #ttlMs: number;
  readonly #staleMs: number;
  readonly #now: Clock;
  readonly #onRefreshError: ErrorReporter<K>;

  constructor(ttlMs: number, staleMs: number, now: Clock = Date.now,
              onRefreshError: ErrorReporter<K> = () => {}) {
    this.#ttlMs = ttlMs;
    this.#staleMs = staleMs;
    this.#now = now;
    this.#onRefreshError = onRefreshError;
  }

  getOrLoad(key: K, load: (key: K) => Promise<V>): Promise<V> {
    const entry = this.#entries.get(key);
    const now = this.#now();
    if (entry !== undefined && now < entry.freshUntil) {
      return Promise.resolve(entry.value);                        // fresh
    }
    if (entry !== undefined && now < entry.usableUntil) {         // stale but usable:
      this.#load(key, load).catch((err) => this.#onRefreshError(key, err));
      return Promise.resolve(entry.value);                        // answer without waiting
    }
    return this.#load(key, load);                                 // missing or too old: wait
  }

  /** One load per key at a time, shared by everyone who needs it. */
  #load(key: K, load: (key: K) => Promise<V>): Promise<V> {
    const running = this.#loading.get(key);
    if (running) return running;
    const pending = load(key)
      .then((value) => {
        const now = this.#now();
        this.#entries.set(key, { value, freshUntil: now + this.#ttlMs,
                                 usableUntil: now + this.#ttlMs + this.#staleMs });
        return value;
      })
      .finally(() => this.#loading.delete(key));
    this.#loading.set(key, pending);
    return pending;
  }
}
```

Points to check in your own version:

- Stale reads call `#load` but return the old value without awaiting it. The `.catch` on that background promise is essential. Without it, a failed refresh is an unhandled rejection, which by default ends a Node.js process.
- Loads are shared through `#loading`, so 50 stale reads start one refresh, and a caller who must wait joins a refresh that is already running.
- The entry is replaced only when a load succeeds. After a failure, the stale value keeps being served, and the next read tries again. Production code would wait a little between attempts, to avoid hammering a struggling database.

```ts
// test/exercises/swrCache.test.ts
import { setTimeout as sleep } from 'node:timers/promises';
import { describe, expect, it } from 'vitest';
import { SwrCache } from '../../src/exercises/swrCache.js';

/** Answers 'v1', 'v2', … and counts its calls; fails on the calls listed in `failOn`. */
function versions(failOn: number[] = []) {
  const load = async () => {
    load.calls++;
    await sleep(10);
    if (failOn.includes(load.calls)) throw new Error(`load ${load.calls} failed`);
    return `v${load.calls}`;
  };
  load.calls = 0;
  return load;
}

describe('SwrCache (TTL 1 s, usable for 5 s more)', () => {
  it('answers a stale read at once and refreshes in the background', async () => {
    let now = 0;
    const cache = new SwrCache<string, string>(1_000, 5_000, () => now);
    const load = versions();
    expect(await cache.getOrLoad('summary', load)).toBe('v1');
    now = 1_500;                                                  // expired, still usable
    expect(await cache.getOrLoad('summary', load)).toBe('v1');    // no waiting
    await sleep(30);                                              // the refresh finishes
    expect(await cache.getOrLoad('summary', load)).toBe('v2');
    expect(load.calls).toBe(2);
  });

  it('starts one refresh however many stale reads arrive', async () => {
    let now = 0;
    const cache = new SwrCache<string, string>(1_000, 5_000, () => now);
    const load = versions();
    await cache.getOrLoad('summary', load);
    now = 1_500;
    const answers = await Promise.all(
      Array.from({ length: 50 }, () => cache.getOrLoad('summary', load)));
    expect(new Set(answers)).toEqual(new Set(['v1']));
    await sleep(30);
    expect(load.calls).toBe(2);
  });

  it('waits for a load once the value is too old to use', async () => {
    let now = 0;
    const cache = new SwrCache<string, string>(1_000, 5_000, () => now);
    const load = versions();
    await cache.getOrLoad('summary', load);
    now = 6_000;                                                  // 1 s TTL + 5 s stale
    expect(await cache.getOrLoad('summary', load)).toBe('v2');
  });

  it('keeps serving the stale value when a refresh fails, and reports it', async () => {
    let now = 0;
    const errors: unknown[] = [];
    const cache = new SwrCache<string, string>(1_000, 5_000, () => now,
                                               (_key, err) => errors.push(err));
    const load = versions([2]);                                   // the first refresh fails
    await cache.getOrLoad('summary', load);
    now = 1_500;
    expect(await cache.getOrLoad('summary', load)).toBe('v1');
    await sleep(30);
    expect(errors).toHaveLength(1);
    expect(await cache.getOrLoad('summary', load)).toBe('v1');    // and a new refresh starts
    await sleep(30);
    expect(await cache.getOrLoad('summary', load)).toBe('v3');
  });
});
```

A small `setTimeout` in the loader makes the refresh genuinely asynchronous, and the tests wait 30 ms for it to finish. The clock passed to the cache decides freshness. Real time is used only to let promises settle.

### Exercise 5 — The dashboard that leaks

The three problems:

1. **Security: the key lacks the plant.** Every plant's summary is stored under `dashboard:v1:summary`. Whichever plant's supervisor loads it first decides what everyone sees for 30 seconds: Pune's supervisors see Nagpur's figures.
2. **Security: no authorization of the requested plant.** Any user can pass `?plant=NGP1`. The check must happen before the cache is read, because a hit never runs the loader, so a check inside the loader is skipped.
3. **Robustness: no protection against a stampede and no input validation.** A 30-second dashboard key at shift change is the stampede from the "Production failure" earlier. And the plant parameter flows into a cache key unvalidated.

The corrected route:

```ts
// src/exercises/dashboardRoute.ts
import { Router } from 'express';
import type { Redis } from '../redisClient.js';
import { getOrLoadShared } from '../sharedLoad.js';
import type { Dashboards } from './dashboardBuggy.js';

const PLANT_CODE = /^[A-Z0-9]{2,8}$/;

export function dashboardRoutes(redis: Redis, dashboards: Dashboards) {
  const router = Router();
  router.get('/dashboard/summary', async (req, res) => {
    const user = res.locals.user as { plants: string[] };
    const plant = String(req.query.plant ?? user.plants[0] ?? '');
    if (!PLANT_CODE.test(plant)) {                                // nothing odd in the key
      return res.status(400).json({ title: 'Invalid plant code' });
    }
    if (!user.plants.includes(plant)) {                           // check before the cache
      return res.status(403).json({ title: 'Forbidden' });
    }
    const summary = await getOrLoadShared(redis, `dashboard:v1:summary:${plant}`,
                                          () => dashboards.summary(plant), { ttlSeconds: 30 });
    return res.json(summary);
  });
  return router;
}
```

The tests run the buggy route first, proving the leak, and then the fixed one:

```ts
// test/exercises/dashboard.test.ts (excerpt)
describe('the dashboard summary cache', () => {
  it('buggy: the first plant to load decides what everyone sees', async () => {
    const app = appWith(buggy.dashboardRoutes(new RedisCache(redis, 'dashboard:v1'),
                                              dashboards));
    await request(app).get('/dashboard/summary').set('x-user', 'sup-ngp');
    const pune = await request(app).get('/dashboard/summary').set('x-user', 'sup-pun');
    expect(pune.body.plant).toBe('NGP1');                         // Pune sees Nagpur's data
    const asked = await request(app).get('/dashboard/summary?plant=NGP1')
      .set('x-user', 'sup-pun');
    expect(asked.status).toBe(200);                               // and may ask for it
  });

  it('fixed: one cache entry per plant, checked before it is read', async () => {
    const app = appWith(fixed.dashboardRoutes(redis, dashboards));
    await request(app).get('/dashboard/summary').set('x-user', 'sup-ngp');
    const pune = await request(app).get('/dashboard/summary').set('x-user', 'sup-pun');
    expect(pune.body.plant).toBe('PUN1');
    const other = await request(app).get('/dashboard/summary?plant=NGP1')
      .set('x-user', 'sup-pun');
    expect(other.status).toBe(403);
    const odd = await request(app).get('/dashboard/summary?plant=PUN1:*')
      .set('x-user', 'sup-pun');
    expect(odd.status).toBe(400);
    expect((await redis.keys('dashboard:*')).sort())
      .toEqual(['dashboard:v1:summary:NGP1', 'dashboard:v1:summary:PUN1']);
  });
});
```

The buggy test is worth keeping in a real suite in a reversed form, asserting that Pune *cannot* see Nagpur's figures. Security bugs return when code is refactored, and a test that names the attack keeps them out.

### Exercise 6 — A token bucket

```ts
// src/exercises/tokenBucket.ts
import type { Decision } from '../rateLimit.js';
import type { Redis } from '../redisClient.js';

// One hash per client: the tokens left and when they were counted. A token is added
// every refillMs, up to capacity, so bursts of up to capacity requests are allowed.
const TOKEN_BUCKET = `
local capacity, refillMs, now = tonumber(ARGV[1]), tonumber(ARGV[2]), tonumber(ARGV[3])
local state = redis.call('HMGET', KEYS[1], 'tokens', 'at')
local tokens, at = tonumber(state[1]), tonumber(state[2])
if tokens == nil then tokens, at = capacity, now end
tokens = math.min(capacity, tokens + math.max(0, now - at) / refillMs)
local allowed, waitMs = 0, 0
if tokens >= 1 then
  tokens, allowed = tokens - 1, 1
else
  waitMs = math.ceil((1 - tokens) * refillMs)
end
redis.call('HSET', KEYS[1], 'tokens', tostring(tokens), 'at', ARGV[3])
redis.call('PEXPIRE', KEYS[1], math.max(1, math.ceil((capacity - tokens) * refillMs)))
return {allowed, math.floor(tokens), waitMs}`;

export async function tokenBucket(redis: Redis, id: string, capacity: number,
                                  refillMs: number, nowMs = Date.now()): Promise<Decision> {
  const reply = await redis.eval(TOKEN_BUCKET, {
    keys: [`rl:bucket:${id}`],
    arguments: [String(capacity), String(refillMs), String(nowMs)],
  });
  const [allowed, remaining, waitMs] = (reply as number[]).map(Number);
  return {
    allowed: allowed === 1,
    remaining: remaining ?? 0,
    retryAfterSeconds: Math.ceil((waitMs ?? 0) / 1000),
  };
}
```

The state is two numbers: the tokens left, which may be fractional, and the time they were counted. Each request first adds the tokens earned since then, capped at the capacity, then takes one if it can. Expressing the rate as milliseconds per token keeps the arithmetic exact in these tests: 2,500 ms at 1,000 ms per token is exactly 2.5 tokens. The key expires when the bucket would be full again, so idle clients cost no memory. The time comes from the application so that tests can choose it. In production, application servers' clocks differ slightly, so either pass time from a well-synchronised clock or read it in the script with `redis.call('TIME')`.

```ts
// test/exercises/tokenBucket.test.ts
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { tokenBucket } from '../../src/exercises/tokenBucket.js';
import { client } from '../helpers.js';

const instances = await Promise.all([client(), client(), client(), client()]);
const redis = instances[0]!;
afterAll(() => Promise.all(instances.map((i) => i.close())));
beforeEach(async () => { await redis.flushDb(); });

const at = (seconds: number) => 1_798_000_000_000 + seconds * 1000;

describe('a token bucket of 10, refilled with 1 token per second', () => {
  it('allows a burst of 10, then one request per second', async () => {
    const ask = (seconds: number) => tokenBucket(redis, 'OP-114', 10, 1000, at(seconds));
    const burst = [];
    for (let i = 0; i < 11; i++) burst.push(await ask(0));
    expect(burst.slice(0, 10).every((d) => d.allowed)).toBe(true);
    expect(burst.map((d) => d.remaining).slice(0, 10)).toEqual([9, 8, 7, 6, 5, 4, 3, 2, 1, 0]);
    expect(burst[10]).toEqual({ allowed: false, remaining: 0, retryAfterSeconds: 1 });

    const later = [];
    for (let i = 0; i < 3; i++) later.push(await ask(2.5));
    expect(later.map((d) => d.allowed)).toEqual([true, true, false]);   // 2.5 tokens refilled
    expect(await redis.pTTL('rl:bucket:OP-114')).toBeLessThanOrEqual(10_000);
  });

  it('is exact when four instances share one client\'s bucket', async () => {
    const decisions = await Promise.all(instances.flatMap((instance) =>
      Array.from({ length: 25 }, () => tokenBucket(instance, 'OP-114', 10, 1000, at(0)))));
    expect(decisions.filter((d) => d.allowed)).toHaveLength(10);
  });
});
```

The second test is the one that matters. The script runs atomically, so the hundred concurrent requests from four clients cannot interleave between reading and writing the bucket.

### Exercise 7 — The MRP lock

With three instances, A, B and C, and a three-minute month-end run:

1. 00:00:00. A sets the lock for 60 seconds and starts.
2. 00:01:00. The lock expires while A is still running. B's next attempt sets it and starts a second run.
3. 00:03:00. A finishes and runs `DEL`, deleting **B's** lock, which still had time left.
4. C's next attempt finds no lock and starts a third run while B is still running.

The two bugs are the TTL shorter than the work, which gives overlapping runs, and the unconditional `DEL`, which lets one holder release another's lock. A test with a 100 ms TTL and 200 ms runs, starting the instances at 0, 150 and 220 ms, reproduces this:

```ts
// test/exercises/naiveLock.test.ts (excerpt)
describe('a lock with a TTL shorter than the job', () => {
  it('naive: runs overlap, and A deletes B\'s lock', async () => {
    const job = mrpJob();
    const started = await threeInstances(() => runMrpOnce(redis, job.run, 100));
    expect(started).toEqual([true, true, true]);                 // all three ran
    expect(job.most).toBe(2);                                     // two at once, twice
  });

  it('with a token and renewal: one run at a time', async () => {
    const job = mrpJob();
    const started = await threeInstances(() => withLease(redis, 'lease:mrp-run', 100, job.run));
    expect(started.map((s) => s !== null)).toEqual([true, false, true]);
    expect(job.most).toBe(1);                                     // C starts after A ends
  });
});
```

The fix holds a lease with a token, renews it while the work runs, tells the work if a renewal fails, and releases it with compare-and-delete:

```ts
// src/exercises/withLease.ts
import { acquireLease, type Lease, releaseLease } from '../lease.js';
import type { Redis } from '../redisClient.js';

// Extend the lease only if we still hold it.
const RENEW = `
if redis.call('GET', KEYS[1]) == ARGV[1] then
  return redis.call('PEXPIRE', KEYS[1], ARGV[2])
end
return 0`;

export async function renewLease(redis: Redis, lease: Lease, ttlMs: number): Promise<boolean> {
  const renewed = await redis.eval(RENEW, {
    keys: [lease.name], arguments: [lease.token, String(ttlMs)],
  });
  return renewed === 1;
}

/** Run `work` while holding the lease, renewing it every third of its TTL. If a renewal
 *  fails, `signal` is aborted: the work must stop at its next check. Returns null, without
 *  running the work, when another instance holds the lease. */
export async function withLease<T>(redis: Redis, name: string, ttlMs: number,
                                   work: (signal: AbortSignal) => Promise<T>) {
  const lease = await acquireLease(redis, name, ttlMs);
  if (!lease) return null;
  const lost = new AbortController();
  const renewal = setInterval(() => {
    renewLease(redis, lease, ttlMs)
      .then((held) => { if (!held) lost.abort(new Error(`lease ${name} lost`)); })
      .catch((err) => lost.abort(err));
  }, ttlMs / 3);
  try {
    return { result: await work(lost.signal) };
  } finally {
    clearInterval(renewal);
    await releaseLease(redis, lease);
  }
}
```

```ts
// test/exercises/withLease.test.ts (excerpt)
it('keeps the lease for work that outlives its TTL', async () => {
  let otherGotIt: boolean | undefined;
  const outcome = await withLease(redis, 'lease:mrp-run', 100, async () => {
    await sleep(250);                                           // 2.5 times the TTL
    otherGotIt = (await acquireLease(redis, 'lease:mrp-run', 100)) !== null;
    return 'planned';
  });
  expect(outcome).toEqual({ result: 'planned' });
  expect(otherGotIt).toBe(false);
  expect(await redis.exists('lease:mrp-run')).toBe(0);          // released at the end
});

it('tells the work when the lease is lost', async () => {
  const outcome = await withLease(redis, 'lease:mrp-run', 90, async (signal) => {
    await redis.del('lease:mrp-run');                           // as if it had expired
    await sleep(100);                                           // the next renewal fails
    return signal.aborted ? 'stopped early' : 'finished';
  });
  expect(outcome).toEqual({ result: 'stopped early' });
});
```

What the database must also do: a pause longer than the TTL can still produce two holders, as the section on fencing explained. The MRP run's results must therefore be guarded where they are written. Use a unique constraint on the run, for example `(plan_date, plant)` in an `mrp_runs` table inserted at the start with `ON CONFLICT DO NOTHING`, or a fencing token checked by every write. Make each step idempotent, so that a run interrupted by a lost lease can be repeated safely.

### Exercise 8 — Sessions crowding out the cache

What the output shows:

- `used_memory_human` is above `maxmemory_human`, so every write that needs memory must first evict something.
- `INFO keyspace` reports 30,032 keys, of which only 32 have an expiry. The rest are the 30,000 sessions, which have no TTL.
- `evicted_keys` shows that almost all of the cache, which held about 4,000 keys, has already been evicted. The cache entry written three seconds earlier was gone again on the next read.
- `volatile-lru` may evict *only* keys that have a TTL. Those are exactly the cache entries, so the policy evicted the useful cache to protect sessions. Once almost nothing evictable is left, the server refuses writes with the `OOM` error. Every page now misses the cache, and the database takes the full load: the slowness users noticed.

Some cache keys with a TTL remain, but they do not change the diagnosis. Whatever eviction can still free is far smaller than the 30,000 session keys it is not allowed to touch. (Valkey, given the same commands, evicted every key with a TTL and then refused the write in the same way.)

Now: give sessions a TTL equal to the idle timeout, which is a security requirement anyway, renewed on activity. Remove abandoned sessions, and if necessary raise `maxmemory` while you do. In the design: move sessions to their own server with `noeviction` and persistence, sized for the number of users, with alerts on memory. Give the cache its own server with `allkeys-lru` and no persistence. Then alert on `used_memory` approaching `maxmemory`, on `evicted_keys` rising, and on the cache hit ratio, so that the next problem shows up on a dashboard before users report it.
