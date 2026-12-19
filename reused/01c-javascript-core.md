# Module 1C · JavaScript Core — VERY IMPORTANT

> JS is the single most-tested area in full stack interviews. Master §3.4–§3.8 (hoisting, scope, **closures**, **this**, arrow functions) cold. Async + event loop are in `01d`.

---

## 3.0 The foundation: Execution Context (read this first — it explains hoisting, scope, closures and `this`)

```mermaid
flowchart TB
    subgraph EC["Execution Context (created for global code and for EVERY function call)"]
        direction TB
        LE["Lexical Environment<br/>• Environment Record: let, const, class, function declarations, params<br/>• outer → reference to PARENT scope (where the code was WRITTEN)"]
        VE["Variable Environment<br/>• var declarations (function-scoped)"]
        TB["this binding<br/>(decided by HOW the function is called)"]
    end
    CS["Call Stack"] -->|push on call, pop on return| EC
```

Each execution context is created in **two phases**:

| Phase | What happens |
|---|---|
| **1. Creation (memory) phase** | Engine scans the code. `var` → created and set to `undefined`. `let`/`const`/`class` → created but **uninitialized** (Temporal Dead Zone). Function declarations → created **with their full body**. `this` and the `outer` link are set. |
| **2. Execution phase** | Code runs line by line; assignments happen; functions get called (new contexts pushed on the call stack). |

Everything below is a consequence of this model:
- **Hoisting** = the creation phase.
- **Scope chain / lexical scope** = the `outer` links.
- **Closures** = a function keeps its `outer` link alive after the parent returns.
- **`this`** = decided per call.

---

## 3.1 `var`, `let`, `const` — 🔴 P1

| | `var` | `let` | `const` |
|---|---|---|---|
| Scope | **Function** | **Block** `{}` | **Block** `{}` |
| Hoisted? | ✅ initialized to `undefined` | ✅ but in **TDZ** (uninitialized) | ✅ but in **TDZ** |
| Access before declaration | `undefined` | `ReferenceError` | `ReferenceError` |
| Re-declare in same scope | ✅ allowed | ❌ SyntaxError | ❌ SyntaxError |
| Re-assign | ✅ | ✅ | ❌ TypeError |
| Creates `window` property (global, non-module) | ✅ | ❌ | ❌ |
| New binding per loop iteration | ❌ one shared | ✅ fresh each iteration | ✅ (for…of) |

```js
function demo() {
  if (true) {
    var a = 1;   // function-scoped: visible in whole function
    let b = 2;   // block-scoped: only inside this if-block
  }
  console.log(a); // 1
  console.log(b); // ReferenceError: b is not defined
}

const user = { name: 'Asha' };
user.name = 'Ravi';     // ✅ allowed — const protects the BINDING, not the object
user = {};              // ❌ TypeError: Assignment to constant variable
Object.freeze(user);    // shallow immutability of the object itself
```

### ⚠️ Mistakes
- "`const` makes objects immutable." No. It prevents **reassignment** of the variable. Use `Object.freeze` (shallow) for immutability.
- "`let` isn't hoisted." It is hoisted, but sits in the TDZ until its declaration line runs.

### 🗣️ What to say
**30 sec:** "`var` is function-scoped and hoisted with the value `undefined`. `let` and `const` are block-scoped and also hoisted, but they're in the temporal dead zone until the declaration runs, so accessing them early throws a ReferenceError. `const` prevents reassignment of the binding but doesn't make objects immutable. I default to `const`, use `let` when I need to reassign, and avoid `var`."

**60 sec:** Add: "The practical difference shows in loops: with `var` there's one shared variable, so callbacks created in a loop all see the final value; with `let`, each iteration gets a fresh binding. Also `var` at the top level creates a property on `window`, and it allows silent redeclaration, which hides bugs."

**Deep dive:** Explain in terms of execution contexts: `var` lives in the Variable Environment (function-level), `let/const` in block-level Lexical Environments created for each `{}`; for `for (let i…)` the spec copies the binding into a new environment on each iteration, which is why closures capture distinct values.

### ↪️ Follow-ups
- **Q: Why does TDZ exist?** To catch use-before-declare bugs and make `const` meaningful (a const should never be observed as `undefined` before being assigned).
- **Q: `typeof undeclaredVar` vs `typeof tdzVar`?** `typeof x` for a never-declared variable returns `"undefined"`, but for a `let` in its TDZ it throws ReferenceError.

---

## 3.2 Primitive vs Reference Types — 🔴 P1

### Visual: stack vs heap (conceptual model)

```mermaid
flowchart LR
    subgraph Stack["Variables (conceptually the stack)"]
        a["a = 10"]
        b["b = 10 (copy)"]
        o1["obj1 → ref #001"]
        o2["obj2 → ref #001 (copy of REFERENCE)"]
    end
    subgraph Heap["Heap"]
        H1["#001 { name: 'Asha' }"]
    end
    o1 --> H1
    o2 --> H1
```

| | Primitives | Reference types |
|---|---|---|
| Types | `string number boolean null undefined symbol bigint` (7) | `Object` (incl. arrays, functions, Date, Map, Set…) |
| Stored/copied as | **Value** | **Reference** (address to heap object) |
| Mutable? | ❌ immutable (`str[0]='x'` does nothing) | ✅ mutable |
| Compared by | Value: `'a' === 'a'` true | Reference: `{} === {}` **false** |

```js
let a = 10; let b = a; b = 20;
console.log(a); // 10 — b got a copy

const obj1 = { name: 'Asha' };
const obj2 = obj1;          // copies the REFERENCE
obj2.name = 'Ravi';
console.log(obj1.name);     // 'Ravi' — same object

function update(o) { o.name = 'X'; }   // mutation visible to caller
function replace(o) { o = { name: 'Y' }; } // reassigning local param: caller unaffected
```

**JS is always pass-by-value**; for objects, the value being passed is a *reference* (sometimes called "call by sharing"). Mutating through it affects the caller; reassigning the parameter does not.

**Why it matters in React:** state updates must create **new** objects/arrays (`[...items, newItem]`) because React compares by reference (`Object.is`). Mutating the existing array keeps the same reference → React skips the re-render.

`typeof` gotchas: `typeof null === 'object'` (historic bug), `typeof [] === 'object'` (use `Array.isArray`), `typeof function(){} === 'function'`.

