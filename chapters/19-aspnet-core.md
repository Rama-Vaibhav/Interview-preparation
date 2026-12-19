# ASP.NET Core: Enterprise .NET Backends

> **Chapter goal:** be productive in an ASP.NET Core codebase in your first week. That means understanding the host, dependency injection, configuration and the middleware pipeline. It means building a REST feature with validation, Entity Framework Core, transactions, JWT security and Problem Details errors. And it means avoiding the classic .NET traps: captive dependencies, a shared `DbContext`, blocking on async code and retried writes. The chapter builds the same goods-issue feature as Chapters 16 to 18, so you can compare four stacks feature by feature.

## Why ASP.NET Core matters — 🔴 P1

.NET is the other large enterprise backend platform beside Java. It is common in the internal IT of manufacturing and engineering companies, often alongside SQL Server, Microsoft 365 and Microsoft Entra ID. Typical systems are plant portals, approval workflows, reporting services, and integrations with ERP, quality and shop-floor systems. Whether Solar uses it is not known: Chapter 1 found no public evidence either way. If your team uses .NET, this chapter makes you productive. If it does not, you will still meet .NET systems at integration boundaries, and every concept here maps onto Spring Boot (Chapter 18) and NestJS (Chapter 17).

Four names cause most of the confusion:

| Name | What it is | Status in 2026 |
|---|---|---|
| .NET Framework 4.x | The original, Windows-only runtime. Web apps use ASP.NET on `System.Web`: Web Forms, MVC 5, Web API 2. Services often use WCF; data access uses Entity Framework 6 or ADO.NET | Version 4.8.1 is the last. It gets security fixes as part of Windows but no new features. Still common in older enterprise systems |
| .NET (called .NET Core up to version 3.1) | The cross-platform, open-source runtime. A new major version ships every November | Where all new development happens |
| ASP.NET Core | The web framework of modern .NET: the Kestrel server, middleware, MVC controllers, minimal APIs, Razor Pages, Blazor and SignalR | Ships with each .NET release |
| Entity Framework Core | The object-relational mapper (ORM) of modern .NET. A rewrite, not a new version of EF6 | Versioned with .NET: EF Core 10 goes with .NET 10 |

Even-numbered releases have long-term support (LTS, three years of patches). Odd-numbered releases have standard-term support (STS, two years). Microsoft ships a servicing release every month, usually on Patch Tuesday, the second Tuesday of the month.

| Release | Type | Released | Support ends | What you will notice |
|---|---|---|---|---|
| .NET Core 3.1 | LTS | December 2019 | December 2022 | `Startup.cs` with `ConfigureServices` and `Configure`. Still found in old services |
| .NET 6 | LTS | November 2021 | November 2024 | The minimal hosting model: everything in `Program.cs` |
| .NET 8 | LTS | November 2023 | 10 November 2026 | Keyed services, `TimeProvider`, `IExceptionHandler`. Out of support since last month, yet many production systems still run it |
| .NET 9 | STS | November 2024 | 10 November 2026 | Built-in OpenAPI document generation, `Guid.CreateVersion7` |
| .NET 10 | LTS | November 2025 | 14 November 2028 | C# 14, validation for minimal APIs, OpenAPI 3.1 documents. This chapter's code runs on 10.0.16 |
| .NET 11 | STS | November 2026 | 14 November 2028 | The newest release; 11.0.1 shipped on 8 December 2026 |

> **Professional note:** on day one, open each `.csproj` and read `<TargetFramework>`. `net48` means .NET Framework; `net8.0` or `net10.0` means modern .NET. Then look for three files: `global.json` (pins the SDK), `Directory.Build.props` (settings shared by every project) and `Directory.Packages.props` (central package versions). Run `dotnet --info`. A `Global.asax`, a `packages.config`, or a `web.config` with a `<system.web>` section means .NET Framework; the section on legacy .NET explains what that implies.

> **Note:** every listing in this chapter comes from one solution, built with the .NET 10.0.405 SDK on runtime 10.0.16, with warnings treated as errors. Its 29 xUnit v3 tests pass. Twenty-three run anywhere: unit tests, and API tests against an in-memory SQLite database. The other six need PostgreSQL; they and the migration were run against PostgreSQL 19 (PGlite 0.6.3) through the Npgsql driver. Every error body, log line and SQL statement shown is real output from that solution. Only the container section was not run, because no Docker daemon was available.

## How a request flows through ASP.NET Core — 🔴 P1

```mermaid
flowchart TB
    C["Client<br/>Authorization: Bearer token"] --> K["Kestrel web server<br/>async I/O on the thread pool"]
    K --> R["Routing, added first by WebApplication<br/>selects the endpoint and its metadata"]
    R --> E["UseExceptionHandler<br/>exception → Problem Details"]
    E --> SC["UseStatusCodePages<br/>bodies for empty 4xx responses"]
    SC --> CO["UseCors<br/>answers preflight requests"]
    CO --> AN["UseAuthentication<br/>validates the JWT → HttpContext.User"]
    AN --> AZ["UseAuthorization<br/>the endpoint's policies: 401 or 403"]
    AZ --> EP["Controller action endpoint"]
    EP --> MB["Model binding and validation<br/>[ApiController] → automatic 400"]
    MB --> A["Action method"]
    A --> S["InventoryService (scoped)"]
    S --> DB["InventoryDbContext (scoped)<br/>change tracker → SQL"]
    DB --> NP["Npgsql connection pool"]
    NP --> PG[("PostgreSQL")]
```

Three points explain most of the surprises later in this chapter:

- **The pipeline is code, and its order is behaviour.** Each `app.UseX()` call adds middleware that wraps everything registered after it. The exception handler goes first so that it catches everything. CORS goes before authentication, because a browser's preflight request carries no token. Authentication goes before authorization.
- **Authorization runs before the controller binds and validates the request.** A caller without the permission gets 403 even when the body is invalid. In the Spring service of Chapter 18, validation ran first and the same request got 400. The test `ChecksThePermissionBeforeValidatingTheBody` proves the .NET order.
- **Requests do not own threads.** While a request awaits the database, its thread returns to the pool and serves other requests. That is why every I/O call is `async`, and why blocking on a task with `.Result` or `.Wait()` is so damaging under load (see "Production readiness").

## The host, dependency injection and configuration — 🔴 P1

`WebApplication.CreateBuilder(args)` creates the **host**. The host provides configuration from files, environment variables and the command line, plus logging and the dependency injection (DI) container. You register services on `builder.Services` and call `builder.Build()`. Then you add middleware and endpoints to the resulting `app`, and `app.Run()` starts Kestrel and the hosted background services. Here is the whole start-up of the inventory service; the rest of the chapter explains each block.

```csharp
// Inventory.Api/Program.cs
using Inventory.Api;
using Inventory.Api.Data;
using Inventory.Api.Errors;
using Inventory.Api.Features.Stock;
using Inventory.Api.Security;
using Inventory.Api.Suppliers;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Diagnostics.HealthChecks;
using Microsoft.EntityFrameworkCore;

var builder = WebApplication.CreateBuilder(args);

// Data: one DbContext per request (scoped), PostgreSQL with snake_case names
builder.Services.AddDbContext<InventoryDbContext>(options => options
    .UseNpgsql(builder.Configuration.GetConnectionString("Inventory"))
    .UseSnakeCaseNamingConvention());

builder.Services.AddSingleton(TimeProvider.System);
builder.Services.AddScoped<InventoryService>();
builder.Services.AddControllers();

// Settings: bound from the "Inventory" section; invalid values stop the app at start-up
builder.Services.AddOptions<InventoryOptions>()
    .BindConfiguration(InventoryOptions.Section)
    .ValidateDataAnnotations()
    .ValidateOnStart();
builder.Services.AddHostedService<LowStockMonitor>();
builder.Services.AddSupplierClient(builder.Configuration);

// Errors: RFC 9457 Problem Details for everything, including unhandled exceptions
builder.Services.AddProblemDetails();
builder.Services.AddExceptionHandler<DomainExceptionHandler>();

// Authentication: validate bearer tokens from the identity provider.
// Authority and ValidAudiences come from the "Authentication:Schemes:Bearer" section.
builder.Services.AddAuthentication(JwtBearerDefaults.AuthenticationScheme)
    .AddJwtBearer(options => options.MapInboundClaims = false); // keep "sub", "permissions" as-is

// Authorization: one policy per permission, and deny by default
builder.Services.AddAuthorizationBuilder()
    .AddPolicy(Permissions.InventoryRead,
               p => p.RequireClaim("permissions", Permissions.InventoryRead))
    .AddPolicy(Permissions.InventoryIssue,
               p => p.RequireClaim("permissions", Permissions.InventoryIssue))
    .SetFallbackPolicy(new AuthorizationPolicyBuilder().RequireAuthenticatedUser().Build());

// CORS: only the portal's origin may call this API from a browser
builder.Services.AddCors(options => options.AddPolicy("portal", policy => policy
    .WithOrigins(builder.Configuration.GetSection("Cors:AllowedOrigins").Get<string[]>() ?? [])
    .WithMethods("GET", "POST")
    .WithHeaders("Authorization", "Content-Type")));

builder.Services.AddHealthChecks()
    .AddDbContextCheck<InventoryDbContext>("database", tags: ["ready"]);
builder.Services.AddOpenApi();

var app = builder.Build();

app.UseExceptionHandler();                // IExceptionHandler, then Problem Details
app.UseStatusCodePages();                 // Problem Details for empty 4xx responses
app.UseCors("portal");                    // before authentication: preflights carry no token
app.UseAuthentication();
app.UseAuthorization();

app.MapControllers();
app.MapHealthChecks("/health/live", new HealthCheckOptions
{
    Predicate = _ => false,                         // the process is up: no dependencies checked
}).AllowAnonymous();
app.MapHealthChecks("/health/ready", new HealthCheckOptions
{
    Predicate = check => check.Tags.Contains("ready"),  // ready for traffic: the database answers
}).AllowAnonymous();
app.MapOpenApi().AllowAnonymous();        // /openapi/v1.json

app.Run();

public partial class Program;             // lets WebApplicationFactory<Program> find the app
```

### Service lifetimes

| Lifetime | Registered with | One instance per | Use for | In this service |
|---|---|---|---|---|
| Singleton | `AddSingleton`, `AddHostedService` | Application | Stateless or thread-safe shared objects: clocks, caches, options, `IHttpClientFactory` | `TimeProvider`, `LowStockMonitor` |
| Scoped | `AddScoped`, `AddDbContext` | Scope; each HTTP request is one scope | Per-request state: the `DbContext`, units of work, the current user | `InventoryDbContext`, `InventoryService` |
| Transient | `AddTransient` | Every injection | Lightweight, stateless helpers | — |

**Rules for injection:**

- **Use constructor injection.** C# 12 primary constructors make it short. `public class InventoryService(InventoryDbContext db, TimeProvider clock)` declares both dependencies, and a unit test can call the constructor directly.
- **Keep singletons stateless or thread-safe.** One instance serves every request at the same time, exactly as in Spring.
- **A service may only depend on services that live at least as long as it does.** A singleton that takes a scoped service keeps the first instance it receives for the life of the application. This is called a **captive dependency**.

> **Production failure:** a developer caches reference data in a singleton `StockCache` that takes `InventoryDbContext` in its constructor. In the Development environment the application refuses to start, with the error below. In Production the same code started without complaint, and the book's check showed two request scopes receiving the *same* `DbContext` instance. From then on every request shares one context that is not thread-safe and whose change tracker never empties. The symptoms are intermittent "second operation" errors, stale data and rising memory. Only the Development environment switches this check on (`ValidateScopes` and `ValidateOnBuild`), which is why this chapter's test factory switches it on too. Exercise 4 fixes the cache.

```text
System.AggregateException: Some services are not able to be constructed (Error while validating
the service descriptor 'ServiceType: Inventory.Api.Tests.StockCache Lifetime: Singleton
ImplementationType: Inventory.Api.Tests.StockCache': Cannot consume scoped service
'Inventory.Api.Data.InventoryDbContext' from singleton 'Inventory.Api.Tests.StockCache'.)
```

**Several implementations of one interface.** Register each one, and the container injects them all as `IEnumerable<T>`. This is the strategy pattern with the container doing the registration, like the `List` injection in Chapter 18. When one consumer needs one particular implementation, use a **keyed service** (.NET 8 and later):

```csharp
public interface INotificationSender
{
    string Channel { get; }                              // "email", "sms", "teams"
    Task SendAsync(string recipient, string message, CancellationToken ct);
}

public sealed class Notifier(IEnumerable<INotificationSender> senders)   // every implementation
{
    private readonly Dictionary<string, INotificationSender> _byChannel =
        senders.ToDictionary(s => s.Channel);

    public Task NotifyAsync(string channel, string recipient, string message,
                            CancellationToken ct) =>
        _byChannel.TryGetValue(channel, out var sender)
            ? sender.SendAsync(recipient, message, ct)
            : throw new ArgumentException($"Unknown channel: {channel}", nameof(channel));
}

public sealed class ShiftAlerts([FromKeyedServices("sms")] INotificationSender sms)
{
    public Task AlertAsync(string supervisor, string text, CancellationToken ct) =>
        sms.SendAsync(supervisor, text, ct);
}

// Program.cs
builder.Services.AddSingleton<INotificationSender, EmailSender>();
builder.Services.AddSingleton<INotificationSender, SmsSender>();
builder.Services.AddKeyedSingleton<INotificationSender, SmsSender>("sms");
builder.Services.AddSingleton<Notifier>();
builder.Services.AddSingleton<ShiftAlerts>();
```

Keyed registrations are separate from the others: in the book's check, `IEnumerable<INotificationSender>` contained the two plain registrations and not the keyed one. Adding a Teams channel later means adding one class and one registration; `Notifier` does not change.

### Options: typed, validated settings

Group your own settings into a class and bind it to a configuration section, instead of reading `builder.Configuration["..."]` strings throughout the code:

```csharp
// Inventory.Api/InventoryOptions.cs
using System.ComponentModel.DataAnnotations;

namespace Inventory.Api;

// Settings from the "Inventory" configuration section, validated when the app starts
public sealed class InventoryOptions
{
    public const string Section = "Inventory";

    [Range(0, 1_000_000)]
    public int LowStockThreshold { get; set; } = 5;

    [Range(typeof(TimeSpan), "00:01:00", "1.00:00:00")]
    public TimeSpan LowStockCheckInterval { get; set; } = TimeSpan.FromMinutes(15);
}
```

`Program.cs` binds it with `AddOptions<InventoryOptions>().BindConfiguration("Inventory").ValidateDataAnnotations().ValidateOnStart()`, and consumers inject `IOptions<InventoryOptions>`. Configuration values are strings, and the binder converts them: `"00:15:00"` becomes a 15-minute `TimeSpan`. `ValidateOnStart` makes a bad value stop the application at start-up instead of failing on first use. With `Inventory:LowStockThreshold` set to `-1`, the host refused to start:

```text
Microsoft.Extensions.Options.OptionsValidationException: DataAnnotation validation failed for
'InventoryOptions' members: 'LowStockThreshold' with the error: 'The field LowStockThreshold
must be between 0 and 1000000.'.
```

| Inject | Lifetime | Picks up changes to configuration files? | Use in |
|---|---|---|---|
| `IOptions<T>` | Singleton | No: read once | Most code |
| `IOptionsSnapshot<T>` | Scoped | Yes, once per request | Scoped services that must see reloaded values |
| `IOptionsMonitor<T>` | Singleton | Yes, with change notifications | Singletons and background services that must see reloaded values |

### Configuration sources and environments

ASP.NET Core reads configuration from several sources. When a key appears in more than one, the later source wins:

| Order | Source | Example |
|---|---|---|
| 1 (lowest) | `appsettings.json` | Defaults for every environment |
| 2 | `appsettings.{Environment}.json` | `appsettings.Development.json` for local settings |
| 3 | User secrets, in Development only | `dotnet user-secrets set "ConnectionStrings:Inventory" "Host=…"` |
| 4 | Environment variables; `__` separates sections | `ConnectionStrings__Inventory=Host=db;…` set by the container platform |
| 5 (highest) | Command-line arguments | `--Inventory:LowStockThreshold=10` |

The environment comes from the `ASPNETCORE_ENVIRONMENT` variable (or `DOTNET_ENVIRONMENT`) and is `Production` when neither is set. Use environments for genuine differences such as a local database or verbose logging, never to switch business behaviour.

