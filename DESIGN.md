# DESIGN.md — Engineer.PU CMMS

Durable visual decisions for this app. The Work Order creation surface follows
[`docs/task/DESIGN-WO-New.md`](docs/task/DESIGN-WO-New.md); this file records the
implemented rules so later screens can reuse them instead of re-inventing them.

## Visual direction

Clean utility-first. Flat surfaces, hairline borders, one solid blue for primary
action. No gradients, neon, decorative shadows, or oversized radius. Data entry
reads top to bottom in one column; hierarchy comes from weight and spacing, not
color.

Scope: new styles are namespaced under `.wo-create-*`, `.wo-field`, `.wo-seg-*`,
`.wo-btn`, and do not modify the existing global component classes.

## Tokens

| Token | Value | Use |
| :--- | :--- | :--- |
| canvas | `#FFFFFF` | form card / input surface |
| page | `#F8FAFC` | snapshot / inset surface |
| text | `#0F172A` | headings, labels, input text |
| muted | `#64748B` | helper text, placeholders, metadata |
| border | `#CBD5E1` | input borders |
| hairline | `#E2E8F0` | card, footer, inset borders |
| primary | `#0284C7` | primary button, focus border/ring |
| primary-hover | `#0369A1` | primary hover |
| secondary-bg | `#F1F5F9` | Batal button, active combobox row |
| secondary-text | `#334155` | Batal label |
| danger | `#DC2626` | required marker, invalid border, error text |

Type: 24px/700 page title, 13–14px/400 metadata, 13.5px/600 field labels,
14px/400 inputs, 14px/600 buttons. Font stack is Inter → Plus Jakarta Sans →
system sans; no font download is added.

Metrics: container max 720px, card padding 28–32px (20px mobile), field gap
20px, label-to-input 7px, control height 42px, radius 6px (8px card).

## Page structure

1. Breadcrumb: `Work Orders / Baru`.
2. Header: `Buat Work Order Baru` + metadata
   `Mode Convert WR / Pembuatan Manual • Building otomatis snapshot dari aset`.
3. White card containing the form.
4. Fields in order: Tipe WO, Aset, Judul Pekerjaan, Prioritas, Jatuh Tempo (WIB),
   Estimasi Biaya (Rp), Flag Khusus.
5. Footer: `Batal` (secondary link) then `Simpan Work Order` (primary), right
   aligned, 12px gap; column on mobile.

## Component behavior

- **Tipe WO** — select: CM (Corrective Maintenance), PM (Preventive
  Maintenance), INSPECTION (Inspection).
- **Aset** — searchable combobox against `GET /api/assets?q=…`; only `ACTIVE`
  and `OUT_OF_SERVICE` rows are shown, matching server `SELECTABLE_STATUSES`.
  Keyboard: ArrowUp/Down move, Enter selects, Escape closes. Selecting an asset
  shows a read-only **Building snapshot** inset (building • floor • room). The
  snapshot is display only; the server derives `buildingId` from the asset.
- **Prioritas** — four native radios styled as a segmented control, each with a
  semantic dot: LOW `#64748B`, MEDIUM `#0284C7`, HIGH `#D97706`, CRITICAL
  `#DC2626`.
- **Jatuh Tempo (WIB)** — native `datetime-local`, interpreted as UTC+7. Helper
  line shows the Indonesian preview (`29 Des 2026, 17:00 WIB`).
- **Estimasi Biaya** — `Rp` prefix inside the field, digits only, thousands
  separators on every keystroke, max 12 digits (server `MONEY_PATTERN`).
- **Flag Khusus** — real checkboxes: `Darurat (Emergency)` and `Butuh Shutdown`.

## States

- Default: `#CBD5E1` border, white surface.
- Hover: `#94A3B8` border.
- Focus: `#0284C7` border + `0 0 0 2px rgba(2,132,199,.2)` ring.
- Error: `#DC2626` border, 12px message directly below the field; required
  fields marked with `*`.
- Disabled/submitting: 60% opacity, `not-allowed`; submit label becomes
  `Menyimpan...` with a 14px spinner; fields disabled while submitting.
- Server failure: single alert above the form with the server message.

## Validation and payload

`app/work-order/new/create-form-schema.ts` owns the Zod schema, types, rupiah
helpers, WIB conversion, and payload mapping. Client validation runs before
submit; the server remains authoritative.

Form values match the design brief (`woType`, `assetId`, `buildingSnapshot`,
`title`, `priority`, `dueDate`, `estimatedCost`, `flags`). The request body maps
to the existing strict `createSchema` contract, which is unchanged:

```json
{
  "type": "CM",
  "assetId": 123,
  "title": "Perbaikan kebocoran pipa drain AC",
  "priority": "HIGH",
  "dueAt": "2026-12-29T17:00:00+07:00",
  "estimatedCost": "1500000",
  "requiresShutdown": true,
  "isEmergency": false
}
```

- `dueDate` empty → `dueAt: null`; otherwise ISO-8601 with `+07:00`.
- `estimatedCost` empty → `null`; otherwise a decimal string.
- `buildingSnapshot` is never posted; extra keys would be rejected by
  `createSchema.strict()` and would duplicate a server-owned decision.

## Files

- `app/work-order/new/page.tsx` — auth guard, header, card shell.
- `app/work-order/new/create-work-order-form.tsx` — client form and combobox.
- `app/work-order/new/create-form-schema.ts` — validation, formatting, mapping.
- `app/globals.css` — scoped `.wo-create-*` / `.wo-*` styles.
- `tests/security/wo-create-form-unit.test.ts` — schema, rupiah, WIB, payload.

## Accessibility

Labels are associated with inputs; `aria-invalid` marks invalid fields; errors
render next to their field; the combobox exposes `role="combobox"`,
`aria-expanded`, `aria-controls`, `role="listbox"`/`option`, and
`aria-selected`; snapshot updates use `aria-live="polite"`; focus rings are
visible on buttons, segmented options, and inputs.
