# Sales Orders — Domain Knowledge

## What This Template Is
A customer quotation and sales order workbook. Multiple rows sharing the same `Order #` group into one multi-line sales order or quote with per-line quantities, discounts, taxes, and customer totals.

## Column Role Semantics
- `order` — Sales order or quote number (e.g. `SO-1001`).
- `customer` — Customer or account name.
- `date` — Order or quote creation date (`YYYY-MM-DD`).
- `validUntil` — Quote expiration or fulfillment deadline (`YYYY-MM-DD`).
- `status` — Order stage (`Quotation`, `Sent`, `Confirmed`, `Invoiced`, `Delivered`, `Cancelled`).
- `product` — Product or service line item description.
- `qty` — Quantity ordered.
- `unitPrice` — Price per unit before discount and tax.
- `discount` — Line discount percentage (`0`–`100`).
- `tax` — Line tax percentage (`0`–`100`).
- `notes` — Terms, shipping instructions, or PO reference.

## Smart Operations

### Creating Multi-Line Orders
- Put `Order #`, `Customer`, `Date`, `Valid Until`, and `Status` on the first line of an order; subsequent line items can share the same `Order #` or leave header fields blank as child rows.
- Calculate line totals as `qty * unitPrice * (1 - discount / 100) * (1 + tax / 100)`.
