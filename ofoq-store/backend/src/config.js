function secret(name) {
  const v = process.env[name];
  if (!v || v.length < 32) throw new Error(`${name} must be set to at least 32 characters (openssl rand -hex 32)`);
  return v;
}
export const config = {
  port: Number(process.env.PORT || 4000),
  appUrl: process.env.APP_URL || 'http://localhost:4000',
  production: process.env.NODE_ENV === 'production',
  trustProxy: process.env.TRUST_PROXY === 'true',
  jwtSecret: secret('JWT_SECRET'),
  encryptionKey: secret('ENCRYPTION_KEY'),
  syncMinutes: Number(process.env.SYNC_INTERVAL_MINUTES || 0),
};
