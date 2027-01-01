import type { Plugin, PreviewServer, ViteDevServer } from 'vite';
import { GET } from '../api/tutorial-media';

function install(server: ViteDevServer | PreviewServer) {
  server.middlewares.use('/tutorial-media', (req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    const request = new Request('http://localhost/tutorial-media' + req.url, {
      method: req.method,
      headers: req.headers.range ? { range: req.headers.range } : {},
    });
    void GET(request).then(async response => {
      res.statusCode = response.status;
      response.headers.forEach((value, key) => res.setHeader(key, value));
      res.end(new Uint8Array(await response.arrayBuffer()));
    }).catch(next);
  });
}

export function tutorialMedia(): Plugin {
  return { name: 'tutorial-media', configureServer: install, configurePreviewServer: install };
}