### 🗣️ What to say
**30 sec:** "JavaScript has seven primitives: string, number, boolean, null, undefined, symbol, bigint. They're immutable and copied by value. Everything else is an object, and variables hold a reference to it, so assigning or passing an object shares the same underlying object, and equality compares references, not contents."

**60 sec:** Add the pass-by-sharing distinction (mutate vs reassign a parameter) and the React consequence: "This is exactly why React state must be updated immutably. React uses `Object.is` to compare, so if I push into the existing array the reference is unchanged and React may not re-render. I create a new array with spread, `map`, or `filter` instead."

**Deep dive:** Note that "primitives on the stack, objects on the heap" is a mental model: engines like V8 may heap-allocate strings and box numbers; small integers (Smis) are stored inline. Mention autoboxing (`'abc'.length` works because the primitive is temporarily wrapped in a `String` object).

---

## 3.3 Type Coercion and `==` vs `===` — 🔴 P1

### Visual: how `==` (loose equality) decides

```mermaid
flowchart TB
    S["x == y"] --> T{"Same type?"}
    T -->|yes| U["Compare like ===<br/>(NaN never equals anything)"]
    T -->|no| N{"One is null and other undefined?"}
    N -->|yes| TRUE["true"]
    N -->|no| N2{"null/undefined vs anything else?"}
    N2 -->|yes| FALSE["false"]
    N2 -->|no| B{"Either is boolean?"}
    B -->|yes| BN["Convert boolean to number<br/>(true→1, false→0), repeat"]
    B -->|no| O{"Object vs primitive?"}
    O -->|yes| P["Convert object ToPrimitive<br/>(valueOf / toString), repeat"]
    O -->|no| SN["String vs number:<br/>convert string to number, compare"]
```

### Concept
- **Coercion** = automatic conversion of a value from one type to another. Explicit: `Number('5')`, `String(5)`, `Boolean(x)`. Implicit: done by operators.
- `===` (strict): **no coercion**: same type AND same value.
- `==` (loose): coerces types first, using the algorithm above.

| Expression | Result | Why |
|---|---|---|
| `'5' + 2` | `'52'` | `+` with a string → string concatenation |
| `'5' - 2` | `3` | `-` is numeric only → `'5'` → 5 |
| `'5' * '2'` | `10` | numeric |
| `true + 1` | `2` | true → 1 |
| `[] + []` | `''` | both → `''` |
| `[] + {}` | `'[object Object]'` | `'' + '[object Object]'` |
| `null + 1` | `1` | null → 0 |
| `undefined + 1` | `NaN` | undefined → NaN |
| `0 == ''` | `true` | `''` → 0 |
| `'0' == false` | `true` | false → 0, `'0'` → 0 |
| `null == undefined` | `true` | special rule |
| `null == 0` | `false` | null only loosely equals undefined |
| `null >= 0` | `true` | relational ops convert null → 0 (inconsistent with ==!) |
| `NaN == NaN` | `false` | NaN is not equal to anything (use `Number.isNaN`) |
| `[] == false` | `true` | false→0, [] → '' → 0 |
| `[] == ![]` | `true` | `![]` is false (objects are truthy) → same as above |

**Falsy values (only 8):** `false, 0, -0, 0n, '', null, undefined, NaN`. Everything else is truthy, including `'0'`, `'false'`, `[]`, `{}`.

`Object.is` vs `===`: `Object.is(NaN, NaN) === true`, `Object.is(0, -0) === false`. React uses `Object.is` for state comparisons.

### 🗣️ What to say
**30 sec:** "`===` compares value and type with no conversion. `==` first coerces the operands to a common type using a set of rules, which leads to surprises like `0 == ''` being true. I always use `===`; the only common exception is `x == null`, which conveniently checks for both null and undefined."

**60 sec:** Add the rules: null and undefined only equal each other; booleans become numbers; objects become primitives via `valueOf`/`toString`; strings compared with numbers become numbers. Then the `+` operator: concatenates if either side is a string, otherwise numeric. Mention the 8 falsy values and that empty arrays/objects are truthy.

**Deep dive:** Explain ToPrimitive (calls `Symbol.toPrimitive`, else `valueOf`, then `toString`, with the hint determining order), why `[] + {}` differs from `{} + []` typed at a console (leading `{}` parsed as a block), and `Object.is` semantics.

---

## 3.4 Hoisting — 🔴 P1

### Visual: what the engine "sees" after the creation phase

```mermaid
flowchart LR
    subgraph Written["Code you wrote"]
        W["console.log(a);<br/>console.log(greet());<br/>console.log(b);<br/>var a = 1;<br/>let b = 2;<br/>function greet() { return 'hi' }"]
    end
    subgraph Memory["Memory after CREATION phase"]
        M["a: undefined<br/>b: &lt;uninitialized&gt; (TDZ)<br/>greet: function (full body)"]
    end
    subgraph Output["Execution phase output"]
        O["undefined<br/>'hi'<br/>ReferenceError: Cannot access 'b' before initialization"]
    end
    Written --> Memory --> Output
```

| Declaration | Hoisted? | Initial value before its line |
|---|---|---|
| `var x` | ✅ | `undefined` |
| `let` / `const` | ✅ | TDZ → ReferenceError |
| `function f(){}` (declaration) | ✅ | **the whole function**: callable before definition |
| `var f = function(){}` (expression) | only `var f` | `undefined` → calling gives **TypeError: f is not a function** |
| `const f = () => {}` | as `const` | TDZ → ReferenceError |
| `class C {}` | ✅ | TDZ → ReferenceError |

```js
sayHi();                 // ✅ "Hi" — function declaration fully hoisted
function sayHi() { console.log('Hi'); }

sayBye();                // ❌ TypeError: sayBye is not a function (it's undefined)
var sayBye = function () { console.log('Bye'); };

// Tricky: var inside function shadows outer var, and is hoisted within the function
var x = 'global';
function test() {
  console.log(x);        // undefined  (NOT 'global' — local var x is hoisted)
  var x = 'local';
}
test();
```

### ⚠️ Mistakes
- "Hoisting physically moves code to the top." It doesn't. It's the effect of memory being allocated in the creation phase.
- Forgetting function expressions follow *variable* hoisting rules.

