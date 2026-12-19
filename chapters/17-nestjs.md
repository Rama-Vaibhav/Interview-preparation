# NestJS: Structured Node.js Backends

> **Chapter goal:** understand NestJS well enough to work in an existing Nest codebase and to build a feature properly: modules, providers and dependency injection, controllers with validation, guards for authentication and permissions, interceptors, exception filters, configuration, lifecycle and testing. The chapter rebuilds Chapter 16's goods-issue feature in NestJS, so you can compare the same design in both frameworks, and maps every concept to Spring Boot, which it closely resembles.

## Why NestJS exists — 🟡 P2

Express gives you a router and middleware and leaves every other decision to you: folder structure, dependency wiring, validation, error format, testing approach. In a small service that freedom is pleasant. In a large codebase with many developers, every team makes different choices and the code becomes hard to move between.

**NestJS** is an opinionated framework on top of Express (or Fastify) that makes those decisions for you, borrowing heavily from Angular and Spring:

- **Modules** group related code and declare what they share.
- **Dependency injection** creates and wires services.
- **Decorators** declare routes, validation, guards and more.
- A fixed **request pipeline** says where each cross-cutting concern belongs.

| Version fact | Detail |
|---|---|
| Current major | NestJS 12 (August 2026) |
| Module system | New projects are ES modules by default; the CLI can still generate CommonJS projects |
| Testing | New ESM projects use **Vitest**; older and CommonJS projects use Jest |
| Validation | `class-validator` DTOs with `ValidationPipe`, or, new in v12, **Standard Schema** validation: pass a Zod, Valibot or ArkType schema directly to `@Body()`, `@Query()` or `@Param()` |
| Platform | Express 5 by default; Fastify as an alternative adapter |

> **In the enterprise:** NestJS is popular with teams that have Java or C# backgrounds, and with companies that want Node.js backends to look the same across teams. If you can read Spring Boot code, you can read Nest code, and the reverse.

## The building blocks and the request pipeline — 🔴 P1

| Building block | Decorator | Responsibility | Spring Boot equivalent |
|---|---|---|---|
| Module | `@Module` | Groups controllers and providers; declares imports and exports | Configuration classes, component scanning |
| Controller | `@Controller`, `@Get`, `@Post` | Maps HTTP requests to methods; no business logic | `@RestController` |
| Provider (service, repository, factory) | `@Injectable` | Business logic, data access; injected where needed | `@Service`, `@Repository`, `@Bean` |
| Middleware | `NestMiddleware` | Raw request processing before routing (logging, correlation IDs) | Servlet filter |
| Guard | `CanActivate` | Decides whether the request may proceed (authentication, permissions) | Spring Security filters, `@PreAuthorize` |
| Interceptor | `NestInterceptor` | Wraps the handler: timing, logging, caching, response mapping | AOP `@Around` advice, `HandlerInterceptor` |
| Pipe | `PipeTransform` | Validates and transforms input arguments | Bean Validation (`@Valid`), converters |
| Exception filter | `ExceptionFilter` | Turns exceptions into HTTP responses | `@ControllerAdvice` with `@ExceptionHandler` |

```mermaid
flowchart LR
    REQ["HTTP request"] --> MW["Middleware"]
    MW --> G["Guards<br/>authenticate, authorise"]
    G --> IB["Interceptors<br/>(before)"]
    IB --> P["Pipes<br/>validate, transform"]
    P --> H["Controller method<br/>→ service → repository"]
    H --> IA["Interceptors<br/>(after, map response)"]
    IA --> RES["HTTP response"]
    G -. "exception" .-> EF["Exception filters<br/>→ error response"]
    P -. "exception" .-> EF
    H -. "exception" .-> EF
    EF --> RES
```

Knowing this order answers most "where should this code go?" questions. Authorisation belongs in a guard, because it must run before validation reveals anything about the input. Timing belongs in an interceptor, because it must wrap the handler. Error formatting belongs in a filter, because exceptions can come from any stage.

## Modules, providers and dependency injection — 🔴 P1

A **provider** is anything Nest can create and inject. The `providers` array of a module registers them; a class constructor declares what it needs; Nest builds the dependency graph at start-up and fails immediately if something is missing.

| Provider form | Example | Use for |
|---|---|---|
| Class | `providers: [InventoryService]` | The common case |
| `useClass` | `{ provide: StockRepository, useClass: PgStockRepository }` | Choosing an implementation for an abstraction |
| `useValue` | `{ provide: CLOCK, useValue: { now: () => new Date() } }` | Constants, configuration objects, test fakes |
| `useFactory` | `{ provide: PG_POOL, useFactory: (cfg) => new Pool(…), inject: [ConfigService] }` | Objects that need configuration or async set-up |
| `useExisting` | `{ provide: LegacyName, useExisting: NewService }` | Aliases during refactoring |

**Injection tokens.** TypeScript interfaces disappear at runtime (Chapter 6), so they cannot identify a provider. Use an **abstract class** (which exists at runtime and also works as a type) or a `Symbol` / `InjectionToken`-style constant with `@Inject(TOKEN)`.

**Scopes.** Providers are **singletons** by default: one instance shared by all requests. Request-scoped providers (`scope: Scope.REQUEST`) are created per request, and so is everything that depends on them, which costs performance. Use them rarely; `AsyncLocalStorage` (Chapter 15) is usually a better way to carry request context.

