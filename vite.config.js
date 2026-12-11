import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {defineConfig} from 'vite';

const root = path.dirname(fileURLToPath(import.meta.url));
const privateDir = path.join(root, 'private');

/**
 * Deny static serving of private/ (image-registry owners, acquisition dumps).
 * Artwork is served only through authenticated API routes.
 */
export default defineConfig({
  server: {
    fs: {
      deny: [privateDir, '**/private/**'],
    },
  },
  preview: {
    // Preview also must not expose private artifacts via absolute path traversal.
  },
  plugins: [
    {
      name: 'garageledger-deny-private',
      configureServer(server) {
        server.middlewares.use((req, res, next) => {
          const url = String(req.url || '').split('?')[0];
          if (url === '/private' || url.startsWith('/private/')) {
            res.statusCode = 404;
            res.end('Not found');
            return;
          }
          next();
        });
      },
    },
  ],
});
