# Construction RFI — Domain Knowledge

## What This Template Is
A Request for Information (RFI) tracker for construction and engineering teams. Each row represents an RFI item rendered across a stage Kanban board (`Draft` → `Open` → `Pending` → `Closed`) with response due dates, assignees, and official engineering responses.

## Column Role Semantics
- `rfiNumber` — Unique RFI identifier (e.g. `RFI-001`).
- `subject` — Question, clarification topic, or title.
- `status` — Lifecycle stage (`Draft`, `Open`, `Pending`, `Closed`).
- `assignedTo` — Engineer, architect, or subcontractor responsible.
- `responseDue` — Target response deadline (`YYYY-MM-DD`).
- `officialResponse` — Binding written answer or resolution.
- `note` — Field notes, discussion context, or follow-up rows.

## Smart Operations

### Creating or Updating RFIs
- Assign sequential `RFI Number` identifiers when adding new rows.
- Keep `status` within `Draft`, `Open`, `Pending`, or `Closed`.
- Populate `officialResponse` before transitioning an RFI to `Closed`.

### Overdue & Open Triage
- Highlight RFIs whose `status` is `Open` or `Pending` and whose `responseDue` is past due.
- Group open workload by `assignedTo` so bottlenecks are clear.