**Module boundaries.** A provider is visible only inside its module unless the module lists it in `exports` and the consuming module lists that module in `imports`. `@Global()` modules (configuration, database) are visible everywhere; use them sparingly.

## Building the goods-issue feature — 🔴 P1

```text
src/
├── main.ts
├── app.module.ts
├── config/env.ts                       # Zod schema for environment variables
├── database/database.module.ts         # PG_POOL provider, closes the pool on shutdown
├── common/
│   ├── problem-details.filter.ts
│   └── timing.interceptor.ts
├── auth/
│   ├── auth.types.ts                   # AuthUser + Express Request augmentation
│   ├── session.service.ts              # abstract: who is the user of this request?
│   ├── auth.decorators.ts              # @RequirePermission, @CurrentUser
│   ├── auth.guard.ts
│   ├── permissions.guard.ts
│   └── auth.module.ts
└── inventory/
    ├── inventory.schemas.ts
    ├── stock.repository.ts             # abstract repository (the DI token)
    ├── pg-stock.repository.ts          # PostgreSQL implementation
    ├── inventory.service.ts
    ├── inventory.controller.ts
    └── inventory.module.ts
```

### Schemas and the repository abstraction

```ts
// src/inventory/inventory.schemas.ts
import { z } from 'zod';

export const PlantCode = z.string().regex(/^[A-Z0-9]{4}$/, 'Plant codes have 4 characters');

export const GoodsIssueInput = z.object({
  materialId: z.string().regex(/^[A-Z0-9-]{3,20}$/),
  plantCode: PlantCode,
  quantity: z.number().int().positive().max(100_000),
  costCenter: z.string().min(1).max(10),
});
export type GoodsIssueInput = z.infer<typeof GoodsIssueInput>;

export type StockRow = { materialId: string; plantCode: string; qtyOnHand: number };
export type IssueResult = { id: string; remaining: number };
```

```ts
// src/inventory/stock.repository.ts
import type { GoodsIssueInput, IssueResult, StockRow } from './inventory.schemas.js';

export type IssueOutcome =
  | { ok: true; result: IssueResult }
  | { ok: false; reason: 'not-found' | 'insufficient-stock' };

// An abstract class is both a TypeScript type and a runtime DI token
export abstract class StockRepository {
  abstract listByPlant(plantCode: string): Promise<StockRow[]>;
  abstract issue(input: GoodsIssueInput, userId: string): Promise<IssueOutcome>;
}
```

The repository returns an **outcome** rather than throwing HTTP exceptions, so data access knows nothing about HTTP.

### Infrastructure: configuration and the database pool

```ts
// src/config/env.ts
import { z } from 'zod';

export const Env = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  DATABASE_URL: z.url(),
  ALLOWED_ORIGINS: z.string().default(''),
});
export type Env = z.infer<typeof Env>;
```

```ts
// src/database/database.module.ts
import { Global, Inject, Module, type OnApplicationShutdown } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import pg from 'pg';

export const PG_POOL = Symbol('PG_POOL');

@Global()
@Module({
  providers: [{
    provide: PG_POOL,
    useFactory: (config: ConfigService) =>
      new pg.Pool({ connectionString: config.getOrThrow<string>('DATABASE_URL'), max: 10 }),
    inject: [ConfigService],
  }],
  exports: [PG_POOL],
})
export class DatabaseModule implements OnApplicationShutdown {
  constructor(@Inject(PG_POOL) private readonly pool: pg.Pool) {}

  async onApplicationShutdown() {
    await this.pool.end();                  // close connections during graceful shutdown
  }
}
```

```ts
// src/inventory/pg-stock.repository.ts
import { Inject, Injectable } from '@nestjs/common';
import type pg from 'pg';
import { PG_POOL } from '../database/database.module.js';
import type { GoodsIssueInput, StockRow } from './inventory.schemas.js';
import { type IssueOutcome, StockRepository } from './stock.repository.js';

@Injectable()
export class PgStockRepository extends StockRepository {
  constructor(@Inject(PG_POOL) private readonly pool: pg.Pool) { super(); }

  async listByPlant(plantCode: string): Promise<StockRow[]> {
    const { rows } = await this.pool.query<StockRow>(
      `SELECT material_id AS "materialId", plant_code AS "plantCode", qty_on_hand AS "qtyOnHand"
         FROM stock WHERE plant_code = $1 ORDER BY material_id`,
      [plantCode],
    );
    return rows;
  }

  async issue(input: GoodsIssueInput, userId: string): Promise<IssueOutcome> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const updated = await client.query<{ qty_on_hand: number }>(
        `UPDATE stock SET qty_on_hand = qty_on_hand - $1, updated_at = now()
          WHERE material_id = $2 AND plant_code = $3 AND qty_on_hand >= $1
      RETURNING qty_on_hand`,
        [input.quantity, input.materialId, input.plantCode],
      );
      if (updated.rowCount === 0) {
        const exists = await client.query('SELECT 1 FROM stock WHERE material_id = $1 AND plant_code = $2',
          [input.materialId, input.plantCode]);
        await client.query('ROLLBACK');
        return { ok: false, reason: exists.rowCount ? 'insufficient-stock' : 'not-found' };
      }
      const movement = await client.query<{ id: string }>(
        `INSERT INTO stock_movements (material_id, plant_code, qty, movement_type, cost_center, posted_by)
         VALUES ($1, $2, $3, 'ISSUE', $4, $5) RETURNING id`,
        [input.materialId, input.plantCode, -input.quantity, input.costCenter, userId],
      );
      await client.query('COMMIT');
      return { ok: true, result: { id: movement.rows[0]!.id, remaining: updated.rows[0]!.qty_on_hand } };
    } catch (err) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw err;
    } finally {
      client.release();
    }
  }
}
```

