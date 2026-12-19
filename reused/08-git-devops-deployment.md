# Module 8 · Git, GitHub, Deployment & DevOps Basics

> Must-know: **Git three areas**, **fetch vs pull**, **merge vs rebase**, **resolving conflicts**, **Docker image vs container, container vs VM**, **Dockerfile**, **CI/CD**, **horizontal vs vertical scaling**, **how you'd deploy React + Node + DB** (§14.12).

---

## 14.1 Git Fundamentals & Git vs GitHub — 🔴 P1

**Git:** a **distributed version control system**: every developer has the **full repository history** locally. It tracks snapshots of your project (commits), supports branching/merging, and works offline.
**GitHub:** a **hosting platform** for Git repositories plus collaboration features: pull requests, code review, issues, Actions (CI/CD), permissions. Alternatives: GitLab, Bitbucket.

> Git is the tool; GitHub is a service built around it. You can use Git without GitHub.

**Commit internals (one-liner):** a commit is a snapshot (tree of file blobs) + metadata (author, message) + pointer to parent commit(s), identified by a SHA hash. A **branch is just a movable pointer** to a commit; `HEAD` points to the current branch.

## 14.2 Working Directory, Staging Area, Repository — 🔴 P1

```mermaid
flowchart LR
    WD["📝 Working directory<br/>(your files, edited)"] -->|"git add"| ST["📦 Staging area / index<br/>(what goes in the next commit)"]
    ST -->|"git commit"| LR["🗄️ Local repository<br/>(.git: commits, branches)"]
    LR -->|"git push"| RR["☁️ Remote repository<br/>(GitHub: origin)"]
    RR -->|"git fetch<br/>(download only → origin/main)"| LR
    RR -->|"git pull = fetch + merge (or rebase)"| WD
    LR -->|"git checkout / switch / restore"| WD
    ST -->|"git restore --staged"| WD
```

| Command | What it does |
|---|---|
| `git init` / `git clone <url>` | New repo / copy a remote repo with full history |
| `git status` | What's modified, staged, untracked |
| `git add <file>` / `git add -p` | Stage changes (`-p` = stage chosen hunks) |
| `git commit -m "feat: add cart API"` | Snapshot the staged changes |
| `git log --oneline --graph` | History |
| `git diff` / `git diff --staged` | Unstaged / staged changes |
| `git push origin feature/cart` | Upload commits to the remote branch |
| **`git fetch`** | Download remote commits into `origin/*`; **doesn't touch your working files** |
| **`git pull`** | `fetch` + `merge` (or `--rebase`) into the current branch |
| `git switch -c feature/cart` | Create + switch branch (older: `git checkout -b`) |
| `git stash` / `git stash pop` | Shelve uncommitted work temporarily |
| `git revert <sha>` | New commit that **undoes** a commit (safe for shared history) |
| `git reset --soft/--mixed/--hard <sha>` | Move branch pointer back (soft: keep staged; mixed: keep in WD; hard: **discard**). Don't reset shared history |
| `git cherry-pick <sha>` | Apply one commit onto the current branch (hotfix to release branch) |
| `git reflog` | Log of where HEAD has been: recover "lost" commits |

🗣️ **Say:** "Git has three local areas: the working directory where I edit, the staging area where I select what goes into the next commit with `git add`, and the local repository where `git commit` records snapshots. `git push` uploads commits to the remote. `git fetch` downloads remote changes without touching my work, so I can inspect them, while `git pull` is fetch plus merge or rebase into my current branch."

---

## 14.3 Branching & Workflow — 🔴 P1

```mermaid
gitGraph
    commit id: "init"
    commit id: "v1.0"
    branch feature/cart
    checkout feature/cart
    commit id: "cart API"
    commit id: "cart UI"
    checkout main
    branch hotfix/login
    checkout hotfix/login
    commit id: "fix login bug"
    checkout main
    merge hotfix/login id: "merge hotfix"
    checkout feature/cart
    commit id: "tests"
    checkout main
    merge feature/cart id: "merge PR #42"
```