### 🗣️ What to say
**30 sec:** "Hoisting is the result of JavaScript setting up memory for declarations before running code. `var` variables are hoisted and initialized to `undefined`, function declarations are hoisted with their full body so you can call them early, and `let`, `const`, and classes are hoisted but stay in the temporal dead zone, so touching them before the declaration throws a ReferenceError."

**60 sec:** Add the function-expression TypeError case and the shadowing example: "A local `var x` makes `x` undefined from the start of the function, even if there's a global `x`. That's a classic bug, and one reason I use `let`/`const`."

**Deep dive:** Execution context creation phase (§3.0); function declarations take precedence over `var` of the same name during creation; in block scopes, function declarations in sloppy mode have legacy web-compat semantics, another reason to stick to `const fn = …` or strict-mode modules.

---

## 3.5 Scope and Lexical Scope (Scope Chain) — 🔴 P1

### Visual: scope chain lookup

```mermaid
flowchart BT
    Inner["inner() scope<br/>c = 3"] -->|"outer link"| Outer["outer() scope<br/>b = 2"]
    Outer -->|"outer link"| Global["Global scope<br/>a = 1"]
    Global -->|"outer link"| Null["null → ReferenceError if not found"]
    Q["Inside inner(): console.log(a + b + c)<br/>looks up c → own scope ✔<br/>b → not here → outer ✔<br/>a → not here → outer → global ✔"] -.-> Inner
```

### Concept
- **Scope** = where a variable is accessible. Types: **global**, **function**, **block** (`let/const`), **module** (each ES module has its own top-level scope).
- **Lexical (static) scope** = a function's scope chain is determined by **where it is written** in the source, **not where it is called**.

```js
const name = 'global';
function printName() { console.log(name); }   // links to global scope (where WRITTEN)

function run() {
  const name = 'run';
  printName();         // prints 'global', NOT 'run' — lexical, not dynamic scope
}
run();
```

- **Shadowing:** an inner variable with the same name hides the outer one.
- Lookups go **outward only**: an outer scope can never see inner variables.

🗣️ **30 sec:** "Scope defines where a variable is visible: global, function, block for let/const, and module scope. JavaScript uses lexical scoping: when a function is created it remembers the scope it was written in, and variable lookup walks outward through that chain to the global scope. Where the function is *called* from doesn't matter. That's precisely what makes closures possible."

🗣️ **60 sec:** Add the `printName` example, shadowing, and that `this` is the exception: `this` is determined at call time (dynamic), not lexically, except in arrow functions.

---

## 3.6 Closures — 🔴 P1 (the #1 most-asked JS concept)

### Visual: the inner function keeps the outer scope alive

```mermaid
sequenceDiagram
    participant G as Global
    participant M as makeCounter() context
    participant H as Heap (closure scope)
    G->>M: call makeCounter()
    M->>H: create { count: 0 }
    M-->>G: return increment fn (with hidden [[Environment]] → {count})
    Note over M: makeCounter's context is POPPED from the stack...
    Note over H: ...but {count} stays alive because increment still references it
    G->>H: counter() → count = 1
    G->>H: counter() → count = 2
```

### Concept
A **closure** is a function **bundled with references to its surrounding lexical environment**. In JavaScript **every function is a closure**: when created, it gets a hidden `[[Environment]]` link to the scope it was defined in. If the function outlives that scope (returned, passed as a callback, stored), the variables it references **stay alive** in memory.

**Why it exists:** lexical scoping + first-class functions. Functions can be passed around, so they must carry their environment with them.

### Code: the canonical examples

```js
// 1. Private state (data encapsulation): bank account balance can't be touched directly
function createAccount(initial) {
  let balance = initial;                 // private: no outside access
  return {
    deposit(amount) { balance += amount; return balance; },
    getBalance()    { return balance; },
  };
}
const acc = createAccount(100);
acc.deposit(50);          // 150
acc.balance;              // undefined — truly private

// 2. Function factories
const multiplier = (factor) => (n) => n * factor;
const double = multiplier(2);
double(5); // 10

// 3. once(): run a function only one time (e.g., "Place order" button)
function once(fn) {
  let called = false, result;
  return function (...args) {
    if (!called) { called = true; result = fn.apply(this, args); }
    return result;
  };
}

// 4. Memoization: cache lives in the closure
function memoize(fn) {
  const cache = new Map();
  return (arg) => {
    if (cache.has(arg)) return cache.get(arg);
    const val = fn(arg);
    cache.set(arg, val);
    return val;
  };
}
```

### The classic loop question (asked constantly)

```js
for (var i = 0; i < 3; i++) {
  setTimeout(() => console.log(i), 100);
}
// Output: 3 3 3
// Why: ONE `var i` shared by all three callbacks; by the time timers fire, loop finished and i = 3.

for (let i = 0; i < 3; i++) {
  setTimeout(() => console.log(i), 100);
}
// Output: 0 1 2
// Why: `let` creates a NEW binding per iteration; each callback closes over its own i.

// Pre-ES6 fix: IIFE creates a new scope per iteration
for (var i = 0; i < 3; i++) {
  (function (j) { setTimeout(() => console.log(j), 100); })(i);
}
```

### Where closures show up in real code
- Event handlers and callbacks that use variables from the enclosing function.
- `debounce`/`throttle` (the timer ID lives in a closure: see `01d`).
- **React hooks**: every render creates new closures over that render's props/state. This is why **stale closures** happen (`02a`).
- Module pattern / private state, currying, partial application, memoization, middleware factories in Express (`(options) => (req, res, next) => {...}`).

### ⚠️ Mistakes & gotchas
- **Memory leaks:** closures keep everything they reference alive. A long-lived event listener closing over a huge array keeps that array in memory.
- **Stale values:** closures capture *variables*, not snapshots. The value seen is whatever the variable holds when the function runs (the `var` loop). In React each render has its own constants, so an old callback sees old state.

### 🗣️ What to say
**30 sec:** "A closure is a function together with the lexical scope it was created in. Because JavaScript is lexically scoped, an inner function keeps access to its outer function's variables even after the outer function has returned. I use closures for private state, function factories, memoization, and things like debounce where the timer ID needs to persist between calls."