The SQL is identical to Chapter 16's: the framework changes how code is wired, not how data integrity works. Teams using an ORM (see "Data access options" below) would express the same transaction through it.

### Service, controller and module

```ts
// src/inventory/inventory.service.ts
import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { AuthUser } from '../auth/auth.types.js';
import type { GoodsIssueInput, IssueResult, StockRow } from './inventory.schemas.js';
import { StockRepository } from './stock.repository.js';

@Injectable()
export class InventoryService {
  constructor(private readonly stock: StockRepository) {}   // injected by its abstract class

  list(plantCode: string): Promise<StockRow[]> {
    return this.stock.listByPlant(plantCode);
  }

  async issue(input: GoodsIssueInput, user: AuthUser): Promise<IssueResult> {
    const outcome = await this.stock.issue(input, user.id);
    if (outcome.ok) return outcome.result;
    if (outcome.reason === 'not-found') {
      throw new NotFoundException(`Stock for ${input.materialId} in ${input.plantCode} was not found`);
    }
    throw new ConflictException('Not enough stock to issue this quantity');
  }
}
```

```ts
// src/inventory/inventory.controller.ts
import { Body, Controller, Get, Param, Post, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { AuthGuard } from '../auth/auth.guard.js';
import { CurrentUser, RequirePermission } from '../auth/auth.decorators.js';
import type { AuthUser } from '../auth/auth.types.js';
import { PermissionsGuard } from '../auth/permissions.guard.js';
import { GoodsIssueInput, PlantCode } from './inventory.schemas.js';
import { InventoryService } from './inventory.service.js';

@Controller('api')
@UseGuards(AuthGuard, PermissionsGuard)          // order matters: authenticate first, then authorise
export class InventoryController {
  constructor(private readonly inventory: InventoryService) {}

  @Get('plants/:plant/stock')
  @RequirePermission('inventory:read')
  list(@Param('plant', { schema: PlantCode }) plant: string) {
    return this.inventory.list(plant);
  }

  @Post('goods-issues')                          // POST responds 201 by default
  @RequirePermission('inventory:issue')
  async issue(
    @Body({ schema: GoodsIssueInput }) input: GoodsIssueInput,
    @CurrentUser() user: AuthUser,
    @Res({ passthrough: true }) res: Response,    // passthrough: we set a header, Nest still sends the body
  ) {
    const result = await this.inventory.issue(input, user);
    res.location(`/api/goods-issues/${result.id}`);
    return result;
  }
}
```

```ts
// src/inventory/inventory.module.ts
import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { InventoryController } from './inventory.controller.js';
import { InventoryService } from './inventory.service.js';
import { PgStockRepository } from './pg-stock.repository.js';
import { StockRepository } from './stock.repository.js';

@Module({
  imports: [AuthModule],                         // provides SessionService for AuthGuard
  controllers: [InventoryController],
  providers: [InventoryService, { provide: StockRepository, useClass: PgStockRepository }],
})
export class InventoryModule {}
```

> **Professional note:** throwing `NotFoundException` from a service couples it to HTTP. Many teams accept that in Nest for simplicity. Stricter teams throw domain errors (`InsufficientStockError`) or return outcomes, as the repository does here, and map them to HTTP in a filter, so the same service can also run from a message consumer or a scheduled job.

## Validation — 🔴 P1

Never trust a request body. Nest offers two styles; you will meet both.

**Standard Schema with Zod (NestJS 12).** The controller passes a schema to the parameter decorator, and a global `StandardSchemaValidationPipe` validates the value, returns the parsed (and possibly transformed) result, or throws a `400` listing the problems. The schema is also the TypeScript type, and the frontend can share it (Chapter 6).

**Class-validator DTOs.** Common in existing code:

```ts
import { IsInt, IsPositive, Matches, MaxLength, Max } from 'class-validator';

export class GoodsIssueDto {
  @Matches(/^[A-Z0-9-]{3,20}$/) materialId!: string;
  @Matches(/^[A-Z0-9]{4}$/) plantCode!: string;
  @IsInt() @IsPositive() @Max(100_000) quantity!: number;
  @MaxLength(10) costCenter!: string;
}

// main.ts: strip unknown properties, reject them, and convert payloads into DTO instances
app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
```

> **Security:** without `whitelist`, a client can send extra properties such as `"approvedBy": "cfo"` or `"isAdmin": true`. If the DTO is spread into an ORM entity, those fields get saved: a **mass assignment** vulnerability. Zod objects strip unknown keys by default; with class-validator, always enable `whitelist`.

## Guards, custom decorators and permissions — 🔴 P1

```ts
// src/auth/auth.types.ts
export type AuthUser = { id: string; permissions: string[] };

declare global {
  namespace Express {
    interface Request { user?: AuthUser }
  }
}
```