Common workflow (**GitHub Flow / trunk-based**): `main` is always deployable → create a short-lived `feature/*` branch → commit → push → open a **pull request** → CI runs + code review → squash/merge → auto-deploy. (Git Flow with `develop`/`release` branches is heavier, suited to scheduled releases.)

Commit message convention (Conventional Commits): `feat: …`, `fix: …`, `refactor: …`, `test: …`, `docs: …`, `chore: …`.

## 14.4 Merge vs Rebase — 🔴 P1

```mermaid
gitGraph
    commit id: "A"
    commit id: "B"
    branch feature
    checkout feature
    commit id: "C"
    commit id: "D"
    checkout main
    commit id: "E"
    checkout feature
    merge main id: "MERGE: M (C, D, E preserved)"
```

```mermaid
gitGraph
    commit id: "A"
    commit id: "B"
    commit id: "E"
    branch feature
    checkout feature
    commit id: "C' (rebased copy)"
    commit id: "D' (rebased copy)"
```

| | `git merge main` (into feature) | `git rebase main` (from feature) |
|---|---|---|
| What happens | Creates a **merge commit** joining both histories | **Replays** your commits on top of the latest main as **new commits** (new SHAs) |
| History | True, non-linear (shows when branches diverged) | **Linear**, clean |
| Rewrites history? | ❌ No | ✅ Yes |
| Safe on shared/public branches? | ✅ | ❌ **Never rebase commits others have pulled** (golden rule) |
| Conflicts | Resolved once, in the merge commit | May be resolved per replayed commit |
| After rebase | — | Need `git push --force-with-lease` (safer than `--force`) |

Interactive rebase `git rebase -i HEAD~3` → squash/reword/reorder your local commits before opening a PR. **Squash merge** on GitHub = all PR commits become one commit on main.

🗣️ **Say:** "Both integrate changes from one branch into another. Merge creates a merge commit and preserves the exact history, and it never rewrites existing commits, so it's safe for shared branches. Rebase replays my commits on top of the target branch, producing a clean linear history, but it rewrites commit hashes, so I only rebase my own local or unshared feature branches, never main. My usual flow: rebase my feature branch onto main to stay current, use `force-with-lease` when pushing it, then squash-merge the PR."

## 14.5 Merge Conflicts — 🔴 P1

```text
<<<<<<< HEAD (your branch)
const TAX_RATE = 0.18;
=======
const TAX_RATE = getTaxRate(region);
>>>>>>> main
```

**Why they happen:** both branches changed the **same lines** (or one deleted a file the other modified), so Git can't decide automatically.

**Resolution steps:**
1. `git status` → see conflicted files.
2. Open each file; understand **both intents** (talk to the other author if unclear).
3. Edit to the correct combined result; delete the markers `<<<<<<<`, `=======`, `>>>>>>>`.
4. **Run tests / the app.**
5. `git add <file>` → `git commit` (merge) or `git rebase --continue` (rebase). Bail out with `git merge --abort` / `git rebase --abort`.

**Prevention:** small, short-lived branches; pull/rebase from main frequently; consistent formatting (Prettier) to avoid whitespace conflicts; clear module ownership.

🗣️ **Say:** "A conflict happens when two branches change the same lines and Git can't pick automatically. I look at the conflict markers, understand what each side intended (if it's someone else's change, I check with them), combine them correctly, remove the markers, run the tests, then stage and continue the merge or rebase. To keep conflicts rare, I keep branches small and sync with main often."

## 14.6 Pull Requests & `.gitignore` — 🟡 P2

**Pull request (PR):** a request to merge a branch, with a diff for **code review**, discussion, and **CI checks**. Good PRs: small and focused, clear description (what/why/how to test, screenshots for UI), linked issue, passing tests. Branch protection: require reviews + green CI before merging to `main`.

