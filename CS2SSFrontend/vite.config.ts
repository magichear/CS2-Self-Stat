// SPDX-License-Identifier: LicenseRef-MITNC-1.1
// Rights-Reserved: TDM reserved under EU 2019/790 Art. 4(3), subject to LICENSE
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [
    react(),
    {
      name: 'api-middleware',
      async configureServer(server) {
        const { apiMiddleware } = await import('./server');
        server.middlewares.use((req, res, next) => {
          if (apiMiddleware(req, res)) return;
          next();
        });
      },
    },
  ],
})
