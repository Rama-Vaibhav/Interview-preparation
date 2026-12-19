## Server state with TanStack Query — 🔴 P1

Most "state" in a business application is really **server state**: data that lives in a database, is fetched over HTTP, can be changed by other users, and goes stale. Treating it like local state (`useEffect` + `useState` in every component) leads to duplicated requests, missing loading and error states, race conditions and stale screens. **TanStack Query** (formerly React Query) is a cache for server state.

```mermaid
flowchart LR
    C1["Component A<br/>useQuery(['po', 42])"] --> CACHE["Query cache<br/>key → data, status, updatedAt"]
    C2["Component B<br/>useQuery(['po', 42])"] --> CACHE
    CACHE -->|"miss or stale"| FETCH["queryFn → fetch('/api/po/42')"]
    FETCH --> CACHE
    M["useMutation(approvePo)"] -->|"onSuccess: invalidate ['po', 42]"| CACHE
```

```tsx
import { QueryClient, QueryClientProvider, useQuery, useMutation, useQueryClient, keepPreviousData } from '@tanstack/react-query';

const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 30_000, retry: 2, refetchOnWindowFocus: true } },
});
// <QueryClientProvider client={queryClient}><App /></QueryClientProvider>

// A query hook per resource keeps keys and fetchers in one place
export function usePurchaseOrders(params: { supplierId: string; page: number }) {
  return useQuery({
    queryKey: ['purchase-orders', params],                  // the key includes every input
    queryFn: ({ signal }) => api.get<PoPage>('/purchase-orders', { params, signal }),
    placeholderData: keepPreviousData,                      // keep old page visible while the next loads
  });
}

export function useApprovePo() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (poId: string) => api.post(`/purchase-orders/${poId}/approve`),
    onSuccess: (_data, poId) => {
      qc.invalidateQueries({ queryKey: ['purchase-orders'] });          // lists refetch
      qc.invalidateQueries({ queryKey: ['purchase-order', poId] });    // detail refetches
    },
  });
}

function PoList({ supplierId }: { supplierId: string }) {
  const [page, setPage] = useState(1);
  const { data, isPending, isError, error, isFetching } = usePurchaseOrders({ supplierId, page });
  const approve = useApprovePo();
  if (isPending) return <Spinner />;
  if (isError) return <ErrorMessage error={error} />;
  return (
    <>
      {isFetching && <small>Refreshing…</small>}
      <ul>{data.items.map((po) => (
        <li key={po.id}>{po.number}
          <button disabled={approve.isPending} onClick={() => approve.mutate(po.id)}>Approve</button>
        </li>))}
      </ul>
      <Pager page={page} total={data.total} onChange={setPage} />
    </>
  );
}
```

| Concept | Meaning |
|---|---|
| `queryKey` | Identity of the data. Same key means same cache entry; include every parameter that changes the result. |
| `staleTime` | How long data counts as fresh. Fresh data is served from cache without refetching. Default is 0 (always stale). |
| `gcTime` | How long unused data stays in memory after no component uses it (default 5 minutes). |
| Invalidation | Marking queries stale after a mutation, so they refetch. This is how screens stay consistent after changes. |
| `isPending` versus `isFetching` | `isPending`: no data yet. `isFetching`: a request is in flight, possibly a background refresh while old data shows. |

**Optimistic updates** change the cache before the server confirms, then roll back on error. Use them for low-risk, frequent actions (toggling a flag, reordering). Avoid them for consequential business actions such as approvals or postings, where users must see the confirmed result.

> **When not to use:** a page that loads data once, never refetches, and shares it with nobody gains little from a query library. Most real applications are not like that.

## Client state with Zustand — 🔴 P1

