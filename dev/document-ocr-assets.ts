import type { Plugin, PreviewServer, ViteDevServer } from 'vite';
import { GET } from '../api/document-reader';

// Serve the same optional resources in development and local production previews.
function install(server: ViteDevServer | PreviewServer) {
  server.middlewares.use('/document-ocr', (req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    const request = new Request('http://localhost/document-ocr' + req.url);
    void GET(request).then(async response => {
      res.statusCode = response.status;
      response.headers.forEach((value, key) => res.setHeader(key, value));
      res.end(req.method === 'HEAD' ? undefined : new Uint8Array(await response.arrayBuffer()));
    }).catch(next);
  });
}

export function documentOcrAssets(): Plugin {
  return { name: 'local-document-reader', configureServer: install, configurePreviewServer: install };
}
