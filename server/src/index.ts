import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig, loadDotEnv } from './config.js';
import { createEchoServer } from './app.js';

async function main(): Promise<void> {
  // npm workspaces execute scripts with cwd=server/, so anchor paths to the repo
  // root for .env, the SQLite file, and client/dist.
  const moduleDir = path.dirname(fileURLToPath(import.meta.url));
  const rootDir = path.resolve(moduleDir, '../..');
  process.chdir(rootDir);
  loadDotEnv(path.join(rootDir, '.env'));
  const config = loadConfig();
  const echo = await createEchoServer(config);

  try {
    await echo.start();
  } catch (error) {
    console.error('[echo] Failed to start server:', error instanceof Error ? error.message : error);
    await echo.close();
    process.exitCode = 1;
    return;
  }

  const displayHost = config.host === '127.0.0.1' ? 'localhost' : config.host;
  const url = `http://${displayHost}:${echo.port}`;
  console.log('');
  console.log('  ██ INTERNET ECHO // 160 ██');
  console.log(`  local node   ${url}`);
  console.log(`  websocket    ws://${displayHost}:${echo.port}/ws`);
  console.log(`  database     ${config.dbPath}`);
  console.log(`  environment  ${config.env}`);
  console.log(`  cooldown     ${config.cooldownSeconds}s (admin configurable)`);
  console.log('  loopback only - no public exposure');
  console.log('');

  let closing = false;
  const shutdown = async (signal: string): Promise<void> => {
    if (closing) return;
    closing = true;
    console.log(`[echo] ${signal} received, shutting down`);
    await echo.close();
    setTimeout(() => process.exit(0), 100).unref();
  };
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

main().catch((error: unknown) => {
  console.error('[echo] Fatal startup error:', error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