```gitignore
# .gitignore — files Git should NOT track
node_modules/
dist/
build/
.env
.env.*.local
*.log
coverage/
.DS_Store
.vscode/*
!.vscode/extensions.json
```
> `.gitignore` doesn't affect files **already tracked**: `git rm --cached .env` to untrack. If a secret was ever committed, **rotate it**: it's in the history.

---

## 14.7 Docker Fundamentals — 🔴 P1

### Visual: image → container

```mermaid
flowchart LR
    DF["Dockerfile<br/>(recipe)"] -->|"docker build"| IMG["Image<br/>(read-only layers: OS + Node + deps + code)<br/>immutable, versioned (shop-api:1.4.2)"]
    IMG -->|"docker push"| REG[("Registry<br/>Docker Hub / ECR")]
    REG -->|"docker pull"| IMG2["Image on server"]
    IMG2 -->|"docker run"| C1["Container 1<br/>(running process + thin writable layer)"]
    IMG2 -->|"docker run"| C2["Container 2"]
```

| Term | Meaning |
|---|---|
| **Image** | Immutable, layered template (like a class) |
| **Container** | A running instance of an image (like an object): an isolated process |
| **Dockerfile** | Instructions to build an image |
| **Registry** | Stores images (Docker Hub, AWS ECR, GHCR) |
| **Volume** | Persistent storage outside the container's lifecycle (DB data!) |
| **Network** | Containers talk via service names (`postgres:5432`) |

**Why Docker:** "works on my machine" → **same image** runs identically in dev, CI, and prod; dependencies are packaged; fast startup; easy horizontal scaling; foundation for Kubernetes/ECS.

### Containers vs Virtual Machines

```mermaid
flowchart TB
    subgraph VM["Virtual Machines"]
        direction TB
        VA["App A"] --> GA["Guest OS (full kernel)"]
        VB["App B"] --> GB["Guest OS (full kernel)"]
        GA & GB --> HV["Hypervisor"]
        HV --> H1["Host hardware"]
    end
    subgraph CT["Containers"]
        direction TB
        CA["App A + libs"] --> DE["Container runtime (Docker)"]
        CB["App B + libs"] --> DE
        DE --> HK["Host OS kernel (SHARED)<br/>isolation via namespaces + cgroups"]
        HK --> H2["Host hardware"]
    end
```

| | Container | Virtual machine |
|---|---|---|
| Virtualizes | The **OS** (processes isolated, shared kernel) | The **hardware** (each VM has its own kernel) |
| Size | MBs | GBs |
| Startup | Seconds or less | Minutes |
| Density | Many per host | Fewer |
| Isolation | Process-level (namespaces, cgroups): weaker | Strong (separate kernels) |
| Use | Packaging & scaling apps, microservices | Different OSes, strong multi-tenant isolation; containers often **run inside** VMs (EC2) |

🗣️ **Say:** "An image is an immutable, layered package of an app with its runtime and dependencies; a container is a running instance of it, an isolated process. Containers virtualize the operating system: they share the host kernel and are isolated with namespaces and cgroups, so they're megabytes in size and start in seconds. VMs virtualize hardware and each runs a full guest OS, giving stronger isolation but more overhead. In the cloud we typically run containers on top of VMs."

## 14.8 Dockerfile (production-grade, multi-stage) — 🔴 P1

```dockerfile
# ---------- apps/api/Dockerfile ----------
# Stage 1: install production dependencies (cached unless package*.json changes)
FROM node:24-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./          # copy manifests FIRST → layer cache reuse
RUN npm ci --omit=dev                           # exact lockfile install, no devDependencies

# Stage 2: minimal runtime image
FROM node:24-alpine AS runtime
ENV NODE_ENV=production
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY package.json ./
COPY src ./src                                  # code changes don't invalidate the deps layer
USER node                                       # don't run as root
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO- http://localhost:3000/health || exit 1
CMD ["node", "src/server.js"]                   # exec form → node is PID 1 and receives SIGTERM
```

