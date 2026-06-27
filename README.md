# Pager Message Clustering App

A local-network web app for clustering FLEX pager messages to support research into who is paging, what they're communicating, and whether there are privacy/legal concerns.

## Prerequisites

- Docker + Docker Compose
- Node.js (for running the import script)
- The source `pages.db` SQLite file from the capture pipeline

## First-time setup

1. Copy `.env.example` to `.env` and fill in the values:
   ```
   cp .env.example .env
   ```

2. Run the import script to load messages into PocketBase:
   ```
   node scripts/import.js
   ```
   Or via Docker:
   ```
   docker compose run --rm import
   ```

3. Start the app:
   ```
   docker compose up
   ```

## Day-to-day usage

```
docker compose up
```

The app will be available at `http://localhost:3000`.
The PocketBase admin UI is at `http://localhost:8090/_/`.

## Redeploying after code changes

```
docker compose up --build
```

## Re-running the import after new pipeline data

```
node scripts/import.js
```

The import is idempotent — safe to re-run without creating duplicates.

## PocketBase admin UI

Available at `http://localhost:8090/_/`. Useful for:
- Inspecting raw message data
- Manually fixing a bad row
- Viewing cluster and filter records directly

## Pages

- **Messages** (`/`) — Browse all captured messages with infinite scroll. Filter by cluster membership. Hover over a message or cap code for quick actions.
- **Filter Playground** (`/playground`) — Build and test filter combinations before saving them to a cluster.
- **Manage Clusters** (`/clusters`) — Create, edit, and delete clusters and their filters.
