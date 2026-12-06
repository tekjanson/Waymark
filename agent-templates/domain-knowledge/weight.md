# Weight Tracker — Domain Knowledge

## What This Template Is
A longitudinal body weight and composition log. Waymark renders a summary hero (latest weigh-in, total change, entry count), an inline SVG trend sparkline, and a chronological table of entries.

## Column Role Semantics
- `date` — Weigh-in date (`YYYY-MM-DD`).
- `weight` — Numeric weight measurement.
- `unit` — Unit of measurement (`lbs` or `kg`).
- `bodyFat` — Optional body fat percentage (e.g. `17.5%`).
- `notes` — Context such as fasted, post-workout, or travel.

## Smart Operations

### Logging Weigh-Ins
- Append rows chronologically with ISO dates (`YYYY-MM-DD`) and consistent units (`lbs` or `kg`).
- Keep numeric values clean in `Weight` so the sparkline and trend calculation parse accurately.

### Trend Summary
- Compare the earliest and latest entries to report net change, average weekly pace, and most recent measurement.
