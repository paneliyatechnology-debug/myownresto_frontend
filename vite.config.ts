import { androidDownload } from './build/androidDownload';
import { readFileSync, watch } from 'node:fs';
import { networkInterfaces } from 'node:os';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import { offlineShell } from './build/offlineShell';
import react from '@vitejs/plugin-react';
import tailwindcss from 'tailwindcss';
import autoprefixer from 'autoprefixer';

// Group frequently shared icons. Leave screen-specific artwork in its own page.
const commonIcons = new Set([
  'CaretRight', 'CaretDown', 'List', 'ArrowUpRight', 'SidebarSimple', 'SignOut', 'TrendUp',
  'Gear', 'SquaresFour', 'Bank', 'Buildings', 'ChartBar', 'ChefHat', 'ClipboardText',
  'Clock', 'Compass', 'CookingPot', 'FileText', 'ForkKnife', 'House', 'MagnifyingGlass',
  'Package', 'QrCode', 'Receipt', 'Users', 'Wallet', 'Storefront', 'X',
  'Plus', 'Minus', 'Check', 'Trash', 'Warning', 'XCircle', 'ArrowsClockwise',
  'WifiSlash', 'Bell', 'DotsThree', 'CaretLeft', 'PencilSimple', 'ArrowLeft', 'SlidersHorizontal',
  'ShoppingCart', 'CreditCard', 'Money', 'Printer', 'DownloadSimple', 'Copy', 'Play',
  'Flame', 'Gift',
]);
const registerIcons = new Set([
  'ArrowCounterClockwise', 'UploadSimple', 'ArrowSquareOut', 'Moped', 'ShoppingBag',
  'WarningCircle', 'ClockCounterClockwise', 'UserPlus', 'Tag', 'Image', 'Usb',
]);

function networkAddresses(): string {
  return Object.values(networkInterfaces()).flat()
    .filter(entry => entry?.family === 'IPv4' && !entry.internal)
    .map(entry => `http://${entry!.address}:5175/`).sort().join('  ');
}

function needsPolling(): boolean {
  if (process.env.CHOKIDAR_USEPOLLING === 'true') return true;
  try {
    // Reserve inotify capacity for Flutter and IDEs on low-limit Linux hosts.
    if (process.platform === 'linux' && process.env.CHOKIDAR_USEPOLLING !== 'false' &&
        Number(readFileSync('/proc/sys/fs/inotify/max_user_instances', 'utf8')) <= 128) return true;
    const watcher = watch(fileURLToPath(import.meta.url));
    watcher.close();
    return false;
  } catch (err) {
    return (err as NodeJS.ErrnoException)?.code === 'EMFILE';
  }
}

export default defineConfig({
  plugins: [react(), androidDownload(), offlineShell(), {
    name: 'pos-network-addresses',
    configureServer(server) {
      // Vite prints addresses at startup. Also show the new URL after a DHCP change.
      if (!server.httpServer) return;
      let previous = networkAddresses();
      const timer = setInterval(() => {
        const current = networkAddresses();
        if (current === previous) return;
        previous = current;
        server.config.logger.info(`POS network: ${current || 'disconnected'}`);
      }, 5000);
      server.httpServer.once('close', () => clearInterval(timer));
    },
  }],
  build: {
    rollupOptions: {
      output: {
        onlyExplicitManualChunks: true,
        manualChunks(id) {
          // Keep login independent of the staff icon library and local database.
          if (/\/node_modules\/(react|react-dom|scheduler)\//.test(id) || id.includes('commonjsHelpers')) return 'runtime';
          if (/\/src\/(api\/client|routes\/appRouter)\.ts$/.test(id)) return 'core';
          if (id.includes('/@phosphor-icons/react/')) {
            if (/\/(Phone|LockKey|ArrowRight|ShieldCheck|CheckCircle|Sparkle)\.es\.js$/.test(id) || id.includes('/lib/')) return 'base-icons';
            const icon = id.match(/\/([^/]+)\.es\.js$/)?.[1];
            if (icon && commonIcons.has(icon)) return 'icons';
            if (icon && registerIcons.has(icon)) return 'register-icons';
          }
          if (id.includes('/src/modules/multiOutlet/') && !id.endsWith('.tsx')) return 'outlets';
          if (id.includes('/dexie/') || /\/offline\/(localDatabase|databaseSchema)\.ts$/.test(id)) return 'database';
          if (/\/services\/offline\/(swRegistration|cloudHydrationService)\.ts$/.test(id)) return;
          if (id.includes('/src/services/offline/')) return 'offline';
          if (/\/src\/modules\/(inventory|crm|accounting)\/(services|repositories)\//.test(id)) return 'operations';
        },
      },
    },
  },
  optimizeDeps: {
    include: ['lottie-react', 'motion/react', '@phosphor-icons/react'],
  },
  css: {
    postcss: {
      plugins: [tailwindcss(), autoprefixer()],
    },
  },
  server: {
    host: '0.0.0.0',
    port: 5175,
    strictPort: true,
    watch: needsPolling() ? { usePolling: true, interval: 1000 } : undefined,
    proxy: {
      '/api/': { target: 'http://127.0.0.1:3005', changeOrigin: true },
      '/socket.io/': { target: 'http://127.0.0.1:3005', changeOrigin: true, ws: true },
    },
  },
  preview: { host: 'localhost' },
});