```dockerfile
# ---------- apps/web/Dockerfile (if serving the SPA from a container instead of S3) ----------
FROM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
ARG VITE_API_URL                                # build-time public config (NOT secrets)
RUN npm run build                               # → /app/dist

FROM nginx:1.27-alpine
COPY --from=build /app/dist /usr/share/nginx/html
COPY nginx.conf /etc/nginx/conf.d/default.conf  # SPA fallback, caching headers
```

`.dockerignore`: `node_modules`, `.git`, `.env`, `dist`, `coverage` → smaller build context, no secrets in images.

Key practices: **multi-stage** (small images, no build tools in prod), **layer caching** (manifests before source), `npm ci`, **non-root user**, pin base image versions, **no secrets baked into images** (inject at runtime), one process per container, log to stdout, handle SIGTERM (graceful shutdown in `server.js`).

## 14.9 Docker Compose (local full stack) — 🟡 P2

```yaml
# docker-compose.yml — `docker compose up` gives the whole stack locally
services:
  postgres:
    image: postgres:17-alpine
    environment: { POSTGRES_USER: shop, POSTGRES_PASSWORD: shop, POSTGRES_DB: shop }
    ports: ["5432:5432"]
    volumes: ["pgdata:/var/lib/postgresql/data"]          # persist data across restarts
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U shop"]
      interval: 5s
      retries: 10

  redis:
    image: redis:7-alpine
    ports: ["6379:6379"]

  api:
    build: ./apps/api
    env_file: ./apps/api/.env
    environment:
      DATABASE_URL: postgres://shop:shop@postgres:5432/shop   # service name = hostname
      REDIS_URL: redis://redis:6379
    ports: ["3000:3000"]
    depends_on:
      postgres: { condition: service_healthy }                  # wait for DB readiness
      redis: { condition: service_started }

  web:
    build: ./apps/web
    ports: ["8080:80"]
    depends_on: [api]

volumes:
  pgdata:
```

🗣️ **Say:** "Compose defines a multi-container app in one YAML file: here Postgres, Redis, the API, and the web app, with networking by service name, a named volume so database data persists, and health-check-based startup ordering. New developers run one command to get the full stack. In production I'd use an orchestrator like ECS or Kubernetes instead."

---

## 14.10 CI/CD & the Build/Deploy Pipeline — 🔴 P1

```mermaid
flowchart LR
    subgraph CI["CI: every push / pull request"]
        direction TB
        CI1["install (npm ci)"] --> CI2["lint + type-check"]
        CI2 --> CI3["unit + integration tests<br/>(Postgres service container)"]
        CI3 --> CI4["build: vite build / docker build"]
        CI4 --> CI5["security: npm audit, image scan"]
    end
    subgraph CD["CD: after merge to main"]
        direction TB
        CD1["push image to ECR<br/>(tag = git SHA)"] --> CD2["run DB migrations"]
        CD2 --> CD3["deploy to STAGING → smoke tests"]
        CD3 -->|"manual approval or auto"| CD4["deploy to PROD<br/>rolling / blue-green / canary"]
        CD4 --> MON["monitor errors & latency<br/>→ auto-rollback on failure"]
    end
    CI -->|"merge to main"| CD
```

- **CI (Continuous Integration):** every push/PR is automatically built and tested → catch bugs early, keep `main` green.
- **CD:** **Continuous Delivery** = always releasable, deploy with one click/approval. **Continuous Deployment** = every green merge goes to production automatically.
- **Deployment strategies:** **rolling** (replace instances gradually), **blue-green** (two environments, switch traffic at once, instant rollback), **canary** (send 5% of traffic to the new version first, watch metrics), **feature flags** (deploy dark, release by toggling).
- **Migrations:** backward-compatible (**expand → migrate → contract**) so old and new app versions can run simultaneously during a rolling deploy.