> **Security:** secrets never go into `appsettings.json` in Git. User secrets are for your own machine: they live in your user profile, outside the repository, unencrypted. In production, the platform supplies secrets as environment variables or from a secret store such as Azure Key Vault, AWS Secrets Manager or HashiCorp Vault. This chapter's connection string has no password, and the test suite needs none.

## Building the goods-issue feature — 🔴 P1

The service exposes the same two operations as in Chapters 16 to 18: `GET /api/plants/{plant}/stock` lists stock a page at a time, and `POST /api/goods-issues` takes material out of stock and records a movement. The solution is organised by feature (a vertical slice) rather than by technical layer:

```text
global.json                        pins the SDK and the test runner
Inventory.Api/
  Inventory.Api.csproj
  Program.cs                       host, services, middleware, endpoints
  InventoryOptions.cs              typed settings
  appsettings.json
  Domain/                          Stock, StockMovement, exceptions: no framework code
  Data/InventoryDbContext.cs       EF Core mapping
  Data/Migrations/                 generated by dotnet ef
  Features/Stock/                  DTOs, service, controller, background monitor
  Errors/DomainExceptionHandler.cs exceptions → Problem Details
  Security/Permissions.cs
  Suppliers/SupplierClient.cs      typed HTTP client with resilience
Inventory.Api.Tests/               xUnit v3 tests
```

### Step 1: the project files

```jsonc
// global.json
{
  "sdk": {
    "version": "10.0.405",
    "rollForward": "latestFeature"
  },
  "test": {
    "runner": "Microsoft.Testing.Platform"
  }
}
```

`global.json` pins the SDK feature band, so every developer and the CI server build with the same SDK; `rollForward` allows newer patches. Its `test` section opts `dotnet test` into the Microsoft Testing Platform, which the testing section explains.

```xml
<!-- Inventory.Api/Inventory.Api.csproj -->
<Project Sdk="Microsoft.NET.Sdk.Web">

  <PropertyGroup>
    <TargetFramework>net10.0</TargetFramework>
    <Nullable>enable</Nullable>
    <ImplicitUsings>enable</ImplicitUsings>
    <TreatWarningsAsErrors>true</TreatWarningsAsErrors>
  </PropertyGroup>

  <ItemGroup>
    <PackageReference Include="Microsoft.AspNetCore.Authentication.JwtBearer" Version="10.0.16" />
    <PackageReference Include="Microsoft.AspNetCore.OpenApi" Version="10.0.16" />
    <PackageReference Include="Npgsql.EntityFrameworkCore.PostgreSQL" Version="10.0.4" />
    <PackageReference Include="EFCore.NamingConventions" Version="10.0.1" />
    <PackageReference Include="Microsoft.Extensions.Diagnostics.HealthChecks.EntityFrameworkCore"
                      Version="10.0.16" />
    <PackageReference Include="Microsoft.Extensions.Http.Resilience" Version="11.1.0" />
    <PackageReference Include="Microsoft.EntityFrameworkCore.Design" Version="10.0.16"
                      PrivateAssets="all" />
    <!-- Lifts a vulnerable transitive dependency (JwtBearer → IdentityModel → 10.0.2)
         to the patched version; see advisory GHSA-jhxf-6qff-p2jg.
         Remove when the parent packages depend on it. -->
    <PackageReference Include="Microsoft.Bcl.Cryptography" Version="10.0.16" />
  </ItemGroup>

</Project>
```

Three settings deserve attention. `Nullable` turns on nullable reference types, so the compiler warns when a `string` that might be `null` is used without a check. `TreatWarningsAsErrors` turns those warnings into build failures. `PrivateAssets="all"` keeps the design-time EF package out of anything that depends on this project.

> **Production failure:** the first build of this project failed with warning NU1903, which `TreatWarningsAsErrors` turned into an error: a package had a known high-severity vulnerability (advisory GHSA-jhxf-6qff-p2jg, a denial of service). The project never referenced that package. `dotnet nuget why Inventory.Api Microsoft.Bcl.Cryptography` showed the path: `JwtBearer 10.0.16 → Microsoft.IdentityModel 8.19.2 → Microsoft.Bcl.Cryptography 10.0.2`. The fix was a direct reference to the patched version, with a comment saying when to remove it. The same advisory covered the .NET runtime itself (10.0.0 to 10.0.15), so patching packages was not enough: the servers and container images also had to move to runtime 10.0.16. NuGet's audit checks transitive packages too; keep it on, and treat its warnings as build failures.

### Step 2: the domain

```csharp
// Inventory.Api/Domain/Stock.cs
namespace Inventory.Api.Domain;

public class Stock
{
    public long Id { get; private set; }
    public string MaterialId { get; private set; } = null!;
    public string PlantCode { get; private set; } = null!;
    public int QtyOnHand { get; private set; }
    public long Version { get; private set; }        // concurrency token, checked on every UPDATE

    private Stock() { }                              // for EF Core

    public Stock(string materialId, string plantCode, int qtyOnHand)
    {
        MaterialId = materialId;
        PlantCode = plantCode;
        QtyOnHand = qtyOnHand;
    }

    // The business rule lives with the data it protects: stock never goes negative.
    public void Issue(int quantity)
    {
        if (quantity <= 0)
            throw new ArgumentOutOfRangeException(nameof(quantity), "Quantity must be positive.");
        if (quantity > QtyOnHand)
            throw new InsufficientStockException(MaterialId, PlantCode, quantity, QtyOnHand);

        QtyOnHand -= quantity;
        Version++;
    }
}
```

```csharp
// Inventory.Api/Domain/StockMovement.cs
namespace Inventory.Api.Domain;

public enum MovementType { Receipt, Issue, Transfer, Adjustment }

public class StockMovement
{
    public Guid Id { get; private set; }
    public long StockId { get; private set; }
    public Stock Stock { get; private set; } = null!;
    public int Qty { get; private set; }
    public MovementType Type { get; private set; }
    public string? CostCenter { get; private set; }
    public string PostedBy { get; private set; } = null!;
    public DateTimeOffset PostedAt { get; private set; }

    private StockMovement() { }                      // for EF Core

    public static StockMovement Issue(Stock stock, int quantity, string costCenter,
                                      string userId, DateTimeOffset at) => new()
    {
        Id = Guid.CreateVersion7(at),                // time-ordered UUIDv7: index-friendly
        Stock = stock,
        Qty = -quantity,                             // issues are negative movements
        Type = MovementType.Issue,
        CostCenter = costCenter,
        PostedBy = userId,
        PostedAt = at,
    };
}
```

```csharp
// Inventory.Api/Domain/Exceptions.cs
namespace Inventory.Api.Domain;

public class InsufficientStockException(
    string materialId, string plantCode, int requested, int available)
    : Exception($"Cannot issue {requested} of {materialId} in {plantCode}: " +
                $"only {available} available")
{
    public string MaterialId { get; } = materialId;
    public int Requested { get; } = requested;
    public int Available { get; } = available;
}

public class NotFoundException(string message) : Exception(message);
```

The domain classes know nothing about HTTP or the database. Setters are private, so the only way to change stock is through `Issue`, which enforces the rule. EF Core uses the private parameterless constructor when it loads a row. The movement's identifier comes from `Guid.CreateVersion7`, a UUID whose first bits are a timestamp. New rows then land at the end of the primary-key index instead of at random places, as random `Guid.NewGuid()` values would. And because the application creates the identifier, an insert that is accidentally repeated fails on the primary key instead of creating a duplicate movement.

### Step 3: mapping with EF Core

```csharp
// Inventory.Api/Data/InventoryDbContext.cs
using Inventory.Api.Domain;
using Microsoft.EntityFrameworkCore;

namespace Inventory.Api.Data;

public class InventoryDbContext(DbContextOptions<InventoryDbContext> options) : DbContext(options)
{
    public DbSet<Stock> Stock => Set<Stock>();
    public DbSet<StockMovement> Movements => Set<StockMovement>();

    protected override void OnModelCreating(ModelBuilder model)
    {
        model.Entity<Stock>(e =>
        {
            e.ToTable("stock",
                t => t.HasCheckConstraint("ck_stock_qty_on_hand", "qty_on_hand >= 0"));
            e.Property(s => s.MaterialId).HasMaxLength(20);
            e.Property(s => s.PlantCode).HasMaxLength(4);
            e.Property(s => s.Version).IsConcurrencyToken();    // UPDATE … WHERE version = @old
            e.HasIndex(s => new { s.MaterialId, s.PlantCode }).IsUnique();
        });

        model.Entity<StockMovement>(e =>
        {
            e.ToTable("stock_movement");
            e.Property(m => m.Id).ValueGeneratedNever();        // the domain creates UUIDv7 ids
            e.Property(m => m.Type).HasConversion<string>().HasMaxLength(20);
            e.Property(m => m.CostCenter).HasMaxLength(10);
            e.Property(m => m.PostedBy).HasMaxLength(100);
            e.HasIndex(m => new { m.StockId, m.PostedAt });
            e.HasOne(m => m.Stock).WithMany()
             .HasForeignKey(m => m.StockId)
             .OnDelete(DeleteBehavior.Restrict);              // never cascade-delete history
        });
    }
}
```

EF Core maps by convention: each `DbSet` property becomes a table, a property called `Id` becomes the primary key, and a `long` key becomes an identity column. `OnModelCreating` adds what conventions cannot know: lengths, the CHECK constraint, the unique index, the concurrency token and the delete rule. `UseSnakeCaseNamingConvention()`, from the `EFCore.NamingConventions` package, turns `QtyOnHand` into `qty_on_hand`, the usual PostgreSQL style.

> **Production failure:** EF Core's default for a required relationship is cascade delete. The first migration of this project said `ON DELETE CASCADE`, so deleting a stock row would have silently deleted its whole movement history, the audit trail of every goods issue. Nobody wrote that line; a convention did. Configuring `DeleteBehavior.Restrict` made PostgreSQL refuse the delete instead, with `23001: update or delete on table "stock" violates RESTRICT setting of foreign key constraint`. Read every generated migration before you commit it.

### Step 4: migrations

EF Core compares your model with a snapshot of the previous migration and generates the difference as C# code. You keep the generated files in Git and apply them to each database in order.

| Command | What it does |
|---|---|
| `dotnet tool install --global dotnet-ef --version 10.0.16` | Installs the EF Core CLI; keep its version in step with the EF Core packages |
| `dotnet ef migrations add InitialCreate --output-dir Data/Migrations` | Generates a migration from the model changes since the last one |
| `dotnet ef migrations script` | Prints the SQL. Add `--idempotent` for a script that works on a database at any earlier version |
| `dotnet ef database update` | Applies pending migrations to the database in the connection string |
| `dotnet ef migrations bundle` | Builds an executable that applies the migrations, for use in a CI/CD pipeline |
| `dotnet ef migrations remove` | Deletes the last migration, if it has not been applied anywhere |

This is the SQL that `dotnet ef migrations script` produced for the first migration:

```sql
CREATE TABLE IF NOT EXISTS "__EFMigrationsHistory" (
    migration_id character varying(150) NOT NULL,
    product_version character varying(32) NOT NULL,
    CONSTRAINT pk___ef_migrations_history PRIMARY KEY (migration_id)
);

START TRANSACTION;
CREATE TABLE stock (
    id bigint GENERATED BY DEFAULT AS IDENTITY,
    material_id character varying(20) NOT NULL,
    plant_code character varying(4) NOT NULL,
    qty_on_hand integer NOT NULL,
    version bigint NOT NULL,
    CONSTRAINT pk_stock PRIMARY KEY (id),
    CONSTRAINT ck_stock_qty_on_hand CHECK (qty_on_hand >= 0)
);

CREATE TABLE stock_movement (
    id uuid NOT NULL,
    stock_id bigint NOT NULL,
    qty integer NOT NULL,
    type character varying(20) NOT NULL,
    cost_center character varying(10),
    posted_by character varying(100) NOT NULL,
    posted_at timestamp with time zone NOT NULL,
    CONSTRAINT pk_stock_movement PRIMARY KEY (id),
    CONSTRAINT fk_stock_movement_stock_stock_id FOREIGN KEY (stock_id)
        REFERENCES stock (id) ON DELETE RESTRICT
);

CREATE UNIQUE INDEX ix_stock_material_id_plant_code ON stock (material_id, plant_code);

CREATE INDEX ix_stock_movement_stock_id_posted_at ON stock_movement (stock_id, posted_at);

INSERT INTO "__EFMigrationsHistory" (migration_id, product_version)
VALUES ('20261218130025_InitialCreate', '10.0.16');

COMMIT;
```

**Rules for migrations**, the same as for Flyway in Chapter 18:

- Never edit a migration that has been applied anywhere outside your machine; add a new one.
- Review the generated SQL in the pull request, as the cascade story above shows.
- Apply migrations to production from the deployment pipeline, using a script or a bundle, by an account allowed to change the schema. The application's own database account should not need that permission. Calling `Database.Migrate()` at start-up is convenient on your machine. Against PostgreSQL, EF Core 10 first ran `LOCK TABLE "__EFMigrationsHistory" IN ACCESS EXCLUSIVE MODE`, so two replicas starting together will not apply the same migration twice. It still mixes deployment with start-up and needs the powerful account.
- Some .NET teams write SQL migrations by hand with DbUp or Flyway instead. The rules do not change.

### Step 5: request and response types

```csharp
// Inventory.Api/Features/Stock/StockDtos.cs
using System.ComponentModel.DataAnnotations;

namespace Inventory.Api.Features.Stock;

public record GoodsIssueRequest(
    [Required, RegularExpression("^[A-Z0-9-]{3,20}$")] string MaterialId,
    [Required, RegularExpression("^[A-Z0-9]{4}$")] string PlantCode,
    [Range(1, 100_000)] int Quantity,
    [Required, StringLength(10)] string CostCenter);

public record GoodsIssueResponse(Guid Id, int Remaining);

public record StockView(string MaterialId, string PlantCode, int QtyOnHand);

public record PageResponse<T>(IReadOnlyList<T> Items, int Page, int Size, long Total);
```

The API accepts and returns records, never entities. Binding a request straight onto `Stock` would let a client set `QtyOnHand` or `Version`; this is called **over-posting**. The validation attributes sit on the record's constructor parameters, and MVC applies them to the matching properties.

### Step 6: the service

```csharp
// Inventory.Api/Features/Stock/InventoryService.cs
using Inventory.Api.Data;
using Inventory.Api.Domain;
using Microsoft.EntityFrameworkCore;

namespace Inventory.Api.Features.Stock;

public class InventoryService(InventoryDbContext db, TimeProvider clock)
{
    public async Task<PageResponse<StockView>> ListAsync(string plantCode, int page, int size,
                                                         CancellationToken ct)
    {
        var query = db.Stock.AsNoTracking().Where(s => s.PlantCode == plantCode);
        long total = await query.LongCountAsync(ct);
        var items = await query
            .OrderBy(s => s.MaterialId)
            .Skip(page * size).Take(size)
            // Projection: only these columns are read, and nothing is tracked
            .Select(s => new StockView(s.MaterialId, s.PlantCode, s.QtyOnHand))
            .ToListAsync(ct);
        return new PageResponse<StockView>(items, page, size, total);
    }

    public async Task<GoodsIssueResponse> IssueAsync(GoodsIssueRequest request, string userId,
                                                     CancellationToken ct)
    {
        var stock = await db.Stock.SingleOrDefaultAsync(
                        s => s.MaterialId == request.MaterialId
                          && s.PlantCode == request.PlantCode, ct)
                    ?? throw new NotFoundException(
                        $"Stock for {request.MaterialId} in {request.PlantCode} was not found");

        stock.Issue(request.Quantity);               // throws InsufficientStockException
        var movement = StockMovement.Issue(stock, request.Quantity, request.CostCenter,
                                           userId, clock.GetUtcNow());
        db.Movements.Add(movement);

        // One SaveChangesAsync call is one transaction: the UPDATE of stock
        // (… WHERE version = @old) and the INSERT of the movement commit together, or not at all.
        await db.SaveChangesAsync(ct);
        return new GoodsIssueResponse(movement.Id, stock.QtyOnHand);
    }
}
```

On PostgreSQL, one goods issue produced exactly two round trips. The first reads the row:

```sql
SELECT s.id, s.material_id, s.plant_code, s.qty_on_hand, s.version
FROM stock AS s
WHERE s.material_id = @request_MaterialId AND s.plant_code = @request_PlantCode
LIMIT 2
```

