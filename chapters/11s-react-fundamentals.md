## Enterprise forms with React Hook Form and Zod — 🔴 P1

Business applications are mostly forms, and large forms with validation, conditional fields and server errors are where React code gets messy. The common professional combination is **React Hook Form** (fast, uncontrolled inputs registered with refs) and **Zod** (one schema for types and validation, shareable with the backend as in Chapter 6).

```tsx
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';

const RequisitionSchema = z.object({
  material: z.string().min(1, 'Material is required'),
  quantity: z.coerce.number().int().positive('Quantity must be positive'),
  neededBy: z.coerce.date().refine((d) => d > new Date(), 'Date must be in the future'),
  justification: z.string().max(500).optional(),
});
type RequisitionInput = z.input<typeof RequisitionSchema>;    // what the inputs hold
type RequisitionValues = z.output<typeof RequisitionSchema>;  // what submit receives (number, Date)

export function RequisitionFormView({ onSubmit }: { onSubmit: (v: RequisitionValues) => Promise<void> }) {
  const { register, handleSubmit, setError, formState: { errors, isSubmitting } } =
    useForm<RequisitionInput, unknown, RequisitionValues>({ resolver: zodResolver(RequisitionSchema) });

  const submit = handleSubmit(async (values) => {
    try {
      await onSubmit(values);
    } catch {
      // map server-side validation errors back onto fields
      setError('root', { message: 'Could not save. Please try again.' });
    }
  });

  return (
    <form onSubmit={submit} noValidate>
      <label htmlFor="material">Material *</label>
      <input id="material" {...register('material')} aria-invalid={!!errors.material} aria-describedby="material-err" />
      {errors.material && <p id="material-err" role="alert">{errors.material.message}</p>}

      <label htmlFor="quantity">Quantity *</label>
      <input id="quantity" inputMode="numeric" {...register('quantity')} aria-invalid={!!errors.quantity} />
      {errors.quantity && <p role="alert">{errors.quantity.message}</p>}

      <label htmlFor="neededBy">Needed by *</label>
      <input id="neededBy" type="date" {...register('neededBy')} />
      {errors.neededBy && <p role="alert">{errors.neededBy.message}</p>}

      {errors.root && <p role="alert">{errors.root.message}</p>}
      <button type="submit" disabled={isSubmitting}>{isSubmitting ? 'Saving…' : 'Submit'}</button>
    </form>
  );
}
```

Why this combination works well:

- Inputs are **uncontrolled**, so typing does not re-render the whole form, which matters with 50 fields.
- The **schema is the single source of truth** for types and rules, and the backend validates with the same schema (or an equivalent one generated from OpenAPI).
- Server errors (such as "material blocked for purchasing") can be shown on the right field with `setError`.
- `z.coerce` turns the strings that inputs produce into numbers and dates, so the schema's **input** type differs from its **output** type. Passing both to `useForm<Input, unknown, Output>` keeps the types honest: fields hold raw input, and the submit handler receives parsed values. With Zod 4, writing `useForm<z.infer<typeof Schema>>` here is a compile error.
- Disabling the submit button while `isSubmitting` prevents double submission, though the server must still be idempotent (Chapter 25), because users can also refresh or retry.

React 19 also added **actions** for forms (`<form action={fn}>`, `useActionState`, `useFormStatus`, `useOptimistic`). They suit simpler forms and frameworks with server functions such as Next.js. React Hook Form remains common for complex client-side forms.

## Exercises

1. **[Build, Easy]** Build a `StockTable` component that receives `rows` as props and supports sorting by clicking column headers (ascending, then descending), with the sort state in the component. Rows must have stable keys.
2. **[Debug, Medium]** This component shows the wrong employee when the user switches quickly between two employees. Explain the race and fix it in two ways (an ignore flag and an `AbortController`).
   ```tsx
   function EmployeeCard({ id }: { id: number }) {
     const [emp, setEmp] = useState<Employee | null>(null);
     useEffect(() => {
       fetch(`/api/employees/${id}`).then((r) => r.json()).then(setEmp);
     }, [id]);
     return <div>{emp?.name}</div>;
   }
   ```
3. **[Debug, Medium]** A counter increments by one instead of three when the button is clicked. Explain why, then fix it.
   ```tsx
   const [count, setCount] = useState(0);
   const addThree = () => { setCount(count + 1); setCount(count + 1); setCount(count + 1); };
   ```
4. **[Build, Medium]** Write a custom hook `useDebouncedValue<T>(value: T, ms: number): T` and use it in a material search box that only fetches after typing stops for 300 ms.
5. **[Build, Medium]** Using React Hook Form and Zod, build a "new employee" form with conditional validation: if `employmentType` is `contract`, `contractEndDate` is required and must be after `joinDate`.
6. **[Concept, Hard]** Explain the "stale closure" problem with `setInterval` inside `useEffect`, and give two correct solutions, explaining the trade-off between them.

<!-- SOLUTIONS -->

### Exercise 1 — Sortable table

