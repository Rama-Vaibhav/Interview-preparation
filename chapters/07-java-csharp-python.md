# Java, C# and Python for the Enterprise Developer

> **Chapter goal:** become productive at reading and writing modern Java and C#, and use Python for automation and data work, by mapping each language onto what you already know from JavaScript, TypeScript and C++. The aim is not to master three more languages at once. It is to be able to open a Java or C# codebase on your first day, find your way around, and make a safe change.

## Why these three languages — 🟡 P2

Enterprise software is multilingual. Even if your team writes TypeScript, the systems around it are likely to include others:

| Language | Where you meet it in enterprises | Typical frameworks |
|---|---|---|
| **Java** | Core business services, banking and manufacturing back ends, integration middleware, SAP's Java-based products and SAP CAP (Java variant), defence and embedded-adjacent systems | Spring Boot, Jakarta EE, Quarkus, Micronaut |
| **C#** | Companies standardised on Microsoft: internal line-of-business apps, Windows services, Azure-hosted APIs, reporting tools, desktop clients | ASP.NET Core, Entity Framework Core, Blazor, WPF |
| **Python** | Data pipelines, reporting, automation scripts, test tooling, machine learning, internal tools and some APIs | FastAPI, Django, Flask, pandas, pytest |

Chapter 1 noted that a public defence software job posting from the company lists Python, C/C++ and Java. Whatever your team uses, reading all three is a practical advantage.

## The mental model shift from JavaScript — 🔴 P1

Java and C# are close cousins: both compile to an intermediate bytecode run by a virtual machine with a just-in-time compiler and garbage collector, both use static **nominal** typing, and both run on real multi-threaded runtimes. Python is dynamically typed like JavaScript but has optional type hints.

| Concept | JavaScript / TypeScript | Java | C# | Python |
|---|---|---|---|---|
| Typing | Dynamic; TS adds structural static types (erased) | Static, nominal; generics erased at runtime | Static, nominal; generics kept at runtime (reified) | Dynamic; optional hints checked by mypy or Pyright |
| Compilation | JIT in V8; TS transpiled to JS | `javac` → bytecode → JVM with JIT | Roslyn → IL → .NET runtime with JIT (or AOT) | Interpreted bytecode (CPython) |
| Concurrency | One thread plus event loop; workers for parallel CPU work | Real threads; virtual threads since Java 21 | Real threads; `async`/`await` over a thread pool | Threads limited by the GIL for CPU work (a free-threaded build exists from 3.13); `asyncio`; processes |
| Null handling | `null` and `undefined`; TS strict null checks | Any reference can be `null`; `Optional<T>` for return values | Nullable reference types (`string?`) checked by the compiler | `None`; `Optional[X]` / `X \| None` hints |
| Money | Floating point (use integers or a library) | `BigDecimal` | `decimal` (128-bit decimal) | `decimal.Decimal` |
| Errors | Exceptions (any value can be thrown) | Checked and unchecked exceptions | Unchecked exceptions | Exceptions |
| Package manager | npm, pnpm | Maven, Gradle | NuGet (`dotnet` CLI) | pip, uv, Poetry |
| Entry point | `node index.js`, bundler | `public static void main` / Spring Boot `@SpringBootApplication` | `Program.cs` top-level statements | `if __name__ == "__main__":` / ASGI app |

> **Analogy:** moving from TypeScript to Java or C# is like moving from a city where you can walk anywhere to one with clear road rules. You go a little slower at first because of declarations, interfaces and build files, but the compiler stops whole classes of mistakes, and large teams can move safely.

### Versions to expect

