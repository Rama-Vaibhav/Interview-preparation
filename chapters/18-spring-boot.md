# Spring Boot: Enterprise Java Backends

> **Chapter goal:** be productive in a Spring Boot codebase in your first week. That means understanding how the container creates and wires objects and configures infrastructure for you, and building a REST feature with validation, JPA, transactions, security and Problem Details errors. It also means avoiding the classic JPA and transaction traps, testing each layer and running the service in production. The whole chapter builds one small inventory service, the same goods-issue feature as Chapters 16 and 17, so you can compare the three frameworks line by line.

## Why Spring Boot matters — 🔴 P1

Java with Spring is the most common backend stack in large enterprises, banks and IT services companies. It is the usual choice for integration-heavy systems: ERP connectors, approval workflows, reporting services and internal APIs. Whether you will use it at Solar is not known. Chapter 1 found Java in at least one engineering job post, but no evidence of which frameworks the IT teams use. Treat Spring Boot as a high-value skill to have ready, not as a fact about your team.

Three names are easy to confuse:

| Piece | What it is | Examples |
|---|---|---|
| Spring Framework | The core: an inversion-of-control (IoC) container plus modules | Dependency injection, Spring MVC, transactions, `RestClient`, AOP |
| Spring Boot | Opinionated setup on top of the framework | Auto-configuration, starters, embedded Tomcat, Actuator, executable jars |
| Other Spring projects | Libraries built on the framework | Spring Data (repositories), Spring Security, Spring Batch, Spring Integration, Spring Cloud |

| Line | Released | What changed that you will notice |
|---|---|---|
| Boot 2.x | 2018–2022 | `javax.*` packages, Java 8 baseline. Out of open-source support since 2023, but still common in older codebases |
| Boot 3.0 | November 2022 | Java 17 baseline; Jakarta EE, so every `javax.*` import becomes `jakarta.*`; Spring Framework 6 |
| Boot 3.2–3.5 | 2023–2025 | Virtual threads, `RestClient` and `JdbcClient` (3.2); structured logging, graceful shutdown on by default and `@MockitoBean` (3.4) |
| Boot 4.0 | November 2025 | Spring Framework 7 and Spring Security 7, Jakarta EE 11, Hibernate 7, Jackson 3, JUnit 6. Smaller, modular starters and auto-configuration. `@MockBean` removed |
| Boot 4.2 | November 2026 | The current release when this chapter was written; the code here uses 4.2.1 |

> **Professional note:** on day one, find the Boot version (the parent or plugin version in `pom.xml` or `build.gradle`) and the Java version. The differences between Boot 2, 3 and 4 explain most "this tutorial doesn't compile" problems: `javax` against `jakarta` imports, `@MockBean` against `@MockitoBean`, renamed starters and test annotations that moved package.

> **Note:** every listing in this chapter comes from one Maven project. That project was compiled and its 25 tests were run with Spring Boot 4.2.1 on Java 25 (language level 21). Its database migrations were also run against PostgreSQL 19. The one Testcontainers test was compiled but skipped, because no Docker daemon was available.

## How a request flows through a Spring Boot service — 🔴 P1

```mermaid
flowchart TB
    C["Client<br/>Authorization: Bearer token"] --> T["Embedded Tomcat<br/>one (virtual) thread per request"]
    T --> F["Servlet filters<br/>Spring Security: validate the JWT, URL rules"]
    F --> D["DispatcherServlet<br/>finds the handler method"]
    D --> R["Argument resolution<br/>JSON → record, @Valid validation"]
    R --> P1["Controller proxy<br/>@PreAuthorize check"]
    P1 --> CT["@RestController method"]
    CT --> P2["Service proxy<br/>@Transactional: begin"]
    P2 --> S["@Service method<br/>business rules"]
    S --> RP["Spring Data repository<br/>generated implementation"]
    RP --> H["Hibernate<br/>persistence context → SQL"]
    H --> HK["HikariCP connection pool"]
    HK --> DB[("PostgreSQL")]
    R -. "exception" .-> A["@RestControllerAdvice<br/>→ Problem Details JSON"]
    CT -. "exception" .-> A
```

Each box is a place where code runs and a place where something can go wrong. Two details explain many of the surprises later in this chapter:

- **Spring adds behaviour by wrapping your objects in proxies.** Security checks and transactions are implemented by a generated subclass that sits in front of your bean. The proxy only acts on calls that pass through it.
- **The request body is validated during argument resolution, before the controller proxy checks `@PreAuthorize`.** A caller without the permission who sends an invalid body therefore gets `400`, not `403`. The security section shows a test that proves it and explains what to do about it.

## The IoC container and dependency injection — 🔴 P1

The **application context** is a container of **beans**: objects that Spring creates, wires together and manages. At start-up Spring scans your packages for annotated classes, reads `@Bean` methods, applies auto-configuration, builds a dependency graph and creates the beans in the right order. If a dependency is missing or ambiguous, start-up fails immediately, which is far better than failing at 2 a.m. on the first request that needs it.

| Annotation | Put it on | Effect |
|---|---|---|
| `@SpringBootApplication` | The main class | `@Configuration` + `@EnableAutoConfiguration` + `@ComponentScan` of this package and its sub-packages |
| `@Component` | Any class Spring should manage | Found by component scanning; one shared instance (singleton) by default |
| `@Service`, `@Repository`, `@Controller`, `@RestController` | Classes in those roles | Like `@Component`, plus role behaviour: `@Repository` translates persistence exceptions; `@RestController` writes return values as JSON |
| `@Configuration` + `@Bean` | Configuration classes and factory methods | Register objects you cannot annotate: library classes, objects built from properties |
| `@Primary`, `@Qualifier` | Beans and injection points | Choose between several beans of the same type |
| `@Profile("dev")` | Beans or configuration classes | Register them only when that profile is active |
| `@ConfigurationProperties` | A record | Bind a group of properties, type-safe and validated |

```java
// src/main/java/com/example/inventory/InventoryApplication.java
package com.example.inventory;

import java.time.Clock;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.boot.context.properties.ConfigurationPropertiesScan;
import org.springframework.context.annotation.Bean;

@SpringBootApplication
@ConfigurationPropertiesScan
public class InventoryApplication {

    public static void main(String[] args) {
        SpringApplication.run(InventoryApplication.class, args);
    }

    @Bean
    Clock clock() {
        return Clock.systemUTC();          // injected, so tests can use a fixed clock
    }
}
```

The `Clock` bean is a small example of designing for testability. Production code asks the injected clock for the time instead of calling `Instant.now()`, so a test can pass a fixed clock and assert exact timestamps.

**Rules for injection:**

- **Use constructor injection.** A class with one constructor needs no `@Autowired`; Spring calls the constructor with the beans it needs. Dependencies are `final`, visible in one place, and a unit test can call the constructor directly. Field injection (`@Autowired private StockRepository stock;`) hides dependencies and forces tests to use reflection or a Spring context.
- **Keep singletons stateless.** One instance of each service serves every request thread at the same time. A field such as `private String currentUser;` in a service is a data race: one user's request can see another user's value. Pass request data as parameters.
- **Inject all implementations when you need a strategy.** Spring can inject every bean of a type as a `List` or a `Map`:

```java
public interface NotificationSender {
    String channel();                                   // "email", "sms", "teams"
    void send(String recipient, String message);
}

@Service
public class Notifier {

    private final Map<String, NotificationSender> byChannel;

    public Notifier(List<NotificationSender> senders) { // every implementation, injected
        this.byChannel = senders.stream()
                .collect(Collectors.toMap(NotificationSender::channel, s -> s));
    }

    public void notify(String channel, String recipient, String message) {
        var sender = byChannel.get(channel);
        if (sender == null) {
            throw new IllegalArgumentException("Unknown channel: " + channel);
        }
        sender.send(recipient, message);
    }
}
```

Adding a WhatsApp channel later means adding one class; `Notifier` does not change. This is the open/closed principle with the container doing the registration (Chapter 39).

### Configuration properties and profiles

Group your own settings into a validated record instead of scattering `@Value("${...}")` through the code:

```java
@Validated
@ConfigurationProperties(prefix = "inventory")
public record InventoryProperties(
        @NotEmpty List<@Pattern(regexp = "[A-Z0-9]{4}") String> plants,
        @NotNull Duration reservationTimeout,
        @Min(1) @Max(500) int maxPageSize) { }
```

```yaml
inventory:
  plants: [NGP1, WRD1]
  reservation-timeout: 15m          # "15m" becomes Duration.ofMinutes(15)
  max-page-size: 100
```

`@ConfigurationPropertiesScan` on the application class registers the record. Kebab-case keys bind to camel-case components (`reservation-timeout` to `reservationTimeout`). Invalid values stop start-up with a report naming each property. With `plants: [ngp1]` and `max-page-size: 5000`, binding fails with "Binding validation errors on inventory", listing `plants[0]` ("must match "[A-Z0-9]{4}"") and `maxPageSize` ("must be less than or equal to 500"). A typo in production configuration is caught at deployment, not by the first user.

Spring reads properties from many sources. When the same key appears twice, the higher source wins:

| Priority | Source | Typical use |
|---|---|---|
| 1 (highest) | Command-line arguments, `--server.port=9090` | One-off overrides |
| 2 | Java system properties, `-Dserver.port=9090` | JVM options in scripts |
| 3 | Environment variables: `SPRING_DATASOURCE_URL` maps to `spring.datasource.url` | Containers, Kubernetes, CI |
| 4 | `application-{profile}.yml` for each active profile | Environment-specific defaults |
| 5 (lowest) | `application.yml` | Defaults for every environment |

Activate profiles with `SPRING_PROFILES_ACTIVE=prod` or `--spring.profiles.active=prod`. Use profiles for real differences between environments, such as a local database URL or verbose logging in development. Never use them to switch business behaviour.

> **Security:** secrets (database passwords, client secrets, API keys) never go into `application.yml` in Git. Read them from environment variables injected by the platform, or from a secret store (HashiCorp Vault, AWS Secrets Manager, Azure Key Vault) through `spring.config.import`. This project's `application.yml` refers to `${DATABASE_PASSWORD:}` and contains no secret.

## Auto-configuration and starters — 🔴 P1

A **starter** is a curated dependency set: add `spring-boot-starter-data-jpa` and you get Spring Data JPA, Hibernate, the HikariCP pool and the JDBC support, in versions that work together. **Auto-configuration** then creates the beans those libraries need, with sensible defaults, unless you have defined them yourself.

Each auto-configuration class is listed in a `META-INF/spring/org.springframework.boot.autoconfigure.AutoConfiguration.imports` file inside Boot's jars. Each one is guarded by **conditions**:

| Condition | Meaning | Example |
|---|---|---|
| `@ConditionalOnClass` | A class is on the classpath | Configure a `DataSource` only if JDBC classes are present |
| `@ConditionalOnMissingBean` | You have not defined this bean yourself | Your own `ObjectMapper` or `DataSource` replaces Boot's |
| `@ConditionalOnProperty` | A property has a value | `spring.threads.virtual.enabled=true` |
| `@ConditionalOnBean` | Another bean exists | Health indicators for the beans you actually have |
| `@ConditionalOnWebApplication` | The application is a web application | Configure the embedded server |

The rule to remember: **your bean wins**. Auto-configuration backs off when you define a bean of the same type.

**Debugging auto-configuration.** Start the application with `--debug` (or `debug=true`) and Boot prints a *conditions evaluation report*. The report lists every auto-configuration that matched ("Positive matches") or did not ("Negative matches"), and why. When start-up fails, read the failure analysis Boot prints. This project hit a real Boot 4 example. The supplier client needs a `RestClient.Builder` bean, which Boot 4 only auto-configures when the `spring-boot-starter-restclient` starter is present. Without it, start-up stopped with:

```text
***************************
APPLICATION FAILED TO START
***************************

Description:

Parameter 0 of method supplierRestClient in com.example.inventory.supplier.SupplierClient$Config
required a bean of type 'org.springframework.web.client.RestClient$Builder' that could not be found.

Action:

Consider defining a bean of type 'org.springframework.web.client.RestClient$Builder' in your configuration.
```

> **Common mistake:** following a Boot 3 tutorial on a Boot 4 project and expecting a bean that never appears. Boot 4 split auto-configuration into smaller modules that arrive with their own starters. When Boot "should" provide a bean and does not, check the starter first. The old names still resolve for now: `spring-boot-starter-web` exists in 4.2.1 but is deprecated in favour of `spring-boot-starter-webmvc`. Others are gone: `spring-boot-starter-aop` stopped at a 4.0 milestone and is now `spring-boot-starter-aspectj`.

The starters this project uses:

| Starter | Brings | Used here for |
|---|---|---|
| `spring-boot-starter-webmvc` | Spring MVC, embedded Tomcat, Jackson 3 | REST controllers |
| `spring-boot-starter-validation` | Hibernate Validator (Bean Validation) | `@Valid`, `@NotBlank`, `@Pattern` |
| `spring-boot-starter-data-jpa` | Spring Data JPA, Hibernate 7, HikariCP | Entities and repositories |
| `spring-boot-starter-flyway` + `flyway-database-postgresql` | Flyway, run at start-up | Schema migrations |
| `spring-boot-starter-security-oauth2-resource-server` | Spring Security, JWT decoding | Bearer-token authentication |
| `spring-boot-starter-actuator` | Health, info and metrics endpoints; Micrometer | Probes and monitoring |
| `spring-boot-starter-restclient` | `RestClient.Builder` auto-configuration | Calling the supplier service |
| `micrometer-registry-prometheus` | Prometheus metrics format | `/actuator/prometheus` |
| `postgresql` (runtime) | JDBC driver | The production database |
| `…-webmvc-test`, `…-data-jpa-test`, `…-security-test`, `spring-boot-testcontainers`, `testcontainers-postgresql`, `h2` (test scope) | JUnit 6, AssertJ, Mockito, MockMvc, slice tests, containers, an in-memory database | Tests |

```xml
<!-- pom.xml (excerpt) -->
<parent>
  <groupId>org.springframework.boot</groupId>
  <artifactId>spring-boot-starter-parent</artifactId>
  <version>4.2.1</version>              <!-- manages the versions of Spring and its libraries -->
</parent>
<properties>
  <java.version>21</java.version>
</properties>
<dependencies>
  <dependency>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-webmvc</artifactId>   <!-- no version: the parent decides -->
  </dependency>
  <dependency>
    <groupId>org.postgresql</groupId>
    <artifactId>postgresql</artifactId>
    <scope>runtime</scope>
  </dependency>
  <dependency>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-webmvc-test</artifactId>
    <scope>test</scope>
  </dependency>
  <!-- … the other starters from the table above … -->
</dependencies>
<build>
  <plugins>
    <plugin>                             <!-- packages the executable jar -->
      <groupId>org.springframework.boot</groupId>
      <artifactId>spring-boot-maven-plugin</artifactId>
    </plugin>
  </plugins>
</build>
```