```yaml
# .github/workflows/ci-cd.yml (simplified)
name: ci-cd
on:
  pull_request:
  push:
    branches: [main]

jobs:
  test:
    runs-on: ubuntu-latest
    services:
      postgres:
        image: postgres:17-alpine
        env: { POSTGRES_PASSWORD: test, POSTGRES_DB: shop_test }
        ports: ["5432:5432"]
        options: --health-cmd pg_isready --health-interval 5s --health-retries 10
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with: { node-version: 24, cache: npm }
      - run: npm ci
      - run: npm run lint
      - run: npm test
        env: { DATABASE_URL: postgres://postgres:test@localhost:5432/shop_test }

  deploy:
    needs: test
    if: github.ref == 'refs/heads/main'
    runs-on: ubuntu-latest
    permissions: { id-token: write, contents: read }      # OIDC → assume AWS role, no stored keys
    steps:
      - uses: actions/checkout@v4
      - uses: aws-actions/configure-aws-credentials@v4
        with: { role-to-assume: "${{ secrets.AWS_DEPLOY_ROLE }}", aws-region: ap-south-1 }
      - uses: aws-actions/amazon-ecr-login@v2
      - run: |
          docker build -t $ECR_REPO:${{ github.sha }} apps/api
          docker push $ECR_REPO:${{ github.sha }}
      - run: aws ecs update-service --cluster shop --service api --force-new-deployment  # (or render new task def with SHA tag)
      - run: |
          npm ci --prefix apps/web && npm run build --prefix apps/web
          aws s3 sync apps/web/dist s3://shop-web --delete
          aws cloudfront create-invalidation --distribution-id $CF_ID --paths "/index.html"
```

🗣️ **Say:** "CI runs on every pull request: install with npm ci, lint, run unit and integration tests against a real Postgres service container, and build. If it's green and reviewed, merging to main triggers CD: build a Docker image tagged with the commit SHA, push it to ECR, run backward-compatible migrations, deploy to staging, smoke-test, then roll out to production with a rolling or canary strategy while watching error rates, with rollback being just redeploying the previous image tag. The frontend build is synced to S3 and the CloudFront cache for index.html is invalidated."

---

## 14.11 Nginx: Reverse Proxy & Load Balancing — 🟡 P2

```mermaid
flowchart LR
    C["Clients"] -->|"HTTPS :443"| NX["Nginx<br/>• TLS termination<br/>• serve static React build<br/>• gzip, caching headers<br/>• rate limiting<br/>• reverse proxy /api"]
    NX -->|"/ (static)"| FS["/usr/share/nginx/html"]
    NX -->|"/api → upstream (round robin / least_conn)"| N1["node :3000 #1"]
    NX --> N2["node :3000 #2"]
    NX --> N3["node :3000 #3"]
```

| Term | Meaning |
|---|---|
| **Forward proxy** | Sits in front of **clients** (corporate proxy, VPN): hides the client |
| **Reverse proxy** | Sits in front of **servers**: clients talk to it; it forwards to backends. Hides backend topology, terminates TLS, caches, compresses, rate-limits |
| **Load balancer** | Distributes requests across multiple backends: round robin, least connections, IP hash (sticky), weighted; removes unhealthy servers |

