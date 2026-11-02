import 'reflect-metadata';
import { createApp } from './app.factory';
import { loadEnv } from './config/env';

async function main(): Promise<void> {
  const e = loadEnv();
  const app = await createApp(e);
  await app.listen({ port: e.PORT, host: '0.0.0.0' });
  process.stdout.write(JSON.stringify({ level: 'info', msg: 'backend listening', port: e.PORT }) + '\n');
}

main().catch((err: unknown) => {
  process.stderr.write(JSON.stringify({ level: 'fatal', msg: 'startup failed', err: err instanceof Error ? err.message : String(err) }) + '\n');
  process.exit(1);
});
