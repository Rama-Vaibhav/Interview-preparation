# Module 10 · Coding & Problem Solving (JavaScript)

> Every solution below was run and tested. In the interview: **(1) restate the problem + ask about edge cases → (2) brute force → (3) optimize → (4) code while talking → (5) dry run with an example → (6) state time/space complexity.** Silence is the worst signal; narrate.

---

## 16.0 Complexity cheat sheet — 🔴 P1

```mermaid
flowchart LR
    A["O(1)<br/>hash lookup,<br/>array index"] --> B["O(log n)<br/>binary search,<br/>B-tree index"] --> C["O(n)<br/>single loop"] --> D["O(n log n)<br/>good sorting"] --> E["O(n²)<br/>nested loops"] --> F["O(2ⁿ)<br/>naive recursion<br/>(fib without memo)"]
```

| JS operation | Time |
|---|---|
| `arr[i]`, `arr.push`, `arr.pop`, `map.get/set/has`, `set.has/add`, `obj[key]` | O(1) (amortized/average) |
| `arr.shift`, `arr.unshift`, `arr.splice(0, …)` | **O(n)**: re-indexes everything |
| `arr.includes`, `indexOf`, `find`, `filter`, `map`, `reduce`, spread `[...arr]`, `slice` | O(n) |
| `arr.sort` | O(n log n) (TimSort in V8, stable) |
| `str + str` in a loop | O(n) each → can be O(n²) overall in theory (engines optimize with ropes) |
| `new Set(arr)` | O(n) |

**Space complexity** counts extra memory: a new Map of n entries = O(n); two pointers = O(1); recursion depth d = O(d) call stack.

---

## Part A · JavaScript coding questions

### 16.1 Reverse a string — 🔴

**Approach:** walk from the end, build a new string. Strings are immutable, so we can't reverse in place.

```js
function reverseString(s) {
  let reversed = '';                         // 1. accumulator
  for (let i = s.length - 1; i >= 0; i--) {  // 2. iterate from last index down to 0
    reversed += s[i];                        // 3. append each character
  }
  return reversed;                           // 4. done
}

// One-liner (Unicode-safe: [...s] splits by code points, so emoji survive)
const reverseUnicode = (s) => [...s].reverse().join('');
// ⚠️ s.split('').reverse().join('') breaks emoji/surrogate pairs ('ab😀' → garbled)
```
**Dry run:** `"hello"` → i=4 'o' → "o", i=3 'l' → "ol", … → `"olleh"`.
**Complexity:** O(n) time, O(n) space.
**Alternatives:** recursion `s === '' ? '' : reverse(s.slice(1)) + s[0]` (O(n²) because of slicing, plus stack depth); two-pointer swap on an array of chars.

### 16.2 Check palindrome — 🔴

**Clarify:** ignore case and non-alphanumerics? (Usually yes: "A man, a plan, a canal: Panama".)
**Approach:** normalize, then **two pointers** moving inward. Comparing instead of building a reversed copy saves memory.

```js
function isPalindrome(str) {
  const s = str.toLowerCase().replace(/[^a-z0-9]/g, '');  // 1. normalize: lowercase, keep letters/digits
  let left = 0, right = s.length - 1;                      // 2. pointers at both ends
  while (left < right) {                                    // 3. until they meet
    if (s[left] !== s[right]) return false;                 // 4. mismatch → not a palindrome
    left++; right--;                                        // 5. move inward
  }
  return true;                                              // 6. all pairs matched
}
```
**Dry run:** `"racecar"`: (r,r) ✓ (a,a) ✓ (c,c) ✓ → middle 'e' → true. `"race a car"` → "raceacar": (r,r) (a,a) (c,c) (e,a) ✗ → false.
**Complexity:** O(n) time; O(n) for the normalized copy (O(1) extra if you skip non-alphanumerics with pointers instead).
**Alternative:** `s === [...s].reverse().join('')`: simpler, O(n) extra space.

### 16.3 Find duplicates in an array — 🔴

**Brute force:** nested loops comparing every pair → O(n²).
**Optimal:** a `Set` of seen values; anything seen twice is a duplicate.