```nginx
upstream api_servers {
    least_conn;                                   # send to the backend with fewest active connections
    server 10.0.1.10:3000 max_fails=3 fail_timeout=30s;
    server 10.0.1.11:3000 max_fails=3 fail_timeout=30s;
    keepalive 32;                                 # reuse upstream connections
}

server {
    listen 443 ssl http2;
    server_name shop.com;
    ssl_certificate     /etc/letsencrypt/live/shop.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/shop.com/privkey.pem;
    add_header Strict-Transport-Security "max-age=31536000; includeSubDomains" always;
    gzip on;
    gzip_types application/json application/javascript text/css;

    root /usr/share/nginx/html;

    location /assets/ {                           # hashed filenames → cache forever
        expires 1y;
        add_header Cache-Control "public, immutable";
    }

    location / {
        try_files $uri $uri/ /index.html;         # SPA fallback: /orders/5 → index.html → React Router
        add_header Cache-Control "no-cache";      # always revalidate index.html
    }

    location /api/ {
        proxy_pass http://api_servers;            # same origin → no CORS needed
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header Connection "";
        proxy_read_timeout 30s;
    }

    location /ws/ {                               # WebSocket upgrade
        proxy_pass http://api_servers;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
    }
}
server { listen 80; server_name shop.com; return 301 https://$host$request_uri; }
```

🗣️ **Say:** "Nginx is a high-performance web server I use as a reverse proxy: it terminates TLS, serves the static React build with long cache headers for hashed assets, falls back to index.html for client-side routes, compresses responses, and proxies `/api` to a pool of Node instances using least-connections load balancing, passing the real client IP in X-Forwarded-For. Serving both under one domain also removes the need for CORS. On AWS, an Application Load Balancer often replaces the load-balancing part."

---

## 14.12 Scaling, CDN, Redis — 🔴 P1 / 🟡 P2

### Horizontal vs vertical scaling

```mermaid
flowchart LR
    subgraph V["Vertical (scale UP)"]
        S1["2 vCPU / 4 GB"] -->|"upgrade"| S2["16 vCPU / 64 GB"]
    end
    subgraph H["Horizontal (scale OUT)"]
        LB["Load balancer"] --> A1["2 vCPU"]
        LB --> A2["2 vCPU"]
        LB --> A3["2 vCPU"]
        LB --> A4["+ add more"]
    end
```

| | Vertical | Horizontal |
|---|---|---|
| How | Bigger machine | More machines |
| Limit | Hardware ceiling, cost grows steeply | Near-unlimited |
| Downtime | Often a restart | None (add instances live) |
| Fault tolerance | Single point of failure | ✅ survives instance loss |
| Requirements | None | **Stateless app**, load balancer, shared session/cache store |
| Typical for | Databases (initially), quick fix | Web/API tier (auto-scaling groups) |

🗣️ **Say:** "Vertical scaling means a bigger server: simple, but it has a ceiling and is a single point of failure. Horizontal scaling means more servers behind a load balancer: near-unlimited and fault-tolerant, but it requires a stateless application, with sessions and caches in shared stores like Redis. I scale the stateless API tier horizontally with auto-scaling, and databases usually scale vertically first, then with read replicas, caching, and eventually sharding."

### CDN (Content Delivery Network)
A globally distributed network of **edge servers** that **cache content close to users** (CloudFront, Cloudflare, Akamai). A user in Chennai gets images from a Chennai/Mumbai edge instead of a US origin.
- Caches static assets (JS/CSS/images/video), can cache public API GETs, terminates TLS at the edge, absorbs DDoS, compresses.
- **Cache busting:** hashed filenames (`app.3f9c1.js`) + `Cache-Control: immutable, max-age=1y`; `index.html` with `no-cache` (or invalidate it on deploy).

🗣️ "A CDN caches content at edge locations near users, cutting latency and offloading the origin. For a React app I serve the hashed build assets from S3 through CloudFront with long immutable cache headers, and keep index.html revalidated so new deploys show up immediately."

### Redis caching
In-memory key-value store (sub-millisecond): **cache** (cache-aside with TTL), **sessions**, **rate limiting** (`INCR` + `EXPIRE`), **queues** (BullMQ), **pub/sub** (WebSocket fan-out across servers), leaderboards (sorted sets), distributed locks. Data structures: strings, hashes, lists, sets, sorted sets, streams. Persistence optional (RDB snapshots / AOF), but treat cache data as disposable. Managed: AWS ElastiCache. Details in `09`.