```ts
// src/auth/session.service.ts
import type { Request } from 'express';
import type { AuthUser } from './auth.types.js';

// Implemented in Chapter 26 (session cookie via a BFF, or a bearer token from the identity provider)
export abstract class SessionService {
  abstract userFromRequest(req: Request): Promise<AuthUser | null>;
}
```

```ts
// src/auth/auth.decorators.ts
import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import type { AuthUser } from './auth.types.js';

export const RequirePermission = Reflector.createDecorator<string>();

export const CurrentUser = createParamDecorator((_data: unknown, ctx: ExecutionContext): AuthUser => {
  const user = ctx.switchToHttp().getRequest<Request>().user;
  if (!user) throw new Error('@CurrentUser() used on a route without AuthGuard');
  return user;
});
```

```ts
// src/auth/auth.guard.ts
import { type CanActivate, type ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import type { Request } from 'express';
import { SessionService } from './session.service.js';

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(private readonly sessions: SessionService) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest<Request>();
    const user = await this.sessions.userFromRequest(req);
    if (!user) throw new UnauthorizedException();
    req.user = user;
    return true;
  }
}
```

```ts
// src/auth/permissions.guard.ts
import { type CanActivate, type ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { RequirePermission } from './auth.decorators.js';

@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(ctx: ExecutionContext): boolean {
    // A method-level decorator overrides a class-level one
    const required = this.reflector.getAllAndOverride(RequirePermission, [ctx.getHandler(), ctx.getClass()]);
    if (!required) return true;
    const user = ctx.switchToHttp().getRequest<Request>().user;
    if (!user?.permissions.includes(required)) {
      throw new ForbiddenException('You do not have permission for this action');
    }
    return true;
  }
}
```

```ts
// src/auth/auth.module.ts
import { Module } from '@nestjs/common';
import { BffSessionService } from './bff-session.service.js';
import { SessionService } from './session.service.js';

@Module({
  providers: [{ provide: SessionService, useClass: BffSessionService }],
  exports: [SessionService],
})
export class AuthModule {}
```

> **Security:** this `PermissionsGuard` allows any signed-in user when a route has no `@RequirePermission`, so a developer who forgets the decorator silently exposes an endpoint. Safer designs **deny by default**: register the guards globally (`APP_GUARD`), require every route to declare a permission, and mark the few open routes with an explicit `@Public()` decorator. A test that lists all routes and fails if any lacks a declaration catches mistakes in CI.

## Interceptors and exception filters — 🔴 P1

```ts
// src/common/timing.interceptor.ts
import { type CallHandler, type ExecutionContext, Injectable, Logger, type NestInterceptor } from '@nestjs/common';
import type { Request, Response } from 'express';
import { type Observable, tap } from 'rxjs';

@Injectable()
export class TimingInterceptor implements NestInterceptor {
  private readonly logger = new Logger('HTTP');

  intercept(ctx: ExecutionContext, next: CallHandler): Observable<unknown> {
    const http = ctx.switchToHttp();
    const req = http.getRequest<Request>();
    const started = performance.now();
    const done = (outcome: string) =>
      this.logger.log(`${req.method} ${req.originalUrl} ${outcome} in ${Math.round(performance.now() - started)} ms`);

    return next.handle().pipe(tap({
      next: () => done(String(http.getResponse<Response>().statusCode)),
      error: (err: unknown) => done(`failed (${err instanceof Error ? err.name : 'error'})`),
    }));
  }
}
```

```ts
// src/common/problem-details.filter.ts
import { type ArgumentsHost, Catch, type ExceptionFilter, HttpException, Logger } from '@nestjs/common';
import type { Request, Response } from 'express';

@Catch()
export class ProblemDetailsFilter implements ExceptionFilter {
  private readonly logger = new Logger(ProblemDetailsFilter.name);

  catch(exception: unknown, host: ArgumentsHost) {
    const http = host.switchToHttp();
    const req = http.getRequest<Request>();
    const res = http.getResponse<Response>();
    const instance = req.originalUrl;

    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const body = exception.getResponse();
      const { error, message } = typeof body === 'string'
        ? { error: undefined, message: body }
        : (body as { error?: string; message?: string | string[] });
      res.status(status).type('application/problem+json').json({
        type: 'about:blank',
        title: error ?? (typeof message === 'string' ? message : exception.message),
        status,
        ...(Array.isArray(message) ? { errors: message } : { detail: message }),
        instance,
      });
      return;
    }

    this.logger.error(exception instanceof Error ? exception.stack : String(exception));
    res.status(500).type('application/problem+json')
      .json({ type: 'about:blank', title: 'Internal Server Error', status: 500, instance });
  }
}
```

### Wiring the application

```ts
// src/app.module.ts
import { Module, StandardSchemaValidationPipe } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_FILTER, APP_INTERCEPTOR, APP_PIPE } from '@nestjs/core';
import { ProblemDetailsFilter } from './common/problem-details.filter.js';
import { TimingInterceptor } from './common/timing.interceptor.js';
import { Env } from './config/env.js';
import { DatabaseModule } from './database/database.module.js';
import { InventoryModule } from './inventory/inventory.module.js';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, validate: (env) => Env.parse(env) }),   // fail fast at start-up
    DatabaseModule,
    InventoryModule,
  ],
  providers: [
    { provide: APP_PIPE, useClass: StandardSchemaValidationPipe },
    { provide: APP_FILTER, useClass: ProblemDetailsFilter },
    { provide: APP_INTERCEPTOR, useClass: TimingInterceptor },
  ],
})
export class AppModule {}
```

