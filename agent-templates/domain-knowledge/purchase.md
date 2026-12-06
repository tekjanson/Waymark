# Purchase Orders — Domain Knowledge

## What This Template Is
A vendor RFQ and purchase order procurement tracker. Rows group by `PO #` into printable purchase orders tracking ordered vs. received quantities and unit costs.

## Column Role Semantics
- `po` — Purchase order or RFQ identifier (e.g. `PO-2001`).
- `vendor` — Supplier or vendor name.
- `date` — Order placement date (`YYYY-MM-DD`).
- `expected` — Expected delivery date (`YYYY-MM-DD`).
- `status` — Procurement stage (`RFQ`, `Sent`, `Confirmed`, `Received`, `Billed`, `Cancelled`).
- `item` — Part, SKU, or material description.
- `qty` — Quantity ordered.
- `received` — Quantity received to date.
- `unitCost` — Cost per unit from vendor.
- `notes` — Freight terms, tracking numbers, or receiving notes.

## Smart Operations

### Receiving & Backorder Tracking
- Compare `received` against `qty` per line item to identify partial deliveries or backorders.
- Move `status` to `Received` once `received >= qty` across all lines of a `PO #`.
