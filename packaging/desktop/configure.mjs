import { loadEnv } from 'vite';
import { readFileSync, writeFileSync } from 'node:fs';
import { X509Certificate } from 'node:crypto';
import { isIP } from 'node:net';
const env = loadEnv('production',process.cwd(),['DESKTOP_','VITE_API_URL']);
const url = new URL(env.DESKTOP_BACKEND_URL || env.VITE_API_URL);
if (url.protocol !== 'https:' || url.href !== url.origin+'/' || url.hostname.endsWith('.trycloudflare.com')) {
  throw Error('Set DESKTOP_BACKEND_URL to a stable HTTPS origin without credentials or path.');
}
const config = {origin:url.origin};
if (env.DESKTOP_SERVER_CERT) {
  const cert = new X509Certificate(readFileSync(env.DESKTOP_SERVER_CERT));
  if (!isIP(url.hostname) || cert.checkIP(url.hostname)!==url.hostname ||
      Date.now()<Date.parse(cert.validFrom) || Date.now()>=Date.parse(cert.validTo)) {
    throw Error('Desktop certificate does not match the server IP or validity period.');
  }
  config.fingerprint = cert.fingerprint256;
}
writeFileSync(process.argv[2],JSON.stringify(config)+'\n');