**60 sec:** "When a function is created, the engine attaches a hidden reference to its surrounding environment. Normally a function's local variables are garbage-collected when it returns, but if an inner function that references them is still reachable, say it was returned or registered as a callback, those variables stay alive. The classic example is the `for` loop with `var` and `setTimeout` printing 3, 3, 3: all callbacks close over the same variable. With `let` each iteration has its own binding, so we get 0, 1, 2. In React, closures explain stale state: a callback created during an earlier render still sees that render's values."

**Deep dive:** "Technically every function in JavaScript is a closure: it has an `[[Environment]]` internal slot pointing to the Lexical Environment where it was defined. When it's invoked, the new execution context's outer reference is set to that environment, and the scope chain is walked from there. Engines like V8 optimize this: only variables actually referenced by inner functions are moved into a heap-allocated 'context' object; others stay on the stack. A subtle consequence: all closures created in the same scope share one context object, so if one closure references a large object, it can stay alive even if the closure you're holding doesn't use it. That's a known source of memory leaks. The trade-offs are memory retention versus the encapsulation and statefulness closures give us without classes."

### ↪️ Follow-ups
- **Q: Do closures capture values or variables?** Variables (live bindings). If the variable changes later, the closure sees the new value.
- **Q: How can closures cause memory leaks?** Long-lived references (global listeners, timers, caches) holding closures that reference large data. Fix: remove listeners/clear timers, null out references, use `WeakMap` for caches keyed by objects.
- **Q: Closure vs class for private state?** Both work; classes now have true `#private` fields. Closures are lighter for small units (one function); classes are better when you need many instances with shared methods on a prototype (closures recreate methods per instance → more memory).
- **Q: Write a function `counter()` that returns increasing numbers each call without globals.** Use the `makeCounter` pattern above.

### ⚡ Revision
Function + its lexical environment. Survives after outer returns. Captures variables (live), not values. Uses: privacy, factories, memoize, once, debounce, hooks. Risks: leaks, stale closures.

---

## 3.7 The `this` Keyword — 🔴 P1

### Visual: decision tree (precedence from top to bottom)

```mermaid
flowchart TB
    S["How is the function CALLED?"] --> AR{"Arrow function?"}
    AR -->|yes| LEX["this = this of the enclosing<br/>LEXICAL scope (fixed forever)"]
    AR -->|no| NEW{"Called with new?"}
    NEW -->|yes| NB["this = the brand-new object"]
    NEW -->|no| EXP{"call / apply / bind?"}
    EXP -->|yes| EB["this = the object passed in"]
    EXP -->|no| IMP{"Called as obj.method()?"}
    IMP -->|yes| IB["this = obj (left of the dot)"]
    IMP -->|no| DEF["Default binding:<br/>strict mode/modules → undefined<br/>sloppy mode → globalThis (window)"]
```

### Concept
`this` is **not** about where a function is written (except arrows). For regular functions it's determined **at call time** by *how* the function is invoked.

```js
'use strict';
const user = {
  name: 'Asha',
  greet() { return `Hi ${this.name}`; },
  greetLater() {
    setTimeout(function () { console.log(this?.name); }, 0); // undefined: plain fn call by the timer
    setTimeout(() => console.log(this.name), 0);             // 'Asha': arrow uses greetLater's this
  },
};

user.greet();               // 'Hi Asha'      → implicit binding (obj.method())
const g = user.greet;
g();                        // TypeError in strict: this is undefined → "lost this"
g.call({ name: 'Ravi' });   // 'Hi Ravi'      → explicit binding
const bound = user.greet.bind(user);
bound();                    // 'Hi Asha'      → bind fixes this permanently

function Person(name) { this.name = name; }
const p = new Person('Kiran');  // new binding → this = new object
```

**The "lost `this`" problem** happens whenever you detach a method from its object: passing `obj.method` as a callback (`setTimeout(obj.method)`, `button.addEventListener('click', obj.method)`, `promise.then(obj.method)`). Fix with `bind`, an arrow wrapper `() => obj.method()`, or class field arrow functions.

**In DOM event listeners** (regular function): `this` = the element the listener is attached to (`event.currentTarget`).

| Call style | `this` |
|---|---|
| `fn()` | `undefined` (strict) / `window` (sloppy) |
| `obj.fn()` | `obj` |
| `fn.call(x)` / `fn.apply(x)` / `fn.bind(x)()` | `x` |
| `new Fn()` | new instance |
| arrow `() => this` | enclosing scope's `this` |
| DOM listener `function(){}` | element |

### 🗣️ What to say
**30 sec:** "`this` refers to the object a function is executing for, and for regular functions it's decided at call time. If it's called with `new`, `this` is the new object; with `call`, `apply` or `bind`, it's whatever I pass; called as `obj.method()`, it's `obj`; a plain call gives `undefined` in strict mode. Arrow functions don't have their own `this`; they take it from the surrounding scope."

**60 sec:** Add the precedence order (new > explicit > implicit > default), the lost-`this` problem when passing methods as callbacks, and the three fixes. "That's why in old React class components we bound handlers in the constructor; with function components and hooks this problem basically disappeared."

