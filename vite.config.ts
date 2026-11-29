import { networkInterfaces } from 'node:os';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// Other ports (DEV_WEB_PORT, DEV_API_PORT) let a second checkout run beside a dev server already up.
const webPort = Number(process.env.DEV_WEB_PORT ?? 5173);
const apiPort = Number(process.env.DEV_API_PORT ?? 8787);

export default defineConfig(({ command }) => {
  const lan = Object.values(networkInterfaces())
    .flat()
    .find(
      item =>
        item &&
        item.family === 'IPv4' &&
        !item.internal &&
        /^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(item.address),
    );
  return {
    plugins: [react()],
    base: './',
    define: { __LAN_ORIGIN__: JSON.stringify(command === 'serve' && lan ? `http://${lan.address}:${webPort}` : '') },
    server: {
      host: '0.0.0.0',
      port: webPort,
      strictPort: true,
      proxy: { '/api': { target: `http://127.0.0.1:${apiPort}`, ws: true } },
    },
  };
});