```js
function findDuplicates(arr) {
  const seen = new Set();          // values encountered so far
  const dups = new Set();          // Set → each duplicate reported once
  for (const x of arr) {
    if (seen.has(x)) dups.add(x);  // O(1) lookup
    else seen.add(x);
  }
  return [...dups];
}
findDuplicates([1, 2, 3, 2, 4, 1, 2]);   // [2, 1]
```
**Dry run:** 1 → seen{1}; 2 → seen{1,2}; 3 → seen{1,2,3}; 2 → in seen → dups{2}; 4 → seen…; 1 → dups{2,1}; 2 → already in dups.
**Complexity:** O(n) time, O(n) space.
**Alternatives:** sort then compare neighbours: O(n log n) time, O(1) extra; one-liner `arr.filter((x, i) => arr.indexOf(x) !== i)`: O(n²), avoid for big inputs.

### 16.4 Remove duplicates — 🔴

```js
const unique = (arr) => [...new Set(arr)];               // keeps first occurrence order
unique([3, 1, 3, 2, 1]);                                  // [3, 1, 2]

// Objects: Set compares by REFERENCE, so dedupe by a key
function uniqueBy(arr, key) {
  const seen = new Set();
  return arr.filter(item => {
    const k = item[key];
    if (seen.has(k)) return false;   // already kept one with this key
    seen.add(k);
    return true;
  });
}
uniqueBy(cartItems, 'productId');
```
**Complexity:** O(n) time, O(n) space.
**Alternatives:** `arr.filter((x, i) => arr.indexOf(x) === i)` → O(n²); sorted array in place with two pointers → O(n) time, O(1) space (§16.17).

### 16.5 Frequency of elements — 🔴

```js
function frequency(arr) {
  const freq = new Map();                       // Map: any key type, keeps insertion order
  for (const x of arr) {
    freq.set(x, (freq.get(x) ?? 0) + 1);        // missing → 0, then +1
  }
  return freq;
}
frequency(['a', 'b', 'a', 'c', 'a']);           // Map { 'a' => 3, 'b' => 1, 'c' => 1 }

// Object version with reduce
const freqObj = arr.reduce((acc, x) => { acc[x] = (acc[x] || 0) + 1; return acc; }, {});

// Follow-up: most frequent element
const [mostFrequent] = [...frequency(arr)].sort((a, b) => b[1] - a[1])[0];
```
**Complexity:** O(n) time, O(k) space (k = distinct values). Most frequent via sort: O(k log k); via one pass tracking max: O(k).
**Why Map over object?** Object keys are always strings (`1` and `'1'` collide), and inherited keys like `constructor` can clash.

### 16.6 First non-repeating character — 🔴

**Approach:** two passes: count everything, then find the first with count 1 **in original order**.

```js
function firstNonRepeating(str) {
  const count = new Map();
  for (const ch of str) count.set(ch, (count.get(ch) ?? 0) + 1);  // pass 1: counts
  for (const ch of str) if (count.get(ch) === 1) return ch;       // pass 2: first unique, in order
  return null;                                                    // none
}
firstNonRepeating('swiss');   // 'w'
```
**Dry run:** counts → s:3, w:1, i:1. Pass 2: 's' (3) ✗ → 'w' (1) ✓ → return 'w'.
**Complexity:** O(n) time, O(k) space (k ≤ alphabet size → effectively O(1) for ASCII).
**Alternative:** `str.indexOf(ch) === str.lastIndexOf(ch)` per character → O(n²).

### 16.7 Flatten an array — 🔴

```js
// Recursive, with optional depth (mirrors Array.prototype.flat)
function flatten(arr, depth = Infinity) {
  const result = [];
  for (const item of arr) {
    if (Array.isArray(item) && depth > 0) {
      result.push(...flatten(item, depth - 1));   // recurse one level deeper
    } else {
      result.push(item);                          // primitive or depth exhausted
    }
  }
  return result;
}
flatten([1, [2, [3, [4]], 5]]);      // [1, 2, 3, 4, 5]
flatten([1, [2, [3, [4]], 5]], 1);   // [1, 2, [3, [4]], 5]

// Iterative with a stack (no recursion-depth limit)
function flattenIterative(arr) {
  const stack = [...arr], result = [];
  while (stack.length) {
    const item = stack.pop();                       // take from the end
    if (Array.isArray(item)) stack.push(...item);   // expand arrays back onto the stack
    else result.push(item);
  }
  return result.reverse();                          // we processed right-to-left
}

// Built-in: arr.flat(Infinity)
```
**Dry run (recursive):** `[1, [2, [3]]]` → push 1 → item `[2,[3]]` is array → flatten → push 2 → `[3]` → flatten → push 3 → returns `[2,3]` → result `[1,2,3]`.
**Complexity:** O(n) time where n = total elements; O(d) recursion depth (d = nesting depth) + O(n) output.