The second sends the update and the insert together, in one transaction:

```sql
UPDATE stock SET qty_on_hand = @p0, version = @p1
WHERE id = @p2 AND version = @p3;
INSERT INTO stock_movement (id, cost_center, posted_at, posted_by, qty, stock_id, type)
VALUES (@p4, @p5, @p6, @p7, @p8, @p9, @p10);
```

Every value is a parameter, so user input never becomes SQL text. `LIMIT 2` lets `SingleOrDefaultAsync` notice a duplicate row and throw, where `FirstOrDefaultAsync` would silently pick one. The `version = @p3` condition comes from the concurrency token, and the concurrency section shows what happens when it matches no row. The service asks the injected `TimeProvider` for the time instead of calling `DateTimeOffset.UtcNow`, so tests can control the clock.

### Step 7: the controller

```csharp
// Inventory.Api/Security/Permissions.cs
namespace Inventory.Api.Security;

public static class Permissions
{
    public const string InventoryRead = "inventory:read";
    public const string InventoryIssue = "inventory:issue";
}
```

```csharp
// Inventory.Api/Features/Stock/StockController.cs
using System.ComponentModel.DataAnnotations;
using System.Security.Claims;
using Inventory.Api.Security;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace Inventory.Api.Features.Stock;

[ApiController]                                     // automatic 400s, binding conventions
[Route("api")]
public class StockController(InventoryService inventory) : ControllerBase
{
    [HttpGet("plants/{plant}/stock")]
    [Authorize(Policy = Permissions.InventoryRead)]
    public Task<PageResponse<StockView>> List(
        [RegularExpression("^[A-Z0-9]{4}$")] string plant,
        [Range(0, 10_000)] int page = 0,
        [Range(1, 100)] int size = 25,
        CancellationToken ct = default) =>
        inventory.ListAsync(plant, page, size, ct);

    [HttpPost("goods-issues")]
    [Authorize(Policy = Permissions.InventoryIssue)]
    public async Task<ActionResult<GoodsIssueResponse>> Issue(GoodsIssueRequest request,
                                                              CancellationToken ct)
    {
        string userId = User.FindFirstValue("sub")
                        ?? throw new InvalidOperationException("The token has no subject.");
        var result = await inventory.IssueAsync(request, userId, ct);
        return Created($"/api/goods-issues/{result.Id}", result);
    }
}
```

`[ApiController]` switches on behaviour that every API controller should have:

| Behaviour | Effect |
|---|---|
| Attribute routing required | Routes come from `[Route]` and `[HttpGet]`/`[HttpPost]`, next to the code they reach |
| Automatic 400 responses | If binding or validation fails, the action never runs and the client gets a validation Problem Details |
| Binding-source inference | Complex types come from the body; simple types from the route or the query string |
| Problem Details for error results | `NotFound()`, `Conflict()` and other 4xx results get a Problem Details body |

The validation attributes work on route and query parameters too: `GET /api/plants/ngp/stock` returns 400, and so does `?size=500`. Every action takes a `CancellationToken`, which ASP.NET Core cancels when the client disconnects, so the database query stops too. `Created(...)` returns 201 with a `Location` header.

### Step 8: errors as Problem Details

```csharp
// Inventory.Api/Errors/DomainExceptionHandler.cs
using Inventory.Api.Domain;
using Microsoft.AspNetCore.Diagnostics;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace Inventory.Api.Errors;

// Turns known exceptions into Problem Details; anything else falls through to a plain 500.
public sealed class DomainExceptionHandler(IProblemDetailsService problemDetails)
    : IExceptionHandler
{
    private const string TypeBase = "https://errors.example.com/";

    public async ValueTask<bool> TryHandleAsync(HttpContext http, Exception exception,
                                                CancellationToken ct)
    {
        ProblemDetails? problem = exception switch
        {
            NotFoundException e => Problem(404, "not-found", "Not found", e.Message),
            InsufficientStockException e => Problem(409, "insufficient-stock",
                "Insufficient stock", e.Message,
                new() { ["materialId"] = e.MaterialId, ["requested"] = e.Requested,
                        ["available"] = e.Available }),
            DbUpdateConcurrencyException => Problem(409, "concurrent-change",
                "Changed by someone else",
                "The record was changed by another user. Reload it and try again."),
            _ => null,
        };
        if (problem is null) return false;

        http.Response.StatusCode = problem.Status!.Value;
        return await problemDetails.TryWriteAsync(new ProblemDetailsContext
        {
            HttpContext = http,
            ProblemDetails = problem,
            Exception = exception,
        });
    }

    private static ProblemDetails Problem(int status, string code, string title, string detail,
                                          Dictionary<string, object?>? extensions = null)
    {
        var problem = new ProblemDetails
        {
            Status = status, Type = TypeBase + code, Title = title, Detail = detail,
        };
        foreach (var (key, value) in extensions ?? []) problem.Extensions[key] = value;
        return problem;
    }
}
```

`AddProblemDetails()` and `UseExceptionHandler()` route every unhandled exception through the registered `IExceptionHandler` implementations in turn. This one maps the three exceptions the client can act on and returns `false` for everything else, which then becomes a plain 500. These are real responses from the test suite, with the `traceId` shortened:

| Situation | Status | Body |
|---|---|---|
| Invalid body | 400 | `{"type":"https://tools.ietf.org/html/rfc9110#section-15.5.1","title":"One or more validation errors occurred.","status":400,"errors":{"Quantity":["The field Quantity must be between 1 and 100000."],"CostCenter":["The CostCenter field is required."],"MaterialId":["The field MaterialId must match the regular expression '^[A-Z0-9-]{3,20}$'."]},"traceId":"00-…"}` |
| Not enough stock | 409 | `{"type":"https://errors.example.com/insufficient-stock","title":"Insufficient stock","status":409,"detail":"Cannot issue 4 of BOLT-M8 in NGP1: only 3 available","materialId":"BOLT-M8","requested":4,"available":3,"traceId":"00-…"}` |
| Unknown stock | 404 | `{"type":"https://errors.example.com/not-found","title":"Not found","status":404,"detail":"Stock for NUT-M10 in NGP1 was not found","traceId":"00-…"}` |
| No token | 401 | `{"type":"https://tools.ietf.org/html/rfc9110#section-15.5.2","title":"Unauthorized","status":401,"traceId":"00-…"}` and `WWW-Authenticate: Bearer` |
| Missing permission | 403 | `{"type":"https://tools.ietf.org/html/rfc9110#section-15.5.4","title":"Forbidden","status":403,"traceId":"00-…"}` |
| Unexpected exception | 500 | `{"type":"https://tools.ietf.org/html/rfc9110#section-15.6.1","title":"An error occurred while processing your request.","status":500,"traceId":"00-…"}` |

Authentication and authorization failures produce empty responses, and `UseStatusCodePages()` gives them a Problem Details body, so clients parse one error format. The 500 hides the exception from the client, while the log holds all of it: "An unhandled exception has occurred while executing the request", with the exception and its stack trace. The `traceId` in the body is the request's trace identifier. Log scopes carry the same identifier, so with JSON logs or OpenTelemetry (Chapter 37) a support engineer can go from a user's screenshot to the exact failure.

### Step 9: configuration

```jsonc
// Inventory.Api/appsettings.json
{
  "ConnectionStrings": {
    "Inventory": "Host=localhost;Database=inventory;Username=inventory"
  },
  "Authentication": {
    "Schemes": {
      "Bearer": {
        "Authority": "https://login.example.com/realms/plant",
        "ValidAudiences": [ "inventory-api" ]
      }
    }
  },
  "Inventory": {
    "LowStockThreshold": 5,
    "LowStockCheckInterval": "00:15:00"
  },
  "Suppliers": {
    "BaseUrl": "https://suppliers.example.com/api/",
    "Resilience": {
      "TotalRequestTimeout": { "Timeout": "00:00:30" },
      "AttemptTimeout": { "Timeout": "00:00:10" },
      "Retry": { "MaxRetryAttempts": 3, "Delay": "00:00:02" }
    }
  },
  "Cors": {
    "AllowedOrigins": [ "https://portal.example.com" ]
  },
  "Logging": {
    "LogLevel": {
      "Default": "Information",
      "Microsoft.AspNetCore": "Warning"
    }
  },
  "AllowedHosts": "*"
}
```

`Authentication:Schemes:Bearer` is read by `AddJwtBearer` automatically (.NET 7 and later): the authority, from which the handler downloads the identity provider's metadata and signing keys, and the audiences it accepts. The `Suppliers` and `Cors` sections are explained later in the chapter.

> **Your turn:** run the API locally with `dotnet run --project Inventory.Api`. Open the `/openapi/v1.json` document it serves, and find the two operations and the schema of `GoodsIssueRequest`. Which validation rules appear in the schema, and which do not?

## Validation — 🔴 P1

ASP.NET Core validates with **data annotations**, the attributes in `System.ComponentModel.DataAnnotations`:

| Attribute | Checks | Example in this chapter |
|---|---|---|
| `[Required]` | Not null; for strings, also not empty or whitespace | `CostCenter` |
| `[StringLength]`, `[MinLength]`, `[MaxLength]` | Length of a string or collection | `[StringLength(10)]` |
| `[Range]` | A numeric range, or any comparable type such as `TimeSpan` | `[Range(1, 100_000)] int Quantity` |
| `[RegularExpression]` | The whole value matches the pattern | Plant codes, material numbers |
| `[EmailAddress]`, `[Url]`, `[Phone]` | Common formats | Contact data |
| `IValidatableObject` | Rules across several fields, in the type's own `Validate` method | "Source and destination plants must differ" (Exercise 3) |
| Your own `ValidationAttribute` subclass | A reusable rule | A `[PlantCode]` attribute |

The same attributes run in four places:

| Where | How it is switched on | Result of a violation |
|---|---|---|
| MVC controllers | `[ApiController]` on the controller | 400 Problem Details; the action never runs |
| Minimal APIs | `builder.Services.AddValidation()` (.NET 10) | The same 400 shape (Exercise 2) |
| Options classes | `ValidateDataAnnotations()` and `ValidateOnStart()` | The application does not start |
| Anywhere else | `Validator.TryValidateObject(obj, new ValidationContext(obj), results, true)` | A list of `ValidationResult` |

Three details matter in practice.

**Error keys are C# names.** The 400 above reports `Quantity` and `CostCenter`, the record's property names, although the JSON body used `quantity` and `costCenter`. A frontend that highlights the offending field must match names case-insensitively. Agree on this in the API contract (Chapter 25).

**Malformed JSON reveals internals by default.** When the body is not valid JSON, or a value has the wrong type, the parser's message goes to the client. Sending `"quantity":"four"` produced:

```text
"$.quantity":["The JSON value could not be converted to
Inventory.Api.Features.Stock.GoodsIssueRequest. Path: $.quantity | LineNumber: 0 |
BytePositionInLine: 60."]
```

That message exposes an internal namespace and type name. Switch the messages off, and the client gets `"$.quantity":["The input was not valid."]`:

```csharp
builder.Services.AddControllers()
    .AddJsonOptions(options => options.AllowInputFormatterExceptionMessages = false);
```

**Validation checks shape, not business rules.** Attributes answer "is this a well-formed request?". Whether ten bolts can be issued depends on the database, so that rule lives in `Stock.Issue` and comes back as 409, not 400. Many .NET teams use the FluentValidation library instead of attributes for complex input rules. The principle is the same: validators check the request; the domain enforces the rules.

## Entity Framework Core: what really happens — 🔴 P1

### The DbContext: a unit of work with a change tracker

A `DbContext` represents one conversation with the database. It remembers every entity loaded through it, notices what you change and writes all the changes in `SaveChangesAsync`.

```mermaid
stateDiagram-v2
    [*] --> Detached
    Detached --> Added: db.Add(entity)
    Detached --> Unchanged: loaded by a tracking query
    Unchanged --> Modified: a property changes
    Unchanged --> Deleted: db.Remove(entity)
    Added --> Unchanged: SaveChanges runs INSERT
    Modified --> Unchanged: SaveChanges runs UPDATE
    Deleted --> Detached: SaveChanges runs DELETE
```

| State | Meaning | `SaveChangesAsync` writes |
|---|---|---|
| Added | New; not yet in the database | `INSERT` |
| Unchanged | Loaded, not changed since | Nothing |
| Modified | Loaded, then changed | `UPDATE` of the changed columns only, as in the goods-issue SQL above |
| Deleted | Marked for removal | `DELETE` |
| Detached | Not tracked by this context | Nothing |

**Rules that follow:**

- **Do not track what you will not change.** Read endpoints use `AsNoTracking()` or project with `Select` into a DTO, as `ListAsync` does. Projection also reads only the columns you need.
- **One `DbContext` per unit of work, never shared between threads.** The scoped registration gives each request its own context. A context runs one operation at a time. `PostgresTests.ADbContextCannotRunTwoQueriesAtOnce`, listed in the concurrency section, starts a slow query and then a second one on the same context, and gets `InvalidOperationException`: "A second operation was started on this context instance before a previous operation completed."

> **Production failure:** the book's first version of that test ran `Task.WhenAll(db.Stock.CountAsync(), db.Movements.CountAsync())`, and it passed. Against a fast local database, each query happened to finish before the next one began. Over a real network, with real latency, the same code throws. Timing-dependent bugs like this pass every test and fail under production load. To run queries in parallel, give each its own context from `IDbContextFactory<T>`, or simply await them one after the other.

### Loading related data and the N+1 problem

EF Core never loads related data unless you ask; a navigation property you did not load stays empty. That avoids Hibernate's surprise lazy loading, but the N+1 problem from Chapter 18 still appears in two ways: a loop that runs a query per item, and lazy loading, which you can switch on with the `Microsoft.EntityFrameworkCore.Proxies` package and `virtual` navigation properties. The shapes, using Chapter 18's purchase orders and their lines:

| Pattern | SQL sent | Watch out for |
|---|---|---|
| Loop: a query per order for its lines | 1 + N queries | The N+1 problem: fine with 15 orders, slow with 3,000 |
| `.Include(po => po.Lines)` | One query with a `LEFT JOIN` | Every order's columns repeated for each line |
| Two collection `Include`s on one query | One query whose row count is the product of both collections | The "cartesian explosion". EF Core logs a warning when you load several collections in one query without choosing a split behaviour |
| `.AsSplitQuery()` | One query per collection | The queries see different moments in time unless they run in one transaction |
| `.Select(po => new { po.Id, LineCount = po.Lines.Count })` | One query, only the columns you name | Usually the best choice for screens and reports |

### Bulk updates and raw SQL

`ExecuteUpdateAsync` and `ExecuteDeleteAsync` (EF Core 7 and later) turn a LINQ query straight into one `UPDATE` or `DELETE` statement, without loading entities. The conditional update in `PostgresTests` produced:

```sql
UPDATE stock AS s
SET qty_on_hand = s.qty_on_hand - @qty,
    version = s.version + 1
WHERE s.material_id = 'BOLT-M8' AND s.plant_code = 'NGP1' AND s.qty_on_hand >= @qty
```

Constants in the query appear as literals and variables become parameters. These methods bypass the change tracker and your entity methods, so any rule must be part of the `WHERE` clause, and entities already loaded in the context do not see the change.

For SQL that LINQ cannot express, `FromSql` and `ExecuteSqlAsync` take an **interpolated** string and turn every `{value}` into a parameter. The locking query in `PostgresTests` was sent with `material_id = @p0`. The `…Raw` variants take a plain string, and building that string from input is SQL injection. The book ran both of these against a test database holding stock for two plants. With `plant` set to `x' OR '1'='1`, the first query returned no rows and the second returned all three rows from both plants:

```csharp
// Safe: {plant} is sent as the parameter @p0
var rows = await db.Stock
    .FromSql($"SELECT * FROM stock WHERE plant_code = {plant}")
    .ToListAsync(ct);

// SQL injection: plant = "x' OR '1'='1" returns every plant's stock
var leak = await db.Stock
    .FromSqlRaw("SELECT * FROM stock WHERE plant_code = '" + plant + "'")
    .ToListAsync(ct);
```

