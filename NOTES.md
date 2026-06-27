# Implementation Notes

## Step 1 — Real Source Database Schema

Source file: `pages.db`

### Table: `docs` (single table, 781,732 rows)

| Column         | Type    | Notes                                                       |
| -------------- | ------- | ----------------------------------------------------------- |
| `id`           | TEXT    | **Primary key** — stable unique ID, use as `source_id`     |
| `source_index` | TEXT    | Batch identifier, e.g. `pages-2026.01.20`                  |
| `timestamp`    | TEXT    | ISO 8601 datetime, e.g. `2026-01-20T18:40:43.142Z`         |
| `doc_id`       | TEXT    | Nullable; null in all sampled rows                          |
| `cap_code`     | INTEGER | Pager address — as assumed                                  |
| `frag`         | TEXT    | Fragment ID, single char e.g. `'K'`, `'3'`                 |
| `frequency`    | TEXT    | Radio frequency as string, e.g. `'929.9375'` (plan assumed REAL) |
| `message`      | TEXT    | Decoded message body — as assumed                           |
| `protocol`     | TEXT    | e.g. `'FLEX'`, `'FLEX_NEXT'`                               |
| `type`         | TEXT    | e.g. `'ALN'`                                               |

### Corrections to Plan Section 4

- Table is `docs`, not `messages`.
- `id` (TEXT) is the stable unique row identifier — use as `source_id` for idempotent import. No synthetic hash needed.
- `frequency` is TEXT in the source (store as text in PocketBase too, or cast to number on import).
- Additional columns worth importing: `source_index`, `frag`, `protocol`, `type`. These may be useful for filtering/research.
- `doc_id` is nullable and appears unused — import it anyway for completeness.

### PocketBase `messages` collection — revised fields

Import all source columns. Suggested PocketBase field additions beyond the plan:

| Field          | PB Type | Notes                              |
| -------------- | ------- | ---------------------------------- |
| `source_id`    | text    | = source `id`, unique index        |
| `source_index` | text    | batch/index name                   |
| `message`      | text    |                                    |
| `cap_code`     | number  |                                    |
| `timestamp`    | date    |                                    |
| `frequency`    | text    | kept as text to match source       |
| `frag`         | text    | fragment identifier                |
| `protocol`     | text    | FLEX / FLEX_NEXT / etc.            |
| `type`         | text    | message type code                  |
| `doc_id`       | text    | nullable, from source              |
