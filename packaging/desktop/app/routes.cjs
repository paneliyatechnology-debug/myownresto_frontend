const path = require('node:path');

function localFile(root, origin, url, method, document) {
  if (url.origin !== origin || method !== 'GET' || /^\/(api|socket\.io|downloads|uploads)(\/|$)/.test(url.pathname)) return null;
  if (document) return path.join(root, 'index.html');
  const name = decodeURIComponent(url.pathname);
  if (name.includes('\\') || name.includes('\0') || name.includes(':')) throw Error('Invalid path');
  const resolved = path.resolve(root, '.' + name);
  if (!resolved.startsWith(root + path.sep)) throw Error('Invalid path');
  return resolved;
}
module.exports = { localFile };