```ts
// src/main.ts
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import helmet from 'helmet';
import { AppModule } from './app.module.js';

const app = await NestFactory.create<NestExpressApplication>(AppModule);
app.set('trust proxy', 1);                       // one load balancer in front (Chapter 16)
app.use(helmet());
app.enableCors({ origin: (process.env.ALLOWED_ORIGINS ?? '').split(',').filter(Boolean), credentials: true });
app.enableShutdownHooks();                       // SIGTERM runs onApplicationShutdown hooks, closing the pool
await app.listen(Number(process.env.PORT ?? 3000));
```

Registering the pipe, filter and interceptor through `APP_*` providers (instead of `app.useGlobal…()` in `main.ts`) lets them use dependency injection, and makes them apply in tests that build the module.

**Lifecycle hooks** run in this order: `onModuleInit` → `onApplicationBootstrap` (start-up), then on shutdown `onModuleDestroy` → `beforeApplicationShutdown` → `onApplicationShutdown`. Shutdown hooks only run if `enableShutdownHooks()` was called; without it, a deployment kills the process with open connections and half-finished work.

## Data access options — 🟡 P2

| Option | Style | Notes |
|---|---|---|
| Plain driver (`pg`) | SQL you write | Full control and transparency; more code; used in this chapter |
| **TypeORM** (`@nestjs/typeorm`) | Decorated entity classes, repositories, migrations | The long-standing Nest default; similar in spirit to JPA; watch out for implicit behaviour |
| **Prisma** | Schema file generates a typed client | Excellent types and developer experience; its own migration tool |
| **Drizzle** | SQL-like TypeScript query builder | Thin, typed, close to SQL; growing quickly |
| MikroORM | Unit of work and identity map, like Hibernate | Rich ORM features for complex domains |

Nest has no built-in `@Transactional` like Spring. Transactions are started explicitly through the ORM or driver, or with a library that propagates a transaction through `AsyncLocalStorage`. Whatever you choose, keep transactions inside the repository or service layer and short (Chapter 24).

## Testing — 🔴 P1

**Unit tests** need no framework: providers are plain classes, so pass fakes to their constructors.

```ts
// src/inventory/inventory.service.spec.ts
import { ConflictException, NotFoundException } from '@nestjs/common';
import { InventoryService } from './inventory.service.js';
import type { StockRepository } from './stock.repository.js';

const input = { materialId: 'BOLT-M8', plantCode: 'NGP1', quantity: 5, costCenter: 'CC100' };
const user = { id: 'u-1', permissions: [] };

const serviceWith = (issue: StockRepository['issue']) =>
  new InventoryService({ issue, listByPlant: async () => [] } as StockRepository);

describe('InventoryService.issue', () => {
  it('returns the result when stock is available', async () => {
    const service = serviceWith(async () => ({ ok: true, result: { id: 'mv-1', remaining: 5 } }));
    await expect(service.issue(input, user)).resolves.toEqual({ id: 'mv-1', remaining: 5 });
  });

  it('maps insufficient stock to 409 and unknown stock to 404', async () => {
    await expect(serviceWith(async () => ({ ok: false, reason: 'insufficient-stock' })).issue(input, user))
      .rejects.toBeInstanceOf(ConflictException);
    await expect(serviceWith(async () => ({ ok: false, reason: 'not-found' })).issue(input, user))
      .rejects.toBeInstanceOf(NotFoundException);
  });
});
```

**End-to-end tests** build the real `AppModule` with selected providers replaced, then send HTTP requests with Supertest. Guards, pipes, filters and interceptors all run, exactly as in production.

```ts
// test/goods-issue.e2e-spec.ts
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { SessionService } from '../src/auth/session.service.js';
import { PG_POOL } from '../src/database/database.module.js';
import { StockRepository } from '../src/inventory/stock.repository.js';
import { InMemoryStockRepository } from './in-memory-stock.repository.js';

describe('Goods issues (e2e)', () => {
  let app: INestApplication;
  let permissions: string[] = [];

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PG_POOL).useValue({ end: async () => undefined })
      .overrideProvider(StockRepository).useClass(InMemoryStockRepository)
      .overrideProvider(SessionService).useValue({ userFromRequest: async () => ({ id: 'u-1', permissions }) })
      .compile();
    app = moduleRef.createNestApplication();
    await app.init();
  });
  afterAll(async () => { await app.close(); });
  beforeEach(() => { permissions = ['inventory:read', 'inventory:issue']; });

  const valid = { materialId: 'BOLT-M8', plantCode: 'NGP1', quantity: 4, costCenter: 'CC100' };

  it('issues stock and returns 201 with a Location header', async () => {
    const res = await request(app.getHttpServer()).post('/api/goods-issues').send(valid);
    expect(res.status).toBe(201);
    expect(res.headers.location).toMatch(/^\/api\/goods-issues\/mv-\d+$/);
  });

  it('returns 400 problem details for invalid input', async () => {
    const res = await request(app.getHttpServer()).post('/api/goods-issues').send({ ...valid, quantity: 0 });
    expect(res.status).toBe(400);
    expect(res.headers['content-type']).toMatch(/^application\/problem\+json/);
    expect(res.body.errors.join(' ')).toContain('quantity');
  });

  it('returns 409 when stock is insufficient', async () => {
    const res = await request(app.getHttpServer()).post('/api/goods-issues').send({ ...valid, quantity: 1_000 });
    expect(res.status).toBe(409);
  });

  it('returns 403 without the permission', async () => {
    permissions = ['inventory:read'];
    const res = await request(app.getHttpServer()).post('/api/goods-issues').send(valid);
    expect(res.status).toBe(403);
  });
});
```