### 16.8 Implement debounce — 🔴

```js
function debounce(fn, delay) {
  let timerId;                                       // 1. survives between calls (closure)
  function debounced(...args) {                      // 2. regular function → keeps caller's `this`
    clearTimeout(timerId);                           // 3. cancel the pending call
    timerId = setTimeout(() => fn.apply(this, args), delay);  // 4. schedule with the latest args
  }
  debounced.cancel = () => clearTimeout(timerId);    // 5. useful for React cleanup
  return debounced;
}
const onInput = debounce((q) => fetchSuggestions(q), 300);
```
**Dry run (delay 30 ms):** call(1) → timer A; call(2) at 5 ms → clear A, timer B; call(3) at 10 ms → clear B, timer C; at 40 ms C fires → `fn(3)` once.
**Complexity:** O(1) per call.
**Variants:** leading edge (fire immediately, then ignore until quiet), `maxWait` (guarantee a call at least every N ms, as in lodash).

### 16.9 Implement throttle — 🔴

```js
// Leading + trailing throttle: run immediately, and make sure the LAST call in a burst also runs
function throttle(fn, interval) {
  let lastRun = 0, timerId = null, lastArgs = null;
  return function throttled(...args) {
    const now = Date.now();
    const remaining = interval - (now - lastRun);   // time until we're allowed to run again
    if (remaining <= 0) {                           // window passed → run now (leading)
      clearTimeout(timerId);
      timerId = null;
      lastRun = now;
      fn.apply(this, args);
    } else {
      lastArgs = args;                              // remember latest args
      if (!timerId) {                               // schedule one trailing call
        timerId = setTimeout(() => {
          lastRun = Date.now();
          timerId = null;
          fn.apply(this, lastArgs);
        }, remaining);
      }
    }
  };
}
// Simple leading-only version (often enough in interviews):
// let last = 0; return (...a) => { const now = Date.now(); if (now - last >= interval) { last = now; fn(...a); } };
```
**Dry run (interval 50 ms):** t(1) at 0 → runs `fn(1)`; t(2) at 1 ms → schedule trailing in 49 ms; t(3) at 2 ms → lastArgs = [3], timer already set; at 50 ms → `fn(3)`. Result: `[1, 3]`.
**Complexity:** O(1) per call.

### 16.10 Deep clone basics — 🟡

```js
function deepClone(value, seen = new WeakMap()) {
  if (value === null || typeof value !== 'object') return value;   // 1. primitives & functions: return as is
  if (value instanceof Date) return new Date(value);                // 2. special objects
  if (value instanceof Map) return new Map([...value].map(([k, v]) => [deepClone(k, seen), deepClone(v, seen)]));
  if (value instanceof Set) return new Set([...value].map(v => deepClone(v, seen)));
  if (seen.has(value)) return seen.get(value);                      // 3. circular reference → reuse copy
  const copy = Array.isArray(value) ? [] : Object.create(Object.getPrototypeOf(value)); // 4. keep prototype
  seen.set(value, copy);                                            // 5. register BEFORE recursing
  for (const key of Reflect.ownKeys(value)) {                       // 6. own keys incl. symbols
    copy[key] = deepClone(value[key], seen);                        // 7. recurse
  }
  return copy;
}
```
**Say:** "In real code I'd use `structuredClone`, but implementing it shows recursion, type checks, and circular-reference handling with a WeakMap."
**Complexity:** O(n) time and space (n = total nested values).
**Alternatives:** `structuredClone` (built-in), `JSON.parse(JSON.stringify())` (loses Dates/undefined/functions, fails on cycles), lodash `cloneDeep`.

### 16.11 Sort objects by a property — 🔴