- **Java:** long-term-support releases are what enterprises run: 17, 21 and 25 (September 2025) at the time of writing. Java 8 and 11 still survive in legacy systems. Spring Boot 3 requires Java 17; Spring Boot 4 (late 2025) also targets Java 17 and later.
- **.NET:** .NET 10 (LTS, November 2025, with C# 14) is the current long-term release, and .NET 11 (November 2026) the newest. .NET 8 went out of support on 10 November 2026 but still runs many existing systems; Chapter 19 covers upgrading them. Older systems may still run the Windows-only **.NET Framework 4.x**, which is a different runtime from modern .NET.
- **Python:** 3.10 and later is a reasonable minimum. Python 3.9 and earlier are past end of life.

Check `pom.xml`/`build.gradle`, the `<TargetFramework>` in a `.csproj`, or `pyproject.toml` to see what a project uses.

## Java essentials — 🔴 P1

### Project layout and build

```text
employee-service/
├── pom.xml                         # Maven build: dependencies, Java version, plugins
├── src/main/java/com/acme/hr/
│   ├── EmployeeServiceApplication.java
│   ├── employee/                   # package by feature
│   │   ├── Employee.java
│   │   ├── EmployeeController.java
│   │   ├── EmployeeService.java
│   │   └── EmployeeRepository.java
├── src/main/resources/application.yml
└── src/test/java/com/acme/hr/...   # tests mirror the main tree
```

`./mvnw test` or `./gradlew test` builds and tests. The `mvnw`/`gradlew` wrapper scripts download the right build-tool version, so use them instead of a globally installed Maven or Gradle.

### Classes, records, interfaces, enums

```java
package com.acme.hr.employee;

import java.util.Objects;

// A record: immutable data carrier with constructor, accessors, equals, hashCode and toString generated
public record Employee(long id, String name, String email, long departmentId, boolean active) {
    public Employee {                                   // compact constructor: validation
        Objects.requireNonNull(name, "name");
        if (name.isBlank()) throw new IllegalArgumentException("name must not be blank");
    }
}

public interface EmployeeRepository {
    java.util.Optional<Employee> findById(long id);
    java.util.List<Employee> findByDepartment(long departmentId);
    Employee save(Employee employee);
}

public enum Status { DRAFT, SUBMITTED, APPROVED, REJECTED }
```

Each `public` top-level type lives in its own file named after it. Access modifiers are `public`, `protected`, package-private (no keyword, the default) and `private`.

### Sealed types and pattern matching (Java 21)

Java's equivalent of a TypeScript discriminated union is a **sealed interface** with records, checked exhaustively by `switch`:

```java
import java.time.Instant;

public sealed interface ApprovalState permits Draft, Submitted, Approved, Rejected {}
record Draft() implements ApprovalState {}
record Submitted(Instant at) implements ApprovalState {}
record Approved(String by, Instant at) implements ApprovalState {}
record Rejected(String by, String reason) implements ApprovalState {}

final class ApprovalStates {
    static String describe(ApprovalState state) {
        return switch (state) {                      // compile error if a permitted type is missing
            case Draft d -> "Draft";
            case Submitted s -> "Submitted at " + s.at();
            case Approved(String by, Instant at) -> "Approved by " + by;   // record pattern
            case Rejected r -> "Rejected: " + r.reason();
        };
    }
}
```

### Collections and streams

```java
import java.math.BigDecimal;
import java.util.*;
import java.util.stream.*;

List<Employee> employees = repository.findByDepartment(7);

Map<Long, List<Employee>> byDepartment = employees.stream()
        .collect(Collectors.groupingBy(Employee::departmentId));

List<String> activeEmails = employees.stream()
        .filter(Employee::active)
        .map(Employee::email)
        .sorted()
        .toList();                                   // unmodifiable list (Java 16+)

record Line(String sku, int qty, BigDecimal unitPrice) {}
BigDecimal orderTotal = lines.stream()
        .map(l -> l.unitPrice().multiply(BigDecimal.valueOf(l.qty())))
        .reduce(BigDecimal.ZERO, BigDecimal::add);

List<String> fixed = List.of("A", "B");             // immutable; add() throws
List<String> growable = new ArrayList<>(fixed);      // mutable copy
```

| JavaScript | Java streams | C# LINQ |
|---|---|---|
| `map` | `map` | `Select` |
| `filter` | `filter` | `Where` |
| `reduce` | `reduce` / `collect` | `Aggregate` / `Sum` |
| `find` | `filter(...).findFirst()` | `FirstOrDefault` |
| `some` / `every` | `anyMatch` / `allMatch` | `Any` / `All` |
| `Object.groupBy` | `Collectors.groupingBy` | `GroupBy` |
| `toSorted` | `sorted` | `OrderBy` |
| `flatMap` | `flatMap` | `SelectMany` |

### `Optional` and null

```java
Optional<Employee> found = repository.findById(id);
String name = found.map(Employee::name).orElse("unknown");
Employee e = found.orElseThrow(() -> new EmployeeNotFoundException(id));
```

Use `Optional` as a **return type** for "may be absent". Do not use it for fields or parameters; there, use annotations (`@Nullable`) or validation instead.

### Exceptions

Java has **checked exceptions** (subclasses of `Exception` but not `RuntimeException`), which a method must declare or catch, and **unchecked** ones (`RuntimeException`), which it need not. Modern frameworks, including Spring, prefer unchecked exceptions for business errors and translate them to HTTP responses in one central handler (Chapter 18).

```java
public class EmployeeNotFoundException extends RuntimeException {
    public EmployeeNotFoundException(long id) { super("Employee " + id + " not found"); }
}

// try-with-resources closes the resource even if an exception is thrown
try (var reader = java.nio.file.Files.newBufferedReader(path)) {
    return reader.lines().filter(l -> !l.isBlank()).count();
} catch (java.io.IOException ex) {
    throw new java.io.UncheckedIOException("Cannot read " + path, ex);   // keep the cause
}
```

### Money, dates and strings

```java
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.*;

new BigDecimal("0.1").add(new BigDecimal("0.2"));          // 0.3 exactly
// new BigDecimal(0.1) would capture the binary double error: always construct from strings
BigDecimal gst = new BigDecimal("1180.00").multiply(new BigDecimal("0.18")).setScale(2, RoundingMode.HALF_UP);
new BigDecimal("1.0").equals(new BigDecimal("1.00"));       // false: equals compares scale too
new BigDecimal("1.0").compareTo(new BigDecimal("1.00"));    // 0: compare values with compareTo

Instant now = Instant.now();                                // a point in time (UTC)
LocalDate postingDate = LocalDate.of(2026, 12, 18);         // a calendar date, no time zone
ZonedDateTime plantTime = now.atZone(ZoneId.of("Asia/Kolkata"));

String a = "APPROVED", b = new String("APPROVED");
boolean same = a.equals(b);                                 // true: compare string contents
boolean ref = a == b;                                       // false: compares references
```

> **Common mistake:** comparing strings or boxed numbers with `==` in Java. `==` compares references for objects. It sometimes appears to work because of string interning and the `Integer` cache (values from −128 to 127), and then fails in production with other values. Always use `equals` (or `Objects.equals` when either side may be null).

### Concurrency in brief

A Java web server handles each request on a thread. Shared mutable state must be thread-safe.

```java
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicLong;

AtomicLong processed = new AtomicLong();                         // safe counter
ConcurrentMap<String, Integer> counts = new ConcurrentHashMap<>();
counts.merge("DEFECT-12", 1, Integer::sum);                      // atomic read-modify-write

// Virtual threads (Java 21): cheap threads for blocking I/O; one per task is fine
try (ExecutorService executor = Executors.newVirtualThreadPerTaskExecutor()) {
    List<Future<String>> results = ids.stream()
            .map(id -> executor.submit(() -> callSlowService(id)))
            .toList();
    for (Future<String> f : results) System.out.println(f.get());
}
```

Chapter 40 covers concurrency in depth, including locks, the Java memory model and C# `async`.

## C# essentials — 🔴 P1

### Project layout and the `dotnet` CLI

```text
Hr.sln
src/Hr.Api/Hr.Api.csproj          # <TargetFramework>net10.0</TargetFramework>, package references
src/Hr.Api/Program.cs             # startup: services, middleware, endpoints
src/Hr.Api/Employees/Employee.cs
tests/Hr.Api.Tests/Hr.Api.Tests.csproj
```

`dotnet build`, `dotnet test`, `dotnet run --project src/Hr.Api` and `dotnet add package <name>` cover daily work.

### Types: records, classes, structs, properties

```csharp
namespace Hr.Employees;

// Record: immutable by default, value-based equality
public record Employee(long Id, string Name, string Email, long DepartmentId, bool Active);

// Class with properties, required and init-only members
public class CreateEmployeeRequest
{
    public required string Name { get; init; }
    public required string Email { get; init; }
    public long DepartmentId { get; init; }
    public long? ManagerId { get; init; }        // nullable value type
}

public interface IEmployeeRepository
{
    Task<Employee?> FindAsync(long id, CancellationToken ct);
    Task<IReadOnlyList<Employee>> ByDepartmentAsync(long departmentId, CancellationToken ct);
}

// Struct: a value type, copied on assignment; use for small immutable values
public readonly record struct Quantity(decimal Value, string Unit);
```

With **nullable reference types** enabled (`<Nullable>enable</Nullable>`, the default in new projects), `string` means "never null" and `string?` means "may be null". The compiler warns when you dereference a possibly null value, much like TypeScript's `strictNullChecks`. Treat these warnings as errors in CI.

### LINQ

```csharp
var byDepartment = employees.GroupBy(e => e.DepartmentId)
                            .ToDictionary(g => g.Key, g => g.ToList());

var activeEmails = employees.Where(e => e.Active)
                            .Select(e => e.Email)
                            .OrderBy(email => email)
                            .ToList();

record Line(string Sku, int Qty, decimal UnitPrice);
decimal orderTotal = lines.Sum(l => l.UnitPrice * l.Qty);     // decimal: exact for money
```

LINQ over an in-memory list runs in your process. The **same syntax** over an Entity Framework Core `IQueryable` is translated to SQL and runs in the database. That is powerful but easy to misuse: calling `.ToList()` too early pulls the whole table into memory (Chapter 19).

### Pattern matching and switch expressions

```csharp
public abstract record ApprovalState;
public sealed record Draft : ApprovalState;
public sealed record Submitted(DateTimeOffset At) : ApprovalState;
public sealed record Approved(string By, DateTimeOffset At) : ApprovalState;
public sealed record Rejected(string By, string Reason) : ApprovalState;

public static string Describe(ApprovalState state) => state switch
{
    Draft => "Draft",
    Submitted s => $"Submitted at {s.At:u}",
    Approved { By: var by } => $"Approved by {by}",            // property pattern
    Rejected r => $"Rejected: {r.Reason}",
    _ => throw new ArgumentOutOfRangeException(nameof(state)),  // C# cannot prove exhaustiveness here
};
```

Unlike Java's sealed interfaces, C# does not prove that a class hierarchy is exhaustively matched, so a discard arm (`_`) is needed. For enums, the compiler warns about missing values.

### `async`/`await` and cancellation

```csharp
public async Task<Employee?> FindAsync(long id, CancellationToken ct)
{
    await using var conn = await _dataSource.OpenConnectionAsync(ct);
    // ... query using conn, passing ct so the query stops if the HTTP request is aborted
    return null;
}
```

C#'s `async`/`await` looks like JavaScript's, with three differences that matter:

1. A `Task` runs on a thread pool, so code after an `await` may continue on a different thread. Shared state needs thread safety.
2. **Never block on async code** with `.Result` or `.Wait()`. In some environments it deadlocks, and everywhere it wastes threads. Use `await` all the way up ("async all the way").
3. Pass a `CancellationToken` through every async call so work stops when the client disconnects or a timeout fires.

### Money, dates and disposal

```csharp
decimal price = 0.1m + 0.2m;                       // 0.3 exactly; the m suffix means decimal
decimal gst = Math.Round(1180.00m * 0.18m, 2, MidpointRounding.AwayFromZero);   // 212.40

var now = DateTimeOffset.UtcNow;                   // instant with offset; prefer over DateTime
var postingDate = new DateOnly(2026, 12, 18);      // calendar date
var ist = TimeZoneInfo.FindSystemTimeZoneById("Asia/Kolkata");
var plantTime = TimeZoneInfo.ConvertTime(now, ist);

using var stream = File.OpenRead(path);            // disposed at the end of the scope
```

`Math.Round` uses banker's rounding (to even) by default. Invoices usually need `MidpointRounding.AwayFromZero`; confirm the rule with finance.

## Python for automation and data — 🟡 P2

In enterprise teams, Python usually appears in scripts, data pipelines, reporting and internal tools rather than in the main transactional applications. Treat it as a professional language: use type hints, virtual environments and tests.

```python
from __future__ import annotations

import csv
from dataclasses import dataclass
from decimal import Decimal
from pathlib import Path


@dataclass(frozen=True)
class StockMovement:
    material: str
    location: str
    qty: Decimal          # positive = receipt, negative = issue


def on_hand(movements: list[StockMovement]) -> dict[tuple[str, str], Decimal]:
    totals: dict[tuple[str, str], Decimal] = {}
    for m in movements:
        key = (m.material, m.location)
        totals[key] = totals.get(key, Decimal("0")) + m.qty
    return totals


def load(path: Path) -> list[StockMovement]:
    with path.open(newline="", encoding="utf-8") as fh:
        return [StockMovement(r["material"], r["location"], Decimal(r["qty"])) for r in csv.DictReader(fh)]


if __name__ == "__main__":
    for (material, location), qty in sorted(on_hand(load(Path("movements.csv"))).items()):
        print(f"{material:10} {location:6} {qty:>10}")
```

**Tooling to know:**

| Need | Tool |
|---|---|
| Isolated environments and dependency locking | `uv` (fast, increasingly standard), `venv` + `pip`, Poetry |
| Type checking | mypy or Pyright on type-hinted code |
| Linting and formatting | Ruff |
| Testing | pytest |
| Data processing | pandas or Polars; openpyxl for Excel files |
| APIs | FastAPI with Pydantic models; Django for full applications |

A minimal FastAPI endpoint, to compare with Express and Spring:

```python
from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, Field

app = FastAPI()

class EmployeeIn(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    email: str = Field(pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
    department_id: int = Field(gt=0)

class EmployeeOut(EmployeeIn):
    id: int

_db: dict[int, EmployeeOut] = {}

@app.post("/employees", status_code=201)
def create_employee(body: EmployeeIn) -> EmployeeOut:
    emp = EmployeeOut(id=len(_db) + 1, **body.model_dump())
    _db[emp.id] = emp
    return emp

@app.get("/employees/{employee_id}")
def get_employee(employee_id: int) -> EmployeeOut:
    if employee_id not in _db:
        raise HTTPException(status_code=404, detail="Employee not found")
    return _db[employee_id]
```

FastAPI validates the request against the Pydantic model, returns `422` with details when it fails, and generates an OpenAPI document automatically, which is the same idea as Zod plus OpenAPI generation in TypeScript.

> **In the enterprise:** Python is often the fastest way to handle a one-off data task: comparing an Excel export from the ERP with a database extract, cleaning master data before a migration, or generating a report. Write these scripts as if someone else will run them next month: clear inputs, validation, logging, and no hard-coded credentials.

## One feature in three languages — 🔴 P1

The same service method, "deactivate an employee unless they still have open approvals", shows how ideas map across languages.

```ts
// TypeScript
export class EmployeeService {
  constructor(private readonly repo: EmployeeRepository, private readonly approvals: ApprovalRepository) {}
  async deactivate(id: number, actor: string): Promise<Employee> {
    const emp = await this.repo.findById(id);
    if (!emp) throw new NotFoundError(`Employee ${id}`);
    if (await this.approvals.countOpenFor(id) > 0) throw new ConflictError('Employee has open approvals');
    return this.repo.save({ ...emp, active: false, updatedBy: actor });
  }
}
```

```java
// Java (Spring)
@Service
public class EmployeeService {
    private final EmployeeRepository repo;
    private final ApprovalRepository approvals;

    public EmployeeService(EmployeeRepository repo, ApprovalRepository approvals) {   // constructor injection
        this.repo = repo;
        this.approvals = approvals;
    }

    @Transactional
    public Employee deactivate(long id, String actor) {
        Employee emp = repo.findById(id).orElseThrow(() -> new EmployeeNotFoundException(id));
        if (approvals.countOpenFor(id) > 0) throw new ConflictException("Employee has open approvals");
        return repo.save(emp.withActive(false).withUpdatedBy(actor));
    }
}
```

```csharp
// C# (ASP.NET Core)
public sealed class EmployeeService(IEmployeeRepository repo, IApprovalRepository approvals)   // primary constructor
{
    public async Task<Employee> DeactivateAsync(long id, string actor, CancellationToken ct)
    {
        var emp = await repo.FindAsync(id, ct) ?? throw new NotFoundException($"Employee {id}");
        if (await approvals.CountOpenForAsync(id, ct) > 0) throw new ConflictException("Employee has open approvals");
        return await repo.SaveAsync(emp with { Active = false, UpdatedBy = actor }, ct);
    }
}
```

The structure is identical: dependencies injected through the constructor, an existence check that maps to 404, a business rule that maps to 409, and an immutable update. Only the syntax and conventions differ. In the Java version, `withActive` and `withUpdatedBy` are small "wither" methods you add to the record, since Java records have no built-in `with` expression.

> **Professional note:** none of the three versions is fully safe under concurrency. Two requests could pass the "no open approvals" check while a third creates an approval in between. Whether that matters is a business question; if it does, the check and the update need a transaction with the right isolation or a lock (Chapter 24).

## Reading an unfamiliar Java or C# codebase — 🔴 P1

A practical order for your first hours with a new service:

1. **Build file** (`pom.xml`, `build.gradle`, `.csproj`): language version, framework version, key libraries (database driver, ORM, security, messaging).
2. **Entry point and configuration**: the `@SpringBootApplication` class and `application.yml`, or `Program.cs` and `appsettings.json`. Look for profiles or environments, connection strings and feature flags.
3. **Dependency injection setup**: `@Configuration` classes and component scanning in Spring; `builder.Services.Add…` calls in .NET. This tells you which implementation is used for each interface.
4. **One request end to end**: pick an endpoint, follow controller → service → repository → database, then back.
5. **Cross-cutting concerns**: security configuration, exception handlers, logging, transaction boundaries.
6. **Tests**: they show how the authors expected the code to be used.

Use the IDE's "go to implementation", "find usages" and call-hierarchy features rather than text search: they understand types and DI. IntelliJ IDEA is standard for Java; Visual Studio and Rider for C#; VS Code works for both with extensions.

## Common mistakes when crossing languages — 🔴 P1

> **Common mistake:** using `double` or `float` for money in Java or C#. Use `BigDecimal` (constructed from strings) or `decimal`.

> **Common mistake:** assuming single-threaded behaviour. A Java or C# singleton service is shared by all concurrent requests. A mutable field in it, such as a `HashMap` cache or a counter, is a race condition. Keep services stateless, or use thread-safe types.

> **Common mistake:** blocking threads. In C#, `.Result` and `.Wait()` on tasks; in Java with reactive frameworks (WebFlux), blocking database calls inside reactive pipelines. Both starve the thread pool under load.

> **Common mistake:** catching and swallowing exceptions (`catch (Exception e) {}`), or logging them without the original exception as the cause. Always keep the cause chain; it is the most useful part of a stack trace.

> **Common mistake:** Python mutable default arguments: `def add(item, items=[])` shares one list across all calls. Use `items=None`, then `items = items or []` inside.

## Explain it

**30 seconds:** "My strongest languages are TypeScript and Python, and I read and write Java and C# comfortably because the concepts map directly. Records and sealed types map to TypeScript object types and discriminated unions, streams and LINQ map to array methods, and constructor injection is the same pattern in Spring, ASP.NET Core and NestJS. The differences I watch are real multithreading, exact decimal types for money, nominal typing, and each language's approach to null and exceptions."

## Discussion questions

- *What is the difference between Java generics and C# generics?* → Java erases type arguments at runtime, so `List<String>` and `List<Integer>` are the same class at runtime and you cannot write `new T()`. C# keeps them (reified generics), so `typeof(T)` works and value-type generics avoid boxing.
- *Why are records useful for DTOs?* → They are immutable, concise, and have value-based equality, which suits data that crosses boundaries.
- *What does `@Transactional` (or a C# transaction scope) guarantee, and what does it not?* → Atomicity of the database work inside the method on one connection; it does not cover HTTP calls, message publishing or other systems (Chapter 20 covers the outbox pattern).
- *When would you choose Python over Java for a new service?* → For data-heavy, ML-adjacent or scripting-style services and fast prototypes, especially when the team knows Python. For high-throughput, long-lived core services in a Java organisation, Java's tooling and runtime usually win. Team skills and the operational standard matter more than raw language features.

## Revision notes

- Java and C# are statically, nominally typed, compiled to bytecode with JIT and GC, and genuinely multi-threaded; Python is dynamic with optional hints.
- Java: records, sealed interfaces with pattern-matching `switch`, streams, `Optional` for return values, checked vs unchecked exceptions, `BigDecimal` from strings, `java.time`, `equals` not `==`.
- C#: records, properties, nullable reference types, LINQ, `async`/`await` with `CancellationToken`, `decimal`, `DateTimeOffset`, `using` for disposal, never `.Result`.
- Python: type hints, dataclasses, `Decimal`, `uv`/venv, Ruff, pytest, FastAPI with Pydantic.
- Read a codebase from build file → configuration → DI → one request end to end → cross-cutting concerns → tests.

## Exercises

1. **[Concept, Easy]** A Java method checks `if (order.getStatus() == "APPROVED")` and works in tests but fails in production. Explain why, fix it, and state whether the same code would be a bug in C#.
2. **[Build, Easy]** Write a Java record `Money(BigDecimal amount, String currency)` with `plus(Money)` that rejects different currencies, normalises the scale to two decimal places, and compares equal regardless of how the amount was written (`"10.0"` versus `"10.00"`).
3. **[Build, Medium]** Port the purchase-requisition state machine from Chapter 6 (Exercise 3) to Java 21 with a sealed interface, records and an exhaustive `switch`.
4. **[Build, Medium]** In C#, given `record Movement(string Material, string Location, decimal Qty, DateOnly Date)`, write LINQ queries for: on-hand quantity per material and location; the top five materials by total issued quantity (negative movements) in the last 30 days.
5. **[Build, Medium]** Write a Python script that reads `employees.csv` (columns `name,email,department_id`), validates each row, prints errors with line numbers, and writes valid rows to `employees.json`. Use type hints and no third-party packages.
6. **[Debug, Medium]** This Spring service counts API calls per client. Under load the counts are wrong and occasionally the application hangs at 100% CPU. Explain both symptoms and fix the code.
   ```java
   @Service
   public class UsageCounter {
       private final Map<String, Integer> counts = new HashMap<>();
       public void record(String clientId) {
           Integer c = counts.get(clientId);
           counts.put(clientId, c == null ? 1 : c + 1);
       }
   }
   ```
7. **[Concept, Medium]** Compare how a "material not found" business error should flow through a service layer in Java (Spring), C# (ASP.NET Core) and TypeScript (Express), ending in an HTTP response. Where is the error raised, where is it translated, and why?

<!-- SOLUTIONS -->

### Exercise 1 — String comparison with `==`

In Java, `==` on objects compares **references**. String literals are interned, so in a test where both sides are literals, `==` happens to be true. In production the status comes from a database, JSON or user input as a new `String` object, so `==` is false even when the text is identical.

```java
if ("APPROVED".equals(order.getStatus())) { ... }          // literal first: no NullPointerException if status is null
// Better: model the status as an enum and compare enums (== is correct and safe for enums)
if (order.getStatus() == Status.APPROVED) { ... }
```

In C#, `==` on `string` is overloaded to compare **values**, so the same code would work. C# still has reference-equality traps with `object` variables and with classes that do not override equality.

### Exercise 2 — Money record

```java
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.Objects;

public record Money(BigDecimal amount, String currency) {
    public Money {
        Objects.requireNonNull(amount, "amount");
        Objects.requireNonNull(currency, "currency");
        amount = amount.setScale(2, RoundingMode.HALF_UP);   // normalise: 10.0 and 10.00 become 10.00
    }
    public static Money of(String amount, String currency) { return new Money(new BigDecimal(amount), currency); }
    public Money plus(Money other) {
        if (!currency.equals(other.currency)) {
            throw new IllegalArgumentException("Currency mismatch: " + currency + " vs " + other.currency);
        }
        return new Money(amount.add(other.amount), currency);
    }
}

// Money.of("10.0", "INR").equals(Money.of("10.00", "INR"))  -> true, because both are stored with scale 2
```

Normalising the scale in the compact constructor makes the generated `equals` and `hashCode` behave like value equality. Without it, `BigDecimal.equals` would treat `10.0` and `10.00` as different. Rounding on construction is a business decision: amounts with more than two decimals are rounded half-up, which must match finance's rules.

### Exercise 3 — Requisition state machine in Java 21

```java
import java.time.Instant;
import java.util.List;

public final class Requisitions {
    public sealed interface Requisition permits Draft, Submitted, Approved, Rejected {
        String id();
        List<String> items();
    }
    public record Draft(String id, List<String> items) implements Requisition {}
    public record Submitted(String id, List<String> items, Instant submittedAt) implements Requisition {}
    public record Approved(String id, List<String> items, Instant submittedAt, String approvedBy, Instant approvedAt) implements Requisition {}
    public record Rejected(String id, List<String> items, Instant submittedAt, String rejectedBy, String reason) implements Requisition {}

    public sealed interface Action permits Submit, Approve, Reject {}
    public record Submit() implements Action {}
    public record Approve(String by) implements Action {}
    public record Reject(String by, String reason) implements Action {}

    public static Requisition transition(Requisition req, Action action, Instant now) {
        return switch (req) {
            case Draft d when action instanceof Submit -> {
                if (d.items().isEmpty()) throw new IllegalStateException("Cannot submit an empty requisition");
                yield new Submitted(d.id(), d.items(), now);
            }
            case Submitted s when action instanceof Approve(String by) ->
                    new Approved(s.id(), s.items(), s.submittedAt(), by, now);
            case Submitted s when action instanceof Reject(String by, String reason) ->
                    new Rejected(s.id(), s.items(), s.submittedAt(), by, reason);
            case Draft d -> throw notAllowed(action, "draft");
            case Submitted s -> throw notAllowed(action, "submitted");
            case Approved a -> throw notAllowed(action, "approved");
            case Rejected r -> throw notAllowed(action, "rejected");
        };
    }

    private static IllegalStateException notAllowed(Action action, String state) {
        return new IllegalStateException(action.getClass().getSimpleName() + " is not allowed in state " + state);
    }
}
```

Guarded patterns (`case … when …`) express the allowed transitions. The unguarded cases at the end make the `switch` exhaustive, so the compiler rejects the code if a new state is added to the sealed interface without handling it.

### Exercise 4 — LINQ over stock movements

```csharp
public record Movement(string Material, string Location, decimal Qty, DateOnly Date);

var onHand = movements
    .GroupBy(m => (m.Material, m.Location))
    .Select(g => new { g.Key.Material, g.Key.Location, Qty = g.Sum(m => m.Qty) })
    .OrderBy(x => x.Material).ThenBy(x => x.Location)
    .ToList();

var since = DateOnly.FromDateTime(DateTime.UtcNow).AddDays(-30);
var topIssued = movements
    .Where(m => m.Qty < 0 && m.Date >= since)
    .GroupBy(m => m.Material)
    .Select(g => new { Material = g.Key, Issued = -g.Sum(m => m.Qty) })
    .OrderByDescending(x => x.Issued)
    .Take(5)
    .ToList();
```

Grouping by a tuple key `(m.Material, m.Location)` works because value tuples have value equality. Over an EF Core `IQueryable`, the same queries translate to SQL `GROUP BY`, which is where they belong for large tables. The "last 30 days" boundary should use the plant's business date, not the server's UTC date, if the two can differ (see Chapter 4's notes on dates).

### Exercise 5 — CSV validation script

```python
from __future__ import annotations

import csv
import json
import re
import sys
from pathlib import Path

EMAIL = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


def validate(row: dict[str, str]) -> list[str]:
    errors: list[str] = []
    name = (row.get("name") or "").strip()
    email = (row.get("email") or "").strip()
    dept = (row.get("department_id") or "").strip()
    if not name:
        errors.append("name is required")
    if not EMAIL.match(email):
        errors.append(f"invalid email {email!r}")
    if not dept.isdigit() or int(dept) <= 0:
        errors.append(f"department_id must be a positive integer, got {dept!r}")
    return errors


def main(src: Path, dest: Path) -> int:
    valid: list[dict[str, object]] = []
    error_count = 0
    with src.open(newline="", encoding="utf-8-sig") as fh:          # utf-8-sig strips an Excel BOM
        reader = csv.DictReader(fh)
        for line_no, row in enumerate(reader, start=2):              # line 1 is the header
            errors = validate(row)
            if errors:
                error_count += 1
                print(f"{src}:{line_no}: " + "; ".join(errors), file=sys.stderr)
            else:
                valid.append({"name": row["name"].strip(), "email": row["email"].strip().lower(),
                              "department_id": int(row["department_id"])})
    dest.write_text(json.dumps(valid, indent=2), encoding="utf-8")
    print(f"{len(valid)} valid rows written to {dest}; {error_count} rows rejected")
    return 1 if error_count else 0


if __name__ == "__main__":
    sys.exit(main(Path(sys.argv[1]), Path(sys.argv[2])))
```

Details worth noticing: `utf-8-sig` handles files saved from Excel; line numbers account for the header; errors go to standard error and the exit code is non-zero when rows were rejected, so the script can be used in automated jobs.

### Exercise 6 — Unsafe `HashMap` in a singleton

Two problems:

1. **Lost updates.** `get` followed by `put` is a check-then-act sequence. Two threads can read the same count and both write `c + 1`, losing one increment.
2. **Hang at 100% CPU.** `HashMap` is not thread-safe. Concurrent `put` calls during a resize can corrupt its internal structure. In older Java versions this could create a cycle in a bucket's linked list, so a later `get` loops forever. Newer versions changed the resize algorithm, but concurrent modification still corrupts the map and loses entries.

```java
@Service
public class UsageCounter {
    private final ConcurrentHashMap<String, LongAdder> counts = new ConcurrentHashMap<>();

    public void record(String clientId) {
        counts.computeIfAbsent(clientId, k -> new LongAdder()).increment();   // atomic, low contention
    }
    public long count(String clientId) {
        LongAdder a = counts.get(clientId);
        return a == null ? 0 : a.sum();
    }
}
```

`LongAdder` is designed for counters updated by many threads. Also note that this state lives in one JVM: with several application instances behind a load balancer, each has its own counts. Shared counters belong in Redis or the database (Chapter 23).

### Exercise 7 — Business errors across three stacks

| Step | Java (Spring) | C# (ASP.NET Core) | TypeScript (Express) |
|---|---|---|---|
| Raised in | Service: `throw new MaterialNotFoundException(id)` (unchecked) | Service: `throw new NotFoundException(...)`, or return a result type | Service: `throw new NotFoundError(...)`, or return a `Result` |
| Translated by | `@RestControllerAdvice` with `@ExceptionHandler`, returning `ProblemDetail` (RFC 9457) | Exception-handling middleware with `IProblemDetailsService`, or `Results.Problem` from a result | Central error-handling middleware `(err, req, res, next)` mapping error classes to status codes |
| HTTP response | `404` with a problem-details JSON body | `404` with a problem-details JSON body | `404` with a consistent JSON error body |

The principle is the same everywhere: services express **business meaning** ("not found", "conflict", "not allowed") without knowing about HTTP, and **one central place** translates errors to HTTP. This keeps controllers thin, makes error responses consistent, and means the service can be reused from a message consumer or a batch job where HTTP does not exist.