```ts
// test/in-memory-stock.repository.ts
import type { GoodsIssueInput, StockRow } from '../src/inventory/inventory.schemas.js';
import { type IssueOutcome, StockRepository } from '../src/inventory/stock.repository.js';

export class InMemoryStockRepository extends StockRepository {
  private readonly stock = new Map<string, number>([['BOLT-M8|NGP1', 10]]);
  private nextId = 1;

  async listByPlant(plantCode: string): Promise<StockRow[]> {
    return [...this.stock]
      .filter(([key]) => key.endsWith(`|${plantCode}`))
      .map(([key, qty]) => ({ materialId: key.split('|')[0]!, plantCode, qtyOnHand: qty }));
  }

  async issue(input: GoodsIssueInput): Promise<IssueOutcome> {
    const key = `${input.materialId}|${input.plantCode}`;
    const qty = this.stock.get(key);
    if (qty === undefined) return { ok: false, reason: 'not-found' };
    if (qty < input.quantity) return { ok: false, reason: 'insufficient-stock' };
    this.stock.set(key, qty - input.quantity);
    return { ok: true, result: { id: `mv-${this.nextId++}`, remaining: qty - input.quantity } };
  }
}
```

The repository's SQL still needs integration tests against a real PostgreSQL (Testcontainers), as in Chapter 16.

## Beyond HTTP controllers — 🟡 P2

| Need | Nest package | What it gives you |
|---|---|---|
| API documentation | `@nestjs/swagger` | OpenAPI document and Swagger UI generated from controllers and DTO metadata |
| Background jobs and queues | `@nestjs/bullmq` | Producers and `@Processor` consumers on Redis-backed BullMQ queues (Chapter 41) |
| Scheduled tasks | `@nestjs/schedule` | `@Cron('0 2 * * *')` methods; in multi-instance deployments, make sure only one instance runs each job |
| Microservices | `@nestjs/microservices` | Message patterns over TCP, Redis, NATS, Kafka, RabbitMQ, gRPC |
| WebSockets | `@nestjs/websockets` | Gateways for real-time features |
| Health checks | `@nestjs/terminus` | Liveness and readiness endpoints with dependency indicators |
| Events inside the app | `@nestjs/event-emitter` | Decoupled in-process events (`order.created` → send notification) |

## NestJS, Express and Spring Boot side by side — 🔴 P1

| Concern | Express (Chapter 16) | NestJS | Spring Boot (Chapter 18) |
|---|---|---|---|
| Wiring dependencies | `createApp(deps)` by hand | DI container, `@Injectable`, modules | DI container, `@Service`, `@Bean` |
| Routing | `router.post(path, …)` | `@Post()` on controller methods | `@PostMapping` |
| Validation | `Schema.parse(req.body)` | Pipes: Standard Schema or class-validator | Bean Validation `@Valid` |
| Authentication and authorisation | Middleware | Guards with metadata decorators | Spring Security filter chain, `@PreAuthorize` |
| Cross-cutting behaviour | Middleware | Interceptors | AOP, `HandlerInterceptor` |
| Error responses | Error-handling middleware | Exception filters | `@ControllerAdvice`, `ProblemDetail` |
| Transactions | Explicit `BEGIN`/`COMMIT` | Explicit, through the ORM or a library | Declarative `@Transactional` |
| Testing | Supertest against `createApp` | `Test.createTestingModule` + `overrideProvider` | `@SpringBootTest`, `@WebMvcTest`, `@MockitoBean` |

## Common mistakes and professional practice — 🔴 P1

> **Common mistake:** circular dependencies (`OrdersService` injects `InventoryService`, which injects `OrdersService`). Nest fails at start-up, and `forwardRef()` only hides the design problem. Extract the shared logic into a third provider, or decouple with events.

> **Common mistake:** using `@Res()` without `{ passthrough: true }`. You take over the response completely: interceptors that map the result no longer run, and forgetting to send the response leaves the request hanging.

> **Common mistake:** request-scoped providers "just to get the user". The scope bubbles up to every dependent provider, and each request constructs a new object graph. Pass the user as a parameter or use `AsyncLocalStorage`.

> **Common mistake:** fat controllers with queries and business rules. Controllers translate HTTP to method calls; services hold rules; repositories hold data access.

**Code review checklist for NestJS:**

- Is every route covered by authentication and an explicit permission (deny by default)?
- Is input validated with a schema or a whitelisting `ValidationPipe`?
- Do services depend on abstractions (abstract classes or tokens) where tests need fakes?
- Are shutdown hooks enabled, and are pools and consumers closed in `onApplicationShutdown`?
- Are errors returned in the agreed format without internal details?
- Any circular imports, `forwardRef`, request-scoped providers or `@Res()` without passthrough?

## Explain it

