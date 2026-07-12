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
