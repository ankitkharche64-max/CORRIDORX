const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../../.env') });

const rawDbPath = process.env.DB_FILE_PATH || './data/database.json';
const resolvedDbFilePath = path.isAbsolute(rawDbPath)
  ? rawDbPath
  : path.resolve(__dirname, '../..', rawDbPath);

module.exports = {
  port: process.env.PORT || 5000,
  nodeEnv: process.env.NODE_ENV || 'development',
  jwtSecret: process.env.JWT_SECRET || 'corridorx_super_secret_jwt_key_2026_eureka',
  clientOrigin: process.env.CLIENT_ORIGIN || process.env.CLIENT_URL || 'http://127.0.0.1:5173',
  dbFilePath: resolvedDbFilePath,
  databaseUrl: process.env.DATABASE_URL || '',
  supabaseUrl: process.env.SUPABASE_URL || '',
  demoOtpEnabled:
    process.env.DEMO_OTP_ENABLED === 'true' ||
    (process.env.NODE_ENV !== 'production' && process.env.DEMO_OTP_ENABLED !== 'false')
};
