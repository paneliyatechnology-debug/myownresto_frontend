import { networkInterfaces } from 'node:os';
import { existsSync, readFileSync } from 'node:fs';
import { build, preview } from 'vite';

// Only serve compiled files on one private interface. Keep the dev server local.
const addresses = Object.values(networkInterfaces()).flat().filter(entry =>
  entry?.family === 'IPv4' && !entry.internal &&
  /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(entry.address)
).map(entry => entry.address);
const secure = process.argv.includes('--https');
const host = process.argv.slice(2).find(arg=>!arg.startsWith('--')) || (addresses.length === 1 && addresses[0]);
if (!host || !addresses.includes(host)) {
  throw new Error(addresses.length
    ? 'Choose your Wi-Fi IP with npm run lan -- <IP> from ' + addresses.join(', ')
    : 'Connect to a private Wi-Fi or Ethernet network first.');
}

const https = secure ? {
  key: readFileSync(process.env.POS_TLS_KEY || '.pos-tls/server.key'),
  cert: readFileSync(process.env.POS_TLS_CERT || '.pos-tls/server.crt'),
  minVersion: 'TLSv1.2',
} : undefined;
const options = {
  build: { outDir: 'node_modules/.cache/pos-lan' },
  define: { 'import.meta.env.VITE_API_URL': JSON.stringify('') },
};
if (!process.argv.includes('--reuse-build') || !existsSync(options.build.outDir + '/index.html')) {
  await build(options);
}
const backend = 'http://127.0.0.1:3005';
const server = await preview({
  ...options,
  preview: {
    host, https, port: secure ? 5443 : 5175, strictPort: true,
    proxy: {
      '/api/': { target: backend, changeOrigin: true },
      '/socket.io/': { target: backend, changeOrigin: true, ws: true },
    },
  },
});
server.printUrls();
