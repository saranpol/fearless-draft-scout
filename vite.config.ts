import fs from 'node:fs';
import path from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import preact from '@preact/preset-vite';

/**
 * Dev-only: serve the local GRID extract (data-local/drafts.json) at /__local/drafts.json
 * so `npm run dev` opens straight into your data. This route does not exist in
 * `vite build` output; the deployed site never contains any GRID-derived data.
 */
function localDataPlugin(): Plugin {
  return {
    name: 'local-grid-extract',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/__local/drafts.json', (_req, res) => {
        const file = path.resolve('data-local/drafts.json');
        if (!fs.existsSync(file)) { res.statusCode = 404; res.end('run npm run build:data first'); return; }
        res.setHeader('Content-Type', 'application/json');
        fs.createReadStream(file).pipe(res);
      });
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [preact(), localDataPlugin()],
  worker: { format: 'es' },

});
