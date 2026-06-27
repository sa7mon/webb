# Pager Message Clustering App — Implementation Plan

## 1. Project Summary

A single-user, local-network web app for clustering FLEX pager messages
to support research into who is sending pages, what they're communicating
about, whether there are privacy/legal concerns (e.g. HIPAA), and why the
protocol is still in use.

A **cluster** is a saved, named set of filter rules. Cluster membership is
**computed dynamically** (not stored per-message): a message belongs to a
cluster if it matches **any** of that cluster's filters. A message can
match — and thus appear in — multiple clusters simultaneously. There is no
conflict resolution needed; overlap is expected and fine.

A cluster's filters are one of two types:

- **Body filter**: a wildcard/LIKE pattern matched against the message body
  (e.g. `%CODE BLUE%`).
- **Cap code filter**: an exact match against a single `cap_code`. A
  cluster can have multiple cap code filters (i.e. effectively a list of
  cap codes belonging to that cluster).

There is no automatic/algorithmic clustering in v1. The user finds
candidate messages by browsing/searching, identifies patterns or cap
codes of interest, and manually adds filters to clusters.

## 2. Architecture

```
┌──────────────────────┐
│ External SQLite DB   │  Read-only source of truth for messages.
│ (pager capture       │  Owned by the existing collection pipeline.
│  pipeline output)    │  NOT modified by this app.
└──────────┬───────────┘
           │  one-time/manual import script (re-run by user as needed)
           ▼
┌──────────────────────┐
│ PocketBase           │  - "messages" collection (imported snapshot)
│ (SQLite-backed)      │  - "clusters" collection
│                      │  - "filters" collection (belongs to a cluster)
└──────────┬───────────┘
           │ REST/SDK calls
           ▼
┌─────────────────────┐
│ React frontend      │  3 pages: Messages (main), Filter
│ (Vite + Tailwind +  │  Playground, Manage Clusters.
│  Catppuccin Mocha + │
│  PocketBase JS SDK) │
└─────────────────────┘
```

**Why import instead of live-querying the external DB:** PocketBase can
only apply its native filter syntax (`~`, `=`, etc.) against its own
collections. The external SQLite DB is a separate file the PocketBase
process doesn't manage. Importing gives us native PocketBase filtering,
the admin UI for free, and a clean separation between "data the pipeline
owns" and "data this app owns." Since freshness requirements are low
(manual one-time import, re-run when needed), this tradeoff is fine.

**Why wildcard, not regex:** PocketBase's filter language has no regex
support — it would require a custom SQLite user-defined function that
PocketBase does not register. Its `~` operator compiles to SQL `LIKE`,
auto-wrapping the value in `%` unless the user supplies their own `%`/`_`
wildcards. This is sufficient for the stated use case (finding patterns
like `%CODE BLUE%` or prefix/suffix matches) and requires no extra
infrastructure.

## 3. Tech Stack

- **Backend/data store**: PocketBase (single binary, embedded SQLite,
  built-in REST API, built-in admin UI, built-in auth if ever needed
  later — though auth is out of scope for v1 single-user use).
