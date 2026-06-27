import Database from 'better-sqlite3';
import PocketBase from 'pocketbase';
import { config } from 'dotenv';
import { fileURLToPath } from 'url';
import { dirname, resolve } from 'path';

const __dirname = dirname(fileURLToPath(import.meta.url));
config({ path: resolve(__dirname, '../.env') });

const SOURCE_PATH = process.env.SOURCE_SQLITE_PATH;
const PB_URL = process.env.PB_URL || 'http://localhost:8090';
const PB_ADMIN_EMAIL = process.env.PB_ADMIN_EMAIL;
const PB_ADMIN_PASSWORD = process.env.PB_ADMIN_PASSWORD;

const BATCH_CONCURRENCY = 50;
const LOG_INTERVAL = 10_000;

async function main() {
  if (!SOURCE_PATH) throw new Error('SOURCE_SQLITE_PATH not set in .env');
  if (!PB_ADMIN_EMAIL || !PB_ADMIN_PASSWORD) throw new Error('PB_ADMIN_EMAIL / PB_ADMIN_PASSWORD not set in .env');

  const db = new Database(SOURCE_PATH, { readonly: true });
  const { n: totalRows } = db.prepare('SELECT COUNT(*) as n FROM docs').get();
  console.log(`Source: ${SOURCE_PATH} — ${totalRows.toLocaleString()} rows`);

  const pb = new PocketBase(PB_URL);
  try {
    await pb.collection('_superusers').authWithPassword(PB_ADMIN_EMAIL, PB_ADMIN_PASSWORD);
  } catch {
    // fallback for PocketBase < v0.23
    await pb.admins.authWithPassword(PB_ADMIN_EMAIL, PB_ADMIN_PASSWORD);
  }
  console.log(`Connected to PocketBase at ${PB_URL}`);

  // Prefetch all existing source_ids so re-runs skip already-imported rows
  console.log('Checking existing records...');
  const existingIds = new Set();
  let page = 1;
  let totalPages = 1;
  do {
    const result = await pb.collection('messages').getList(page, 500, { fields: 'source_id' });
    totalPages = result.totalPages;
    for (const r of result.items) existingIds.add(r.source_id);
    page++;
  } while (page <= totalPages);
  console.log(`Existing records: ${existingIds.size.toLocaleString()}`);

  let created = 0, skipped = 0, errors = 0, processed = 0;
  let batch = [];

  const logProgress = () => {
    console.log(`  ${processed.toLocaleString()}/${totalRows.toLocaleString()} — created: ${created.toLocaleString()}, skipped: ${skipped.toLocaleString()}, errors: ${errors}`);
  };

  const flushBatch = async () => {
    await Promise.all(batch.map(async (row) => {
      try {
        await pb.collection('messages').create({
          source_id:    row.id,
          source_index: row.source_index,
          message:      row.message,
          cap_code:     row.cap_code,
          timestamp:    row.timestamp,
          frequency:    row.frequency,
          frag:         row.frag,
          protocol:     row.protocol,
          type:         row.type,
          doc_id:       row.doc_id,
        }, { requestKey: null });
        created++;
      } catch (e) {
        errors++;
        console.error(`\nError on source_id=${row.id}: ${e.message}`);
      }
    }));
    processed += batch.length;
    batch = [];
  };

  for (const row of db.prepare('SELECT * FROM docs').iterate()) {
    if (existingIds.has(row.id)) {
      skipped++;
      processed++;
      if (processed % LOG_INTERVAL === 0) logProgress();
      continue;
    }

    batch.push(row);
    if (batch.length >= BATCH_CONCURRENCY) {
      await flushBatch();
      if (processed % LOG_INTERVAL === 0) logProgress();
    }
  }

  if (batch.length > 0) await flushBatch();

  console.log('\nImport complete.');
  console.log(`  Created: ${created.toLocaleString()}`);
  console.log(`  Skipped: ${skipped.toLocaleString()}`);
  console.log(`  Errors:  ${errors}`);
  db.close();
}

main().catch((err) => {
  console.error('Fatal:', err.message);
  process.exit(1);
});
