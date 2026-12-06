# Point of Sale — Domain Knowledge

## What This Template Is
A retail catalog, stock ledger, and interactive POS register backed by Google Sheets. Each row represents a sellable product SKU with pricing, tax rate, inventory on hand, cumulative units sold, and last receipt metadata.

## Column Role Semantics
- `sku` — Unique SKU or barcode identifier (e.g. `SKU-101`).
- `product` — Display name on the register grid.
- `category` — Store category tab for quick filtering.
- `price` — Unit selling price.
- `tax` — Applicable sales tax percentage.
- `stock` — Current inventory units on hand.
- `sold` — Cumulative units sold.
- `payment` — Payment method on the most recent sale (`Cash`, `Card`, `Split`).
- `receipt` — Receipt identifier (e.g. `POS-1004`).
- `notes` — Product variant or register notes.

## Smart Operations

### Checkout & Inventory Sync
- Decrement `Stock` and increment `Sold` atomically when recording completed sales, and update `Payment` and `Receipt #`.
- Flag SKUs with low `Stock` for replenishment.