After moving server data into TanStack Query, the remaining **client state** is usually small: UI preferences, the current selection, a multi-step wizard, a draft cart. **Zustand** is a minimal store: a hook backed by a closure (the same idea as the counter store in Chapter 4's exercises).

```ts
import { create } from 'zustand';
import { persist } from 'zustand/middleware';

type Line = { materialId: string; qty: number };
type DraftRequisition = {
  lines: Line[];
  addLine: (line: Line) => void;
  removeLine: (materialId: string) => void;
  clear: () => void;
};

export const useDraftRequisition = create<DraftRequisition>()(
  persist(
    (set) => ({
      lines: [],
      addLine: (line) => set((s) => ({ lines: [...s.lines.filter((l) => l.materialId !== line.materialId), line] })),
      removeLine: (id) => set((s) => ({ lines: s.lines.filter((l) => l.materialId !== id) })),
      clear: () => set({ lines: [] }),
    }),
    { name: 'draft-requisition' },          // survives page reloads (localStorage)
  ),
);

// Select only what the component needs: it re-renders only when that slice changes
const lineCount = useDraftRequisition((s) => s.lines.length);
const addLine = useDraftRequisition((s) => s.addLine);
```

> **Security:** anything persisted in `localStorage` is readable by any script on the page, including injected ones (XSS). Never persist tokens, personal data or confidential business data there.

## Choosing where state lives — 🔴 P1

| Kind of state | Examples | Best home |
|---|---|---|
| Server state | Employees, purchase orders, stock levels | TanStack Query (or RTK Query, SWR, Angular services with signals) |
| URL state | Current page, filters, sort order, selected tab | The URL (`useSearchParams`), so views are shareable and survive reloads |
| Form state | Field values, validation errors, dirty flags | React Hook Form (or local state for tiny forms) |
| Local UI state | Is this dropdown open? | `useState` in the component |
| Shared client state, small | Theme, sidebar collapsed, current plant | Context (rarely changing values) or Zustand |
| Shared client state, complex | Offline queues, editors, many interacting slices with history | Redux Toolkit (or Zustand with clear slices) |

How the options compare for shared client state:

| | Context | Redux Toolkit | Zustand |
|---|---|---|---|
| Boilerplate | Minimal | Moderate (slices, store, provider) | Minimal |
| Re-render behaviour | Every consumer re-renders when the value changes | Selector-based | Selector-based |
| Dev tools and time travel | No | Excellent | Via middleware |
| Middleware and structure | None | Strong conventions, good for large teams | Light conventions |
| Typical use | Dependency injection of rarely changing values (theme, current user, locale) | Large apps with complex client-side logic | Most small and medium shared state |

> **Professional note:** the most common state-management mistake in enterprise React code is putting server data in Redux or Context, then hand-writing loading flags, caching and refetching. Separate server state first; the remaining client state is usually small enough that the choice of library hardly matters.

## Folder architecture for growing applications — 🟡 P2

Group by **feature**, not by technical type. A folder per feature keeps related code together and makes ownership clear.

```text
src/
├── app/                      # application shell: providers, router, layout, error boundary
│   ├── providers.tsx
│   └── routes.tsx
├── features/
│   ├── purchase-orders/
│   │   ├── api.ts            # fetchers + query/mutation hooks for this feature
│   │   ├── schemas.ts        # Zod schemas and types
│   │   ├── components/       # PoTable.tsx, PoFilters.tsx, ApproveDialog.tsx
│   │   ├── pages/            # PoListPage.tsx, PoDetailPage.tsx
│   │   └── __tests__/
│   └── inventory/
├── shared/
│   ├── ui/                   # design-system components: Button, Table, Dialog, FormField
│   ├── api/client.ts         # fetch wrapper: base URL, auth, errors, request IDs
│   ├── auth/                 # session hook, ProtectedRoute, permission helpers
│   └── lib/                  # formatting (money, dates), utilities
└── main.tsx
```

Rules that keep it healthy:

- Features may import from `shared`, but **not from each other's internals**. If two features need the same thing, move it to `shared` or expose it through the feature's public entry point.
- **One API client** handles the base URL, credentials, JSON parsing, error mapping and correlation IDs, so individual features never call `fetch` directly.
- Avoid large barrel files (`index.ts` re-exporting everything): they slow builds and tests and create circular imports.

## Authentication in single-page applications — 🔴 P1

Chapter 26 explains authentication protocols in depth. On the frontend, the decisions are where credentials live and how the UI reacts to authentication state.

```mermaid
sequenceDiagram
    participant B as Browser (React SPA)
    participant BFF as Backend-for-Frontend
    participant IdP as Identity provider (OIDC)
    participant API as Business APIs
    B->>BFF: GET /app (no session)
    BFF-->>B: 302 to IdP /authorize (code flow + PKCE)
    B->>IdP: User signs in (SSO, MFA)
    IdP-->>B: 302 back to BFF /callback?code=...
    B->>BFF: /callback?code=...
    BFF->>IdP: Exchange code for tokens (server side)
    BFF-->>B: Set-Cookie session=... with HttpOnly, Secure, SameSite=Lax
    B->>BFF: GET /api/orders (cookie sent automatically)
    BFF->>API: GET /orders with access token
    API-->>BFF: 200 JSON
    BFF-->>B: 200 JSON
```

| Pattern | Where tokens live | Assessment |
|---|---|---|
| **Backend-for-Frontend (BFF) with session cookie** | Server side only; the browser holds an `HttpOnly` cookie | Current best practice for sensitive business apps: tokens never reach JavaScript |
| SPA with OIDC Authorization Code + PKCE, tokens in memory | JavaScript memory; refresh via secure mechanisms | Acceptable with care; XSS can still use tokens while the page is open |
| Tokens in `localStorage` | Readable by any script | Avoid: one XSS bug exposes long-lived credentials |
| Implicit flow | Tokens in the URL fragment | Deprecated; do not use |

**Frontend responsibilities:**

```tsx
export function ProtectedRoute({ permission, children }: { permission?: string; children: React.ReactNode }) {
  const { data: session, isPending } = useSession();            // GET /api/session via TanStack Query
  const location = useLocation();
  if (isPending) return <FullPageSpinner />;
  if (!session) return <Navigate to={`/login?returnTo=${encodeURIComponent(location.pathname)}`} replace />;
  if (permission && !session.permissions.includes(permission)) return <Forbidden />;
  return <>{children}</>;
}

// Show actions according to permissions, but never rely on this for security
{session.permissions.includes('po:approve') && <ApproveButton poId={po.id} />}
```

- **The UI hides; the server enforces.** Hiding a button is user experience. Every API call must be authorised on the server.
- Handle `401` globally in the API client: try a session refresh once, otherwise redirect to login and preserve the return URL.
- Handle `403` as "you do not have access", not as a login problem.
- Sign-out must end the server session and the identity-provider session where required, and clear cached data: `queryClient.clear()`, so the next user on a shared plant terminal cannot see the previous user's data.
- Keep tabs in sync with a `BroadcastChannel` message on logout.

## Testing React components — 🔴 P1

**React Testing Library** (RTL) tests components the way users use them: find elements by role and label, type and click, and assert on what is visible. **Vitest** (or Jest) runs the tests, `@testing-library/user-event` simulates realistic interactions, and **Mock Service Worker** (MSW) intercepts network requests so components use their real data-fetching code.

```tsx
// PoList.test.tsx
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const server = setupServer(
  http.get('/api/purchase-orders', () =>
    HttpResponse.json({ items: [{ id: 'po1', number: '4500012345', status: 'open' }], total: 1 })),
  http.post('/api/purchase-orders/:id/approve', () => new HttpResponse(null, { status: 204 })),
);
beforeAll(() => server.listen({ onUnhandledFrame: 'error' }));   // fail on any unmocked request
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

function renderWithClient(ui: React.ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
}

test('lists purchase orders and approves one', async () => {
  const user = userEvent.setup();
  renderWithClient(<PoList supplierId="17300001" />);

  const row = await screen.findByRole('listitem', { name: /4500012345/ });
  await user.click(within(row).getByRole('button', { name: /approve/i }));

  expect(await screen.findByText(/approved/i)).toBeInTheDocument();
});

test('shows an error when the API fails', async () => {
  server.use(http.get('/api/purchase-orders', () => new HttpResponse(null, { status: 500 })));
  renderWithClient(<PoList supplierId="17300001" />);
  expect(await screen.findByRole('alert')).toHaveTextContent(/could not load/i);
});
```

The examples use MSW 3, which renamed the `onUnhandledRequest` option of MSW 2 to `onUnhandledFrame`. Check which major version your project uses.

**Query priority** in RTL: `getByRole` (with an accessible name) first, then `getByLabelText`, `getByPlaceholderText` and `getByText`; `getByTestId` last. Tests written this way double as accessibility checks: if a button has no accessible name, the test cannot find it.

**What not to test:** implementation details (state variable names, how many times a hook ran), third-party libraries, and styling. Test behaviour: what the user sees and what requests are made. Chapter 29 covers end-to-end tests with Playwright.

## React 19 and the React Compiler — 🟡 P2

At the time of writing, React 19 is the current major version. Features you will meet in newer codebases:

| Feature | What it does |
|---|---|
| Actions, `useActionState`, `useFormStatus` | Async functions passed to `<form action>`; pending and error state handled by React |
| `useOptimistic` | Show an optimistic value while an action is in flight, reverting automatically on failure |
| `use(promise)` / `use(context)` | Read a promise (with Suspense) or context, even conditionally |
| `ref` as a prop | `forwardRef` is no longer needed for function components |
| Document metadata | `<title>` and `<meta>` rendered in components are placed in `<head>` |
| **React Compiler** (stable since late 2025) | A build-time compiler that memoises components and values automatically, making most manual `useMemo`, `useCallback` and `React.memo` unnecessary |

With the compiler enabled, write plain, idiomatic React and let it optimise; the Rules of React (pure render, no mutation of props or state) matter even more, because the compiler assumes them. Check which React version and build setup your project uses before applying these features.

## Exercises

1. **[Build, Medium]** Convert a component that fetches a paginated employee list with `useEffect` and `useState` into a `useEmployees({ page, search })` hook built on TanStack Query. Keep the previous page visible while the next loads, and put `page` and `search` in the URL.
2. **[Build, Medium]** Implement `useUpdateEmployeeStatus()` with an optimistic update that changes the status in the cached list immediately and rolls back with an error message if the server rejects it. State one business action where you would *not* use an optimistic update, and why.
3. **[Design, Medium]** For a maintenance work-order app, list each piece of state (work orders, filters, the selected work order, an unsaved checklist, the logged-in user, the theme) and decide where it lives, justifying each choice with the table in this section.
4. **[Build, Medium]** Write RTL tests for a `LoginForm` that: shows validation errors for empty fields; disables the submit button while submitting; shows the server's error message on a `401`; and calls `onSuccess` on a `200`. Use MSW for the API.
5. **[Concept, Hard]** A security reviewer flags that the SPA stores the access token in `localStorage` and the refresh token in another `localStorage` key. Explain the risk to the business, then design a migration to a BFF with an `HttpOnly` session cookie, including what changes in the frontend, the backend and the CSRF protection.

<!-- SOLUTIONS -->

### Exercise 1 — Query hook with URL state

```tsx
export function useEmployees({ page, search }: { page: number; search: string }) {
  return useQuery({
    queryKey: ['employees', { page, search }],
    queryFn: ({ signal }) =>
      api.get<EmployeePage>('/employees', { params: { page, pageSize: 25, q: search || undefined }, signal }),
    placeholderData: keepPreviousData,
    staleTime: 15_000,
  });
}

function EmployeesPage() {
  const [params, setParams] = useSearchParams();
  const page = Number(params.get('page') ?? '1');
  const search = params.get('q') ?? '';
  const { data, isPending, isError, isPlaceholderData } = useEmployees({ page, search });
  const setPage = (p: number) => setParams((prev) => { prev.set('page', String(p)); return prev; });
  // render table (dimmed while isPlaceholderData), pager calling setPage, search input updating ?q= and resetting page to 1
}
```

Putting `page` and `q` in the URL makes the view shareable, survives a reload, and makes the browser's Back button behave as users expect. Changing the search must reset the page to 1, or the user can land on an empty page 7 of a shorter result set.

### Exercise 2 — Optimistic status update

```tsx
export function useUpdateEmployeeStatus(listKey: readonly unknown[]) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, status }: { id: number; status: Employee['status'] }) =>
      api.patch(`/employees/${id}`, { status }),
    onMutate: async ({ id, status }) => {
      await qc.cancelQueries({ queryKey: listKey });            // stop in-flight refetches overwriting us
      const previous = qc.getQueryData<EmployeePage>(listKey);
      qc.setQueryData<EmployeePage>(listKey, (old) =>
        old && { ...old, items: old.items.map((e) => (e.id === id ? { ...e, status } : e)) });
      return { previous };
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.previous) qc.setQueryData(listKey, ctx.previous);   // roll back
      toast.error('Status change was rejected by the server');
    },
    onSettled: () => qc.invalidateQueries({ queryKey: ['employees'] }),   // reconcile with the server
  });
}
```

Do not use optimistic updates for actions with significant consequences or likely rejection, such as approving a purchase order, posting a goods receipt, or releasing a payment. The user must see the server-confirmed result (and any error, such as "budget exceeded") before believing the action happened.

### Exercise 3 — Where state lives (model answer)

| State | Home | Reason |
|---|---|---|
| Work-order list and details | TanStack Query | Server data shared across screens, changed by other users |
| Filters (status, plant, assignee), sort, page | URL search parameters | Shareable links, survives reload, Back button works |
| Selected work order in a master–detail view | URL path (`/work-orders/:id`) | Deep-linkable from notifications and emails |
| Unsaved checklist answers | React Hook Form, optionally persisted as a draft (Zustand with `persist`, or a server-side draft) | Form state; drafts protect technicians' work on flaky networks |
| Logged-in user and permissions | Session query (`useSession`) via TanStack Query, exposed through a small hook | It is server state; caching avoids repeated calls |
| Theme | Context or Zustand, persisted to `localStorage` | Rarely changes, harmless to persist |

### Exercise 4 — LoginForm tests (outline)

```tsx
test('validates required fields', async () => {
  const user = userEvent.setup();
  render(<LoginForm onSuccess={vi.fn()} />);
  await user.click(screen.getByRole('button', { name: /sign in/i }));
  expect(await screen.findByText(/username is required/i)).toBeInTheDocument();
  expect(screen.getByText(/password is required/i)).toBeInTheDocument();
});

test('shows the server message on 401', async () => {
  server.use(http.post('/api/login', () => HttpResponse.json({ message: 'Invalid credentials' }, { status: 401 })));
  const user = userEvent.setup();
  render(<LoginForm onSuccess={vi.fn()} />);
  await user.type(screen.getByLabelText(/username/i), 'asha');
  await user.type(screen.getByLabelText(/password/i), 'wrong');
  await user.click(screen.getByRole('button', { name: /sign in/i }));
  expect(await screen.findByRole('alert')).toHaveTextContent(/invalid credentials/i);
});

test('disables submit while pending and calls onSuccess', async () => {
  let release!: () => void;
  server.use(http.post('/api/login', async () => {
    await new Promise<void>((r) => { release = r; });
    return HttpResponse.json({ ok: true });
  }));
  const onSuccess = vi.fn();
  const user = userEvent.setup();
  render(<LoginForm onSuccess={onSuccess} />);
  await user.type(screen.getByLabelText(/username/i), 'asha');
  await user.type(screen.getByLabelText(/password/i), 'secret');
  await user.click(screen.getByRole('button', { name: /sign in/i }));
  expect(screen.getByRole('button', { name: /signing in/i })).toBeDisabled();
  release();
  await waitFor(() => expect(onSuccess).toHaveBeenCalledOnce());
});
```

The pending test holds the mocked response open with a promise, so the in-between state can be asserted deterministically instead of relying on timing.

### Exercise 5 — From `localStorage` tokens to a BFF

**Risk:** any XSS flaw, including one in a third-party script or dependency, lets an attacker read both tokens and use them from their own machine. The refresh token gives long-lived access, possibly for days, without the user's knowledge, and access cannot be cut off by closing the browser. In a company handling defence and financial data, that is a serious breach path.

**Migration:**

1. **Backend:** add a BFF (a small server or a gateway module) that performs the OIDC Authorization Code flow with PKCE as a confidential client, stores tokens server side (in a session store such as Redis), and issues an `HttpOnly; Secure; SameSite=Lax` session cookie. The BFF proxies API calls, attaching the access token and refreshing it when needed.
2. **Frontend:** delete all token handling code. API calls go to the BFF's same-origin `/api` path with `credentials: 'include'` (implicit for same origin). Add `useSession()` against `/api/session`. On `401`, redirect to the BFF's `/login` route.
3. **CSRF:** cookies are sent automatically, so state-changing endpoints need protection. `SameSite=Lax` blocks most cross-site requests; add a check of the `Origin` header (or `Sec-Fetch-Site`) on unsafe methods, plus a CSRF token if the application must support older browsers or cross-site embedding.
4. **Rollout:** run both mechanisms in parallel for a release, force-expire old refresh tokens at the identity provider, then remove the old code. Review the Content Security Policy at the same time, since XSS remains the root threat.
