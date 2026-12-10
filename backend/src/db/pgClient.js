const { Pool } = require('pg');
const config = require('../config');

let pool = null;

function isPostgresConfigured() {
  return Boolean(config.databaseUrl && config.databaseUrl.trim().length > 0);
}

function getPool() {
  if (!isPostgresConfigured()) {
    return null;
  }
  if (!pool) {
    const useSsl = !config.databaseUrl.includes('localhost') && !config.databaseUrl.includes('127.0.0.1');
    pool = new Pool({
      connectionString: config.databaseUrl,
      ssl: useSsl ? { rejectUnauthorized: false } : false,
      max: 10,
      idleTimeoutMillis: 30000
    });
    pool.on('error', (err) => {
      console.error('[PostgreSQL Pool Error]', err.message);
    });
  }
  return pool;
}

async function query(text, params = []) {
  const activePool = getPool();
  if (!activePool) {
    throw new Error('PostgreSQL DATABASE_URL is not configured.');
  }
  return activePool.query(text, params);
}

async function closePool() {
  if (pool) {
    await pool.end();
    pool = null;
  }
}

module.exports = {
  isPostgresConfigured,
  getPool,
  query,
  closePool
};