| Task | Maven | Gradle |
|---|---|---|
| Run locally | `./mvnw spring-boot:run` | `./gradlew bootRun` |
| Run the tests | `./mvnw test` | `./gradlew test` |
| Also run integration tests (`*IT`) | `./mvnw verify`, with the Failsafe plugin added to the build | `./gradlew check`, with a separate test task |
| Build the executable jar | `./mvnw package`, giving `target/*.jar` | `./gradlew bootJar`, giving `build/libs/*.jar` |
| See the dependency tree | `./mvnw dependency:tree` | `./gradlew dependencies` |
| Run the jar | `java -jar target/inventory-service-0.1.0.jar` | `java -jar build/libs/…` |

Use the wrapper scripts (`mvnw`, `gradlew`) committed in the repository, so that everyone builds with the same Maven or Gradle version.

The project is organised **by feature**, not by layer. Everything about stock lives in one package, so a change to goods issues touches one folder:

```text
inventory-service/
├── pom.xml
└── src/
    ├── main/java/com/example/inventory/
    │   ├── InventoryApplication.java
    │   ├── common/      ApiExceptionHandler, NotFoundException
    │   ├── security/    SecurityConfig
    │   ├── stock/       Stock, StockMovement, repositories, InventoryService,
    │   │                StockController, StockDtos, StockReportQueries
    │   ├── po/          PurchaseOrder, PurchaseOrderLine, PurchaseOrderRepository
    │   └── supplier/    SupplierClient
    ├── main/resources/
    │   ├── application.yml
    │   └── db/migration/  V1__create_stock.sql, V2__create_purchase_order.sql
    └── test/java/com/example/inventory/   one test class per concern
```

## Building the goods-issue feature — 🔴 P1

The requirement is the same as in Chapters 16 and 17. A storekeeper issues material from a plant's stock to a cost centre. Stock must never go negative, every issue is recorded as a movement, and two storekeepers issuing the last units at the same moment must not both succeed. Here the design uses JPA entities, a repository with a row lock and a declarative transaction.

### Step 1: the schema, owned by Flyway

```sql
-- src/main/resources/db/migration/V1__create_stock.sql
CREATE TABLE stock (
    id           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    material_id  VARCHAR(20) NOT NULL,
    plant_code   VARCHAR(4)  NOT NULL,
    qty_on_hand  INTEGER     NOT NULL CHECK (qty_on_hand >= 0),
    version      BIGINT      NOT NULL DEFAULT 0,
    CONSTRAINT uq_stock_material_plant UNIQUE (material_id, plant_code)
);

CREATE TABLE stock_movement (
    id            UUID PRIMARY KEY,
    stock_id      BIGINT       NOT NULL REFERENCES stock (id),
    qty           INTEGER      NOT NULL,
    movement_type VARCHAR(20)  NOT NULL,
    cost_center   VARCHAR(10),
    posted_by     VARCHAR(100) NOT NULL,
    posted_at     TIMESTAMP WITH TIME ZONE NOT NULL
);

CREATE INDEX ix_stock_movement_stock_posted ON stock_movement (stock_id, posted_at);
```

- `GENERATED ALWAYS AS IDENTITY` gives database-generated keys and rejects explicitly supplied IDs.
- The `CHECK (qty_on_hand >= 0)` constraint repeats the business rule in the database. If a bug or a manual script bypasses the Java code, the database still refuses negative stock. This is defence in depth.
- The unique constraint makes "one stock row per material and plant" a fact the database enforces.
- `version` supports optimistic locking, `TIMESTAMP WITH TIME ZONE` stores instants unambiguously, and the index serves the obvious query "movements of this stock, newest first".

### Step 2: entities

```java
// src/main/java/com/example/inventory/stock/Stock.java
package com.example.inventory.stock;

import jakarta.persistence.*;

@Entity
@Table(name = "stock",
       uniqueConstraints = @UniqueConstraint(columnNames = {"material_id", "plant_code"}))
public class Stock {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "material_id", nullable = false, length = 20)
    private String materialId;

    @Column(name = "plant_code", nullable = false, length = 4)
    private String plantCode;

    @Column(name = "qty_on_hand", nullable = false)
    private int qtyOnHand;

    @Version                                  // optimistic locking: incremented on every update
    private long version;

    protected Stock() { }                     // required by JPA

    public Stock(String materialId, String plantCode, int qtyOnHand) {
        this.materialId = materialId;
        this.plantCode = plantCode;
        this.qtyOnHand = qtyOnHand;
    }

    /** The business rule lives with the data it protects: stock never goes negative. */
    public void issue(int quantity) {
        if (quantity <= 0) {
            throw new IllegalArgumentException("quantity must be positive");
        }
        if (quantity > qtyOnHand) {
            throw new InsufficientStockException(materialId, plantCode, quantity, qtyOnHand);
        }
        qtyOnHand -= quantity;
    }

    public Long getId() { return id; }
    public String getMaterialId() { return materialId; }
    public String getPlantCode() { return plantCode; }
    public int getQtyOnHand() { return qtyOnHand; }
    public long getVersion() { return version; }
}
```

- `@Entity` maps the class to the `stock` table; `@Column` names make the mapping explicit, which `ddl-auto: validate` then checks against the real schema at start-up.
- JPA needs a no-argument constructor to create instances when loading rows; `protected` keeps it out of your own code.
- `@Version` turns on optimistic locking: Hibernate adds `AND version = ?` to every update and increments the value.
- `issue()` is a **domain method**. The rule "stock never goes negative" lives with the data it protects, so every caller gets it and a plain unit test can check it without Spring. An entity with only getters and setters, and every rule in services, is the *anaemic domain model*: it works, but the rules end up scattered and duplicated.

```java
// src/main/java/com/example/inventory/stock/StockMovement.java
package com.example.inventory.stock;

import java.time.Instant;
import java.util.UUID;

import jakarta.persistence.*;

@Entity
@Table(name = "stock_movement")
public class StockMovement {

    public enum Type { RECEIPT, ISSUE, TRANSFER, ADJUSTMENT }

    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    private UUID id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "stock_id")
    private Stock stock;

    @Column(nullable = false)
    private int qty;

    @Enumerated(EnumType.STRING)
    @Column(name = "movement_type", nullable = false, length = 20)
    private Type type;

    @Column(name = "cost_center", length = 10)
    private String costCenter;

    @Column(name = "posted_by", nullable = false, length = 100)
    private String postedBy;

    @Column(name = "posted_at", nullable = false)
    private Instant postedAt;

    protected StockMovement() { }

    public static StockMovement issue(Stock stock, int quantity, String costCenter,
                                      String userId, Instant at) {
        var m = new StockMovement();
        m.stock = stock;
        m.qty = -quantity;                       // issues are negative movements
        m.type = Type.ISSUE;
        m.costCenter = costCenter;
        m.postedBy = userId;
        m.postedAt = at;
        return m;
    }

    public UUID getId() { return id; }
    public Stock getStock() { return stock; }
    public int getQty() { return qty; }
    public Type getType() { return type; }
    public String getCostCenter() { return costCenter; }
    public String getPostedBy() { return postedBy; }
    public Instant getPostedAt() { return postedAt; }
}
```

- `@ManyToOne(fetch = FetchType.LAZY)`: JPA's default for to-one associations is **eager**, which loads the related row every time, often with an extra query. Make every to-one association lazy and fetch what each use case needs (see the JPA section).
- `@Enumerated(EnumType.STRING)` stores `ISSUE`, not `1`. The default, `ORDINAL`, stores the position in the enum, so reordering the constants silently corrupts existing data.
- `GenerationType.UUID` generates a random UUID in Java before the insert. Random UUIDs scatter inserts across a B-tree index. Hibernate 7 can generate time-ordered UUIDv7 values instead, with `@UuidGenerator(style = UuidGenerator.Style.VERSION_7)`, and PostgreSQL 18 and later has a built-in `uuidv7()` function.
- The static factory `issue(...)` makes the sign convention explicit: issues are negative movements.

```java
// src/main/java/com/example/inventory/stock/InsufficientStockException.java
package com.example.inventory.stock;

public class InsufficientStockException extends RuntimeException {

    private final String materialId;
    private final int requested;
    private final int available;

    public InsufficientStockException(String materialId, String plantCode,
                                      int requested, int available) {
        super("Cannot issue %d of %s in %s: only %d available"
                .formatted(requested, materialId, plantCode, available));
        this.materialId = materialId;
        this.requested = requested;
        this.available = available;
    }

    public String materialId() { return materialId; }
    public int requested() { return requested; }
    public int available() { return available; }
}
```

```java
// src/main/java/com/example/inventory/common/NotFoundException.java
package com.example.inventory.common;

public class NotFoundException extends RuntimeException {
    public NotFoundException(String message) {
        super(message);
    }
}
```

Both extend `RuntimeException`. That choice matters for transactions, as you will see: by default Spring rolls back on unchecked exceptions only.

### Step 3: repositories

```java
// src/main/java/com/example/inventory/stock/StockRepository.java
package com.example.inventory.stock;

import java.util.Optional;

import jakarta.persistence.LockModeType;

import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;

public interface StockRepository extends JpaRepository<Stock, Long> {

    // Derived query: Spring Data writes the JPQL from the method name
    Page<Stock> findByPlantCode(String plantCode, Pageable pageable);

    // SELECT ... FOR UPDATE: other transactions wait until we commit
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select s from Stock s where s.materialId = :materialId and s.plantCode = :plantCode")
    Optional<Stock> findForUpdate(String materialId, String plantCode);
}
```

```java
// src/main/java/com/example/inventory/stock/StockMovementRepository.java
package com.example.inventory.stock;

import java.util.UUID;

import org.springframework.data.jpa.repository.JpaRepository;

public interface StockMovementRepository extends JpaRepository<StockMovement, UUID> {
}
```

You write interfaces; Spring Data generates the implementations at start-up. `JpaRepository` already provides `save`, `findById`, `findAll(Pageable)`, `deleteById`, `count` and `flush`.

| Repository method | What Spring Data generates |
|---|---|
| `findByPlantCode(String plant, Pageable page)` | `where s.plantCode = ?1`, with `LIMIT`/`OFFSET` and `ORDER BY` from the `Pageable`, plus a `count` query for the total |
| `findByPlantCodeAndQtyOnHandLessThan(String plant, int qty)` | `where s.plantCode = ?1 and s.qtyOnHand < ?2` |
| `existsByMaterialId(String materialId)` | An existence query that stops at the first match |
| `findTop10ByPlantCodeOrderByQtyOnHandAsc(String plant)` | `order by s.qtyOnHand asc`, limited to 10 rows |
| `@Query("select s from Stock s where …")` | Exactly your JPQL. JPQL names entities and fields, not tables and columns |

`@Lock(LockModeType.PESSIMISTIC_WRITE)` turns the query into `SELECT … FOR UPDATE`. On PostgreSQL that row stays locked until the transaction ends, so a second transaction asking for the same row waits.

> **When not to use:** a derived method name with more than about three conditions is unreadable; switch to `@Query`. For dynamic search screens with many optional filters, use Spring Data `Specification`s, Querydsl or plain SQL with `JdbcClient` instead of dozens of `findBy…` variants.

### Step 4: request and response types

```java
// src/main/java/com/example/inventory/stock/StockDtos.java
package com.example.inventory.stock;

import java.util.List;
import java.util.UUID;

import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Positive;
import jakarta.validation.constraints.Size;

public final class StockDtos {

    private StockDtos() { }

    public record GoodsIssueRequest(
            @NotBlank @Pattern(regexp = "[A-Z0-9-]{3,20}") String materialId,
            @NotBlank @Pattern(regexp = "[A-Z0-9]{4}") String plantCode,
            @Positive @Max(100_000) int quantity,
            @NotBlank @Size(max = 10) String costCenter) { }

    public record GoodsIssueResponse(UUID id, int remaining) { }

    public record StockView(String materialId, String plantCode, int qtyOnHand) {
        static StockView of(Stock s) {
            return new StockView(s.getMaterialId(), s.getPlantCode(), s.getQtyOnHand());
        }
    }

    public record PageResponse<T>(List<T> items, int page, int size, long total) { }
}
```

Never accept or return entities in controllers:

- **Mass assignment.** Binding JSON straight into an entity lets a client set fields you never meant to expose, such as `qtyOnHand` or `version`.
- **Lazy loading during serialisation.** Jackson walks the lazy associations, which triggers queries, fails outside a transaction or recurses forever.
- **Coupling.** Every schema change becomes an API change.

Records make good DTOs: immutable, concise, and supported by Jackson and Bean Validation. `PageResponse` is deliberate too. Returning a Spring Data `Page` directly produces a JSON shape the framework does not promise to keep; Spring Data logs a warning that "Serializing PageImpl instances as-is is not supported".

### Step 5: the service, where rules and the transaction boundary live

```java
// src/main/java/com/example/inventory/stock/InventoryService.java
package com.example.inventory.stock;

import java.time.Clock;

import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.example.inventory.common.NotFoundException;
import com.example.inventory.stock.StockDtos.GoodsIssueRequest;
import com.example.inventory.stock.StockDtos.GoodsIssueResponse;
import com.example.inventory.stock.StockDtos.PageResponse;
import com.example.inventory.stock.StockDtos.StockView;

@Service
public class InventoryService {

    private final StockRepository stock;
    private final StockMovementRepository movements;
    private final Clock clock;

    // Constructor injection: the dependencies are explicit, final and easy to fake in tests
    public InventoryService(StockRepository stock, StockMovementRepository movements,
                            Clock clock) {
        this.stock = stock;
        this.movements = movements;
        this.clock = clock;
    }

    @Transactional(readOnly = true)
    public PageResponse<StockView> list(String plantCode, Pageable pageable) {
        Page<Stock> page = stock.findByPlantCode(plantCode, pageable);
        return new PageResponse<>(page.map(StockView::of).getContent(),
                page.getNumber(), page.getSize(), page.getTotalElements());
    }

    @Transactional
    public GoodsIssueResponse issue(GoodsIssueRequest request, String userId) {
        Stock s = stock.findForUpdate(request.materialId(), request.plantCode())
                .orElseThrow(() -> new NotFoundException("Stock for %s in %s was not found"
                        .formatted(request.materialId(), request.plantCode())));

        // Throws InsufficientStockException, a RuntimeException: the transaction rolls back
        s.issue(request.quantity());

        StockMovement movement = movements.save(StockMovement.issue(
                s, request.quantity(), request.costCenter(), userId, clock.instant()));

        // No stock.save(s): the entity is managed, so Hibernate writes
        // the change when the transaction commits (dirty checking)
        return new GoodsIssueResponse(movement.getId(), s.getQtyOnHand());
    }
}
```

Read `issue` step by step:

1. `@Transactional` makes the method one database transaction: everything commits or nothing does.
2. `findForUpdate` locks the stock row, so a concurrent issue of the same material waits here.
3. `s.issue(...)` applies the rule. If it throws, nothing has been written and the transaction rolls back.
4. `movements.save(...)` registers the new movement with the persistence context.
5. There is no `stock.save(s)`. The entity was loaded in this transaction, so it is *managed*: at commit Hibernate compares it with the state it loaded and writes `UPDATE stock … WHERE id = ? AND version = ?` for the changed quantity. This is called **dirty checking**.

`list` is `@Transactional(readOnly = true)`. This tells Hibernate that nothing will change, so it can skip dirty checking and flushing. It also documents intent for the next reader.

### Step 6: the controller

