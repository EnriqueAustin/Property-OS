import { readFileSync } from 'fs';

/**
 * TLS for a managed Postgres. DB_SSL=true checks the server certificate;
 * DB_SSL_CA_FILE adds the provider's own CA when it is not a public one.
 */
export function databaseSsl(env: NodeJS.ProcessEnv = process.env) {
  if (env.DB_SSL !== 'true') return false;
  return env.DB_SSL_CA_FILE ? { ca: readFileSync(env.DB_SSL_CA_FILE, 'utf8') } : true;
}