```js
const products = [
  { name: 'Watch', price: 4999, rating: 4.5 },
  { name: 'Shoes', price: 2999, rating: 4.5 },
  { name: 'Bag',   price: 1499, rating: 4.1 },
];

const byPrice = [...products].sort((a, b) => a.price - b.price);        // ascending numbers; copy first!
const byPriceDesc = products.toSorted((a, b) => b.price - a.price);      // ES2023 non-mutating
const byName = products.toSorted((a, b) => a.name.localeCompare(b.name)); // strings: localeCompare
const byRatingThenPrice = products.toSorted(
  (a, b) => b.rating - a.rating || a.price - b.price                     // tie-breaker with ||
); // Shoes (4.5, 2999), Watch (4.5, 4999), Bag

// Generic helper
const sortBy = (arr, key, dir = 'asc') =>
  arr.toSorted((a, b) => (a[key] > b[key] ? 1 : a[key] < b[key] ? -1 : 0) * (dir === 'asc' ? 1 : -1));
```
**Comparator rule:** return negative → `a` first; positive → `b` first; 0 → keep order (sort is **stable** in modern JS).
**Gotchas:** default `sort()` compares as **strings** (`[10, 9, 1]` → `[1, 10, 9]`); `sort` **mutates** (bad for React state).
**Complexity:** O(n log n) time, O(n) for the copy.

### 16.12 Implement `Promise.all` — 🔴

**Requirements:** resolves with results **in input order**; rejects as soon as **any** rejects; accepts non-promise values; empty input resolves to `[]`.

```js
function promiseAll(iterable) {
  return new Promise((resolve, reject) => {
    const items = Array.from(iterable);               // 1. support any iterable
    const results = new Array(items.length);          // 2. pre-sized → preserve ORDER
    let remaining = items.length;                     // 3. how many still pending
    if (remaining === 0) return resolve(results);     // 4. edge case: empty input

    items.forEach((item, index) => {
      Promise.resolve(item)                           // 5. wrap plain values / thenables
        .then(value => {
          results[index] = value;                     // 6. store by index, not by completion order
          if (--remaining === 0) resolve(results);    // 7. last one in → resolve all
        }, reject);                                   // 8. first rejection rejects the whole thing
    });
  });
}
```
**Dry run:** `[wait(30,'a'), 2, wait(10,'c')]` → index 1 resolves first (2), then index 2 ('c') at 10 ms, then index 0 ('a') at 30 ms → remaining hits 0 → `['a', 2, 'c']` (input order, not finish order).
**Complexity:** O(n) time and space.
**Follow-ups:** `allSettled` (never reject; push `{status, value|reason}`), `race` (resolve/reject with the first settled), `any` (first fulfilled; reject with `AggregateError` if all fail), concurrency-limited pool:

```js
async function mapWithLimit(items, limit, fn) {       // run at most `limit` tasks at once
  const results = [];
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const i = next++;                               // claim an index (safe: single-threaded)
      results[i] = await fn(items[i], i);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}
```

### 16.13 Array grouping function — 🔴

```js
function groupBy(arr, keyOrFn) {
  const getKey = typeof keyOrFn === 'function' ? keyOrFn : (item) => item[keyOrFn]; // 1. key or callback
  return arr.reduce((groups, item) => {
    const key = getKey(item);                    // 2. compute group key
    (groups[key] ??= []).push(item);             // 3. create bucket on first sight, then push
    return groups;                               // 4. always return the accumulator
  }, {});
}
groupBy(orders, 'status');                       // { PAID: [...], SHIPPED: [...] }
groupBy([1.2, 1.8, 2.1], Math.floor);            // { 1: [1.2, 1.8], 2: [2.1] }

// Built-in (ES2024): Object.groupBy(orders, o => o.status); Map.groupBy(...) for non-string keys
```
**Complexity:** O(n) time, O(n) space.

---

## Part B · DSA patterns (with one canonical problem each)

### 16.14 Arrays & Hash Maps: Two Sum — 🔴

**Problem:** indices of two numbers adding to `target`.
**Brute force:** check all pairs → O(n²). **Optimal:** for each number, check if its **complement** was seen.