**30 seconds:** "NestJS is a structured framework for Node.js backends, inspired by Angular and Spring. Code is organised in modules; providers such as services and repositories are wired by dependency injection; controllers map HTTP routes to methods. Each request passes through a fixed pipeline: middleware, guards for authentication and authorisation, interceptors, pipes for validation, the handler, and exception filters for errors."

**60 seconds, add:** "In a feature I keep controllers thin, validate every input with a schema (NestJS 12 accepts Zod schemas directly through Standard Schema), put business rules in services that depend on abstract repositories, and enforce permissions with a guard reading metadata from a decorator, denying by default. I return errors as Problem Details from a global filter, enable shutdown hooks so the database pool closes cleanly, and test services with plain constructors and the whole pipeline with the testing module and Supertest, overriding only the providers that touch the outside world."

## Discussion questions

- *In what order do Nest's components run for a request?* → Middleware, guards, interceptors (before), pipes, handler, interceptors (after); exception filters handle errors from any stage.
- *Why use an abstract class as an injection token?* → Interfaces are erased at runtime; an abstract class exists at runtime and also serves as the type.
- *What is the difference between a guard and middleware?* → Middleware runs before routing and does not know which handler will run; guards run with the `ExecutionContext`, so they can read the handler's metadata, such as required permissions.
- *How do you handle transactions in Nest?* → Explicitly through the ORM or driver, or with a library that propagates the transaction through `AsyncLocalStorage`; there is no built-in `@Transactional`.
- *What does `whitelist: true` protect against?* → Mass assignment: unknown properties are stripped (or rejected with `forbidNonWhitelisted`) before they reach your code.
- *How would you move from Spring Boot to NestJS?* → Map the concepts (controller advice to filters, security filter chain to guards, AOP to interceptors, beans to providers); the main gaps are declarative transactions and the maturity of some ecosystem libraries.

## Revision notes

- Modules group controllers and providers; `exports` and `imports` control visibility; global modules for cross-cutting infrastructure only.
- Providers: class, `useClass`, `useValue`, `useFactory` (with `inject`), `useExisting`. Tokens: abstract classes or symbols with `@Inject`. Singletons by default.
- Pipeline: middleware → guards → interceptors → pipes → handler → interceptors → response; filters for exceptions.
- Validation: Standard Schema (`@Body({ schema })` with Zod) or class-validator with `ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true })`.
- Guards plus `Reflector.createDecorator()` for permissions; deny by default with global guards and `@Public()`.
- Global pipe, filter and interceptor through `APP_PIPE`, `APP_FILTER`, `APP_INTERCEPTOR`; `enableShutdownHooks()` for clean shutdown.
- Unit-test providers with plain constructors; e2e-test with `Test.createTestingModule().overrideProvider()` and Supertest.

## Exercises

1. **[Build, Easy]** Add `GET /api/plants/:plant/stock/:materialId` returning one stock record, with the plant validated by schema, a `404` Problem Details response for unknown materials, and the `inventory:read` permission. Write the e2e test first.
2. **[Build, Medium]** Write an `AuditInterceptor` that records, for every `POST`, `PUT`, `PATCH` and `DELETE`, the user, method, route, response status, duration and correlation ID through an injected `AuditLog` provider, without changing any controller. What must it never record?
3. **[Build, Medium]** Make permissions deny-by-default: register `AuthGuard` and `PermissionsGuard` globally, add a `@Public()` decorator for open routes (such as health checks), and make the permissions guard reject routes that declare neither. Add a test that fails if any route lacks a declaration.
4. **[Debug, Medium]** Start-up fails with "Nest can't resolve dependencies of the OrdersService (?). Please make sure that the argument InventoryService at index [0] is available in the OrdersModule context." List the three most likely causes and how to fix each.
5. **[Design, Medium]** `OrdersService.confirm()` calls `InventoryService.reserve()`, and `InventoryService.release()` calls `OrdersService.markBackordered()`. Nest reports a circular dependency. Redesign it without `forwardRef`.
6. **[Design, Medium]** A Spring Boot team joins your Node.js project. Write a one-page mapping from their concepts to Nest: `@RestControllerAdvice`, `OncePerRequestFilter`, `@PreAuthorize("hasAuthority('po:approve')")`, `@Transactional`, `@ConfigurationProperties`, `@MockitoBean`, `@Scheduled`.

<!-- SOLUTIONS -->

### Exercise 1 — One stock record

```ts
// stock.repository.ts: add to the abstraction
abstract findOne(plantCode: string, materialId: string): Promise<StockRow | null>;

// inventory.service.ts
async get(plantCode: string, materialId: string): Promise<StockRow> {
  const row = await this.stock.findOne(plantCode, materialId);
  if (!row) throw new NotFoundException(`Stock for ${materialId} in ${plantCode} was not found`);
  return row;
}

// inventory.controller.ts
@Get('plants/:plant/stock/:materialId')
@RequirePermission('inventory:read')
get(
  @Param('plant', { schema: PlantCode }) plant: string,
  @Param('materialId', { schema: z.string().regex(/^[A-Z0-9-]{3,20}$/) }) materialId: string,
) {
  return this.inventory.get(plant, materialId);
}
```