**When EF Core is the wrong tool:** reports and aggregations over many tables, where a database view, plain SQL or the Dapper micro-ORM (which maps query results to objects and nothing more) is clearer and faster; bulk loads of thousands of rows, where PostgreSQL's `COPY` through Npgsql or `SqlBulkCopy` on SQL Server is far faster than `SaveChanges`; and legacy schemas built around stored procedures. Mixing EF Core for business transactions with Dapper for reports is a common and sensible split, like JPA with `JdbcClient` in Chapter 18.

## Transactions — 🔴 P1

**One `SaveChangesAsync` call is one transaction.** If there is no transaction already, EF Core starts one, sends all the pending statements and commits. If any statement fails, everything rolls back. The goods issue relies on this: the stock update and the movement insert commit together or not at all. Most business operations should be one `SaveChangesAsync` call, which is why `InventoryService` makes all its changes first and saves once.

When one operation needs several `SaveChangesAsync` calls, or mixes them with `ExecuteUpdateAsync` or raw SQL, open the transaction yourself:

```csharp
await using var tx = await db.Database.BeginTransactionAsync(ct);
// … several SaveChangesAsync, ExecuteUpdateAsync or ExecuteSqlAsync calls …
await tx.CommitAsync(ct);          // leaving the block without committing rolls back
```

An overload takes an isolation level, such as `BeginTransactionAsync(IsolationLevel.RepeatableRead, ct)`. Without one, you get the database's default, Read Committed on both PostgreSQL and SQL Server. Chapter 24 explains which anomalies each level prevents.

**Keep transactions short.** A transaction holds a pooled connection and its row locks until it ends. The Chapter 18 story applies unchanged: an HTTP call to a slow supplier portal inside a transaction can exhaust the connection pool for the whole service. Call other systems before or after the transaction, never during it.

**Retrying execution strategies.** `UseNpgsql(connectionString, npgsql => npgsql.EnableRetryOnFailure())` (and `UseSqlServer` with the same option, common on Azure SQL) retries an operation that fails with a transient error such as a dropped connection. A retry cannot replay half of a transaction you opened yourself. With the strategy on, the first query inside `BeginTransactionAsync` threw `InvalidOperationException`: the configured execution strategy "does not support user-initiated transactions". The fix is to hand the whole block to the strategy, which reruns it from the start on a transient failure; `RetryingStrategiesNeedTheirOwnTransactionBlock` in `PostgresTests` shows both. One more subtlety: if the connection drops just after the database committed, the retry runs the insert again. Because the movement's id is generated by the application, the repeat fails on the primary key instead of recording the issue twice.

**Actions after commit.** EF Core has no equivalent of Spring's `@TransactionalEventListener`. Send emails or messages after `SaveChangesAsync` has returned, never before. When losing a message is unacceptable, write it to an outbox table in the same transaction and publish it from there (Chapter 20).

> **Common mistake:** wrapping database work in `TransactionScope`, a pattern common in .NET Framework code. In async code it needs `TransactionScopeAsyncFlowOption.Enabled`, or the transaction does not follow the `await`. If the scope touches two connections, it can try to escalate to a distributed transaction. Prefer `BeginTransactionAsync` on the context.

## Concurrency: optimistic, pessimistic and atomic updates — 🔴 P1

Two storekeepers issue the last bolts at the same moment. Each request reads 10 on hand and issues 6; without protection, both succeed and the system records 12 bolts issued from a bin that held 10. This service uses **optimistic concurrency**: the `version` column is a concurrency token, so each `UPDATE` includes `WHERE version = @original`, and the second writer's update matches no row:

```csharp
// Inventory.Api.Tests/ConcurrencyTests.cs
using Inventory.Api.Data;
using Inventory.Api.Domain;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace Inventory.Api.Tests;

public class ConcurrencyTests(InventoryApiFactory factory) : IClassFixture<InventoryApiFactory>
{
    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    [Fact]
    public async Task TheSecondWriterOfARowGetsAConcurrencyException()
    {
        await factory.ResetAsync(new Stock("BOLT-M8", "NGP1", 10));
        using var scopeA = factory.Services.CreateScope();
        using var scopeB = factory.Services.CreateScope();
        var storekeeperA = scopeA.ServiceProvider.GetRequiredService<InventoryDbContext>();
        var storekeeperB = scopeB.ServiceProvider.GetRequiredService<InventoryDbContext>();

        // Both storekeepers read the row while its version is 0
        var a = await storekeeperA.Stock.SingleAsync(s => s.MaterialId == "BOLT-M8", Ct);
        var b = await storekeeperB.Stock.SingleAsync(s => s.MaterialId == "BOLT-M8", Ct);

        a.Issue(6);
        await storekeeperA.SaveChangesAsync(Ct);        // UPDATE … WHERE version = 0: succeeds

        b.Issue(6);                                     // b still believes 10 are on hand
        await Assert.ThrowsAsync<DbUpdateConcurrencyException>(
            () => storekeeperB.SaveChangesAsync(Ct));   // UPDATE … WHERE version = 0: no row
    }
}
```

EF Core reports the zero-row update as `DbUpdateConcurrencyException`, and `DomainExceptionHandler` turns it into `409` with the type `concurrent-change`. The client reloads and tries again; nothing was written.

The other techniques need a real PostgreSQL, so they live in a test class that runs when the `INVENTORY_TEST_POSTGRES` environment variable holds a connection string to a throwaway database, and is skipped otherwise:

```csharp
// Inventory.Api.Tests/PostgresTests.cs
using Inventory.Api.Data;
using Inventory.Api.Domain;
using Microsoft.EntityFrameworkCore;
using Npgsql;

namespace Inventory.Api.Tests;

// Behaviour that only a real PostgreSQL shows: constraints from the migrations, row locks,
// conditional updates. Runs when INVENTORY_TEST_POSTGRES holds a connection string to a
// throwaway database (a CI service container, or docker run postgres); skipped otherwise.
public class PostgresTests
{
    private static readonly string? ConnectionString =
        Environment.GetEnvironmentVariable("INVENTORY_TEST_POSTGRES");

    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    private static InventoryDbContext NewContext() => new(
        new DbContextOptionsBuilder<InventoryDbContext>()
            .UseNpgsql(ConnectionString)
            .UseSnakeCaseNamingConvention()
            .Options);

    private static async Task ResetAsync()
    {
        Assert.SkipWhen(ConnectionString is null, "INVENTORY_TEST_POSTGRES is not set");
        await using var db = NewContext();
        await db.Database.MigrateAsync(Ct);          // the real migrations, not EnsureCreated
        await db.Movements.ExecuteDeleteAsync(Ct);
        await db.Stock.ExecuteDeleteAsync(Ct);
        db.Stock.Add(new Stock("BOLT-M8", "NGP1", 10));
        await db.SaveChangesAsync(Ct);
    }

    [Fact]
    public async Task TheDatabaseRefusesNegativeStock()
    {
        await ResetAsync();
        await using var db = NewContext();

        var e = await Assert.ThrowsAsync<PostgresException>(
            () => db.Database.ExecuteSqlAsync($"UPDATE stock SET qty_on_hand = -1", Ct));
        Assert.Equal(PostgresErrorCodes.CheckViolation, e.SqlState);         // 23514
    }

    [Fact]
    public async Task StockWithHistoryCannotBeDeleted()
    {
        await ResetAsync();
        await using var db = NewContext();
        var stock = await db.Stock.SingleAsync(Ct);
        stock.Issue(1);
        db.Movements.Add(StockMovement.Issue(stock, 1, "CC100", "u-1", DateTimeOffset.UtcNow));
        await db.SaveChangesAsync(Ct);

        var e = await Assert.ThrowsAsync<PostgresException>(() => db.Stock.ExecuteDeleteAsync(Ct));
        Assert.Equal(PostgresErrorCodes.RestrictViolation, e.SqlState);      // 23001
    }

    [Fact]
    public async Task AConditionalUpdateCannotOversell()
    {
        await ResetAsync();
        await using var db = NewContext();

        Task<int> TryIssue(int qty) => db.Stock
            .Where(s => s.MaterialId == "BOLT-M8" && s.PlantCode == "NGP1" && s.QtyOnHand >= qty)
            .ExecuteUpdateAsync(set => set
                .SetProperty(s => s.QtyOnHand, s => s.QtyOnHand - qty)
                .SetProperty(s => s.Version, s => s.Version + 1), Ct);

        Assert.Equal(1, await TryIssue(7));                  // 10 → 3
        Assert.Equal(0, await TryIssue(7));                  // only 3 left: no row matches
        Assert.Equal(3, (await db.Stock.AsNoTracking().SingleAsync(Ct)).QtyOnHand);
    }

    [Fact]
    public async Task ALockingReadHoldsTheRowUntilCommit()
    {
        await ResetAsync();
        await using var db = NewContext();
        await using var tx = await db.Database.BeginTransactionAsync(Ct);

        var stock = await db.Stock
            .FromSql($"SELECT * FROM stock WHERE material_id = {"BOLT-M8"} FOR UPDATE")
            .SingleAsync(Ct);                                // other writers now wait for us
        stock.Issue(4);
        db.Movements.Add(StockMovement.Issue(stock, 4, "CC100", "u-1", DateTimeOffset.UtcNow));
        await db.SaveChangesAsync(Ct);
        await tx.CommitAsync(Ct);                            // the lock is released here

        Assert.Equal(6, stock.QtyOnHand);
    }

    [Fact]
    public async Task ADbContextCannotRunTwoQueriesAtOnce()
    {
        await ResetAsync();
        await using var db = NewContext();

        var slow = db.Database.ExecuteSqlAsync($"SELECT pg_sleep(0.2)", Ct);  // still running…
        var e = await Assert.ThrowsAsync<InvalidOperationException>(
            () => db.Stock.CountAsync(Ct));                                    // …when this starts
        Assert.StartsWith("A second operation was started on this context instance", e.Message);
        await slow;
    }

    [Fact]
    public async Task RetryingStrategiesNeedTheirOwnTransactionBlock()
    {
        await ResetAsync();
        var options = new DbContextOptionsBuilder<InventoryDbContext>()
            .UseNpgsql(ConnectionString, npgsql => npgsql.EnableRetryOnFailure())
            .UseSnakeCaseNamingConvention()
            .Options;
        await using var db = new InventoryDbContext(options);

        await using (var tx = await db.Database.BeginTransactionAsync(Ct))
        {
            var e = await Assert.ThrowsAsync<InvalidOperationException>(
                () => db.Stock.SingleAsync(Ct));
            Assert.Contains("does not support user-initiated transactions", e.Message);
        }

        var strategy = db.Database.CreateExecutionStrategy();
        await strategy.ExecuteAsync(async () =>         // the whole block is retried as a unit
        {
            await using var tx = await db.Database.BeginTransactionAsync(Ct);
            var stock = await db.Stock.SingleAsync(Ct);
            stock.Issue(1);
            await db.SaveChangesAsync(Ct);
            await tx.CommitAsync(Ct);
        });
        Assert.Equal(9, (await db.Stock.AsNoTracking().SingleAsync(Ct)).QtyOnHand);
    }
}
```

`ALockingReadHoldsTheRowUntilCommit` shows **pessimistic locking**: `SELECT … FOR UPDATE` inside a transaction locks the row, and any other transaction that wants to lock or update it waits until this one commits. EF Core wraps your SQL as a subquery so it can add its own clauses; this is what it sent:

```sql
SELECT i.id, i.material_id, i.plant_code, i.qty_on_hand, i.version
FROM (
    SELECT * FROM stock WHERE material_id = @p0 FOR UPDATE
) AS i
LIMIT 2
```

PGlite serves one connection at a time, so the book verified the SQL and the single-session behaviour, not the waiting itself; that is standard PostgreSQL row locking (Chapter 40). `AConditionalUpdateCannotOversell` shows the **atomic conditional update**: the check and the change are one statement, so there is nothing to race against.

| Technique | How in EF Core | Under contention | Use when |
|---|---|---|---|
| Optimistic | A concurrency token: `IsConcurrencyToken()`; `[Timestamp]` with SQL Server's `rowversion`; Npgsql can use PostgreSQL's `xmin` system column | The second writer gets `DbUpdateConcurrencyException` → 409 | Conflicts are rare, or a person edits a form for minutes |
| Pessimistic | `FromSql($"… FOR UPDATE")` inside a transaction. SQL Server uses the `WITH (UPDLOCK, ROWLOCK)` table hint | The second writer waits | Hot rows with short transactions: stock, counters, sequences |
| Atomic conditional update | `ExecuteUpdateAsync` with the condition in `Where` | The second writer updates 0 rows; you report the shortage | Simple decrements where you do not need the entity |
| Database constraint | `CHECK (qty_on_hand >= 0)`, unique indexes | The violating statement fails | Always, as the last line of defence |

> **Professional note:** the constraint is not optional. `TheDatabaseRefusesNegativeStock` shows PostgreSQL rejecting a negative quantity with SQL state 23514, whatever the application code did. Bugs, scripts and other applications all write to the same tables; only the database sees every write.

## Security: the service as an OAuth 2.0 resource server — 🔴 P1

The service accepts access tokens issued by the organisation's identity provider, such as Keycloak or Microsoft Entra ID, and never sees passwords (Chapter 26).

```mermaid
sequenceDiagram
    participant B as Browser (portal)
    participant IdP as Identity provider
    participant API as Inventory API
    B->>IdP: sign in (authorization code with PKCE)
    IdP-->>B: access token (JWT) for audience inventory-api
    B->>API: POST /api/goods-issues with Authorization: Bearer token
    Note over API: first request only, fetch the metadata document and signing keys
    API->>API: validate signature, issuer, audience and expiry
    API->>API: policy inventory:issue needs the permissions claim
    API-->>B: 201 Created, or 401, or 403
```

`AddJwtBearer` reads `Authority` and `ValidAudiences` from `Authentication:Schemes:Bearer`. From the authority it downloads the OpenID Connect metadata document and the provider's public signing keys, and caches them. For every request it checks:

| Check | Real failure from the test suite |
|---|---|
| Signature, with the provider's published keys | 401 |
| Issuer equals the authority's issuer | 401 |
| Audience is one of `ValidAudiences` | 401 with `WWW-Authenticate: Bearer error="invalid_token", error_description="The audience '(null)' is invalid"` |
| Expiry, allowing 5 minutes of clock skew by default | 401 with `error_description="The token expired at '12/18/2026 12:12:13'"` |
| The token is signed at all: tokens with `"alg": "none"` are rejected | 401 |

> **Security:** the `error_description` tells the caller exactly why its token failed. That helps while you integrate a new client, and also helps an attacker probing your validation. Setting `options.IncludeErrorDetails = false` in `AddJwtBearer` reduces the header to plain `WWW-Authenticate: Bearer`, which the book confirmed; the reason is still logged on the server.

**Claim names.** By default the handler renames standard claims to long Microsoft URIs: `sub` becomes `http://schemas.xmlsoap.org/ws/2005/05/identity/claims/nameidentifier`. With the default left on, `User.FindFirstValue("sub")` returned `null`, and the goods issue failed with a 500, "The token has no subject". The permission policies still worked, because `permissions` is not a renamed claim, so the test that caught this was the one checking who posted the movement. `MapInboundClaims = false` keeps the names exactly as the identity provider sent them.

**Deny by default.** The fallback policy requires an authenticated user on every endpoint that does not say otherwise. Health checks and the OpenAPI document opt out explicitly with `AllowAnonymous()`; each controller action names its permission policy. A new endpoint that someone forgets to annotate is therefore closed, not open.

**401 or 403.** No token, or a token that fails validation, gets `401` with a `WWW-Authenticate` header: authenticate, then try again. A valid token without the permission gets `403`: trying again will not help. Both arrive with Problem Details bodies thanks to `UseStatusCodePages()`.

**CORS.** A browser lets the portal at `https://portal.example.com` call this API only if the API says so. For a `POST` with an `Authorization` header, the browser first sends a **preflight** `OPTIONS` request, without the token, asking for permission. The `portal` policy answers it. In the book's test, a preflight from the portal's origin got `204` with `Access-Control-Allow-Origin`, and one from `https://attacker.example.net` got `204` without it, so the browser refused to send the real request. CORS protects users' browsers from other websites; it does nothing against `curl` or a server, which is why authentication still guards every endpoint.

