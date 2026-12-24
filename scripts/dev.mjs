import { existsSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { loadEnv } from 'vite';

const backend = fileURLToPath(new URL('../../PosSytem/backend/', import.meta.url));
const api = loadEnv('development', process.cwd()).VITE_API_URL;
const useLocal = !api || /^http:\/\/(localhost|127\.0\.0\.1):3005\/?$/i.test(api);
let child;
let vite;
let stopping = false;

async function reachable() {
  try {
    const response = await fetch('http://127.0.0.1:3005/api/v1/health', { signal: AbortSignal.timeout(1500) });
    await response.body?.cancel();
    return response.ok;
  } catch { return false; }
}

function stop() {
  stopping = true;
  vite?.kill();
  child?.kill();
}
process.once('SIGINT', stop);
process.once('SIGTERM', stop);
process.once('exit', () => child?.kill());

if (useLocal && existsSync(backend + '/src/main.ts') && !await reachable()) {
  console.log('Starting the local POS API on port 3005…');
  child = spawn(process.execPath, ['-r', 'ts-node/register/transpile-only', 'src/main.ts'], {
    cwd:backend, stdio:'inherit', env:{...process.env, PORT:'3005', TS_NODE_PROJECT:backend + '/tsconfig.json'},
  });
  child.once('exit', () => {
    child = undefined;
    if (!stopping) console.warn('Local API stopped. Check PostgreSQL and restart npm run dev.');
  });
  for (let i=0; i<60 && child && !stopping; i++) {
    await delay(300);
    if (await reachable()) break;
  }
}
if (!stopping) {
  vite = spawn(process.execPath, [fileURLToPath(new URL('../node_modules/vite/bin/vite.js', import.meta.url)), ...process.argv.slice(2)], {stdio:'inherit'});
  vite.once('exit', code => {
    process.exitCode = code ?? 0;
    stop();
  });
}
