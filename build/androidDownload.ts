import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import type { Connect, Plugin } from 'vite';

const apks = ['MyOwnResto.apk','MyOwnResto-Flutter.apk'];
function serveApk(directory: string): Connect.NextHandleFunction {
  return (req, res, next) => {
    const apkName = apks.find(name => req.url?.split('?')[0] === '/downloads/' + name);
    if (!apkName) return next();
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { Allow: 'GET, HEAD' }).end();
      return;
    }
    // Do not fall back to the SPA's HTML if the Android package is missing.
    readFile(resolve(directory, 'downloads', 'MyOwnResto-Flutter.apk')).then(bytes => {
      res.writeHead(200, {
        'Content-Type': 'application/vnd.android.package-archive',
        'Content-Disposition': 'attachment; filename="' + apkName + '"',
        'Content-Length': bytes.length,
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'no-store',
      });
      res.end(req.method === 'HEAD' ? undefined : bytes);
    }, error => {
      if (error.code === 'ENOENT') res.writeHead(404).end('Android download unavailable');
      else next(error);
    });
  };
}

export function androidDownload(): Plugin {
  return {
    name: 'pos-android-download',
    configureServer(server) {
      server.middlewares.use(serveApk(server.config.publicDir));
    },
    configurePreviewServer(server) {
      server.middlewares.use(serveApk(resolve(server.config.root, server.config.build.outDir)));
    },
  };
}