> **Production failure:** after reading that `WebApplication` adds authentication and authorization middleware automatically, a team removes `app.UseAuthentication()` and `app.UseAuthorization()` from `Program.cs`. All ten goods-issue API tests still pass; the book ran them. But `WebApplication` inserts the automatic middleware at the *start* of the pipeline, before `UseCors`. A preflight request carries no token, so it meets the fallback policy and gets `401`. Every browser call from the portal now fails with a CORS error, while `curl` and the API tests work. The two CORS tests caught it: both expected `204` and received `401`. Write the middleware calls explicitly, in the order shown in `Program.cs`.

**Microsoft Entra ID.** In Microsoft-centric companies the identity provider is often Entra ID (formerly Azure Active Directory). Its access tokens carry application roles in a `roles` claim and the user's directory object ID in `oid`. `RequireRole` compares against the configured role claim type. With `MapInboundClaims = false`, you must set that type to `"roles"`; Exercise 6 shows the 403 you get otherwise. Microsoft also publishes the `Microsoft.Identity.Web` library, which wraps this configuration for Entra; you will meet it in many .NET codebases.

**Cookies.** This API uses bearer tokens, which browsers never attach automatically, so cross-site request forgery (CSRF) cannot use them. Razor Pages, MVC views and Blazor Server apps usually sign users in with cookies instead. Those apps need ASP.NET Core's antiforgery tokens on every form, and, when they run on several servers, a shared store for the Data Protection keys that encrypt the cookies. A classic failure after scaling out to two instances is users being signed out, or forms failing antiforgery validation, whenever the load balancer switches server.

## Calling other services — 🟡 P2

A plant system calls others all the time: supplier portals, the ERP's APIs, label printers, notification services. `HttpClient` has two traps. Creating a new one for every call and disposing it leaves sockets waiting to close, and under load the machine runs out of them. Keeping one static instance forever means it never notices DNS changes, such as a service moving to a new address. **`IHttpClientFactory`** solves both: it pools and recycles the underlying handlers. A **typed client**, a class that receives a configured `HttpClient` in its constructor, keeps the details of each remote API in one place:

```csharp
// Inventory.Api/Suppliers/SupplierClient.cs
using Microsoft.Extensions.Http.Resilience;

namespace Inventory.Api.Suppliers;

public sealed record SupplierStatus(string SupplierId, bool Active, int LeadTimeDays);

public sealed record ReplenishmentRequest(string MaterialId, string PlantCode, int Quantity);

// A typed client. IHttpClientFactory creates its HttpClient and pools the handlers underneath,
// so connections are reused and DNS changes are still picked up.
public sealed class SupplierClient(HttpClient http)
{
    public Task<SupplierStatus?> GetStatusAsync(string supplierId, CancellationToken ct) =>
        http.GetFromJsonAsync<SupplierStatus>(
            $"suppliers/{Uri.EscapeDataString(supplierId)}/status", ct);

    public async Task RequestReplenishmentAsync(ReplenishmentRequest request, CancellationToken ct)
    {
        using var response = await http.PostAsJsonAsync("replenishments", request, ct);
        response.EnsureSuccessStatusCode();
    }
}

public static class SupplierClientRegistration
{
    public static IHttpClientBuilder AddSupplierClient(
        this IServiceCollection services, IConfiguration configuration)
    {
        var baseUrl = configuration["Suppliers:BaseUrl"]
            ?? throw new InvalidOperationException("Suppliers:BaseUrl is not configured");

        var client = services.AddHttpClient<SupplierClient>(
            http => http.BaseAddress = new Uri(baseUrl));

        // Timeouts, retries with backoff and a circuit breaker, tunable from configuration.
        // No retries for POST, PUT, PATCH or DELETE: repeating a write can duplicate it.
        client.AddStandardResilienceHandler(configuration.GetSection("Suppliers:Resilience"))
              .Configure(options => options.Retry.DisableForUnsafeHttpMethods());

        return client;
    }
}
```

`AddStandardResilienceHandler`, from the `Microsoft.Extensions.Http.Resilience` package (built on Polly), wraps every call in five strategies, from the outside in. These are the defaults, read from the package in this solution:

| Strategy | Default |
|---|---|
| Rate limiter | 1,000 concurrent requests, with no queue |
| Total request timeout | 30 seconds for the call, including all retries |
| Retry | 3 retries with exponential backoff from 2 seconds plus jitter; honours `Retry-After`. Retries server errors (5xx), 408, 429, network errors and timeouts |
| Circuit breaker | Opens when 10% of at least 100 calls in 30 seconds fail; stays open for 5 seconds, failing fast |
| Attempt timeout | 10 seconds for each attempt |

`DisableForUnsafeHttpMethods()` switches retries off for `POST`, `PUT`, `PATCH` and `DELETE`. If the supplier received a replenishment request but the response was lost, a retry would order the goods twice. The tests prove both behaviours with a stub handler that always answers 503:

```csharp
// Inventory.Api.Tests/SupplierClientTests.cs
using System.Net;
using Inventory.Api.Suppliers;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;

namespace Inventory.Api.Tests;

public class SupplierClientTests
{
    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    // Answers every request with the same status and counts the attempts
    private sealed class StubHandler(HttpStatusCode status) : HttpMessageHandler
    {
        public int Calls;

        protected override Task<HttpResponseMessage> SendAsync(
            HttpRequestMessage request, CancellationToken cancellationToken)
        {
            Interlocked.Increment(ref Calls);
            return Task.FromResult(new HttpResponseMessage(status));
        }
    }

    private static (SupplierClient Client, StubHandler Stub) Create(HttpStatusCode status)
    {
        var settings = new Dictionary<string, string?>
        {
            ["Suppliers:BaseUrl"] = "https://suppliers.example.com/api/",
            ["Suppliers:Resilience:Retry:Delay"] = "00:00:00.010",      // fast retries in tests
        };
        var configuration = new ConfigurationBuilder().AddInMemoryCollection(settings).Build();

        var stub = new StubHandler(status);
        var services = new ServiceCollection();
        services.AddSupplierClient(configuration)                       // the production wiring
                .ConfigurePrimaryHttpMessageHandler(() => stub);        // but no real network
        return (services.BuildServiceProvider().GetRequiredService<SupplierClient>(), stub);
    }

    [Fact]
    public async Task RetriesAFailedReadThreeTimes()
    {
        var (client, stub) = Create(HttpStatusCode.ServiceUnavailable);

        await Assert.ThrowsAsync<HttpRequestException>(() => client.GetStatusAsync("S-100", Ct));
        Assert.Equal(4, stub.Calls);                                    // 1 attempt + 3 retries
    }

    [Fact]
    public async Task NeverRetriesAWrite()
    {
        var (client, stub) = Create(HttpStatusCode.ServiceUnavailable);

        await Assert.ThrowsAsync<HttpRequestException>(
            () => client.RequestReplenishmentAsync(new("BOLT-M8", "NGP1", 100), Ct));
        Assert.Equal(1, stub.Calls);                // a retried POST could order the goods twice
    }
}
```

The `GET` was tried four times; the `POST` once. Exercise 5 makes writes safe to retry with an idempotency key.

> **Pitfall:** `AddStandardResilienceHandler(configuration.GetSection("Suppliers:Resilience"))` throws at start-up if the section does not exist: `ArgumentException: Configuration section cannot be empty. (Parameter 'section')`. The first run of this project failed exactly so. The fix in `appsettings.json` was to write the section out with explicit values, which also documents the timeouts for whoever operates the service.

## Background work — 🟡 P2

Plant systems are full of scheduled work: alerts when stock runs low, nightly synchronisation with the ERP, retries of failed messages. ASP.NET Core runs such work in **hosted services**: classes the host starts with the application and stops with it. `BackgroundService` is the usual base class.

```csharp
// Inventory.Api/Features/Stock/LowStockMonitor.cs
using Inventory.Api.Data;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace Inventory.Api.Features.Stock;

// Runs for the lifetime of the app. A hosted service is a singleton, so it must not hold
// a DbContext (scoped): it creates a new scope, and so a new DbContext, for every check.
public sealed partial class LowStockMonitor(
    IServiceScopeFactory scopes,
    TimeProvider clock,
    IOptions<InventoryOptions> options,
    ILogger<LowStockMonitor> logger) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var timer = new PeriodicTimer(options.Value.LowStockCheckInterval, clock);
        while (await timer.WaitForNextTickAsync(stoppingToken))
        {
            try
            {
                await CheckAsync(stoppingToken);
            }
            catch (Exception e) when (e is not OperationCanceledException)
            {
                // Log and carry on: an exception that escapes ExecuteAsync stops the whole app
                LogCheckFailed(e);
            }
        }
    }

    private async Task CheckAsync(CancellationToken ct)
    {
        await using var scope = scopes.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<InventoryDbContext>();
        int threshold = options.Value.LowStockThreshold;

        var low = await db.Stock.AsNoTracking()
            .Where(s => s.QtyOnHand < threshold)
            .OrderBy(s => s.PlantCode).ThenBy(s => s.MaterialId)
            .Select(s => new { s.MaterialId, s.PlantCode, s.QtyOnHand })
            .ToListAsync(ct);

        foreach (var s in low)
        {
            LogLowStock(s.MaterialId, s.PlantCode, s.QtyOnHand, threshold);
        }
    }

    [LoggerMessage(Level = LogLevel.Warning,
        Message = "Low stock: {MaterialId} in {PlantCode} has {QtyOnHand}, below {Threshold}")]
    private partial void LogLowStock(string materialId, string plantCode, int qtyOnHand,
                                     int threshold);

    [LoggerMessage(Level = LogLevel.Error, Message = "Low-stock check failed")]
    private partial void LogCheckFailed(Exception exception);
}
```

What to notice:

- **A hosted service is a singleton**, so it must not take a `DbContext` in its constructor; that would be the captive dependency from earlier. It creates a scope for each check, and the scope gives it a fresh context.
- **`PeriodicTimer` with the injected `TimeProvider`** runs the check every interval without overlapping runs. In tests, a `FakeTimeProvider` moves time forward instantly.
- **An exception that escapes `ExecuteAsync` stops the whole application** (the default since .NET 6). One failing check would take the API down with it, so the loop logs and carries on. Cancellation is the exception: it means the application is shutting down.
- **`[LoggerMessage]` methods** are generated at compile time. They avoid formatting work when the level is disabled and give each message a fixed template with named fields.
- **Start-up is not delayed.** In .NET 10 the whole of `ExecuteAsync` runs in the background. The book checked with a service that blocked for 1.5 seconds before its first `await`: `StartAsync` returned in 0 milliseconds. In earlier versions, the code before the first `await` ran during start-up and delayed it.

```csharp
// Inventory.Api.Tests/LowStockMonitorTests.cs
using Inventory.Api.Domain;
using Inventory.Api.Features.Stock;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Logging.Testing;

namespace Inventory.Api.Tests;

public class LowStockMonitorTests(InventoryApiFactory factory) : IClassFixture<InventoryApiFactory>
{
    [Fact]
    public async Task WarnsAboutStockBelowTheThreshold()
    {
        await factory.ResetAsync(new Stock("BOLT-M8", "NGP1", 3), new Stock("NUT-M8", "NGP1", 50));

        var warning = await WaitForLogAsync(typeof(LowStockMonitor).FullName!);

        Assert.Equal(LogLevel.Warning, warning.Level);
        Assert.Equal("Low stock: BOLT-M8 in NGP1 has 3, below 5", warning.Message);
    }

    // Moves the fake clock one interval at a time until the monitor has logged something
    private async Task<FakeLogRecord> WaitForLogAsync(string category)
    {
        for (int i = 0; i < 100; i++)
        {
            factory.Clock.Advance(TimeSpan.FromMinutes(15));
            await Task.Delay(20, TestContext.Current.CancellationToken);
            var record = factory.Logs.GetSnapshot().FirstOrDefault(r => r.Category == category);
            if (record is not null) return record;
        }
        throw new TimeoutException($"No log record from {category}");
    }
}
```

The test advances the fake clock by one interval at a time until the monitor has logged, then checks the exact message: "Low stock: BOLT-M8 in NGP1 has 3, below 5".

> **Common mistake:** running such a job inside an API that is scaled to three instances. Each instance runs the job, so every alert arrives three times. Use a lock in the database so that only one instance does the work, a job scheduler with persistent storage such as Hangfire or Quartz.NET, or a separate scheduled job in the platform, such as a Kubernetes CronJob (Chapter 34).

## Testing — 🔴 P1

| Level | Tool | What it proves | In this solution |
|---|---|---|---|
| Unit | xUnit v3 | Domain rules, without the framework | `StockTests` |
| API, in memory | `WebApplicationFactory` and `TestServer` | Routing, authentication, authorization, validation, error bodies, DI wiring and EF mapping, over real HTTP semantics but no network | `GoodsIssueApiTests`, `PlatformEndpointsTests`, `LowStockMonitorTests`, `ConcurrencyTests` |
| Component | The DI container with a stub `HttpMessageHandler` | Outbound HTTP configuration: retries, timeouts, headers | `SupplierClientTests` |
| Database | A real PostgreSQL | Constraints, locks and SQL that SQLite cannot run | `PostgresTests` |
| End to end | Playwright against a deployed environment | The whole system, browser included | Chapter 29 |

```xml
<!-- Inventory.Api.Tests/Inventory.Api.Tests.csproj -->
<Project Sdk="Microsoft.NET.Sdk">

  <PropertyGroup>
    <TargetFramework>net10.0</TargetFramework>
    <Nullable>enable</Nullable>
    <ImplicitUsings>enable</ImplicitUsings>
    <OutputType>Exe</OutputType>
    <IsPackable>false</IsPackable>
  </PropertyGroup>

  <ItemGroup>
    <PackageReference Include="xunit.v3" Version="4.0.4" />
    <PackageReference Include="Microsoft.AspNetCore.Mvc.Testing" Version="10.0.16" />
    <PackageReference Include="Microsoft.EntityFrameworkCore.Sqlite" Version="10.0.16" />
    <PackageReference Include="Microsoft.Extensions.TimeProvider.Testing" Version="11.1.0" />
    <PackageReference Include="Microsoft.Extensions.Diagnostics.Testing" Version="11.1.0" />
  </ItemGroup>

  <ItemGroup>
    <ProjectReference Include="../Inventory.Api/Inventory.Api.csproj" />
    <Using Include="Xunit" />
  </ItemGroup>

</Project>
```

xUnit v3 test projects are executables (`OutputType` `Exe`) that run on the **Microsoft Testing Platform**. With the .NET 10 SDK, `dotnet test` needs the opt-in in `global.json`; without it, the run stopped with "Testing with VSTest target is no longer supported by Microsoft.Testing.Platform on .NET 10 SDK and later". Run everything with `dotnet test --project Inventory.Api.Tests`, or one class with `--filter-class Inventory.Api.Tests.GoodsIssueApiTests`.

```csharp
// Inventory.Api.Tests/StockTests.cs
using Inventory.Api.Domain;

namespace Inventory.Api.Tests;

public class StockTests
{
    [Fact]
    public void IssueReducesTheQuantityAndIncrementsTheVersion()
    {
        var stock = new Stock("BOLT-M8", "NGP1", 10);

        stock.Issue(4);

        Assert.Equal(6, stock.QtyOnHand);
        Assert.Equal(1, stock.Version);
    }

    [Fact]
    public void RefusesToIssueMoreThanIsOnHand()
    {
        var stock = new Stock("BOLT-M8", "NGP1", 3);

        var error = Assert.Throws<InsufficientStockException>(() => stock.Issue(4));

        Assert.Equal(3, error.Available);
        Assert.Equal(3, stock.QtyOnHand);                // unchanged
    }

    [Theory]
    [InlineData(0)]
    [InlineData(-5)]
    public void RejectsQuantitiesBelowOne(int quantity)
    {
        var stock = new Stock("BOLT-M8", "NGP1", 10);
        Assert.Throws<ArgumentOutOfRangeException>(() => stock.Issue(quantity));
    }
}
```

```csharp
// Inventory.Api.Tests/TestTokens.cs
using System.Security.Cryptography;
using Microsoft.IdentityModel.JsonWebTokens;
using Microsoft.IdentityModel.Tokens;

namespace Inventory.Api.Tests;

// Issues real signed JWTs, so tests exercise the genuine JwtBearer validation
public static class TestTokens
{
    public const string Issuer = "https://login.example.com/realms/plant";
    public const string Audience = "inventory-api";
    public static readonly SymmetricSecurityKey SigningKey =
        new(RandomNumberGenerator.GetBytes(32));

    public static string For(string subject, params string[] permissions) =>
        Create(subject, Audience, permissions);

    public static string Create(string subject, string audience, string[] permissions) =>
        new JsonWebTokenHandler().CreateToken(new SecurityTokenDescriptor
        {
            Issuer = Issuer,
            Audience = audience,
            Expires = DateTime.UtcNow.AddMinutes(5),
            Claims = new Dictionary<string, object>
            {
                ["sub"] = subject,
                ["permissions"] = permissions,
            },
            SigningCredentials = new SigningCredentials(SigningKey, SecurityAlgorithms.HmacSha256),
        });
}
```