- **Frontend**: React + Vite, using the official `pocketbase` JS SDK
  directly from the browser (no separate Node/Express backend needed —
  PocketBase's auto-generated REST API is the backend).
- **CSS framework**: Tailwind CSS, with a custom theme configured to use
  the **Catppuccin Mocha** palette (background `#1e1e2e`, surface
  `#313244`, text `#cdd6f4`, accent colors from the standard Catppuccin
  Mocha spec — blue `#89b4fa`, red `#f38ba8`, green `#a6e3a1`, yellow
  `#f9e2af`, etc.). Define these as Tailwind theme colors
  (`tailwind.config.js`) once, named after the Catppuccin color roles
  (`base`, `surface0`, `surface1`, `text`, `subtext0`, `blue`, `red`,
  `green`, `yellow`, `mauve`, ...) so components reference semantic names
  rather than raw hex codes. A component library (e.g. headless/unstyled
  components, or plain Tailwind-styled elements) is fine — no need for a
  themed component kit, just apply the palette directly.
- **Routing/state**: `react-router` for pages; URL search params used
  directly as the persistence mechanism for the Filter Playground page
  (see Section 7).
- **Import script**: Node.js script using `better-sqlite3` (read source
  DB) + the `pocketbase` SDK (write to PocketBase), run manually from the
  CLI or via a `docker compose run` one-off.
- **Deployment**: Docker Compose with two services: `pocketbase` and
  `app` (Vite build served by a tiny static server, or `vite preview` —
  simplicity over polish). One `docker compose up` brings up everything;
  `docker compose up --build` redeploys after code changes.
- **Secrets handling**: `.env` file (gitignored) for the PocketBase admin
  email/password and any connection strings. `.env.example` committed to
  show required vars. This satisfies the only stated security
  requirement (secrets not easily committed).

## 4. Assumed Source Database Schema

Per project owner's direction, the import script should assume the
external SQLite DB has a table (name TBD — guess `messages`, but the
import script must be easy to adjust) with at least:

| Column      | Type     | Notes                           |
| ----------- | -------- | ------------------------------- |
| `message`   | TEXT     | decoded message body            |
| `cap_code`  | INTEGER  | receiver/pager address          |
| `timestamp` | DATETIME | when the message was captured   |
| `frequency` | REAL     | radio frequency (maybe present) |

**This is a placeholder.** Step 1 of implementation must inspect the real
file (`.schema` in `sqlite3`, or `PRAGMA table_info`) and adjust the
import script's column mapping/table name accordingly before proceeding.
Do not treat the assumed schema as final.

## 5. PocketBase Collections (Schema)

### `messages` (imported snapshot, effectively read-only after import)

| Field       | Type   | Notes                                                                      |
| ----------- | ------ | -------------------------------------------------------------------------- |
| `source_id` | text   | original row id/pk from source DB, for idempotent re-import (unique index) |
| `message`   | text   |                                                                            |
| `cap_code`  | number |                                                                            |
| `timestamp` | date   |                                                                            |
| `frequency` | number | nullable, if present in source                                             |

Index on `cap_code` and on `timestamp` for reasonable query performance.

### `clusters`

| Field         | Type | Notes                    |
| ------------- | ---- | ------------------------ |
| `name`        | text | required, unique         |
| `description` | text | optional free-text notes |
| `created`     | auto | PocketBase built-in      |
| `updated`     | auto | PocketBase built-in      |

### `filters`

| Field      | Type     | Notes                                                                   |
| ---------- | -------- | ----------------------------------------------------------------------- |
| `cluster`  | relation | required, → `clusters`, single                                          |
| `type`     | select   | `body_wildcard` \| `cap_code`                                           |
| `pattern`  | text     | used when `type = body_wildcard` (raw LIKE pattern, e.g. `%CODE BLUE%`) |
| `cap_code` | number   | used when `type = cap_code`                                             |

A cluster's effective filter is the OR of all its `filters` rows (body
patterns OR'd with cap_code equality checks).

## 6. Filter/Match Semantics

- Body wildcard filter: PocketBase `~` operator. If the user's pattern
  contains no `%`/`_`, the app should still allow literal substring
  search by wrapping it in `%pattern%` itself (don't rely solely on
  PocketBase's auto-wrap, since explicit is clearer to the user and the
  UI should show the user what pattern will actually run).
- Cap code filter: PocketBase `=` operator on `cap_code`.
- A cluster's "matching messages" query = fetch `messages` where
  `(pattern1 OR pattern2 OR ... OR cap_code1 OR cap_code2 OR ...)` across
  all of that cluster's filters. If a cluster has zero filters, it
  matches zero messages (not all messages).
- "Which clusters does this message belong to" (shown in the browse
  view) = for each cluster, check whether the message matches that
  cluster's filter set. With a small number of clusters/filters this can
  be computed client-side after fetching all clusters+filters once, to
  avoid N queries per message row.

## 7. V1 Feature Scope (UI)

The app has three pages: **Messages** (main/default page), **Filter
Playground**, and **Manage Clusters**.

### 7.1 Messages page (main page)

A table showing every column of the `messages` collection (`message`,
`cap_code`, `timestamp`, `frequency`, etc.), sorted by `timestamp`
descending by default.

**Pagination**: infinite scroll on top of PocketBase's standard
page-number pagination — the UI requests page 1, then page 2, etc. as
the user scrolls near the bottom, appending rows to the table. No
cursor/keyset logic needed since the dataset is static between manual
imports.

**Cluster show/hide controls** (sidebar or top toolbar, persistent while
on this page):

- A 3-option radio group: **Show clustered messages** / **Hide clustered
  messages** / **Show All**.
- A checkbox per existing cluster (fetch cluster list once for this).
- Semantics:
  - **Show All**: no cluster-based filtering is applied at all. Cluster
    checkboxes are rendered **disabled** in this mode since they control
    nothing.
  - **Show clustered messages**: only messages matching **at least one
    checked** cluster's filters are shown. If zero clusters are checked,
    the result is an empty table (not an error) — make this clear in the
    UI (e.g. "check a cluster to see its messages").
  - **Hide clustered messages**: messages matching **at least one
    checked** cluster's filters are excluded; everything else is shown,
    including messages belonging to unchecked clusters. This is also how
    the user finds **fully unclustered** messages: check all clusters
    while in "Hide" mode.
- **Default state on page load**: "Hide clustered messages" mode with
  **all clusters checked** — i.e. the default view is "show me messages
  not in any cluster," per the stated requirement. This must be the
  initial state every time the page loads (not just on first visit).
- Implementation note: since cluster match-checking happens client-side
  per Section 6, the "which clusters does each row match" computation
  also directly drives this show/hide filter — no separate server query
  needed beyond fetching clusters+filters once and the messages page
  itself.

**Row hover actions** (modeled on OpenSearch Discover's row-action
pattern — icons appear on hover, hidden otherwise, to keep the table
clean by default):

- Hovering the **`message`** cell reveals one action button:
  - **"Filter on this message"** → opens a **new browser tab** to the
    Filter Playground page, pre-loaded (via URL state, see 7.2) with one
    `body_wildcard` filter row, pattern pre-filled as `%<message
text>%` (or the message text itself if it already contains
    wildcards — don't double-wrap). The playground immediately shows
    matching results for that pattern.
- Hovering the **`cap_code`** cell reveals two action buttons:
  - **"Add to cluster"** → opens a small picker (dropdown/popover, not a
    new tab) listing existing clusters; selecting one immediately
    creates a `cap_code` filter row on that cluster for this cap_code.
    Include a way to create-and-add to a brand new cluster from the same
    picker, to avoid forcing a trip to Manage Clusters first.
  - **"Filter on this cap_code"** → opens a **new browser tab** to the
    Filter Playground, pre-loaded with one `cap_code` filter row set to
    this cap_code, immediately showing all messages from that cap_code.
- Exact visual placement of the hover icons (end of row vs. inline next
  to the cell) is an implementation detail left to whatever reads
  cleanest with the chosen table component — consistent placement at the
  end of each relevant cell is a reasonable default.

**Per-row cluster badges**: each row still shows which cluster(s) it
matches (small badges/tags), independent of the show/hide mode, so the
user has visibility into clustering state even in "Show All" mode.

### 7.2 Filter Playground page

A scratch space for building and testing a small set of OR'd filters
before committing them to a real cluster — functionally a "draft
cluster" that isn't saved as one yet.

- A list of filter rows, each either:
  - `body_wildcard` type with a pattern text input, or
  - `cap_code` type with a number input.
- Add-row / remove-row controls (same shape as a cluster's filter list).
- A live results table below, showing all messages matching the OR of
  the current filter rows — recomputed on every edit (debounce as
  needed for typing).
- A "Add to cluster" action once satisfied: pick an existing cluster (or
  create a new one inline) and commit all current filter rows to it as
  real `filters` records.
- **State persistence in the URL**: the entire set of filter rows
  (type + pattern/cap_code for each) is encoded into the URL's query
  string (e.g. `?f=body:%25CODE+BLUE%25,cap:123456`) so that:
  - Opening the playground from a hover action (7.1) works by
    constructing this URL directly — no shared app state needed across
    the new tab.
  - The page is bookmarkable/shareable/reloadable and reconstructs the
    exact same filter rows and results on load.
  - Choose a simple, readable encoding scheme; a custom delimited string
    in a single query param is sufficient — no need for a heavier
    serialization library.

### 7.3 Manage Clusters page

Full CRUD for clusters and their filters, kept on its own page so the
Messages page stays focused on browsing:

- **Cluster list**: name, description, filter count, live count of
  matching messages, create/delete actions.
- **Cluster detail/edit** (could be inline expansion or a sub-route):
  - Edit name/description.
  - List existing filters (body wildcard or cap code) with delete
    button.
  - Add a filter directly (same body_wildcard/cap_code form as the
    playground, for quick edits without leaving this page).
  - Table of all messages currently matching this cluster's filters.

No auth UI, no automatic clustering, no notes-on-individual-messages
(descoped per v1 scope decision — can be a v2 addition).

## 8. Build Steps (for the implementing agent)

Each step should be independently testable. Commit after each step.

### Step 0 — Repo scaffold ✓

- Initialize git repo, `.gitignore` (node_modules, `.env`, `pb_data/`,
  `dist/`).
- `.env.example` with placeholders: `PB_ADMIN_EMAIL`, `PB_ADMIN_PASSWORD`,
  `SOURCE_SQLITE_PATH`, `PB_URL`.
- `docker-compose.yml` skeleton (services added in later steps).
- Top-level `README.md` stub: how to run, how to redeploy.

### Step 1 — Inspect real source database ✓

- Write a small throwaway script (or use `sqlite3` CLI) to dump the
  schema of the actual provided source DB file.
- Confirm/correct table name and column names/types against Section 4's
  assumptions. Update Section 4 of this plan (or a NOTES.md) with the
  real schema before continuing. **Do not skip this step** — everything
  downstream depends on it.

### Step 2 — Stand up PocketBase ✓

- Add PocketBase service to `docker-compose.yml` (official image or
  downloaded binary in a minimal Dockerfile).
- Confirm admin UI is reachable on local network.
- Define the three collections from Section 5, either via PocketBase
  admin UI manually, or (preferred, for repeatability) via a PocketBase
  JS migration file checked into source control so schema is
  reproducible on redeploy. Use migrations if feasible; fall back to
  documented manual setup steps in README if not.

### Step 3 — Import script ✓

- Node.js script (`scripts/import.js`) that:
  - Opens the source SQLite file read-only (`better-sqlite3`).
  - Reads all rows from the messages table (per real schema from Step 1).
  - Authenticates to PocketBase as admin using `.env` credentials.
  - Upserts into the `messages` collection, keyed by `source_id`, so
    re-running the import is idempotent (safe to re-run after pipeline
    updates without creating duplicates).
  - Logs progress and a final count summary.
- Document how to run it (`node scripts/import.js` or
  `docker compose run --rm import`).
- Test: run against the real source DB, confirm row counts match and
  spot-check a few rows in PocketBase admin UI.

### Step 4 — React app scaffold + Catppuccin Mocha theme

- `npm create vite@latest` (React template) in `app/`.
- Install `pocketbase` SDK, `react-router`, Tailwind CSS.
- Configure `tailwind.config.js` with the Catppuccin Mocha palette as
  named theme colors (see Section 3). Apply `base`/`text` as the default
  page background/foreground in a global stylesheet so the whole app
  starts themed correctly before any component-level styling is added.
- Add a PocketBase client singleton (`src/lib/pb.js`) pointed at the
  PocketBase URL from env/config.
- Basic routing: `/` (Messages, default/main page), `/playground`
  (Filter Playground), `/clusters` (Manage Clusters).
- Confirm the app can fetch and display a page of messages from
  PocketBase, themed with the Catppuccin palette (don't need to build
  the full table yet — just prove the pipe + theme work).

### Step 5 — Messages page: table, infinite scroll, columns

- Render all `messages` columns in a table, sorted by `timestamp` desc.
- Implement infinite scroll: fetch page N+1 from PocketBase as the user
  scrolls near the bottom, append rows.
- No filter/search UI yet — this step is purely "can I see all the
  data, themed correctly, scrolling smoothly."

### Step 6 — Cluster data layer + per-row cluster matching

- Fetch all `clusters` + their `filters` once on Messages page load.
- Implement a pure client-side function: given a message row and the
  full cluster/filter list, return which cluster id(s) it matches
  (OR logic within a cluster's filters, per Section 6).
- Render per-row cluster badges using this function (no show/hide logic
  yet — just visibility of matches).

### Step 7 — Cluster show/hide controls

- Add the 3-option radio group (Show clustered / Hide clustered / Show
  All) and per-cluster checkboxes to the Messages page.
- Wire up the filtering semantics exactly as specified in Section 7.1,
  including: checkboxes disabled in Show All mode, default state on
  load = Hide mode with all clusters checked, empty-result messaging
  when Show-clustered mode has zero clusters checked.
- This filtering can be applied client-side on top of the data already
  fetched per Step 6, OR pushed into the PocketBase query filter string
  — pick whichever is simpler given how infinite scroll (Step 5) was
  implemented. If pushed server-side, the filter string must be rebuilt
  whenever radio mode or checked clusters change, and infinite scroll
  must reset to page 1.

### Step 8 — Filter Playground page

- Build the filter-row list UI (add/remove rows, each row a
  body_wildcard or cap_code type with its input).
- Implement URL query-string encoding/decoding for the filter rows
  (Section 7.2) — load initial state from URL on mount, write back to
  URL (via `history.replaceState` or router's search-param API) on every
  edit so the URL always reflects current state.
- Implement the live results table: recompute the OR'd PocketBase filter
  query whenever rows change, debounce text input changes before
  re-querying.
- Implement "Add to cluster": picker for existing cluster (or inline
  create-new), commits all current filter rows as real `filters` records
  on save.

### Step 9 — Messages page hover actions

- Implement OpenSearch-Discover-style hover reveal on table rows/cells
  (CSS `:hover` + conditionally rendered icon buttons, or always-rendered
  with opacity transition — whichever is simpler with the chosen table
  approach).
- `message` cell hover → "Filter on this message" button → opens new tab
  to `/playground` with URL pre-built from that message's text (wrapped
  in `%...%` per Section 7.1).
- `cap_code` cell hover → two buttons:
  - "Add to cluster" → popover cluster picker → creates a `cap_code`
    filter record immediately (include create-new-cluster option inline).
  - "Filter on this cap_code" → opens new tab to `/playground` with URL
    pre-built for a `cap_code` filter row set to that value.

### Step 10 — Manage Clusters page

- Cluster list: table of clusters (name, description, filter count,
  live matching-message count), create button, delete action.
- Cluster create/edit form: name + description.
- Cluster detail view: filter list with delete buttons, add-filter form
  (body_wildcard or cap_code), table of currently-matching messages.
- This page can reuse the filter-row UI component built in Step 8 for
  consistency (same add/remove filter row pattern as the Playground).

### Step 11 — Dockerize the frontend + compose wiring

- Add a minimal Dockerfile for the React app (multi-stage: `vite build`
  → serve `dist/` with a tiny static server, e.g. `serve` or `nginx`).
- Wire both services into `docker-compose.yml` with correct ports,
  volumes (PocketBase data volume must persist across
  `docker compose down`/`up`), and env var passthrough.
- Confirm `docker compose up --build` brings up a working app from a
  clean checkout, and that re-running it after a code change picks up
  the change (this is the "easy redeployment" requirement).

### Step 12 — README pass

- Document: prerequisites, first-time setup (`.env`, running the
  import), day-to-day usage (`docker compose up`), how to redeploy after
  code changes, how to re-run the import after the pipeline produces new
  data, where PocketBase admin UI lives and what it's useful for
  (inspecting raw data, manually fixing a bad row, etc), and a brief tour
  of the three pages (Messages, Filter Playground, Manage Clusters).

## 9. Explicit Non-Goals for V1

- No automatic/algorithmic clustering or text similarity.
- No regex filters (not supported by PocketBase; wildcard only).
- No multi-user auth, roles, or permissions.
- No live sync between source DB and PocketBase — import is manual/batch.
- No visual design investment beyond the Catppuccin Mocha color palette
  applied via Tailwind theme colors — no custom component kit, animation
  polish, or responsive/mobile layout effort.
- No notes/tags on individual messages, no "done" status on clusters
  (candidate v2 features, not blocking v1).
- No stats dashboard (candidate v2 feature).

## 10. Open Items to Confirm During Step 1

- Real table name and column names/types in the source SQLite DB.
- Whether `frequency` (or other fields) actually exist and are worth
  importing.
- Whether the source DB has a stable unique row identifier to use as
  `source_id` for idempotent import (if not, may need to hash
  `message+cap_code+timestamp` as a synthetic key).