---

## 14.13 AWS Basics for Full Stack Deployment — 🟡 P2

```mermaid
flowchart TB
    U["Users"] --> R53["Route 53<br/>DNS: shop.com, api.shop.com"]
    R53 --> CF["CloudFront (CDN)<br/>ACM TLS certificate"]
    CF -->|"static"| S3[("S3 bucket<br/>React build (private, via OAC)")]
    CF -->|"/api/*"| ALB["Application Load Balancer<br/>(public subnets)"]
    subgraph VPC["VPC"]
        ALB --> ASG["EC2 Auto Scaling Group<br/>or ECS Fargate tasks<br/>(private subnets)"]
        ASG --> RDS[("RDS PostgreSQL<br/>Multi-AZ, private subnet")]
        ASG --> EC[("ElastiCache Redis")]
    end
    ASG --> SM["Secrets Manager<br/>(DB password, JWT secret)"]
    ASG --> CW["CloudWatch<br/>logs, metrics, alarms"]
```

| Service | What it is | Role in our app |
|---|---|---|
| **EC2** | Virtual machines | Run Node (or the container host) |
| **ECS Fargate** / EKS | Run containers without managing servers / managed Kubernetes | Run the API image |
| **S3** | Object storage (files, unlimited, 11 nines durability) | React build, product images, invoices |
| **RDS** | Managed relational DB (Postgres/MySQL): backups, patching, Multi-AZ failover, read replicas | Our PostgreSQL |
| **CloudFront** | CDN | Serve React + images globally; route `/api` to ALB |
| **ALB** | Layer-7 load balancer: path routing, health checks, TLS | Distribute API traffic |
| **Route 53** | DNS | Domain records |
| **ACM** | Free TLS certificates | HTTPS on CloudFront/ALB |
| **IAM** | Identities & permissions | Least-privilege roles for tasks/CI |
| **VPC** | Private network; public/private subnets, security groups | DB not reachable from internet |
| **ElastiCache** | Managed Redis | Cache, sessions, queues |
| **Secrets Manager / SSM** | Secret storage + rotation | DB creds, JWT secret |
| **CloudWatch** | Logs, metrics, alarms | Observability |
| Alternatives | Vercel/Netlify (frontend), Render/Railway/Fly.io (backend), Neon/Supabase (Postgres), MongoDB Atlas | Simpler PaaS for small teams |

---

## 14.14 Deploying React + Node + Database: Development → Production — 🔴 P1

```mermaid
flowchart LR
    L["1 LOCAL<br/>docker compose up<br/>(api, web, postgres, redis)<br/>.env (gitignored)"] --> G["2 GIT<br/>feature branch → PR"]
    G --> CI["3 CI<br/>lint · test · build"]
    CI --> ART["4 ARTIFACTS<br/>API image → ECR (SHA tag)<br/>web build → S3"]
    ART --> STG["5 STAGING<br/>migrations + deploy + smoke tests"]
    STG --> PRD["6 PRODUCTION<br/>RDS Multi-AZ · ECS behind ALB ·<br/>CloudFront + S3 · Secrets Manager"]
    PRD --> OBS["7 OPERATE<br/>CloudWatch/Sentry alerts ·<br/>autoscaling · backups · rollback"]
```