```tsx
type Row = { material: string; location: string; qty: number };
type SortKey = keyof Row;

export function StockTable({ rows }: { rows: Row[] }) {
  const [sort, setSort] = useState<{ key: SortKey; dir: 'asc' | 'desc' } | null>(null);
  const sorted = useMemo(() => {
    if (!sort) return rows;
    const dir = sort.dir === 'asc' ? 1 : -1;
    return rows.toSorted((a, b) => {
      const x = a[sort.key], y = b[sort.key];
      return (typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y))) * dir;
    });
  }, [rows, sort]);
  const toggle = (key: SortKey) =>
    setSort((s) => (s?.key === key ? { key, dir: s.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: 'asc' }));
  const ariaSort = (key: SortKey) => (sort?.key === key ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none');

  return (
    <table>
      <thead><tr>
        {(['material', 'location', 'qty'] as const).map((k) => (
          <th key={k} aria-sort={ariaSort(k)}><button onClick={() => toggle(k)}>{k}</button></th>
        ))}
      </tr></thead>
      <tbody>{sorted.map((r) => <tr key={`${r.material}|${r.location}`}><td>{r.material}</td><td>{r.location}</td><td>{r.qty}</td></tr>)}</tbody>
    </table>
  );
}
```

`toSorted` avoids mutating the `rows` prop. The key combines the fields that identify a row; an index key would break when sorting reorders the rows. The header buttons and `aria-sort` make sorting accessible.

### Exercise 2 — Out-of-order responses

If the user switches from employee 1 to employee 2 and the request for employee 1 is slower, its response arrives last and overwrites employee 2's data.

```tsx
// Fix 1: ignore stale responses
useEffect(() => {
  let ignore = false;
  fetch(`/api/employees/${id}`).then((r) => r.json()).then((data) => { if (!ignore) setEmp(data); });
  return () => { ignore = true; };
}, [id]);

// Fix 2: cancel the stale request
useEffect(() => {
  const controller = new AbortController();
  fetch(`/api/employees/${id}`, { signal: controller.signal })
    .then((r) => r.json())
    .then(setEmp)
    .catch((err) => { if (err.name !== 'AbortError') console.error(err); });
  return () => controller.abort();
}, [id]);
```

The second fix also saves bandwidth and server work. In real applications a data-fetching library such as TanStack Query (Chapter 12) handles this, plus caching, retries and loading states.

### Exercise 3 — Batched state updates

All three calls read the same `count` from the current render's closure, so each sets the value to `count + 1`. React batches them, and the result is `count + 1`. Use the **updater form**, which receives the latest pending value:

```tsx
const addThree = () => { setCount((c) => c + 1); setCount((c) => c + 1); setCount((c) => c + 1); };
```

### Exercise 4 — `useDebouncedValue`

```tsx
export function useDebouncedValue<T>(value: T, ms: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(value), ms);
    return () => clearTimeout(t);              // reset the timer on every change
  }, [value, ms]);
  return debounced;
}

function MaterialSearch() {
  const [q, setQ] = useState('');
  const debouncedQ = useDebouncedValue(q.trim(), 300);
  const { data, isFetching } = useQuery({
    queryKey: ['materials', debouncedQ],
    queryFn: ({ signal }) => fetch(`/api/materials?q=${encodeURIComponent(debouncedQ)}`, { signal }).then((r) => r.json()),
    enabled: debouncedQ.length >= 2,
  });
  // render the input bound to q, plus results from data
}
```

### Exercise 5 — Conditional validation with `superRefine`

```ts
const EmployeeSchema = z.object({
  name: z.string().min(1),
  joinDate: z.coerce.date(),
  employmentType: z.enum(['permanent', 'contract']),
  contractEndDate: z.coerce.date().optional(),
}).superRefine((v, ctx) => {
  if (v.employmentType !== 'contract') return;
  if (!v.contractEndDate) {
    ctx.addIssue({ code: 'custom', path: ['contractEndDate'], message: 'End date is required for contracts' });
  } else if (v.contractEndDate <= v.joinDate) {
    ctx.addIssue({ code: 'custom', path: ['contractEndDate'], message: 'End date must be after the join date' });
  }
});
```

In the form, use `watch('employmentType')` to show the end-date field only for contracts. Note that an empty date input submits `""`, which `z.coerce.date()` turns into an invalid date; a `z.preprocess` step that maps `""` to `undefined` handles optional date inputs cleanly. The backend applies the same rule, because the browser can be bypassed.

### Exercise 6 — Stale closures with intervals

```tsx
// Bug: the effect runs once, so the interval callback sees count = 0 forever
useEffect(() => {
  const t = setInterval(() => setCount(count + 1), 1000);
  return () => clearInterval(t);
}, []);
```

The callback closes over the `count` of the first render. Solutions:

1. **Updater function:** `setCount((c) => c + 1)`. The callback no longer reads `count`, so the empty dependency array is correct. Simplest when you only need the previous state.
2. **Ref holding the latest value or callback:** store the latest callback in a `useRef`, update it on every render, and have the interval call `ref.current()`. Use this when the interval must read several pieces of current state or props without restarting the timer.

Adding `count` to the dependency array also "works", but it tears down and recreates the interval on every tick, which drifts and wastes work.