```js
function twoSum(nums, target) {
  const seen = new Map();                        // value → index
  for (let i = 0; i < nums.length; i++) {
    const need = target - nums[i];               // complement we're looking for
    if (seen.has(need)) return [seen.get(need), i];
    seen.set(nums[i], i);                        // store AFTER checking (don't use same element twice)
  }
  return [];
}
```
**Dry run:** `[2, 7, 11, 15]`, target 9 → i=0: need 7, not seen; store 2→0 → i=1: need 2, seen at 0 → `[0, 1]`.
**Complexity:** O(n) time, O(n) space.
**Pattern:** "Have I seen X before?" / counting / grouping → **hash map**.

### 16.15 Sets: membership & dedupe — 🟡

```js
// Contains duplicate
const hasDuplicate = (nums) => new Set(nums).size !== nums.length;   // O(n)

// Intersection of two arrays
const intersection = (a, b) => { const sb = new Set(b); return [...new Set(a)].filter(x => sb.has(x)); }; // O(n + m)

// Valid anagram (frequency counting)
function isAnagram(a, b) {
  if (a.length !== b.length) return false;
  const count = {};
  for (const ch of a) count[ch] = (count[ch] ?? 0) + 1;
  for (const ch of b) { if (!count[ch]) return false; count[ch]--; }
  return true;
}
```

### 16.16 Strings: common techniques — 🟡
- Build with arrays + `join` or `+=` (fine in modern engines); strings are immutable.
- Frequency map for anagrams/permutations; two pointers for palindromes; sliding window for substrings.
- `str.split(/\s+/)` words, `charCodeAt` for letter arithmetic (`ch.charCodeAt(0) - 97`).

### 16.17 Two Pointers — 🔴

```mermaid
flowchart LR
    A["Sorted array [1, 3, 4, 6, 8, 11], target 10"] --> B["L at 1, R at 11: sum 12 > 10 → move R left"]
    B --> C["L at 1, R at 8: sum 9 < 10 → move L right"]
    C --> D["L at 3, R at 8: sum 11 > 10 → R left"]
    D --> E["L at 3, R at 6: 9 < 10 → L right"]
    E --> F["L at 4, R at 6: 10 ✓ return [2, 3]"]
```

```js
// Pair sum in a SORTED array: O(n) time, O(1) space
function twoSumSorted(nums, target) {
  let l = 0, r = nums.length - 1;
  while (l < r) {
    const sum = nums[l] + nums[r];
    if (sum === target) return [l, r];
    if (sum < target) l++;     // need bigger → move left pointer right
    else r--;                  // need smaller → move right pointer left
  }
  return [];
}

// Move zeroes to the end in place (read/write pointers): [0,1,0,3,12] → [1,3,12,0,0]
function moveZeroes(nums) {
  let write = 0;                                       // next position for a non-zero
  for (let read = 0; read < nums.length; read++) {
    if (nums[read] !== 0) {
      [nums[write], nums[read]] = [nums[read], nums[write]];
      write++;
    }
  }
  return nums;
}
```
**When to use:** sorted arrays, palindromes, pairs/triplets, in-place partitioning, merging two sorted arrays.

### 16.18 Sliding Window — 🔴

**Fixed window: max sum of any k consecutive elements**
```js
function maxSumK(nums, k) {
  let windowSum = 0;
  for (let i = 0; i < k; i++) windowSum += nums[i];   // first window
  let best = windowSum;
  for (let i = k; i < nums.length; i++) {
    windowSum += nums[i] - nums[i - k];               // slide: add new right, drop old left
    best = Math.max(best, windowSum);
  }
  return best;
}
// [2, 1, 5, 1, 3, 2], k=3 → windows 8, 7, 9, 6 → 9.   O(n) instead of O(n·k)
```