```java
// src/main/java/com/example/inventory/stock/StockController.java
package com.example.inventory.stock;

import java.net.URI;

import jakarta.validation.Valid;
import jakarta.validation.constraints.Pattern;

import org.springframework.data.domain.Pageable;
import org.springframework.data.web.PageableDefault;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.servlet.support.ServletUriComponentsBuilder;

import com.example.inventory.stock.StockDtos.GoodsIssueRequest;
import com.example.inventory.stock.StockDtos.GoodsIssueResponse;
import com.example.inventory.stock.StockDtos.PageResponse;
import com.example.inventory.stock.StockDtos.StockView;

@RestController
@RequestMapping("/api")
public class StockController {

    private final InventoryService inventory;

    public StockController(InventoryService inventory) {
        this.inventory = inventory;
    }

    @GetMapping("/plants/{plant}/stock")
    @PreAuthorize("hasAuthority('inventory:read')")
    public PageResponse<StockView> list(
            @PathVariable @Pattern(regexp = "[A-Z0-9]{4}") String plant,
            @PageableDefault(size = 25, sort = "materialId") Pageable pageable) {
        return inventory.list(plant, pageable);
    }

    @PostMapping("/goods-issues")
    @PreAuthorize("hasAuthority('inventory:issue')")
    public ResponseEntity<GoodsIssueResponse> issue(
            @Valid @RequestBody GoodsIssueRequest request,
            @AuthenticationPrincipal Jwt jwt) {
        GoodsIssueResponse result = inventory.issue(request, jwt.getSubject());
        URI location = ServletUriComponentsBuilder.fromCurrentContextPath()
                .path("/api/goods-issues/{id}").buildAndExpand(result.id()).toUri();
        return ResponseEntity.created(location).body(result);
    }
}
```

- The controller only translates between HTTP and the service: no queries, no business rules.
- `@Pattern` on a `@PathVariable` is validated by Spring MVC itself (built in since Spring Framework 6.1); no `@Validated` annotation on the class is needed.
- `Pageable` binds `?page=0&size=25&sort=materialId,desc`. `@PageableDefault` applies when the client sends nothing. Spring silently caps `size` at 2000 by default; lower `spring.data.web.pageable.max-page-size` if the screen never needs that many rows.
- `@AuthenticationPrincipal Jwt jwt` gives you the validated token; `jwt.getSubject()` is the user ID recorded on the movement.
- `ResponseEntity.created(location)` returns `201 Created` with a `Location` header, as REST conventions expect (Chapter 25).

```http
POST /api/goods-issues HTTP/1.1
Authorization: Bearer eyJhbGciOi…
Content-Type: application/json

{"materialId":"BOLT-M8","plantCode":"NGP1","quantity":4,"costCenter":"CC100"}
```

```http
HTTP/1.1 201 Created
Location: http://localhost/api/goods-issues/3f2b8c1e-5d4a-4b7e-9c2d-1a2b3c4d5e6f
Content-Type: application/json

{"id":"3f2b8c1e-5d4a-4b7e-9c2d-1a2b3c4d5e6f","remaining":6}
```

### Step 7: errors as Problem Details

```java
// src/main/java/com/example/inventory/common/ApiExceptionHandler.java
package com.example.inventory.common;

import java.net.URI;
import java.util.Map;
import java.util.Objects;

import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.HttpStatusCode;
import org.springframework.http.ProblemDetail;
import org.springframework.http.ResponseEntity;
import org.springframework.orm.ObjectOptimisticLockingFailureException;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.context.request.WebRequest;
import org.springframework.web.servlet.mvc.method.annotation.ResponseEntityExceptionHandler;

import com.example.inventory.stock.InsufficientStockException;

@RestControllerAdvice
public class ApiExceptionHandler extends ResponseEntityExceptionHandler {

    private static final String TYPE_BASE = "https://errors.example.com/";

    @ExceptionHandler(NotFoundException.class)
    ProblemDetail notFound(NotFoundException ex) {
        return problem(HttpStatus.NOT_FOUND, "not-found", "Not found", ex.getMessage());
    }

    @ExceptionHandler(InsufficientStockException.class)
    ProblemDetail insufficientStock(InsufficientStockException ex) {
        ProblemDetail pd = problem(HttpStatus.CONFLICT, "insufficient-stock",
                "Insufficient stock", ex.getMessage());
        pd.setProperty("materialId", ex.materialId());
        pd.setProperty("requested", ex.requested());
        pd.setProperty("available", ex.available());
        return pd;
    }

    @ExceptionHandler(ObjectOptimisticLockingFailureException.class)
    ProblemDetail concurrentChange(ObjectOptimisticLockingFailureException ex) {
        return problem(HttpStatus.CONFLICT, "concurrent-change", "Changed by someone else",
                "The record was changed by another user. Reload it and try again.");
    }

    // Add field-level errors to the default 400 response for invalid request bodies
    @Override
    protected ResponseEntity<Object> handleMethodArgumentNotValid(
            MethodArgumentNotValidException ex, HttpHeaders headers,
            HttpStatusCode status, WebRequest request) {
        ProblemDetail pd = ex.getBody();
        pd.setType(URI.create(TYPE_BASE + "validation"));
        pd.setTitle("The request is invalid");
        pd.setProperty("errors", ex.getBindingResult().getFieldErrors().stream()
                .map(fe -> Map.of(
                        "field", fe.getField(),
                        "message", Objects.requireNonNullElse(fe.getDefaultMessage(), "invalid")))
                .toList());
        return handleExceptionInternal(ex, pd, headers, status, request);
    }

    private static ProblemDetail problem(HttpStatus status, String code, String title,
                                         String detail) {
        ProblemDetail pd = ProblemDetail.forStatusAndDetail(status, detail);
        pd.setType(URI.create(TYPE_BASE + code));
        pd.setTitle(title);
        return pd;
    }
}
```

`ResponseEntityExceptionHandler` already maps about twenty Spring MVC exceptions to `ProblemDetail` responses. These include `405 Method Not Allowed`, `415 Unsupported Media Type`, missing parameters and unreadable JSON. Subclassing it means you only add your own exceptions and refine the defaults. (Boot can register a plain default handler with `spring.mvc.problemdetails.enabled=true`, which is off by default. Your own subclass gives you control over `type` URIs and extra fields.)

These are the responses the tests actually received, formatted for reading:

```json
{"type":"https://errors.example.com/validation", "title":"The request is invalid",
 "status":400, "detail":"Invalid request content.",
 "errors":[{"field":"costCenter","message":"must not be blank"},
           {"field":"quantity","message":"must be greater than 0"}]}
```

```json
{"type":"https://errors.example.com/insufficient-stock", "title":"Insufficient stock",
 "status":409, "detail":"Cannot issue 4 of BOLT-M8 in NGP1: only 3 available",
 "materialId":"BOLT-M8", "requested":4, "available":3}
```

Malformed JSON gets `{"detail":"Failed to read request","status":400,"title":"Bad Request"}`, with no parser internals leaked. An invalid path variable (`/api/plants/ngp/stock`) gets `{"detail":"Validation failure","status":400,"title":"Bad Request"}`. The status is right, but there is no hint about which parameter was wrong; Exercise 2 fixes that. Do not rely on the order of entries in `errors`: the validator reports violations as a set.

### Step 8: configuration

```yaml
# src/main/resources/application.yml
spring:
  application:
    name: inventory-service
  datasource:
    url: ${DATABASE_URL:jdbc:postgresql://localhost:5432/inventory}
    username: ${DATABASE_USER:inventory}
    password: ${DATABASE_PASSWORD:}
    hikari:
      maximum-pool-size: 10
  jpa:
    open-in-view: false            # no lazy loading during view rendering
    hibernate:
      ddl-auto: validate           # Flyway owns the schema; Hibernate only checks it
  threads:
    virtual:
      enabled: true                # Java 21+: one virtual thread per request
  security:
    oauth2:
      resourceserver:
        jwt:
          issuer-uri: ${OIDC_ISSUER_URI:https://login.example.com/realms/plant}
  lifecycle:
    timeout-per-shutdown-phase: 20s
server:
  shutdown: graceful
management:
  endpoints:
    web:
      exposure:
        include: health,info,prometheus
  endpoint:
    health:
      probes:
        enabled: true              # /actuator/health/liveness and /readiness
logging:
  structured:
    format:
      console: ecs                 # one JSON object per line (Elastic Common Schema)
```

| Setting | Why |
|---|---|
| `${DATABASE_URL:jdbc:postgresql://localhost:5432/inventory}` | Value from the environment, with a local default for development; no secrets in the file |
| `hikari.maximum-pool-size: 10` | The pool size limits how many requests can use the database at once (see the production section) |
| `open-in-view: false` | Boot's default is `true`, and Boot logs a warning about it at start-up; the JPA section explains why you want it off |
| `ddl-auto: validate` | Flyway creates the schema; Hibernate only checks that entities and tables agree, and refuses to start if not |
| `threads.virtual.enabled: true` | Each request runs on a Java 21 virtual thread |
| `issuer-uri` | Where Spring Security finds the identity provider's discovery document and signing keys |
| `server.shutdown: graceful`, `timeout-per-shutdown-phase: 20s` | Finish in-flight requests on shutdown (graceful is already the default; it is written out for the reader) |
| `exposure.include: health,info,prometheus` | Only these Actuator endpoints exist over HTTP |
| `logging.structured.format.console: ecs` | One JSON object per log line, ready for Elasticsearch or Loki |

## Validation — 🔴 P1

| Constraint | Checks | Note |
|---|---|---|
| `@NotNull` | Not `null` | Use on objects and wrappers; primitives cannot be `null` |
| `@NotBlank` | Not `null`, not empty, not only whitespace | The usual choice for required strings |
| `@Size(min, max)` | Length of strings, size of collections | Match the database column length |
| `@Min`, `@Max`, `@Positive`, `@PositiveOrZero` | Numeric ranges | Put an upper bound on every quantity |
| `@Pattern(regexp)` | The whole string matches the regex | Codes, identifiers |
| `@Email`, `@Past`, `@Future` | Formats and dates | `@Email` is a loose syntax check, not proof the address exists |
| `@Valid` | Cascades into nested objects and list elements | Without it, nested DTOs are not validated |

**Where validation runs:**

- `@Valid @RequestBody` validates the body during argument resolution and raises `MethodArgumentNotValidException` (our `400` with `errors`).
- Constraints directly on `@PathVariable` and `@RequestParam` parameters are validated by Spring MVC's built-in method validation and raise `HandlerMethodValidationException`. Older code puts `@Validated` on the controller class for this. Since Spring Framework 6.1 that is no longer needed; remove it to avoid validating twice.
- On services, `@Validated` on the class enables method validation through a proxy and raises `ConstraintViolationException`. Use this for rules every caller must respect, including message consumers and scheduled jobs.

Cross-field rules fit on the record itself:

```java
public record TransferRequest(
        @NotBlank String materialId,
        @NotBlank String fromPlant,
        @NotBlank String toPlant,
        @Positive int quantity) {

    @AssertTrue(message = "source and destination plants must differ")
    boolean isDifferentPlants() {                // reported as the property "differentPlants"
        return fromPlant == null || !fromPlant.equals(toPlant);
    }
}
```

Validating `new TransferRequest("BOLT-M8", "NGP1", "NGP1", 5)` produces exactly one violation: `differentPlants=source and destination plants must differ`.

> **Pitfall:** validation checks the *shape* of input; it is not authorisation and not a business rule. "Quantity must be positive" belongs in validation. "This user may issue only from their own plant" belongs in authorisation. "There must be enough stock" belongs in the domain and the database.

## JPA and Hibernate: what really happens — 🔴 P1

JPA (Jakarta Persistence) is the specification; Hibernate is the implementation Boot uses; Spring Data JPA generates repositories on top of both. Most JPA trouble comes from not knowing three ideas: the persistence context, fetching, and flushing.

### The persistence context and entity states

```mermaid
stateDiagram-v2
    [*] --> Transient: new Stock(...)
    Transient --> Managed: persist() / save()
    Managed --> Managed: field changed (flush writes an UPDATE)
    Managed --> Detached: transaction ends, clear()
    Detached --> Managed: merge() / save() returns a managed copy
    Managed --> Removed: remove() / delete()
    Removed --> [*]: flush writes the DELETE
```

Inside a transaction, Hibernate keeps a **persistence context**, also called the first-level cache. It is an identity map of every entity loaded so far. Loading the same row twice returns the same Java object with one query. Before commit, and before running a query whose results the pending changes could affect, Hibernate **flushes**. It compares each managed entity with the snapshot it took when loading and writes `UPDATE`s for the differences.

Consequences you will meet:

- Calling `save()` on an entity loaded in the same transaction is unnecessary. It does no harm, but it suggests the author does not know about dirty checking.
- Changing a managed entity *by accident* writes it. Trimming a name "for display" on an entity inside a transaction updates the database.
- The persistence context grows with every entity loaded. A batch job that loads 200,000 rows in one transaction runs out of memory. Process in chunks, and call `flush()` and `clear()` between them.
- Outside a transaction (or after `clear()`), entities are **detached**. Changes to them are not saved unless you merge them back.

The repository test `incrementsTheVersionOnUpdate` in the testing section shows dirty checking at work. `s.issue(4)` followed by a flush increments `version` without any `save()` call.

### Fetching, the N+1 problem and open-in-view

| Association | JPA default | Recommendation |
|---|---|---|
| `@ManyToOne`, `@OneToOne` | Eager | Set `fetch = FetchType.LAZY` |
| `@OneToMany`, `@ManyToMany` | Lazy | Keep lazy |

A lazy association is a placeholder that loads on first access. Access it after the transaction has ended and you get a `LazyInitializationException` ("could not initialize proxy - no Session"). Spring Boot hides this by default with **open-in-view**: it keeps the persistence context, and a database connection, open for the whole web request, including JSON serialisation. That converts a clear error into silent extra queries during serialisation, and it holds a pooled connection for longer than necessary. Set `spring.jpa.open-in-view: false`, as this project does. Then load what each use case needs inside the service and map it to DTOs there.

The classic performance bug is **N+1 queries**: one query loads N parents, then touching each parent's lazy collection runs one more query per parent. The purchase-order part of the project measures it.

```sql
-- src/main/resources/db/migration/V2__create_purchase_order.sql
CREATE TABLE purchase_order (
    id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    number      VARCHAR(10) NOT NULL UNIQUE,
    supplier_id VARCHAR(10) NOT NULL
);

CREATE TABLE purchase_order_line (
    id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    order_id    BIGINT        NOT NULL REFERENCES purchase_order (id),
    material_id VARCHAR(20)   NOT NULL,
    qty         INTEGER       NOT NULL CHECK (qty > 0),
    unit_price  NUMERIC(15,2) NOT NULL CHECK (unit_price >= 0)
);

CREATE INDEX ix_po_supplier ON purchase_order (supplier_id);
CREATE INDEX ix_po_line_order ON purchase_order_line (order_id);
```