Tests first: `GET /api/plants/NGP1/stock/BOLT-M8` returns `200` with the row; `…/UNKNOWN-1` returns `404` with `application/problem+json`; `/api/plants/ngp/stock/BOLT-M8` returns `400` because the plant fails the schema; a user without `inventory:read` gets `403`. Add `findOne` to the in-memory repository and to `PgStockRepository` (`SELECT … WHERE plant_code = $1 AND material_id = $2`).

### Exercise 2 — Audit interceptor

```ts
const WRITE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

@Injectable()
export class AuditInterceptor implements NestInterceptor {
  constructor(private readonly audit: AuditLog) {}

  intercept(ctx: ExecutionContext, next: CallHandler): Observable<unknown> {
    const http = ctx.switchToHttp();
    const req = http.getRequest<Request>();
    if (!WRITE_METHODS.has(req.method)) return next.handle();
    const started = performance.now();
    const record = (status: number) => this.audit.record({
      userId: req.user?.id ?? null,
      method: req.method,
      route: req.route?.path ?? req.path,           // the pattern, e.g. /api/goods-issues
      status,
      durationMs: Math.round(performance.now() - started),
      correlationId: req.get('X-Correlation-Id') ?? null,
      at: new Date(),
    });
    return next.handle().pipe(tap({
      next: () => record(http.getResponse<Response>().statusCode),
      error: (err: unknown) => record(err instanceof HttpException ? err.getStatus() : 500),
    }));
  }
}
// register: { provide: APP_INTERCEPTOR, useClass: AuditInterceptor }
```

**Never record:** passwords, tokens, session cookies, full request bodies containing personal data (salary, bank details, Aadhaar numbers) or anything a data-protection review has not approved. Record identifiers and what changed, not raw payloads. Note also that this interceptor runs only for requests that reach a handler: a request rejected by a guard produces no audit entry, so authentication failures need separate security logging (Chapter 38). For business-critical audit trails (who approved a payment), write the audit record **in the same database transaction** as the change, because an interceptor cannot guarantee that the two are stored together.

### Exercise 3 — Deny by default

```ts
export const Public = Reflector.createDecorator<true>();

@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}
  canActivate(ctx: ExecutionContext): boolean {
    const targets = [ctx.getHandler(), ctx.getClass()];
    if (this.reflector.getAllAndOverride(Public, targets)) return true;
    const required = this.reflector.getAllAndOverride(RequirePermission, targets);
    if (!required) throw new ForbiddenException('Route has no permission declaration');   // fail closed
    const user = ctx.switchToHttp().getRequest<Request>().user;
    if (!user?.permissions.includes(required)) throw new ForbiddenException();
    return true;
  }
}

// app.module.ts providers, in this order:
// { provide: APP_GUARD, useClass: AuthGuard }, { provide: APP_GUARD, useClass: PermissionsGuard }
```

`AuthGuard` must also skip routes marked `@Public()` (check the same metadata first). For the CI test, use Nest's `DiscoveryService` and `MetadataScanner` in a test to list every controller method and assert that each has either `Public` or `RequirePermission` metadata, or more simply, call every registered route without credentials in an e2e test and assert that only the known public routes return anything other than `401`.

### Exercise 4 — "Can't resolve dependencies"

1. **`InventoryService` is not exported** from `InventoryModule`. Add it to that module's `exports`.
2. **`OrdersModule` does not import `InventoryModule`.** Add it to `imports`. (Listing `InventoryService` in `OrdersModule.providers` instead would create a **second instance** with its own state: a subtle bug.)
3. **The class cannot be identified at runtime**: it was imported with `import type`, the constructor parameter uses an interface, or decorator metadata is not emitted (missing `emitDecoratorMetadata`, or a test transformer that does not support it). Use a value import of a class or abstract class, or an explicit `@Inject(TOKEN)`. A circular **file** import can also make the class `undefined` at decoration time, which Nest reports in the same way.

### Exercise 5 — Breaking the cycle

The cycle shows two services that each know too much about the other. Options, from simplest:

- **Extract the shared workflow** into a third provider, `OrderFulfilmentService`, that depends on both `OrdersService` and `InventoryService`. Neither original service depends on the other any more.
- **Use events.** `InventoryService.release()` publishes `stock.released` (with `@nestjs/event-emitter` in process, or a message broker between services); `OrdersService` subscribes and marks affected orders as backordered. Inventory no longer knows orders exist.

Events suit cases where the reaction can happen slightly later and failures can be retried; the extracted coordinator suits cases that must happen in one transaction.

### Exercise 6 — Spring to Nest mapping

| Spring Boot | NestJS |
|---|---|
| `@RestControllerAdvice` with `@ExceptionHandler` | A global `ExceptionFilter` (`@Catch()`), registered with `APP_FILTER` |
| `OncePerRequestFilter` | Middleware (`NestMiddleware`) or, for logic needing the handler's metadata, a guard or interceptor |
| `@PreAuthorize("hasAuthority('po:approve')")` | `@RequirePermission('po:approve')` metadata, enforced by a guard |
| `@Transactional` | No built-in equivalent: explicit transactions through the ORM, or a library propagating the transaction with `AsyncLocalStorage` |
| `@ConfigurationProperties` | `ConfigModule.forRoot({ validate })` with a Zod schema, or `registerAs()` namespaced configuration |
| `@MockitoBean` | `Test.createTestingModule(...).overrideProvider(X).useValue(fake)` |
| `@Scheduled` | `@Cron()` from `@nestjs/schedule`, with a lock when several instances run |
