require('dotenv').config();

module.exports = {
  port: process.env.PORT || 5000,
  nodeEnv: process.env.NODE_ENV || 'development',
  jwtSecret: process.env.JWT_SECRET || 'corridorx_super_secret_jwt_key_2026_eureka',
  clientOrigin: process.env.CLIENT_ORIGIN || process.env.CLIENT_URL || 'http://localhost:5173',
  dbFilePath: process.env.DB_FILE_PATH || './data/database.json',
  databaseUrl: process.env.DATABASE_URL || '',
  supabaseUrl: process.env.SUPABASE_URL || '',
  demoOtpEnabled: process.env.NODE_ENV !== 'production' && process.env.DEMO_OTP_ENABLED !== 'false'
};
