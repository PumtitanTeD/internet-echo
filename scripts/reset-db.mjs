/**
 * Deletes the local SQLite database so the next server start reseeds a clean
 * instance from .env. Stop the server before running this.
 *
 * Usage: npm run db:reset
 */
import { existsSync, rmSync } from 'node:fs';
import path from 'node:path';

const base = path.resolve(process.env.DATABASE_PATH ?? './data/internet-echo.db');
const candidates = [base, `${base}-wal`, `${base}-shm`, `${base}-journal`];

let removed = 0;
for (const file of candidates) {
  if (!existsSync(file)) continue;
  try {
    rmSync(file, { force: true });
    console.log(`removed ${file}`);
    removed += 1;
  } catch (error) {
    console.error(`could not remove ${file}: ${error instanceof Error ? error.message : error}`);
    process.exitCode = 1;
  }
}

if (removed === 0) {
  console.log(`no database files found at ${base}`);
} else {
  console.log('');
  console.log('Database cleared. Start the server again to reseed the admin from .env.');
  console.log('Stop the server first if it was running.');
}
