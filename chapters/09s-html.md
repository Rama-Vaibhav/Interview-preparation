## HTML in enterprise applications — 🟡 P2

Internal business applications are form-heavy and data-dense: requisition forms, inspection checklists, approval screens, tables with hundreds of rows. Three areas deserve more attention than they usually get.

### Accessible forms are better forms

Accessibility is often treated as a public-website concern, but internal users include people with low vision, colour blindness, repetitive strain injuries, and operators wearing gloves on a shop-floor tablet. Accessible forms are also faster for every power user, because they work properly with the keyboard.

```html
<form novalidate aria-describedby="form-hint">
  <p id="form-hint">Fields marked * are required.</p>

  <label for="qty">Quantity *</label>
  <input id="qty" name="qty" type="number" inputmode="decimal" min="1" step="1" required
         aria-describedby="qty-help qty-error" aria-invalid="true" />
  <p id="qty-help">Enter whole units, as per the material's base unit.</p>
  <p id="qty-error" role="alert">Quantity must be at least 1.</p>

  <fieldset>
    <legend>Priority *</legend>
    <label><input type="radio" name="priority" value="normal" checked /> Normal</label>
    <label><input type="radio" name="priority" value="urgent" /> Urgent</label>
  </fieldset>

  <button type="submit">Submit requisition</button>
</form>
```

Key points:

- Every input has a **visible label** connected with `for`/`id`. Placeholder text is not a label: it disappears as soon as the user types.
- Help and error text are linked with `aria-describedby`, and invalid fields are marked with `aria-invalid`, so screen readers announce them.
- Groups of radio buttons or checkboxes use `fieldset` and `legend`.
- `inputmode` chooses the right on-screen keyboard on tablets; `type="number"` adds spin buttons that some teams avoid for codes such as material numbers. A material code is text, even if it contains only digits.
- Errors are shown next to the field **and** summarised at the top of long forms, with focus moved to the summary after a failed submit.

### Data tables

```html
<table>
  <caption>Open purchase orders for supplier 17300001</caption>
  <thead>
    <tr><th scope="col">PO number</th><th scope="col">Date</th><th scope="col" class="num">Value (₹)</th></tr>
  </thead>
  <tbody>
    <tr><th scope="row">4500012345</th><td>2026-12-01</td><td class="num">1,24,500.00</td></tr>
  </tbody>
</table>
```

Use real `<table>` markup for tabular data, never a grid of `div` elements: tables give screen readers row and column context for free. Right-align numeric columns, and use the same number of decimal places down a column so values can be compared at a glance.

### The `dialog` element

The native `<dialog>` element, opened with `showModal()`, provides a modal with focus trapping, the Escape key and a backdrop, which used to need a library:

```html
<dialog id="confirm-reject">
  <form method="dialog">
    <h2>Reject requisition PR-1042?</h2>
    <label for="reason">Reason *</label>
    <textarea id="reason" required></textarea>
    <button value="cancel">Cancel</button>
    <button value="confirm">Reject</button>
  </form>
</dialog>
<script>
  const dlg = document.getElementById('confirm-reject');
  dlg.addEventListener('close', () => { if (dlg.returnValue === 'confirm') { /* submit rejection */ } });
  // dlg.showModal();
</script>
```

> **In the enterprise:** confirmation dialogs for irreversible actions (reject, cancel, post to ERP) should state exactly what will happen and require a reason where an audit trail needs one. Chapter 46 explains why the reason belongs in the audit log.

## Exercises

1. **[Build, Easy]** Build an accessible "material receipt" form with fields for PO number, material, quantity, unit, storage location (select), and an "inspection required" checkbox. Validate on submit and show errors as described in this section. Test it using only the keyboard.
2. **[Concept, Medium]** A colleague builds a data grid out of nested `div` elements with click handlers. List four accessibility and usability problems this causes and how real table markup (or the ARIA grid pattern) solves them.
3. **[Debug, Easy]** A page's Lighthouse accessibility score is 62. The report lists: images without `alt`, low-contrast grey text, buttons with only an icon, and form fields without labels. Fix each in a small sample page and re-run the audit.
4. **[Concept, Medium]** Explain why a page using `async` scripts sometimes throws "cannot read properties of null" on load while the same page with `defer` never does, using the rendering pipeline described in this chapter.

<!-- SOLUTIONS -->

### Exercise 1 — Accessible receipt form (key points)

A complete answer has: a `label` for every control; a `select` for storage location with a placeholder option that has an empty value and is required; `aria-describedby` linking each field to its error message; an error summary with `role="alert"` (or focus moved to it) after a failed submit; `type="text"` with `inputmode="numeric"` and a `pattern` for the PO number (it is an identifier, not a quantity); and a visible focus outline. The keyboard test passes when you can complete and submit the form with Tab, Shift+Tab, the arrow keys (for radio buttons and select options), Space and Enter, and always see where focus is.

### Exercise 2 — Problems with `div` grids

1. **No semantics.** Screen readers cannot announce "row 3 of 50, column PO number". With `<table>`, `<th scope>` and `<caption>`, they can.
2. **No keyboard access.** `div` elements with click handlers are not focusable and do not respond to Enter or Space. Interactive cells need real buttons or links, or the full ARIA grid pattern with roving `tabindex` and arrow-key handling.
3. **Copy and paste lose structure.** Users routinely copy table data into Excel; real tables paste as rows and columns.
4. **Printing and zooming break.** Tables reflow predictably and repeat headers when printed (`thead` repeats on each page).

When a data grid really needs advanced behaviour (virtual scrolling of 100,000 rows, inline editing), use a mature grid library (AG Grid, TanStack Table with accessible markup) rather than building one from `div` elements.

### Exercise 3 — Lighthouse fixes

- Informative images get a meaningful `alt`; decorative ones get `alt=""` so screen readers skip them.
- Text contrast must meet WCAG AA: at least 4.5:1 for normal text and 3:1 for large text. Darken the grey (for example from `#999` to `#595959` on white).
- Icon-only buttons need an accessible name: `<button aria-label="Delete line 3">` with the icon marked `aria-hidden="true"`.
- Fields need associated labels (`<label for>`), or `aria-label` when a visible label is really impossible.

Lighthouse finds only part of all accessibility problems. Keyboard testing and a screen reader check (VoiceOver on macOS, NVDA on Windows) catch the rest.

### Exercise 4 — `async` versus `defer`

An `async` script runs as soon as it has downloaded, which may be **before the parser has reached** the elements it looks up. Whether it fails depends on network timing, so the bug is intermittent: fast on a developer's machine, broken on a slow plant network. A `defer` script always runs **after** the document has been parsed, in document order, just before `DOMContentLoaded`, so the elements exist. Use `defer` (or `type="module"`, which is deferred by default) for application code, and `async` only for independent scripts such as analytics.