**Variable window: longest substring without repeating characters**
```mermaid
flowchart LR
    S["'abcabcbb'"] --> W1["window 'abc' (len 3)"]
    W1 --> W2["next 'a' repeats → move start past previous 'a' → 'bca'"]
    W2 --> W3["...best stays 3"]
```
```js
function lengthOfLongestSubstring(s) {
  const lastSeen = new Map();                 // char → last index
  let start = 0, best = 0;
  for (let end = 0; end < s.length; end++) {
    const ch = s[end];
    if (lastSeen.has(ch) && lastSeen.get(ch) >= start) {
      start = lastSeen.get(ch) + 1;           // shrink: jump past the previous occurrence
    }
    lastSeen.set(ch, end);
    best = Math.max(best, end - start + 1);   // window [start..end]
  }
  return best;
}
// 'abcabcbb' → 3 ('abc'), 'pwwkew' → 3 ('wke'), 'abba' → 2
```
**Dry run 'abba':** end0 a: window "a" (1) → end1 b: "ab" (2) → end2 b: b last at 1 ≥ start 0 → start=2, "b" (1) → end3 a: a last at 0 < start 2 → ignore (that's why the `>= start` check matters), "ba" (2). Best = 2.
**Complexity:** O(n) time, O(k) space.
**When to use:** contiguous subarrays/substrings with a constraint (max/min length, sum, distinct count). Real world: rate limiting (sliding window counters), moving averages.

### 16.19 Stack — 🔴

**Valid parentheses:**
```js
function isValid(s) {
  const pairs = { ')': '(', ']': '[', '}': '{' };
  const stack = [];
  for (const ch of s) {
    if (ch === '(' || ch === '[' || ch === '{') stack.push(ch);   // opener → push
    else if (stack.pop() !== pairs[ch]) return false;              // closer must match latest opener
  }
  return stack.length === 0;                                        // leftovers → unbalanced
}
```
**Dry run `"({[]})"`:** push ( → push { → push [ → `]` pops [ ✓ → `}` pops { ✓ → `)` pops ( ✓ → empty → true. `"(]"` → push ( → `]` pops ( ≠ [ → false.
**Complexity:** O(n) time, O(n) space.
**Stack = LIFO** (`push`/`pop` on JS arrays, O(1)). Uses: undo/redo, browser back button, call stack, matching brackets, DFS, "next greater element" (monotonic stack), expression evaluation.

### 16.20 Queue — 🟡

**Queue = FIFO.** ⚠️ `arr.shift()` is O(n). For large queues use an index-based queue:
```js
class Queue {
  #items = {}; #head = 0; #tail = 0;
  enqueue(x) { this.#items[this.#tail++] = x; }                 // O(1)
  dequeue() {                                                   // O(1)
    if (this.#head === this.#tail) return undefined;
    const x = this.#items[this.#head];
    delete this.#items[this.#head++];
    return x;
  }
  get size() { return this.#tail - this.#head; }
}
```
Uses: BFS (shortest path in unweighted graphs, level-order tree traversal), task scheduling, the event loop's task queues, message queues (BullMQ/SQS), print queues.

```js
// BFS on a tree: level-order traversal
function levelOrder(root) {
  if (!root) return [];
  const result = [], queue = [root];
  while (queue.length) {
    const level = [];
    for (let i = queue.length; i > 0; i--) {   // process exactly one level
      const node = queue.shift();
      level.push(node.val);
      if (node.left) queue.push(node.left);
      if (node.right) queue.push(node.right);
    }
    result.push(level);
  }
  return result;
}
```

### 16.21 Binary Search — 🔴

```mermaid
flowchart LR
    A["[1, 3, 5, 7, 9, 11], target 7"] --> B["lo=0 hi=5 mid=2 → 5 < 7 → lo=3"]
    B --> C["lo=3 hi=5 mid=4 → 9 > 7 → hi=3"]
    C --> D["lo=3 hi=3 mid=3 → 7 ✓ return 3"]
```

```js
function binarySearch(nums, target) {            // nums must be SORTED
  let lo = 0, hi = nums.length - 1;
  while (lo <= hi) {                             // <= : the range [lo, hi] is still non-empty
    const mid = lo + Math.floor((hi - lo) / 2);  // avoids overflow in other languages
    if (nums[mid] === target) return mid;
    if (nums[mid] < target) lo = mid + 1;        // discard left half
    else hi = mid - 1;                           // discard right half
  }
  return -1;
}

// Variant: FIRST occurrence (lower bound): keep searching left after a match
function firstOccurrence(nums, target) {
  let lo = 0, hi = nums.length - 1, ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (nums[mid] >= target) { if (nums[mid] === target) ans = mid; hi = mid - 1; }
    else lo = mid + 1;
  }
  return ans;
}
```
**Complexity:** O(log n) time, O(1) space. 1 billion sorted items → ~30 steps.
**When to use:** sorted data; "find the minimum/maximum X such that condition holds" (binary search on the answer); real world: DB B-tree lookups, `git bisect`.

### 16.22 Basic Recursion — 🔴

**Every recursive function needs:** (1) a **base case** that stops, (2) a **recursive case** that moves toward it.

```js
const factorial = (n) => (n <= 1 ? 1 : n * factorial(n - 1));      // O(n) time, O(n) stack

// Fibonacci: naive is O(2ⁿ) — recomputes the same subproblems. Memoize → O(n).
function fib(n, memo = new Map()) {
  if (n <= 1) return n;                                              // base cases: fib(0)=0, fib(1)=1
  if (memo.has(n)) return memo.get(n);                               // cache hit
  const v = fib(n - 1, memo) + fib(n - 2, memo);
  memo.set(n, v);
  return v;
}
fib(50);   // 12586269025 instantly (naive version would take minutes)

// Sum all numbers in a nested structure (like flatten)
const deepSum = (x) => Array.isArray(x) ? x.reduce((s, y) => s + deepSum(y), 0) : x;

// Real-world: render a nested category tree / comment thread in React
function CategoryTree({ nodes }) {
  return <ul>{nodes.map(n => <li key={n.id}>{n.name}{n.children?.length > 0 && <CategoryTree nodes={n.children} />}</li>)}</ul>;
}
```

```mermaid
flowchart TB
    F5["fib(5)"] --> F4["fib(4)"] & F3a["fib(3)"]
    F4 --> F3b["fib(3) ← repeated!"] & F2a["fib(2)"]
    F3a --> F2b["fib(2) ← repeated!"] & F1a["fib(1)"]
    M["Memoization stores each fib(k) once → O(n)"] -.-> F3b
```

**Risks:** missing base case → `RangeError: Maximum call stack size exceeded`; deep inputs (~10k+ levels) → convert to iteration with an explicit stack.

### 16.23 Bonus: Kadane's algorithm (max subarray sum) — 🟡
```js
function maxSubArray(nums) {
  let best = nums[0], cur = nums[0];
  for (let i = 1; i < nums.length; i++) {
    cur = Math.max(nums[i], cur + nums[i]);   // extend the current run or start fresh here
    best = Math.max(best, cur);
  }
  return best;
}
// [-2,1,-3,4,-1,2,1,-5,4] → 6 (subarray [4,-1,2,1]).  O(n) time, O(1) space
```

---

## Pattern recognition table (how to pick an approach in 10 seconds)

| If the problem says… | Think… |
|---|---|
| "find pair / seen before / count / group" | **Hash map / Set** |
| "sorted array", "pair with sum", "palindrome", "in place" | **Two pointers** |
| "contiguous subarray/substring", "longest/shortest with condition" | **Sliding window** |
| "matching brackets", "undo", "next greater", "most recent" | **Stack** |
| "level by level", "shortest path (unweighted)", "process in order" | **Queue / BFS** |
| "sorted + find", "minimum X that satisfies…" | **Binary search** |
| "nested / tree / all combinations" | **Recursion / DFS** (+ memoization if overlapping subproblems) |
| "top K" | Sort O(n log n) or heap O(n log k) |

## ⚡ Coding Quick Revision
- Narrate: clarify → brute force → optimize → code → dry run → Big-O.
- Set for dedupe/membership; Map for counts and value→index.
- Two pointers on sorted/in-place problems; sliding window for contiguous ranges.
- Stack for matching/LIFO; queue for BFS (avoid `shift` on huge arrays).
- Binary search needs sorted data; `lo <= hi`, `mid = lo + ((hi - lo) >> 1)`.
- Recursion = base case + progress; memoize overlapping subproblems.
- debounce = clear + set timeout (closure); throttle = timestamp gate (+ trailing timer).
- Promise.all = counter + index-preserving results + first rejection rejects.
- groupBy = reduce with `(acc[key] ??= []).push(item)`.
- Sort numbers with `(a, b) => a - b`; copy before sorting state (`toSorted`).