**Deep dive:** Explain that `bind` returns a new function with a permanently fixed `this` (even `call` can't override it, though `new` can); `this` at the top level of an ES module is `undefined`; in Node CommonJS modules top-level `this` is `module.exports`; `globalThis` as the standard way to reach the global object.

### ↪️ Follow-ups
- **Q: What's `this` inside an arrow function defined as an object literal property?** The `this` of the scope surrounding the object literal (often module `undefined`/`window`), *not* the object. So never use arrows for object methods that need `this`.
- **Q: Can you change `this` of a bound function?** Not with `call`/`apply`/`bind`. Only `new` overrides it.

---

## 3.8 Arrow Functions vs Regular Functions — 🔴 P1

| Feature | Regular `function` | Arrow `=>` |
|---|---|---|
| `this` | Dynamic (call-site) | **Lexical** (inherited, can't be changed by call/bind) |
| `arguments` object | ✅ | ❌ (use rest `...args`) |
| Can be used with `new` | ✅ | ❌ TypeError (no `[[Construct]]`, no `prototype`) |
| Hoisting | Declarations fully hoisted | Follows `const`/`let` rules |
| Implicit return | ❌ | ✅ `x => x * 2` (object: `() => ({ a: 1 })`) |
| Good for | Object methods, constructors, functions that need dynamic `this` | Callbacks (`map`, `then`, `setTimeout`), React components & handlers |

```js
const counter = {
  count: 0,
  start() {
    setInterval(() => { this.count++; }, 1000);  // ✅ arrow inherits `this` from start()
  },
  bad: () => { this.count++; },                  // ❌ `this` is NOT counter
};
```

🗣️ **30 sec:** "Arrow functions are shorter, but the real difference is that they don't have their own `this`, `arguments`, or `prototype`. They capture `this` lexically from where they're defined, which makes them perfect for callbacks inside methods, like a `setTimeout` or `.map`. But they can't be constructors, and I don't use them as object methods that need `this`."

🗣️ **60 sec:** Add the `setInterval` example, implicit returns (and wrapping object literals in parentheses), and that `call`/`bind` cannot change an arrow's `this`.

---

## 3.9 `call`, `apply`, `bind` — 🟡 P2

| | Invokes immediately? | Arguments | Returns |
|---|---|---|---|
| `fn.call(thisArg, a, b)` | ✅ | individually | fn's result |
| `fn.apply(thisArg, [a, b])` | ✅ | **a**rray | fn's result |
| `fn.bind(thisArg, a)` | ❌ | individually (can partially apply) | **new function** |

```js
function introduce(greeting, punct) { return `${greeting}, I'm ${this.name}${punct}`; }
const asha = { name: 'Asha' };

introduce.call(asha, 'Hello', '!');      // "Hello, I'm Asha!"
introduce.apply(asha, ['Hi', '.']);      // "Hi, I'm Asha."
const hey = introduce.bind(asha, 'Hey'); // partial application
hey('?');                                // "Hey, I'm Asha?"

// Borrowing methods
Math.max.apply(null, [3, 9, 2]);         // 9 (today: Math.max(...arr))

// Polyfill for bind (asked sometimes)
Function.prototype.myBind = function (ctx, ...preset) {
  const fn = this;
  return function (...later) { return fn.apply(ctx, [...preset, ...later]); };
};
```

🗣️ **Say:** "All three set `this` explicitly. `call` and `apply` invoke immediately; `call` takes arguments individually, `apply` as an array (mnemonic: **a**pply = **a**rray). `bind` doesn't invoke; it returns a new function with `this`, and optionally some arguments, permanently fixed, which is useful for callbacks and partial application."

---

## 3.10 Prototypes & Prototypal Inheritance — 🟡 P2 (often 🔴 at product companies)

### Visual: the prototype chain

```mermaid
flowchart LR
    obj["dog instance<br/>{ name: 'Rex' }"] -->|"[[Prototype]] (__proto__)"| DP["Dog.prototype<br/>{ bark() }"]
    DP -->|"[[Prototype]]"| AP["Animal.prototype<br/>{ eat() }"]
    AP -->|"[[Prototype]]"| OP["Object.prototype<br/>{ toString(), hasOwnProperty() }"]
    OP -->|"[[Prototype]]"| N["null (end of chain)"]
```

### Concept
- Every object has a hidden link `[[Prototype]]` (exposed as `__proto__` / `Object.getPrototypeOf`) to another object.
- **Property lookup:** check own properties → follow `[[Prototype]]` → … → `null` → `undefined`.
- **`prototype`** (a property on functions/classes) ≠ **`__proto__`** (the link on every object). `new Dog()` creates an object whose `__proto__` is `Dog.prototype`.
- **Why it exists:** memory-efficient sharing. Methods live once on the prototype instead of being copied into every instance.
- **ES6 `class` is syntactic sugar** over prototypes.

```js
class Animal {
  constructor(name) { this.name = name; }   // own property on each instance
  eat() { return `${this.name} eats`; }     // lives on Animal.prototype (shared)
}
class Dog extends Animal {                  // Dog.prototype.__proto__ === Animal.prototype
  bark() { return `${this.name} barks`; }
}
const rex = new Dog('Rex');
rex.bark();                                  // found on Dog.prototype
rex.eat();                                   // found on Animal.prototype
rex.hasOwnProperty('name');                  // true  (own)
rex.hasOwnProperty('eat');                   // false (inherited)
Object.getPrototypeOf(rex) === Dog.prototype; // true

// Same thing without class:
const animal = { eat() { return `${this.name} eats`; } };
const dog = Object.create(animal);           // dog.__proto__ = animal
dog.name = 'Rex';
dog.eat();                                   // 'Rex eats'
```

**What `new` does (4 steps):**
1. Creates a new empty object.
2. Sets its `[[Prototype]]` to `Constructor.prototype`.
3. Calls the constructor with `this` = the new object.
4. Returns the object (unless the constructor explicitly returns another object).

### 🗣️ What to say
**30 sec:** "JavaScript uses prototypal inheritance: every object has a hidden link to a prototype object, and when a property isn't found on the object, the engine walks up this chain until it reaches `null`. Classes are syntactic sugar over this: methods go on the class's `prototype` and are shared by all instances, and `extends` links one prototype to another."

**60 sec:** Add the difference between `prototype` and `__proto__`, the four steps of `new`, and that this is why `[].map` works: arrays get `map` from `Array.prototype`. Mention `Object.create` for inheritance without constructors and why you shouldn't modify built-in prototypes (collisions with future standards, e.g. the `Array.prototype.flatten` → `flat` renaming story).

**Deep dive:** Shadowing (own property hides a prototype one), `Object.create(null)` dictionaries without inherited keys, performance: changing an object's prototype after creation (`setPrototypeOf`) deoptimizes V8's hidden classes/inline caches; class features: `#private` fields, `static`, `super`.

### ↪️ Follow-ups
- **Q: Classical vs prototypal inheritance?** Classical (Java): classes are blueprints, instances copy structure. Prototypal: objects delegate to other live objects at runtime; you can add a method to a prototype and all existing instances see it.
- **Q: `instanceof` how?** Checks if `Constructor.prototype` appears anywhere in the object's prototype chain.

---

## 3.11 Objects & Arrays essentials — 🟡 P2

```js
const product = { id: 1, name: 'Shoes', price: 2999 };
Object.keys(product);      // ['id','name','price']
Object.values(product);    // [1,'Shoes',2999]
Object.entries(product);   // [['id',1],['name','Shoes'],['price',2999]]
Object.fromEntries([['a', 1]]); // { a: 1 }
'price' in product;               // true (checks prototype chain too)
Object.hasOwn(product, 'price');  // true (own only; modern hasOwnProperty)
product?.seller?.name;            // undefined — optional chaining, no crash
product.discount ?? 0;            // 0 — nullish coalescing (only null/undefined)
product.discount || 0;            // careful: || also replaces 0 and ''
```

| Mutates the array ⚠️ | Returns new array / value ✅ |
|---|---|
| `push pop shift unshift splice sort reverse fill` | `map filter reduce slice concat flat flatMap` |
| | `toSorted toReversed toSpliced with` (ES2023 non-mutating versions) |
| | `find findIndex findLast some every includes indexOf join` |

> React rule: never use the left column on state. `arr.sort()` sorts **in place** and also sorts the state array. Use `[...arr].sort()` or `arr.toSorted()`.

> `sort()` default compares **as strings**: `[10, 9, 1].sort()` → `[1, 10, 9]`. Always pass a comparator: `(a, b) => a - b`.

`Map` vs Object: Map keys can be any type, preserves insertion order, has `.size`, is optimized for frequent add/delete, no prototype key collisions. `Set` = unique values (`[...new Set(arr)]` dedupes).

---

## 3.12 `map`, `filter`, `reduce`, `forEach` — 🔴 P1

### Visual

```mermaid
flowchart LR
    A["[1, 2, 3, 4]"] -->|"map(x => x*2)"| B["[2, 4, 6, 8]<br/>same length, transformed"]
    A -->|"filter(x => x%2===0)"| C["[2, 4]<br/>subset"]
    A -->|"reduce((acc,x) => acc+x, 0)"| D["10<br/>single value (any type)"]
    A -->|"forEach(fn)"| E["undefined<br/>side effects only"]
```

| | Returns | Chainable | Use when |
|---|---|---|---|
| `map` | New array, same length | ✅ | Transform each item (render a list in React) |
| `filter` | New array, ≤ length | ✅ | Keep items matching a condition |
| `reduce` | Any single value | ✅ (if returns array) | Sum, group, count, build object |
| `forEach` | `undefined` | ❌ | Side effects (logging, DOM); **can't `break`**, and **doesn't await** async callbacks |

```js
const cart = [
  { name: 'Shoes', price: 2000, qty: 2, category: 'fashion' },
  { name: 'Phone', price: 30000, qty: 1, category: 'electronics' },
  { name: 'Shirt', price: 800, qty: 3, category: 'fashion' },
];

// Cart total
const total = cart.reduce((sum, item) => sum + item.price * item.qty, 0); // 36400

// Names of items over ₹1000
const pricey = cart.filter(i => i.price > 1000).map(i => i.name); // ['Shoes','Phone']

// Group by category with reduce
const byCat = cart.reduce((acc, item) => {
  (acc[item.category] ??= []).push(item.name);
  return acc;                                   // ⚠️ always return the accumulator
}, {});
// { fashion: ['Shoes','Shirt'], electronics: ['Phone'] }

// ES2024 built-in:
Object.groupBy(cart, i => i.category);

// ⚠️ forEach + async: doesn't wait!
ids.forEach(async id => await save(id));        // fires all, returns immediately
for (const id of ids) await save(id);           // sequential
await Promise.all(ids.map(id => save(id)));     // parallel, waits for all
```

### ⚠️ Mistakes
- `reduce` without an initial value on an empty array → TypeError. Always pass the initial value.
- Forgetting `return` in `map` with braces → array of `undefined`.
- `['1','2','3'].map(parseInt)` → `[1, NaN, NaN]` because `map` passes `(value, index)` and `parseInt('2', 1)` uses radix 1.

### 🗣️ What to say
**30 sec:** "`map` transforms every element into a new array of the same length, `filter` returns a new array with elements that pass a test, `reduce` folds the array into a single value of any type, like a total or a grouped object, and `forEach` just runs a side effect and returns undefined. The first three are pure and chainable, which is why they're everywhere in React."

**60 sec:** Add: "`forEach` can't be broken out of and doesn't await async callbacks; for sequential async work I use `for…of` with `await`, and for parallel work `Promise.all` with `map`. With `reduce` I always provide an initial value." Mention the `parseInt` trick question.

**Deep dive:** Complexity (each pass is O(n), chaining multiple passes is still O(n) but allocates intermediate arrays; for huge arrays a single `reduce` or loop avoids allocations), plus polyfill for `map` (see `10-coding-dsa.md`).

---

## 3.13 Shallow Copy vs Deep Copy — 🟡 P2

### Visual

```mermaid
flowchart LR
    subgraph Original
        O["user<br/>name: 'Asha'<br/>address → #A1"]
    end
    subgraph Shallow["Shallow copy {...user}"]
        S["copy<br/>name: 'Asha'<br/>address → #A1 (SAME nested object)"]
    end
    subgraph Deep["Deep copy structuredClone(user)"]
        D["copy<br/>name: 'Asha'<br/>address → #A2 (NEW nested object)"]
    end
    A1["#A1 { city: 'Pune' }"]
    A2["#A2 { city: 'Pune' }"]
    O --> A1
    S --> A1
    D --> A2
```

| Method | Depth | Caveats |
|---|---|---|
| `{...obj}`, `Object.assign({}, obj)`, `[...arr]`, `arr.slice()` | Shallow | Nested objects shared |
| `JSON.parse(JSON.stringify(obj))` | Deep | ❌ loses functions, `undefined`, Symbols; Dates → strings; `Map/Set` → `{}`; NaN/Infinity → null; **throws on circular refs** |
| `structuredClone(obj)` | Deep | ✅ handles Dates, Maps, Sets, circular refs; ❌ no functions, DOM nodes, class prototypes (instances become plain objects) |
| lodash `cloneDeep` | Deep | Most complete; extra dependency |

```js
const user = { name: 'Asha', address: { city: 'Pune' } };
const shallow = { ...user };
shallow.address.city = 'Delhi';
console.log(user.address.city);   // 'Delhi' 😱 shared nested object

const deep = structuredClone(user);
deep.address.city = 'Mumbai';
console.log(user.address.city);   // 'Delhi' ✅ unaffected

// React: update nested state immutably (copy each level you change)
setUser(prev => ({ ...prev, address: { ...prev.address, city: 'Mumbai' } }));
```

🗣️ **30 sec:** "A shallow copy duplicates only the top level, so nested objects are still shared references. Spread and `Object.assign` are shallow. A deep copy recursively duplicates everything. Today I use `structuredClone`, which handles dates, maps, and circular references. `JSON.parse(JSON.stringify())` is a hack that drops functions and undefined and breaks dates."

🗣️ **60 sec:** Add the React nested-update pattern: "In React I usually don't deep clone at all; I copy only the path I'm changing, which keeps unchanged branches referentially equal so memoized children don't re-render. For deeply nested updates, Immer (used inside Redux Toolkit) lets me write mutating code that produces an immutable copy."

---

## 3.14 Spread & Rest Operators — 🟡 P2

Same syntax `...`, opposite jobs: **spread expands**, **rest collects**.

```js
// SPREAD: expand an iterable/object into elements/properties
const a = [1, 2], b = [3, 4];
const merged = [...a, ...b];                 // [1,2,3,4]
const defaults = { theme: 'light', lang: 'en' };
const settings = { ...defaults, lang: 'hi' }; // later keys win → { theme:'light', lang:'hi' }
Math.max(...[5, 1, 9]);                      // 9

// REST: collect remaining items into an array/object
function sum(...nums) { return nums.reduce((s, n) => s + n, 0); }  // must be LAST param
const [first, ...others] = [10, 20, 30];      // first=10, others=[20,30]
const { password, ...safeUser } = dbUser;     // strip password before sending in API response!
```

🗣️ **Say:** "Spread expands an array or object into individual elements, useful for copying, merging, and passing arrays as arguments. Rest does the opposite: in a function signature or destructuring pattern, it collects the remaining items into an array or object. A practical backend example: `const { password, ...safeUser } = user` to strip the password hash before returning a user from an API."

---

## 3.15 Destructuring — 🟡 P2

```js
// Object: by name, with rename + default
const { name, price: cost = 0, seller: { city } = {} } = product;

// Array: by position, skip, swap
const [x, , z] = [1, 2, 3];
let p = 1, q = 2; [p, q] = [q, p];   // swap

// Function parameters (React props!)
function ProductCard({ title, price, onAdd = () => {} }) { /* ... */ }

// React hooks return arrays so YOU choose the names
const [count, setCount] = useState(0);

// Express
const { id } = req.params;  const { page = 1, limit = 20 } = req.query;
```

> ⚠️ Destructuring `undefined`/`null` throws: `const { a } = undefined` → TypeError. Default the source: `= {}`. Defaults apply only for `undefined`, not `null`.

🗣️ **Say:** "Destructuring unpacks values from arrays by position or objects by property name into variables, with support for renaming, defaults, and nesting. It's used everywhere: React props, the `useState` tuple, and request params in Express. `useState` returns an array precisely so I can name the pair whatever I want."

---

## 3.16 Error Handling — 🟡 P2

```js
class ValidationError extends Error {
  constructor(message, field) {
    super(message);
    this.name = 'ValidationError';
    this.field = field;
    this.statusCode = 422;
  }
}

function parseOrder(json) {
  try {
    const order = JSON.parse(json);           // may throw SyntaxError
    if (!order.items?.length) throw new ValidationError('Cart is empty', 'items');
    return order;
  } catch (err) {
    if (err instanceof SyntaxError) throw new ValidationError('Malformed JSON', 'body');
    throw err;                                 // re-throw what you can't handle
  } finally {
    console.log('parse attempted');            // runs always (cleanup: close files, release locks)
  }
}

// Async errors
async function load() {
  try { const res = await fetch('/api/orders'); }
  catch (e) { /* network failure */ }
}
promise.catch(handle);                         // promise style

// Global safety nets (log + report, don't "handle" here)
window.addEventListener('unhandledrejection', e => report(e.reason));
process.on('unhandledRejection', (r) => { logger.fatal(r); process.exit(1); }); // Node
```

Key points:
1. `try/catch` only catches **synchronous** errors and **awaited** promises. An error thrown inside a `setTimeout` callback escapes it.
2. Throw `Error` objects (they carry `stack`), never strings.
3. Custom error classes → centralized handlers can map `err.statusCode` to HTTP responses (`03b`).
4. Built-in types: `Error, TypeError, ReferenceError, SyntaxError, RangeError`. `cause`: `new Error('Order failed', { cause: err })` chains errors.
5. Don't swallow errors silently (`catch {}`); log with context.

🗣️ **Say:** "I use try/catch for synchronous code and awaited promises, and `.catch` for promise chains. I create custom error classes with a status code and a type so a central handler, like Express error middleware or a React error boundary, can decide how to respond. I only catch errors where I can actually handle them, re-throw otherwise, and use `finally` for cleanup. Unhandled promise rejections should be logged, and in Node they crash the process by default, which is the safe behaviour."

---

## 3.17 ES6+ Features (quick reference) — 🟡 P2

| Version | Feature | One-liner |
|---|---|---|
| ES2015 (ES6) | `let/const`, arrows, classes, template literals, destructuring, default params, spread/rest, Promises, modules, `Map/Set/WeakMap`, Symbols, iterators/generators, `for…of` | The big modernization |
| ES2016 | `Array.prototype.includes`, `**` | `2 ** 10` |
| ES2017 | **`async/await`**, `Object.entries/values`, `padStart` | |
| ES2018 | Object rest/spread, `Promise.prototype.finally`, async iteration `for await` | |
| ES2019 | `flat`, `flatMap`, `Object.fromEntries`, optional catch binding | |
| ES2020 | **`?.` optional chaining**, **`??` nullish coalescing**, `BigInt`, `Promise.allSettled`, `globalThis`, dynamic `import()` | |
| ES2021 | `Promise.any`, `replaceAll`, `??=` `||=` `&&=`, numeric separators `1_000_000` | |
| ES2022 | Top-level `await` (modules), class `#private` fields, `static` blocks, `.at(-1)`, `Object.hasOwn`, `Error.cause` | |
| ES2023 | `toSorted`, `toReversed`, `toSpliced`, `with`, `findLast` | Non-mutating array ops |
| ES2024 | `Object.groupBy`, `Map.groupBy`, `Promise.withResolvers` | |
| ES2025 | `Set` methods (`union`, `intersection`, …), Iterator helpers (`.map/.filter` on iterators), `Promise.try`, `RegExp.escape` | |

🗣️ **Say:** "Beyond the ES6 basics, the features I use daily are async/await, optional chaining, nullish coalescing, object spread, and the non-mutating array methods like `toSorted`, which are great for React state."

---

## 3.18 Modules: imports/exports — 🟡 P2

```js
// math.js — ES Module (ESM)
export const PI = 3.14;                 // named export
export function add(a, b) { return a + b; }
export default function multiply(a, b) { return a * b; }  // one default per module

// app.js
import multiply, { add, PI as pi } from './math.js';  // default + named (renamed)
import * as math from './math.js';                     // namespace import
const { heavyChart } = await import('./chart.js');     // dynamic import → code splitting

// CommonJS (older Node)
const fs = require('fs');               // synchronous, runtime
module.exports = { add };
```

| | ES Modules | CommonJS |
|---|---|---|
| Syntax | `import` / `export` | `require` / `module.exports` |
| Loading | Static structure, async-capable | Synchronous, dynamic |
| Bindings | **Live** read-only bindings | Copy of `module.exports` value at require time |
| Tree-shaking | ✅ (static analysis) | ❌ mostly |
| Top-level `await` | ✅ | ❌ |
| `this` at top | `undefined` | `module.exports` |
| Where | Browsers, modern Node (`"type": "module"` or `.mjs`) | Node legacy (`.cjs`) |

**Why modules:** avoid global namespace pollution, explicit dependencies, reuse, and they enable bundler optimizations (tree-shaking removes unused exports; dynamic `import()` creates split chunks).

🗣️ **Say:** "Modules give each file its own scope and explicit dependencies. ES modules use `import`/`export`, are statically analyzable so bundlers can tree-shake unused code, and support dynamic `import()` for lazy loading. Node historically used CommonJS with `require`, which is synchronous and dynamic; modern Node supports both, and I prefer ESM for new projects." (More on CJS vs ESM in Node: `03a`.)

---

## 3.19 Memory Management & Garbage Collection — 🟡 P2 / 🔵 P3

### Visual: mark-and-sweep from roots

```mermaid
flowchart LR
    R["ROOTS<br/>global object, current call stack,<br/>active closures"] --> A["obj A ✔ reachable"]
    A --> B["obj B ✔ reachable"]
    C["obj C ✖ unreachable"] --> D["obj D ✖ unreachable<br/>(C↔D cycle is still collected)"]
    D --> C
    GC["GC: mark everything reachable from roots,<br/>sweep the rest"] -.-> C
```

### Concept
- JS manages memory automatically: allocate on creation, **garbage collector** frees objects that are **unreachable** from the roots.
- **Mark-and-sweep** handles circular references (unlike old reference counting).
- **V8 is generational:** most objects die young. **Young generation** (small, collected often by a fast "Scavenger" copying collector) and **old generation** (objects that survived; collected by Mark-Sweep-Compact, mostly incremental/concurrent to avoid long pauses).

### Common memory leaks (and fixes)

| Leak | Example | Fix |
|---|---|---|
| Forgotten timers | `setInterval` referencing component data, never cleared | `clearInterval` in cleanup (React `useEffect` return) |
| Event listeners | `window.addEventListener('scroll', handler)` on every mount | `removeEventListener` in cleanup / `AbortController` signal |
| Detached DOM nodes | Removed from DOM but still referenced in a JS array/map | Drop references |
| Unbounded caches | Global `Map` that only grows (server-side memo cache!) | LRU with max size, TTL, `WeakMap` for object keys |
| Accidental globals | Assigning undeclared variable in sloppy mode | Strict mode / modules |
| Closures retaining big data | Long-lived callback closes over large response | Narrow what's captured |

`WeakMap`/`WeakSet`: keys are held **weakly**: if nothing else references the key object, it can be GC'd along with its entry. Ideal for caching metadata about objects (e.g. DOM nodes) without leaking.

**Debugging:** Chrome DevTools → Memory → heap snapshots (compare before/after), "Detached elements"; Node: `--inspect`, `process.memoryUsage()`, heap snapshots, `--max-old-space-size`.

🗣️ **30 sec:** "JavaScript uses automatic garbage collection: objects that are no longer reachable from roots like globals and the call stack get freed, using mark-and-sweep, so even circular references are collected. V8 is generational: short-lived objects are cleaned quickly in the young generation, and long-lived ones move to the old generation. Leaks happen when we unintentionally keep references: uncleared timers and listeners, growing caches, or detached DOM nodes."

🗣️ **60 sec:** Add: "In React, most leaks are effects without cleanup; on the server, the classic one is an in-memory cache with no eviction, which slowly grows until the process hits its heap limit and crashes. I'd diagnose with heap snapshots, comparing two snapshots to see which objects grow, and fix with cleanup functions, LRU caches, or `WeakMap`."

---

## ⚡ JavaScript Core Quick Revision
- Execution context: **creation phase** (hoisting) → **execution phase**. Call stack holds contexts.
- `var` function-scoped, `undefined` when hoisted; `let/const` block-scoped, TDZ. `const` ≠ immutable.
- 7 primitives by value; objects by reference. JS passes "by sharing".
- `===` always; `x == null` the only exception. 8 falsy values.
- Lexical scope: lookup by where code is **written**.
- **Closure** = function + its lexical environment; survives after outer returns. `var` loop → 3 3 3; `let` → 0 1 2.
- **`this`** precedence: arrow (lexical) → `new` → `call/apply/bind` → `obj.method()` → default (`undefined` strict).
- Arrow: no own `this`/`arguments`/`prototype`, can't `new`.
- Prototype chain: own → `__proto__` → … → `Object.prototype` → `null`. Classes = sugar.
- `map` transform, `filter` subset, `reduce` fold (always initial value), `forEach` side effects, can't await.
- Shallow (spread) vs deep (`structuredClone`).
- ESM: static, live bindings, tree-shakable. CJS: `require`, sync.
- GC = mark-and-sweep, generational. Leaks: timers, listeners, caches, detached DOM.