`TestTokens` issues genuinely signed JWTs, so the tests exercise the real `JwtBearer` validation (signature, issuer, audience, expiry) instead of bypassing authentication with a fake handler. Only the source of the keys changes, in the factory:

```csharp
// Inventory.Api.Tests/InventoryApiFactory.cs
using Inventory.Api.Data;
using Inventory.Api.Domain;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Logging.Testing;
using Microsoft.Extensions.Time.Testing;
using Microsoft.IdentityModel.Protocols;
using Microsoft.IdentityModel.Protocols.OpenIdConnect;

namespace Inventory.Api.Tests;

public sealed class InventoryApiFactory : WebApplicationFactory<Program>
{
    // An in-memory SQLite database lives as long as its connection stays open
    private readonly SqliteConnection _connection = new("DataSource=:memory:");

    public FakeTimeProvider Clock { get; } = new(DateTimeOffset.UtcNow);

    public FakeLogCollector Logs => Services.GetFakeLogCollector();

    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        if (_connection.State != System.Data.ConnectionState.Open) _connection.Open();
        builder.UseEnvironment("Testing");
        builder.UseDefaultServiceProvider(provider =>      // as strict as Development:
        {
            provider.ValidateScopes = true;                // no scoped service inside a singleton
            provider.ValidateOnBuild = true;               // every registration can be constructed
        });
        builder.ConfigureLogging(logging => logging.AddFakeLogging()); // logs kept in memory
        builder.ConfigureTestServices(services =>
        {
            // Replace PostgreSQL with SQLite. Since EF Core 9 the provider configuration is
            // registered as IDbContextOptionsConfiguration<T>: remove that too, or EF Core
            // finds two providers.
            services.RemoveAll<DbContextOptions<InventoryDbContext>>();
            services.RemoveAll<IDbContextOptionsConfiguration<InventoryDbContext>>();
            services.AddDbContext<InventoryDbContext>(options => options
                .UseSqlite(_connection)
                .UseSnakeCaseNamingConvention());

            // Trust tokens signed with the test key, instead of fetching the identity
            // provider's metadata and signing keys over the network
            var oidc = new OpenIdConnectConfiguration { Issuer = TestTokens.Issuer };
            oidc.SigningKeys.Add(TestTokens.SigningKey);
            services.PostConfigure<JwtBearerOptions>(JwtBearerDefaults.AuthenticationScheme,
                options => options.ConfigurationManager =
                    new StaticConfigurationManager<OpenIdConnectConfiguration>(oidc));

            services.AddSingleton<TimeProvider>(Clock);
        });
    }

    public async Task ResetAsync(params Stock[] stock)
    {
        using var scope = Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<InventoryDbContext>();
        await db.Database.EnsureCreatedAsync();
        await db.Movements.ExecuteDeleteAsync();
        await db.Stock.ExecuteDeleteAsync();
        db.Stock.AddRange(stock);
        await db.SaveChangesAsync();
    }

    public async Task<List<StockMovement>> MovementsAsync()
    {
        using var scope = Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<InventoryDbContext>();
        return await db.Movements.AsNoTracking().ToListAsync();
    }

    protected override void Dispose(bool disposing)
    {
        if (disposing) _connection.Dispose();
        base.Dispose(disposing);
    }
}
```

`WebApplicationFactory<Program>` starts the real application, with its real `Program.cs`, inside the test process; `ConfigureTestServices` then swaps out the parts that would reach outside. Four replacements happen here. SQLite in memory replaces PostgreSQL. A static key set replaces the identity provider's keys. A `FakeTimeProvider` replaces the clock. And an in-memory log collector is added. The factory also switches on the scope validation that only Development has by default, so a captive dependency fails the test run instead of reaching production.

> **Pitfall:** the first version of this factory removed only `DbContextOptions<InventoryDbContext>`. Every API test then failed with "Services for database providers 'Npgsql.EntityFrameworkCore.PostgreSQL', 'Microsoft.EntityFrameworkCore.Sqlite' have been registered in the service provider. Only a single database provider can be registered…". Since EF Core 9 the provider configuration from `AddDbContext` is also registered as `IDbContextOptionsConfiguration<T>`, and both configurations were applied. Older blog posts show only the first removal.

```csharp
// Inventory.Api.Tests/GoodsIssueApiTests.cs
using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using Inventory.Api.Domain;
using Inventory.Api.Features.Stock;

namespace Inventory.Api.Tests;

public class GoodsIssueApiTests(InventoryApiFactory factory)
    : IClassFixture<InventoryApiFactory>, IAsyncLifetime
{
    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    private static object Issue(string materialId, int quantity) =>
        new { materialId, plantCode = "NGP1", quantity, costCenter = "CC100" };

    private static readonly object ValidIssue = Issue("BOLT-M8", 4);

    public async ValueTask InitializeAsync() =>
        await factory.ResetAsync(new Stock("BOLT-M8", "NGP1", 10));

    public ValueTask DisposeAsync() => ValueTask.CompletedTask;

    private HttpClient Client(string? token = null)
    {
        var client = factory.CreateClient();
        if (token is not null)
            client.DefaultRequestHeaders.Authorization =
                new AuthenticationHeaderValue("Bearer", token);
        return client;
    }

    [Fact]
    public async Task CreatesAGoodsIssue()
    {
        var client = Client(TestTokens.For("u-1", "inventory:issue"));

        var response = await client.PostAsJsonAsync("/api/goods-issues", ValidIssue, Ct);

        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        var body = await response.Content.ReadFromJsonAsync<GoodsIssueResponse>(Ct);
        Assert.Equal(6, body!.Remaining);
        Assert.Equal($"/api/goods-issues/{body.Id}", response.Headers.Location!.ToString());
        var movement = Assert.Single(await factory.MovementsAsync());
        Assert.Equal(-4, movement.Qty);
        Assert.Equal("u-1", movement.PostedBy);
        Assert.Equal(factory.Clock.GetUtcNow(), movement.PostedAt);
    }

    [Fact]
    public async Task RejectsInvalidInputWithFieldErrors()
    {
        var client = Client(TestTokens.For("u-1", "inventory:issue"));

        var response = await client.PostAsJsonAsync("/api/goods-issues", Issue("BOLT-M8", 0), Ct);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Equal("application/problem+json", response.Content.Headers.ContentType!.MediaType);
        using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync(Ct));
        Assert.True(json.RootElement.GetProperty("errors").TryGetProperty("Quantity", out _));
    }

    [Fact]
    public async Task RequiresAToken()
    {
        var response = await Client().PostAsJsonAsync("/api/goods-issues", ValidIssue, Ct);
        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }

    [Fact]
    public async Task RequiresThePermission()
    {
        var client = Client(TestTokens.For("u-1", "inventory:read"));
        var response = await client.PostAsJsonAsync("/api/goods-issues", ValidIssue, Ct);
        Assert.Equal(HttpStatusCode.Forbidden, response.StatusCode);
    }

    [Fact]
    public async Task ChecksThePermissionBeforeValidatingTheBody()
    {
        var client = Client(TestTokens.For("u-1", "inventory:read"));
        var response = await client.PostAsJsonAsync("/api/goods-issues", new { quantity = 0 }, Ct);
        Assert.Equal(HttpStatusCode.Forbidden, response.StatusCode);   // authorization runs first
    }

    [Fact]
    public async Task RejectsTokensIssuedForAnotherAudience()
    {
        var client = Client(TestTokens.Create("u-1", "payroll-api", ["inventory:issue"]));
        var response = await client.PostAsJsonAsync("/api/goods-issues", ValidIssue, Ct);
        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }

    [Fact]
    public async Task MapsInsufficientStockToConflict()
    {
        var client = Client(TestTokens.For("u-1", "inventory:issue"));

        var response = await client.PostAsJsonAsync("/api/goods-issues", Issue("BOLT-M8", 11), Ct);

        Assert.Equal(HttpStatusCode.Conflict, response.StatusCode);
        using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync(Ct));
        var problem = json.RootElement;
        Assert.Equal("https://errors.example.com/insufficient-stock",
                     problem.GetProperty("type").GetString());
        Assert.Equal(10, problem.GetProperty("available").GetInt32());
        Assert.Empty(await factory.MovementsAsync());          // nothing was written
    }

    [Fact]
    public async Task ReportsUnknownStockAsNotFound()
    {
        var client = Client(TestTokens.For("u-1", "inventory:issue"));
        var response = await client.PostAsJsonAsync("/api/goods-issues", Issue("NUT-M10", 1), Ct);
        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
    }

    [Fact]
    public async Task ListsStockWithADefaultPageSize()
    {
        var client = Client(TestTokens.For("u-1", "inventory:read"));

        var page = await client.GetFromJsonAsync<PageResponse<StockView>>(
            "/api/plants/NGP1/stock", Ct);

        Assert.Equal(25, page!.Size);
        Assert.Equal(1, page.Total);
        Assert.Equal("BOLT-M8", Assert.Single(page.Items).MaterialId);
    }

    [Fact]
    public async Task ValidatesThePlantCodeInThePath()
    {
        var client = Client(TestTokens.For("u-1", "inventory:read"));
        var response = await client.GetAsync("/api/plants/ngp/stock", Ct);
        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }
}
```

```csharp
// Inventory.Api.Tests/PlatformEndpointsTests.cs
using System.Net;
using System.Text.Json;
using Microsoft.AspNetCore.Hosting;
using Microsoft.Extensions.Options;

namespace Inventory.Api.Tests;

public class PlatformEndpointsTests(InventoryApiFactory factory)
    : IClassFixture<InventoryApiFactory>
{
    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    [Fact]
    public async Task HealthEndpointsNeedNoToken()
    {
        await factory.ResetAsync();
        var client = factory.CreateClient();

        Assert.Equal(HttpStatusCode.OK, (await client.GetAsync("/health/live", Ct)).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await client.GetAsync("/health/ready", Ct)).StatusCode);
    }

    [Fact]
    public async Task PublishesAnOpenApiDocument()
    {
        var json = await factory.CreateClient().GetStringAsync("/openapi/v1.json", Ct);
        using var doc = JsonDocument.Parse(json);
        Assert.StartsWith("3.1", doc.RootElement.GetProperty("openapi").GetString());
        var paths = doc.RootElement.GetProperty("paths");
        Assert.True(paths.TryGetProperty("/api/goods-issues", out _));
    }

    [Theory]
    [InlineData("https://portal.example.com", true)]
    [InlineData("https://attacker.example.net", false)]
    public async Task AllowsCrossOriginCallsOnlyFromThePortal(string origin, bool allowed)
    {
        var preflight = new HttpRequestMessage(HttpMethod.Options, "/api/goods-issues");
        preflight.Headers.Add("Origin", origin);
        preflight.Headers.Add("Access-Control-Request-Method", "POST");
        preflight.Headers.Add("Access-Control-Request-Headers", "authorization,content-type");

        var response = await factory.CreateClient().SendAsync(preflight, Ct);

        Assert.Equal(HttpStatusCode.NoContent, response.StatusCode);       // no token needed
        Assert.Equal(allowed, response.Headers.Contains("Access-Control-Allow-Origin"));
    }

    [Fact]
    public void RefusesToStartWithInvalidSettings()
    {
        using var misconfigured = factory.WithWebHostBuilder(
            builder => builder.UseSetting("Inventory:LowStockThreshold", "-1"));

        var error = Assert.Throws<OptionsValidationException>(() => misconfigured.CreateClient());
        Assert.Contains("LowStockThreshold", error.Message);
    }
}
```

**Why not test everything on SQLite?** SQLite in memory makes API tests fast and self-contained, but it is not PostgreSQL. It cannot run `FOR UPDATE`, it compares and stores types differently, and it never sees your real migrations, because `ResetAsync` creates the schema from the model with `EnsureCreatedAsync`. Use it for what is the same on any database: routing, security, validation, mapping and error handling. Run SQL-specific behaviour against the real engine, as `PostgresTests` does. On a machine or CI runner with Docker, the `Testcontainers.PostgreSql` package (version 4.17.0 at the time of writing) can start a throwaway PostgreSQL container for each test run. CI services can also provide one, which is why `PostgresTests` reads a plain connection string.

> **Your turn:** add a test to `GoodsIssueApiTests` proving that an issue of exactly the quantity on hand succeeds and leaves zero, and another proving that a token for another audience cannot list stock. Which existing helper methods make each test three lines long?

## Production readiness — 🔴 P1

### Health checks and probes

`/health/live` checks nothing but the process: if it does not answer, the platform restarts the container. `/health/ready` checks the database: if it fails, the load balancer stops sending traffic but leaves the process alone. Both returned `200` with the plain-text body `Healthy` in the tests. Never put a dependency in the liveness check. If the database goes down, every instance would restart in a loop, and none would recover faster for it. Chapter 34 wires these endpoints to Kubernetes probes.

### Logging

```csharp
logger.LogInformation("Issued {Quantity} of {MaterialId}", quantity, materialId);  // structured
logger.LogInformation($"Issued {quantity} of {materialId}");                        // avoid
```

The first line logs a **message template** with named fields that a log platform can search and aggregate: all issues of `BOLT-M8`, for example. The second builds a new string every time, even when Information logging is off, and loses the fields; the CA2254 code analyser flags it. For hot paths, use `[LoggerMessage]` methods as `LowStockMonitor` does. Configure levels per category in `appsettings.json`, as this project does for `Microsoft.AspNetCore`. In containers, write JSON to standard output with `builder.Logging.AddJsonConsole()`, so the platform can parse each entry. Never log tokens, passwords or personal data. Traces and metrics come from OpenTelemetry, which Chapter 37 sets up.

### Async, the thread pool and starvation

ASP.NET Core serves many requests on a small pool of threads because each request gives its thread back while it awaits I/O. Code that blocks a thread while waiting, such as `task.Result`, `task.Wait()`, `Thread.Sleep` or synchronous file and network calls, holds a pool thread for the whole wait. Under load the pool runs out. The runtime adds threads only gradually, so queued requests wait seconds while CPU usage stays low. This is **thread-pool starvation**, the classic .NET production slowdown. `dotnet-counters monitor` shows the thread-pool queue length and thread count climbing. A dump taken with `dotnet-dump` or `dotnet-stack` shows hundreds of threads blocked in the same `.Result` call. The fix is `async` all the way down, with the `CancellationToken` passed along.

### Behind a reverse proxy

In production, Kestrel usually sits behind a reverse proxy, a load balancer or a Kubernetes ingress, which terminates TLS. The application then sees the proxy's address as the client IP and `http` as the scheme. Audit logs record the wrong client, and generated links point to `http://`. The Forwarded Headers middleware (`UseForwardedHeaders`) restores the original values from the `X-Forwarded-For` and `X-Forwarded-Proto` headers. Configure it to trust only your own proxies; otherwise any client can claim any IP address.

### Graceful shutdown

When the platform stops a container it sends `SIGTERM`. The host stops accepting new connections, lets requests in flight finish and signals `stoppingToken` to hosted services. It waits up to `HostOptions.ShutdownTimeout`, 30 seconds by default, which matches Kubernetes' default grace period. Long operations must observe their cancellation token, or they are cut off when the timeout expires.

### Publishing and containers

| Command | Produces |
|---|---|
| `dotnet publish -c Release` | A framework-dependent build: needs the ASP.NET Core runtime installed where it runs |
| `dotnet publish -c Release -r linux-x64 --self-contained` | The runtime included: larger, but needs nothing installed |
| `dotnet publish -c Release -t:PublishContainer` | A container image built by the SDK itself, without a Dockerfile |
| `<PublishAot>true</PublishAot>` in the project | Native machine code: fast start-up and small memory. Supports minimal APIs but not MVC controllers, and EF Core's support is limited, so this service is not a candidate |

Many teams still write a Dockerfile. This one follows the usual two-stage pattern; it was not built for this book, because no Docker daemon was available:

