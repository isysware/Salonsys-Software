import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'url';
import { defineConfig } from 'vite';

export default defineConfig(() => {
  return {
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: {
        '@': fileURLToPath(new URL('./src', import.meta.url)),
      },
    },
    server: {
      port: 3002,
      host: '0.0.0.0',
      allowedHosts: true as const,
      // Same-origin API in development: /api/* is forwarded to the Express backend, so the
      // httpOnly refresh cookie works without any CORS/cookie configuration.
      proxy: {
        '/api': { target: process.env.VITE_API_PROXY_TARGET || 'http://localhost:5000', changeOrigin: true },
      },
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
    build: {
      target: ['es2020', 'safari14'],
      chunkSizeWarningLimit: 1000,
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (id.includes('node_modules/react') || id.includes('node_modules/react-dom')) {
              return 'vendor-react';
            }
            if (id.includes('node_modules/lucide-react')) {
              return 'vendor-icons';
            }
            if (id.includes('node_modules/xlsx') || id.includes('node_modules/jspdf')) {
              return 'vendor-export';
            }
            if (id.includes('node_modules/html2canvas')) {
              return 'vendor-canvas';
            }
            if (id.includes('node_modules/@radix-ui') || id.includes('node_modules/motion')) {
              return 'vendor-ui';
            }
            if (id.includes('node_modules/decimal.js') || id.includes('node_modules/clsx') || id.includes('node_modules/tailwind-merge')) {
              return 'vendor-core';
            }
            // Code split heavy application modules for blazing mobile parsing
            if (id.includes('/features/reports/')) {
              return 'module-reports';
            }
            if (id.includes('/features/pos/')) {
              return 'module-pos';
            }
            if (id.includes('/features/inventory/')) {
              return 'module-inventory';
            }
            if (id.includes('/features/payroll/') || id.includes('/features/attendance/') || id.includes('/features/commission/')) {
              return 'module-hr';
            }
          },
        },
      },
    },
  };
});