```java
// src/main/java/com/example/inventory/po/PurchaseOrder.java
package com.example.inventory.po;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.List;

import jakarta.persistence.*;

@Entity
@Table(name = "purchase_order")
public class PurchaseOrder {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false, unique = true, length = 10)
    private String number;

    @Column(name = "supplier_id", nullable = false, length = 10)
    private String supplierId;

    @OneToMany(mappedBy = "order", cascade = CascadeType.ALL, orphanRemoval = true)
    private List<PurchaseOrderLine> lines = new ArrayList<>();

    protected PurchaseOrder() { }

    public PurchaseOrder(String number, String supplierId) {
        this.number = number;
        this.supplierId = supplierId;
    }

    public void addLine(String materialId, int qty, BigDecimal unitPrice) {
        lines.add(new PurchaseOrderLine(this, materialId, qty, unitPrice));
    }

    public Long getId() { return id; }
    public String getNumber() { return number; }
    public String getSupplierId() { return supplierId; }
    public List<PurchaseOrderLine> getLines() { return lines; }
}
```

```java
// src/main/java/com/example/inventory/po/PurchaseOrderLine.java
package com.example.inventory.po;

import java.math.BigDecimal;

import jakarta.persistence.*;

@Entity
@Table(name = "purchase_order_line")
public class PurchaseOrderLine {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "order_id")
    private PurchaseOrder order;

    @Column(name = "material_id", nullable = false, length = 20)
    private String materialId;

    @Column(nullable = false)
    private int qty;

    @Column(name = "unit_price", nullable = false, precision = 15, scale = 2)
    private BigDecimal unitPrice;

    protected PurchaseOrderLine() { }

    PurchaseOrderLine(PurchaseOrder order, String materialId, int qty, BigDecimal unitPrice) {
        this.order = order;
        this.materialId = materialId;
        this.qty = qty;
        this.unitPrice = unitPrice;
    }

    public String getMaterialId() { return materialId; }
    public int getQty() { return qty; }
    public BigDecimal getUnitPrice() { return unitPrice; }
}
```

```java
// src/main/java/com/example/inventory/po/PurchaseOrderRepository.java
package com.example.inventory.po;

import java.math.BigDecimal;
import java.util.List;

import org.springframework.data.jpa.repository.EntityGraph;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;

public interface PurchaseOrderRepository extends JpaRepository<PurchaseOrder, Long> {

    record PoSummary(String number, long lineCount, BigDecimal total) { }

    // Lines are LAZY: touching po.getLines() later runs one extra query per order (N+1)
    List<PurchaseOrder> findBySupplierId(String supplierId);

    // Fix 1: fetch join loads orders and their lines in one query
    @Query("""
            select distinct po from PurchaseOrder po join fetch po.lines
             where po.supplierId = :supplierId""")
    List<PurchaseOrder> findWithLinesBySupplierId(String supplierId);

    // Fix 2: the same, declared with an entity graph on a derived query
    @EntityGraph(attributePaths = "lines")
    List<PurchaseOrder> findAllBySupplierIdOrderByNumber(String supplierId);

    // Fix 3: a DTO projection: only the data the screen needs, no managed entities
    @Query("""
            select new com.example.inventory.po.PurchaseOrderRepository$PoSummary(
                       po.number, count(l), sum(l.qty * l.unitPrice))
              from PurchaseOrder po join po.lines l
             where po.supplierId = :supplierId
             group by po.number
             order by po.number""")
    List<PoSummary> summariesBySupplier(String supplierId);
}
```

```java
// src/test/java/com/example/inventory/po/PurchaseOrderQueriesTest.java
package com.example.inventory.po;

import static org.assertj.core.api.Assertions.assertThat;

import java.math.BigDecimal;

import org.hibernate.SessionFactory;
import org.hibernate.stat.Statistics;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.data.jpa.test.autoconfigure.DataJpaTest;
import org.springframework.boot.jpa.test.autoconfigure.TestEntityManager;
import org.springframework.test.context.TestPropertySource;

@DataJpaTest
@TestPropertySource(properties = "spring.jpa.properties.hibernate.generate_statistics=true")
class PurchaseOrderQueriesTest {

    @Autowired PurchaseOrderRepository orders;
    @Autowired TestEntityManager em;
    Statistics stats;

    @BeforeEach
    void seedTwentyOrdersWithTwoLinesEach() {
        for (int i = 1; i <= 20; i++) {
            var po = new PurchaseOrder("PO-%03d".formatted(i), "SUP-1");
            po.addLine("BOLT-M8", 10, new BigDecimal("2.50"));
            po.addLine("NUT-M8", 20, new BigDecimal("0.80"));
            em.persist(po);
        }
        em.flush();
        em.clear();                                 // start with an empty persistence context
        stats = em.getEntityManager().getEntityManagerFactory()
                  .unwrap(SessionFactory.class).getStatistics();
        stats.clear();
    }

    @Test
    void lazyLinesCauseNPlusOneQueries() {
        int lines = orders.findBySupplierId("SUP-1").stream()
                          .mapToInt(po -> po.getLines().size()).sum();
        assertThat(lines).isEqualTo(40);
        assertThat(stats.getPrepareStatementCount()).isEqualTo(21); // 1 for orders + 20 for lines
    }

    @Test
    void fetchJoinLoadsEverythingInOneQuery() {
        int lines = orders.findWithLinesBySupplierId("SUP-1").stream()
                          .mapToInt(po -> po.getLines().size()).sum();
        assertThat(lines).isEqualTo(40);
        assertThat(stats.getPrepareStatementCount()).isEqualTo(1);
    }

    @Test
    void entityGraphLoadsEverythingInOneQuery() {
        var list = orders.findAllBySupplierIdOrderByNumber("SUP-1");
        assertThat(list).hasSize(20);
        assertThat(list.stream().mapToInt(po -> po.getLines().size()).sum()).isEqualTo(40);
        assertThat(stats.getPrepareStatementCount()).isEqualTo(1);
    }

    @Test
    void projectionReturnsOnlyWhatTheScreenNeeds() {
        var summaries = orders.summariesBySupplier("SUP-1");
        assertThat(summaries).hasSize(20);
        assertThat(summaries.getFirst().lineCount()).isEqualTo(2);
        // 10 × 2.50 + 20 × 0.80 = 41.00
        assertThat(summaries.getFirst().total()).isEqualByComparingTo("41.00");
        assertThat(stats.getPrepareStatementCount()).isEqualTo(1);
    }
}
```

Measured with Hibernate's statistics on 20 orders with 2 lines each:

| Approach | SQL statements | Notes |
|---|---|---|
| Lazy collection touched in a loop | **21** | 1 for the orders + 1 per order. With 2,000 orders: 2,001 round trips |
| `join fetch` in JPQL | 1 | One joined result. Hibernate removes the duplicate parents itself; `distinct` documents the intent |
| `@EntityGraph(attributePaths = "lines")` | 1 | Same SQL, declared on a derived query |
| DTO projection (`select new …`) | 1 | Only the columns the screen needs; no managed entities, no dirty checking |
| `hibernate.default_batch_fetch_size: 50` (measured separately) | 2 | Loads the lines of up to 50 orders per query. A cheap global safety net, not a substitute for fetching deliberately |

> **Pitfall:** do not combine `join fetch` of a collection with paging. The database cannot apply `LIMIT` to parents when each parent spans several joined rows. Hibernate therefore loads every row and pages in memory, with a warning in the log. For paged screens, page the parent IDs first and then fetch the lines for those IDs, or use batch fetching or a projection.

> **Production failure:** a supplier-performance screen was fast in testing with 15 purchase orders. In production one supplier had 3,000 orders, and the page took 9 seconds. The logs showed 3,001 nearly identical `select … from purchase_order_line where order_id=?` statements. The fix took one `@EntityGraph`. Preventing a repeat took one test that asserts the statement count, like `PurchaseOrderQueriesTest`, so the next refactoring cannot bring the N+1 back unnoticed. (Chapter 24 covers measuring queries with `EXPLAIN ANALYZE`.)

### Writing efficiently