```dockerfile
# Build stage: the full SDK
FROM mcr.microsoft.com/dotnet/sdk:10.0 AS build
WORKDIR /src
COPY Inventory.Api/Inventory.Api.csproj Inventory.Api/
# Restore first: this layer is cached until the project file changes
RUN dotnet restore Inventory.Api/Inventory.Api.csproj
COPY Inventory.Api/ Inventory.Api/
RUN dotnet publish Inventory.Api/Inventory.Api.csproj -c Release -o /app --no-restore

# Runtime stage: only the ASP.NET Core runtime
FROM mcr.microsoft.com/dotnet/aspnet:10.0
WORKDIR /app
COPY --from=build /app .
USER $APP_UID                       # the non-root user built into .NET 8 and later images
EXPOSE 8080                         # the default port of .NET 8 and later images
ENTRYPOINT ["dotnet", "Inventory.Api.dll"]
```

> **Security:** rebuild and redeploy images every month, after Patch Tuesday, even when your code has not changed. The NuGet advisory story earlier in this chapter showed that the runtime itself can carry a vulnerability, and only a new base image fixes that.

## ASP.NET Core compared with Spring Boot, NestJS and Express — 🔴 P1

| | ASP.NET Core | Spring Boot | NestJS | Express |
|---|---|---|---|---|
| Language and runtime | C# on .NET | Java or Kotlin on the JVM | TypeScript on Node.js | JavaScript or TypeScript on Node.js |
| Concurrency model | `async`/`await` over a thread pool | A thread per request; virtual threads optional | One event loop | One event loop |
| Dependency injection | Built-in container with three lifetimes | IoC container; singletons by default | Module-scoped container, decorators | None built in |
| Configuration | `appsettings.json`, environment variables, options classes | `application.yml`, profiles, `@ConfigurationProperties` | `@nestjs/config` | `.env` files and libraries |
| Request pipeline | Middleware you order in `Program.cs`, then filters | Servlet filters, then interceptors and proxies | Middleware, guards, interceptors, pipes | Middleware in registration order |
| Validation | Data annotations; `[ApiController]` returns 400 | Bean Validation with `@Valid` | `class-validator` in a pipe | A library such as Zod, called yourself |
| Authorization before body validation? | Yes: 403 (tested in this chapter) | No: 400 first (tested in Chapter 18) | Yes: guards run before pipes | Whatever order you register |
| Data access | EF Core; Dapper for reports | Spring Data JPA with Hibernate; `JdbcClient` | TypeORM or Prisma | Any library |
| Schema migrations | Generated by EF Core from the model | Flyway or Liquibase, usually hand-written SQL | ORM migrations | Knex, Prisma and others |
| Transactions | One per `SaveChanges`; explicit `BeginTransactionAsync` | Declarative `@Transactional` | ORM-specific | Driver-specific |
| Errors | `IExceptionHandler` and Problem Details | `@RestControllerAdvice` and `ProblemDetail` | Exception filters | Error-handling middleware |
| Background jobs | `BackgroundService` | `@Scheduled` | `@nestjs/schedule` | `node-cron`, queues |
| Resilient HTTP calls | `IHttpClientFactory` and the standard resilience handler | `RestClient` with `@Retryable` | `HttpModule` with libraries | Libraries |
| Integration tests | xUnit and `WebApplicationFactory` | JUnit, MockMvc, `@SpringBootTest` | Jest and Supertest | Jest or Vitest and Supertest |

The concepts transfer almost one to one. The differences that bite are the pipeline order, the lifetimes of services, and how transactions are declared: explicitly through `SaveChanges` and `BeginTransactionAsync` in .NET, declaratively through proxies in Spring.

## Legacy .NET you may inherit — 🟡 P2

Manufacturing companies keep systems for decades, so a .NET team often owns .NET Framework applications next to new ASP.NET Core services. Recognising them saves days:

| You find | What it is | The modern equivalent |
|---|---|---|
| `.aspx` pages with code-behind files and `ViewState` | ASP.NET Web Forms: server controls and postbacks | Razor Pages, Blazor, or an SPA over an API |
| Controllers deriving from `System.Web.Mvc.Controller` or `ApiController` | ASP.NET MVC 5 and Web API 2 | ASP.NET Core MVC: similar code, a different pipeline |
| `.svc` files, `<system.serviceModel>` in `web.config` | WCF services, usually SOAP | REST or gRPC; the CoreWCF project keeps SOAP contracts working on modern .NET |
| An `.edmx` model, `DataSet`s, many stored procedures | Entity Framework 6 or ADO.NET | EF Core; EF6 itself also runs on modern .NET |
| `web.config` transforms, IIS sites, Windows authentication | Configuration and hosting | `appsettings.json`, Kestrel behind a proxy or IIS, Negotiate or Entra ID authentication |
| `Global.asax`, HTTP modules and handlers | Start-up and pipeline hooks | `Program.cs` and middleware |

There is no in-place upgrade from Web Forms or `System.Web` to ASP.NET Core. Large applications move **incrementally**, with the strangler fig pattern (Chapter 46). A new ASP.NET Core application goes in front, usually with Microsoft's YARP reverse proxy, and forwards every route it does not handle yet to the old application. Features move across one at a time. Microsoft's System.Web adapters help the two applications share session state and authentication while both run. Before changing such a system, write characterisation tests that pin down its current behaviour (Chapter 30).

## Common mistakes and professional practice — 🔴 P1

> **Common mistake:** blocking on async code with `.Result`, `.Wait()` or `.GetAwaiter().GetResult()`. It works in development and starves the thread pool under load. Use `await` all the way, and never write `async void` except for event handlers: its exceptions cannot be caught by the caller and crash the process.

> **Common mistake:** injecting a scoped service, above all a `DbContext`, into a singleton or a hosted service. Create a scope, or use `IDbContextFactory<T>`.

> **Common mistake:** sharing one `DbContext` between parallel tasks, or keeping one alive across requests. One context, one unit of work, one operation at a time.

> **Common mistake:** loading tracked entities to display three columns. Use projections and `AsNoTracking()` for reads, and page every list.

> **Common mistake:** `new HttpClient()` for each call, or retries on writes without idempotency keys. Use `IHttpClientFactory`, timeouts and safe retry rules.

> **Common mistake:** leaving `MapInboundClaims` on, then reading `"sub"` or `"roles"` and getting `null`. Decide on claim names once, and test with real tokens.

> **Common mistake:** relying on implicit middleware or putting it in the wrong order. Write `UseExceptionHandler`, `UseCors`, `UseAuthentication` and `UseAuthorization` explicitly, in that order, and test CORS preflights.

> **Common mistake:** interpolated strings in log calls, and tokens, passwords or personal data in logs. Use message templates and log identifiers.

> **Common mistake:** `DateTime.Now` in business code. It is the server's local time zone, and it cannot be tested. Store `DateTimeOffset` in UTC (`timestamp with time zone`) and inject `TimeProvider`; convert to India Standard Time only for display.

**Code review checklist for ASP.NET Core:**

- Every endpoint names a policy or says `[AllowAnonymous]`, with a fallback policy that denies by default? Audience configured?
- Request DTOs validated; no entities bound from or returned to clients?
- `async` all the way, with a `CancellationToken` passed down; no `.Result` or `.Wait()`?
- Read queries without tracking, projected and paged? Loops that query?
- One `SaveChangesAsync` per business operation, or an explicit, short transaction with no remote calls inside?
- Contended rows protected by a concurrency token, a lock or an atomic update, with a database constraint behind it?
- Migration reviewed: delete behaviour, data loss, locks on large tables?
- Errors returned as Problem Details, with no stack traces sent to clients?
- Outbound calls through `IHttpClientFactory`, with timeouts, and writes retried only with idempotency keys?
- Structured logs without secrets; health checks split into liveness and readiness?
- Tests at the right level, with SQL-specific behaviour tested on the real database engine?
- No NuGet audit warnings; runtime and base images on the latest patch?

## Explain it

**30 seconds:** "ASP.NET Core is the web framework of modern .NET. `Program.cs` registers services in the built-in container, with singleton, scoped or transient lifetimes, and builds a middleware pipeline whose order I control: exception handling, CORS, authentication, authorization, then the endpoint. A controller marked `[ApiController]` validates requests automatically. EF Core's `DbContext` is scoped to the request, tracks the entities I load, and turns my changes into SQL in a single transaction when I call `SaveChangesAsync`."

**60 seconds, add:** "For concurrent updates I use a concurrency token and return 409 when the second writer loses, or an atomic conditional update for hot counters, with a CHECK constraint as the last line of defence. The service is an OAuth 2.0 resource server: `JwtBearer` validates signature, issuer, audience and expiry; policies map claims to permissions; a fallback policy denies by default. Errors are Problem Details. Outbound calls go through `IHttpClientFactory` with the standard resilience handler, and writes are only retried with idempotency keys. I test with `WebApplicationFactory` and real signed tokens, and run SQL-specific tests against PostgreSQL. In production I watch for thread-pool starvation, use structured logs and health probes, and keep the runtime patched: .NET 10 is the current LTS."

## Discussion questions

- *Why does the .NET service answer 403 to an unauthorised caller who sends an invalid body, while the Spring service answers 400?* → In ASP.NET Core, authorization is middleware that runs before the endpoint binds and validates the request. In Spring, validation happens during argument resolution, before the method-security proxy is reached. Checking permission first reveals less to unauthorised callers and wastes less work, but either is acceptable if it is deliberate and tested.
- *A singleton needs data from the database. What are your options?* → Create a scope from `IServiceScopeFactory` for each operation, or inject `IDbContextFactory<T>` and create short-lived contexts. Or make the consumer scoped. Never inject the `DbContext` itself into a singleton.
- *When would you use `ExecuteUpdateAsync` instead of loading the entity?* → For bulk changes, and for hot rows where an atomic `UPDATE … WHERE` condition is enough. The rule must then live in the SQL, because entity methods and the change tracker are bypassed, and already-loaded entities become stale.
- *Why is SQLite not enough for database tests?* → It is a different engine: no `FOR UPDATE`, different type handling and constraint behaviour, and tests built with `EnsureCreated` never run the real migrations. Use it for database-independent API tests and run SQL-specific tests on PostgreSQL.
- *Latency rises to seconds under load while CPU stays at 20%. What do you suspect, and how do you confirm it?* → Thread-pool starvation from blocking calls. Confirm with `dotnet-counters` (thread-pool queue length and thread count rising) and a dump or `dotnet-stack` showing threads blocked in `.Result`, `.Wait()` or synchronous I/O. Fix by making the path async.
- *Should outbound `POST` requests be retried?* → Not blindly: if the first attempt succeeded but the response was lost, the retry repeats the action. Retry writes only when the receiver supports idempotency keys and the client reuses the same key on every attempt.
- *How do you deploy a migration that renames a column the running version still uses?* → Expand and contract over two releases: add the new column, write both and backfill, switch reads, then drop the old column in a later release (Chapter 24).
- *.NET 8 support ended on 10 November 2026. How do you plan the upgrade of a service?* → See Exercise 7.

## Revision notes

- .NET Framework 4.8.1 (Windows, legacy) versus modern .NET; LTS releases supported for three years, STS for two; .NET 10 is the current LTS, .NET 8 and 9 ended on 10 November 2026.
- Host, DI, configuration, then middleware, then endpoints; middleware order is behaviour; write auth middleware explicitly, after `UseCors`.
- Lifetimes: singleton, scoped (one per request), transient; captive dependencies are checked only in Development unless you switch validation on; strategies through `IEnumerable<T>` and keyed services.
- Options classes bound from configuration, validated with `ValidateOnStart`; configuration precedence ends with environment variables (`__`) and the command line; secrets never in Git.
- `[ApiController]`: attribute routing, automatic 400 Problem Details, binding-source inference; authorization runs before validation (403 before 400).
- Problem Details through `AddProblemDetails`, `UseExceptionHandler` with an `IExceptionHandler`, and `UseStatusCodePages` for empty 4xx responses.
- EF Core: change tracker states; one `SaveChangesAsync` is one transaction; `AsNoTracking` and projections for reads; no lazy loading unless enabled; `Include`, split queries and projections; `ExecuteUpdateAsync` bypasses tracking; `FromSql` with interpolation is parameterised, `FromSqlRaw` with concatenation is injection.
- Migrations: generated from the model, reviewed (cascade delete is the default for required relationships), applied from the pipeline.
- Concurrency: concurrency token gives `DbUpdateConcurrencyException`, mapped to 409; `FOR UPDATE` for pessimistic locks; atomic conditional updates; CHECK constraints always.
- Retrying execution strategies require the whole transaction block to run inside `CreateExecutionStrategy().ExecuteAsync`.
- `JwtBearer`: authority and audiences from configuration; `MapInboundClaims = false`; policies plus a deny-by-default fallback; 401 versus 403; `IncludeErrorDetails`; Entra ID roles need the role claim type set to `roles`.
- `IHttpClientFactory` with typed clients; the standard resilience handler's defaults (30-second total, 10-second attempts, 3 retries, circuit breaker); no retries for writes without idempotency keys.
- `BackgroundService`: singleton, scope per run, `PeriodicTimer` with `TimeProvider`, catch exceptions inside the loop; every replica runs it.
- Tests: xUnit v3 on the Microsoft Testing Platform; `WebApplicationFactory` with `ConfigureTestServices`; real signed test tokens; `FakeTimeProvider`; PostgreSQL for SQL-specific behaviour.
- Production: live and ready health checks, structured JSON logs, no blocking on async, forwarded headers behind proxies, 30-second graceful shutdown, monthly runtime patches.

## Exercises

1. **[Build, Easy]** Add `GET /api/plants/{plant}/stock/{materialId}`, returning one `StockView`. Validate both route values, return a 404 Problem Details for unknown stock, and require `inventory:read`. Write the tests first.
2. **[Build, Medium]** Expose the stock list again as a minimal API at `GET /api/v2/plants/{plant}/stock`, with the same validation and policy as the controller action. Use the .NET 10 validation support, and compare the 400 response with the controller's.
3. **[Build, Medium]** Add `POST /api/transfers` with body `{"materialId", "fromPlant", "toPlant", "quantity"}`. It moves stock between plants, creating the destination's stock record on its first receipt, and records two `Transfer` movements. Requests with the same source and destination must get a 400 that names `ToPlant`. A transfer that fails must change nothing.
4. **[Debug, Medium]** A colleague adds a singleton `StockCache` that takes `InventoryDbContext` in its constructor and keeps each plant's material list in a dictionary. It "works on the test server", which runs in the Production environment, but the app will not start on developers' machines. Explain both behaviours and fix the class two ways.
5. **[Design, Medium]** The supplier's replenishment API times out about once a day, and buyers then re-enter orders by hand. The supplier now supports an `Idempotency-Key` header: a repeated request with the same key returns the original result instead of creating a second order. Change `SupplierClient` so that replenishment requests are retried safely, and prove it with a test.
6. **[Build, Medium]** Your organisation's identity provider is Microsoft Entra ID. Tokens for the inventory API carry app roles such as `Inventory.Issue` in a `roles` claim and the user's object ID in `oid`. Configure authentication and policies so that the roles grant the two permissions, and record the object ID on movements. What should you check in a real token first?
7. **[Migrate, Medium]** A service you now own targets .NET 8, which went out of support on 10 November 2026. Plan its upgrade to .NET 10: what to change, in which order, what is likely to break, and how you will know you are done.

<!-- SOLUTIONS -->

### Exercise 1 — One stock record

Tests first, in `GoodsIssueApiTests` style: a token with `inventory:read` gets `200` and the record for `BOLT-M8`; `NUT-M10` gets `404` with type `https://errors.example.com/not-found`; a token without the permission gets `403`; `/api/plants/ngp/stock/BOLT-M8` gets `400`. Then the code:

```csharp
// InventoryService
public async Task<StockView> GetAsync(string plantCode, string materialId, CancellationToken ct) =>
    await db.Stock.AsNoTracking()
        .Where(s => s.PlantCode == plantCode && s.MaterialId == materialId)
        .Select(s => new StockView(s.MaterialId, s.PlantCode, s.QtyOnHand))
        .SingleOrDefaultAsync(ct)
    ?? throw new NotFoundException($"Stock for {materialId} in {plantCode} was not found");

// StockController
[HttpGet("plants/{plant}/stock/{materialId}")]
[Authorize(Policy = Permissions.InventoryRead)]
public Task<StockView> Get(
    [RegularExpression("^[A-Z0-9]{4}$")] string plant,
    [RegularExpression("^[A-Z0-9-]{3,20}$")] string materialId,
    CancellationToken ct) =>
    inventory.GetAsync(plant, materialId, ct);
```

