# HR & Expenses — Domain Knowledge

## What This Template Is
An employee directory, attendance board, leave tracker, and expense reimbursement queue. Multiple leave or expense request rows can attach to an employee record.

## Column Role Semantics
- `employee` — Employee full name.
- `department` — Team or department name.
- `jobTitle` — Role or title.
- `attendance` — Current status (`In`, `Remote`, `Out`, `On Leave`).
- `requestType` — Leave or reimbursement type (e.g. `PTO`, `Sick Leave`, `Travel Expense`).
- `days` — Number of leave days requested (blank for pure expense rows).
- `expense` — Expense reimbursement amount (blank for leave-only rows).
- `approval` — Approval workflow state (`Pending`, `Approved`, `Paid`, `Declined`).
- `manager` — Approving manager name.
- `notes` — Justification, receipts, or HR notes.

## Smart Operations

### Leave & Reimbursement Approvals
- Summarize pending `days` and `expense` totals by `department` and `approval` state.
- Keep `attendance` and `approval` values aligned with the canonical state lists.
