import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { Plugin } from 'vite';

// Use Rollup's static import graph so a new shared chunk cannot break offline billing.
export function offlineShell(): Plugin {
  return {
    name: 'pos-offline-shell',
    apply: 'build',
    enforce: 'post',
    generateBundle(_, bundle) {
      const html = bundle['index.html'];
      if (html?.type !== 'asset') this.error('Missing app shell');
      const files = new Set<string>();
      function include(name: string) {
        if (files.has('/' + name)) return;
        const file = bundle[name];
        if (!file) return;
        files.add('/' + name);
        if (file.type === 'chunk') {
          file.imports.forEach(include);
          file.viteMetadata?.importedCss.forEach(include);
        }
      }

      const entries = Object.values(bundle).filter(file => file.type === 'chunk');
      for (const file of entries) if (file.isEntry) include(file.fileName);
      const shell = [...files];
      for (const name of ['Workspace', 'PosBillingPage', 'OrdersPage', 'KdsPage', 'LoginPage']) {
        const page = entries.find(file => file.name === name);
        if (!page) this.error('Missing offline page ' + name);
        include(page.fileName);
      }
      const register = [...files].slice(shell.length);
      for (const file of entries) {
        if (file.facadeModuleId?.includes('/src/pages/') && file.name !== 'PublicHomePage') {
          include(file.fileName);
        }
      }
      // Invoice downloads use the text API only. Exclude jsPDF's unused HTML renderer.
      for (const file of entries) {
        if (file.moduleIds.some(id => /node_modules\/(jspdf|lottie-react)\//.test(id))) include(file.fileName);
      }
      const staff = [...files].slice(shell.length + register.length);
      const onDemand = Object.keys(bundle).filter(name => name.startsWith('assets/') && !files.has('/' + name))
        .map(name => '/' + name);
      const version = createHash('sha256').update(html.source).update(JSON.stringify([...files])).digest('hex').slice(0, 16);
      const worker = readFileSync(new URL('./sw.js', import.meta.url), 'utf8');
      this.emitFile({
        type: 'asset',
        fileName: 'sw.js',
        source: 'const manifest = ' + JSON.stringify({ version, shell, register, staff, onDemand }) + ';\n' + worker,
      });
    },
  };
}