The existing `DomainExceptionHandler` produces the 404: `{"type":"https://errors.example.com/not-found","title":"Not found","status":404,"detail":"Stock for NUT-M10 in NGP1 was not found",…}`. The projection reads three columns and tracks nothing. This solution and its tests were run against the project, and all passed.

### Exercise 2 — The list as a minimal API

```csharp
using System.ComponentModel.DataAnnotations;
using Inventory.Api.Security;

namespace Inventory.Api.Features.Stock;

public static class StockEndpoints
{
    public static RouteGroupBuilder MapStockEndpoints(this IEndpointRouteBuilder app)
    {
        var group = app.MapGroup("/api/v2").WithTags("Stock");

        group.MapGet("/plants/{plant}/stock", (
                [RegularExpression("^[A-Z0-9]{4}$")] string plant,
                InventoryService inventory,
                CancellationToken ct,
                [Range(0, 10_000)] int page = 0,
                [Range(1, 100)] int size = 25) =>
                inventory.ListAsync(plant, page, size, ct))
            .RequireAuthorization(Permissions.InventoryRead);

        return group;
    }
}
```

In `Program.cs`, add `builder.Services.AddValidation();` after `AddControllers()`, and `app.MapStockEndpoints();` after `app.MapControllers()`. The parameters are bound by name: `plant` from the route, `page` and `size` from the query string, `InventoryService` from the container, and the cancellation token from the request. A source generator that ships with ASP.NET Core 10 finds the validation attributes at compile time. `GET /api/v2/plants/ngp/stock?size=500` returned:

```text
400 application/problem+json
{"type":"https://tools.ietf.org/html/rfc9110#section-15.5.1","title":"One or more validation errors
occurred.","status":400,"errors":{"plant":["The field plant must match the regular expression
'^[A-Z0-9]{4}$'."],"size":["The field size must be between 1 and 100."]},"traceId":"00-…"}
```

That is the same shape as the controller's response, with both errors reported at once. Without a token the endpoint returned `401`; with a token lacking the permission, `403`, even for an invalid plant, because authorization again ran first. The default page size was 25.

Minimal APIs suit small services and new code; controllers suit large APIs with many filters and conventions. Both share routing, authentication, authorization and Problem Details, so a team can use both in one application, as this exercise did.

### Exercise 3 — Transfers between plants

The domain gains the opposite of `Issue`, and a factory for transfer movements:

```csharp
// Stock
public void Receive(int quantity)
{
    if (quantity <= 0)
        throw new ArgumentOutOfRangeException(nameof(quantity), "Quantity must be positive.");

    QtyOnHand += quantity;
    Version++;
}

// StockMovement
public static StockMovement Transfer(Stock stock, int signedQuantity, string userId,
                                     DateTimeOffset at) => new()
{
    Id = Guid.CreateVersion7(at),
    Stock = stock,
    Qty = signedQuantity,                  // negative out of the source, positive into the target
    Type = MovementType.Transfer,
    PostedBy = userId,
    PostedAt = at,
};
```

The request validates the cross-field rule itself:

```csharp
public record TransferRequest(
    [Required, RegularExpression("^[A-Z0-9-]{3,20}$")] string MaterialId,
    [Required, RegularExpression("^[A-Z0-9]{4}$")] string FromPlant,
    [Required, RegularExpression("^[A-Z0-9]{4}$")] string ToPlant,
    [Range(1, 100_000)] int Quantity) : IValidatableObject
{
    public IEnumerable<ValidationResult> Validate(ValidationContext context)
    {
        if (FromPlant == ToPlant)
            yield return new ValidationResult("Source and destination plants must differ",
                                              [nameof(ToPlant)]);
    }
}

public record TransferResponse(int RemainingAtSource, int OnHandAtDestination);
```

The service changes everything in memory and saves once:

```csharp
public async Task<TransferResponse> TransferAsync(TransferRequest request, string userId,
                                                  CancellationToken ct)
{
    string[] plants = [request.FromPlant, request.ToPlant];
    var rows = await db.Stock
        .Where(s => s.MaterialId == request.MaterialId && plants.Contains(s.PlantCode))
        .ToListAsync(ct);                                // one query, both rows tracked

    var source = rows.SingleOrDefault(s => s.PlantCode == request.FromPlant)
                 ?? throw new NotFoundException(
                     $"Stock for {request.MaterialId} in {request.FromPlant} was not found");
    var target = rows.SingleOrDefault(s => s.PlantCode == request.ToPlant);
    if (target is null)                                  // first receipt at this plant
    {
        target = new Domain.Stock(request.MaterialId, request.ToPlant, 0);
        db.Stock.Add(target);                            // state: Added, so INSERT
    }

    source.Issue(request.Quantity);                      // may throw: nothing is saved
    target.Receive(request.Quantity);
    var at = clock.GetUtcNow();
    db.Movements.AddRange(
        StockMovement.Transfer(source, -request.Quantity, userId, at),
        StockMovement.Transfer(target, request.Quantity, userId, at));

    await db.SaveChangesAsync(ct);                   // 2 stock rows, 2 movements, 1 transaction
    return new TransferResponse(source.QtyOnHand, target.QtyOnHand);
}

// StockController
[HttpPost("transfers")]
[Authorize(Policy = Permissions.InventoryIssue)]
public Task<TransferResponse> Transfer(TransferRequest request, CancellationToken ct) =>
    inventory.TransferAsync(request, User.FindFirstValue("sub")!, ct);
```

Inside the namespace `Inventory.Api.Features.Stock`, the bare name `Stock` refers to that namespace, not to the entity, hence `new Domain.Stock(…)`. The tests showed:

- transferring 4 from NGP1 (10 on hand) to WRD1 (no record) returned `{"remainingAtSource":6,"onHandAtDestination":4}`, created the WRD1 row and wrote movements of −4 and +4;
- transferring 7 more returned `409`, and neither row nor the movement table changed;
- the same plant on both sides returned `400` with `"errors":{"ToPlant":["Source and destination plants must differ"]}`.

Two improvements are worth discussing in review. Two transfers in opposite directions between the same plants lock rows in different orders. With pessimistic locking, always lock in a fixed order, for example by plant code, to avoid deadlocks; with this optimistic version, one of them gets a 409. And a business would normally record a transfer as goods in transit rather than arriving instantly (Chapter 45).

### Exercise 4 — The captive cache

On the test server the `StockCache` singleton received the `DbContext` of whichever scope first resolved it, and kept it forever. All requests then share one context. It is not thread-safe, so concurrent requests sometimes fail with "A second operation was started on this context instance". Its change tracker never empties, so memory grows and data goes stale. Developers' machines run the Development environment, where the container validates scopes when the application is built. There the app stops at start-up with "Cannot consume scoped service 'Inventory.Api.Data.InventoryDbContext' from singleton …". Development was right.

Fix 1: inject a factory and create a short-lived context per load. `AddDbContextFactory` registers the factory as a singleton, and the book's check showed it also registers the context itself as scoped, so `InventoryService` keeps working:

```csharp
public sealed class StockCache(IDbContextFactory<InventoryDbContext> contexts)
{
    private readonly ConcurrentDictionary<string, IReadOnlyList<string>> _materials = new();

    public async Task<IReadOnlyList<string>> MaterialsAsync(string plant, CancellationToken ct)
    {
        if (_materials.TryGetValue(plant, out var cached)) return cached;

        await using var db = await contexts.CreateDbContextAsync(ct);   // one context per load
        var materials = await db.Stock.AsNoTracking()
            .Where(s => s.PlantCode == plant)
            .OrderBy(s => s.MaterialId)
            .Select(s => s.MaterialId)
            .ToListAsync(ct);
        return _materials[plant] = materials;
    }
}

// Program.cs: AddDbContextFactory instead of AddDbContext
builder.Services.AddDbContextFactory<InventoryDbContext>(options => options
    .UseNpgsql(builder.Configuration.GetConnectionString("Inventory"))
    .UseSnakeCaseNamingConvention());
builder.Services.AddSingleton<StockCache>();
```

Fix 2: keep `AddDbContext` and create a scope per load, as `LowStockMonitor` does:

```csharp
public sealed class StockCache(IServiceScopeFactory scopes)
{
    private readonly ConcurrentDictionary<string, IReadOnlyList<string>> _materials = new();

    public async Task<IReadOnlyList<string>> MaterialsAsync(string plant, CancellationToken ct)
    {
        if (_materials.TryGetValue(plant, out var cached)) return cached;

        await using var scope = scopes.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<InventoryDbContext>();
        var materials = await db.Stock.AsNoTracking()
            .Where(s => s.PlantCode == plant)
            .OrderBy(s => s.MaterialId)
            .Select(s => s.MaterialId)
            .ToListAsync(ct);
        return _materials[plant] = materials;
    }
}
```

Both versions built in the Development environment and returned the plant's materials; both were run while writing this chapter. Two loads of the same plant at the same moment may both query the database, which is harmless here. The cache also never expires: for data that changes, use `IMemoryCache` with an expiry, or the `HybridCache` library, which adds protection against such stampedes (Chapter 23). Finally, the factory in this chapter's tests validates scopes, so the original bug would have failed the test suite too.

### Exercise 5 — Retrying a write safely

The client sends the key with every attempt, and the retry rule allows a repeat when the request carries one:

```csharp
// SupplierClient: the caller creates the key once per business operation
public async Task RequestReplenishmentAsync(ReplenishmentRequest request, Guid idempotencyKey,
                                            CancellationToken ct)
{
    using var message = new HttpRequestMessage(HttpMethod.Post, "replenishments")
    {
        Content = JsonContent.Create(request),
    };
    message.Headers.Add("Idempotency-Key", idempotencyKey.ToString());
    using var response = await http.SendAsync(message, ct);
    response.EnsureSuccessStatusCode();
}

// SupplierClientRegistration: replaces DisableForUnsafeHttpMethods()
client.AddStandardResilienceHandler(configuration.GetSection("Suppliers:Resilience"))
      .Configure(options =>
      {
          var isTransient = options.Retry.ShouldHandle; // 5xx, 408, 429, network errors, timeouts
          options.Retry.ShouldHandle = async args =>
              await isTransient(args) && IsSafeToRepeat(args.Context.GetRequestMessage());
      });

// Reads can always be repeated; a write only when the server can recognise the repeat
private static bool IsSafeToRepeat(HttpRequestMessage? request) =>
    request is not null &&
    (request.Method == HttpMethod.Get || request.Method == HttpMethod.Head ||
     request.Headers.Contains("Idempotency-Key"));
```

`GetRequestMessage()` comes from the `Polly` namespace. The test replaces `NeverRetriesAWrite`:

```csharp
[Fact]
public async Task RetriesAWriteWithTheSameIdempotencyKey()
{
    var (client, stub) = Create(HttpStatusCode.ServiceUnavailable);
    var key = Guid.CreateVersion7();

    await Assert.ThrowsAsync<HttpRequestException>(
        () => client.RequestReplenishmentAsync(new("BOLT-M8", "NGP1", 100), key, Ct));
    Assert.Equal(4, stub.Calls);
    Assert.Equal(4, stub.Keys.Count);
    Assert.All(stub.Keys, k => Assert.Equal(key.ToString(), k));
}
```

The stub handler records the `Idempotency-Key` header of each request in a `Keys` list. It saw four attempts, each with the same key and the same JSON body, `{"materialId":"BOLT-M8","plantCode":"NGP1","quantity":100}`. The handler re-sends the content correctly on each attempt.

The design matters more than the code. The key belongs to the **business operation**, not to the HTTP attempt: create it when the buyer submits the order, store it with the order, and reuse it if your own process crashes and retries later. A key generated inside `RequestReplenishmentAsync` would protect only against retries within one call. On the receiving side, the server stores each key with its result inside the same transaction as the order, and answers a repeat with the stored result (Chapter 25).

### Exercise 6 — Microsoft Entra ID roles

```csharp
builder.Services.AddAuthentication(JwtBearerDefaults.AuthenticationScheme)
    .AddJwtBearer(options =>
    {
        options.MapInboundClaims = false;
        options.TokenValidationParameters.RoleClaimType = "roles";     // Entra app roles
    });

builder.Services.AddAuthorizationBuilder()
    .AddPolicy(Permissions.InventoryRead, p => p.RequireRole("Inventory.Read"))
    .AddPolicy(Permissions.InventoryIssue, p => p.RequireRole("Inventory.Issue"))
    .SetFallbackPolicy(new AuthorizationPolicyBuilder().RequireAuthenticatedUser().Build());
```

```jsonc
// appsettings.json: values from the API's app registration in Entra ID
"Authentication": {
  "Schemes": {
    "Bearer": {
      "Authority": "https://login.microsoftonline.com/<tenant-id>/v2.0",
      "ValidAudiences": [ "<application-client-id>", "api://inventory-api" ]
    }
  }
}
```

In the controller, record `User.FindFirstValue("oid")` as `PostedBy`. In Entra ID, `sub` is different for each application that receives the token. `oid` identifies the user across the whole tenant, so it joins up with the HR and audit systems.

The book tested the mapping with signed tokens carrying `roles` arrays. With `RoleClaimType = "roles"`, a reader got `200` on the list, `403` on a goods issue, and an issuer got `201`. Without that line, every request got `403`, because `RequireRole` looked for the default role claim type, which these tokens do not contain. The policy names did not change, so no controller changed.

Before writing the configuration, decode a real access token for the API. Do it locally, and never paste production tokens into websites. Check:

- **`iss`**: v2.0 tokens have `https://login.microsoftonline.com/<tenant-id>/v2.0`, but v1.0 tokens have `https://sts.windows.net/<tenant-id>/`. The version depends on the API's app registration (`accessTokenAcceptedVersion`); if it does not match the authority, every token fails issuer validation.
- **`aud`**: v2.0 tokens usually carry the application's client ID, v1.0 tokens its application ID URI. This is why both are listed above.
- **`roles` and `scp`**: app roles appear in `roles`; delegated scopes appear in `scp`. A token obtained by a service with its own credentials has roles but no `scp`.
- **`oid` and `tid`**: the user and the tenant.

### Exercise 7 — .NET 8 to .NET 10

A sensible order, each step in its own pull request where possible:

1. **Inventory.** List every project's `TargetFramework`, the SDK in `global.json`, every package (`dotnet list package --outdated --include-transitive`), the base images in Dockerfiles, and the SDK and runtime used by CI and by every server.
2. **Tests first.** Make sure the suite passes on .NET 8 and covers the main flows; it is your safety net.
3. **SDK and target.** Pin SDK 10.0.x in `global.json`, set `<TargetFramework>net10.0</TargetFramework>`, build, and fix what the compiler and analysers report. Warnings about obsolete APIs show what will break in later versions.
4. **Packages.** Move `Microsoft.AspNetCore.*`, `Microsoft.Extensions.*` and EF Core to 10.0.x, and providers such as Npgsql to the matching major version (10.x). Update the `dotnet-ef` tool. Then add a migration: EF Core may detect model differences after the upgrade, and the generated SQL must be reviewed like any other.
5. **Read the breaking-change lists** for .NET 9 and .NET 10, for both ASP.NET Core and EF Core. This chapter met four in practice:
   - test factories must remove `IDbContextOptionsConfiguration<T>` (EF Core 9);
   - `dotnet test` with the .NET 10 SDK needs the Microsoft Testing Platform opt-in when you use xUnit v3;
   - `BackgroundService.ExecuteAsync` no longer delays start-up;
   - generated OpenAPI documents are version 3.1, which some older client generators do not understand.
6. **Security and audit.** Build with NuGet audit on and warnings as errors. Expect transitive advisories such as the one in this chapter, and fix them with direct references until the parents update.
7. **Runtime and images.** Move CI agents, servers and container base images to the 10.0 runtime at the latest patch.
8. **Verify in a staging environment.** Compare error rates, latency, memory and start-up time with the .NET 8 build; test the authentication flows end to end; then roll out gradually, with the old version ready for rollback.

You are done when no project targets `net8.0`, the build has no warnings, CI and production run the latest 10.0 patch, and the monitoring shows no regression. Add the date of the next upgrade to the team's calendar. .NET 10 is supported until 14 November 2028, and planning for .NET 12 should start well before that date.