**Step by step (say this as your answer):**
1. **Local dev:** monorepo with `apps/web` (Vite) and `apps/api` (Express). `docker compose up` starts Postgres + Redis (+ API). Vite dev server proxies `/api` → `localhost:3000` (no CORS in dev). Config via `.env` (gitignored) with a committed `.env.example`.
2. **Version control:** feature branches, PRs, branch protection on `main`.
3. **CI:** on PR, `npm ci`, lint, tests (with a Postgres service container), build both apps.
4. **Build artifacts:** API → multi-stage Docker image tagged with the git SHA → pushed to ECR. Web → `vite build` → static files with hashed names.
5. **Database:** managed **RDS PostgreSQL** (Multi-AZ, automated backups, PITR) in a private subnet. **Migrations** (node-pg-migrate/Prisma/Knex) run as a pipeline step before the new code goes live, written to be backward-compatible.
6. **Backend:** ECS Fargate service (≥2 tasks across AZs) behind an **ALB** with `/health` checks; secrets injected from **Secrets Manager**; autoscaling on CPU/request count; rolling deploy, automatic rollback if health checks fail.
7. **Frontend:** upload `dist/` to **S3**, serve via **CloudFront** with ACM certificate; `/api/*` behavior routes to the ALB (same origin → simple cookies, no CORS); SPA fallback to `index.html`; invalidate `index.html` on deploy.
8. **DNS & TLS:** Route 53 → CloudFront; HTTPS everywhere, HSTS.
9. **Observability:** structured logs → CloudWatch, metrics + alarms (5xx rate, p95 latency, CPU, DB connections), Sentry for frontend + backend errors, uptime checks.
10. **Operations:** rollback = redeploy previous image tag / previous S3 build; scaling policies; DB backups tested; dependency and image vulnerability scanning.

**Simpler path for a small project/portfolio:** frontend on **Vercel/Netlify**, API on **Render/Railway/Fly.io** (Docker), DB on **Neon/Supabase/RDS** or **MongoDB Atlas**, env vars in the platform dashboard, auto-deploy from GitHub. Same principles, less infrastructure.

🗣️ **Say (60 s):** "Locally I run the stack with Docker Compose. On every PR, GitHub Actions lints, tests against a real Postgres container, and builds. On merge to main, the API is built into a Docker image tagged with the commit SHA and pushed to ECR; migrations run against RDS, which is managed Postgres with Multi-AZ failover and point-in-time backups. ECS Fargate runs at least two API tasks behind an Application Load Balancer with health checks and rolling deploys, and secrets come from Secrets Manager. The React build goes to S3 behind CloudFront, which also routes `/api` to the load balancer, so it's one domain with HTTPS from ACM and no CORS. CloudWatch and Sentry give logs, metrics, and alerts, and rollback is just redeploying the previous image. For a smaller project I'd use Vercel for the frontend and Render with a managed Postgres for the backend, same principles."

---

## ⚡ Git & DevOps Quick Revision
- Git = distributed VCS; GitHub = hosting + PRs + Actions. Branch = pointer to a commit.
- Working dir → `add` → staging → `commit` → local repo → `push` → remote. `fetch` = download only; `pull` = fetch + merge/rebase.
- Merge = merge commit, preserves history, safe. Rebase = replay, linear, rewrites SHAs → never on shared branches; `--force-with-lease`.
- Conflicts: same lines changed → understand both, edit, remove markers, test, add, continue.
- `.gitignore`: node_modules, .env, dist. Leaked secret → rotate.
- Image (immutable template) vs container (running instance). Containers share host kernel (namespaces/cgroups); VMs virtualize hardware.
- Dockerfile: multi-stage, manifests first for caching, `npm ci --omit=dev`, non-root, exec-form CMD, no secrets.
- Compose = local multi-container stack; volumes for DB data; healthcheck ordering.
- CI = build+test every push; CD = deliver/deploy automatically. Rolling / blue-green / canary. Expand-migrate-contract migrations.
- Nginx reverse proxy: TLS, static + SPA fallback, `/api` proxy, load balancing, X-Forwarded-For.
- Vertical = bigger box; horizontal = more boxes (needs stateless). CDN = edge caching; hashed assets immutable, index.html no-cache.
- AWS: EC2/ECS (compute), S3 (files), RDS (DB), CloudFront (CDN), ALB, Route 53, ACM, IAM, VPC, ElastiCache, Secrets Manager, CloudWatch.
