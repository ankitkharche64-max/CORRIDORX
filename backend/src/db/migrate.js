const fs = require('fs');
const path = require('path');
const { isPostgresConfigured, getPool, closePool } = require('./pgClient');

async function runMigrations() {
  const migrationsDir = path.resolve(__dirname, '../../supabase/migrations');
  if (!fs.existsSync(migrationsDir)) {
    throw new Error(`Migrations directory not found: ${migrationsDir}`);
  }

  const files = fs
    .readdirSync(migrationsDir)
    .filter((f) => f.endsWith('.sql'))
    .sort();

  if (!isPostgresConfigured()) {
    console.log('[Migrate] DATABASE_URL is not set; skipping remote PostgreSQL execution.');
    console.log('[Migrate] Verified SQL migration files ready:', files.join(', '));
    // Ensure local JSON fallback initializes cleanly
    require('./index');
    return { mode: 'LOCAL_JSON_FALLBACK', files };
  }

  const pool = getPool();
  const client = await pool.connect();
  try {
    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version TEXT PRIMARY KEY,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    const appliedRes = await client.query('SELECT version FROM schema_migrations');
    const applied = new Set(appliedRes.rows.map((r) => r.version));

    for (const file of files) {
      if (applied.has(file)) {
        console.log(`[Migrate] Already applied: ${file}`);
        continue;
      }
      const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
      console.log(`[Migrate] Applying ${file}...`);
      await client.query(sql);
      await client.query('INSERT INTO schema_migrations (version) VALUES ($1) ON CONFLICT (version) DO NOTHING', [file]);
      console.log(`[Migrate] Applied ${file}`);
    }
    return { mode: 'POSTGRESQL', files };
  } finally {
    client.release();
    await closePool();
  }
}

if (require.main === module) {
  runMigrations()
    .then((res) => {
      console.log('[Migrate] Complete:', res);
      process.exit(0);
    })
    .catch((err) => {
      console.error('[Migrate] Failed:', err);
      process.exit(1);
    });
}

module.exports = { runMigrations };