- **ID generation and batching.** With `GenerationType.IDENTITY`, Hibernate must run each `INSERT` immediately to learn the generated key, so it cannot batch inserts. For bulk-insert tables, use a sequence (`GenerationType.SEQUENCE` with `allocationSize` matching the sequence's `INCREMENT BY`) or application-generated UUIDv7 keys. Then set `spring.jpa.properties.hibernate.jdbc.batch_size: 50` and `order_inserts: true`.
- **Bulk updates.** `@Modifying @Query("update Stock s set s.qtyOnHand = 0 where s.plantCode = :plant")` runs one SQL statement. That is fast, but it bypasses the persistence context: managed entities keep stale values (add `clearAutomatically = true`), `@Version` is not incremented unless you write it into the query, and entity callbacks do not run.
- **`equals` and `hashCode`.** Do not generate them from all fields (Lombok's `@Data` does this), and do not include lazy associations. Use a natural business key that never changes, or the ID with care for new entities. Lombok-generated `toString()` methods that print lazy collections also trigger queries or recursion.

### When JPA is the wrong tool

JPA is excellent for loading an aggregate, changing it under business rules and saving it. It is poor at reporting, analytics with window functions, bulk data movement and SQL tuned for one database. For those, write SQL. `JdbcClient` (Spring Framework 6.1+) makes that concise:

```java
// src/main/java/com/example/inventory/stock/StockReportQueries.java
package com.example.inventory.stock;

import java.util.List;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

/** Read-only reporting with plain SQL: no entities, no persistence context. */
@Repository
public class StockReportQueries {

    public record LowStock(String materialId, String plantCode, int qtyOnHand) { }

    private final JdbcClient jdbc;

    public StockReportQueries(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    public List<LowStock> lowStock(String plantCode, int threshold) {
        return jdbc.sql("""
                    select material_id, plant_code, qty_on_hand
                      from stock
                     where plant_code = :plant and qty_on_hand < :threshold
                     order by qty_on_hand, material_id""")
                .param("plant", plantCode)
                .param("threshold", threshold)
                .query(LowStock.class)          // maps material_id to materialId, and so on
                .list();
    }
}
```

```java
// src/test/java/com/example/inventory/stock/StockReportQueriesTest.java
package com.example.inventory.stock;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.jdbc.test.autoconfigure.AutoConfigureTestDatabase;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.test.context.bean.override.mockito.MockitoBean;

import com.example.inventory.stock.StockReportQueries.LowStock;

@SpringBootTest
@AutoConfigureTestDatabase
class StockReportQueriesTest {

    @Autowired StockReportQueries reports;
    @Autowired StockRepository stock;
    @MockitoBean JwtDecoder jwtDecoder;

    @Test
    void listsMaterialsBelowTheThresholdLowestFirst() {
        stock.save(new Stock("GASKET-40", "WRD1", 12));
        stock.save(new Stock("BOLT-M12", "WRD1", 3));
        stock.save(new Stock("NUT-M12", "WRD1", 900));
        stock.save(new Stock("BOLT-M12", "PUN1", 1));     // another plant

        assertThat(reports.lowStock("WRD1", 20)).containsExactly(
                new LowStock("BOLT-M12", "WRD1", 3),
                new LowStock("GASKET-40", "WRD1", 12));
    }
}
```

`query(LowStock.class)` maps the `material_id` column to the `materialId` record component, and so on. Many enterprise Java codebases also use **MyBatis** (SQL in XML or annotations, mapped to objects) or **jOOQ** (type-safe SQL generated from the schema) for the same purpose. If your team's code is full of `<select id="…">` XML files, that is MyBatis.

## Transactions — 🔴 P1

### How `@Transactional` works

```mermaid
sequenceDiagram
    participant C as StockController
    participant P as InventoryService proxy
    participant TM as JpaTransactionManager
    participant S as InventoryService
    participant DB as PostgreSQL
    C->>P: issue(request, user)
    P->>TM: begin
    TM->>DB: borrow a pooled connection, autocommit off
    P->>S: issue(request, user)
    S->>DB: select … for update (row locked)
    S->>S: s.issue(4), then movements.save(...) is queued
    S-->>P: returns, or throws
    alt returned, or threw a checked exception
        P->>TM: commit
        TM->>DB: flush: insert stock_movement, update stock … where version = ?
        TM->>DB: COMMIT (locks released)
    else threw a RuntimeException or Error
        P->>TM: rollback
        TM->>DB: ROLLBACK
    end
    TM->>DB: return the connection to the pool
    P-->>C: result or exception
```

The transaction is started and ended by the **proxy**, not by your method. Everything the proxy cannot see is outside its control. The following test makes the important rules concrete:

```java
// src/test/java/com/example/inventory/stock/TransactionPitfallsTest.java
package com.example.inventory.stock;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.io.IOException;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.jdbc.test.autoconfigure.AutoConfigureTestDatabase;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronizationManager;

@SpringBootTest
@AutoConfigureTestDatabase
class TransactionPitfallsTest {

    static class Pitfalls {
        private final StockRepository stock;

        Pitfalls(StockRepository stock) {
            this.stock = stock;
        }

        @Transactional
        public boolean inTransaction() {
            return TransactionSynchronizationManager.isActualTransactionActive();
        }

        public boolean viaThis() {
            return this.inTransaction();        // a plain Java call: the proxy is bypassed
        }

        @Transactional
        public void saveThenFailChecked() throws IOException {
            stock.save(new Stock("CHK-1", "NGP1", 1));
            throw new IOException("a checked exception");
        }

        @Transactional(rollbackFor = IOException.class)
        public void saveThenFailCheckedWithRule() throws IOException {
            stock.save(new Stock("CHK-2", "NGP1", 1));
            throw new IOException("a checked exception");
        }
    }

    @TestConfiguration
    static class Config {
        @Bean
        Pitfalls pitfalls(StockRepository stock) {
            return new Pitfalls(stock);
        }
    }

    @Autowired Pitfalls pitfalls;
    @Autowired StockRepository stock;
    @MockitoBean JwtDecoder jwtDecoder;

    @Test
    void callsThroughTheProxyRunInATransaction() {
        assertThat(pitfalls.inTransaction()).isTrue();
    }

    @Test
    void selfInvocationRunsWithoutATransaction() {
        assertThat(pitfalls.viaThis()).isFalse();
    }

    @Test
    void checkedExceptionsCommitByDefault() {
        assertThatThrownBy(pitfalls::saveThenFailChecked).isInstanceOf(IOException.class);
        assertThat(stock.findAll()).extracting(Stock::getMaterialId).contains("CHK-1");
    }

    @Test
    void rollbackForMakesThemRollBack() {
        assertThatThrownBy(pitfalls::saveThenFailCheckedWithRule).isInstanceOf(IOException.class);
        assertThat(stock.findAll()).extracting(Stock::getMaterialId).doesNotContain("CHK-2");
    }
}
```

All four tests pass, which shows:

- **Self-invocation bypasses the proxy.** `viaThis()` calls `this.inTransaction()`, a plain Java call on the real object. No transaction starts, even though the target method is annotated. The same applies to `@Async`, `@Cacheable`, `@Retryable` and `@PreAuthorize`: annotations on a method called from the same class do nothing. Move the method into another bean, or use `TransactionTemplate` (Exercise 4).
- **Checked exceptions commit.** `saveThenFailChecked()` throws an `IOException`, and the row it saved is still in the database afterwards.
- **`rollbackFor` changes that.** The same code with `rollbackFor = IOException.class` leaves nothing behind.

| Thrown out of the method | Default outcome | To change it |
|---|---|---|
| `RuntimeException` or `Error` | Rollback | `noRollbackFor = …` |
| Checked exception (`IOException`, any custom `extends Exception`) | **Commit** | `rollbackFor = …`, or for the whole application `@EnableTransactionManagement(rollbackOn = RollbackOn.ALL_EXCEPTIONS)` (Spring Framework 6.2+) |
| An exception caught inside the method | Commit, because nothing was thrown | Rethrow it, or mark the transaction rollback-only |

> **Common mistake:** catching an exception from an inner `@Transactional` method and carrying on. Suppose `OrderService.place()` (transactional) calls `credit.reserve()` (also transactional, so it joins the same transaction), which throws a `RuntimeException`. The proxy around `reserve()` marks the shared transaction rollback-only. Even if `place()` catches the exception and returns normally, the commit fails with `UnexpectedRollbackException: Transaction silently rolled back because it has been marked as rollback-only`. Decide deliberately: let the exception propagate, or give the inner work its own transaction with `REQUIRES_NEW`.

Other proxy limits: private methods are never intercepted; final classes and methods cannot be proxied, which matters in Kotlin, where classes are final by default. Put `@Transactional` on public methods of the class, not on the interface.

### Propagation and isolation

| Propagation | Behaviour | Typical use |
|---|---|---|
| `REQUIRED` (default) | Join the current transaction, or start one | Almost everything |
| `REQUIRES_NEW` | Suspend the current transaction; run in a new, independent one on a **second connection** | Audit or failure records that must survive a rollback; one transaction per item in a batch |
| `MANDATORY` | Fail if no transaction is active | Methods that must be part of a larger unit of work |
| `SUPPORTS` | Join if there is one, otherwise run without | Rare |
| `NOT_SUPPORTED` | Suspend the current transaction; run without one | Slow non-database work called from a transactional method (better: restructure) |
| `NEVER` | Fail if a transaction is active | Guarding methods that call remote systems |
| `NESTED` | A savepoint inside the current transaction | Partial rollback with plain JDBC; rarely used with JPA |

> **Production failure:** `REQUIRES_NEW` holds the outer connection while borrowing a second one. With a pool of 10 and ten concurrent requests that each hold one connection and wait for another, every request waits. None can finish until HikariCP gives up after its 30-second connection timeout with `Connection is not available, request timed out after 30000ms`. Use `REQUIRES_NEW` sparingly and keep the pool larger than the number of nested connections a request can need.

**Isolation.** PostgreSQL's default is `READ COMMITTED`: each statement sees data committed before it started. That is enough when you lock rows explicitly, as `findForUpdate` does. `@Transactional(isolation = Isolation.REPEATABLE_READ)` or `SERIALIZABLE` give stronger guarantees. In exchange, the database may abort a transaction with a serialization failure (SQLSTATE `40001`), which the application must retry. Chapter 24 covers the anomalies each level prevents.

### Keep transactions short, and act after commit

A transaction holds a pooled connection and, after `FOR UPDATE`, row locks. Never call another HTTP service, send email or write files inside it.

> **Production failure:** a purchase-order approval method called a supplier portal's API inside `@Transactional`. One afternoon the portal slowed to 20-second responses. Each approval now held a database connection, and its row locks, for 20 seconds. The pool of 10 emptied, and requests that never touched the supplier failed with `Connection is not available, request timed out after 30000ms`. The fix was to call the remote system before or after the transaction, with timeouts, and keep only the database work inside.

To act only when the data is really committed, publish an event and handle it after commit:

```java
public record StockIssued(String materialId, String plantCode, int remaining) { }

// In InventoryService.issue(), after saving the movement
// (events is an injected ApplicationEventPublisher):
//     events.publishEvent(new StockIssued(s.getMaterialId(), s.getPlantCode(), s.getQtyOnHand()));

@Component
class LowStockAlerts {

    @TransactionalEventListener              // default phase: AFTER_COMMIT
    void on(StockIssued event) {
        if (event.remaining() < 10) {
            // notify purchasing: runs only if the goods issue really committed
        }
    }
}
```

If the listener writes to the database itself, it needs its own transaction. Spring refuses to start if such a listener is annotated with plain `@Transactional`: "@TransactionalEventListener method must not be annotated with @Transactional unless when declared as REQUIRES_NEW or NOT_SUPPORTED". If the process crashes between the commit and the listener, the alert is lost. For messages that must be delivered, use the transactional outbox pattern (Chapter 20).

## Concurrency: optimistic and pessimistic locking — 🔴 P1

Two storekeepers open the same stock record and both issue 6 of the last 10 units. Without protection both read 10, both write 4, and 12 units have left a store that had 10: a **lost update** (Chapter 16 shows the timeline).

```java
// src/test/java/com/example/inventory/stock/ConcurrentIssueTest.java
package com.example.inventory.stock;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.Callable;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.jdbc.test.autoconfigure.AutoConfigureTestDatabase;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.test.context.bean.override.mockito.MockitoBean;

import com.example.inventory.stock.StockDtos.GoodsIssueRequest;

@SpringBootTest
@AutoConfigureTestDatabase
class ConcurrentIssueTest {

    @Autowired InventoryService inventory;
    @Autowired StockRepository stock;
    @Autowired StockMovementRepository movements;
    @MockitoBean JwtDecoder jwtDecoder;

    @Test
    void twoStorekeepersCannotIssueTheSameLastUnits() throws Exception {
        stock.save(new Stock("BOLT-M8", "NGP1", 10));
        Callable<String> issueSix = () -> {
            try {
                var request = new GoodsIssueRequest("BOLT-M8", "NGP1", 6, "CC100");
                inventory.issue(request, "u-" + Thread.currentThread().threadId());
                return "issued";
            } catch (InsufficientStockException e) {
                return "rejected";
            }
        };
        List<String> outcomes = new ArrayList<>();
        try (var pool = Executors.newFixedThreadPool(2)) {
            List<Future<String>> futures = pool.invokeAll(List.of(issueSix, issueSix));
            for (var f : futures) outcomes.add(f.get());
        }
        assertThat(outcomes).containsExactlyInAnyOrder("issued", "rejected");
        assertThat(stock.findAll()).singleElement().extracting(Stock::getQtyOnHand).isEqualTo(4);
        assertThat(movements.count()).isEqualTo(1);
    }
}
```

The test passes. With `findForUpdate`, the second transaction waits at the `SELECT … FOR UPDATE` until the first commits. It then reads 4 units, and the domain rule rejects its request for 6. The result is one movement and 4 units left. Without the lock, the `@Version` column would still save you: both transactions would read version 0. The second `UPDATE … WHERE version = 0` would then match no row, and Hibernate would throw an optimistic-locking exception. Spring translates that into `ObjectOptimisticLockingFailureException`, which the exception handler maps to `409 concurrent-change`.

| Technique | How | Good for | Watch out for |
|---|---|---|---|
| Pessimistic lock | `@Lock(PESSIMISTIC_WRITE)` gives `SELECT … FOR UPDATE` | Short, contended updates of a row (stock, counters, number ranges) | Waiting; deadlocks if transactions lock rows in different orders; set a lock timeout |
| Optimistic lock | `@Version` column checked on update | Edit screens with "think time", low contention | Callers must handle `409` and reload or retry |
| Conditional update | `update … set qty = qty - :n where … and qty >= :n` | Very high throughput on one counter | Bypasses entity rules; check the affected row count (Chapter 16) |
| Database constraint | `CHECK (qty_on_hand >= 0)` | The last line of defence | Gives an error, not a friendly message |

For an edit form that stays open for minutes, a pessimistic lock is wrong, because you cannot hold a database lock while a person thinks. Send the `version` to the client with the data, require it back with the change, and reject the change if the stored version has moved on (Exercise 3). HTTP has a standard form of this: an `ETag` response header and an `If-Match` request header (Chapter 25).

## Database migrations with Flyway — 🔴 P1

Flyway runs the SQL files in `db/migration` in version order at start-up and records each one, with a checksum, in its `flyway_schema_history` table. A new instance applies only the migrations it has not seen.

- **Naming:** `V3__add_bin_location.sql` (versioned; two underscores) and `R__stock_views.sql` (repeatable; re-applied when its checksum changes, useful for views).
- **Never edit an applied migration.** The checksum no longer matches, and Flyway refuses to start (`validate-on-migrate` is on by default). Fix mistakes with a new migration.
- **`ddl-auto: validate` everywhere.** `update` and `create-drop` are for throwaway prototypes. In production they produce unreviewed schema changes, cannot rename or drop safely, and leave you no history.
- **Zero-downtime changes use expand and contract:** add the new nullable column, deploy code that writes both, backfill, switch reads, enforce `NOT NULL`, and drop the old column in a later release (Chapter 24).
- **Several instances starting at once** do not migrate twice: Flyway takes a lock in the database (an advisory lock on PostgreSQL). Large teams often run migrations as a separate deployment step instead, such as a Kubernetes job, so that application start-up stays fast and predictable.
- `flyway clean` (drop everything) is disabled by default (`clean-disabled: true`). Keep it that way.

| | Flyway | Liquibase |
|---|---|---|
| Format | Plain SQL files (`V1__…sql`), optional Java migrations | Changelogs in XML, YAML, JSON or SQL, made of changesets |
| Model | Ordered versions | Changesets identified by ID and author |
| Undoing a change | Write a new forward migration | Rollback blocks; automatic for some change types |
| Often found in | Spring Boot services | Enterprises where DBAs review changelogs; products supporting several databases |

## Security: the service as an OAuth 2.0 resource server — 🔴 P1

The service does not handle passwords or sign-in pages. An identity provider (Keycloak, Microsoft Entra ID, Okta and others) authenticates users and issues signed access tokens. The service only checks the token on each request and decides what the caller may do. Chapter 26 covers the flows; here is the Spring side.

```mermaid
sequenceDiagram
    participant U as Browser or BFF
    participant IdP as Identity provider
    participant API as inventory-service
    U->>IdP: sign in (OIDC authorization code + PKCE)
    IdP-->>U: access token (signed JWT)
    U->>API: POST /api/goods-issues with the token in the Authorization header
    API->>IdP: first request only: discovery document and signing keys (JWKS)
    API->>API: verify signature, exp and nbf, iss (and aud if configured)
    API->>API: claims → authorities, then URL rules and @PreAuthorize
    API-->>U: 201, or 401 (no or invalid token), or 403 (missing permission)
```

```java
// src/main/java/com/example/inventory/security/SecurityConfig.java
package com.example.inventory.security;

import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.security.config.Customizer;
import org.springframework.security.config.annotation.method.configuration.EnableMethodSecurity;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.oauth2.server.resource.authentication.JwtAuthenticationConverter;
import org.springframework.security.oauth2.server.resource.authentication.JwtGrantedAuthoritiesConverter;
import org.springframework.security.web.SecurityFilterChain;

@Configuration
@EnableMethodSecurity                      // enables @PreAuthorize
public class SecurityConfig {

    @Bean
    SecurityFilterChain api(HttpSecurity http) throws Exception {
        http
            .authorizeHttpRequests(auth -> auth
                .requestMatchers("/actuator/health/**").permitAll()
                .anyRequest().authenticated())
            .oauth2ResourceServer(oauth -> oauth.jwt(Customizer.withDefaults()))
            .sessionManagement(s -> s.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
            // Bearer tokens are not sent automatically by browsers, so a stateless
            // token API has no CSRF exposure. Keep CSRF on for cookie sessions.
            .csrf(csrf -> csrf.disable());
        return http.build();
    }

    // Map the token's "permissions" claim, e.g. ["inventory:read"], to authorities
    @Bean
    JwtAuthenticationConverter jwtAuthenticationConverter() {
        var authorities = new JwtGrantedAuthoritiesConverter();
        authorities.setAuthoritiesClaimName("permissions");
        authorities.setAuthorityPrefix("");
        var converter = new JwtAuthenticationConverter();
        converter.setJwtGrantedAuthoritiesConverter(authorities);
        return converter;
    }
}
```

**What Boot and Spring Security do with `issuer-uri`.** Boot creates the JWT decoder lazily. The application starts even if the identity provider is down, and fetches the discovery document and signing keys on the first request that needs them. The keys are cached. Every token is checked for a valid signature, expiry (`exp`, `nbf`, with 60 seconds of allowed clock skew) and issuer (`iss`).

> **Security:** the audience (`aud`) is **not** checked unless you configure it. Without `spring.security.oauth2.resourceserver.jwt.audiences`, any token from the same identity provider is accepted, including tokens issued to a completely different application in your organisation. Always set the audience your API expects.

**From claims to authorities.** By default Spring maps the `scope` or `scp` claim to authorities prefixed `SCOPE_`. This project's identity provider puts permissions such as `inventory:issue` in a `permissions` claim, so the converter maps that claim with no prefix. (Boot offers `…jwt.authorities-claim-name` and `…jwt.authority-prefix` properties for the simple cases.) Spring Security 7 also adds a `FACTOR_BEARER` authority that records *how* the caller authenticated, for its multi-factor rules; do not be surprised to see it when you list a user's authorities.

| Identity provider | Where roles or permissions arrive | Mapping |
|---|---|---|
| Microsoft Entra ID | App roles in `roles`; delegated scopes in `scp`; the user's object ID in `oid` | `roles` with prefix `ROLE_`; principal from `oid` (Exercise 6) |
| Keycloak | Realm roles in `realm_access.roles`; client roles in `resource_access.<client>.roles` | Nested claims need a small custom converter |
| Auth0, Okta | Claims you configure, such as `permissions` or `groups` | Claim name and prefix |

**What the client receives.** The tests show what the client actually receives in each case:

- **No token:** `401` with an empty body and `WWW-Authenticate: Bearer resource_metadata="…/.well-known/oauth-protected-resource"`. Spring Security 7 points clients to the API's OAuth protected-resource metadata.
- **Token without the permission:** `403` with an empty body and `WWW-Authenticate: Bearer error="insufficient_scope", …`.

If your API standard requires Problem Details for these too, configure an `authenticationEntryPoint` and an `accessDeniedHandler` in the filter chain.

**The order of checks matters.** The test `validatesTheBodyBeforeCheckingMethodSecurity` (in the testing section) sends an invalid body with a token that lacks `inventory:issue` and receives `400`, not `403`. `@PreAuthorize` runs when the controller method is called, which is after the body has been read and validated. Usually that is acceptable. If it is not, put the rule in the filter chain, which runs before anything else:

```java
.authorizeHttpRequests(auth -> auth
    .requestMatchers("/actuator/health/**").permitAll()
    .requestMatchers(HttpMethod.POST, "/api/goods-issues").hasAuthority("inventory:issue")
    .requestMatchers(HttpMethod.GET, "/api/plants/*/stock").hasAuthority("inventory:read")
    .anyRequest().authenticated())
```

URL rules are central and run first. Method annotations sit next to the code and can use arguments, for example `@PreAuthorize("@plantAccess.canIssue(authentication, #request.plantCode())")`. Many teams combine them: deny-by-default URL rules for coarse access, method checks for fine-grained rules. Rules about *which data* a user may touch, such as "only their own plant", belong in the service or the query (Chapter 26).

> **Common mistake:** a catch-all `@ExceptionHandler(Exception.class)` in a `@RestControllerAdvice`. Method security signals a denied call by throwing `AuthorizationDeniedException` from the controller method, and the catch-all catches it. In this project, adding such a handler turned the `403` for a missing permission into a `500`. Handle specific exception types, and if you must have a fallback, let `AccessDeniedException` (the parent of `AuthorizationDeniedException`) through or map it to `403`.

**CSRF, sessions and CORS.**

- This API is stateless and reads bearer tokens from a header that browsers never attach automatically, so CSRF protection is off.
- A service that uses **session cookies**, such as a backend-for-frontend, must keep CSRF protection on (Chapter 26).
- CORS matters only when a browser calls the API from another origin. Allow exact origins, never `*` with credentials:

```java
@Bean
CorsConfigurationSource corsConfigurationSource() {
    var cors = new CorsConfiguration();
    cors.setAllowedOrigins(List.of("https://portal.example.com"));
    cors.setAllowedMethods(List.of("GET", "POST", "PUT", "PATCH", "DELETE"));
    cors.setAllowedHeaders(List.of("Authorization", "Content-Type", "X-Correlation-Id"));
    cors.setMaxAge(Duration.ofHours(1));                 // browsers cache the preflight
    var source = new UrlBasedCorsConfigurationSource();
    source.registerCorsConfiguration("/api/**", cors);
    return source;
}
// and in the filter chain: http.cors(Customizer.withDefaults())
```

> **Security:** if a service ever stores passwords itself, use `PasswordEncoderFactories.createDelegatingPasswordEncoder()`, which hashes with bcrypt by default and records the algorithm with each hash so it can be upgraded later. Never store passwords encrypted, unsalted or with MD5 or SHA-256 alone (Chapter 38).

## Calling other services — 🟡 P2

```java
// src/main/java/com/example/inventory/supplier/SupplierClient.java
package com.example.inventory.supplier;

import java.net.http.HttpClient;
import java.time.Duration;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.resilience.annotation.EnableResilientMethods;
import org.springframework.resilience.annotation.Retryable;
import org.springframework.stereotype.Service;
import org.springframework.web.client.ResourceAccessException;
import org.springframework.web.client.RestClient;

@Service
public class SupplierClient {

    public record SupplierStatus(String supplierId, boolean blocked, String reason) { }

    private final RestClient http;

    public SupplierClient(RestClient supplierRestClient) {
        this.http = supplierRestClient;
    }

    // Retry only network failures (timeouts, refused connections), only for a safe GET
    @Retryable(includes = ResourceAccessException.class,
               maxRetries = 2, delay = 300, multiplier = 2, jitter = 100)
    public SupplierStatus status(String supplierId) {
        return http.get()
                .uri("/suppliers/{id}/status", supplierId)
                .retrieve()
                .body(SupplierStatus.class);
    }

    @Configuration
    @EnableResilientMethods                     // activates @Retryable and @ConcurrencyLimit
    static class Config {
        @Bean
        RestClient supplierRestClient(
                RestClient.Builder builder,
                @Value("${suppliers.base-url:https://suppliers.example.com}") String baseUrl) {
            var jdk = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(2)).build();
            var factory = new JdkClientHttpRequestFactory(jdk);
            factory.setReadTimeout(Duration.ofSeconds(5));   // never wait forever
            return builder.baseUrl(baseUrl).requestFactory(factory).build();
        }
    }
}
```

- **Timeouts are mandatory.** Without them, a hung supplier system holds your request threads, and possibly your transactions, forever. Set a short connect timeout and a read timeout that matches the slowest acceptable response.
- **Retry only what is safe to repeat.** The retry covers `ResourceAccessException` (connection refused, timeouts) on a `GET`. Never retry a `POST` that creates something unless the API supports idempotency keys (Chapter 25). Otherwise a timeout after the server did the work creates a duplicate.
- **Back off with jitter.** Here the retry delays start at 300 ms, double each time, and add up to 100 ms of randomness, so that a thousand clients do not retry in lockstep. `@Retryable` and `@ConcurrencyLimit` (a bulkhead that limits concurrent calls) are built into Spring Framework 7 and are activated by `@EnableResilientMethods`. Circuit breakers come from libraries such as Resilience4j.

Spring Framework 7 also supports declarative **HTTP service interfaces**. You describe the remote API as a Java interface and Spring generates the client:

```java
@HttpExchange("/suppliers")
public interface SupplierApi {

    @GetExchange("/{id}/status")
    SupplierStatus status(@PathVariable String id);
}

@Configuration
@ImportHttpServices(group = "suppliers", types = SupplierApi.class)
class HttpServicesConfig { }
```

```yaml
spring:
  http:
    serviceclient:
      suppliers:                       # the group name used above
        base-url: https://suppliers.example.com
        connect-timeout: 2s
        read-timeout: 5s
```

With the base URL pointed at a closed port, calling `status("S1")` on the injected `SupplierApi` failed with a `ResourceAccessException` for `GET http://localhost:1/suppliers/S1/status`. That shows the group configuration is applied. Inject `SupplierApi` like any other bean, and mock it in tests.

## Testing — 🔴 P1

| Level | Annotation | What starts | Use for |
|---|---|---|---|
| Unit | none, or `@ExtendWith(MockitoExtension.class)` | Nothing: plain objects | Business rules in entities and services; milliseconds per test |
| Web slice | `@WebMvcTest` | MVC, controller advice, security, JSON; no services, no database | Status codes, validation, JSON shape, security rules |
| JPA slice | `@DataJpaTest` | Entities, repositories, an embedded database, Flyway | Queries, mappings, constraints, statement counts |
| Full application | `@SpringBootTest` (+ `@AutoConfigureMockMvc`) | Everything | Wiring, transactions, concurrency, end-to-end flows |
| Real database | `@SpringBootTest` + Testcontainers | Everything, plus PostgreSQL in Docker | Database-specific SQL, locking behaviour, migrations |

Most tests should be unit and slice tests; a few full-application tests prove the wiring.

```java
// src/test/java/com/example/inventory/stock/InventoryServiceTest.java
package com.example.inventory.stock;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.Optional;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import com.example.inventory.common.NotFoundException;
import com.example.inventory.stock.StockDtos.GoodsIssueRequest;

@ExtendWith(MockitoExtension.class)
class InventoryServiceTest {

    @Mock StockRepository stock;
    @Mock StockMovementRepository movements;

    final Clock clock = Clock.fixed(Instant.parse("2026-12-18T06:30:00Z"), ZoneOffset.UTC);
    InventoryService service;

    @BeforeEach
    void setUp() {
        service = new InventoryService(stock, movements, clock);
    }

    @Test
    void issuesStockAndRecordsANegativeMovement() {
        when(stock.findForUpdate("BOLT-M8", "NGP1"))
                .thenReturn(Optional.of(new Stock("BOLT-M8", "NGP1", 10)));
        when(movements.save(any(StockMovement.class))).thenAnswer(call -> call.getArgument(0));

        var result = service.issue(new GoodsIssueRequest("BOLT-M8", "NGP1", 4, "CC100"), "u-1");

        assertThat(result.remaining()).isEqualTo(6);
        var saved = ArgumentCaptor.forClass(StockMovement.class);
        verify(movements).save(saved.capture());
        assertThat(saved.getValue().getQty()).isEqualTo(-4);
        assertThat(saved.getValue().getPostedBy()).isEqualTo("u-1");
        assertThat(saved.getValue().getPostedAt()).isEqualTo(clock.instant());
    }

    @Test
    void refusesToIssueMoreThanIsOnHand() {
        when(stock.findForUpdate("BOLT-M8", "NGP1"))
                .thenReturn(Optional.of(new Stock("BOLT-M8", "NGP1", 3)));
        var request = new GoodsIssueRequest("BOLT-M8", "NGP1", 4, "CC100");

        assertThatThrownBy(() -> service.issue(request, "u-1"))
                .isInstanceOf(InsufficientStockException.class)
                .hasMessageContaining("only 3 available");
        verifyNoInteractions(movements);
    }

    @Test
    void reportsUnknownStockAsNotFound() {
        when(stock.findForUpdate("NUT-M10", "NGP1")).thenReturn(Optional.empty());
        var request = new GoodsIssueRequest("NUT-M10", "NGP1", 1, "CC100");

        assertThatThrownBy(() -> service.issue(request, "u-1"))
                .isInstanceOf(NotFoundException.class);
    }
}
```

No Spring at all: the service is created with mocks and a fixed clock. `ArgumentCaptor` checks exactly what was saved, and `verifyNoInteractions(movements)` proves nothing was written when the rule failed.

```java
// src/test/java/com/example/inventory/stock/StockControllerTest.java
package com.example.inventory.stock;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.endsWith;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.util.List;
import java.util.UUID;

import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest;
import org.springframework.context.annotation.Import;
import org.springframework.data.domain.Pageable;
import org.springframework.http.MediaType;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;

import com.example.inventory.security.SecurityConfig;
import com.example.inventory.stock.StockDtos.GoodsIssueResponse;
import com.example.inventory.stock.StockDtos.PageResponse;
import com.example.inventory.stock.StockDtos.StockView;

@WebMvcTest(StockController.class)   // web layer only: controllers, advice, security, JSON
@Import(SecurityConfig.class)
class StockControllerTest {

    @Autowired MockMvc mvc;
    @MockitoBean InventoryService inventory;  // the service is replaced by a Mockito mock
    @MockitoBean JwtDecoder jwtDecoder;       // unused: jwt() below supplies the user

    static final String VALID = """
            {"materialId":"BOLT-M8","plantCode":"NGP1","quantity":4,"costCenter":"CC100"}""";

    @Test
    void createsAGoodsIssue() throws Exception {
        var id = UUID.fromString("3f2b8c1e-5d4a-4b7e-9c2d-1a2b3c4d5e6f");
        when(inventory.issue(any(), eq("u-1"))).thenReturn(new GoodsIssueResponse(id, 6));

        mvc.perform(post("/api/goods-issues")
                        .with(jwt().jwt(t -> t.subject("u-1"))
                                   .authorities(new SimpleGrantedAuthority("inventory:issue")))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(VALID))
           .andExpect(status().isCreated())
           .andExpect(header().string("Location", endsWith("/api/goods-issues/" + id)))
           .andExpect(jsonPath("$.remaining").value(6));
    }

    @Test
    void rejectsInvalidInputWithFieldErrors() throws Exception {
        mvc.perform(post("/api/goods-issues")
                        .with(jwt().authorities(new SimpleGrantedAuthority("inventory:issue")))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(VALID.replace("\"quantity\":4", "\"quantity\":0")))
           .andExpect(status().isBadRequest())
           .andExpect(header().string("Content-Type", "application/problem+json"))
           .andExpect(jsonPath("$.errors[0].field").value("quantity"));
    }

    @Test
    void requiresAuthentication() throws Exception {
        mvc.perform(post("/api/goods-issues")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(VALID))
           .andExpect(status().isUnauthorized());
    }

    @Test
    void requiresThePermission() throws Exception {
        mvc.perform(post("/api/goods-issues")
                        .with(jwt().authorities(new SimpleGrantedAuthority("inventory:read")))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(VALID))
           .andExpect(status().isForbidden());
    }

    @Test
    void mapsInsufficientStockToConflict() throws Exception {
        when(inventory.issue(any(), any()))
                .thenThrow(new InsufficientStockException("BOLT-M8", "NGP1", 4, 3));

        mvc.perform(post("/api/goods-issues")
                        .with(jwt().authorities(new SimpleGrantedAuthority("inventory:issue")))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(VALID))
           .andExpect(status().isConflict())
           .andExpect(jsonPath("$.type").value("https://errors.example.com/insufficient-stock"))
           .andExpect(jsonPath("$.available").value(3));
    }

    @Test
    void listsStockWithADefaultPageSize() throws Exception {
        when(inventory.list(eq("NGP1"), any())).thenReturn(
                new PageResponse<>(List.of(new StockView("BOLT-M8", "NGP1", 10)), 0, 25, 1));

        mvc.perform(get("/api/plants/NGP1/stock")
                        .with(jwt().authorities(new SimpleGrantedAuthority("inventory:read"))))
           .andExpect(status().isOk())
           .andExpect(jsonPath("$.items[0].materialId").value("BOLT-M8"))
           .andExpect(jsonPath("$.total").value(1));

        var pageable = ArgumentCaptor.forClass(Pageable.class);
        verify(inventory).list(eq("NGP1"), pageable.capture());
        assertThat(pageable.getValue().getPageSize()).isEqualTo(25);
    }

    @Test
    void validatesThePlantCodeInThePath() throws Exception {
        mvc.perform(get("/api/plants/ngp/stock")
                        .with(jwt().authorities(new SimpleGrantedAuthority("inventory:read"))))
           .andExpect(status().isBadRequest())
           .andExpect(header().string("Content-Type", "application/problem+json"));
    }

    @Test
    void validatesTheBodyBeforeCheckingMethodSecurity() throws Exception {
        // @PreAuthorize runs when the method is called, after the body has been validated
        mvc.perform(post("/api/goods-issues")
                        .with(jwt().authorities(new SimpleGrantedAuthority("inventory:read")))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(VALID.replace("\"quantity\":4", "\"quantity\":0")))
           .andExpect(status().isBadRequest());
    }
}
```

The `jwt()` post-processor puts an authenticated token with chosen authorities on the request, so no identity provider is needed. The eight tests pin down behaviour that clients depend on:

- the `201` with its `Location` header;
- the Problem Details content type and field errors;
- `401` for a missing token and `403` for a missing permission;
- the `409` mapping;
- the default page size;
- path-variable validation;
- validation running before method security.

```java
// src/test/java/com/example/inventory/stock/StockRepositoryTest.java
package com.example.inventory.stock;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.data.jpa.test.autoconfigure.DataJpaTest;
import org.springframework.boot.jpa.test.autoconfigure.TestEntityManager;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;

@DataJpaTest   // JPA slice: repositories, entities, an embedded database, Flyway
class StockRepositoryTest {

    @Autowired StockRepository stock;
    @Autowired TestEntityManager em;

    @Test
    void findsStockOfOnePlantPageByPage() {
        em.persist(new Stock("BOLT-M8", "NGP1", 10));
        em.persist(new Stock("NUT-M8", "NGP1", 500));
        em.persist(new Stock("BOLT-M8", "PUN1", 7));
        em.flush();

        var page = stock.findByPlantCode("NGP1", PageRequest.of(0, 1, Sort.by("materialId")));

        assertThat(page.getTotalElements()).isEqualTo(2);
        assertThat(page.getContent()).extracting(Stock::getMaterialId).containsExactly("BOLT-M8");
    }

    @Test
    void incrementsTheVersionOnUpdate() {
        var s = em.persistFlushFind(new Stock("BOLT-M8", "NGP1", 10));
        long before = s.getVersion();

        s.issue(4);
        em.flush();                              // dirty checking writes the UPDATE

        assertThat(s.getVersion()).isEqualTo(before + 1);
    }
}
```

`@DataJpaTest` runs each test in a transaction that is rolled back at the end, so tests do not see each other's data. That convenience has a trap: because everything happens in one transaction, lazy loading works in the test even where it would fail in production, and nothing is flushed unless you call `flush()`. The second test flushes explicitly to see the real `UPDATE`.

```java
// src/test/java/com/example/inventory/stock/GoodsIssuePostgresIT.java
package com.example.inventory.stock;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.testcontainers.service.connection.ServiceConnection;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;

import com.example.inventory.stock.StockDtos.GoodsIssueRequest;

@SpringBootTest
@Testcontainers(disabledWithoutDocker = true)    // skipped on machines without Docker
class GoodsIssuePostgresIT {

    @Container
    @ServiceConnection                    // Boot points the DataSource at this container
    static PostgreSQLContainer postgres = new PostgreSQLContainer("postgres:18-alpine");

    @Autowired InventoryService inventory;
    @Autowired StockRepository stock;
    @MockitoBean JwtDecoder jwtDecoder;

    @Test
    void runsTheRealMigrationsAndIssuesStock() {
        stock.save(new Stock("BOLT-M8", "NGP1", 10));
        var result = inventory.issue(new GoodsIssueRequest("BOLT-M8", "NGP1", 4, "CC100"), "u-1");
        assertThat(result.remaining()).isEqualTo(6);
    }
}
```

`@ServiceConnection` points the application's `DataSource` at the container; no URL properties needed. H2 is fast and needs no Docker, but it is not PostgreSQL. `FOR UPDATE` semantics, `JSONB`, partial indexes, `uuidv7()` and many functions differ or do not exist. Run the database-specific tests against a real PostgreSQL container in CI. The `IT` suffix keeps this class out of `mvn test`. Surefire runs `*Test` classes and the Failsafe plugin runs `*IT` classes in `mvn verify`, which keeps the fast suite fast.

**Boot 4 moved the test annotations.** Most "cannot find symbol" errors in upgraded tests come from these new packages:

| Annotation or class | Boot 4 package |
|---|---|
| `@WebMvcTest`, `@AutoConfigureMockMvc` | `org.springframework.boot.webmvc.test.autoconfigure` |
| `@DataJpaTest` | `org.springframework.boot.data.jpa.test.autoconfigure` |
| `TestEntityManager` | `org.springframework.boot.jpa.test.autoconfigure` |
| `@AutoConfigureTestDatabase` | `org.springframework.boot.jdbc.test.autoconfigure` |
| `@MockitoBean` (replaces the removed `@MockBean`) | `org.springframework.test.context.bean.override.mockito` |
| `@ServiceConnection` | `org.springframework.boot.testcontainers.service.connection` |
| `PostgreSQLContainer` (Testcontainers 2, no longer generic) | `org.testcontainers.postgresql` |

> **Professional note:** Spring caches application contexts between test classes with identical configuration. Every distinct combination of `@MockitoBean`s, properties and profiles creates a new context, which can add seconds per class. Keep the set of mocked beans consistent across full-application tests, and prefer slices and plain unit tests.

## Production readiness — 🔴 P1

### Health probes and Actuator

```java
// src/test/java/com/example/inventory/ActuatorEndpointsTest.java
package com.example.inventory;

import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.jdbc.test.autoconfigure.AutoConfigureTestDatabase;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;

@SpringBootTest
@AutoConfigureMockMvc
@AutoConfigureTestDatabase
class ActuatorEndpointsTest {

    @Autowired MockMvc mvc;
    @MockitoBean JwtDecoder jwtDecoder;

    @Test
    void probesAreOpenToThePlatform() throws Exception {
        mvc.perform(get("/actuator/health/liveness"))
           .andExpect(status().isOk())
           .andExpect(jsonPath("$.status").value("UP"));
        mvc.perform(get("/actuator/health/readiness"))
           .andExpect(status().isOk());
    }

    @Test
    void metricsNeedAuthenticationAndUnlistedEndpointsDoNotExist() throws Exception {
        mvc.perform(get("/actuator/prometheus")).andExpect(status().isUnauthorized());
        mvc.perform(get("/actuator/prometheus").with(jwt())).andExpect(status().isOk());
        mvc.perform(get("/actuator/env").with(jwt())).andExpect(status().isNotFound());
    }
}
```

What the endpoints actually returned in this project:

| Request | Without a token | With a token |
|---|---|---|
| `/actuator/health` | `200` `{"groups":["liveness","readiness"],"status":"UP"}` | Same |
| `/actuator/health/liveness`, `/readiness` | `200` `{"status":"UP"}` | Same |
| `/actuator/prometheus` | `401` | `200`, about 25 KB of metrics (`jvm_…`, `http_server_requests_…`, `hikaricp_…`) |
| `/actuator/info` | `401` | `200` `{}` |
| `/actuator/env` | `401` | `404`: not exposed |

- **Liveness** answers "is the process healthy, or should the platform restart it?" **Readiness** answers "should it receive traffic now?" By default both groups contain only the application's own availability state. Never add the database to liveness: a database outage would then restart every instance in a loop. Adding it to readiness (`management.endpoint.health.group.readiness.include: readinessState,db`) takes instances out of the load balancer while the database is unreachable.
- Health details are hidden by default (`show-details: never`); keep it that way on public interfaces.
- Prometheus normally scrapes without a bearer token. Rather than opening `/actuator/prometheus` to everyone, serve Actuator on a separate management port (`management.server.port: 8081`) that is reachable only inside the cluster, and permit it there.

> **Security:** never expose all endpoints (`include: "*"`) on a reachable port. `env` and `configprops` reveal configuration, and `heapdump` contains everything in memory, including passwords and tokens.

### Graceful shutdown, logging and tracing

- **Graceful shutdown** has been the default since Boot 3.4. On `SIGTERM` the server stops accepting new requests and gives in-flight requests up to `timeout-per-shutdown-phase` to finish. In Kubernetes, add a short `preStop` delay so the pod is removed from load balancing before shutdown begins (Chapter 34).
- **Structured logging** (Boot 3.4+): `logging.structured.format.console: ecs` writes one JSON object per line. The test logs of this project looked like `{"@timestamp":"…","log":{"level":"ERROR",…},"service":{"name":"inventory-service"},"message":"…"}`. Log aggregation (Chapter 37) can then search by field instead of parsing text.
- **Tracing**: with Micrometer Tracing and an OpenTelemetry exporter (Boot 4 has a `spring-boot-starter-opentelemetry`), Boot propagates trace context across HTTP calls and adds trace and span IDs to log lines. One request can then be followed across services.
- **Metrics**: Micrometer records `http.server.requests` per endpoint and status, plus JVM, Hikari pool and Tomcat metrics, with no code. Add business metrics such as goods issues per plant with a `MeterRegistry` counter.

### Threads, virtual threads and the connection pool

Without virtual threads, Tomcat serves each request on a platform thread from a pool of at most 200 (`server.tomcat.threads.max`). With `spring.threads.virtual.enabled: true` (Java 21+), each request runs on a cheap virtual thread, so thousands of requests blocked on I/O cost little memory. On Java 21 to 23, a virtual thread blocking inside a `synchronized` block pinned its carrier thread; JDK 24 removed that limitation (JEP 491).

Virtual threads do not create database capacity. With `maximum-pool-size: 10`, at most ten requests use the database at once and the rest wait for a connection. Size the pool from what the database can handle, not from the request rate. Remember that every replica has its own pool: PostgreSQL's default `max_connections` is 100, and 8 replicas with 20 connections each would need 160.

### Packaging and running in containers

`./mvnw package` produced a 64.6 MB executable jar, run with `java -jar`. For container images, Boot can split it into layers ordered by how often they change:

```bash
java -Djarmode=tools -jar target/inventory-service-0.1.0.jar \
     extract --layers --launcher --destination extracted
```

| Layer | Contents in this project | Changes |
|---|---|---|
| `dependencies` | 101 library jars, 62 MB | When a dependency version changes |
| `spring-boot-loader` | The launcher classes, 628 KB | When Boot is upgraded |
| `snapshot-dependencies` | Empty here | Often, during development |
| `application` | Your classes and resources, 160 KB | On every commit |

```dockerfile
FROM eclipse-temurin:25-jdk AS build
WORKDIR /src
COPY . .
RUN ./mvnw -q package -DskipTests \
 && java -Djarmode=tools -jar target/*.jar extract --layers --launcher --destination /layers

FROM eclipse-temurin:25-jre
WORKDIR /app
RUN useradd --system --uid 10001 app
COPY --from=build /layers/dependencies/ ./
COPY --from=build /layers/spring-boot-loader/ ./
COPY --from=build /layers/snapshot-dependencies/ ./
COPY --from=build /layers/application/ ./
USER 10001
ENTRYPOINT ["java", "-XX:MaxRAMPercentage=75", "org.springframework.boot.loader.launch.JarLauncher"]
```

Because the 62 MB of libraries come first, a typical code change rebuilds and pushes only the 160 KB application layer. `-XX:MaxRAMPercentage=75` sizes the heap from the container's memory limit and leaves room for threads, metaspace and buffers. `./mvnw spring-boot:build-image` builds a similar image with Cloud Native Buildpacks, without a Dockerfile. (This Dockerfile was not built while preparing the chapter because no Docker daemon was available. The layer extraction it relies on was run, and produced the four layers in the table.) Chapter 33 covers images in depth; Class Data Sharing, the JDK's ahead-of-time cache and GraalVM native images are options when start-up time matters.

## Spring Boot compared with NestJS, ASP.NET Core and Express — 🔴 P1

| Concept | Spring Boot | NestJS | ASP.NET Core | Express |
|---|---|---|---|---|
| Dependency injection | Application context; `@Service`, `@Bean` | Modules and providers | `IServiceCollection` (`AddScoped`, `AddSingleton`) | None built in |
| Routing | `@RestController`, `@GetMapping` | `@Controller`, `@Get` | Controllers with `[HttpGet]`, or minimal APIs (`app.MapGet`) | `router.get()` |
| Validation | Bean Validation with `@Valid` | Pipes: Standard Schema or class-validator | Data annotations, FluentValidation | Zod in handlers or middleware |
| Error responses | `@RestControllerAdvice`, `ProblemDetail` | Exception filters | Exception-handler middleware, `AddProblemDetails()` | Error-handling middleware |
| Authentication and authorisation | Security filter chain, `@PreAuthorize` | Guards | Authentication and authorization middleware, `[Authorize(Policy = …)]` | Middleware |
| Data access | Spring Data JPA (Hibernate), `JdbcClient`, MyBatis | TypeORM, Prisma, Drizzle, `pg` | Entity Framework Core, Dapper | Any library |
| Transactions | Declarative `@Transactional` | Explicit | Explicit (`BeginTransaction`), `TransactionScope` | Explicit |
| Configuration | `application.yml`, profiles, environment variables | `@nestjs/config` | `appsettings.json`, environments, environment variables | dotenv plus a schema |
| Health and metrics | Actuator, Micrometer | Terminus, prom-client | Health-check middleware, OpenTelemetry | Libraries |
| Tests | `@WebMvcTest`, `@DataJpaTest`, `@SpringBootTest` | Testing module, Supertest | `WebApplicationFactory`, xUnit | Supertest |

The concepts transfer almost one to one. The biggest practical difference is transactions. Spring's declarative `@Transactional` is convenient and full of proxy subtleties, while the others make you open and commit transactions explicitly.

## Common mistakes and professional practice — 🔴 P1

> **Common mistake:** returning JPA entities from controllers. You leak fields, trigger lazy loading during serialisation and couple the API to the schema. Map to DTOs inside the service.

> **Common mistake:** leaving `open-in-view` on and associations eager "because it works". It works with 15 rows in development and fails with 3,000 in production. Turn open-in-view off, make associations lazy, and fetch deliberately per use case.

> **Common mistake:** calling remote systems, sending email or sleeping inside `@Transactional`. Connections and locks are held for the whole time. Keep transactions to database work, and use after-commit events.

> **Common mistake:** `@Transactional` on a private method, or calling an annotated method from the same class, and believing it works. The proxy never sees the call.

> **Common mistake:** `ddl-auto: update` in any shared environment. Use migrations and `validate`.

> **Common mistake:** field injection and stateful singletons. Use constructor injection and pass request data as parameters.

> **Common mistake:** printing whole entities in logs (`log.info("saved {}", order)`). This triggers lazy loading and writes personal or commercial data into logs. Log IDs.

**Code review checklist for Spring Boot:**

- Controllers thin, DTOs at the boundary, `@Valid` on bodies, constraints on parameters?
- Transaction boundaries on service methods, short, with no remote calls inside? Checked exceptions considered?
- Associations lazy, queries checked for N+1 (statement-count tests for important screens)?
- Concurrency considered: locking or versioning where two users can change the same row?
- A Flyway migration for every schema change; no edits to applied migrations?
- Every endpoint authenticated and authorised; audience configured; no catch-all handler hiding `403`?
- Timeouts on every outbound call; retries only for idempotent operations?
- Actuator exposure minimal; probes configured; secrets from the environment, never from Git?
- Tests at the right level: unit for rules, slices for web and JPA, a few full-application tests, Testcontainers for database-specific behaviour?

## Explain it

**30 seconds:** "Spring Boot is the standard way to build Java backends on the Spring Framework. The container creates and wires the application's objects, which it calls beans, through constructor injection. Starters and auto-configuration provide infrastructure such as the web server, database pool, JPA and security with sensible defaults that back off when you define your own beans. I build a feature as a thin REST controller, a transactional service holding the rules, Spring Data repositories over JPA entities, Flyway migrations for the schema, and a controller advice that returns Problem Details."

**60 seconds, add:** "The traps are mostly about proxies and JPA. `@Transactional` works through a proxy: self-invocation bypasses it, and checked exceptions commit unless you configure rollback. I keep transactions short, with no remote calls inside. With JPA I keep associations lazy, turn off open-in-view, and fix N+1 queries with fetch joins, entity graphs or projections, checking statement counts in tests. For concurrent updates I use pessimistic locks on contended rows and `@Version` for edit screens. The service is an OAuth 2.0 resource server that validates the issuer and audience and maps claims to permissions. I test rules with plain unit tests, the web layer with `@WebMvcTest`, queries with `@DataJpaTest` and database specifics with Testcontainers. In production it runs with health probes, structured logs, metrics, graceful shutdown and a correctly sized connection pool."

## Discussion questions

- *What does `@SpringBootApplication` do?* → It marks the class as configuration, enables auto-configuration, and scans its own package and sub-packages for components. Classes outside that package tree are not found.
- *How does auto-configuration decide what to create?* → Each auto-configuration class is guarded by conditions (class on the classpath, bean missing, property set). If you define a bean of the same type, Boot backs off. The `--debug` report shows every decision.
- *Why can a `@Transactional` method run without a transaction?* → It was called from the same object (self-invocation), it is private, or the bean was not created by Spring (`new`). In each case the call never passes through the proxy.
- *What is dirty checking, and what are its risks?* → Hibernate compares managed entities with their loaded snapshots at flush time and writes the changes automatically. The risk is accidental writes from modifying an entity, and memory growth in large transactions.
- *How do you find and fix N+1 queries?* → Look for many identical queries in SQL logs or traces, and assert statement counts in tests. Fix with fetch joins, entity graphs, projections, or batch fetching as a safety net.
- *Optimistic or pessimistic locking?* → Pessimistic for short, contended updates such as stock. Optimistic with `@Version` for edits with human think time, returning `409` on conflict.
- *What must a resource server validate in a JWT?* → Signature, expiry, issuer and audience. Map claims to authorities explicitly, and deny by default.
- *What changes when moving from Boot 3 to Boot 4?* → New starter names and modules (for example `webmvc`, `restclient`), Jackson 3, Hibernate 7, JUnit 6, Testcontainers 2, test annotations in new packages, `@MockBean` removed in favour of `@MockitoBean`.

## Revision notes

- Beans, application context, component scanning from the main class's package; constructor injection; stateless singletons; `List`/`Map` injection for strategies.
- `@ConfigurationProperties` records with validation; property precedence (command line > system properties > environment > profile files > `application.yml`); secrets never in Git.
- Auto-configuration: conditions, back-off when you define a bean, `--debug` report, failure analysis. Boot 4: modular starters (`spring-boot-starter-restclient` for `RestClient.Builder`).
- Feature shape: controller (HTTP only) → transactional service (rules) → Spring Data repository → entities; DTO records; `ProblemDetail` via `ResponseEntityExceptionHandler` subclass.
- JPA: persistence context, dirty checking, flush; to-one associations default to eager, so make them lazy; open-in-view off; N+1 measured 21 statements against 1 with fetch join, entity graph or projection, or 2 with batch fetching.
- Transactions: proxy-based; self-invocation and private methods bypass it; checked exceptions commit unless `rollbackFor`; `REQUIRES_NEW` uses a second connection; keep transactions short; `@TransactionalEventListener` for after-commit work.
- Locking: `PESSIMISTIC_WRITE` = `SELECT … FOR UPDATE`; `@Version` gives `ObjectOptimisticLockingFailureException`, mapped to `409`.
- Flyway: versioned files, never edit applied ones, `ddl-auto: validate`, expand and contract.
- Security: resource server with `issuer-uri` (lazy key loading), audience must be configured, claims → authorities, `@PreAuthorize` runs after body validation, catch-all handlers turn `403` into `500`.
- Production: liveness and readiness probes, minimal Actuator exposure, graceful shutdown, structured logs, Micrometer, virtual threads limited by the pool, layered jars.

## Exercises

1. **[Build, Easy]** Add `GET /api/plants/{plant}/stock/{materialId}` returning one `StockView`. Validate both path variables, return `404` Problem Details for unknown stock, and require `inventory:read`. Write the `@WebMvcTest` tests first.
2. **[Build, Medium]** The `400` for an invalid path variable says only "Validation failure". Override the right method in `ApiExceptionHandler` so that it returns `type` `…/validation` with an `errors` list of `{parameter, message}`, like body errors.
3. **[Build, Medium]** Physical stock counts: add `PUT /api/stock/{id}/count` with body `{"counted": 7, "version": 3}`. It replaces the quantity, returns the difference and the new version, and rejects the request with `409` if the stock has changed since the client read version 3. Require `inventory:count`.
4. **[Debug, Medium]** A nightly import calls `importOne(row)` for each row from `importAll(rows)` in the same class. `importOne` is annotated `@Transactional(propagation = REQUIRES_NEW)` so that a failed row rolls back alone. After a run, rows that failed half-way are still partly in the database. Explain why, and fix it without creating a new class.
5. **[Debug, Medium]** A supplier screen takes 4 seconds; the logs show hundreds of `select … from purchase_order_line where order_id=?`. Diagnose it, fix it two ways, add a mitigation that protects other screens, and write the test that stops it coming back.
6. **[Design, Medium]** Your organisation uses Microsoft Entra ID. Tokens for the inventory API carry app roles such as `Inventory.Issue` in a `roles` claim, and the user's object ID in `oid`. Configure the issuer, the audience and the mapping so that `@PreAuthorize("hasRole('Inventory.Issue')")` works and movements record the object ID. What should you check in a real token before writing the configuration?
7. **[Migrate, Medium]** You are asked to upgrade a Boot 3.5 service to Boot 4.2. List what you expect to break or change, in the order you would tackle it, and how you would know the upgrade is done.

<!-- SOLUTIONS -->

### Exercise 1 — One stock record

Tests first, in a `@WebMvcTest` like `StockControllerTest`:

- `GET /api/plants/NGP1/stock/BOLT-M8` with `inventory:read` returns `200` and the record;
- a material the service reports as missing returns `404` with `type` `https://errors.example.com/not-found`;
- a token without the permission gets `403`;
- `/api/plants/ngp/stock/BOLT-M8` gets `400`.

Then the code:

```java
// StockRepository: a derived query
Optional<Stock> findByPlantCodeAndMaterialId(String plantCode, String materialId);

// InventoryService
@Transactional(readOnly = true)
public StockView get(String plantCode, String materialId) {
    return stock.findByPlantCodeAndMaterialId(plantCode, materialId)
            .map(StockView::of)
            .orElseThrow(() -> new NotFoundException("Stock for %s in %s was not found"
                    .formatted(materialId, plantCode)));
}

// StockController
@GetMapping("/plants/{plant}/stock/{materialId}")
@PreAuthorize("hasAuthority('inventory:read')")
public StockView get(@PathVariable @Pattern(regexp = "[A-Z0-9]{4}") String plant,
                     @PathVariable @Pattern(regexp = "[A-Z0-9-]{3,20}") String materialId) {
    return inventory.get(plant, materialId);
}
```

The existing `NotFoundException` handler produces the `404`. This solution and its tests were run against the project, and all passed.

### Exercise 2 — Errors for invalid parameters

Constraint violations on path variables and query parameters raise `HandlerMethodValidationException`, which `ResponseEntityExceptionHandler` handles in `handleHandlerMethodValidationException`. Override it in `ApiExceptionHandler` (with `import org.springframework.web.method.annotation.HandlerMethodValidationException;`):

```java
@Override
protected ResponseEntity<Object> handleHandlerMethodValidationException(
        HandlerMethodValidationException ex, HttpHeaders headers,
        HttpStatusCode status, WebRequest request) {
    ProblemDetail pd = ex.getBody();
    pd.setType(URI.create(TYPE_BASE + "validation"));
    pd.setTitle("The request is invalid");
    pd.setProperty("errors", ex.getParameterValidationResults().stream()
            .flatMap(result -> {
                String name = Objects.requireNonNullElse(
                        result.getMethodParameter().getParameterName(), "unknown");
                return result.getResolvableErrors().stream()
                        .map(error -> Map.of(
                                "parameter", name,
                                "message", Objects.requireNonNullElse(
                                        error.getDefaultMessage(), "invalid")));
            })
            .toList());
    return handleExceptionInternal(ex, pd, headers, status, request);
}
```

With this override, `GET /api/plants/ngp/stock` returned:

```json
{"type":"https://errors.example.com/validation", "title":"The request is invalid",
 "status":400, "detail":"Validation failure",
 "errors":[{"parameter":"plant","message":"must match \"[A-Z0-9]{4}\""}]}
```

Parameter names come from the compiled class files; the Spring Boot parent POM compiles with `-parameters`, which is why `plant` appears instead of `arg0`.

### Exercise 3 — Physical count with optimistic locking

Add a domain method to `Stock`:

```java
/** A physical count replaces the book quantity. Returns the difference for the movement. */
public int recount(int counted) {
    if (counted < 0) {
        throw new IllegalArgumentException("a counted quantity cannot be negative");
    }
    int difference = counted - qtyOnHand;
    qtyOnHand = counted;
    return difference;
}
```

Then a service and a controller:

```java
@Service
public class StockCountService {

    public record StockCount(@PositiveOrZero @Max(1_000_000) int counted, long version) { }
    public record CountResult(int qtyOnHand, int difference, long version) { }

    private final StockRepository stock;

    public StockCountService(StockRepository stock) {
        this.stock = stock;
    }

    @Transactional
    public CountResult recount(long stockId, StockCount request) {
        Stock s = stock.findById(stockId).orElseThrow(
                () -> new NotFoundException("Stock %d was not found".formatted(stockId)));
        if (s.getVersion() != request.version()) {      // changed since the client read it
            throw new ObjectOptimisticLockingFailureException(Stock.class, stockId);
        }
        int difference = s.recount(request.counted());
        stock.flush();                                  // write now, so the new version is known
        return new CountResult(s.getQtyOnHand(), difference, s.getVersion());
    }
}

@RestController
@RequestMapping("/api/stock")
public class StockCountController {

    private final StockCountService counts;

    public StockCountController(StockCountService counts) {
        this.counts = counts;
    }

    @PutMapping("/{id}/count")
    @PreAuthorize("hasAuthority('inventory:count')")
    public CountResult count(@PathVariable long id, @Valid @RequestBody StockCount request) {
        return counts.recount(id, request);
    }
}
```

Why compare explicitly? Hibernate checks the version *it loaded*, not a value you copy into the entity, so the client's version must be compared by hand. The `@Version` check at `UPDATE` time still protects the short window between your comparison and the commit. The existing handler maps the exception to `409 concurrent-change`.

When run, counting stock of 10 to 7 with version 0 returned `CountResult[qtyOnHand=7, difference=-3, version=1]`. Repeating the request with version 0 threw `ObjectOptimisticLockingFailureException`, the quantity stayed 7, and the controller test received `409`. In a real system, also record an `ADJUSTMENT` movement for the difference, so the stock history explains the change.

### Exercise 4 — The import that half-commits

`importAll` calls `importOne` on `this`, so the call does not pass through the proxy and `REQUIRES_NEW` is ignored. `importOne` then runs without any transaction of its own. Each repository call commits separately, because Spring Data repository methods are transactional by themselves. A row whose second step fails therefore leaves its first write behind. A test reproduced it: after importing one good row and one failing row with the buggy code, the failing row's stock record was still in the database.

Fix it with a `TransactionTemplate`, which makes the transaction explicit and works for calls inside the same class:

```java
public class StockImportService {

    private final TransactionTemplate tx;
    private final StockRepository stock;

    public StockImportService(PlatformTransactionManager txManager, StockRepository stock) {
        this.tx = new TransactionTemplate(txManager);
        this.tx.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
        this.stock = stock;
    }

    public ImportReport importAll(List<StockRow> rows) {
        var failures = new ArrayList<String>();
        for (StockRow row : rows) {
            try {
                tx.executeWithoutResult(status -> importOne(row));   // one transaction per row
            } catch (RuntimeException e) {
                failures.add(row.materialId() + ": " + e.getMessage());
            }
        }
        return new ImportReport(rows.size() - failures.size(), failures);
    }

    private void importOne(StockRow row) {
        stock.save(new Stock(row.materialId(), row.plantCode(), row.qty()));
        // … the second step, which may fail; the whole row then rolls back
    }
}
```

With this version the failing row left nothing behind, and the good row was committed. The alternative fix is to move `importOne` into a separate bean, so the call passes through that bean's proxy. For very large imports, commit in chunks of a few hundred rows rather than one transaction per row; Spring Batch provides chunking, restart and skip policies.

### Exercise 5 — N+1 on the supplier screen

**Diagnosis.** One query loads the orders; then each order's lazy `lines` collection is loaded separately when the screen (or the JSON serialiser, if open-in-view is on) touches it. That is N+1, with N being the number of orders.

**Fixes:**

- A fetch join (`findWithLinesBySupplierId`) or an entity graph (`findAllBySupplierIdOrderByNumber`) loads everything in one statement.
- If the screen shows totals only, the `PoSummary` projection is better still: one statement and no entities.

In this project the measured result was 21 statements before and 1 after, for 20 orders.

**Mitigation.** Set `spring.jpa.properties.hibernate.default_batch_fetch_size: 50`. Measured on the same data, the unchanged lazy code dropped from 21 statements to 2. Keep `open-in-view: false`, so lazy loading cannot hide in serialisation.

**Regression test.** Assert the statement count with Hibernate statistics, as in `PurchaseOrderQueriesTest`. If a later change brings the N+1 back, the build fails.

### Exercise 6 — Microsoft Entra ID

Configuration:

```yaml
spring:
  security:
    oauth2:
      resourceserver:
        jwt:
          issuer-uri: https://login.microsoftonline.com/${ENTRA_TENANT_ID}/v2.0
          audiences: ${ENTRA_API_AUDIENCE}     # client ID or App ID URI, as in real tokens
```

```java
@Bean
JwtAuthenticationConverter jwtAuthenticationConverter() {
    var roles = new JwtGrantedAuthoritiesConverter();
    roles.setAuthoritiesClaimName("roles");          // Entra ID app roles
    roles.setAuthorityPrefix("ROLE_");               // so hasRole('Inventory.Issue') works
    var converter = new JwtAuthenticationConverter();
    converter.setJwtGrantedAuthoritiesConverter(roles);
    converter.setPrincipalClaimName("oid");          // the user's object ID in the tenant
    return converter;
}
```

For a token with `roles: ["Inventory.Issue", "Inventory.Read"]`, this converter produced the authorities `FACTOR_BEARER`, `ROLE_Inventory.Issue` and `ROLE_Inventory.Read`, and the name was the `oid` value. In the controller, record `jwt.getClaimAsString("oid")`, or `authentication.getName()`, instead of `sub`. In Entra ID, `sub` is specific to each application, while `oid` identifies the user across the tenant.

**Check a real token first** (decode one in a trusted local tool, never on a public website):

- `iss`: an API registered to receive version 1 tokens gets the issuer `https://sts.windows.net/{tenant}/`, not the `…/v2.0` one. The token version follows the API registration's `accessTokenAcceptedVersion` setting. A mismatch makes every request fail with `401`.
- `aud`: the client ID or the App ID URI (`api://…`), depending on the token version.
- `roles` or `scp`: app roles for users and applications, or delegated scopes.

Configure exactly what the real tokens contain.

### Exercise 7 — Boot 3.5 to 4.2

1. **Prepare on Boot 3.5.** Fix all deprecation warnings first; code deprecated in 3.x is what Boot 4 removed. Upgrade to the latest 3.5.x patch and make the build green.
2. **Bump the parent to 4.2.x and fix the build file.**
   - Rename starters: `spring-boot-starter-web` to `spring-boot-starter-webmvc` (the old name is deprecated), `spring-boot-starter-aop` to `spring-boot-starter-aspectj`.
   - Add the modular starters for features you use but no longer get automatically, such as `spring-boot-starter-restclient` for `RestClient.Builder`.
   - Add the test starters for the slices you use (`…-webmvc-test`, `…-data-jpa-test`).
   - Rename the Testcontainers 2 artifacts (for example `testcontainers-postgresql`).
3. **Fix compilation.**
   - Replace `@MockBean` with `@MockitoBean` and update test annotation imports to their new packages (see the table in the testing section).
   - Move Testcontainers to its 2.x packages.
   - Update Jackson code to Jackson 3: `com.fasterxml.jackson.databind` becomes `tools.jackson.databind`. Annotations stay in `com.fasterxml.jackson.annotation`.
4. **Run the tests and fix behaviour changes.**
   - Hibernate 7 query and mapping changes, JUnit 6, and the Spring Security 7 defaults (for example the new `FACTOR_BEARER` authority if tests compare authority lists exactly).
   - Read the official Boot 4.0 migration guide for the full list. OpenRewrite's Spring Boot migration recipes can do many of the mechanical renames; review their changes like any other commit.
5. **Done means:** all tests are green, including the Testcontainers ones; the application starts with no deprecation warnings in the log; the conditions report shows the beans you expect; a smoke test passes in a test environment; and the dashboards (`http.server.requests` latency and error rate) are unchanged after deployment.
