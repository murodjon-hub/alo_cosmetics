// Local PostgreSQL 16 without Docker (development / integration tests only).
//   npm run db:embedded
// Prints the DATABASE_URL to use and keeps running until Ctrl+C.
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import EmbeddedPostgres from 'embedded-postgres';

const port = Number(process.env.EMBEDDED_PG_PORT ?? 54329);
const dataDir = resolve(process.env.EMBEDDED_PG_DIR ?? '.pg-test-data');
const databases = (process.env.EMBEDDED_PG_DATABASES ?? 'perfume_dev,perfume_test').split(',');

const pg = new EmbeddedPostgres({
  databaseDir: dataDir,
  user: 'perfume',
  password: 'perfume',
  port,
  persistent: true,
  onLog: () => {},
});

if (!existsSync(resolve(dataDir, 'PG_VERSION'))) await pg.initialise();
await pg.start();
for (const db of databases) {
  try {
    await pg.createDatabase(db);
  } catch {
    // already exists
  }
}
for (const db of databases) console.log(`READY postgresql://perfume:perfume@localhost:${port}/${db}`);

const stop = async () => {
  await pg.stop();
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
setInterval(() => {}, 1 << 30);
